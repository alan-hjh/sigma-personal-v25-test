// SPDX-License-Identifier: GPL-3.0-or-later
//
// Additive filesystem-directory context menu only. Never takes over any
// standard verb, the default program, Win+E, or other applications' dialogs.
// The production registry adapter is hard-gated pending isolated Windows
// validation. No CLI, environment variable or debug option bypasses the gate.

use serde::{Deserialize, Serialize};

const NATIVE_VALIDATED: bool = false;
const NAMESPACE: &str = "com.sigma-file-manager.personal-v2-3";
const LABEL: &str = "Open with Sigma Personal V2.3 / 使用 Sigma 打开";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
struct Journal {
    version: u32,
    namespace: String,
    target: String,
    token: String,
}

impl Journal {
    fn new(target: String, token: String) -> Result<Self, String> {
        let record = Self {
            version: 1,
            namespace: NAMESPACE.to_owned(),
            target,
            token,
        };
        record.validate()?;
        Ok(record)
    }

    fn validate(&self) -> Result<(), String> {
        if self.version != 1
            || self.namespace != NAMESPACE
            || self.token.is_empty()
            || self.token.len() > 96
            || !self.token.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-')
        {
            return Err("Invalid Personal V2.3 directory verb journal.".into());
        }
        directory_command(&self.target)?;
        Ok(())
    }

    fn owner_marker(&self) -> String {
        format!("{}:{}", self.namespace, self.token)
    }

    fn command(&self) -> Result<String, String> {
        directory_command(&self.target)
    }
}

