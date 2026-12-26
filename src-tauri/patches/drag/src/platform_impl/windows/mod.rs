// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

// Copyright 2023-2023 CrabNebula Ltd.
// SPDX-License-Identifier: Apache-2.0
// SPDX-License-Identifier: MIT

use raw_window_handle::{HasWindowHandle, RawWindowHandle};

use crate::{CursorPosition, DragItem, DragMode, DragResult, Image, Options};

use std::{
    ffi::c_void,
    iter::once,
    os::windows::ffi::OsStrExt,
    path::{Path, PathBuf},
    sync::Once,
};
use windows::{
    core::*,
    Win32::{
        Foundation::*,
        Graphics::Gdi::{GetObjectW, BITMAP},
        System::Com::*,
        System::Memory::*,
        System::Ole::{DoDragDrop, OleInitialize, ReleaseStgMedium},
        System::Ole::{
            IDropSource, IDropSource_Impl, CF_HDROP, DROPEFFECT, DROPEFFECT_COPY, DROPEFFECT_MOVE,
        },
        System::SystemServices::{MK_LBUTTON, MODIFIERKEYS_FLAGS},
        Storage::FileSystem::GetDriveTypeW,
        UI::{
            Shell::{
                BHID_DataObject, CLSID_DragDropHelper, Common, IDragSourceHelper, IShellItem,
                IShellItemArray, SHCreateItemFromParsingName, SHCreateStdEnumFmtEtc,
                SHCreateShellItemArrayFromIDLists, SHGetIDListFromObject, DROPFILES, SHDRAGIMAGE,
            },
            WindowsAndMessaging::GetCursorPos,
        },
    },
};

mod image;

const REMOTE_DRIVE_TYPE: u32 = 4;

static mut OLE_RESULT: Result<()> = Ok(());
static OLE_UNINITIALIZE: Once = Once::new();
fn init_ole() {
    OLE_UNINITIALIZE.call_once(|| {
        unsafe {
            OLE_RESULT = OleInitialize(Some(std::ptr::null_mut()));
        }
        // I guess we never deinitialize for now?
        // OleUninitialize
    });
}

#[implement(IDataObject)]
struct DataObject {
    files: Vec<PathBuf>,
    inner_shell_obj: Option<IDataObject>,
}

#[implement(IDropSource)]
struct DropSource(());

#[implement(IDropSource)]
struct DummyDropSource(());

impl DropSource {
    fn new() -> Self {
        Self(())
    }
}

#[allow(non_snake_case)]
impl IDropSource_Impl for DropSource {
    fn QueryContinueDrag(&self, fescapepressed: BOOL, grfkeystate: MODIFIERKEYS_FLAGS) -> HRESULT {
        if fescapepressed.as_bool() {
            DRAGDROP_S_CANCEL
        } else if (grfkeystate & MK_LBUTTON) == MODIFIERKEYS_FLAGS(0) {
            DRAGDROP_S_DROP
        } else {
            S_OK
        }
    }

    fn GiveFeedback(&self, _dweffect: DROPEFFECT) -> HRESULT {
        DRAGDROP_S_USEDEFAULTCURSORS
    }
}

impl DummyDropSource {
    fn new() -> Self {
        Self(())
    }
}

#[allow(non_snake_case)]
impl IDropSource_Impl for DummyDropSource {
    fn QueryContinueDrag(&self, fescapepressed: BOOL, grfkeystate: MODIFIERKEYS_FLAGS) -> HRESULT {
        if fescapepressed.as_bool() || (grfkeystate & MK_LBUTTON) == MODIFIERKEYS_FLAGS(0) {
            DRAGDROP_S_CANCEL
        } else {
            S_OK
        }
    }

    fn GiveFeedback(&self, _dweffect: DROPEFFECT) -> HRESULT {
        DRAGDROP_S_USEDEFAULTCURSORS
    }
}

impl DataObject {
    fn from_paths(hdrop_paths: Vec<PathBuf>, inner_shell_obj: Option<IDataObject>) -> Self {
        Self {
            files: hdrop_paths,
            inner_shell_obj,
        }
    }

    fn hdrop_format() -> FORMATETC {
        FORMATETC {
            cfFormat: CF_HDROP.0,
            ptd: std::ptr::null_mut(),
            dwAspect: DVASPECT_CONTENT.0,
            lindex: -1,
            tymed: TYMED_HGLOBAL.0 as u32,
        }
    }

