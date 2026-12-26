// SPDX-License-Identifier: GPL-3.0-or-later
//! Manual, read-only MD5 of explicitly selected regular files.
//! No directory traversal/enumeration, shell execution, or automatic scan.
use crate::md5_digest::Md5;
use serde::{Deserialize, Serialize};
use std::{
    fs::{self, File, Metadata, OpenOptions},
    io::Read,
    path::{Component, Path},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
};

const CANCELLED: &str = "MD5 calculation cancelled.";
const CHANGED: &str = "MD5_CHANGED: File identity or metadata changed; recalculate MD5.";
type ActiveJob = (String, Arc<AtomicBool>);
struct JobState {
    active: Option<ActiveJob>,
    pre_cancelled: Vec<String>,
}
static JOBS: Mutex<JobState> = Mutex::new(JobState { active: None, pre_cancelled: Vec::new() });

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Md5Snapshot {
    // Decimal strings avoid loss of precision in JavaScript.
    identity: String,
    address: String,
    version: String,
    change_token: Option<String>,
    size: String,
    modified_time_ms: String,
    created_time_ms: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Md5Result {
    digest: String,
    snapshot: Md5Snapshot,
}

fn validate_path(path: &Path) -> Result<(), String> {
    if !path.is_absolute() {
        return Err("Only absolute ordinary file paths are supported.".into());
    }
    #[cfg(windows)]
    {
        let text = path.to_str().ok_or("Invalid Unicode file path.")?;
        // Reject unsafe syntax before any network/provider or file IO.
        let _ = ordinary_windows_path(text, true)?;
    }
    if path.components().any(|c| matches!(c, Component::ParentDir | Component::CurDir)) {
        return Err("Non-normalized paths are not supported.".into());
    }
    if path.extension().is_some_and(|ext| {
        ext.eq_ignore_ascii_case("lnk") || ext.eq_ignore_ascii_case("url")
    }) {
        return Err("Shortcuts are not supported.".into());
    }
    Ok(())
}

fn is_link(metadata: &Metadata) -> bool {
    if metadata.file_type().is_symlink() { return true; }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        metadata.file_attributes() & 0x400 != 0
    }
    #[cfg(not(windows))]
    { false }
}

fn check_path(path: &Path) -> Result<(), String> {
    validate_path(path)?;
    // Reject reparse/symlink ancestors instead of following their target.
    for ancestor in path.ancestors() {
        let metadata = fs::symlink_metadata(ancestor).map_err(|e| format!("Cannot inspect file path: {e}"))?;
        if is_link(&metadata) {
            return Err("Linked/reparse paths are not supported.".into());
        }
        if ancestor == path {
            if !metadata.is_file() { return Err("Only regular files are supported.".into()); }
        } else if !metadata.is_dir() {
            return Err("Invalid file directory.".into());
        }
    }
    Ok(())
}

#[cfg(any(windows, test))]
fn reserved_windows_name(name: &str) -> bool {
    let stem = name.split('.').next().unwrap_or_default().trim_end().to_ascii_uppercase();
    matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$" | "CLOCK$")
        || ["COM", "LPT"].iter().any(|prefix| stem.strip_prefix(*prefix).is_some_and(|suffix|
            matches!(suffix, "1"|"2"|"3"|"4"|"5"|"6"|"7"|"8"|"9"|"¹"|"²"|"³")))
}


