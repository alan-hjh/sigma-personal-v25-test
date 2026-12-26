// SPDX-License-Identifier: GPL-3.0-or-later
//
// Windows adapter for the additive, uniquely named directory static verb.
// No calls are reachable from shipped commands until native validation gate
// in the parent module is explicitly reviewed. Does not touch shell defaults.

use super::{directory_command, enable, restore, Backend, DirectoryVerbStatus, Journal, Tree, LABEL};
use std::fs::{self, File, OpenOptions};
use std::io::{ErrorKind, Read, Write};
use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use winreg::{
    enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WRITE, REG_CREATED_NEW_KEY},
    types::ToRegValue,
    RegKey,
};

const VERB_KEY: &str =
    r"SOFTWARE\Classes\Directory\shell\com.sigma-file-manager.personal-v2-3.open";
const JOURNAL_DIR: &str = "com.sigma-file-manager.personal-v2-3.default-file-manager";
const JOURNAL_FILE: &str = "recovery-journal-v1.json";
const LOCK_FILE: &str = "directory-verb-operation.lock";
const OWNER_VALUE: &str = "SigmaPersonalOwner";
const LABEL_VALUE: &str = "MUIVerb";
const COMMAND_KEY: &str = "command";
const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
const FILE_FLAG_OPEN_REPARSE_POINT: u32 = 0x0020_0000;
const MAX_JOURNAL_BYTES: u64 = 32 * 1024;

struct WindowsBackend {
    directory: PathBuf,
    // Open with share mode 0; Windows releases the handle on process exit.
    // The empty marker file remains and is never truncated/deleted.
    _lock: Option<File>,
}

impl WindowsBackend {
    fn new() -> Result<Self, String> {
        let local = dirs::data_local_dir().ok_or("Cannot resolve local application data directory.")?;
        if !local.is_absolute() || !local.is_dir() {
            return Err("Invalid local application data directory.".into());
        }
        Ok(Self {
            directory: local.join(JOURNAL_DIR),
            _lock: None,
        })
    }

    fn verify_directory(&self, create: bool) -> Result<bool, String> {
        match fs::symlink_metadata(&self.directory) {
            Ok(metadata) => {
                if !metadata.is_dir()
                    || metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0
                {
                    return Err("The recovery directory is not an ordinary directory.".into());
                }
                Ok(true)
            }
            Err(error) if error.kind() == ErrorKind::NotFound => {
                if !create {
                    return Ok(false);
                }
                match fs::create_dir(&self.directory) {
                    Ok(()) => self.verify_directory(false),
                    Err(error) if error.kind() == ErrorKind::AlreadyExists => {
                        self.verify_directory(false)
                    }
                    Err(error) => Err(format!("Cannot create independent recovery directory: {error}")),
                }
            }
            Err(error) => Err(format!("Cannot inspect independent recovery directory: {error}")),
        }
    }

    fn acquire_lock(&mut self, create: bool) -> Result<(), String> {
        if !self.verify_directory(create)? {
            return Err("No independent recovery directory exists.".into());
        }

        let path = self.directory.join(LOCK_FILE);
        let lock = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .share_mode(0)
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
            .open(path)
            .map_err(|error| format!("Another instance may be applying changes: {error}"))?;
        verify_regular_file(&lock)?;
        self._lock = Some(lock);
        Ok(())
    }

    fn require_lock(&self) -> Result<(), String> {
        if self._lock.is_none() {
            return Err("An exclusive Personal V2.3 operation lock is required.".into());
        }
        Ok(())
    }
}

fn verify_regular_file(file: &File) -> Result<(), String> {
    let metadata = file.metadata().map_err(|error| error.to_string())?;
    if !metadata.is_file() || metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
        return Err("Refusing a linked or non-regular recovery file.".into());
    }
    Ok(())
}

fn read_journal_file(path: &Path) -> Result<Option<Journal>, String> {
    let handle = match OpenOptions::new()
        .read(true)
        .share_mode(0)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)
    {
        Ok(file) => file,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(format!("Cannot open context-menu recovery journal: {error}")),
    };
    verify_regular_file(&handle)?;
    let mut bytes = Vec::new();
    handle
        .take(MAX_JOURNAL_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|error| format!("Cannot read context-menu recovery journal: {error}"))?;
    if bytes.len() as u64 > MAX_JOURNAL_BYTES {
        return Err("Context-menu recovery journal is too large.".into());
    }
    let journal = serde_json::from_slice::<Journal>(&bytes)
        .map_err(|error| format!("Invalid context-menu recovery journal: {error}"))?;
    journal.validate()?;
    Ok(Some(journal))
}

fn user_key() -> RegKey {
    RegKey::predef(HKEY_CURRENT_USER)
}

fn machine_key() -> RegKey {
    RegKey::predef(HKEY_LOCAL_MACHINE)
}