    fn hdrop_request(pformatetc: *const FORMATETC) -> Option<HRESULT> {
        let Some(format) = (unsafe { pformatetc.as_ref() }) else {
            return Some(E_INVALIDARG);
        };
        if format.cfFormat != CF_HDROP.0 {
            return None;
        }
        Some(if !format.ptd.is_null() {
            DV_E_FORMATETC
        } else if format.dwAspect != DVASPECT_CONTENT.0 {
            DV_E_DVASPECT
        } else if format.lindex != -1 {
            DV_E_LINDEX
        } else if format.tymed & TYMED_HGLOBAL.0 as u32 == 0 {
            DV_E_TYMED
        } else {
            S_OK
        })
    }

    fn shell(&self) -> Result<&IDataObject> {
        self.inner_shell_obj.as_ref().ok_or_else(|| {
            Error::new(DV_E_FORMATETC, HSTRING::new())
        })
    }

    fn clone_drop_hglobal(&self) -> Result<HGLOBAL> {
        let mut buffer = Vec::new();
        for path in &self.files {
            let wide_path: Vec<u16> = path.as_os_str().encode_wide().chain(once(0)).collect();
            buffer.extend(wide_path);
        }
        buffer.push(0);
        let size = std::mem::size_of::<DROPFILES>() + buffer.len() * 2;
        let handle = get_hglobal(size, buffer)?;
        Ok(handle)
    }
}

#[allow(non_snake_case)]
impl IDataObject_Impl for DataObject {
    fn GetData(&self, pformatetc: *const FORMATETC) -> Result<STGMEDIUM> {
        unsafe {
            if let Some(status) = Self::hdrop_request(pformatetc) {
                status.ok()?;
                Ok(STGMEDIUM {
                    tymed: TYMED_HGLOBAL.0 as u32,
                    u: STGMEDIUM_0 {
                        hGlobal: self.clone_drop_hglobal()?,
                    },
                    pUnkForRelease: std::mem::ManuallyDrop::new(None),
                })
            } else {
                self.shell()?.GetData(pformatetc)
            }
        }
    }

    fn GetDataHere(&self, pformatetc: *const FORMATETC, pmedium: *mut STGMEDIUM) -> Result<()> {
        unsafe { self.shell()?.GetDataHere(pformatetc, pmedium) }
    }

    fn QueryGetData(&self, pformatetc: *const FORMATETC) -> HRESULT {
        unsafe {
            if let Some(status) = Self::hdrop_request(pformatetc) {
                status
            } else if let Some(shell) = &self.inner_shell_obj {
                shell.QueryGetData(pformatetc)
            } else {
                DV_E_FORMATETC
            }
        }
    }

    fn GetCanonicalFormatEtc(
        &self,
        pformatectin: *const FORMATETC,
        pformatetcout: *mut FORMATETC,
    ) -> HRESULT {
        unsafe {
            if let Some(shell) = &self.inner_shell_obj {
                shell.GetCanonicalFormatEtc(pformatectin, pformatetcout)
            } else {
                E_NOTIMPL
            }
        }
    }

    fn SetData(
        &self,
        pformatetc: *const FORMATETC,
        pmedium: *const STGMEDIUM,
        frelease: BOOL,
    ) -> Result<()> {
        unsafe { self.shell()?.SetData(pformatetc, pmedium, frelease) }
    }

    fn EnumFormatEtc(&self, dwdirection: u32) -> Result<IEnumFORMATETC> {
        // Advertise the format we actually render, even if shell PIDL binding
        // failed. Preserve ordinary shell formats (including drag images) where
        // available; never advertise a shell alternative CF_HDROP.
        if dwdirection != DATADIR_GET.0 as u32 {
            return unsafe { self.shell()?.EnumFormatEtc(dwdirection) };
        }
        let mut formats = vec![Self::hdrop_format()];
        unsafe {
            if let Some(shell) = &self.inner_shell_obj {
                if let Ok(enumerator) = shell.EnumFormatEtc(dwdirection) {
                    loop {
                        let mut candidate = [FORMATETC::default()];
                        let mut fetched = 0;
                        let result = enumerator.Next(&mut candidate, Some(&mut fetched));
                        if result.is_err() || fetched != 1 {
                            break;
                        }
                        let format = candidate[0];
                        // Target-device-specific media are not used by this
                        // filesystem drag wrapper. COM owns the allocation.
                        if !format.ptd.is_null() {
                            CoTaskMemFree(Some(format.ptd.cast()));
                            continue;
                        }
                        if format.cfFormat != CF_HDROP.0 {
                            formats.push(format);
                        }
                    }
                }
            }
            SHCreateStdEnumFmtEtc(&formats)
        }
    }

