// SPDX-License-Identifier: GPL-3.0-or-later
//
// TEST-ONLY transaction model. Not a Windows registry adapter. This describes
// the guarantees such an adapter must implement before integration is enabled;
// real Windows APIs have not been verified to provide the compare-and-exchange
// and durable write semantics expressed here.

const NAMESPACE: &str = "com.sigma-file-manager.personal-v2-3";
const JOURNAL_VERSION: u32 = 1;

// Three abstract slots, not real registry paths. A value may represent absent
// storage or an exact opaque snapshot of typed contents.
type Value = Option<Vec<u8>>;
type State = [Value; 3];

#[derive(Debug, Clone, PartialEq, Eq)]
struct Record {
    version: u32,
    namespace: String,
    owner: String,
    before: State,
    desired: State,
}

impl Record {
    fn new(owner: &str, before: State, desired: State) -> Self {
        Self {
            version: JOURNAL_VERSION,
            namespace: NAMESPACE.to_string(),
            owner: owner.to_string(),
            before,
            desired,
        }
    }

    fn valid_for(&self, owner: &str) -> bool {
        self.version == JOURNAL_VERSION
            && self.namespace == NAMESPACE
            && !owner.is_empty()
            && self.owner == owner
            && self.before != self.desired
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Error {
    NoJournal,
    JournalAlreadyPresent,
    JournalWrite,
    JournalClear,
    Identity,
    Conflict,
    Write,
    Verify,
}

trait Backend {
    fn read(&mut self) -> Result<State, Error>;
    fn journal(&mut self) -> Result<Option<Record>, Error>;

    // An actual implementation must fsync/flush the write and validate the
    // durable record before reporting success. The in-memory mock does not
    // demonstrate filesystem crash durability.
    fn persist_journal(&mut self, record: &Record) -> Result<(), Error>;
    fn clear_journal(&mut self) -> Result<(), Error>;

    // Must write only if this slot STILL has the exact expected value; this
    // contract is intentionally stronger than a naive Windows read+write.
    fn compare_exchange(
        &mut self,
        slot: usize,
        expected: &Value,
        replacement: &Value,
    ) -> Result<(), Error>;
}

fn recover<B: Backend>(backend: &mut B, owner: &str) -> Result<(), Error> {
    let record = backend.journal()?.ok_or(Error::NoJournal)?;
    if !record.valid_for(owner) {
        return Err(Error::Identity);
    }

    let current = backend.read()?;
    // Check all slots before making any write. A third-party edit anywhere
    // means recovery cannot safely reconstruct the complete previous state.
    for (index, value) in current.iter().enumerate() {
        if value != &record.before[index] && value != &record.desired[index] {
            return Err(Error::Conflict);
        }
    }

    for (index, value) in current.iter().enumerate() {
        if value != &record.before[index] {
            // Another change since preflight must be rejected at the write.
            backend.compare_exchange(index, value, &record.before[index])?;
        }
    }

    if backend.read()? != record.before {
        return Err(Error::Verify);
    }
    // Only delete a recovery record AFTER verified restoration.
    backend.clear_journal()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct ApplyFailure {
    cause: Error,
    recovery: Option<Result<(), Error>>,
}

fn apply<B: Backend>(backend: &mut B, record: &Record, owner: &str) -> Result<(), ApplyFailure> {
    let fail_before_changes = |cause| ApplyFailure {
        cause,
        recovery: None,
    };
    if !record.valid_for(owner) {
        return Err(fail_before_changes(Error::Identity));
    }
    if backend.journal().map_err(fail_before_changes)?.is_some() {
        return Err(fail_before_changes(Error::JournalAlreadyPresent));
    }
    if backend.read().map_err(fail_before_changes)? != record.before {
        return Err(fail_before_changes(Error::Conflict));
    }

    backend.persist_journal(record).map_err(fail_before_changes)?;
    if backend.journal().map_err(fail_before_changes)?.as_ref() != Some(record) {
        return Err(fail_before_changes(Error::Verify));
    }

    let result = (|| {
        for (index, value) in record.before.iter().enumerate() {
            if value != &record.desired[index] {
                backend.compare_exchange(index, value, &record.desired[index])?;
            }
        }
        if backend.read()? != record.desired {
            return Err(Error::Verify);
        }
        Ok(())
    })();

    match result {
        Ok(()) => Ok(()), // journal deliberately remains available for restore
        Err(cause) => Err(ApplyFailure {
            cause,
            recovery: Some(recover(backend, owner)),
        }),
    }
}

#[derive(Default)]
struct Mock {
    state: State,
    record: Option<Record>,
    events: Vec<&'static str>,
    fail_journal: bool,
    discard_journal: bool,
    fail_clear: bool,
    fail_write_at: Option<usize>,
    concurrent_edit_at: Option<usize>,
}

impl Backend for Mock {
    fn read(&mut self) -> Result<State, Error> {
        self.events.push("read");
        Ok(self.state.clone())
    }

    fn journal(&mut self) -> Result<Option<Record>, Error> {
        Ok(self.record.clone())
    }

    fn persist_journal(&mut self, record: &Record) -> Result<(), Error> {
        self.events.push("persist");
        if self.fail_journal {
            return Err(Error::JournalWrite);
        }
        if !self.discard_journal {
            self.record = Some(record.clone());
        }
        Ok(())
    }

    fn clear_journal(&mut self) -> Result<(), Error> {
        self.events.push("clear");
        if self.fail_clear {
            return Err(Error::JournalClear);
        }
        self.record = None;
        Ok(())
    }

    fn compare_exchange(
        &mut self,
        slot: usize,
        expected: &Value,
        replacement: &Value,
    ) -> Result<(), Error> {
        if self.concurrent_edit_at == Some(slot) {
            self.concurrent_edit_at = None;
            self.state[slot] = value("external-edit");
        }
        if &self.state[slot] != expected {
            return Err(Error::Conflict);
        }
        if self.fail_write_at == Some(slot) {
            self.fail_write_at = None;
            return Err(Error::Write);
        }
        assert!(self.record.is_some(), "no change without recovery journal");
        self.events.push("write");
        self.state[slot] = replacement.clone();
        Ok(())
    }
}

fn value(data: &str) -> Value {
    Some(data.as_bytes().to_vec())
}

fn fixture() -> (Mock, Record) {
    let before = [None, value("old-handler"), value("raw-previous-value")];
    let desired = [value("new-1"), value("new-2"), value("new-3")];
    (
        Mock {
            state: before.clone(),
            ..Mock::default()
        },
        Record::new("instance-A", before, desired),
    )
}

#[test]
fn preserves_exact_original_state_and_journals_before_any_write() {
    let (mut backend, record) = fixture();
    apply(&mut backend, &record, "instance-A").unwrap();
    assert_eq!(backend.state, record.desired);
    assert_eq!(backend.record, Some(record.clone()));
    let persist = backend.events.iter().position(|event| *event == "persist").unwrap();
    let first_write = backend.events.iter().position(|event| *event == "write").unwrap();
    assert!(persist < first_write);

    recover(&mut backend, "instance-A").unwrap();
    assert_eq!(backend.state, record.before);
    assert!(backend.record.is_none());
    assert_eq!(backend.events.last(), Some(&"clear"));
}

#[test]
fn journal_write_failure_leaves_all_slots_untouched() {
    let (mut backend, record) = fixture();
    backend.fail_journal = true;
    let error = apply(&mut backend, &record, "instance-A").unwrap_err();
    assert_eq!(error.cause, Error::JournalWrite);
    assert_eq!(error.recovery, None);
    assert_eq!(backend.state, record.before);
    assert!(!backend.events.contains(&"write"));
}

#[test]
fn journal_readback_is_required_before_the_first_write() {
    let (mut backend, record) = fixture();
    backend.discard_journal = true;
    let error = apply(&mut backend, &record, "instance-A").unwrap_err();
    assert_eq!(error.cause, Error::Verify);
    assert!(!backend.events.contains(&"write"));
}

#[test]
fn failure_during_apply_restores_preimage() {
    let (mut backend, record) = fixture();
    backend.fail_write_at = Some(1);
    let error = apply(&mut backend, &record, "instance-A").unwrap_err();
    assert_eq!(error.cause, Error::Write);
    assert_eq!(error.recovery, Some(Ok(())));
    assert_eq!(backend.state, record.before);
    assert!(backend.record.is_none());
}

#[test]
fn restart_recovers_every_prefix_of_interrupted_apply() {
    for count in 0..=3 {
        let (mut backend, record) = fixture();
        backend.persist_journal(&record).unwrap();
        for index in 0..count {
            backend.state[index] = record.desired[index].clone();
        }
        recover(&mut backend, "instance-A").unwrap();
        assert_eq!(backend.state, record.before);
        assert!(backend.record.is_none());
    }
}

#[test]
fn third_party_conflict_is_detected_before_any_recovery_write() {
    let (mut backend, record) = fixture();
    apply(&mut backend, &record, "instance-A").unwrap();
    backend.state[2] = value("another-file-manager");
    let external_state = backend.state.clone();
    backend.events.clear();

    assert_eq!(recover(&mut backend, "instance-A"), Err(Error::Conflict));
    assert_eq!(backend.state, external_state);
    assert_eq!(backend.record, Some(record));
    assert!(!backend.events.contains(&"write"));
    assert!(!backend.events.contains(&"clear"));
}

#[test]
fn edits_between_preflight_and_write_are_refused_and_journal_retained() {
    let (mut backend, record) = fixture();
    backend.concurrent_edit_at = Some(1);
    let error = apply(&mut backend, &record, "instance-A").unwrap_err();
    assert_eq!(error.cause, Error::Conflict);
    assert_eq!(error.recovery, Some(Err(Error::Conflict)));
    assert_eq!(backend.state[1], value("external-edit"));
    assert_eq!(backend.record, Some(record));
}

#[test]
fn interrupted_recovery_is_resumable_without_guessing_original_values() {
    let (mut backend, record) = fixture();
    apply(&mut backend, &record, "instance-A").unwrap();
    backend.fail_write_at = Some(1);
    assert_eq!(recover(&mut backend, "instance-A"), Err(Error::Write));
    assert_eq!(backend.record, Some(record.clone()));

    recover(&mut backend, "instance-A").unwrap();
    assert_eq!(backend.state, record.before);
    assert!(backend.record.is_none());
}

#[test]
fn failed_journal_cleanup_never_erases_a_valid_recovery_record() {
    let (mut backend, record) = fixture();
    apply(&mut backend, &record, "instance-A").unwrap();
    backend.fail_clear = true;
    assert_eq!(recover(&mut backend, "instance-A"), Err(Error::JournalClear));
    assert_eq!(backend.state, record.before);
    assert_eq!(backend.record, Some(record));
    backend.fail_clear = false;
    recover(&mut backend, "instance-A").unwrap();
    assert!(backend.record.is_none());
}

#[test]
fn no_journal_means_no_writes_or_cleanup() {
    let (mut backend, record) = fixture();
    assert_eq!(recover(&mut backend, "instance-A"), Err(Error::NoJournal));
    assert_eq!(backend.state, record.before);
    assert!(backend.events.is_empty());
}

#[test]
fn another_instance_or_namespace_cannot_recover_or_overwrite_journal() {
    let (mut backend, record) = fixture();
    apply(&mut backend, &record, "instance-A").unwrap();
    let previous = backend.state.clone();
    backend.events.clear();

    assert_eq!(recover(&mut backend, "instance-B"), Err(Error::Identity));
    let error = apply(&mut backend, &record, "instance-A").unwrap_err();
    assert_eq!(error.cause, Error::JournalAlreadyPresent);
    backend.record.as_mut().unwrap().namespace = "official-sigma".to_string();
    assert_eq!(recover(&mut backend, "instance-A"), Err(Error::Identity));
    assert_eq!(backend.state, previous);
    assert!(!backend.events.contains(&"write"));
    assert!(!backend.events.contains(&"clear"));
}

#[test]
fn external_change_before_enable_aborts_without_creating_journal() {
    let (mut backend, record) = fixture();
    backend.state[0] = value("another-file-manager");
    let result = apply(&mut backend, &record, "instance-A").unwrap_err();
    assert_eq!(result.cause, Error::Conflict);
    assert!(backend.record.is_none());
    assert!(!backend.events.contains(&"persist"));
    assert!(!backend.events.contains(&"write"));
}
