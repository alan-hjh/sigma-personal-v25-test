// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

use super::command_exists;
use super::jsonc::parse_jsonc;
use super::types::{GetAvailableTerminalsResult, OpenTerminalResult, TerminalInfo};
use super::COMMAND_LOOKUP_TIMEOUT;
use crate::process_runner::{run_command_blocking, ProcessRunOutput};
use std::collections::HashMap;
use std::path::Path;
use std::process::Command;

pub(super) fn get_available_terminals_windows() -> GetAvailableTerminalsResult {
    if command_exists("wt") {
        if let Some(profiles) = read_wt_profiles() {
            if !profiles.is_empty() {
                return GetAvailableTerminalsResult {
                    success: true,
                    terminals: profiles,
                    error: None,
                };
            }
        }
    }

    let mut terminals = vec![
        TerminalInfo {
            id: "powershell".to_string(),
            name: "Windows PowerShell".to_string(),
            icon: None,
            is_default: false,
        },
        TerminalInfo {
            id: "cmd".to_string(),
            name: "Command Prompt".to_string(),
            icon: None,
            is_default: false,
        },
    ];

    if command_exists("pwsh") {
        terminals.push(TerminalInfo {
            id: "pwsh".to_string(),
            name: "PowerShell 7".to_string(),
            icon: None,
            is_default: false,
        });
    }

    GetAvailableTerminalsResult {
        success: true,
        terminals,
        error: None,
    }
}

fn read_wt_settings() -> Option<serde_json::Value> {
    let local_app_data = std::env::var("LOCALAPPDATA").ok()?;

    let settings_paths = [
        format!(
            "{}/Packages/Microsoft.WindowsTerminal_8wekyb3d8bbwe/LocalState/settings.json",
            local_app_data
        ),
        format!(
            "{}/Packages/Microsoft.WindowsTerminalPreview_8wekyb3d8bbwe/LocalState/settings.json",
            local_app_data
        ),
        format!(
            "{}/Packages/Microsoft.WindowsTerminalCanary_8wekyb3d8bbwe/LocalState/settings.json",
            local_app_data
        ),
        format!(
            "{}/Microsoft/Windows Terminal/settings.json",
            local_app_data
        ),
    ];

    let content = settings_paths
        .iter()
        .find_map(|settings_path| std::fs::read_to_string(settings_path).ok())?;

    parse_jsonc(&content)
}

fn get_visible_wt_profiles(settings: &serde_json::Value) -> Vec<(&serde_json::Value, String)> {
    let mut profiles = Vec::new();

    let profiles_list = match settings
        .get("profiles")
        .and_then(|p| p.get("list"))
        .and_then(|l| l.as_array())
    {
        Some(list) => list,
        None => return profiles,
    };

    for profile in profiles_list {
        let profile_name = match profile.get("name").and_then(|v| v.as_str()) {
            Some(value) => value.to_string(),
            None => continue,
        };

        let is_hidden = profile
            .get("hidden")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);

        if is_hidden {
            continue;
        }

        profiles.push((profile, profile_name));
    }

    profiles
}

fn read_wt_profiles() -> Option<Vec<TerminalInfo>> {
    let settings = read_wt_settings()?;
    let visible_profiles = get_visible_wt_profiles(&settings);

    if visible_profiles.is_empty() {
        return None;
    }

    let terminals = visible_profiles
        .into_iter()
        .map(|(_profile, profile_name)| TerminalInfo {
            id: format!("wt-profile:{}", profile_name),
            name: profile_name,
            icon: None,
            is_default: false,
        })
        .collect();

    Some(terminals)
}

pub(super) fn get_terminal_icons_windows() -> HashMap<String, String> {
    let mut icons = HashMap::new();

    if command_exists("wt") {
        if let Some(wt_icons) = resolve_all_wt_profile_icons() {
            return wt_icons;
        }
    }

    if let Some(icon) = resolve_executable_icon("powershell.exe") {
        icons.insert("powershell".to_string(), icon);
    }
    if let Some(icon) = resolve_executable_icon("cmd.exe") {
        icons.insert("cmd".to_string(), icon);
    }
    if let Some(icon) = resolve_executable_icon("pwsh.exe") {
        icons.insert("pwsh".to_string(), icon);
    }

    icons
}

