// SPDX-License-Identifier: GPL-3.0-or-later
//! Ordinary documented per-user registry API, with durable write-ahead
//! recovery. The tested Windows host returned ERROR_RM_NOT_ACTIVE for KTM.
//! This implementation does not pretend ordinary writes are atomic CAS.
//! Every stage is verified; an interrupted exact owned prefix is recoverable.

use super::*;
use std::{
    borrow::Cow, ffi::c_void, fs, io::{self, ErrorKind},
    os::windows::fs::MetadataExt, path::Path, ptr,
};
use windows::core::PCWSTR;
use windows::Win32::{Storage::FileSystem::GetDriveTypeW, System::Com::CoCreateGuid};
use winreg::{
    enums::{HKEY_CLASSES_ROOT, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WRITE,
        REG_BINARY, REG_LINK, REG_OPTION_OPEN_LINK, REG_SZ},
    RegKey, RegValue,
};

const CLASSES: &str = r"Software\Classes";
const DIRECTORY_SHELL: &str = r"Directory\shell";
const FOLDER_SHELL: &str = r"Folder\shell";
const PRIVATE_ROOT: &str = "SigmaPersonalV25ShellIntegration";
const OWNER_VALUE: &str = "SigmaPersonalOwner";
const HIDE_VALUE: &str = "ProgrammaticAccessOnly";
const COMMAND: &str = "command";
const MAX_RECORD: usize = 128 * 1024;
const REPARSE_POINT: u32 = 0x400;

#[link(name = "advapi32")]
extern "system" {
    fn RegCreateKeyExW(key: *mut c_void, subkey: *const u16, reserved: u32,
        class: *mut u16, options: u32, sam: u32, security: *const c_void,
        result: *mut *mut c_void, disposition: *mut u32) -> i32;
    fn RegQueryInfoKeyW(key: *mut c_void, class: *mut u16, class_len: *mut u32,
        reserved: *mut u32, subkeys: *mut u32, max_subkey: *mut u32,
        max_class: *mut u32, values: *mut u32, max_value_name: *mut u32,
        max_value_len: *mut u32, security_len: *mut u32, last_write: *mut c_void) -> i32;
    fn RegFlushKey(key: *mut c_void) -> i32;
}
#[link(name = "kernel32")]
extern "system" {
    fn CreateMutexW(attributes: *const c_void, initial_owner: i32, name: *const u16) -> *mut c_void;
    fn WaitForSingleObject(handle: *mut c_void, millis: u32) -> u32;
    fn ReleaseMutex(handle: *mut c_void) -> i32;
    fn CloseHandle(handle: *mut c_void) -> i32;
}

fn wide(value: &str) -> Vec<u16> {
    value.encode_utf16().chain(std::iter::once(0)).collect()
}
fn err(context: &str, e: impl std::fmt::Display) -> String { format!("{context}: {e}") }
fn win_ok(code: i32, context: &str) -> Result<(), String> {
    if code == 0 { Ok(()) } else { Err(err(context, io::Error::from_raw_os_error(code))) }
}

struct OperationLock(*mut c_void);
impl OperationLock {
    fn acquire() -> Result<Self, String> {
        let name = wide(r"Global\com.sigma-file-manager.personal-v2-5.shell-integration");
        let handle = unsafe { CreateMutexW(ptr::null(), 0, name.as_ptr()) };
        if handle.is_null() {
            return Err(err("Cannot acquire independent shell-operation mutex", io::Error::last_os_error()));
        }
        if !matches!(unsafe { WaitForSingleObject(handle, 1000) }, 0 | 0x80) {
            unsafe { CloseHandle(handle) };
            return Err("Another process is operating on the shell registration, or the mutex is unavailable.".into());
        }
        Ok(Self(handle))
    }
}
impl Drop for OperationLock {
    fn drop(&mut self) { unsafe { ReleaseMutex(self.0); CloseHandle(self.0); } }
}

fn flush(key: &RegKey) -> Result<(), String> {
    win_ok(unsafe { RegFlushKey(key.raw_handle()) }, "Cannot durably flush registry state")
}

fn key_class(key: &RegKey) -> Result<String, String> {
    let mut buffer = vec![0u16; 512];
    let mut len = buffer.len() as u32;
    win_ok(unsafe { RegQueryInfoKeyW(key.raw_handle(), buffer.as_mut_ptr(), &mut len,
        ptr::null_mut(), ptr::null_mut(), ptr::null_mut(), ptr::null_mut(), ptr::null_mut(),
        ptr::null_mut(), ptr::null_mut(), ptr::null_mut(), ptr::null_mut()) }, "Cannot verify key ownership class")?;
    if len as usize >= buffer.len() { return Err("Unexpected registry class length.".into()); }
    String::from_utf16(&buffer[..len as usize]).map_err(|_| "Unrepresentable registry class.".into())
}

// Ownership class is set atomically with creation of a *new* key. If this
// Windows implementation does not retain it, no shell value/default is sent.
fn create_owned(parent: &RegKey, name: &str, marker: &str) -> Result<RegKey, String> {
    let name = wide(name);
    let mut class = wide(marker);
    let mut handle = ptr::null_mut();
    let mut disposition = 0;
    win_ok(unsafe { RegCreateKeyExW(parent.raw_handle(), name.as_ptr(), 0, class.as_mut_ptr(),
        0, KEY_READ | KEY_WRITE, ptr::null(), &mut handle, &mut disposition) }, "Cannot create exact owned registry key")?;
    if handle.is_null() { return Err("Registry returned an invalid key handle.".into()); }
    let key = RegKey::predef(handle);
    if disposition != 1 || key_class(&key)? != marker {
        return Err("Key is not newly created with the exact owner class; refusing further changes.".into());
    }
    Ok(key)
}