    fn DAdvise(
        &self,
        _pformatetc: *const FORMATETC,
        _advf: u32,
        _padvsink: Option<&IAdviseSink>,
    ) -> Result<u32> {
        Err(Error::new(OLE_E_ADVISENOTSUPPORTED, HSTRING::new()))
    }

    fn DUnadvise(&self, _dwconnection: u32) -> Result<()> {
        Err(Error::new(OLE_E_ADVISENOTSUPPORTED, HSTRING::new()))
    }

    fn EnumDAdvise(&self) -> Result<IEnumSTATDATA> {
        Err(Error::new(OLE_E_ADVISENOTSUPPORTED, HSTRING::new()))
    }
}

pub fn start_drag<W: HasWindowHandle, F: Fn(DragResult, CursorPosition) + Send + 'static>(
    handle: &W,
    item: DragItem,
    image: Image,
    on_drop_callback: F,
    options: Options,
) -> crate::Result<()> {
    if let Ok(RawWindowHandle::Win32(_w)) = handle.window_handle().map(|h| h.as_raw()) {
        match item {
            DragItem::Files(files) => {
                init_ole();
                unsafe {
                    #[allow(static_mut_refs)]
                    if let Err(e) = &OLE_RESULT {
                        return Err(e.clone().into());
                    }
                }

                let mut shell_paths = Vec::new();
                let mut hdrop_paths = Vec::new();
                if files.is_empty() {
                    return Err(crate::Error::FailedToStartDrag);
                }
                for file in files {
                    let (shell_path, hdrop_path) = prepare_drag_paths(&file)?;
                    shell_paths.push(shell_path);
                    hdrop_paths.push(hdrop_path);
                }

                let data_object: IDataObject = get_file_data_object(&shell_paths, hdrop_paths)?;
                let drop_source: IDropSource = DropSource::new().into();

                unsafe {
                    if let Some(drag_image) = get_drag_image(image) {
                        if let Ok(helper) =
                            create_instance::<IDragSourceHelper>(&CLSID_DragDropHelper)
                        {
                            let _ = helper.InitializeFromBitmap(&drag_image, &data_object);
                        }
                    }

                    let mut out_dropeffect = DROPEFFECT::default();
                    let effect = match options.mode {
                        DragMode::Copy => DROPEFFECT_COPY,
                        DragMode::Move => DROPEFFECT_MOVE,
                    };

                    let drop_result =
                        DoDragDrop(&data_object, &drop_source, effect, &mut out_dropeffect);
                    let mut pt = POINT { x: 0, y: 0 };
                    GetCursorPos(&mut pt)?;
                    if drop_result == DRAGDROP_S_DROP {
                        on_drop_callback(DragResult::Dropped, CursorPosition { x: pt.x, y: pt.y });
                    } else {
                        // DRAGDROP_S_CANCEL
                        on_drop_callback(DragResult::Cancel, CursorPosition { x: pt.x, y: pt.y });
                    }
                }
            }
            DragItem::Data { .. } => {
                init_ole();
                unsafe {
                    #[allow(static_mut_refs)]
                    if let Err(e) = &OLE_RESULT {
                        return Err(e.clone().into());
                    }
                }

                let shell_path = dunce::canonicalize("./")?;
                let hdrop_path = format_hdrop_path(&shell_path)?;

                let data_object: IDataObject =
                    get_file_data_object(&[shell_path], vec![hdrop_path])?;
                let drop_source: IDropSource = DummyDropSource::new().into();

                unsafe {
                    if let Some(drag_image) = get_drag_image(image) {
                        if let Ok(helper) =
                            create_instance::<IDragSourceHelper>(&CLSID_DragDropHelper)
                        {
                            let _ = helper.InitializeFromBitmap(&drag_image, &data_object);
                        }
                    }

                    let mut out_dropeffect = DROPEFFECT::default();
                    let drop_result = DoDragDrop(
                        &data_object,
                        &drop_source,
                        DROPEFFECT_COPY,
                        &mut out_dropeffect,
                    );
                    let mut pt = POINT { x: 0, y: 0 };
                    GetCursorPos(&mut pt)?;
                    if drop_result == DRAGDROP_S_DROP {
                        on_drop_callback(DragResult::Dropped, CursorPosition { x: pt.x, y: pt.y });
                    } else {
                        // DRAGDROP_S_CANCEL
                        on_drop_callback(DragResult::Cancel, CursorPosition { x: pt.x, y: pt.y });
                    }
                }
            }
        }
        Ok(())
    } else {
        Err(crate::Error::UnsupportedWindowHandle)
    }
}