// This text policy is also compiled in platform-independent tests. External
// input must be an ordinary DOS or UNC path, never a Win32 device namespace.
#[cfg(any(windows, test))]
pub(crate) fn ordinary_windows_path(input: &str, expect_file: bool) -> Result<String, String> {
    let mut path = input.replace('/', "\\");
    if path.starts_with("\\\\?\\") || path.starts_with("\\\\.\\") {
        return Err("Device paths and unsafe namespaces are not supported.".into());
    }
    if !expect_file && path.len() > 3 {
        path = path.trim_end_matches('\\').to_string();
    }
    let components: Vec<&str> = if let Some(tail) = path.strip_prefix("\\\\") {
        let parts: Vec<_> = tail.split('\\').collect();
        if parts.len() < (if expect_file { 3 } else { 2 }) {
            return Err("An ordinary UNC share and file name are required.".into());
        }
        parts
    } else {
        let bytes = path.as_bytes();
        if bytes.len() < 3 || !bytes[0].is_ascii_alphabetic() || bytes[1] != b':' || bytes[2] != b'\\' {
            return Err("An absolute drive or UNC file path is required.".into());
        }
        let tail = &path[3..];
        if tail.is_empty() {
            if expect_file { return Err("Only regular files are supported.".into()); }
            Vec::new()
        } else {
            tail.split('\\').collect()
        }
    };
    for part in components {
        if part.is_empty() || part == "." || part == ".." || part.ends_with(' ') || part.ends_with('.')
            || part.chars().any(|ch| ch.is_control() || matches!(ch, ':' | '*' | '?' | '<' | '>' | '"' | '|'))
            || reserved_windows_name(part) {
            return Err("Device, alternate-stream or non-normalized paths are not supported.".into());
        }
    }
    Ok(path)
}

// Unlike the external-input policy, this accepts only the two ordinary
// verbatim spellings Windows itself can return from an open handle.
#[cfg(any(windows, test))]
fn ordinary_native_windows_path(input: &str) -> Result<String, String> {
    let path = input.replace('/', "\\");
    if let Some(tail) = path.strip_prefix("\\\\?\\") {
        if tail.get(..4).is_some_and(|prefix| prefix.eq_ignore_ascii_case("UNC\\")) {
            return ordinary_windows_path(&format!("\\\\{}", &tail[4..]), true);
        }
        if tail.as_bytes().get(1) != Some(&b':') {
            return Err("Cannot resolve an ordinary file from the opened handle.".into());
        }
        return ordinary_windows_path(tail, true);
    }
    ordinary_windows_path(&path, true)
}

#[cfg(windows)]
fn resolve_windows_alias(path: &str) -> Result<String, String> {
    use windows::{core::PCWSTR, Win32::Storage::FileSystem::GetDriveTypeW};
    if path.starts_with("\\\\") { return Ok(path.to_string()); }
    let drive = &path[..2]; // already checked as ASCII drive letter + colon
    let drive_root: Vec<u16> = format!("{drive}\\").encode_utf16().chain([0]).collect();
    let drive_type = unsafe { GetDriveTypeW(PCWSTR::from_raw(drive_root.as_ptr())) };
    match drive_type {
        2 | 3 | 5 | 6 => Ok(path.to_string()),
        4 => {
            // Resolve only the authenticated current user's existing mapping.
            // Never mount, reconnect, prompt for credentials, or execute a shell.
            #[link(name = "mpr")]
            unsafe extern "system" {
                fn WNetGetConnectionW(local: *const u16, remote: *mut u16, count: *mut u32) -> u32;
            }
            let local: Vec<u16> = drive.encode_utf16().chain([0]).collect();
            let mut buffer = vec![0u16; 32768];
            let mut count = buffer.len() as u32;
            let status = unsafe { WNetGetConnectionW(local.as_ptr(), buffer.as_mut_ptr(), &mut count) };
            if status != 0 {
                return Err(format!("Cannot verify the existing network drive mapping (Windows error {status})."));
            }
            let end = buffer.iter().position(|v| *v == 0).ok_or("Invalid network drive mapping.")?;
            let remote = String::from_utf16(&buffer[..end]).map_err(|_| "Invalid Unicode network mapping.")?;
            let remote = ordinary_windows_path(&remote, false)?;
            if !remote.starts_with("\\\\") {
                return Err("Cannot verify the mapped drive's UNC target.".into());
            }
            ordinary_windows_path(&format!("{}\\{}", remote.trim_end_matches('\\'), &path[3..]), true)
        }
        _ => Err("Unknown or unavailable drive type.".into()),
    }
}