fn open_path(root: &RegKey, path: &str, write: bool) -> Result<Option<RegKey>, String> {
    let mut key = None;
    for part in path.split('\\') {
        if part.is_empty() { return Err("Refusing empty registry path segment.".into()); }
        let parent = key.as_ref().unwrap_or(root);
        let flags = if write { KEY_READ | KEY_WRITE } else { KEY_READ };
        let child = match parent.open_subkey_with_options_flags(part, REG_OPTION_OPEN_LINK, flags) {
            Ok(child) => child,
            Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(err("Cannot open exact registry key", e)),
        };
        match child.get_raw_value("SymbolicLinkValue") {
            Ok(value) if value.vtype == REG_LINK => return Err("Unexpected registry link; refusing to follow it.".into()),
            Ok(_) => {},
            Err(e) if e.kind() == ErrorKind::NotFound => {},
            Err(e) => return Err(err("Cannot inspect registry link metadata", e)),
        }
        key = Some(child);
    }
    Ok(key)
}
fn exists(root: &RegKey, path: &str) -> Result<bool, String> { Ok(open_path(root, path, false)?.is_some()) }
fn raw_value(key: &RegKey, name: &str) -> Result<Option<RawValue>, String> {
    match key.get_raw_value(name) {
        Ok(value) if value.bytes.len() <= 8192 => Ok(Some(RawValue { kind: value.vtype as u32, bytes: value.bytes.into_owned() })),
        Ok(_) => Err("Registry value too large for exact verification.".into()),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(err("Cannot inspect raw registry value", e)),
    }
}
fn default_at(root: &RegKey, path: &str) -> Result<Option<RawValue>, String> {
    match open_path(root, path, false)? { Some(key) => raw_value(&key, ""), None => Ok(None) }
}
fn child_names(key: &RegKey) -> Result<Vec<String>, String> {
    let names = key.enum_keys_os_string().collect::<io::Result<Vec<_>>>().map_err(|e| err("Cannot enumerate exact registry names", e))?;
    if names.len() > 512 { return Err("Too many registry child names.".into()); }
    let mut names = names.into_iter().map(|n| n.into_string().map_err(|_| "Unrepresentable registry name.".to_string())).collect::<Result<Vec<_>, _>>()?;
    names.sort();
    Ok(names)
}
fn value_names(key: &RegKey) -> Result<Vec<String>, String> {
    let mut names = key.enum_values_os_string().map(|v| v.map(|(n, _)| n)).collect::<io::Result<Vec<_>>>()
        .map_err(|e| err("Cannot inspect exact registry value names", e))?
        .into_iter().map(|n| n.into_string().map_err(|_| "Unrepresentable registry value name.".to_string())).collect::<Result<Vec<_>, _>>()?;
    names.sort();
    Ok(names)
}
fn exact_values(key: &RegKey, expected: &[(&str, &str)]) -> Result<bool, String> {
    let names = value_names(key)?;
    if names.len() != expected.len() { return Ok(false); }
    for (name, value) in expected {
        if !names.iter().any(|n| n.as_str() == *name) || raw_value(key, name)? != Some(RawValue::string(value)) {
            return Ok(false);
        }
    }
    Ok(true)
}
fn new_string(key: &RegKey, name: &str, value: &str) -> Result<(), String> {
    if raw_value(key, name)?.is_some() { return Err("Registry value unexpectedly occupied; refusing overwrite.".into()); }
    key.set_value(name, &value).map_err(|e| err("Cannot write exact owned value", e))?;
    if raw_value(key, name)? != Some(RawValue::string(value)) { return Err("Owned value readback mismatch.".into()); }
    Ok(())
}
fn remove_string(key: &RegKey, name: &str, value: &str) -> Result<(), String> {
    if raw_value(key, name)? != Some(RawValue::string(value)) { return Err("Registry value changed; refusing deletion.".into()); }
    key.delete_value(name).map_err(|e| err("Cannot remove exact owned value", e))?;
    if raw_value(key, name)?.is_some() { return Err("Deleted value remains present.".into()); }
    Ok(())
}
fn empty(key: &RegKey) -> Result<bool, String> {
    Ok(child_names(key)?.is_empty() && value_names(key)?.is_empty())
}
fn nonowned_guard(root: &RegKey) -> Result<EffectiveGuard, String> {
    let mut guard = EffectiveGuard::default();
    for (index, shell_path) in [DIRECTORY_SHELL, FOLDER_SHELL].into_iter().enumerate() {
        if let Some(shell) = open_path(root, shell_path, false)? {
            let mut names = child_names(&shell)?;
            names.retain(|n| !n.eq_ignore_ascii_case(DEFAULT_VERB) && !n.eq_ignore_ascii_case(MENU_VERB));
            if index == 0 { guard.directory_children = names; } else { guard.folder_children = names; }
            for canonical in ["open", "explore"] {
                let prefix = format!(r"{shell_path}\{canonical}");
                for path in [prefix.clone(), format!(r"{prefix}\command")] {
                    if let Some(key) = open_path(root, &path, false)? {
                        guard.canonical_handlers.push(CanonicalHandler {
                            path, child_names: child_names(&key)?,
                            default_value: raw_value(&key, "")?,
                            delegate_execute: raw_value(&key, "DelegateExecute")?,
                            explorer_command_handler: raw_value(&key, "ExplorerCommandHandler")?,
                        });
                    }
                }
            }
        }
    }
    Ok(guard)
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
struct ParentMarks {
    directory: Option<String>,
    shell: Option<String>,
}
#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
enum Phase { Enabling, Active, Restoring }

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
struct Record {
    journal: Journal,
    parents: ParentMarks,
    // Retain the initial enable selector even when the context-menu restore
    // captures a new legitimate selector after independent default toggles.
    initial_context_default: Option<RawValue>,
    phase: Phase,
    version: u32,
}
fn valid_parent_marker(value: &Option<String>, name: &str) -> bool {
    value.as_ref().is_none_or(|marker| marker.strip_prefix(&format!("{NAMESPACE}:{name}:"))
        .is_some_and(|s| s.len() == 32 && s.bytes().all(|b| b.is_ascii_hexdigit())))
}
impl Record {
    fn validate(&self, feature: IntegrationFeature) -> Result<(), String> {
        self.journal.validate(feature)?;
        if self.version != 2
            || (feature == IntegrationFeature::ContextMenu
                && !known_default(&self.initial_context_default)
                && !is_registered_default(&self.initial_context_default))
            || (feature == IntegrationFeature::FolderDefault && self.initial_context_default.is_some())
            || !valid_parent_marker(&self.parents.directory, "parent-directory")
            || !valid_parent_marker(&self.parents.shell, "parent-shell") {
            return Err("Invalid ordinary-registry write-ahead record.".into());
        }
        Ok(())
    }
    fn bytes(&self) -> Result<Vec<u8>, String> {
        let bytes = serde_json::to_vec(self).map_err(|e| e.to_string())?;
        if bytes.len() > MAX_RECORD { return Err("Recovery record too large.".into()); }
        Ok(bytes)
    }
    fn command_marker(&self) -> String { format!("{}:command", self.journal.marker()) }
}

struct Registry {
    user: RegKey,
    machine: RegKey,
    private: RegKey,
    effective: Option<RegKey>,
    #[cfg(test)]
    fault: std::cell::Cell<Option<&'static str>>,
}
impl Registry {
    fn production(write: bool) -> Result<Self, String> {
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
        let flags = if write { KEY_READ | KEY_WRITE } else { KEY_READ };
        Ok(Self {
            // These documented OS-supplied hive bases are not arbitrary
            // user paths; each child below them is opened without links.
            user: hkcu.open_subkey_with_flags(CLASSES, flags).map_err(|e| err("Cannot open HKCU classes", e))?,
            machine: hklm.open_subkey(CLASSES).map_err(|e| err("Cannot inspect HKLM classes", e))?,
            private: hkcu.open_subkey_with_flags("Software", flags).map_err(|e| err("Cannot open private HKCU software", e))?,
            effective: Some(RegKey::predef(HKEY_CLASSES_ROOT)),
            #[cfg(test)]
            fault: std::cell::Cell::new(None),
        })
    }

    fn step(&self, _name: &'static str) -> Result<(), String> {
        #[cfg(test)]
        if self.fault.get() == Some(_name) {
            return Err(format!("Synthetic interruption at {_name}"));
        }
        Ok(())
    }

    fn record_container(&self, write: bool) -> Result<Option<RegKey>, String> {
        let key = open_path(&self.private, PRIVATE_ROOT, write)?;
        if let Some(root) = &key {
            if !child_names(root)?.is_empty() || value_names(root)?.iter()
                .any(|n| n != "folderDefault" && n != "contextMenu") {
                return Err("Foreign data in private recovery container; refusing writes.".into());
            }
        }
        Ok(key)
    }

    fn record(&self, feature: IntegrationFeature) -> Result<Option<Record>, String> {
        let Some(key) = self.record_container(false)? else { return Ok(None); };
        match key.get_raw_value(feature.journal_key()) {
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
            Err(e) => Err(err("Cannot read recovery record", e)),
            Ok(value) => {
                if value.vtype != REG_BINARY || value.bytes.len() > MAX_RECORD {
                    return Err("Invalid recovery record type or size.".into());
                }
                let record: Record = serde_json::from_slice(&value.bytes).map_err(|_| "Cannot decode recovery record.")?;
                record.validate(feature)?;
                if record.bytes()?[..] != value.bytes[..] { return Err("Recovery record bytes changed or are noncanonical.".into()); }
                Ok(Some(record))
            }
        }
    }
    fn persist(&self, record: &Record) -> Result<(), String> {
        let root = match self.record_container(true)? {
            Some(root) => root,
            None => {
                let (key, disposition) = self.private.create_subkey_with_flags(PRIVATE_ROOT, KEY_READ | KEY_WRITE)
                    .map_err(|e| err("Cannot create private recovery container", e))?;
                if disposition != winreg::enums::REG_CREATED_NEW_KEY || !empty(&key)? {
                    return Err("Unexpected existing private recovery container.".into());
                }
                key
            }
        };
        let name = record.journal.feature.journal_key();
        match root.get_raw_value(name) {
            Err(e) if e.kind() == ErrorKind::NotFound => {},
            Err(e) => return Err(err("Cannot verify unused recovery slot", e)),
            Ok(_) => return Err("Recovery slot already exists.".into()),
        }
        root.set_raw_value(name, &RegValue { vtype: REG_BINARY, bytes: Cow::Owned(record.bytes()?) })
            .map_err(|e| err("Cannot write recovery record", e))?;
        flush(&root)?;
        if self.record(record.journal.feature)?.as_ref() != Some(record) {
            return Err("Durable record readback mismatch.".into());
        }
        Ok(())
    }
    fn replace_record(&self, old: &Record, new: &Record) -> Result<(), String> {
        let valid_phase = matches!((old.phase, new.phase),
            (Phase::Enabling, Phase::Active | Phase::Restoring) | (Phase::Active, Phase::Restoring));
        if !valid_phase || old.journal.feature != new.journal.feature
            || self.record(old.journal.feature)?.as_ref() != Some(old) {
            return Err("Recovery record changed before recording restore selector.".into());
        }
        let root = self.record_container(true)?.ok_or("Recovery container missing.")?;
        root.set_raw_value(old.journal.feature.journal_key(),
            &RegValue { vtype: REG_BINARY, bytes: Cow::Owned(new.bytes()?) })
            .map_err(|e| err("Cannot record exact restoration baseline", e))?;
        flush(&root)?;
        if self.record(new.journal.feature)?.as_ref() != Some(new) {
            return Err("Restoration record readback differs.".into());
        }
        Ok(())
    }
    fn remove_record(&self, record: &Record) -> Result<(), String> {
        if self.record(record.journal.feature)?.as_ref() != Some(record) {
            return Err("Recovery record changed; refusing deletion.".into());
        }
        let root = self.record_container(true)?.ok_or("Recovery container missing.")?;
        root.delete_value(record.journal.feature.journal_key()).map_err(|e| err("Cannot remove exact recovery record", e))?;
        flush(&root)?;
        if self.record(record.journal.feature)?.is_some() { return Err("Recovery record still present.".into()); }
        // A private empty container contains no live shell state; keep it.
        Ok(())
    }

    fn parent_matches(&self, marks: &ParentMarks) -> Result<bool, String> {
        for (path, marker) in [("Directory", &marks.directory), (DIRECTORY_SHELL, &marks.shell)] {
            match (open_path(&self.user, path, false)?, marker) {
                (Some(key), Some(marker)) if key_class(&key)? != *marker => return Ok(false),
                (None, None) => return Ok(false), // previously existing parent disappeared
                _ => {},
            }
        }
        Ok(true)
    }
    fn make_record(&self, journal: &Journal) -> Result<Record, String> {
        let other = match journal.feature {
            IntegrationFeature::FolderDefault => IntegrationFeature::ContextMenu,
            IntegrationFeature::ContextMenu => IntegrationFeature::FolderDefault,
        };
        let parents = if let Some(other) = self.record(other)? {
            if !self.parent_matches(&other.parents)? { return Err("Shared parent ownership has changed.".into()); }
            other.parents
        } else {
            ParentMarks {
                directory: if exists(&self.user, "Directory")? { None } else { Some(format!("{NAMESPACE}:parent-directory:{}", journal.token)) },
                shell: if exists(&self.user, DIRECTORY_SHELL)? { None } else { Some(format!("{NAMESPACE}:parent-shell:{}", journal.token)) },
            }
        };
        let record = Record { journal: journal.clone(), parents,
            initial_context_default: if journal.feature == IntegrationFeature::ContextMenu {
                journal.original_default.clone()
            } else { None },
            phase: Phase::Enabling,
            version: 2 };
        record.validate(journal.feature)?;
        Ok(record)
    }

    fn ensure_parent(&self, record: &Record) -> Result<RegKey, String> {
        fn ensure(root: &RegKey, name: &str, marker: &Option<String>) -> Result<RegKey, String> {
            match (open_path(root, name, true)?, marker) {
                (Some(key), Some(marker)) if key_class(&key)? == *marker => Ok(key),
                (Some(key), None) => Ok(key),
                (None, Some(marker)) => create_owned(root, name, marker),
                _ => Err("Shared parent existence/ownership changed; refusing overwrite.".into()),
            }
        }
        let directory = ensure(&self.user, "Directory", &record.parents.directory)?;
        self.step("directory")?;
        self.verify_stage(record)?;
        let shell = ensure(&directory, "shell", &record.parents.shell)?;
        self.step("shell")?;
        Ok(shell)
    }

    fn inspect(&self, feature: IntegrationFeature, default_value: &Option<RawValue>) -> Result<Registration, String> {
        let record = match self.record(feature) {
            Ok(record) => record,
            Err(_) => return Ok(Registration::Conflict),
        };
        let path = format!(r"{DIRECTORY_SHELL}\{}", feature.verb());
        let verb = open_path(&self.user, &path, false)?;
        let Some(record) = record else {
            return Ok(if verb.is_none() { Registration::Absent } else { Registration::Conflict });
        };
        if !self.parent_matches(&record.parents)? { return Ok(Registration::Conflict); }
        let journal = record.journal.clone();
        if feature == IntegrationFeature::FolderDefault
            && *default_value != journal.original_default && !is_registered_default(default_value) {
            return Ok(Registration::Conflict);
        }
        let Some(verb) = verb else {
            return Ok(if record.phase == Phase::Active { Registration::Conflict } else { Registration::Pending(journal) });
        };
        if key_class(&verb)? != journal.marker() { return Ok(Registration::Conflict); }
        let owner = journal.marker();
        let command_text = journal.command()?;
        let steps = [(HIDE_VALUE, ""), (OWNER_VALUE, owner.as_str()),
            ("MUIVerb", feature.label()), ("MultiSelectModel", "Single")];
        let names = child_names(&verb)?;
        let has_command = names.len() == 1 && names[0] == COMMAND;
        let command_complete = if has_command {
            let Some(command) = open_path(&verb, COMMAND, false)? else { return Ok(Registration::Conflict); };
            if key_class(&command)? != record.command_marker() || !child_names(&command)?.is_empty() {
                return Ok(Registration::Conflict);
            }
            if exact_values(&command, &[("", command_text.as_str())])? { true }
            else if exact_values(&command, &[])? { false } else { return Ok(Registration::Conflict); }
        } else if names.is_empty() { false } else { return Ok(Registration::Conflict); };

        // Only exact creation/removal prefixes; no arbitrary subsets, extra
        // values, changed command, links or unmarked child keys.
        let complete = has_command && command_complete && exact_values(&verb, &steps[1..])?;
        let staged = if has_command {
            exact_values(&verb, &steps)?
        } else {
            let mut matches = false;
            for length in 0..=steps.len() {
                if exact_values(&verb, &steps[..length])? { matches = true; break; }
            }
            matches
        };
        if !complete && !staged { return Ok(Registration::Conflict); }
        if record.phase == Phase::Active {
            if complete && (feature == IntegrationFeature::ContextMenu || is_registered_default(default_value)) {
                Ok(Registration::Owned(journal))
            } else {
                // An externally deleted/changed ACTIVE registration is not
                // an interrupted operation. Never infer recovery from shape.
                Ok(Registration::Conflict)
            }
        } else {
            Ok(Registration::Pending(journal))
        }
    }

    fn snapshot(&self) -> Result<Snapshot, String> {
        let user_other = nonowned_guard(&self.user)?;
        let machine_other = nonowned_guard(&self.machine)?;
        let effective_other = if let Some(root) = &self.effective { nonowned_guard(root)? }
            else { machine_other.clone() }; // test-only synthetic merged baseline
        let guard = GuardValues {
            user_folder: default_at(&self.user, FOLDER_SHELL)?,
            machine_directory: default_at(&self.machine, DIRECTORY_SHELL)?,
            machine_folder: default_at(&self.machine, FOLDER_SHELL)?,
            effective_other, machine_other, user_other,
        };
        let default_value = default_at(&self.user, DIRECTORY_SHELL)?;
        let mut foreign_user_override = false;
        for class in [DIRECTORY_SHELL, FOLDER_SHELL] {
            for verb in ["open", "explore"] {
                foreign_user_override |= exists(&self.user, &format!(r"{class}\{verb}"))?;
            }
        }
        let collision = |feature: IntegrationFeature| -> Result<bool, String> {
            let verb = feature.verb();
            Ok(exists(&self.machine, &format!(r"{DIRECTORY_SHELL}\{verb}"))?
                || exists(&self.machine, &format!(r"{FOLDER_SHELL}\{verb}"))?
                || exists(&self.user, &format!(r"{FOLDER_SHELL}\{verb}"))?)
        };
        let folder_default = self.inspect(IntegrationFeature::FolderDefault, &default_value)?;
        let context_menu = self.inspect(IntegrationFeature::ContextMenu, &default_value)?;
        let mut snapshot = Snapshot {
            default_value, guard, foreign_user_override,
            merged_view_conflict: false,
            folder_collision: collision(IntegrationFeature::FolderDefault)?,
            context_collision: collision(IntegrationFeature::ContextMenu)?,
            folder_default, context_menu,
        };
        if let Some(effective) = &self.effective {
            let expected = snapshot.default_value.as_ref().or(snapshot.guard.machine_directory.as_ref());
            snapshot.merged_view_conflict = default_at(effective, DIRECTORY_SHELL)?.as_ref() != expected;
            for feature in [IntegrationFeature::FolderDefault, IntegrationFeature::ContextMenu] {
                let path = format!(r"{DIRECTORY_SHELL}\{}", feature.verb());
                match snapshot.record(feature) {
                    Registration::Absent => snapshot.merged_view_conflict |= exists(effective, &path)?,
                    Registration::Owned(journal) => {
                        let Some(verb) = open_path(effective, &path, false)? else {
                            snapshot.merged_view_conflict = true;
                            continue;
                        };
                        let Some(command) = open_path(&verb, COMMAND, false)? else {
                            snapshot.merged_view_conflict = true;
                            continue;
                        };
                        if !exact_values(&verb, &[(OWNER_VALUE, journal.marker().as_str()),
                            ("MUIVerb", feature.label()), ("MultiSelectModel", "Single")])?
                            || { let names = child_names(&verb)?; names.len() != 1 || names[0] != COMMAND }
                            || !child_names(&command)?.is_empty()
                            || !exact_values(&command, &[("", journal.command()?.as_str())])? {
                            snapshot.merged_view_conflict = true;
                        }
                    }
                    _ => {},
                }
            }
        }
        Ok(snapshot)
    }

    fn effective_complete(&self, journal: &Journal) -> Result<bool, String> {
        let effective = self.effective.as_ref().unwrap_or(&self.user);
        let path = format!(r"{DIRECTORY_SHELL}\{}", journal.feature.verb());
        let Some(verb) = open_path(effective, &path, false)? else { return Ok(false); };
        let names = child_names(&verb)?;
        if names.len() != 1 || names[0] != COMMAND
            || !exact_values(&verb, &[(OWNER_VALUE, journal.marker().as_str()),
                ("MUIVerb", journal.feature.label()), ("MultiSelectModel", "Single")])? {
                return Ok(false);
        }
        let Some(command) = open_path(&verb, COMMAND, false)? else { return Ok(false); };
        Ok(child_names(&command)?.is_empty()
            && exact_values(&command, &[("", journal.command()?.as_str())])?)
    }

    fn effective_absent(&self, feature: IntegrationFeature) -> Result<bool, String> {
        let effective = self.effective.as_ref().unwrap_or(&self.user);
        Ok(!exists(effective, &format!(r"{DIRECTORY_SHELL}\{}", feature.verb()))?)
    }

    fn verify_stage(&self, record: &Record) -> Result<(), String> {
        let snapshot = self.snapshot()?;
        let owned = matches!(snapshot.record(record.journal.feature),
            Registration::Owned(j) | Registration::Pending(j) if j == &record.journal);
        if !owned || snapshot.guard != record.journal.guard || snapshot.merged_view_conflict
            || snapshot.foreign_user_override || snapshot.collision(record.journal.feature)
            || snapshot.default_value != record.journal.original_default {
            return Err("Staging changed effective existing shell state or ownership. Refusing further writes.".into());
        }
        Ok(())
    }

    fn register(&self, journal: &Journal) -> Result<(), String> {
        let original = self.snapshot()?;
        if original.default_value != journal.original_default || original.guard != journal.guard
            || original.record(journal.feature) != &Registration::Absent
            || !original.explicit_standard_default() || !original.safe_baseline()
            || original.collision(journal.feature) {
            return Err("Original checked shell baseline changed before registration.".into());
        }
        let record = self.make_record(journal)?;
        self.persist(&record)?;
        self.step("record")?;

        let shell = self.ensure_parent(&record)?;
        self.verify_stage(&record)?; // parent creation must not shadow existing handlers
        let verb = create_owned(&shell, journal.feature.verb(), &journal.marker())?;
        self.step("verb")?;
        self.verify_stage(&record)?;
        new_string(&verb, HIDE_VALUE, "")?;
        self.step("hidden")?;
        self.verify_stage(&record)?;
        new_string(&verb, OWNER_VALUE, &journal.marker())?;
        self.step("owner")?;
        self.verify_stage(&record)?;
        new_string(&verb, "MUIVerb", journal.feature.label())?;
        self.step("label")?;
        self.verify_stage(&record)?;
        new_string(&verb, "MultiSelectModel", "Single")?;
        self.verify_stage(&record)?;
        let command = create_owned(&verb, COMMAND, &record.command_marker())?;
        self.step("command-key")?;
        self.verify_stage(&record)?;
        new_string(&command, "", &journal.command()?)?;
        flush(&command)?;
        self.step("command")?;
        self.verify_stage(&record)?;
        remove_string(&verb, HIDE_VALUE, "")?;
        flush(&verb)?;
        self.step("published")?;
        self.verify_stage(&record)?;

        if journal.feature == IntegrationFeature::FolderDefault {
            if raw_value(&shell, "")? != journal.original_default {
                return Err("Default has changed; refusing overwrite.".into());
            }
            // Only now the named command is complete, visible, and durable.
            shell.set_value("", &DEFAULT_VERB).map_err(|e| err("Cannot publish owned default", e))?;
            flush(&shell)?;
            if raw_value(&shell, "")? != Some(RawValue::string(DEFAULT_VERB)) {
                return Err("Owned default did not read back exactly.".into());
            }
            self.step("default")?;
        }
        let actual = self.snapshot()?;
        if actual.record(journal.feature) != &Registration::Pending(journal.clone())
            || actual.guard != journal.guard || actual.merged_view_conflict
            || actual.foreign_user_override || actual.collision(journal.feature)
            || (journal.feature == IntegrationFeature::FolderDefault && !is_registered_default(&actual.default_value))
            || !self.effective_complete(journal)? {
            return Err("Published registration could not be fully verified.".into());
        }
        self.step("before-active")?;
        let mut active = record.clone();
        active.phase = Phase::Active;
        self.replace_record(&record, &active)?;
        if self.snapshot()?.record(journal.feature) != &Registration::Owned(journal.clone()) {
            return Err("Active durable state readback did not match complete registration.".into());
        }
        self.step("active")?;
        Ok(())
    }

    fn remove_owned_parents(&self, record: &Record) -> Result<(), String> {
        let other = if record.journal.feature == IntegrationFeature::FolderDefault {
            IntegrationFeature::ContextMenu
        } else { IntegrationFeature::FolderDefault };
        if self.record(other)?.is_some() { return Ok(()); } // shared record inherits marks
        if let Some(directory) = open_path(&self.user, "Directory", true)? {
            if let (Some(shell), Some(marker)) = (open_path(&directory, "shell", true)?, &record.parents.shell) {
                if key_class(&shell)? != *marker { return Err("Owned shell parent marker changed.".into()); }
                if empty(&shell)? {
                    drop(shell); directory.delete_subkey("shell").map_err(|e| err("Cannot remove exact empty owned shell parent", e))?;
                }
            }
            if let Some(marker) = &record.parents.directory {
                if key_class(&directory)? != *marker { return Err("Owned Directory parent marker changed.".into()); }
                if empty(&directory)? {
                    drop(directory); self.user.delete_subkey("Directory").map_err(|e| err("Cannot remove exact empty owned Directory parent", e))?;
                }
            }
        }
        Ok(())
    }

    fn restore(&self, journal: &Journal) -> Result<(), String> {
        let feature = journal.feature;
        let mut record = self.record(feature)?.ok_or("No durable recovery record.")?;
        if record.journal != *journal { return Err("Recovery record has changed.".into()); }
        let before = self.snapshot()?;
        if !before.feature_status(feature, None).recovery_available {
            return Err("Recovery cannot prove exact ownership or original default baseline.".into());
        }
        if record.phase != Phase::Restoring {
            let mut updated = record.clone();
            updated.phase = Phase::Restoring;
            if feature == IntegrationFeature::ContextMenu && record.phase == Phase::Active {
                updated.journal.original_default = before.default_value.clone();
            }
            updated.validate(feature)?;
            // Must be durably restoring before any default or verb mutation.
            self.replace_record(&record, &updated)?;
            record = updated;
        }
        self.step("restoring")?;
        // A context restore captures the exact selector *at restore start*;
        // it never writes that selector, even if an independent default was
        // enabled/disabled since the menu was originally registered.
        let journal = &record.journal;
        if let Some(shell) = open_path(&self.user, DIRECTORY_SHELL, true)? {
            if feature == IntegrationFeature::FolderDefault {
                let current = raw_value(&shell, "")?;
                if is_registered_default(&current) {
                    match &journal.original_default {
                        Some(raw) if raw.kind == REG_SZ as u32 => {
                            shell.set_raw_value("", &RegValue { vtype: REG_SZ, bytes: Cow::Owned(raw.bytes.clone()) })
                                .map_err(|e| err("Cannot restore exact original default", e))?;
                        }
                        None => shell.delete_value("").map_err(|e| err("Cannot restore originally absent default", e))?,
                        _ => return Err("Original default type is not safe.".into()),
                    }
                    flush(&shell)?;
                    if raw_value(&shell, "")? != journal.original_default { return Err("Original default readback mismatch.".into()); }
                } else if current != journal.original_default {
                    return Err("Default changed externally; refusing restore.".into());
                }
            }
            self.step("restore-default")?;

            let now = self.snapshot()?;
            if !matches!(now.record(feature), Registration::Owned(j) | Registration::Pending(j) if j == journal)
                || !journal.guard.direct_matches(&now.guard)
                || now.default_value != journal.original_default {
                return Err("Ownership or selector changed before removing static verb.".into());
            }
            if let Some(verb) = open_path(&shell, feature.verb(), true)? {
                if raw_value(&shell, "")? != journal.original_default {
                    return Err("Folder selector changed before own verb removal.".into());
                }
                if key_class(&verb)? != journal.marker() { return Err("Verb owner class changed.".into()); }
                if let Some(command) = open_path(&verb, COMMAND, true)? {
                    if raw_value(&verb, HIDE_VALUE)?.is_none() { new_string(&verb, HIDE_VALUE, "")?; }
                    self.step("restore-hidden")?;
                    if key_class(&command)? != record.command_marker() || !child_names(&command)?.is_empty()
                        || !(exact_values(&command, &[])? || exact_values(&command, &[("", journal.command()?.as_str())])?) {
                        return Err("Command changed externally; refusing deletion.".into());
                    }
                    if raw_value(&shell, "")? != journal.original_default {
                        return Err("Folder selector changed before own command removal.".into());
                    }
                    drop(command);
                    verb.delete_subkey(COMMAND).map_err(|e| err("Cannot remove exact owned command", e))?;
                    self.step("restore-command")?;
                }
                // Re-read exact prefix before nonrecursive leaf deletion.
                if !matches!(self.inspect(feature, &default_at(&self.user, DIRECTORY_SHELL)?)?, Registration::Pending(j) if j == *journal)
                    || !child_names(&verb)?.is_empty() || key_class(&verb)? != journal.marker()
                    || raw_value(&shell, "")? != journal.original_default {
                    return Err("Owned verb changed before leaf removal.".into());
                }
                drop(verb);
                shell.delete_subkey(feature.verb()).map_err(|e| err("Cannot remove exact owned verb", e))?;
            }
            flush(&shell)?;
        } else if feature == IntegrationFeature::FolderDefault && journal.original_default.is_some() {
            return Err("Previously existing original shell default is missing.".into());
        }
        self.step("restore-verb")?;
        self.remove_owned_parents(&record)?;
        flush(&self.user)?;
        self.step("restore-parents")?;
        let restored = self.snapshot()?;
        if restored.guard != journal.guard || restored.merged_view_conflict || restored.foreign_user_override
            || restored.collision(feature) || !matches!(restored.record(feature), Registration::Pending(j) if j == journal)
            || !self.effective_absent(feature)?
            || restored.default_value != journal.original_default {
            return Err("Restored effective registry state differs; durable recovery record retained.".into());
        }
        self.remove_record(&record)?;
        Ok(())
    }
}

fn token() -> Result<String, String> {
    let id = unsafe { CoCreateGuid() }.map_err(|e| e.to_string())?;
    let suffix: String = id.data4.iter().map(|b| format!("{b:02x}")).collect();
    Ok(format!("{:08x}{:04x}{:04x}{suffix}", id.data1, id.data2, id.data3))
}
fn current_target() -> Result<String, String> {
    let executable = std::env::current_exe().map_err(|e| e.to_string())?;
    let path = executable.to_str().ok_or("Executable path cannot be represented without loss.")?;
    let path = path.strip_prefix(r"\\?\").unwrap_or(path);
    directory_command(path)?;
    let root = wide(&format!("{}:\\", &path[..1]));
    if unsafe { GetDriveTypeW(PCWSTR(root.as_ptr())) } != 3 {
        return Err("Only an ordinary local fixed drive executable is eligible.".into());
    }
    for (index, part) in Path::new(path).ancestors().enumerate() {
        let metadata = fs::symlink_metadata(part).map_err(|e| e.to_string())?;
        if metadata.file_attributes() & REPARSE_POINT != 0
            || (index == 0 && !metadata.is_file()) || (index > 0 && !metadata.is_dir()) {
            return Err("Portable executable or ancestor is a reparse point or not ordinary.".into());
        }
    }
    Ok(path.into())
}
fn notify_shell() {
    #[link(name = "shell32")]
    extern "system" { fn SHChangeNotify(event: i32, flags: u32, item1: *const c_void, item2: *const c_void); }
    unsafe { SHChangeNotify(0x0800_0000, 0, ptr::null(), ptr::null()) };
}
pub(super) fn status() -> Result<IntegrationStatus, String> {
    let _lock = OperationLock::acquire()?;
    Ok(Registry::production(false)?.snapshot()?.status(current_target().ok().as_deref()))
}
pub(super) fn set(feature: IntegrationFeature, enabled: bool) -> Result<IntegrationStatus, String> {
    let _lock = OperationLock::acquire()?;
    let registry = Registry::production(true)?;
    let target = current_target().ok();
    let plan = plan_feature(&registry.snapshot()?, feature, enabled, target.as_deref(), &token()?)?;
    for change in plan.changes {
        match change {
            Change::Register(journal) => {
                if let Err(error) = registry.register(&journal) {
                    // User requested a complete operation, so attempt exact
                    // same-operation rollback if ownership still proves it.
                    let recovery = registry.snapshot().ok()
                        .filter(|snap| snap.feature_status(feature, None).recovery_available
                            && matches!(snap.record(feature), Registration::Pending(j) | Registration::Owned(j) if j == &journal))
                        .map(|_| registry.restore(&journal));
                    notify_shell();
                    return Err(match recovery {
                        Some(Ok(())) => format!("{error} Original state restored."),
                        Some(Err(e)) => format!("{error} Recovery still required: {e}"),
                        None => format!("{error} Refresh status; no unverified cleanup was attempted."),
                    });
                }
            }
            Change::Restore(journal) => {
                let result = registry.restore(&journal);
                notify_shell();
                result?;
            }
        }
    }
    notify_shell();
    let actual = registry.snapshot()?;
    if actual != plan.expected { return Err("Final registry readback differs; refresh status.".into()); }
    Ok(actual.status(target.as_deref()))
}
pub(super) fn restore_all() -> Result<IntegrationStatus, String> {
    let _lock = OperationLock::acquire()?;
    let registry = Registry::production(true)?;
    let target = current_target().ok();
    // Each recovery is durable independently, not an atomic combined
    // operation. Resolve a verified interrupted feature first, then re-read
    // and plan each remaining exact registration with current state.
    for _ in 0..2 {
        let current = registry.snapshot()?;
        let feature = [IntegrationFeature::FolderDefault, IntegrationFeature::ContextMenu].into_iter()
            .find(|f| matches!(current.record(*f), Registration::Pending(_)))
            .or_else(|| [IntegrationFeature::FolderDefault, IntegrationFeature::ContextMenu].into_iter()
                .find(|f| matches!(current.record(*f), Registration::Owned(_))));
        let Some(feature) = feature else { break; };
        let plan = plan_feature(&current, feature, false, target.as_deref(), "")?;
        for change in plan.changes {
            if let Change::Restore(journal) = change {
                let result = registry.restore(&journal);
                notify_shell();
                result?;
            }
        }
    }
    let final_snapshot = registry.snapshot()?;
    if [IntegrationFeature::FolderDefault, IntegrationFeature::ContextMenu].into_iter()
        .any(|f| !matches!(final_snapshot.record(f), Registration::Absent)) {
        return Err("Some shell integration state remains or conflicts; refresh status for exact ownership and recovery availability.".into());
    }
    Ok(final_snapshot.status(target.as_deref()))
}

#[cfg(test)]
mod tests {
    use super::*;
    const TARGET: &str = r"D:\Synthetic Tool\SigmaPersonalV25.exe";

    // Real ordinary Windows APIs, exclusively inside a new private HKCU
    // Software\SigmaPersonalV25Test\<GUID> fixture. Never opens HKCR/Classes.
    struct Sandbox {
        parent: RegKey,
        name: String,
        root: RegKey,
    }
    impl Sandbox {
        fn new() -> Self {
            let hkcu = RegKey::predef(HKEY_CURRENT_USER);
            let software = hkcu.open_subkey_with_flags("Software", KEY_READ | KEY_WRITE).unwrap();
            let parent = match open_path(&software, "SigmaPersonalV25Test", true).unwrap() {
                Some(key) => key,
                None => {
                    let (key, disp) = software.create_subkey_with_flags("SigmaPersonalV25Test", KEY_READ | KEY_WRITE).unwrap();
                    assert_eq!(disp, winreg::enums::REG_CREATED_NEW_KEY);
                    key
                }
            };
            let name = token().unwrap();
            let root = create_owned(&parent, &name, &format!("synthetic-v25:{name}")).unwrap();
            let user = create_owned(&root, "User", "synthetic-user").unwrap();
            let machine = create_owned(&root, "Machine", "synthetic-machine").unwrap();
            let private = create_owned(&root, "Private", "synthetic-private").unwrap();
            let directory = create_owned(&machine, "Directory", "synthetic-directory").unwrap();
            let shell = create_owned(&directory, "shell", "synthetic-shell").unwrap();
            shell.set_value("", &"none").unwrap();
            let _other = create_owned(&shell, "unrelated-action", "synthetic-foreign").unwrap();
            let folder = create_owned(&machine, "Folder", "synthetic-folder").unwrap();
            let folder_shell = create_owned(&folder, "shell", "synthetic-folder-shell").unwrap();
            for verb in ["open", "explore"] {
                let verb_key = create_owned(&folder_shell, verb, "synthetic-canonical-verb").unwrap();
                let command = create_owned(&verb_key, COMMAND, "synthetic-canonical-command").unwrap();
                command.set_value("", &"synthetic command, never executed").unwrap();
            }
            flush(&root).unwrap();
            drop(user); drop(private);
            Self { parent, name, root }
        }
        fn registry(&self) -> Registry {
            Registry {
                user: open_path(&self.root, "User", true).unwrap().unwrap(),
                machine: open_path(&self.root, "Machine", true).unwrap().unwrap(),
                private: open_path(&self.root, "Private", true).unwrap().unwrap(),
                // The synthetic test models machine fallback; it does not
                // claim actual HKCR merge or Explorer acceptance.
                effective: None,
                fault: std::cell::Cell::new(None),
            }
        }
        fn snapshot(&self) -> Snapshot { self.registry().snapshot().unwrap() }
        fn clean(self) {
            let Sandbox { parent, name, root } = self;
            // Exact test-owned known leaves only; never recursive removal.
            assert_eq!(key_class(&root).unwrap(), format!("synthetic-v25:{name}"));
            let user = open_path(&root, "User", true).unwrap().unwrap();
            assert!(empty(&user).unwrap() || !exists(&user, "Directory").unwrap());
            assert!(empty(&user).unwrap());
            drop(user);
            root.delete_subkey("User").unwrap();
            let private = open_path(&root, "Private", true).unwrap().unwrap();
            if let Some(journal) = open_path(&private, PRIVATE_ROOT, false).unwrap() {
                assert!(empty(&journal).unwrap());
                drop(journal);
                private.delete_subkey(PRIVATE_ROOT).unwrap();
            }
            assert!(empty(&private).unwrap());
            drop(private);
            root.delete_subkey("Private").unwrap();
            let machine = open_path(&root, "Machine", true).unwrap().unwrap();
            let dir = open_path(&machine, "Directory", true).unwrap().unwrap();
            let shell = open_path(&dir, "shell", true).unwrap().unwrap();
            let other = open_path(&shell, "unrelated-action", false).unwrap().unwrap();
            assert_eq!(key_class(&other).unwrap(), "synthetic-foreign");
            assert!(empty(&other).unwrap());
            drop(other);
            shell.delete_subkey("unrelated-action").unwrap();
            assert!(exact_values(&shell, &[("", "none")]).unwrap() && child_names(&shell).unwrap().is_empty());
            drop(shell); dir.delete_subkey("shell").unwrap();
            assert!(empty(&dir).unwrap());
            drop(dir); machine.delete_subkey("Directory").unwrap();
            let folder = open_path(&machine, "Folder", true).unwrap().unwrap();
            let shell = open_path(&folder, "shell", true).unwrap().unwrap();
            for name in ["open", "explore"] {
                let verb = open_path(&shell, name, true).unwrap().unwrap();
                let command = open_path(&verb, COMMAND, false).unwrap().unwrap();
                assert_eq!(key_class(&command).unwrap(), "synthetic-canonical-command");
                assert!(exact_values(&command, &[("", "synthetic command, never executed")]).unwrap()
                    && child_names(&command).unwrap().is_empty());
                drop(command); verb.delete_subkey(COMMAND).unwrap();
                assert!(empty(&verb).unwrap()); drop(verb); shell.delete_subkey(name).unwrap();
            }
            assert!(empty(&shell).unwrap()); drop(shell); folder.delete_subkey("shell").unwrap();
            assert!(empty(&folder).unwrap()); drop(folder); machine.delete_subkey("Folder").unwrap();
            assert!(empty(&machine).unwrap()); drop(machine); root.delete_subkey("Machine").unwrap();
            assert!(empty(&root).unwrap()); drop(root); parent.delete_subkey(&name).unwrap();
        }
    }
    fn register(registry: &Registry, feature: IntegrationFeature) -> Result<(), String> {
        let plan = plan_feature(&registry.snapshot()?, feature, true, Some(TARGET), &token()?)?;
        for change in plan.changes { if let Change::Register(journal) = change { registry.register(&journal)?; } }
        Ok(())
    }
    fn restore(registry: &Registry, feature: IntegrationFeature) -> Result<(), String> {
        let plan = plan_feature(&registry.snapshot()?, feature, false, None, "")?;
        for change in plan.changes { if let Change::Restore(journal) = change { registry.restore(&journal)?; } }
        Ok(())
    }

    #[test]
    fn isolated_native_registry_write_ahead_each_interruption_and_moved_restore() {
        let sandbox = Sandbox::new();
        let baseline = sandbox.snapshot();
        assert!(baseline.explicit_standard_default());
        assert!(baseline.default_value.is_none());
        for stage in ["record", "directory", "shell", "verb", "hidden", "owner", "label",
            "command-key", "command", "published", "default", "before-active"] {
            {
                let registry = sandbox.registry();
                registry.fault.set(Some(stage));
                assert!(register(&registry, IntegrationFeature::FolderDefault).is_err(), "{stage}");
            }
            // Fresh handles simulate restarting after interruption.
            let registry = sandbox.registry();
            let pending = registry.snapshot().unwrap();
            assert!(matches!(&pending.folder_default, Registration::Pending(_)), "{stage}");
            assert_eq!(pending.status(Some(TARGET)).folder_default.state, "recoveryRequired", "{stage}");
            assert!(pending.status(Some(TARGET)).folder_default.recovery_available, "{stage}");
            if matches!(stage, "default" | "before-active") {
                assert_eq!(pending.default_value, Some(RawValue::string(DEFAULT_VERB)), "{stage}");
                let record = registry.record(IntegrationFeature::FolderDefault).unwrap().unwrap();
                assert!(registry.effective_complete(&record.journal).unwrap(), "Default pointer must reference a complete command");
                assert_eq!(record.phase, Phase::Enabling);
            } else {
                assert_eq!(pending.default_value, baseline.default_value, "{stage}");
            }
            restore(&registry, IntegrationFeature::FolderDefault).unwrap_or_else(|e| panic!("{stage}: {e}"));
            assert_eq!(registry.snapshot().unwrap(), baseline, "{stage}");
        }
        register(&sandbox.registry(), IntegrationFeature::FolderDefault).unwrap();
        assert_eq!(sandbox.snapshot().status(None).folder_default.state, "recoveryRequired");
        restore(&sandbox.registry(), IntegrationFeature::FolderDefault).unwrap();
        assert_eq!(sandbox.snapshot(), baseline);
        sandbox.clean();
    }

    #[test]
    fn isolated_native_registry_independent_toggles_and_restore_phase_interruptions() {
        let sandbox = Sandbox::new();
        let baseline = sandbox.snapshot();
        register(&sandbox.registry(), IntegrationFeature::FolderDefault).unwrap();
        register(&sandbox.registry(), IntegrationFeature::ContextMenu).unwrap();
        restore(&sandbox.registry(), IntegrationFeature::FolderDefault).unwrap();
        assert!(matches!(sandbox.snapshot().context_menu, Registration::Owned(_)));
        {
            let registry = sandbox.registry();
            registry.fault.set(Some("restore-hidden"));
            assert!(restore(&registry, IntegrationFeature::ContextMenu).is_err());
        }
        // Context created while default was owned, then default turned off.
        // Restore phase durably captures actual absent selector, not history.
        let registry = sandbox.registry();
        let interrupted = registry.snapshot().unwrap();
        assert!(matches!(&interrupted.context_menu, Registration::Pending(_)));
        assert_eq!(interrupted.status(Some(TARGET)).context_menu.state, "recoveryRequired");
        assert_eq!(interrupted.default_value, baseline.default_value);
        restore(&registry, IntegrationFeature::ContextMenu).unwrap();
        assert_eq!(registry.snapshot().unwrap(), baseline);
        drop(registry);

        // Opposite activation/restoration order preserves shared parents.
        register(&sandbox.registry(), IntegrationFeature::ContextMenu).unwrap();
        register(&sandbox.registry(), IntegrationFeature::FolderDefault).unwrap();
        restore(&sandbox.registry(), IntegrationFeature::ContextMenu).unwrap();
        assert!(matches!(sandbox.snapshot().folder_default, Registration::Owned(_)));
        restore(&sandbox.registry(), IntegrationFeature::FolderDefault).unwrap();
        assert_eq!(sandbox.snapshot(), baseline);

        for stage in ["restoring", "restore-default", "restore-hidden", "restore-command", "restore-verb", "restore-parents"] {
            register(&sandbox.registry(), IntegrationFeature::FolderDefault).unwrap();
            {
                let registry = sandbox.registry();
                registry.fault.set(Some(stage));
                assert!(restore(&registry, IntegrationFeature::FolderDefault).is_err(), "{stage}");
            }
            let registry = sandbox.registry();
            let interrupted = registry.snapshot().unwrap();
            assert!(matches!(&interrupted.folder_default, Registration::Pending(_)), "{stage}");
            assert_eq!(interrupted.status(Some(TARGET)).folder_default.state, "recoveryRequired", "{stage}");
            if stage != "restoring" { assert_eq!(interrupted.default_value, baseline.default_value, "{stage}"); }
            assert_eq!(registry.record(IntegrationFeature::FolderDefault).unwrap().unwrap().phase, Phase::Restoring);
            restore(&registry, IntegrationFeature::FolderDefault).unwrap_or_else(|e| panic!("{stage}: {e}"));
            assert_eq!(registry.snapshot().unwrap(), baseline, "{stage}");
        }
        sandbox.clean();
    }

    #[test]
    fn isolated_native_registry_active_external_deletion_conflicts_not_pending() {
        let sandbox = Sandbox::new();
        let baseline = sandbox.snapshot();
        register(&sandbox.registry(), IntegrationFeature::ContextMenu).unwrap();
        {
            let registry = sandbox.registry();
            let record = registry.record(IntegrationFeature::ContextMenu).unwrap().unwrap();
            assert_eq!(record.phase, Phase::Active);
            let shell = open_path(&registry.user, DIRECTORY_SHELL, true).unwrap().unwrap();
            let verb = open_path(&shell, MENU_VERB, true).unwrap().unwrap();
            let command = open_path(&verb, COMMAND, false).unwrap().unwrap();
            assert_eq!(key_class(&command).unwrap(), record.command_marker());
            drop(command); verb.delete_subkey(COMMAND).unwrap(); // external synthetic damage
            let conflict = registry.snapshot().unwrap();
            assert_eq!(conflict.context_menu, Registration::Conflict);
            assert!(restore(&registry, IntegrationFeature::ContextMenu).is_err());
            assert_eq!(registry.snapshot().unwrap(), conflict);
            // Repair only the synthetic test's removed leaf, then verify clean restore.
            let recreated = create_owned(&verb, COMMAND, &record.command_marker()).unwrap();
            new_string(&recreated, "", &record.journal.command().unwrap()).unwrap();
            drop(recreated); drop(verb); drop(shell);
            restore(&registry, IntegrationFeature::ContextMenu).unwrap();
        }
        assert_eq!(sandbox.snapshot(), baseline);
        sandbox.clean();
    }

    #[test]
    fn isolated_native_registry_foreign_raw_default_and_override_refuse_mutation() {
        let sandbox = Sandbox::new();
        let baseline = sandbox.snapshot();
        let registry = sandbox.registry();
        let dir = create_owned(&registry.user, "Directory", "synthetic-external-directory").unwrap();
        let shell = create_owned(&dir, "shell", "synthetic-external-shell").unwrap();
        shell.set_raw_value("", &RegValue { vtype: REG_BINARY, bytes: Cow::Owned(vec![1, 2, 3]) }).unwrap();
        let foreign = create_owned(&shell, "open", "synthetic-external-handler").unwrap();
        foreign.set_value("", &"synthetic existing handler").unwrap();
        let before = registry.snapshot().unwrap();
        assert!(before.foreign_user_override);
        for feature in [IntegrationFeature::FolderDefault, IntegrationFeature::ContextMenu] {
            assert!(register(&registry, feature).is_err());
        }
        assert_eq!(registry.snapshot().unwrap(), before);
        assert!(exact_values(&foreign, &[("", "synthetic existing handler")]).unwrap() && child_names(&foreign).unwrap().is_empty());
        drop(foreign); shell.delete_subkey("open").unwrap();
        assert_eq!(raw_value(&shell, "").unwrap(), before.default_value);
        shell.delete_value("").unwrap();
        assert!(empty(&shell).unwrap()); drop(shell); dir.delete_subkey("shell").unwrap();
        assert!(empty(&dir).unwrap()); drop(dir); registry.user.delete_subkey("Directory").unwrap();
        assert_eq!(registry.snapshot().unwrap(), baseline);
        drop(registry); sandbox.clean();
    }

    #[test]
    fn isolated_native_registry_preserves_preexisting_regular_parent_and_raw_default() {
        let sandbox = Sandbox::new();
        let baseline = sandbox.snapshot();
        let registry = sandbox.registry();
        let directory = create_owned(&registry.user, "Directory", "synthetic-preexisting-dir").unwrap();
        let shell = create_owned(&directory, "shell", "synthetic-preexisting-shell").unwrap();
        shell.set_value("", &"open").unwrap();
        let other = create_owned(&shell, "unrelated-existing", "synthetic-existing-action").unwrap();
        other.set_value("", &"synthetic unrelated label").unwrap();
        let prior = registry.snapshot().unwrap();
        assert_eq!(prior.default_value, Some(RawValue::string("open")));
        register(&registry, IntegrationFeature::FolderDefault).unwrap();
        assert_eq!(raw_value(&shell, "").unwrap(), Some(RawValue::string(DEFAULT_VERB)));
        restore(&registry, IntegrationFeature::FolderDefault).unwrap();
        assert_eq!(registry.snapshot().unwrap(), prior);
        register(&registry, IntegrationFeature::ContextMenu).unwrap();
        restore(&registry, IntegrationFeature::ContextMenu).unwrap();
        assert_eq!(registry.snapshot().unwrap(), prior);
        assert_eq!(key_class(&directory).unwrap(), "synthetic-preexisting-dir");
        assert_eq!(key_class(&shell).unwrap(), "synthetic-preexisting-shell");
        assert_eq!(key_class(&other).unwrap(), "synthetic-existing-action");
        assert!(exact_values(&other, &[("", "synthetic unrelated label")]).unwrap());
        assert!(child_names(&other).unwrap().is_empty());
        drop(other); shell.delete_subkey("unrelated-existing").unwrap();
        assert_eq!(raw_value(&shell, "").unwrap(), Some(RawValue::string("open")));
        shell.delete_value("").unwrap();
        assert!(empty(&shell).unwrap()); drop(shell); directory.delete_subkey("shell").unwrap();
        assert!(empty(&directory).unwrap()); drop(directory); registry.user.delete_subkey("Directory").unwrap();
        assert_eq!(registry.snapshot().unwrap(), baseline);
        drop(registry); sandbox.clean();
    }

}
