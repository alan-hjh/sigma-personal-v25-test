// SPDX-License-Identifier: GPL-3.0-or-later
//! Per-user, explicitly requested static filesystem-directory verbs.
//! No Win+E interception, Explorer replacement, COM handlers or elevation.
//! The pure model plans an exact before/after transition. Windows uses a
//! durable write-ahead recovery record and verified ordinary registry steps.
//! KTM is unavailable on the tested Windows host; no atomicity is claimed.

use serde::{Deserialize, Serialize};

const NAMESPACE: &str = "com.sigma-file-manager.personal-v2-5";
const DEFAULT_VERB: &str = "com.sigma-file-manager.personal-v2-5.default";
const MENU_VERB: &str = "com.sigma-file-manager.personal-v2-5.open";

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum IntegrationFeature {
    FolderDefault,
    ContextMenu,
}

impl IntegrationFeature {
    fn verb(self) -> &'static str {
        match self {
            Self::FolderDefault => DEFAULT_VERB,
            Self::ContextMenu => MENU_VERB,
        }
    }

    fn journal_key(self) -> &'static str {
        match self {
            Self::FolderDefault => "folderDefault",
            Self::ContextMenu => "contextMenu",
        }
    }

    fn label(self) -> &'static str {
        match self {
            Self::FolderDefault => "Open folder in Sigma Personal V2.5",
            Self::ContextMenu => "Open with Sigma Personal V2.5 / 使用 Sigma 打开",
        }
    }
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FeatureStatus {
    available: bool,
    enabled: bool,
    recovery_available: bool,
    state: &'static str,
    detail: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    registered_target: Option<String>,
}

impl FeatureStatus {
    fn new(state: &'static str, detail: impl Into<String>) -> Self {
        Self {
            available: false,
            enabled: false,
            recovery_available: false,
            state,
            detail: detail.into(),
            registered_target: None,
        }
    }

    fn conflict(detail: impl Into<String>) -> Self {
        Self::new("conflict", detail)
    }
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct IntegrationStatus {
    folder_default: FeatureStatus,
    context_menu: FeatureStatus,
}

impl IntegrationStatus {
    fn unavailable(message: &str) -> Self {
        Self {
            folder_default: FeatureStatus::new("unsupported", message),
            context_menu: FeatureStatus::new("unsupported", message),
        }
    }
}

// Registry value type and original bytes, not a lossy decoded string.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
struct RawValue {
    kind: u32,
    bytes: Vec<u8>,
}

impl RawValue {
    fn string(value: &str) -> Self {
        Self {
            kind: 1, // REG_SZ
            bytes: value.encode_utf16().chain(std::iter::once(0))
                .flat_map(u16::to_le_bytes).collect(),
        }
    }
}

fn known_default(value: &Option<RawValue>) -> bool {
    value.as_ref().is_none_or(|v| ["none", "open", "explore"].iter()
        .any(|name| *v == RawValue::string(name)))
}

fn is_registered_default(value: &Option<RawValue>) -> bool {
    value.as_ref() == Some(&RawValue::string(DEFAULT_VERB))
}

// The original values of all defaults we rely on are recorded. Changes made
// by another process to any of these (including a new machine default) are
// never overwritten or interpreted as ownership.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
struct GuardValues {
    user_folder: Option<RawValue>,
    machine_directory: Option<RawValue>,
    machine_folder: Option<RawValue>,
    effective_other: EffectiveGuard,
    machine_other: EffectiveGuard,
    user_other: EffectiveGuard,
}

// Only names of unrelated effective shell verbs and values needed to verify
// the standard open/explore handlers are preserved. No arbitrary handler
// contents are read or written. This fingerprint is transactional and saved
// in the exact journal, so even implicit merged-view shadowing aborts.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
struct EffectiveGuard {
    directory_children: Vec<String>,
    folder_children: Vec<String>,
    canonical_handlers: Vec<CanonicalHandler>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
struct CanonicalHandler {
    path: String,
    child_names: Vec<String>,
    default_value: Option<RawValue>,
    delegate_execute: Option<RawValue>,
    explorer_command_handler: Option<RawValue>,
}

impl GuardValues {
    fn safe(&self) -> bool {
        known_default(&self.user_folder) && known_default(&self.machine_directory)
            && known_default(&self.machine_folder)
    }

