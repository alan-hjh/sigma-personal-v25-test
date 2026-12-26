// SPDX-License-Identifier: GPL-3.0-or-later
// Bounded, local-only startup timing. No file paths, user data, arguments, or telemetry.
use serde::{Deserialize, Serialize};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::{Manager, Runtime, WebviewWindow};

const MAX_PHASES: usize = 16;
const FALLBACK_SHOW_DELAY: Duration = Duration::from_millis(1800);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PhaseMark {
    phase: &'static str,
    elapsed_ms: u64,
}

#[derive(Default)]
struct StartupProfile {
    marks: Vec<PhaseMark>,
}

impl StartupProfile {
    fn record(&mut self, phase: &'static str, elapsed_ms: u64) -> bool {
        if self.marks.len() >= MAX_PHASES || self.marks.iter().any(|mark| mark.phase == phase) {
            return false;
        }
        self.marks.push(PhaseMark { phase, elapsed_ms });
        true
    }
}

static ENABLED: OnceLock<bool> = OnceLock::new();
static ORIGIN: OnceLock<Instant> = OnceLock::new();
static PROFILE: OnceLock<Mutex<StartupProfile>> = OnceLock::new();
static PERSIST_LOCK: Mutex<()> = Mutex::new(());
static SHOW_REQUESTED: Mutex<bool> = Mutex::new(false);

pub fn start() {
    ORIGIN.get_or_init(Instant::now);
    ENABLED.get_or_init(|| {
        std::env::args_os()
            .skip(1)
            .any(|arg| arg == "--personal-startup-profile")
    });
    record("process-start");
}

fn record(phase: &'static str) -> bool {
    if !ENABLED.get().copied().unwrap_or(false) {
        return false;
    }
    let Ok(mut profile) = PROFILE.get_or_init(Default::default).lock() else {
        return false;
    };
    let elapsed = ORIGIN.get_or_init(Instant::now).elapsed().as_millis();
    profile.record(phase, elapsed.min(u128::from(u64::MAX)) as u64)
}

pub fn mark<R: Runtime, M: Manager<R>>(manager: &M, phase: &'static str) {
    if !record(phase) {
        return;
    }
    let Ok(cache) = crate::app_dirs::resolve(manager, crate::app_dirs::AppDir::Cache) else {
        return;
    };

    // Never put cache disk I/O on the first-window critical path. Serialize
    // writers and snapshot the newest marks inside the lock, so an older
    // background write cannot overwrite a newer profile.
    std::thread::spawn(move || {
        let Ok(_write_guard) = PERSIST_LOCK.lock() else {
            return;
        };
        let bytes = {
            let Ok(profile) = PROFILE.get_or_init(Default::default).lock() else {
                return;
            };
            serde_json::to_vec_pretty(&profile.marks)
        };
        if let Ok(bytes) = bytes {
            let _ = std::fs::create_dir_all(&cache);
            let _ = crate::utils::write_file_atomically(&cache.join("startup-profile.json"), &bytes);
        }
    });
}

#[derive(Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum FrontendStartupPhase {
    AppMounted,
    SettingsReady,
    WorkspaceReady,
    RouteReady,
    FirstPaneContent,
    FirstPaneError,
    FirstPaneInteractive,
    HomeReady,
    OtherPageReady,
}

impl FrontendStartupPhase {
    fn label(&self) -> &'static str {
        match self {
            Self::AppMounted => "app-mounted",
            Self::SettingsReady => "settings-ready",
            Self::WorkspaceReady => "workspace-ready",
            Self::RouteReady => "route-ready",
            Self::FirstPaneContent => "first-pane-content",
            Self::FirstPaneError => "first-pane-error",
            Self::FirstPaneInteractive => "first-pane-interactive",
            Self::HomeReady => "home-ready",
            Self::OtherPageReady => "other-page-ready",
        }
    }
}

#[tauri::command]
pub fn mark_startup_phase(window: WebviewWindow, phase: FrontendStartupPhase) {
    if window.label() == "main" {
        mark(&window, phase.label());
    }
}

fn reveal(window: &WebviewWindow, fallback: bool) -> Result<(), String> {
    let mut requested = SHOW_REQUESTED
        .lock()
        .map_err(|_| "Startup reveal lock unavailable")?;
    if fallback && *requested {
        return Ok(());
    }
    let visible_before_reveal = window.is_visible().map_err(|error| error.to_string())?;
    // Finish the saved maximized/fullscreen state at the coordinated
    // reveal, never reapplying it after the window has been shown.
    crate::main_window_state::restore_pending_main_window_state(window);
    if !window.is_visible().map_err(|error| error.to_string())? {
        window.show().map_err(|error| error.to_string())?;
    }
    if !*requested {
        mark(
            window,
            if visible_before_reveal {
                // A platform/other native path displayed the frame earlier.
                // Do not disguise it as a successful coordinated reveal.
                "native-window-already-visible"
            } else if fallback {
                "native-fallback-show"
            } else {
                "native-window-show"
            },
        );
    }
    *requested = true;
    Ok(())
}

#[tauri::command]
pub async fn reveal_startup_main_window(window: WebviewWindow) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Only the main window can be revealed".into());
    }
    let (sender, receiver) = tokio::sync::oneshot::channel();
    let app = window.app_handle().clone();
    app.run_on_main_thread(move || {
        let _ = sender.send(reveal(&window, false));
    })
    .map_err(|error| error.to_string())?;
    receiver
        .await
        .map_err(|_| "Startup reveal was interrupted".to_owned())?
}

pub fn schedule_fallback_show(window: WebviewWindow) {
    // If the frontend fails to mount or storage/network initialization stalls,
    // show the actual application/splash after a bounded delay. Never do this
    // for autostart/delegated shell launches intentionally hidden by the caller.
    std::thread::spawn(move || {
        std::thread::sleep(FALLBACK_SHOW_DELAY);
        let app = window.app_handle().clone();
        let _ = app.run_on_main_thread(move || {
            let _ = reveal(&window, true);
        });
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn timing_marks_are_bounded_deduplicated_and_numeric() {
        let mut profile = StartupProfile::default();
        assert!(profile.record("process-start", 0));
        assert!(!profile.record("process-start", 42));
        assert!(profile.record("app-mounted", 143));
        let json = serde_json::to_value(&profile.marks).unwrap();
        assert_eq!(json[0]["elapsedMs"], 0);
        assert_eq!(json[1]["elapsedMs"], 143);
        assert_eq!(json[1]["phase"], "app-mounted");
        assert!(serde_json::from_str::<FrontendStartupPhase>("\"first-pane-content\"").is_ok());
        assert!(serde_json::from_str::<FrontendStartupPhase>("\"arbitrary private path\"").is_err());
    }
}