fn resolve_all_wt_profile_icons() -> Option<HashMap<String, String>> {
    let settings = read_wt_settings()?;
    let visible_profiles = get_visible_wt_profiles(&settings);

    if visible_profiles.is_empty() {
        return None;
    }

    let mut icons = HashMap::new();

    for (profile, profile_name) in visible_profiles {
        let terminal_id = format!("wt-profile:{}", profile_name);
        if let Some(icon) = resolve_wt_profile_icon(profile) {
            icons.insert(terminal_id, icon);
        }
    }

    Some(icons)
}

fn resolve_wt_profile_icon(profile: &serde_json::Value) -> Option<String> {
    if let Some(icon_value) = profile.get("icon").and_then(|v| v.as_str()) {
        if !icon_value.starts_with("ms-appx") && !icon_value.starts_with("ms-appdata") {
            let expanded_icon_path =
                crate::system_icons::strip_shell_icon_index(&expand_env_vars(icon_value));
            if Path::new(&expanded_icon_path).exists()
                && !crate::system_icons::is_windows_apps_alias_path(&expanded_icon_path)
            {
                if let Some(base64_icon) = load_image_as_base64(&expanded_icon_path) {
                    return Some(base64_icon);
                }
                if crate::system_icons::has_shell_executable_icon_extension(Path::new(
                    &expanded_icon_path,
                )) {
                    if let Some(base64_icon) = get_executable_icon_base64(&expanded_icon_path) {
                        return Some(base64_icon);
                    }
                }
            }
        }
    }

    if let Some(commandline) = profile.get("commandline").and_then(|v| v.as_str()) {
        if let Some(exe_path) = find_executable_path(commandline) {
            if let Some(base64_icon) = get_executable_icon_base64(&exe_path) {
                return Some(base64_icon);
            }
        }
    }

    if let Some(source) = profile.get("source").and_then(|v| v.as_str()) {
        let source_exe = match source {
            "Windows.Terminal.PowershellCore" => Some("pwsh.exe"),
            "Windows.Terminal.Wsl" => Some("wsl.exe"),
            _ => None,
        };
        if let Some(exe_name) = source_exe {
            if let Some(base64_icon) = resolve_executable_icon(exe_name) {
                return Some(base64_icon);
            }
        }
    }

    if let Some(guid) = profile.get("guid").and_then(|v| v.as_str()) {
        let guid_exe = match guid {
            "{61c54bbd-c2c6-5271-96e7-009a87ff44bf}" => Some("powershell.exe"),
            "{0caa0dad-35be-5f56-a8ff-afceeeaa6101}" => Some("cmd.exe"),
            _ => None,
        };
        if let Some(exe_name) = guid_exe {
            if let Some(base64_icon) = resolve_executable_icon(exe_name) {
                return Some(base64_icon);
            }
        }
    }

    let profile_name = profile.get("name").and_then(|v| v.as_str()).unwrap_or("");
    let name_lower = profile_name.to_lowercase();

    if name_lower.contains("git bash") || name_lower.contains("git-bash") {
        let git_exe_paths = [
            "C:\\Program Files\\Git\\git-bash.exe",
            "C:\\Program Files (x86)\\Git\\git-bash.exe",
        ];
        for path in &git_exe_paths {
            if let Some(base64_icon) = get_executable_icon_base64(path) {
                return Some(base64_icon);
            }
        }
        if let Some(base64_icon) = resolve_executable_icon("git.exe") {
            return Some(base64_icon);
        }
    }

    let name_exe = if name_lower.contains("powershell") {
        if name_lower.contains("7") || name_lower.contains("core") || name_lower.contains("preview")
        {
            Some("pwsh.exe")
        } else {
            Some("powershell.exe")
        }
    } else if name_lower.contains("command prompt") || name_lower == "cmd" {
        Some("cmd.exe")
    } else if name_lower.contains("ubuntu")
        || name_lower.contains("debian")
        || name_lower.contains("kali")
        || name_lower.contains("suse")
        || name_lower.contains("fedora")
        || name_lower.contains("arch")
        || name_lower.contains("alpine")
        || name_lower.contains("linux")
        || name_lower.contains("wsl")
    {
        Some("wsl.exe")
    } else if name_lower.contains("developer") {
        Some("devenv.exe")
    } else {
        None
    };

    if let Some(exe_name) = name_exe {
        if let Some(base64_icon) = resolve_executable_icon(exe_name) {
            return Some(base64_icon);
        }
    }

    None
}