fn get_drag_image(image: Image) -> Option<SHDRAGIMAGE> {
    let hbitmap = match image {
        Image::Raw(bytes) => image::read_bytes_to_hbitmap(&bytes).ok(),
        Image::File(path) => image::read_path_to_hbitmap(&path).ok(),
    };
    hbitmap.map(|hbitmap| unsafe {
        // get image size
        let mut bitmap: BITMAP = BITMAP::default();
        let (width, height) = if 0
            == GetObjectW(
                hbitmap,
                std::mem::size_of::<BITMAP>() as i32,
                Some(&mut bitmap as *mut BITMAP as *mut c_void),
            ) {
            (128, 128)
        } else {
            (bitmap.bmWidth, bitmap.bmHeight)
        };

        SHDRAGIMAGE {
            sizeDragImage: SIZE {
                cx: width,
                cy: height,
            },
            ptOffset: POINT { x: 0, y: 0 },
            hbmpDragImage: hbitmap,
            crColorKey: COLORREF(0x00000000),
        }
    })
}

// The Win32 wrapper in this dependency version maps a zero BOOL to
// Result::Err, but GlobalUnlock explicitly uses zero + NO_ERROR for success.
#[link(name = "kernel32")]
extern "system" {
    #[link_name = "GlobalUnlock"]
    fn global_unlock_raw(handle: HGLOBAL) -> BOOL;
}

fn release_hglobal(handle: HGLOBAL) {
    let mut medium = STGMEDIUM {
        tymed: TYMED_HGLOBAL.0 as u32,
        u: STGMEDIUM_0 { hGlobal: handle },
        pUnkForRelease: std::mem::ManuallyDrop::new(None),
    };
    unsafe { ReleaseStgMedium(&mut medium) };
}

fn get_hglobal(size: usize, buffer: Vec<u16>) -> Result<HGLOBAL> {
    // OLE requires a movable HGLOBAL for TYMED_HGLOBAL. Initialize every
    // DROPFILES field and leave exactly the UTF-16 double-NUL file list.
    let handle = unsafe { GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, size)? };
    let ptr = unsafe { GlobalLock(handle) };
    if ptr.is_null() {
        let error = Error::from_win32();
        release_hglobal(handle);
        return Err(error);
    }

    unsafe {
        (ptr as *mut DROPFILES).write(DROPFILES {
            pFiles: std::mem::size_of::<DROPFILES>() as u32,
            pt: POINT::default(),
            fNC: BOOL(0),
            fWide: BOOL(1),
        });
        std::ptr::copy_nonoverlapping(
            buffer.as_ptr(),
            ptr.cast::<u8>().add(std::mem::size_of::<DROPFILES>()).cast::<u16>(),
            buffer.len(),
        );
        // GlobalUnlock returns zero when the final lock has been released,
        // which is normal; the storage is owned by the returned STGMEDIUM.
        SetLastError(ERROR_SUCCESS);
        if !global_unlock_raw(handle).as_bool() {
            if let Err(error) = GetLastError() {
                release_hglobal(handle);
                return Err(error);
            }
        }
    }
    Ok(handle)
}

pub fn create_instance<T: Interface + ComInterface>(clsid: &GUID) -> Result<T> {
    unsafe { CoCreateInstance(clsid, None, CLSCTX_ALL) }
}

fn prepare_drag_paths(path: &Path) -> crate::Result<(PathBuf, PathBuf)> {
    let hdrop_path = format_hdrop_path(path)?;
    let metadata = std::fs::metadata(&hdrop_path)?;
    if !metadata.is_file() && !metadata.is_dir() {
        return Err(crate::Error::InvalidShellPath(path.to_path_buf()));
    }
    // Preserve an existing mapped drive letter for the receiving terminal.
    // Local file drags continue to use the original shell canonicalization.
    let shell_path = if is_network_drag_path(&hdrop_path) {
        hdrop_path.clone()
    } else {
        dunce::canonicalize(path).unwrap_or_else(|_| hdrop_path.clone())
    };
    Ok((shell_path, hdrop_path))
}