#[cfg(windows)]
fn windows_handle_address(file: &File) -> Result<String, String> {
    use std::os::windows::io::AsRawHandle;
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetFinalPathNameByHandleW(handle: *mut std::ffi::c_void, name: *mut u16, length: u32, flags: u32) -> u32;
    }
    let mut buffer = vec![0u16; 32768];
    // FILE_NAME_NORMALIZED | VOLUME_NAME_DOS. Do not substitute the opened,
    // unresolved name if SMB denies normalized-path verification.
    let length = unsafe { GetFinalPathNameByHandleW(file.as_raw_handle(), buffer.as_mut_ptr(), buffer.len() as u32, 0) } as usize;
    if length == 0 || length >= buffer.len() {
        return Err("Cannot verify the opened file's normalized path.".into());
    }
    let raw = String::from_utf16(&buffer[..length]).map_err(|_| "Invalid Unicode file handle path.")?;
    resolve_windows_alias(&ordinary_native_windows_path(&raw)?)
}

#[cfg(windows)]
fn open_file(path: &Path) -> Result<File, String> {
    use std::os::windows::fs::OpenOptionsExt;
    validate_path(path)?;
    // A mapped drive is compared to its existing UNC binding, not the letter.
    // This also detects a remapping to a different share between reads/copy.
    let requested = resolve_windows_alias(&ordinary_windows_path(path.to_str().ok_or("Invalid Unicode file path.")?, true)?)?;
    check_path(path)?;
    let mut options = OpenOptions::new();
    // Do not follow final reparse point, deny other writers/delete while open.
    options.read(true).share_mode(1).custom_flags(0x00200000);
    let file = options.open(path).map_err(|e| format!("Cannot open file read-only: {e}"))?;
    let resolved = windows_handle_address(&file)?;
    if !resolved.eq_ignore_ascii_case(&requested) {
        return Err("The opened file handle points to another path.".into());
    }
    check_path(path)?;
    let current_mapping = resolve_windows_alias(&ordinary_windows_path(path.to_str().ok_or("Invalid Unicode file path.")?, true)?)?;
    if !current_mapping.eq_ignore_ascii_case(&requested) {
        return Err(CHANGED.into());
    }
    Ok(file)
}

#[cfg(unix)]
fn open_file(path: &Path) -> Result<File, String> {
    use std::{ffi::CString, os::fd::{AsRawFd, FromRawFd}, os::unix::{ffi::OsStrExt, fs::OpenOptionsExt}};
    check_path(path)?;
    if crate::dir_reader::path_is_on_network_volume(&path.to_string_lossy()) {
        return Err("Network volumes are not supported.".into());
    }
    // Traverse parent directories relative to already-open directory handles.
    // O_NOFOLLOW on every openat rejects an intermediate symlink even if raced.
    let mut parent = OpenOptions::new().read(true)
        .custom_flags(libc::O_DIRECTORY | libc::O_NOFOLLOW | libc::O_CLOEXEC)
        .open("/").map_err(|e| format!("Cannot open root: {e}"))?;
    let parts: Vec<_> = path.components().filter_map(|part| match part {
        Component::Normal(name) => Some(name), _ => None,
    }).collect();
    if parts.is_empty() { return Err("Only regular files are supported.".into()); }
    for (index, part) in parts.iter().enumerate() {
        let name = CString::new(part.as_bytes()).map_err(|_| "Invalid path.")?;
        let last = index + 1 == parts.len();
        let flags = libc::O_RDONLY | libc::O_NOFOLLOW | libc::O_CLOEXEC
            | if last { libc::O_NONBLOCK } else { libc::O_DIRECTORY };
        let fd = unsafe { libc::openat(parent.as_raw_fd(), name.as_ptr(), flags) };
        if fd < 0 { return Err(format!("Cannot open file read-only: {}", std::io::Error::last_os_error())); }
        // SAFETY: fd is a newly opened owned descriptor; parent is dropped only
        // after the relative open succeeds.
        parent = unsafe { File::from_raw_fd(fd) };
    }
    #[cfg(target_os = "linux")]
    {
        let resolved = fs::read_link(format!("/proc/self/fd/{}", parent.as_raw_fd()))
            .map_err(|e| format!("Cannot resolve the opened file handle: {e}"))?;
        if resolved != path {
            return Err("The opened file handle points to another path.".into());
        }
    }
    Ok(parent)
}