fn find_executable_path(commandline: &str) -> Option<String> {
    let trimmed = commandline.trim();

    if let Some(after_opening_quote) = trimmed.strip_prefix('"') {
        let end_quote = after_opening_quote.find('"')?;
        let exe_token = &after_opening_quote[..end_quote];
        let expanded = expand_env_vars(exe_token);

        let expanded_path = Path::new(&expanded);
        if expanded_path.is_absolute() && expanded_path.exists() {
            if crate::system_icons::is_windows_apps_alias_path(&expanded) {
                if let Some(file_name) = expanded_path.file_name().and_then(|name| name.to_str()) {
                    if let Some(resolved) = resolve_via_where(file_name) {
                        return Some(resolved);
                    }
                }
            } else {
                return Some(expanded);
            }
        }

        return resolve_via_where(&expanded);
    }

    let parts: Vec<&str> = trimmed.split_whitespace().collect();
    for end_idx in 1..=parts.len() {
        let candidate = parts[..end_idx].join(" ");
        let expanded = expand_env_vars(&candidate);

        let expanded_path = Path::new(&expanded);
        if expanded_path.is_absolute() && expanded_path.exists() {
            if crate::system_icons::is_windows_apps_alias_path(&expanded) {
                if let Some(file_name) = expanded_path.file_name().and_then(|name| name.to_str()) {
                    if let Some(resolved) = resolve_via_where(file_name) {
                        return Some(resolved);
                    }
                }
            } else {
                return Some(expanded);
            }
        }

        if expanded.ends_with(".exe") || expanded.ends_with(".cmd") || expanded.ends_with(".com") {
            if let Some(found) = resolve_via_where(&expanded) {
                return Some(found);
            }
        }
    }

    if let Some(first_token) = parts.first() {
        let expanded = expand_env_vars(first_token);
        return resolve_via_where(&expanded);
    }

    None
}

fn resolve_via_where(exe_name: &str) -> Option<String> {
    let ProcessRunOutput { stdout, status } =
        run_command_blocking("where", &[exe_name], COMMAND_LOOKUP_TIMEOUT).ok()?;

    if !status.success() {
        return None;
    }

    let decoded_stdout = String::from_utf8_lossy(&stdout);
    let mut windows_apps_fallback: Option<String> = None;

    for line in decoded_stdout.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || !Path::new(trimmed).exists() {
            continue;
        }

        if crate::system_icons::is_windows_apps_alias_path(trimmed) {
            if windows_apps_fallback.is_none() {
                windows_apps_fallback = Some(trimmed.to_string());
            }
            continue;
        }

        return Some(trimmed.to_string());
    }

    windows_apps_fallback
}

fn resolve_executable_icon(exe_name: &str) -> Option<String> {
    let exe_path = find_executable_path(exe_name)?;
    get_executable_icon_base64(&exe_path)
}

fn get_executable_icon_base64(exe_path: &str) -> Option<String> {
    let normalized_path = crate::system_icons::strip_shell_icon_index(&expand_env_vars(exe_path));
    crate::system_icons::get_path_icon_data_url(Path::new(&normalized_path), 32)
}