fn format_hdrop_path(path: &Path) -> crate::Result<PathBuf> {
    use std::path::{Component, Prefix};
    let invalid = || crate::Error::InvalidShellPath(path.to_path_buf());
    let mut path_str = path.to_str().ok_or_else(invalid)?.replace('/', "\\");
    // Check the namespace before stripping any prefix; only ordinary
    // drive-absolute and UNC file namespace paths may enter CF_HDROP.
    let parsed = Path::new(&path_str);
    match parsed.components().next() {
        Some(Component::Prefix(prefix)) if matches!(prefix.kind(),
            Prefix::Disk(_) | Prefix::VerbatimDisk(_) | Prefix::UNC(_, _) | Prefix::VerbatimUNC(_, _)
        ) => {}
        _ => return Err(invalid()),
    }
    if !parsed.is_absolute() {
        return Err(invalid());
    }
    if path_str.get(..8).is_some_and(|prefix| prefix.eq_ignore_ascii_case(r"\\?\UNC\")) {
        path_str = format!(r"\\{}", &path_str[8..]);
    } else if let Some(rest) = path_str.strip_prefix(r"\\?\") {
        path_str = rest.to_string();
    }

    let is_unc = path_str.starts_with(r"\\");
    let tail = if is_unc { &path_str[2..] } else { &path_str[3..] };
    // Exactly one optional trailing separator is valid. Interior empty
    // segments are ambiguous rather than absent; reject them.
    if !is_unc && tail.is_empty() {
        return Ok(PathBuf::from(path_str));
    }
    let tail = tail.strip_suffix('\\').unwrap_or(tail);
    let mut segments = tail.split('\\');
    if is_unc {
        let server = segments.next().ok_or_else(invalid)?;
        let share = segments.next().ok_or_else(invalid)?;
        if !valid_path_segment(server) || !valid_path_segment(share)
            || share.eq_ignore_ascii_case("pipe") || share.eq_ignore_ascii_case("mailslot")
            || share.eq_ignore_ascii_case("ipc$")
        {
            return Err(invalid());
        }
    }
    if !segments.all(valid_path_segment) {
        return Err(invalid());
    }
    Ok(PathBuf::from(path_str))
}

fn valid_path_segment(segment: &str) -> bool {
    if segment.is_empty() || segment.ends_with(&['.', ' '][..]) || segment.chars().any(|c| {
        c.is_control() || matches!(c, ':' | '*' | '?' | '"' | '<' | '>' | '|')
    }) {
        return false;
    }
    let name = segment.split('.').next().unwrap_or("").trim_end().to_ascii_uppercase();
    if matches!(name.as_str(), "CON" | "NUL" | "AUX" | "PRN" | "CLOCK$" | "CONIN$" | "CONOUT$") {
        return false;
    }
    !["COM", "LPT"].iter().any(|prefix| {
        name.strip_prefix(*prefix).is_some_and(|suffix| {
            matches!(suffix, "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³")
        })
    })
}

fn is_network_drag_path(path: &Path) -> bool {
    let Ok(normalized) = format_hdrop_path(path) else {
        return false;
    };
    let path_str = normalized.to_string_lossy();
    path_str.starts_with(r"\\") || is_remote_drive_letter(&normalized)
}

fn is_remote_drive_letter(path: &Path) -> bool {
    let path_str = path.to_string_lossy();
    let Some(first_char) = path_str.chars().next() else {
        return false;
    };
    if !first_char.is_ascii_alphabetic() || path_str.chars().nth(1) != Some(':') {
        return false;
    }
    let drive_root = format!("{}:\\", first_char.to_ascii_uppercase());
    let wide_drive_root: Vec<u16> = drive_root.encode_utf16().chain(once(0)).collect();
    unsafe {
        GetDriveTypeW(PCWSTR::from_raw(wide_drive_root.as_ptr())) == REMOTE_DRIVE_TYPE
    }
}

fn get_file_data_object(
    shell_paths: &[PathBuf],
    hdrop_paths: Vec<PathBuf>,
) -> crate::Result<IDataObject> {
    let use_custom_hdrop = shell_paths.iter().chain(hdrop_paths.iter())
        .any(|path| is_network_drag_path(path));

    unsafe {
        let shell_result: crate::Result<IDataObject> = get_shell_item_array(shell_paths).and_then(|array| {
            Ok(array.BindToHandler(None, &BHID_DataObject)?)
        });

        if use_custom_hdrop {
            // Some existing network files cannot bind a shell data object.
            // Provide the documented CF_HDROP format alone in that case.
            // No file copy or access escalation is performed here.
            Ok(DataObject::from_paths(hdrop_paths, shell_result.ok()).into())
        } else {
            shell_result
        }
    }
}

fn get_shell_item_array(paths: &[PathBuf]) -> crate::Result<IShellItemArray> {
    unsafe {
        let mut list: Vec<*const Common::ITEMIDLIST> = Vec::with_capacity(paths.len());
        for path in paths {
            match get_file_item_id(path) {
                Ok(pidl) => list.push(pidl.cast_const()),
                Err(error) => {
                    for pidl in &list {
                        CoTaskMemFree(Some(*pidl as *const _ as *mut _));
                    }
                    return Err(error);
                }
            }
        }

        let result = SHCreateShellItemArrayFromIDLists(&list);
        for pidl in &list {
            CoTaskMemFree(Some(*pidl as *const _ as *mut _));
        }
        Ok(result?)
    }
}

fn get_file_item_id(path: &Path) -> crate::Result<*mut Common::ITEMIDLIST> {
    unsafe {
        let wide_path: Vec<u16> = path.as_os_str().encode_wide().chain(once(0)).collect();
        let wide_path_ptr = PCWSTR::from_raw(wide_path.as_ptr());

        if let Ok(shell_item) =
            SHCreateItemFromParsingName::<_, _, IShellItem>(wide_path_ptr, None)
        {
            if let Ok(pidl) = SHGetIDListFromObject(&shell_item) {
                if !pidl.is_null() {
                    return Ok(pidl);
                }
            }
        }

        let pidl = windows::Win32::UI::Shell::ILCreateFromPathW(wide_path_ptr);
        if pidl.is_null() {
            Err(crate::Error::InvalidShellPath(path.to_path_buf()))
        } else {
            Ok(pidl)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn format_hdrop_path_strips_extended_length_prefix() {
        let path = PathBuf::from(r"\\?\C:\Users\aleks\file.txt");
        assert_eq!(
            format_hdrop_path(&path).unwrap(),
            PathBuf::from(r"C:\Users\aleks\file.txt")
        );
    }

    #[test]
    fn format_hdrop_path_strips_extended_unc_prefix() {
        let path = PathBuf::from(r"\\?\UNC\server\share\file.txt");
        assert_eq!(
            format_hdrop_path(&path).unwrap(),
            PathBuf::from(r"\\server\share\file.txt")
        );
    }

    #[test]
    fn format_hdrop_path_normalizes_forward_slashes() {
        let path = PathBuf::from(r"Y:/data/file.txt");
        assert_eq!(
            format_hdrop_path(&path).unwrap(),
            PathBuf::from(r"Y:\data\file.txt")
        );
    }

    #[test]
    fn is_network_drag_path_detects_unc_paths() {
        assert!(is_network_drag_path(&PathBuf::from(
            r"\\?\UNC\server\share\file.txt"
        )));
        assert!(is_network_drag_path(&PathBuf::from(
            r"\\server\share\file.txt"
        )));
    }

    #[test]
    fn is_network_drag_path_does_not_flag_local_extended_paths() {
        assert!(!is_network_drag_path(&PathBuf::from(
            r"\\?\C:\Users\aleks\file.txt"
        )));
    }

    #[test]
    fn hdrop_normalizes_mapped_drive_without_resolving_it() {
        assert_eq!(format_hdrop_path(Path::new(r"\\?\Y:\测试 folder\abc.txt")).unwrap(),
            PathBuf::from(r"Y:\测试 folder\abc.txt"));
        // No real network mapping or remote file is required by this test.
        assert_eq!(format_hdrop_path(Path::new(r"\\server\share\中文 file.txt")).unwrap(),
            PathBuf::from(r"\\server\share\中文 file.txt"));
        for root in [r"Y:\", r"Y:\data\", r"\\server\share", r"\\server\share\"] {
            assert!(format_hdrop_path(Path::new(root)).is_ok(), "{root}");
        }
    }

    #[test]
    fn hdrop_rejects_nonfilesystem_and_ambiguous_paths() {
        for path in [
            r"Y:relative.txt", r"relative.txt", r"\\.\PhysicalDrive0",
            r"\\?\GLOBALROOT\Device\HarddiskVolume1\file",
            r"\\server\pipe\name", r"\\server\mailslot\name", r"\\server\IPC$\name",
            r"C:\data\NUL.txt", r"C:\data\file.txt:stream", r"C:\data\AUX .txt",
            r"C:\data\CLOCK$.txt", r"Y:\data\\file", r"\\server\share\\file",
            r"\\?\Y:\data\file.", r"Y:\data\..\file",
        ] {
            assert!(format_hdrop_path(Path::new(path)).is_err(), "{path}");
        }
    }

    #[test]
    fn standard_network_hdrop_advertises_and_renders_unicode_paths_without_shell() {
        let paths = vec![
            PathBuf::from(r"Y:\测试 folder\abc.txt"),
            PathBuf::from(r"\\server\share\中文 file.txt"),
        ];
        // This tests the fallback COM representation, never opening or
        // contacting these fictitious paths or creating network mappings.
        unsafe {
            let ole = OleInitialize(None);
            ole.unwrap();
            struct OleGuard;
            impl Drop for OleGuard {
                fn drop(&mut self) {
                    unsafe { windows::Win32::System::Ole::OleUninitialize() };
                }
            }
            let _guard = OleGuard;
            let object: IDataObject = DataObject::from_paths(paths.clone(), None).into();
            let format = DataObject::hdrop_format();
            let enumerator = object.EnumFormatEtc(DATADIR_GET.0 as u32).unwrap();
            let mut item = [FORMATETC::default()];
            let mut fetched = 0;
            enumerator.Next(&mut item, Some(&mut fetched)).unwrap();
            assert_eq!(fetched, 1);
            assert_eq!(item[0].cfFormat, format.cfFormat);
            assert_eq!(item[0].dwAspect, format.dwAspect);
            assert_eq!(item[0].lindex, -1);
            assert_eq!(item[0].tymed, TYMED_HGLOBAL.0 as u32);
            assert!(item[0].ptd.is_null());

            let mut request = format;
            request.tymed |= TYMED_ISTREAM.0 as u32;
            assert_eq!(object.QueryGetData(&request), S_OK);
            let mut wrong = format;
            wrong.tymed = TYMED_ISTREAM.0 as u32;
            assert_eq!(object.QueryGetData(&wrong), DV_E_TYMED);
            assert!(object.GetData(&wrong).is_err());
            wrong = format;
            wrong.lindex = 0;
            assert_eq!(object.QueryGetData(&wrong), DV_E_LINDEX);

            let mut medium = object.GetData(&request).unwrap();
            assert_eq!(medium.tymed, TYMED_HGLOBAL.0 as u32);
            let handle = medium.u.hGlobal;
            let ptr = GlobalLock(handle);
            assert!(!ptr.is_null());
            let header = &*ptr.cast::<DROPFILES>();
            let offset = header.pFiles as usize;
            let point = header.pt;
            let non_client = header.fNC;
            let wide = header.fWide;
            assert_eq!(offset, std::mem::size_of::<DROPFILES>());
            assert_eq!(point.x, 0);
            assert_eq!(point.y, 0);
            assert!(!non_client.as_bool());
            assert!(wide.as_bool());
            let expected: Vec<u16> = paths.iter()
                .flat_map(|path| path.as_os_str().encode_wide().chain(once(0)))
                .chain(once(0)).collect();
            let actual = std::slice::from_raw_parts(
                ptr.cast::<u8>().add(offset).cast::<u16>(),
                expected.len(),
            ).to_vec();
            let _ = GlobalUnlock(handle);
            ReleaseStgMedium(&mut medium);
            assert_eq!(actual, expected);
        }
    }


    #[test]
    #[ignore = "requires a user-authorized existing dedicated mapped/UNC synthetic-test root"]
    fn real_authorized_network_fixture_hdrop() {
        use std::{fs, io::Write, os::windows::fs::MetadataExt, time::{SystemTime, UNIX_EPOCH}};
        assert_eq!(std::env::var("SFM_E2E_NETWORK_FIXTURE_AUTHORIZED").as_deref(), Ok("1"),
            "NOT RUN: explicitly authorize an existing dedicated synthetic-test root");
        let mut tested = 0;
        for (name, mapped) in [
            ("SFM_E2E_MAPPED_FIXTURE_ROOT", true),
            ("SFM_E2E_UNC_FIXTURE_ROOT", false),
        ] {
            let Some(raw_root) = std::env::var_os(name) else { continue; };
            let root = format_hdrop_path(Path::new(&raw_root)).unwrap();
            let is_unc = root.to_string_lossy().starts_with(r"\\");
            assert!(if mapped { !is_unc && is_remote_drive_letter(&root) } else { is_unc });
            let metadata = fs::symlink_metadata(&root).unwrap();
            assert!(metadata.is_dir() && metadata.file_attributes() & 0x400 == 0,
                "Dedicated test root must be an ordinary directory");

            let unique = format!("sigma-v22-drag-fixture-{}-{}", std::process::id(),
                SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos());
            let child = root.join(unique);
            fs::create_dir(&child).unwrap(); // never overwrite or use recursive creation
            let path = child.join("测试 file.txt");
            const CONTENT: &[u8] = b"synthetic drag probe only";
            struct Fixture {
                child: PathBuf,
                path: PathBuf,
                created: bool,
            }
            impl Fixture {
                fn cleanup(&mut self) -> std::io::Result<()> {
                    if self.created {
                        let metadata = fs::symlink_metadata(&self.path)?;
                        if !metadata.is_file() || metadata.file_attributes() & 0x400 != 0
                            || fs::read(&self.path)? != CONTENT {
                            return Err(std::io::Error::other("Unexpected fixture entry preserved"));
                        }
                        fs::remove_file(&self.path)?;
                        self.created = false;
                    }
                    fs::remove_dir(&self.child) // never recursively remove unexpected entries
                }
            }
            impl Drop for Fixture {
                fn drop(&mut self) {
                    if self.child.exists() {
                        let _ = self.cleanup();
                    }
                }
            }
            let mut fixture = Fixture { child, path: path.clone(), created: false };
            let mut file = fs::OpenOptions::new().write(true).create_new(true).open(&path).unwrap();
            fixture.created = true;
            file.write_all(CONTENT).unwrap();
            drop(file);

            unsafe {
                OleInitialize(None).unwrap();
                struct OleGuard;
                impl Drop for OleGuard {
                    fn drop(&mut self) {
                        unsafe { windows::Win32::System::Ole::OleUninitialize() };
                    }
                }
                let _guard = OleGuard;
                let (shell_path, hdrop_path) = prepare_drag_paths(&path).unwrap();
                assert_eq!(hdrop_path, path, "Mapped/UNC path spelling must be preserved");
                let data = get_file_data_object(&[shell_path], vec![hdrop_path.clone()]).unwrap();
                let format = DataObject::hdrop_format();
                assert_eq!(data.QueryGetData(&format), S_OK);
                let enumerator = data.EnumFormatEtc(DATADIR_GET.0 as u32).unwrap();
                let mut item = [FORMATETC::default()];
                let mut fetched = 0;
                enumerator.Next(&mut item, Some(&mut fetched)).unwrap();
                assert_eq!(fetched, 1);
                assert_eq!(item[0].cfFormat, CF_HDROP.0);
                let mut medium = data.GetData(&format).unwrap();
                assert_eq!(medium.tymed, TYMED_HGLOBAL.0 as u32);
                let handle = medium.u.hGlobal;
                let ptr = GlobalLock(handle);
                assert!(!ptr.is_null());
                let offset = (*ptr.cast::<DROPFILES>()).pFiles as usize;
                let wide = (*ptr.cast::<DROPFILES>()).fWide;
                let expected: Vec<u16> = path.as_os_str().encode_wide().chain(once(0)).chain(once(0)).collect();
                assert!(wide.as_bool());
                assert_eq!(offset, std::mem::size_of::<DROPFILES>());
                assert!(GlobalSize(handle) >= offset + expected.len() * 2);
                let actual = std::slice::from_raw_parts(
                    ptr.cast::<u8>().add(offset).cast::<u16>(), expected.len()
                ).to_vec();
                let _ = GlobalUnlock(handle);
                ReleaseStgMedium(&mut medium);
                assert_eq!(actual, expected);
            }
            fixture.cleanup().unwrap();
            tested += 1;
            eprintln!("PASS authorized {name} network fixture (COM path delivery, not a terminal drop)");
        }
        assert!(tested > 0, "NOT RUN: no nominated existing network fixture root");
    }

}