    fn direct_matches(&self, other: &Self) -> bool {
        self.user_folder == other.user_folder && self.machine_directory == other.machine_directory
            && self.machine_folder == other.machine_folder && self.machine_other == other.machine_other
            && self.user_other == other.user_other
    }

    fn canonical_fallback_available(&self, verb: &str) -> bool {
        self.effective_other.canonical_handlers.iter().any(|handler| {
            [format!(r"Directory\shell\{verb}"), format!(r"Folder\shell\{verb}"),
                format!(r"Directory\shell\{verb}\command"), format!(r"Folder\shell\{verb}\command")]
                .iter().any(|path| path == &handler.path)
                && ((handler.path.ends_with(r"\command") && usable_handler_value(&handler.default_value))
                    || usable_clsid(&handler.delegate_execute)
                    || usable_clsid(&handler.explorer_command_handler))
        })
    }
}

fn handler_text(value: &Option<RawValue>) -> Option<String> {
    let raw = value.as_ref()?;
    if !matches!(raw.kind, 1 | 2) || raw.bytes.len() <= 2 || raw.bytes.len() % 2 != 0 {
        return None;
    }
    let mut units: Vec<u16> = raw.bytes.chunks_exact(2)
        .map(|pair| u16::from_le_bytes([pair[0], pair[1]])).collect();
    if units.pop() != Some(0) || units.contains(&0) { return None; }
    let value = String::from_utf16(&units).ok()?;
    (!value.trim().is_empty()).then_some(value)
}

fn usable_handler_value(value: &Option<RawValue>) -> bool {
    handler_text(value).is_some()
}

fn usable_clsid(value: &Option<RawValue>) -> bool {
    let Some(text) = handler_text(value) else { return false; };
    let Some(text) = text.strip_prefix('{').and_then(|s| s.strip_suffix('}')) else { return false; };
    let components: Vec<&str> = text.split('-').collect();
    components.len() == 5 && components.iter().zip([8, 4, 4, 4, 12])
        .all(|(part, size)| part.len() == size && part.bytes().all(|b| b.is_ascii_hexdigit()))
        && text.bytes().any(|b| b.is_ascii_hexdigit() && b != b'0')
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
struct Journal {
    version: u32,
    namespace: String,
    feature: IntegrationFeature,
    token: String,
    target: String,
    original_default: Option<RawValue>,
    guard: GuardValues,
}

impl Journal {
    fn new(
        feature: IntegrationFeature, target: &str, token: &str, snapshot: &Snapshot,
    ) -> Result<Self, String> {
        let value = Self {
            version: 1,
            namespace: NAMESPACE.into(),
            feature,
            token: token.into(),
            target: target.into(),
            original_default: snapshot.default_value.clone(),
            guard: snapshot.guard.clone(),
        };
        value.validate(feature)?;
        Ok(value)
    }

    fn validate(&self, expected: IntegrationFeature) -> Result<(), String> {
        if self.version != 1 || self.namespace != NAMESPACE || self.feature != expected
            || self.token.len() != 32 || !self.token.bytes().all(|b| b.is_ascii_hexdigit())
            || !self.guard.safe()
            || !(known_default(&self.original_default)
                || (expected == IntegrationFeature::ContextMenu && is_registered_default(&self.original_default)))
        {
            return Err("Unrecognized or unsafe shell recovery record; nothing was changed.".into());
        }
        directory_command(&self.target)?;
        Ok(())
    }

    fn marker(&self) -> String {
        format!("{}:{}:{}", NAMESPACE, self.feature.journal_key(), self.token)
    }

    fn command(&self) -> Result<String, String> {
        directory_command(&self.target)
    }
}

fn directory_command(target: &str) -> Result<String, String> {
    // Native static verb, not a shell script. Reject special namespaces,
    // placeholder expansion, ADS, reserved/ambiguous Win32 names and invalid
    // executable paths. The actual target existence is checked separately.
    let bytes = target.as_bytes();
    if bytes.len() < 8 || !bytes[0].is_ascii_alphabetic() || bytes[1] != b':'
        || bytes[2] != b'\\' || !target.to_ascii_lowercase().ends_with(".exe")
        || target.chars().any(|c| c.is_control() || matches!(c, '"' | '%' | '<' | '>' | '|' | '*' | '?' | '/'))
        || target[3..].contains(':')
        || target[3..].split('\\').any(|part| {
            let stem = part.split('.').next().unwrap_or("").trim_end().to_ascii_uppercase();
            part.is_empty() || part.ends_with(&['.', ' '][..])
                || matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$" | "CLOCK$")
                || ["COM", "LPT"].iter().any(|prefix| stem.strip_prefix(*prefix)
                    .is_some_and(|suffix| matches!(suffix, "1"|"2"|"3"|"4"|"5"|"6"|"7"|"8"|"9"|"¹"|"²"|"³")))
        })
    {
        return Err("Only an ordinary local absolute executable path is supported.".into());
    }
    Ok(format!("\"{target}\" --personal-folder \"%1\""))
}

// Observed complete record, no partial ownership. A single transaction
// either produces the exact pair or none; an external partial edit conflicts.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
enum Registration {
    #[default]
    Absent,
    Owned(Journal),
    // Durable exact journal plus an absent or verified owned operation prefix.
    Pending(Journal),
    Conflict,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
struct Snapshot {
    default_value: Option<RawValue>,
    guard: GuardValues,
    foreign_user_override: bool,
    merged_view_conflict: bool,
    folder_collision: bool,
    context_collision: bool,
    folder_default: Registration,
    context_menu: Registration,
}

impl Snapshot {
    fn record(&self, feature: IntegrationFeature) -> &Registration {
        match feature {
            IntegrationFeature::FolderDefault => &self.folder_default,
            IntegrationFeature::ContextMenu => &self.context_menu,
        }
    }

    fn record_mut(&mut self, feature: IntegrationFeature) -> &mut Registration {
        match feature {
            IntegrationFeature::FolderDefault => &mut self.folder_default,
            IntegrationFeature::ContextMenu => &mut self.context_menu,
        }
    }

    fn collision(&self, feature: IntegrationFeature) -> bool {
        match feature {
            IntegrationFeature::FolderDefault => self.folder_collision,
            IntegrationFeature::ContextMenu => self.context_collision,
        }
    }

    fn safe_baseline(&self) -> bool {
        !self.foreign_user_override && !self.merged_view_conflict && self.guard.safe()
            && (!matches!(&self.folder_default, Registration::Owned(_)) || is_registered_default(&self.default_value))
            && (known_default(&self.default_value)
                || (is_registered_default(&self.default_value)
                    && matches!(&self.folder_default, Registration::Owned(journal)
                        if journal.guard == self.guard && journal.feature == IntegrationFeature::FolderDefault)
                    && !self.folder_collision))
    }

    fn explicit_standard_default(&self) -> bool {
        // Ordinary registry staging cannot safely create *any* verb if
        // the existing default would depend on first-verb fallback ordering.
        let original_user_default = if is_registered_default(&self.default_value) {
            match &self.folder_default {
                Registration::Owned(journal) | Registration::Pending(journal) => &journal.original_default,
                _ => return false,
            }
        } else {
            &self.default_value
        };
        let effective = original_user_default.as_ref().or(self.guard.machine_directory.as_ref());
        if effective == Some(&RawValue::string("none")) || effective == Some(&RawValue::string("open")) {
            self.guard.canonical_fallback_available("open")
        } else if effective == Some(&RawValue::string("explore")) {
            self.guard.canonical_fallback_available("explore")
        } else {
            false
        }
    }

    fn pending_recoverable(&self, feature: IntegrationFeature, journal: &Journal) -> bool {
        if journal.validate(feature).is_err() || self.foreign_user_override || self.collision(feature)
            || !journal.guard.direct_matches(&self.guard)
        {
            return false;
        }
        if feature == IntegrationFeature::FolderDefault {
            self.default_value == journal.original_default || is_registered_default(&self.default_value)
        } else {
            self.default_value == journal.original_default
                && (known_default(&self.default_value)
                    || (is_registered_default(&self.default_value)
                        && matches!(&self.folder_default, Registration::Owned(_))))
        }
    }

    fn feature_status(&self, feature: IntegrationFeature, current_target: Option<&str>) -> FeatureStatus {
        if let Registration::Pending(journal) = self.record(feature) {
            if !self.pending_recoverable(feature, journal) {
                return FeatureStatus::conflict("Interrupted journal conflicts with externally changed registry state. No changes are made.");
            }
            let mut status = FeatureStatus::new("recoveryRequired",
                "An interrupted operation has a durable exact ownership record. Explicit recovery removes only verified owned state and restores the original default if still owned.");
            status.enabled = feature == IntegrationFeature::FolderDefault && is_registered_default(&self.default_value);
            status.recovery_available = true;
            status.registered_target = Some(journal.target.clone());
            return status;
        }
        let other_pending = if feature == IntegrationFeature::FolderDefault {
            matches!(&self.context_menu, Registration::Pending(_))
        } else {
            matches!(&self.folder_default, Registration::Pending(_))
        };
        if other_pending {
            if let Registration::Owned(journal) = self.record(feature) {
                if journal.validate(feature).is_err() || !journal.guard.direct_matches(&self.guard)
                    || self.foreign_user_override || self.collision(feature)
                    || (feature == IntegrationFeature::FolderDefault && !is_registered_default(&self.default_value)) {
                    return FeatureStatus::conflict("Owned registration conflicts while another operation is interrupted.");
                }
                let mut status = FeatureStatus::new(
                    if current_target == Some(journal.target.as_str()) { "registered" } else { "recoveryRequired" },
                    "Exact owned registration remains; recover the interrupted other feature before changing this registration.",
                );
                status.enabled = true;
                status.registered_target = Some(journal.target.clone());
                return status;
            }
            if matches!(self.record(feature), Registration::Absent) {
                return FeatureStatus::new("notRegistered", "Recover the interrupted other feature before enabling this registration.");
            }
        }
        if !self.safe_baseline() || self.collision(feature) {
            return FeatureStatus::conflict("Existing folder shell handlers or default values are not a verified standard baseline. No changes are made.");
        }
        match self.record(feature) {
            Registration::Pending(_) => unreachable!("pending state handled before standard baseline"),
            Registration::Conflict => FeatureStatus::conflict("A namespaced verb or recovery record does not exactly match our ownership data. No changes are made."),
            Registration::Absent => {
                if feature == IntegrationFeature::FolderDefault && is_registered_default(&self.default_value) {
                    return FeatureStatus::conflict("The current folder default points at an unowned verb.");
                }
                if !self.explicit_standard_default() {
                    return FeatureStatus::conflict("Cannot prove an existing explicit standard default and its available canonical open/explore fallback. No verb is added.");
                }
                if matches!(&self.folder_default, Registration::Pending(_)) || matches!(&self.context_menu, Registration::Pending(_)) {
                    return FeatureStatus::new("notRegistered", "Recover the interrupted shell integration operation before enabling another feature.");
                }
                let mut status = FeatureStatus::new(
                    "notRegistered",
                    if current_target.is_some() {
                        "Not registered. This is an optional, per-user filesystem-directory static verb."
                    } else {
                        "The current portable executable is not an eligible ordinary local file."
                    },
                );
                status.available = current_target.is_some();
                status
            }
            Registration::Owned(journal) => {
                if journal.validate(feature).is_err() || journal.guard != self.guard
                    || (feature == IntegrationFeature::FolderDefault && !is_registered_default(&self.default_value))
                    || !self.explicit_standard_default()
                {
                    return FeatureStatus::conflict("The registration or its original standard default baseline has changed externally. No changes are made.");
                }
                let matching_target = current_target == Some(journal.target.as_str());
                let mut status = FeatureStatus::new(
                    if matching_target { "registered" } else { "recoveryRequired" },
                    if matching_target {
                        "Exact static verb registration verified in the registry. Actual Explorer double-click behavior requires a Windows interaction check."
                    } else {
                        "The exact registration belongs to a different or moved portable executable. Restore it first using the saved record; the original executable is not required."
                    },
                );
                status.available = matching_target;
                // Registration is present; this is not a guarantee that its
                // executable still exists or Windows uses it successfully.
                status.enabled = true;
                status.recovery_available = true;
                status.registered_target = Some(journal.target.clone());
                status
            }
        }
    }

    fn status(&self, current_target: Option<&str>) -> IntegrationStatus {
        IntegrationStatus {
            folder_default: self.feature_status(IntegrationFeature::FolderDefault, current_target),
            context_menu: self.feature_status(IntegrationFeature::ContextMenu, current_target),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
enum Change {
    Register(Journal),
    Restore(Journal),
}

#[derive(Clone, Debug)]
struct Plan {
    changes: Vec<Change>,
    expected: Snapshot,
}

fn plan_feature(
    snapshot: &Snapshot, feature: IntegrationFeature, enabled: bool,
    target: Option<&str>, token: &str,
) -> Result<Plan, String> {
    let other = if feature == IntegrationFeature::FolderDefault { IntegrationFeature::ContextMenu } else { IntegrationFeature::FolderDefault };
    if matches!(snapshot.record(other), Registration::Pending(_)) {
        return Err("Recover the interrupted other operation first.".into());
    }
    let status = snapshot.feature_status(feature, target);
    let mut expected = snapshot.clone();
    let change = if enabled {
        if status.state == "registered" {
            None
        } else if status.state == "notRegistered" && status.available {
            let journal = Journal::new(feature, target.ok_or("No eligible portable executable.")?, token, snapshot)?;
            if feature == IntegrationFeature::FolderDefault {
                expected.default_value = Some(RawValue::string(DEFAULT_VERB));
            }
            *expected.record_mut(feature) = Registration::Owned(journal.clone());
            Some(Change::Register(journal))
        } else {
            return Err(status.detail);
        }
    } else if status.recovery_available {
        let journal = match snapshot.record(feature) {
            Registration::Owned(journal) | Registration::Pending(journal) => journal,
            _ => return Err("No exact ownership record to restore.".into()),
        };
        if feature == IntegrationFeature::FolderDefault {
            expected.default_value = journal.original_default.clone();
        }
        *expected.record_mut(feature) = Registration::Absent;
        if matches!(snapshot.record(feature), Registration::Pending(_)) {
            // Exact owned parent cleanup may restore the original merged view.
            expected.guard.effective_other = journal.guard.effective_other.clone();
            expected.merged_view_conflict = false;
        }
        Some(Change::Restore(journal.clone()))
    } else if matches!(snapshot.record(feature), Registration::Absent)
        && !(feature == IntegrationFeature::FolderDefault && is_registered_default(&snapshot.default_value))
    {
        // Already absent: no operation, even on a nonstandard machine.
        None
    } else {
        return Err(status.detail);
    };
    Ok(Plan { changes: change.into_iter().collect(), expected })
}

fn plan_restore_all(snapshot: &Snapshot, target: Option<&str>) -> Result<Plan, String> {
    // Resolve the one verified interrupted record first. The ordinary backend
    // applies each independently and re-reads actual state between operations.
    let first = if matches!(&snapshot.folder_default, Registration::Pending(_)) {
        IntegrationFeature::FolderDefault
    } else { IntegrationFeature::ContextMenu };
    let second = if first == IntegrationFeature::FolderDefault { IntegrationFeature::ContextMenu } else { IntegrationFeature::FolderDefault };
    let initial = plan_feature(snapshot, first, false, target, "")?;
    let remaining = plan_feature(&initial.expected, second, false, target, "")?;
    let mut changes = initial.changes;
    changes.extend(remaining.changes);
    Ok(Plan { changes, expected: remaining.expected })
}

#[cfg(windows)]
mod windows_backend;

fn production_supported() -> bool {
    #[cfg(windows)]
    {
        !cfg!(debug_assertions) && crate::app_dirs::PERSONAL_BUILD
            && crate::app_dirs::is_portable() && !crate::app_dirs::is_isolated()
    }
    #[cfg(not(windows))]
    { false }
}
const UNSUPPORTED: &str = "Live folder integration is available only in the standalone Personal V2.5 Windows release, not isolated Debug tests or other platforms.";

#[tauri::command]
pub fn personal_shell_integration_status(window: tauri::WebviewWindow) -> Result<IntegrationStatus, String> {
    if window.label() != "main" || !production_supported() {
        return Ok(IntegrationStatus::unavailable(UNSUPPORTED));
    }
    #[cfg(windows)]
    {
        return Ok(windows_backend::status().unwrap_or_else(|error| IntegrationStatus::unavailable(&error)));
    }
    #[cfg(not(windows))]
    Ok(IntegrationStatus::unavailable(UNSUPPORTED))
}

#[tauri::command]
pub fn personal_shell_integration_set(
    window: tauri::WebviewWindow,
    feature: IntegrationFeature,
    enabled: bool,
) -> Result<IntegrationStatus, String> {
    if window.label() != "main" {
        return Err("Shell registration may be changed only from the main Personal settings window.".into());
    }
    if !production_supported() {
        return Err(UNSUPPORTED.into());
    }
    #[cfg(windows)]
    { return windows_backend::set(feature, enabled); }
    #[cfg(not(windows))]
    { let _ = (feature, enabled); Err(UNSUPPORTED.into()) }
}

#[tauri::command]
pub fn personal_shell_integration_restore_all(
    window: tauri::WebviewWindow,
) -> Result<IntegrationStatus, String> {
    if window.label() != "main" {
        return Err("Shell registration may be restored only from the main Personal settings window.".into());
    }
    if !production_supported() {
        return Err(UNSUPPORTED.into());
    }
    #[cfg(windows)]
    { return windows_backend::restore_all(); }
    #[cfg(not(windows))]
    Err(UNSUPPORTED.into())
}

#[cfg(test)]
mod tests {
    use super::*;

    const TARGET: &str = r"D:\Synthetic Tools\SigmaPersonalV25.exe";
    const TOKEN: &str = "0123456789abcdef0123456789abcdef";

    fn baseline() -> Snapshot {
        Snapshot {
            guard: GuardValues { machine_directory: Some(RawValue::string("none")),
                effective_other: EffectiveGuard { canonical_handlers: vec![
                    CanonicalHandler { path: r"Folder\shell\open\command".into(), child_names: vec![],
                        default_value: Some(RawValue::string("synthetic standard open")),
                        delegate_execute: None, explorer_command_handler: None },
                    CanonicalHandler { path: r"Folder\shell\explore\command".into(), child_names: vec![],
                        default_value: Some(RawValue::string("synthetic standard explore")),
                        delegate_execute: None, explorer_command_handler: None },
                ], ..Default::default() }, ..Default::default() },
            ..Default::default()
        }
    }

    fn toggle(s: &Snapshot, feature: IntegrationFeature, enabled: bool) -> Snapshot {
        plan_feature(s, feature, enabled, Some(TARGET), TOKEN).unwrap().expected
    }

    #[test]
    fn independent_combinations_and_exact_default_restore() {
        for original in [None, Some(RawValue::string("none")), Some(RawValue::string("open")), Some(RawValue::string("explore"))] {
            let start = Snapshot { default_value: original.clone(), ..baseline() };
            let menu = toggle(&start, IntegrationFeature::ContextMenu, true);
            assert_eq!(menu.default_value, original);
            let both = toggle(&menu, IntegrationFeature::FolderDefault, true);
            assert_eq!(both.default_value, Some(RawValue::string(DEFAULT_VERB)));
            let menu_only = toggle(&both, IntegrationFeature::FolderDefault, false);
            assert_eq!(menu_only, menu);
            assert_eq!(toggle(&menu_only, IntegrationFeature::ContextMenu, false), start);

            let folder_only = toggle(&start, IntegrationFeature::FolderDefault, true);
            let both = toggle(&folder_only, IntegrationFeature::ContextMenu, true);
            assert_eq!(toggle(&both, IntegrationFeature::ContextMenu, false), folder_only);
            assert_eq!(plan_restore_all(&both, Some(TARGET)).unwrap().expected, start);
        }
    }

    #[test]
    fn implicit_baseline_without_canonical_fallback_cannot_stage_either_verb() {
        let original = Snapshot::default();
        for feature in [IntegrationFeature::FolderDefault, IntegrationFeature::ContextMenu] {
            assert!(plan_feature(&original, feature, true, Some(TARGET), TOKEN).is_err());
        }
        let mut no_open = baseline();
        no_open.guard.effective_other.canonical_handlers.clear();
        for feature in [IntegrationFeature::FolderDefault, IntegrationFeature::ContextMenu] {
            assert!(plan_feature(&no_open, feature, true, Some(TARGET), TOKEN).is_err());
        }
    }

    #[test]
    fn malformed_or_nonstandard_default_refuses_mutation() {
        for value in [RawValue { kind: 2, bytes: RawValue::string("none").bytes },
            RawValue { kind: 1, bytes: vec![b'n', 0] }, RawValue::string("custom-handler"), RawValue::string("")] {
            let snap = Snapshot { default_value: Some(value), ..baseline() };
            assert!(plan_feature(&snap, IntegrationFeature::FolderDefault, true, Some(TARGET), TOKEN).is_err());
            assert!(plan_feature(&snap, IntegrationFeature::ContextMenu, true, Some(TARGET), TOKEN).is_err());
        }
        let mut snap = baseline();
        snap.foreign_user_override = true;
        assert!(plan_feature(&snap, IntegrationFeature::FolderDefault, true, Some(TARGET), TOKEN).is_err());
        let mut snap = baseline();
        snap.context_collision = true;
        assert!(plan_feature(&snap, IntegrationFeature::ContextMenu, true, Some(TARGET), TOKEN).is_err());
        assert!(plan_feature(&Snapshot::default(), IntegrationFeature::ContextMenu, true, Some(TARGET), TOKEN).is_err());
    }

    #[test]
    fn external_changes_to_owned_verb_or_default_are_not_overwritten() {
        let mut snap = toggle(&baseline(), IntegrationFeature::FolderDefault, true);
        snap.default_value = Some(RawValue::string("open"));
        assert!(!snap.status(Some(TARGET)).folder_default.recovery_available);
        assert!(plan_restore_all(&snap, Some(TARGET)).is_err());
        let mut snap = toggle(&baseline(), IntegrationFeature::ContextMenu, true);
        snap.context_menu = Registration::Conflict;
        assert!(plan_feature(&snap, IntegrationFeature::ContextMenu, false, Some(TARGET), TOKEN).is_err());
        let mut snap = toggle(&baseline(), IntegrationFeature::FolderDefault, true);
        snap.guard.machine_directory = Some(RawValue::string("open"));
        assert!(plan_restore_all(&snap, Some(TARGET)).is_err());
    }

    #[test]
    fn effective_unrelated_handlers_must_remain_exact() {
        let mut start = baseline();
        start.guard.effective_other.directory_children = vec!["custom-visible-action".into(), "open".into()];
        start.guard.effective_other.canonical_handlers.push(CanonicalHandler {
            path: r"Directory\shell\open\command".into(),
            child_names: vec![],
            default_value: Some(RawValue::string("synthetic original machine command")),
            delegate_execute: None,
            explorer_command_handler: None,
        });
        let mut registered = toggle(&start, IntegrationFeature::ContextMenu, true);
        let original_registered = registered.clone();
        registered.guard.effective_other.directory_children.remove(0);
        assert!(plan_restore_all(&registered, Some(TARGET)).is_err());
        registered = original_registered;
        registered.guard.effective_other.canonical_handlers[0].default_value =
            Some(RawValue::string("synthetic externally changed command"));
        assert!(plan_restore_all(&registered, Some(TARGET)).is_err());
    }

    #[test]
    fn moved_executable_exact_ownership_can_restore_without_old_file() {
        let registered = toggle(&baseline(), IntegrationFeature::FolderDefault, true);
        let moved = registered.status(Some(r"C:\Another copy\SigmaPersonalV25.exe"));
        assert_eq!(moved.folder_default.state, "recoveryRequired");
        assert!(moved.folder_default.enabled && moved.folder_default.recovery_available);
        assert_eq!(plan_restore_all(&registered, None).unwrap().expected, baseline());
    }

    #[test]
    fn pending_exact_record_recovers_without_requiring_live_executable() {
        let base = baseline();
        let owned = toggle(&base, IntegrationFeature::FolderDefault, true);
        let Registration::Owned(journal) = owned.folder_default.clone() else { panic!("expected owned") };
        let mut pending = base.clone();
        pending.folder_default = Registration::Pending(journal);
        pending.merged_view_conflict = true;
        assert_eq!(pending.status(None).folder_default.state, "recoveryRequired");
        assert!(pending.status(None).folder_default.recovery_available);
        assert_eq!(plan_restore_all(&pending, None).unwrap().expected, base);
        pending.default_value = Some(RawValue::string("open"));
        assert!(plan_restore_all(&pending, None).is_err());
    }

    #[test]
    fn restore_all_recovers_pending_operation_before_independent_active_feature() {
        let base = baseline();
        let menu = toggle(&base, IntegrationFeature::ContextMenu, true);
        let mut pending = toggle(&menu, IntegrationFeature::FolderDefault, true);
        let Registration::Owned(journal) = pending.folder_default.clone() else { panic!("expected owned") };
        pending.folder_default = Registration::Pending(journal);
        assert!(plan_feature(&pending, IntegrationFeature::ContextMenu, false, None, "").is_err());
        assert!(pending.status(None).context_menu.enabled);
        assert!(!pending.status(None).context_menu.recovery_available);
        assert_eq!(plan_restore_all(&pending, None).unwrap().expected, base);

        let folder = toggle(&base, IntegrationFeature::FolderDefault, true);
        let mut pending = toggle(&folder, IntegrationFeature::ContextMenu, true);
        let Registration::Owned(journal) = pending.context_menu.clone() else { panic!("expected owned") };
        pending.context_menu = Registration::Pending(journal);
        assert!(plan_feature(&pending, IntegrationFeature::FolderDefault, false, None, "").is_err());
        assert!(pending.status(None).folder_default.enabled);
        assert!(!pending.status(None).folder_default.recovery_available);
        assert_eq!(plan_restore_all(&pending, None).unwrap().expected, base);

        pending.default_value = Some(RawValue::string("open"));
        assert!(plan_restore_all(&pending, None).is_err());
    }

    #[test]
    fn malformed_canonical_handler_values_do_not_establish_safe_fallback() {
        for bytes in [vec![0,0,65,0,0,0], vec![0,0xd8,0,0], vec![65,0], RawValue::string("  ").bytes] {
            assert!(!usable_handler_value(&Some(RawValue { kind: 1, bytes })));
        }
        assert!(!usable_clsid(&Some(RawValue::string("not a CLSID"))));
        assert!(usable_clsid(&Some(RawValue::string("{12345678-1234-1234-1234-123456789abc}"))));
    }

    #[test]
    fn pure_planning_keeps_original_snapshot_and_can_retry() {
        // Pure planning is read-only; actual ordinary registry recovery is tested separately.
        let committed = baseline();
        let staged = plan_feature(&committed, IntegrationFeature::FolderDefault, true, Some(TARGET), TOKEN).unwrap();
        assert_eq!(committed, baseline());
        drop(staged); // discard a proposed plan
        let staged = plan_feature(&committed, IntegrationFeature::FolderDefault, true, Some(TARGET), TOKEN).unwrap();
        let restarted = staged.expected;
        assert_eq!(restarted.status(Some(TARGET)).folder_default.state, "registered");
        assert_eq!(plan_restore_all(&restarted, None).unwrap().expected, committed);
    }

    #[test]
    fn static_command_has_fixed_executable_and_quoted_folder_marker() {
        assert_eq!(directory_command(TARGET).unwrap(), format!("\"{TARGET}\" --personal-folder \"%1\""));
        for path in [r"\\server\share\app.exe", r"C:\%PATH%\app.exe", r"C:\NUL .txt\app.exe",
            r"C:\foo\..\app.exe", r"\\?\C:\app.exe", r"C:\app.exe:stream"] {
            assert!(directory_command(path).is_err());
        }
    }
}