fn load_image_as_base64(file_path: &str) -> Option<String> {
    use base64::engine::general_purpose::STANDARD;
    use base64::Engine;
    use image::codecs::png::PngEncoder;
    use image::ImageEncoder;

    let data = std::fs::read(file_path).ok()?;

    if data.starts_with(&[0x89, 0x50, 0x4E, 0x47]) {
        return Some(format!("data:image/png;base64,{}", STANDARD.encode(&data)));
    }

    if data.starts_with(&[0xFF, 0xD8]) {
        return Some(format!("data:image/jpeg;base64,{}", STANDARD.encode(&data)));
    }

    let image = image::ImageReader::open(file_path)
        .ok()?
        .with_guessed_format()
        .ok()?
        .decode()
        .ok()?;

    let rgba_image = image.to_rgba8();
    let (width, height) = rgba_image.dimensions();
    let mut png_bytes: Vec<u8> = Vec::new();
    let png_encoder = PngEncoder::new(&mut png_bytes);
    png_encoder
        .write_image(
            rgba_image.as_raw(),
            width,
            height,
            image::ExtendedColorType::Rgba8,
        )
        .ok()?;

    Some(format!(
        "data:image/png;base64,{}",
        STANDARD.encode(&png_bytes)
    ))
}

fn expand_env_vars(input: &str) -> String {
    let mut result = input.to_string();
    while let Some(start) = result.find('%') {
        let rest = &result[start + 1..];
        let end_offset = match rest.find('%') {
            Some(pos) => pos,
            None => break,
        };
        let var_name = &result[start + 1..start + 1 + end_offset];
        match std::env::var(var_name) {
            Ok(value) => {
                result = format!(
                    "{}{}{}",
                    &result[..start],
                    value,
                    &result[start + 2 + end_offset..]
                );
            }
            Err(_) => break,
        }
    }
    result
}
pub(super) fn open_terminal_windows(
    directory_path: &str,
    terminal_id: &str,
    as_admin: bool,
) -> OpenTerminalResult {
    const CREATE_NO_WINDOW: u32 = 0x08000000;

    let spawn_result = if let Some(profile_name) = terminal_id.strip_prefix("wt-profile:") {
        open_wt_profile(directory_path, profile_name, as_admin, CREATE_NO_WINDOW)
    } else if as_admin {
        open_standalone_admin(directory_path, terminal_id, CREATE_NO_WINDOW)
    } else {
        open_standalone_normal(directory_path, terminal_id, CREATE_NO_WINDOW)
    };

    match spawn_result {
        Ok(_) => OpenTerminalResult::opened(),
        Err(spawn_error) => {
            OpenTerminalResult::failed(format!("Failed to open terminal: {spawn_error}"))
        }
    }
}

fn open_wt_profile(
    directory_path: &str,
    profile_name: &str,
    as_admin: bool,
    create_no_window: u32,
) -> std::io::Result<std::process::Child> {
    use std::os::windows::process::CommandExt;

    if as_admin {
        let escaped_path = directory_path.replace('\'', "''");
        let escaped_profile = profile_name.replace('\'', "''");
        let ps_script = format!(
            "Start-Process wt -ArgumentList 'new-tab -p \"{}\" -d \"{}\"' -Verb RunAs",
            escaped_profile, escaped_path
        );
        let encoded = encode_utf16_base64(&ps_script);
        Command::new("powershell")
            .args(["-EncodedCommand", &encoded])
            .creation_flags(create_no_window)
            .spawn()
    } else {
        if !super::tab_path::valid_wt_profile_name(profile_name) {
            return Err(std::io::Error::new(std::io::ErrorKind::InvalidInput, "Unsupported terminal profile name"));
        }
        direct_terminal_launch(directory_path, "wt", Some(profile_name))
    }
}

fn open_standalone_admin(
    directory_path: &str,
    terminal_id: &str,
    create_no_window: u32,
) -> std::io::Result<std::process::Child> {
    use std::os::windows::process::CommandExt;

    let escaped_path = directory_path.replace('\'', "''");

    let ps_script = match terminal_id {
        "cmd" => format!(
            "Start-Process cmd -ArgumentList '/k cd /d \"{}\"' -Verb RunAs",
            escaped_path
        ),
        "powershell" => {
            let inner_cmd = format!("Set-Location -LiteralPath '{}'", escaped_path);
            let inner_encoded = encode_utf16_base64(&inner_cmd);
            format!(
                "Start-Process powershell -ArgumentList '-NoExit -NoLogo -EncodedCommand {}' -Verb RunAs",
                inner_encoded
            )
        }
        "pwsh" => {
            let inner_cmd = format!("Set-Location -LiteralPath '{}'", escaped_path);
            let inner_encoded = encode_utf16_base64(&inner_cmd);
            format!(
                "Start-Process pwsh -ArgumentList '-NoExit -NoLogo -EncodedCommand {}' -Verb RunAs",
                inner_encoded
            )
        }
        "wt" => format!(
            "Start-Process wt -ArgumentList 'new-tab -d \"{}\"' -Verb RunAs",
            escaped_path
        ),
        _ => {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidInput,
                format!("Unknown terminal: {}", terminal_id),
            ));
        }
    };

    let outer_encoded = encode_utf16_base64(&ps_script);
    Command::new("powershell")
        .args(["-EncodedCommand", &outer_encoded])
        .creation_flags(create_no_window)
        .spawn()
}