#[cfg(not(any(windows, unix)))]
fn open_file(_path: &Path) -> Result<File, String> {
    Err("Unsupported file identity platform.".into())
}

#[cfg(any(windows, test))]
fn require_network_change_token(address: &str, change_token: &Option<String>) -> Result<(), String> {
    if address.starts_with("\\\\") && change_token.is_none() {
        return Err("The network server cannot supply a precise file change marker; MD5 cannot be verified reliably.".into());
    }
    Ok(())
}

fn fingerprint(file: &File, path: &Path) -> Result<Md5Snapshot, String> {
    let metadata = file.metadata().map_err(|e| format!("Cannot read file metadata: {e}"))?;
    if !metadata.is_file() || is_link(&metadata) {
        return Err("Only regular, non-linked files are supported.".into());
    }
    // Exactly the same truncation and units as dir_reader::read_entry.
    // Keep the unrounded metadata and file ID separately for actual validation.
    let (modified_ms, _, created_ms) = crate::utils::metadata_times_unix_ms(&metadata);
    #[cfg(windows)]
    {
        use std::os::windows::{fs::MetadataExt, io::AsRawHandle};
        use windows::Win32::{
            Foundation::HANDLE,
            Storage::FileSystem::{GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION},
        };
        #[repr(C)]
        struct FileIdInfo { volume: u64, id: [u8; 16] }
        #[repr(C)]
        struct FileBasicInfo { creation: i64, access: i64, write: i64, change: i64, attributes: u32 }
        #[link(name = "kernel32")]
        unsafe extern "system" {
            fn GetFileInformationByHandleEx(file: *mut std::ffi::c_void, class: i32, out: *mut std::ffi::c_void, size: u32) -> i32;
        }
        let mut info = BY_HANDLE_FILE_INFORMATION::default();
        unsafe { GetFileInformationByHandle(HANDLE(file.as_raw_handle()), &mut info) }
            .map_err(|e| format!("Cannot identify file: {e}"))?;
        if info.nNumberOfLinks != 1 {
            return Err("The server or filesystem does not report a single ordinary file link.".into());
        }
        if metadata.last_write_time() == 0 {
            return Err("The server or filesystem does not supply a usable modified timestamp.".into());
        }
        let mut file_id = FileIdInfo { volume: 0, id: [0; 16] };
        let has_extended_id = unsafe {
            GetFileInformationByHandleEx(file.as_raw_handle(), 18, (&mut file_id as *mut FileIdInfo).cast(), std::mem::size_of::<FileIdInfo>() as u32)
        } != 0 && file_id.volume != 0 && file_id.id != [0; 16];
        let identity = if has_extended_id {
            let bytes: String = file_id.id.iter().map(|byte| format!("{byte:02x}")).collect();
            format!("win128:{}:{bytes}", file_id.volume)
        } else if info.dwVolumeSerialNumber != 0 && (info.nFileIndexHigh != 0 || info.nFileIndexLow != 0) {
            format!("win64:{}:{}:{}", info.dwVolumeSerialNumber, info.nFileIndexHigh, info.nFileIndexLow)
        } else {
            return Err("The server or filesystem does not supply a stable file identity.".into());
        };
        let mut basic = FileBasicInfo { creation: 0, access: 0, write: 0, change: 0, attributes: 0 };
        let change_token = if unsafe {
            GetFileInformationByHandleEx(file.as_raw_handle(), 0, (&mut basic as *mut FileBasicInfo).cast(), std::mem::size_of::<FileBasicInfo>() as u32)
        } != 0 && basic.change > 0 {
            Some(basic.change.to_string())
        } else { None };
        let address = windows_handle_address(file)?;
        require_network_change_token(&address, &change_token)?;
        let requested = resolve_windows_alias(&ordinary_windows_path(path.to_str().ok_or("Invalid Unicode file path.")?, true)?)?;
        if !address.eq_ignore_ascii_case(&requested) {
            return Err(CHANGED.into());
        }
        Ok(Md5Snapshot {
            identity,
            address,
            version: format!("{}:{}:{}", metadata.creation_time(), metadata.last_write_time(), metadata.file_attributes()),
            change_token,
            size: metadata.len().to_string(),
            modified_time_ms: modified_ms.to_string(),
            created_time_ms: created_ms.to_string(),
        })
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if metadata.nlink() != 1 {
            return Err("Hard-linked files are not supported.".into());
        }
        Ok(Md5Snapshot {
            identity: format!("unix:{}:{}", metadata.dev(), metadata.ino()),
            address: path.to_str().ok_or("Invalid Unicode path.")?.to_string(),
            version: format!("{}:{}:{}:{}", metadata.mtime(), metadata.mtime_nsec(), metadata.ctime(), metadata.ctime_nsec()),
            change_token: Some(format!("{}:{}", metadata.ctime(), metadata.ctime_nsec())),
            size: metadata.len().to_string(),
            modified_time_ms: modified_ms.to_string(),
            created_time_ms: created_ms.to_string(),
        })
    }
    #[cfg(not(any(windows, unix)))]
    { Err("File identity is unsupported on this platform.".into()) }
}

