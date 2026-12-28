//! Windows launch-at-login (`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`) helper.

use std::path::Path;

#[cfg(windows)]
const AUTOSTART_VALUE_NAME: &str = "Visiglot";

/// Builds the Run-key command line for the given executable path and startup mode.
pub fn build_autostart_command_line(exe_path: &Path, start_minimized: bool) -> String {
    let raw = exe_path.to_string_lossy();
    if start_minimized {
        format!("\"{raw}\" --minimized")
    } else {
        format!("\"{raw}\"")
    }
}

#[cfg(windows)]
pub fn apply_autostart(enabled: bool, start_minimized: bool) {
    use windows::Win32::System::Registry::{
        HKEY, HKEY_CURRENT_USER, KEY_SET_VALUE, REG_OPTION_NON_VOLATILE, REG_SZ, RegCloseKey,
        RegCreateKeyExW, RegDeleteValueW, RegOpenKeyExW, RegSetValueExW,
    };
    use windows::core::PCWSTR;

    const RUN_SUBKEY: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Run";

    fn to_wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    let subkey_w = to_wide(RUN_SUBKEY);
    let value_name_w = to_wide(AUTOSTART_VALUE_NAME);

    unsafe {
        if enabled {
            let Ok(exe) = std::env::current_exe() else {
                log::warn!("[Autostart] Cannot resolve current_exe path");
                return;
            };
            let cmd = build_autostart_command_line(&exe, start_minimized);
            let cmd_w = to_wide(&cmd);
            let mut hkey = HKEY::default();
            let status = RegCreateKeyExW(
                HKEY_CURRENT_USER,
                PCWSTR(subkey_w.as_ptr()),
                Some(0),
                None,
                REG_OPTION_NON_VOLATILE,
                KEY_SET_VALUE,
                None,
                &mut hkey,
                None,
            );
            if status.is_ok() {
                let bytes = std::slice::from_raw_parts(
                    cmd_w.as_ptr() as *const u8,
                    cmd_w.len() * std::mem::size_of::<u16>(),
                );
                let set_res = RegSetValueExW(
                    hkey,
                    PCWSTR(value_name_w.as_ptr()),
                    Some(0),
                    REG_SZ,
                    Some(bytes),
                );
                if set_res.is_err() {
                    log::warn!("[Autostart] RegSetValueExW failed: {:?}", set_res);
                } else {
                    log::info!("[Autostart] Registered Windows startup entry ({cmd})");
                }
                let _ = RegCloseKey(hkey);
            } else {
                log::warn!("[Autostart] RegCreateKeyExW failed: {:?}", status);
            }
        } else {
            let mut hkey = HKEY::default();
            let open_res = RegOpenKeyExW(
                HKEY_CURRENT_USER,
                PCWSTR(subkey_w.as_ptr()),
                Some(0),
                KEY_SET_VALUE,
                &mut hkey,
            );
            if open_res.is_ok() {
                let _ = RegDeleteValueW(hkey, PCWSTR(value_name_w.as_ptr()));
                let _ = RegCloseKey(hkey);
                log::debug!("[Autostart] Removed Windows startup entry");
            }
        }
    }
}

#[cfg(not(windows))]
pub fn apply_autostart(_enabled: bool, _start_minimized: bool) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_quoted_command_with_optional_minimized_flag() {
        let exe = Path::new(r"C:\Program Files\Visiglot\visiglot.exe");
        assert_eq!(
            build_autostart_command_line(exe, false),
            r#""C:\Program Files\Visiglot\visiglot.exe""#
        );
        assert_eq!(
            build_autostart_command_line(exe, true),
            r#""C:\Program Files\Visiglot\visiglot.exe" --minimized"#
        );
    }
}