fn open_standalone_normal(
    directory_path: &str,
    terminal_id: &str,
    _create_no_window: u32,
) -> std::io::Result<std::process::Child> {
    direct_terminal_launch(directory_path, terminal_id, None)
}

/// Known executable locations only. No PATH lookup in the browsed directory.
fn known_terminal_executable(id: &str) -> Option<std::path::PathBuf> {
    let existing = |path: std::path::PathBuf| (path.is_absolute() && path.is_file()).then_some(path);
    match id {
        "wt" => {
            let local = std::env::var_os("LOCALAPPDATA")?;
            existing(std::path::PathBuf::from(local).join("Microsoft/WindowsApps/wt.exe"))
        }
        "powershell" => {
            let system = std::env::var_os("SystemRoot")?;
            existing(std::path::PathBuf::from(system).join("System32/WindowsPowerShell/v1.0/powershell.exe"))
        }
        "cmd" => {
            let system = std::env::var_os("SystemRoot")?;
            existing(std::path::PathBuf::from(system).join("System32/cmd.exe"))
        }
        "pwsh" => ["ProgramW6432", "ProgramFiles", "ProgramFiles(x86)"].iter()
            .filter_map(std::env::var_os)
            .find_map(|root| existing(std::path::PathBuf::from(root).join("PowerShell/7/pwsh.exe"))),
        _ => None,
    }
}

fn direct_terminal_launch(directory: &str, id: &str, profile: Option<&str>) -> std::io::Result<std::process::Child> {
    use std::os::windows::process::CommandExt;
    let exe = known_terminal_executable(id).ok_or_else(|| {
        std::io::Error::new(std::io::ErrorKind::NotFound, "Known terminal executable not found")
    })?;
    let mut cmd = Command::new(exe);
    cmd.current_dir(directory);
    if id == "wt" {
        // "." is a fixed token relative to the process CWD: user filenames
        // cannot be interpreted as Windows Terminal's semicolon-separated CLI.
        cmd.arg("new-tab");
        if let Some(profile) = profile {
            if !super::tab_path::valid_wt_profile_name(profile) {
                return Err(std::io::Error::new(std::io::ErrorKind::InvalidInput, "Unsupported terminal profile name"));
            }
            cmd.args(["-p", profile]);
        }
        cmd.args(["-d", "."]);
    } else {
        const CREATE_NEW_CONSOLE: u32 = 0x10;
        cmd.creation_flags(CREATE_NEW_CONSOLE);
        if id == "cmd" {
            // Disable AutoRun; do not pass /C, /K, or a command string.
            cmd.arg("/D");
        } else {
            cmd.args(["-NoLogo", "-NoProfile", "-NoExit"]);
        }
    }
    cmd.spawn()
}

fn local_drive_is_supported(letter: char) -> bool {
    use windows::core::PCWSTR;
    use windows::Win32::Storage::FileSystem::GetDriveTypeW;
    let root: Vec<u16> = format!("{letter}:\\").encode_utf16().chain(std::iter::once(0)).collect();
    // removable, fixed, CDROM, RAM disk; exclude unknown and remote drives.
    matches!(unsafe { GetDriveTypeW(PCWSTR::from_raw(root.as_ptr())) }, 2 | 3 | 5 | 6)
}