fn directory_command(target: &str) -> Result<String, String> {
    // An Explorer static verb invokes a quoted executable directly, not
    // cmd.exe/PowerShell. Accept a normal local drive path only; reject
    // control characters, ambiguous devices, and placeholders in the exe.
    let bytes = target.as_bytes();
    if bytes.len() < 8
        || !bytes[0].is_ascii_alphabetic()
        || bytes[1] != b':'
        || bytes[2] != b'\\'
        || !target.to_ascii_lowercase().ends_with(".exe")
        || target.chars().any(|c| {
            c.is_control() || matches!(c, '"' | '%' | '<' | '>' | '|' | '*' | '?' | '/')
        })
        || target[3..].contains(':')
        || target[3..].split('\\').any(|part| {
            part.is_empty() || part == "." || part == ".." || part.ends_with('.') || part.ends_with(' ')
        })
    {
        return Err("Only a normal local absolute executable path is supported.".into());
    }
    Ok(format!("\"{target}\" \"%1\""))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Tree {
    Absent,
    // If a crash occurs after key creation but before its owner marker,
    // do not guess ownership. EmptyRoot must not be removed automatically.
    EmptyRoot,
    Marked,
    Labeled,
    EmptyCommand,
    Complete,
    Conflict,
}

trait Backend {
    fn journal(&mut self) -> Result<Option<Journal>, String>;
    fn persist_new_journal(&mut self, journal: &Journal) -> Result<(), String>;
    fn clear_verified_journal(&mut self, journal: &Journal) -> Result<(), String>;
    fn inspect(&mut self, journal: &Journal) -> Result<Tree, String>;

    // A real adapter MUST verify expected and replacement states around
    // each narrowly scoped write. This does not itself prove OS atomicity.
    fn transition(
        &mut self,
        journal: &Journal,
        expected: Tree,
        replacement: Tree,
    ) -> Result<(), String>;
}

fn restore<B: Backend>(backend: &mut B, target: &str) -> Result<(), String> {
    let journal = backend
        .journal()?
        .ok_or("No Personal V2.3 recovery journal; refusing changes.")?;
    journal.validate()?;
    if journal.target != target {
        return Err("The journal belongs to a different executable; refusing changes.".into());
    }

    loop {
        match backend.inspect(&journal)? {
            Tree::Absent => {
                backend.clear_verified_journal(&journal)?;
                return Ok(());
            }
            Tree::Complete => {
                backend.transition(&journal, Tree::Complete, Tree::EmptyCommand)?;
            }
            Tree::EmptyCommand => {
                backend.transition(&journal, Tree::EmptyCommand, Tree::Labeled)?;
            }
            Tree::Labeled => {
                backend.transition(&journal, Tree::Labeled, Tree::Absent)?;
            }
            Tree::Marked => {
                backend.transition(&journal, Tree::Marked, Tree::Absent)?;
            }
            Tree::Conflict | Tree::EmptyRoot => {
                return Err("Unexpected or unowned context-menu state; the journal was retained without guessing ownership.".into());
            }
        }
    }
}

fn enable<B: Backend>(backend: &mut B, journal: &Journal) -> Result<(), String> {
    journal.validate()?;
    if backend.journal()?.is_some() {
        return Err("A recovery journal already exists; restore before registering again.".into());
    }
    if backend.inspect(journal)? != Tree::Absent {
        return Err("The proposed context-menu key already exists; it will not be overwritten.".into());
    }

    backend.persist_new_journal(journal)?;
    if backend.journal()?.as_ref() != Some(journal) {
        return Err("Could not verify the durable recovery journal; no registry change made.".into());
    }

    let result = (|| {
        for (from, to) in [
            (Tree::Absent, Tree::EmptyRoot),
            (Tree::EmptyRoot, Tree::Marked),
            (Tree::Marked, Tree::Labeled),
            (Tree::Labeled, Tree::EmptyCommand),
            (Tree::EmptyCommand, Tree::Complete),
        ] {
            backend.transition(journal, from, to)?;
        }
        if backend.inspect(journal)? != Tree::Complete {
            return Err("Context menu registration did not pass readback.".to_string());
        }
        Ok(())
    })();

    match result {
        Ok(()) => Ok(()),
        Err(error) => match restore(backend, &journal.target) {
            Ok(()) => Err(format!("{error} Registration rolled back.")),
            Err(recovery_error) => Err(format!("{error} Recovery stopped: {recovery_error}")),
        },
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectoryVerbStatus {
    pub available: bool,
    pub enabled: bool,
    pub recovery_available: bool,
    pub state: &'static str,
}

impl DirectoryVerbStatus {
    fn pending() -> Self {
        Self {
            available: false,
            enabled: false,
            recovery_available: false,
            state: "validationPending",
        }
    }
}

pub fn status() -> Result<DirectoryVerbStatus, String> {
    if !NATIVE_VALIDATED {
        return Ok(DirectoryVerbStatus::pending());
    }

    #[cfg(windows)]
    {
        windows_backend::status()
    }

    #[cfg(not(windows))]
    {
        Ok(DirectoryVerbStatus::pending())
    }
}

pub fn set(enabled: bool) -> Result<DirectoryVerbStatus, String> {
    if !NATIVE_VALIDATED {
        return Err("The Windows native context-menu adapter is awaiting isolated validation.".into());
    }

    #[cfg(windows)]
    {
        windows_backend::set(enabled)
    }

    #[cfg(not(windows))]
    {
        let _ = enabled;
        Err("The Windows directory context menu is not available on this platform.".into())
    }
}

#[cfg(windows)]
mod windows_backend;

#[cfg(test)]
mod tests {
    use super::*;

    struct Mock {
        journal: Option<Journal>,
        tree: Tree,
        events: Vec<&'static str>,
        fail_at: Option<Tree>,
        conflict_at: Option<Tree>,
        fail_persist: bool,
        discard_persist: bool,
        clear_failure: bool,
    }

    impl Default for Mock {
        fn default() -> Self {
            Self {
                journal: None,
                tree: Tree::Absent,
                events: vec![],
                fail_at: None,
                conflict_at: None,
                fail_persist: false,
                discard_persist: false,
                clear_failure: false,
            }
        }
    }

    impl Backend for Mock {
        fn journal(&mut self) -> Result<Option<Journal>, String> {
            Ok(self.journal.clone())
        }

        fn persist_new_journal(&mut self, journal: &Journal) -> Result<(), String> {
            self.events.push("persist");
            if self.fail_persist || self.journal.is_some() {
                return Err("persist failed".into());
            }
            if !self.discard_persist {
                self.journal = Some(journal.clone());
            }
            Ok(())
        }

        fn clear_verified_journal(&mut self, journal: &Journal) -> Result<(), String> {
            self.events.push("clear");
            assert_eq!(self.journal.as_ref(), Some(journal));
            assert_eq!(self.tree, Tree::Absent);
            if self.clear_failure {
                return Err("clear failed".into());
            }
            self.journal = None;
            Ok(())
        }

        fn inspect(&mut self, _: &Journal) -> Result<Tree, String> {
            Ok(self.tree)
        }

        fn transition(
            &mut self,
            journal: &Journal,
            expected: Tree,
            replacement: Tree,
        ) -> Result<(), String> {
            assert_eq!(self.journal.as_ref(), Some(journal));
            if self.conflict_at == Some(expected) {
                self.tree = Tree::Conflict;
                self.conflict_at = None;
            }
            if self.tree != expected {
                return Err("external conflict".into());
            }
            if self.fail_at == Some(replacement) {
                self.fail_at = None;
                return Err("transition failed".into());
            }
            self.events.push("write");
            self.tree = replacement;
            Ok(())
        }
    }

    fn journal() -> Journal {
        Journal::new(
            r"D:\Portable Tools\Sigma Personal V2.3.exe".into(),
            "123abc-123".into(),
        )
        .unwrap()
    }

    #[test]
    fn builds_only_quoted_executable_and_fixed_argument_placeholder() {
        let path = r"D:\个人 工具\Sigma & Demo.exe";
        assert_eq!(directory_command(path).unwrap(), format!("\"{path}\" \"%1\""));
        let record = journal();
        assert!(record.command().unwrap().ends_with("\"%1\""));
        assert!(record.owner_marker().starts_with(NAMESPACE));
    }

    #[test]
    fn refuses_ambiguous_executable_paths() {
        for path in [
            r"Sigma.exe",
            r"D:Sigma.exe",
            r"\\server\share\Sigma.exe",
            r"\\?\D:\Sigma.exe",
            r"D:\%TEMP%\Sigma.exe",
            "D:\\Sigma.exe\" argument",
            "D:\\hello\nSigma.exe",
            r"D:\folder\..\Sigma.exe",
            r"D:\folder.\Sigma.exe",
            r"D:\Sigma.exe:other.exe",
            r"D:\folder\script.bat",
        ] {
            assert!(directory_command(path).is_err(), "{path}");
        }
    }

    #[test]
    fn normal_enable_and_restore_use_same_production_algorithm() {
        let mut mock = Mock::default();
        let record = journal();
        enable(&mut mock, &record).unwrap();
        assert_eq!(mock.tree, Tree::Complete);
        assert_eq!(mock.events[0], "persist");
        assert_eq!(mock.journal.as_ref(), Some(&record));

        restore(&mut mock, &record.target).unwrap();
        assert_eq!(mock.tree, Tree::Absent);
        assert_eq!(mock.events.last(), Some(&"clear"));
        assert!(mock.journal.is_none());
    }

    #[test]
    fn never_writes_when_journal_is_not_persisted_or_verified() {
        for mut mock in [
            Mock { fail_persist: true, ..Mock::default() },
            Mock { discard_persist: true, ..Mock::default() },
        ] {
            assert!(enable(&mut mock, &journal()).is_err());
            assert_eq!(mock.tree, Tree::Absent);
            assert!(!mock.events.contains(&"write"));
        }
    }

    #[test]
    fn existing_key_is_never_overwritten() {
        for tree in [Tree::Conflict, Tree::EmptyRoot, Tree::Complete] {
            let mut mock = Mock { tree, ..Mock::default() };
            assert!(enable(&mut mock, &journal()).is_err());
            assert!(mock.journal.is_none());
            assert_eq!(mock.tree, tree);
            assert!(mock.events.is_empty());
        }
    }

    #[test]
    fn interrupted_write_recovers_proven_owned_subsets() {
        for fail_at in [Tree::Labeled, Tree::EmptyCommand, Tree::Complete] {
            let record = journal();
            let mut mock = Mock { fail_at: Some(fail_at), ..Mock::default() };
            assert!(enable(&mut mock, &record).is_err());
            assert_eq!(mock.tree, Tree::Absent);
            assert!(mock.journal.is_none());
        }
    }

    #[test]
    fn crash_after_creation_before_marker_keeps_unproven_key_and_journal() {
        let record = journal();
        let mut mock = Mock { fail_at: Some(Tree::Marked), ..Mock::default() };
        assert!(enable(&mut mock, &record).is_err());
        assert_eq!(mock.tree, Tree::EmptyRoot);
        assert_eq!(mock.journal.as_ref(), Some(&record));
        assert!(!mock.events.contains(&"clear"));
    }

    #[test]
    fn recovery_after_restart_handles_each_proven_partial_state() {
        let record = journal();
        for tree in [Tree::Absent, Tree::Marked, Tree::Labeled, Tree::EmptyCommand, Tree::Complete] {
            let mut mock = Mock { tree, journal: Some(record.clone()), ..Mock::default() };
            restore(&mut mock, &record.target).unwrap();
            assert_eq!(mock.tree, Tree::Absent);
            assert!(mock.journal.is_none());
        }
    }

    #[test]
    fn external_modification_is_never_overwritten() {
        let record = journal();
        let mut mock = Mock { conflict_at: Some(Tree::Labeled), ..Mock::default() };
        assert!(enable(&mut mock, &record).is_err());
        assert_eq!(mock.tree, Tree::Conflict);
        assert_eq!(mock.journal.as_ref(), Some(&record));
        assert!(!mock.events.contains(&"clear"));
    }

    #[test]
    fn invalid_journal_or_other_instance_refuses_restore() {
        let record = journal();
        let mut mock = Mock { tree: Tree::Complete, journal: Some(record.clone()), ..Mock::default() };
        assert!(restore(&mut mock, r"C:\other\Sigma.exe").is_err());
        mock.journal.as_mut().unwrap().namespace = "official".into();
        assert!(restore(&mut mock, &record.target).is_err());
        assert_eq!(mock.tree, Tree::Complete);
        assert!(mock.events.is_empty());
    }

    #[test]
    fn journal_retained_until_restore_is_verified_and_can_retry() {
        let record = journal();
        let mut mock = Mock { tree: Tree::Complete, journal: Some(record.clone()), clear_failure: true, ..Mock::default() };
        assert!(restore(&mut mock, &record.target).is_err());
        assert_eq!(mock.tree, Tree::Absent);
        assert_eq!(mock.journal.as_ref(), Some(&record));
        mock.clear_failure = false;
        restore(&mut mock, &record.target).unwrap();
        assert!(mock.journal.is_none());
    }

    #[test]
    fn runtime_gate_does_not_enable_unverified_windows_registration() {
        assert!(!status().unwrap().available);
        assert!(set(true).is_err());
        assert!(set(false).is_err());
    }

    #[test]
    fn menu_caption_is_explicit_not_a_default_association() {
        assert!(LABEL.contains("Open with Sigma"));
    }
}
