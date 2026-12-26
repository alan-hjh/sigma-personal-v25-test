// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{LogicalSize, Manager, PhysicalPosition, PhysicalSize, Runtime, WebviewWindow};
use tauri_plugin_window_state::{StateFlags, WindowExt};

const FALLBACK_WINDOW_WIDTH: f64 = 1280.0;
const FALLBACK_WINDOW_HEIGHT: f64 = 720.0;
static NONFRAME_STATE_PENDING: AtomicBool = AtomicBool::new(false);

pub fn state_flags() -> StateFlags {
    StateFlags::all() & !StateFlags::VISIBLE
}

fn frame_state_flags() -> StateFlags {
    state_flags() & (StateFlags::DECORATIONS | StateFlags::POSITION | StateFlags::SIZE)
}

fn nonframe_state_flags() -> StateFlags {
    state_flags() & !frame_state_flags()
}

pub fn restore_main_window_frame<R: Runtime>(window: &WebviewWindow<R>) {
    if let Err(error) = window.restore_state(frame_state_flags()) {
        eprintln!("Failed to restore main window frame: {error}");
    }

    if let Err(error) = fit_restored_frame_to_work_area(window) {
        eprintln!("Failed to fit main window into the work area: {error}");
    }

    NONFRAME_STATE_PENDING.store(true, Ordering::Release);
}

/// Apply saved maximize/fullscreen and other non-frame bits only once, at
/// the intended reveal. On Windows maximizing a hidden native frame can
/// itself make it visible, so doing that during setup exposes an unfinished
/// webview and may create a visible intermediate size.
pub fn restore_pending_main_window_state<R: Runtime>(window: &WebviewWindow<R>) {
    if !NONFRAME_STATE_PENDING.swap(false, Ordering::AcqRel) {
        return;
    }
    if let Err(error) = window.restore_state(nonframe_state_flags()) {
        eprintln!("Failed to restore main window state: {error}");
    }
}

fn fit_restored_frame_to_work_area<R: Runtime>(window: &WebviewWindow<R>) -> tauri::Result<()> {
    let monitor = match window.current_monitor()? {
        Some(monitor) => monitor,
        None => match window.primary_monitor()? {
            Some(monitor) => monitor,
            None => return Ok(()),
        },
    };
    let work_area = monitor.work_area();
    let inner_size = window.inner_size()?;

    if !frame_exceeds_work_area(inner_size, work_area.size) {
        return Ok(());
    }

    let configured_size: PhysicalSize<u32> =
        configured_window_size(window).to_physical(monitor.scale_factor());

    window.set_size(PhysicalSize::new(
        configured_size.width.min(work_area.size.width),
        configured_size.height.min(work_area.size.height),
    ))?;

    let outer_size = window.outer_size()?;

    window.set_position(PhysicalPosition::new(
        centered_offset(work_area.position.x, work_area.size.width, outer_size.width),
        centered_offset(
            work_area.position.y,
            work_area.size.height,
            outer_size.height,
        ),
    ))?;

    Ok(())
}

fn frame_exceeds_work_area(
    inner_size: PhysicalSize<u32>,
    work_area_size: PhysicalSize<u32>,
) -> bool {
    inner_size.width > work_area_size.width || inner_size.height > work_area_size.height
}

fn centered_offset(work_area_start: i32, work_area_length: u32, window_length: u32) -> i32 {
    work_area_start + (i64::from(work_area_length) - i64::from(window_length)).max(0) as i32 / 2
}

fn configured_window_size<R: Runtime>(window: &WebviewWindow<R>) -> LogicalSize<f64> {
    window
        .config()
        .app
        .windows
        .iter()
        .find(|window_config| window_config.label == window.label())
        .map(|window_config| LogicalSize::new(window_config.width, window_config.height))
        .unwrap_or(LogicalSize::new(
            FALLBACK_WINDOW_WIDTH,
            FALLBACK_WINDOW_HEIGHT,
        ))
}

#[cfg(test)]
mod tests {
    use super::{
        centered_offset, frame_exceeds_work_area, frame_state_flags, nonframe_state_flags,
        state_flags,
    };
    use tauri_plugin_window_state::StateFlags;
    use tauri::PhysicalSize;

    #[test]
    fn initial_frame_and_reveal_state_do_not_repeat_flags_or_restore_visibility() {
        let frame = frame_state_flags();
        let nonframe = nonframe_state_flags();
        assert!(frame.contains(StateFlags::POSITION | StateFlags::SIZE | StateFlags::DECORATIONS));
        assert!(nonframe.contains(StateFlags::MAXIMIZED | StateFlags::FULLSCREEN));
        assert!(!frame.intersects(nonframe));
        assert!(!(frame | nonframe).contains(StateFlags::VISIBLE));
        assert_eq!((frame | nonframe).bits(), state_flags().bits());
    }

    #[test]
    fn frame_that_fits_the_work_area_is_kept() {
        assert!(!frame_exceeds_work_area(
            PhysicalSize::new(1280, 720),
            PhysicalSize::new(3440, 1354),
        ));
        assert!(!frame_exceeds_work_area(
            PhysicalSize::new(3440, 1354),
            PhysicalSize::new(3440, 1354),
        ));
    }

    #[test]
    fn fullscreen_sized_frame_exceeds_the_work_area() {
        assert!(frame_exceeds_work_area(
            PhysicalSize::new(3440, 1440),
            PhysicalSize::new(3440, 1354),
        ));
        assert!(frame_exceeds_work_area(
            PhysicalSize::new(3441, 1000),
            PhysicalSize::new(3440, 1354),
        ));
    }

    #[test]
    fn window_is_centered_inside_the_work_area() {
        assert_eq!(centered_offset(38, 1354, 736), 347);
        assert_eq!(centered_offset(-1920, 1920, 1296), -1608);
        assert_eq!(centered_offset(0, 800, 1000), 0);
    }
}