// Only known Windows Terminal stock shell profiles are valid for this
// convenience action. A profile can otherwise hide arbitrary configured
// commandlines, so refuse unknown sources and nontrivial commandlines.
fn tab_profile_standard_shell(name: &str) -> Option<&'static str> {
    let settings = read_wt_settings()?;
    let (profile, _) = get_visible_wt_profiles(&settings).into_iter().find(|(_, n)| n == name)?;
    let guid = profile.get("guid").and_then(|v| v.as_str()).unwrap_or("").to_ascii_lowercase();
    let source = profile.get("source").and_then(|v| v.as_str()).unwrap_or("");
    let shell = match (guid.as_str(), source) {
        ("{61c54bbd-c2c6-5271-96e7-009a87ff44bf}", "") => "powershell",
        ("{0caa0dad-35be-5f56-a8ff-afceeeaa6101}", "") => "cmd",
        (_, "Windows.Terminal.PowershellCore") => "pwsh",
        _ => return None,
    };
    // A profile may inherit commandline from profiles.defaults.
    let commandline = profile.get("commandline")
        .or_else(|| settings.get("profiles").and_then(|v| v.get("defaults")).and_then(|v| v.get("commandline")));
    let standard = match commandline {
        None => true,
        Some(value) => value.as_str().is_some_and(|command| {
            let cmd = command.trim();
            let cmd = cmd.trim_matches('"');
            // No arguments, shell syntax, relative executable overrides or arbitrary commands.
            let known = known_terminal_executable(shell);
            cmd.eq_ignore_ascii_case(&format!("{shell}.exe"))
                || cmd.eq_ignore_ascii_case(shell)
                || known.as_ref().and_then(|p| p.to_str()).is_some_and(|p| cmd.eq_ignore_ascii_case(p))
        }),
    };
    standard.then_some(shell)
}

pub(super) fn open_tab_terminal_windows(path: &str, terminal_id: &str) -> OpenTerminalResult {
    let Some(letter) = super::tab_path::local_drive_letter(path) else {
        return OpenTerminalResult::failed("Only an absolute local Windows folder is supported");
    };
    if !local_drive_is_supported(letter) {
        return OpenTerminalResult::failed("Network, virtual or unavailable drives are not supported");
    }
    let directory = match dunce::canonicalize(path) {
        Ok(path) if path.is_dir() => path,
        _ => return OpenTerminalResult::failed("Local folder does not exist"),
    };
    let Some(directory) = directory.to_str() else {
        return OpenTerminalResult::failed("Unsupported folder path");
    };
    let Some(target_letter) = super::tab_path::local_drive_letter(directory) else {
        return OpenTerminalResult::failed("The folder resolves to a non-local path");
    };
    if !local_drive_is_supported(target_letter) {
        return OpenTerminalResult::failed("The folder resolves to a non-local drive");
    }
    let result = if terminal_id == "system" {
        if known_terminal_executable("wt").is_some() {
            direct_terminal_launch(directory, "wt", None)
        } else {
            direct_terminal_launch(directory, "powershell", None)
        }
    } else if let Some(profile) = terminal_id.strip_prefix("wt-profile:") {
        if !super::tab_path::valid_wt_profile_name(profile) {
            return OpenTerminalResult::failed("Unsupported Windows Terminal profile name");
        }
        let Some(shell) = tab_profile_standard_shell(profile) else {
            return OpenTerminalResult::failed("Unsupported, custom or missing Windows Terminal profile");
        };
        // Launch the known shell executable directly, not the profile's
        // arbitrary configured startup command. Windows chooses its console host.
        direct_terminal_launch(directory, shell, None)
    } else if matches!(terminal_id, "wt" | "powershell" | "cmd" | "pwsh") {
        direct_terminal_launch(directory, terminal_id, None)
    } else {
        return OpenTerminalResult::failed("Only known detected terminals are supported");
    };
    match result {
        Ok(_) => OpenTerminalResult::opened(),
        Err(error) => OpenTerminalResult::failed(format!("Failed to open terminal: {error}")),
    }
}

fn encode_utf16_base64(text: &str) -> String {
    use base64::engine::general_purpose::STANDARD;
    use base64::Engine;
    let utf16_bytes: Vec<u8> = text.encode_utf16().flat_map(|c| c.to_le_bytes()).collect();
    STANDARD.encode(&utf16_bytes)
}
