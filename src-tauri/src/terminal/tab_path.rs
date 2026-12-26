// SPDX-License-Identifier: GPL-3.0-or-later
//! Syntax-only gate used before any filesystem reads or process creation.
#[cfg(any(windows, test))]
pub(super) fn local_drive_letter(path: &str) -> Option<char> {
    let bytes = path.as_bytes();
    if bytes.len() < 3 || !bytes[0].is_ascii_alphabetic() || bytes[1] != b':'
        || !matches!(bytes[2], b'/' | b'\\') || path.chars().any(char::is_control)
    {
        return None;
    }
    Some((bytes[0] as char).to_ascii_uppercase())
}

#[cfg(any(windows, test))]
pub(super) fn valid_wt_profile_name(name: &str) -> bool {
    !name.trim().is_empty() && !name.starts_with('-')
        && !name.chars().any(|c| c.is_control() || matches!(c, ';' | '"' | '\\'))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn ordinary_drive_paths_are_data_not_commands() {
        assert_eq!(local_drive_letter("c:/"), Some('C'));
        assert_eq!(local_drive_letter("D:/中文 & space; a'b"), Some('D'));
        for path in ["D:relative", "D:", "virtual://locations", "//server/share", "//?/C:/a",
            "//./C:/a", "/usr/bin", "D:/a\n"] {
            assert_eq!(local_drive_letter(path), None);
        }
    }
    #[test]
    fn wt_profile_control_grammar_is_rejected() {
        assert!(valid_wt_profile_name("Windows PowerShell"));
        assert!(valid_wt_profile_name("PowerShell 中文"));
        for name in ["", "--foo", "one; new-tab", "one\n", "a\\b", "a\"b"] {
            assert!(!valid_wt_profile_name(name));
        }
    }
}