fn open_verb(root: &RegKey) -> Result<Option<RegKey>, String> {
    match root.open_subkey(VERB_KEY) {
        Ok(key) => Ok(Some(key)),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(error) => Err(format!("Cannot inspect the namespaced directory verb: {error}")),
    }
}

fn open_write_verb() -> Result<RegKey, String> {
    user_key()
        .open_subkey_with_flags(VERB_KEY, KEY_READ | KEY_WRITE)
        .map_err(|error| format!("Cannot open the namespaced directory verb: {error}"))
}

fn exact_values(key: &RegKey, expected: &[(&str, &str)]) -> Result<bool, String> {
    let values = key
        .enum_values()
        .collect::<std::io::Result<Vec<_>>>()
        .map_err(|error| format!("Cannot inspect context-menu values: {error}"))?;
    if values.len() != expected.len() {
        return Ok(false);
    }
    Ok(expected.iter().all(|(name, value)| {
        let raw = (*value).to_reg_value();
        values.iter().any(|(actual_name, actual)| {
            actual_name.as_str() == *name
                && actual.vtype == raw.vtype
                && actual.bytes[..] == raw.bytes[..]
        })
    }))
}

fn exact_subkeys(key: &RegKey, expected: &[&str]) -> Result<bool, String> {
    let keys = key
        .enum_keys()
        .collect::<std::io::Result<Vec<_>>>()
        .map_err(|error| format!("Cannot inspect context-menu subkeys: {error}"))?;
    Ok(keys.len() == expected.len()
        && expected.iter().all(|expected| keys.iter().any(|key| key.as_str() == *expected)))
}

impl Backend for WindowsBackend {
    fn journal(&mut self) -> Result<Option<Journal>, String> {
        if !self.verify_directory(false)? {
            return Ok(None);
        }
        read_journal_file(&self.directory.join(JOURNAL_FILE))
    }

    fn persist_new_journal(&mut self, journal: &Journal) -> Result<(), String> {
        self.require_lock()?;
        journal.validate()?;
        let path = self.directory.join(JOURNAL_FILE);
        let bytes = serde_json::to_vec(journal).map_err(|error| error.to_string())?;
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .share_mode(0)
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
            .open(&path)
            .map_err(|error| format!("Cannot create the distinct context-menu journal: {error}"))?;
        verify_regular_file(&file)?;
        file.write_all(&bytes)
            .and_then(|_| file.sync_all())
            .map_err(|error| format!("Cannot flush the context-menu journal: {error}"))?;
        drop(file);
        if read_journal_file(&path)?.as_ref() != Some(journal) {
            return Err("Context-menu journal readback did not match.".into());
        }
        Ok(())
    }

    fn clear_verified_journal(&mut self, journal: &Journal) -> Result<(), String> {
        self.require_lock()?;
        if self.inspect(journal)? != Tree::Absent || self.journal()?.as_ref() != Some(journal) {
            return Err("Restore is not verified; keeping the context-menu journal.".into());
        }
        fs::remove_file(self.directory.join(JOURNAL_FILE))
            .map_err(|error| format!("Cannot remove the restored context-menu journal: {error}"))
    }

    fn inspect(&mut self, journal: &Journal) -> Result<Tree, String> {
        journal.validate()?;
        // Never shadow an existing machine-wide definition of our verb.
        if open_verb(&machine_key())?.is_some() {
            return Ok(Tree::Conflict);
        }
        let Some(root) = open_verb(&user_key())? else {
            return Ok(Tree::Absent);
        };

        let no_subkeys = exact_subkeys(&root, &[])?;
        if no_subkeys && exact_values(&root, &[])? {
            return Ok(Tree::EmptyRoot);
        }

        let marker = journal.owner_marker();
        if no_subkeys && exact_values(&root, &[(OWNER_VALUE, &marker)])? {
            return Ok(Tree::Marked);
        }

        if !exact_values(&root, &[(OWNER_VALUE, &marker), (LABEL_VALUE, LABEL)])? {
            return Ok(Tree::Conflict);
        }

        if no_subkeys {
            return Ok(Tree::Labeled);
        }
        if !exact_subkeys(&root, &[COMMAND_KEY])? {
            return Ok(Tree::Conflict);
        }

        let command = root.open_subkey(COMMAND_KEY).map_err(|error| error.to_string())?;
        if !exact_subkeys(&command, &[])? {
            return Ok(Tree::Conflict);
        }
        if exact_values(&command, &[])? {
            return Ok(Tree::EmptyCommand);
        }
        if exact_values(&command, &[("", &journal.command()?)])? {
            return Ok(Tree::Complete);
        }
        Ok(Tree::Conflict)
    }