fn snapshots_match(previous: &Md5Snapshot, current: &Md5Snapshot) -> Result<bool, String> {
    if previous.identity.split(':').next() != current.identity.split(':').next()
        || previous.change_token.is_some() != current.change_token.is_some() {
        return Err("Cannot consistently verify the file identity or precise metadata.".into());
    }
    let same_address = if cfg!(windows) {
        previous.address.eq_ignore_ascii_case(&current.address)
    } else {
        previous.address == current.address
    };
    Ok(same_address && previous.identity == current.identity
        && previous.version == current.version && previous.change_token == current.change_token
        && previous.size == current.size && previous.modified_time_ms == current.modified_time_ms
        && previous.created_time_ms == current.created_time_ms)
}

fn check_cancel(cancel: &AtomicBool) -> Result<(), String> {
    if cancel.load(Ordering::Acquire) { Err(CANCELLED.into()) } else { Ok(()) }
}

fn calculate(path: &Path, cancel: &AtomicBool) -> Result<Md5Result, String> {
    check_cancel(cancel)?;
    let mut file = open_file(path)?;
    let before = fingerprint(&file, path)?;
    check_cancel(cancel)?;
    let mut md5 = Md5::new();
    let mut buffer = vec![0u8; 256 * 1024];
    let mut total = 0u64;
    loop {
        check_cancel(cancel)?;
        let count = file.read(&mut buffer).map_err(|e| format!("Cannot read file: {e}"))?;
        if count == 0 { break; }
        total = total.checked_add(count as u64).ok_or("File size overflow.")?;
        md5.update(&buffer[..count]);
    }
    check_cancel(cancel)?;
    // Check both open handle and original pathname. If replaced/changed, no hash
    // is published, even if the old open handle could be read successfully.
    if total.to_string() != before.size
        || !snapshots_match(&before, &fingerprint(&file, path)?)?
        || !snapshots_match(&before, &fingerprint(&open_file(path)?, path)?)?
    {
        return Err(CHANGED.into());
    }
    check_cancel(cancel)?;
    Ok(Md5Result { digest: md5.finish(), snapshot: before })
}

struct JobGuard(String);
impl Drop for JobGuard {
    fn drop(&mut self) {
        if let Ok(mut jobs) = JOBS.lock() {
            if jobs.active.as_ref().is_some_and(|(id, _)| id == &self.0) { jobs.active = None; }
        }
    }
}

#[tauri::command]
pub(crate) async fn calculate_file_md5(path: String, job_id: String) -> Result<Md5Result, String> {
    if job_id.is_empty() || job_id.len() > 80 {
        return Err("Invalid calculation identifier.".into());
    }
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut jobs = JOBS.lock().map_err(|_| "MD5 job state unavailable.")?;
        if let Some(index) = jobs.pre_cancelled.iter().position(|id| id == &job_id) {
            jobs.pre_cancelled.swap_remove(index);
            return Err(CANCELLED.into());
        }
        if jobs.active.is_some() {
            return Err("An MD5 calculation is already active.".into());
        }
        jobs.active = Some((job_id.clone(), cancel.clone()));
    }
    // Guard moves with blocking task: cancellation/freeing the invoke never
    // releases the global slot until the read actually stops.
    let guard = JobGuard(job_id);
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = guard;
        calculate(Path::new(&path), &cancel)
    }).await.map_err(|e| format!("MD5 calculation failed: {e}"))?
}

#[tauri::command]
pub(crate) fn cancel_file_md5(job_id: String) -> Result<(), String> {
    if job_id.is_empty() || job_id.len() > 80 { return Err("Invalid calculation identifier.".into()); }
    let mut jobs = JOBS.lock().map_err(|_| "MD5 job state unavailable.")?;
    if let Some((id, cancel)) = jobs.active.as_ref() {
        if id == &job_id {
            cancel.store(true, Ordering::Release);
            return Ok(());
        }
    }
    // Cancellation can race an async command before it acquires the slot.
    // Remember bounded job identifiers to prevent the late read.
    if !jobs.pre_cancelled.contains(&job_id) {
        if jobs.pre_cancelled.len() >= 128 { jobs.pre_cancelled.remove(0); }
        jobs.pre_cancelled.push(job_id);
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn validate_file_md5_snapshot(path: String, snapshot: Md5Snapshot) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = Path::new(&path);
        snapshots_match(&snapshot, &fingerprint(&open_file(path)?, path)?)
    }).await.map_err(|e| format!("Cannot verify MD5 snapshot: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn reserved_device_names_are_rejected_even_with_extension() {
        for name in ["NUL.txt", "Con", "COM1.log", "LPT².txt", "CONIN$", "AUX .txt"] {
            assert!(reserved_windows_name(name));
        }
        assert!(!reserved_windows_name("computed.md5"));
    }

    #[test]
    fn windows_dos_unc_and_native_handle_text_policy() {
        let ordinary = ordinary_windows_path("Y:/Demo/firmware/Sample_Model/file.bin", true).unwrap();
        assert_eq!(ordinary, "Y:\\Demo\\firmware\\Sample_Model\\file.bin");
        let unc = ordinary_windows_path("//server/share/folder/file.bin", true).unwrap();
        assert_eq!(ordinary_native_windows_path("//?/UNC/server/share/folder/file.bin").unwrap(), unc);
        assert_eq!(ordinary_native_windows_path("//?/Y:/Demo/firmware/Sample_Model/file.bin").unwrap(), ordinary);
        assert!(ordinary_windows_path("//server/share", false).is_ok());
        for path in ["Y:", "Y:/", "//server/share", "relative.bin", "//?/GLOBALROOT/Device/HarddiskVolume1/a",
                     "//./PhysicalDrive0", "D:/file:stream", "D:/NUL.txt", "//server/share/../file", "D:/folder/file."] {
            assert!(ordinary_windows_path(path, true).is_err(), "{path}");
        }
        assert!(ordinary_native_windows_path("//?/GLOBALROOT/Device/HarddiskVolume1/file").is_err());
        assert!(require_network_change_token(&unc, &None).is_err());
        assert!(require_network_change_token(&unc, &Some("134000000000000001".into())).is_ok());
        assert!(require_network_change_token(&ordinary, &None).is_ok());
    }

    #[tokio::test]
    async fn real_directory_listing_and_hash_snapshot_have_same_serialized_milliseconds() {
        let dir = tempdir().unwrap();
        let root = fs::canonicalize(dir.path()).unwrap();
        let root = dunce::simplified(&root);
        let path = root.join("listing-and-md5.txt");
        fs::write(&path, b"abc").unwrap();
        let listing = crate::dir_reader::read_dir(root.to_str().unwrap().into(), None).await.unwrap();
        let listed = listing.entries.iter().find(|entry| entry.name == "listing-and-md5.txt").unwrap();
        let snapshot = calculate(&path, &AtomicBool::new(false)).unwrap();
        let row_json = serde_json::to_value(listed).unwrap();
        let native_json = serde_json::to_value(&snapshot).unwrap();
        assert_eq!(native_json["snapshot"]["size"].as_str().unwrap(), row_json["size"].as_u64().unwrap().to_string());
        assert_eq!(native_json["snapshot"]["modifiedTimeMs"].as_str().unwrap(), row_json["modified_time"].as_u64().unwrap().to_string());
        assert_eq!(native_json["snapshot"]["createdTimeMs"].as_str().unwrap(), row_json["created_time"].as_u64().unwrap().to_string());
        assert_eq!(native_json["digest"], "900150983cd24fb0d6963f7d28e17f72");
        let previous = snapshot.snapshot;
        let mut modified = previous.clone();
        // Exact native version changes even when JSON listing ms/size are identical.
        modified.version.push_str(":changed");
        assert_eq!(snapshots_match(&previous, &modified), Ok(false));
        modified = previous.clone();
        modified.identity.push_str(":replacement");
        assert_eq!(snapshots_match(&previous, &modified), Ok(false));
        modified = previous.clone();
        modified.address.push_str("/different");
        assert_eq!(snapshots_match(&previous, &modified), Ok(false));
        modified = previous.clone();
        modified.change_token = if previous.change_token.is_some() { None } else { Some("1".into()) };
        assert!(snapshots_match(&previous, &modified).is_err());
    }

    #[test]
    fn regular_files_are_hashed_and_cancelled() {
        let dir = tempdir().unwrap();
        let root = fs::canonicalize(dir.path()).unwrap();
        // std canonicalize on Windows yields a verbatim device path; preserve
        // only its ordinary drive path for these fixtures.
        let root = dunce::simplified(&root);
        let path = root.join("file.txt");
        fs::write(&path, b"abc").unwrap();
        let cancel = AtomicBool::new(false);
        let result = calculate(&path, &cancel).unwrap();
        assert_eq!(result.digest, "900150983cd24fb0d6963f7d28e17f72");
        fs::write(&path, b"abcd").unwrap();
        assert_ne!(fingerprint(&open_file(&path).unwrap(), &path).unwrap(), result.snapshot);
        cancel.store(true, Ordering::Release);
        assert_eq!(calculate(&path, &cancel).unwrap_err(), CANCELLED);
        assert!(calculate(root, &AtomicBool::new(false)).is_err());
    }

    #[tokio::test]
    async fn cancellation_before_native_registration_prevents_read() {
        let job_id = "test-early-cancel".to_string();
        cancel_file_md5(job_id.clone()).unwrap();
        let error = calculate_file_md5("not-an-absolute-path".into(), job_id).await.unwrap_err();
        assert_eq!(error, CANCELLED);
    }

    #[test]
    fn hardlinks_and_shortcuts_are_rejected() {
        let dir = tempdir().unwrap();
        let root = fs::canonicalize(dir.path()).unwrap();
        let root = dunce::simplified(&root);
        let original = root.join("original");
        fs::write(&original, b"abc").unwrap();
        fs::hard_link(&original, root.join("second")).unwrap();
        assert!(calculate(&original, &AtomicBool::new(false)).is_err());
        let shortcut = root.join("shortcut.lnk");
        fs::write(&shortcut, b"abc").unwrap();
        assert!(calculate(&shortcut, &AtomicBool::new(false)).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn symlink_and_fifo_rejected_without_opening() {
        use std::os::unix::fs::symlink;
        let dir = tempdir().unwrap();
        let root = fs::canonicalize(dir.path()).unwrap();
        let original = root.join("original");
        fs::write(&original, b"abc").unwrap();
        let linked = root.join("link");
        symlink(&original, &linked).unwrap();
        assert!(calculate(&linked, &AtomicBool::new(false)).is_err());
        let fifo = root.join("fifo");
        let fifo_name = std::ffi::CString::new(std::os::unix::ffi::OsStrExt::as_bytes(fifo.as_os_str())).unwrap();
        assert_eq!(unsafe { libc::mkfifo(fifo_name.as_ptr(), 0o600) }, 0);
        assert!(calculate(&fifo, &AtomicBool::new(false)).is_err());
        let linked_dir = root.join("link-dir");
        symlink(&root, &linked_dir).unwrap();
        assert!(calculate(&linked_dir.join("original"), &AtomicBool::new(false)).is_err());
    }
}