    fn transition(
        &mut self,
        journal: &Journal,
        expected: Tree,
        replacement: Tree,
    ) -> Result<(), String> {
        self.require_lock()?;
        if self.journal()?.as_ref() != Some(journal) || self.inspect(journal)? != expected {
            return Err("Context-menu state changed externally; refusing to overwrite it.".into());
        }

        let operation = match (expected, replacement) {
            (Tree::Absent, Tree::EmptyRoot) => {
                let (_, disposition) = user_key()
                    .create_subkey_with_flags(VERB_KEY, KEY_READ | KEY_WRITE)
                    .map_err(|error| error.to_string())?;
                if disposition != REG_CREATED_NEW_KEY {
                    return Err("Context-menu key was created by another process.".into());
                }
                Ok(())
            }
            (Tree::EmptyRoot, Tree::Marked) => {
                open_write_verb()?.set_value(OWNER_VALUE, &journal.owner_marker())
            }
            (Tree::Marked, Tree::Labeled) => open_write_verb()?.set_value(LABEL_VALUE, &LABEL),
            (Tree::Labeled, Tree::EmptyCommand) => {
                let (_, disposition) = open_write_verb()?
                    .create_subkey_with_flags(COMMAND_KEY, KEY_READ | KEY_WRITE)
                    .map_err(|error| error.to_string())?;
                if disposition != REG_CREATED_NEW_KEY {
                    return Err("The namespaced command key already exists.".into());
                }
                Ok(())
            }
            (Tree::EmptyCommand, Tree::Complete) => open_write_verb()?
                .open_subkey_with_flags(COMMAND_KEY, KEY_READ | KEY_WRITE)
                .map_err(|error| error.to_string())?
                .set_value("", &journal.command()?),
            (Tree::Complete, Tree::EmptyCommand) => open_write_verb()?
                .open_subkey_with_flags(COMMAND_KEY, KEY_READ | KEY_WRITE)
                .map_err(|error| error.to_string())?
                .delete_value(""),
            (Tree::EmptyCommand, Tree::Labeled) => open_write_verb()?.delete_subkey(COMMAND_KEY),
            (Tree::Labeled | Tree::Marked, Tree::Absent) => {
                // Nonrecursive deletion, and only the exact verified
                // namespaced leaf. Never delete the parent keys.
                user_key().delete_subkey(VERB_KEY)
            }
            _ => return Err("Unsupported context-menu state transition.".into()),
        };
        operation.map_err(|error| format!("Directory context-menu operation failed: {error}"))?;

        if self.inspect(journal)? != replacement {
            return Err("Directory context-menu readback differs; retaining recovery journal.".into());
        }
        Ok(())
    }
}

fn current_target() -> Result<String, String> {
    let executable = std::env::current_exe().map_err(|error| error.to_string())?;
    if !executable.is_file() {
        return Err("Personal V2.3 executable no longer exists.".into());
    }
    let target = executable
        .to_str()
        .ok_or("The executable path cannot be represented without loss.")?
        .to_owned();
    directory_command(&target)?;
    Ok(target)
}

fn make_token() -> Result<String, String> {
    let time = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|error| error.to_string())?
        .as_nanos();
    Ok(format!("{time:x}-{:x}", std::process::id()))
}

fn current_status(backend: &mut WindowsBackend, target: &str) -> Result<DirectoryVerbStatus, String> {
    let (enabled, recovery_available, state) = if let Some(journal) = backend.journal()? {
        if journal.target != target {
            (false, false, "conflict")
        } else {
            match backend.inspect(&journal)? {
                Tree::Complete => (true, true, "enabled"),
                Tree::Absent | Tree::Marked | Tree::Labeled | Tree::EmptyCommand => {
                    (false, true, "recoveryRequired")
                }
                Tree::EmptyRoot | Tree::Conflict => (false, false, "conflict"),
            }
        }
    } else if open_verb(&user_key())?.is_some() || open_verb(&machine_key())?.is_some() {
        (false, false, "conflict")
    } else {
        (false, false, "disabled")
    };
    Ok(DirectoryVerbStatus {
        available: state == "disabled" || state == "enabled",
        enabled,
        recovery_available,
        state,
    })
}

pub(super) fn status() -> Result<DirectoryVerbStatus, String> {
    current_status(&mut WindowsBackend::new()?, &current_target()?)
}

pub(super) fn set(enabled: bool) -> Result<DirectoryVerbStatus, String> {
    let target = current_target()?;
    let mut backend = WindowsBackend::new()?;

    // Read-only status and idempotent disable do not create files.
    let initial = current_status(&mut backend, &target)?;
    if (!enabled && initial.state == "disabled") || (enabled && initial.enabled) {
        return Ok(initial);
    }

    backend.acquire_lock(enabled)?;
    if enabled {
        let journal = Journal::new(target.clone(), make_token()?)?;
        enable(&mut backend, &journal)?;
    } else {
        restore(&mut backend, &target)?;
    }

    // Notify Explorer after a verified explicit user operation.
    #[link(name = "shell32")]
    extern "system" {
        fn SHChangeNotify(event_id: i32, flags: u32, item1: *const std::ffi::c_void, item2: *const std::ffi::c_void);
    }
    unsafe {
        SHChangeNotify(0x0800_0000, 0, std::ptr::null(), std::ptr::null());
    }
    current_status(&mut backend, &target)
}
