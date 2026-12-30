//! Cross-platform launch-at-login helper (Windows Run key, Linux XDG `.desktop`, macOS LaunchAgent `.plist`).

use std::path::{Path, PathBuf};

#[cfg(windows)]
const AUTOSTART_VALUE_NAME: &str = "Visiglot";

/// Prefers the Velopack root launcher stub (`<root>\visiglot.exe`) over `<root>\current\visiglot.exe`
/// so login launches flow through Velopack and pick up staged updates cleanly.
pub fn resolve_autostart_exe(exe_path: &Path) -> PathBuf {
    if let Some(exe_dir) = exe_path.parent()
        && exe_dir
            .file_name()
            .is_some_and(|n| n.eq_ignore_ascii_case("current"))
        && let Some(root_dir) = exe_dir.parent()
        && let Some(file_name) = exe_path.file_name()
    {
        let root_stub = root_dir.join(file_name);
        if root_dir.join("Update.exe").is_file() && root_stub.is_file() {
            return root_stub;
        }
    }
    exe_path.to_path_buf()
}

/// Builds the Run-key command line for the given executable path and startup mode.
pub fn build_autostart_command_line(exe_path: &Path, start_minimized: bool) -> String {
    let raw = exe_path.to_string_lossy();
    if start_minimized {
        format!("\"{raw}\" --minimized")
    } else {
        format!("\"{raw}\"")
    }
}

/// Escapes an argument for a freedesktop.org `.desktop` `Exec=` double-quoted token.
pub fn escape_desktop_exec_arg(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len() + 2);
    out.push('"');
    for ch in raw.chars() {
        match ch {
            '\\' | '"' | '`' | '$' => {
                out.push('\\');
                out.push(ch);
            }
            '%' => out.push_str("%%"),
            _ => out.push(ch),
        }
    }
    out.push('"');
    out
}

/// Builds an XDG autostart `.desktop` entry for Linux desktop environments.
pub fn build_linux_desktop_entry(exe_path: &Path, start_minimized: bool) -> String {
    let exe_arg = escape_desktop_exec_arg(&exe_path.to_string_lossy());
    let exec_line = if start_minimized {
        format!("{exe_arg} --minimized")
    } else {
        exe_arg
    };
    format!(
        "[Desktop Entry]\n\
Type=Application\n\
Version=1.0\n\
Name=Visiglot\n\
Comment=Screen OCR, live translation, and subtitle studio\n\
Exec={exec_line}\n\
Terminal=false\n\
StartupNotify=false\n\
X-GNOME-Autostart-enabled=true\n"
    )
}

/// Escapes text for safe inclusion in XML/plist elements.
pub fn escape_xml_text(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for ch in raw.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            _ => out.push(ch),
        }
    }
    out
}

/// Builds a macOS `LaunchAgents` plist for launching Visiglot at user login.
pub fn build_macos_launch_agent_plist(exe_path: &Path, start_minimized: bool) -> String {
    let exe_xml = escape_xml_text(&exe_path.to_string_lossy());
    let minimized_arg = if start_minimized {
        "\n    <string>--minimized</string>"
    } else {
        ""
    };
    format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.azornes.visiglot</string>
  <key>ProgramArguments</key>
  <array>
    <string>{exe_xml}</string>{minimized_arg}
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>ProcessType</key>
  <string>Interactive</string>
</dict>
</plist>
"#
    )
}

#[cfg(target_os = "linux")]
fn linux_autostart_path() -> Option<std::path::PathBuf> {
    if let Some(xdg) = std::env::var_os("XDG_CONFIG_HOME").filter(|v| !v.is_empty()) {
        return Some(
            std::path::PathBuf::from(xdg)
                .join("autostart")
                .join("visiglot.desktop"),
        );
    }
    dirs::config_dir().map(|dir| dir.join("autostart").join("visiglot.desktop"))
}

#[cfg(target_os = "macos")]
fn macos_autostart_path() -> Option<std::path::PathBuf> {
    dirs::home_dir().map(|home| {
        home.join("Library")
            .join("LaunchAgents")
            .join("com.azornes.visiglot.plist")
    })
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
pub fn apply_autostart_at(
    path: &Path,
    exe_path: &Path,
    enabled: bool,
    start_minimized: bool,
) -> Result<(), String> {
    if enabled {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| {
                format!(
                    "Failed to create autostart directory {}: {e}",
                    parent.display()
                )
            })?;
        }
        #[cfg(target_os = "linux")]
        let content = build_linux_desktop_entry(exe_path, start_minimized);
        #[cfg(target_os = "macos")]
        let content = build_macos_launch_agent_plist(exe_path, start_minimized);
        std::fs::write(path, content)
            .map_err(|e| format!("Failed to write autostart file {}: {e}", path.display()))?;
    } else if path.exists() {
        std::fs::remove_file(path)
            .map_err(|e| format!("Failed to remove autostart file {}: {e}", path.display()))?;
    }
    Ok(())
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
fn apply_autostart_with_log(path: &Path, enabled: bool, start_minimized: bool, label: &str) {
    let exe = if enabled {
        match std::env::current_exe() {
            Ok(p) => p,
            Err(e) => {
                log::warn!("[Autostart] Cannot resolve current_exe path: {e}");
                return;
            }
        }
    } else {
        std::path::PathBuf::new()
    };

    match apply_autostart_at(path, &exe, enabled, start_minimized) {
        Ok(()) if enabled => {
            log::info!("[Autostart] Registered {label} entry ({})", path.display());
        }
        Ok(()) => {
            log::debug!("[Autostart] Removed {label} entry ({})", path.display());
        }
        Err(err) => {
            log::warn!("[Autostart] {label}: {err}");
        }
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
            let target_exe = resolve_autostart_exe(&exe);
            let cmd = build_autostart_command_line(&target_exe, start_minimized);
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

#[cfg(target_os = "linux")]
pub fn apply_autostart(enabled: bool, start_minimized: bool) {
    let Some(path) = linux_autostart_path() else {
        log::warn!("[Autostart] Cannot resolve XDG autostart directory");
        return;
    };
    apply_autostart_with_log(&path, enabled, start_minimized, "Linux XDG");
}

#[cfg(target_os = "macos")]
pub fn apply_autostart(enabled: bool, start_minimized: bool) {
    let Some(path) = macos_autostart_path() else {
        log::warn!("[Autostart] Cannot resolve macOS LaunchAgents directory");
        return;
    };
    apply_autostart_with_log(&path, enabled, start_minimized, "macOS LaunchAgent");
}

#[cfg(not(any(windows, target_os = "linux", target_os = "macos")))]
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

    #[test]
    fn builds_linux_desktop_entry_with_exec_escaping() {
        let exe = Path::new("/opt/My Apps/visi$glot 100%");
        let entry = build_linux_desktop_entry(exe, true);
        assert!(entry.contains("[Desktop Entry]"));
        assert!(entry.contains("Exec=\"/opt/My Apps/visi\\$glot 100%%\" --minimized"));
        assert!(entry.contains("X-GNOME-Autostart-enabled=true"));

        let simple = build_linux_desktop_entry(Path::new("/usr/bin/visiglot"), false);
        assert!(simple.contains("Exec=\"/usr/bin/visiglot\"\n"));
    }

    #[test]
    fn builds_macos_launch_agent_plist_with_xml_escaping() {
        let exe = Path::new("/Applications/Visi & <Glot>.app/Contents/MacOS/visiglot");
        let plist = build_macos_launch_agent_plist(exe, true);
        assert!(plist.contains("<string>com.azornes.visiglot</string>"));
        assert!(plist.contains(
            "<string>/Applications/Visi &amp; &lt;Glot&gt;.app/Contents/MacOS/visiglot</string>"
        ));
        assert!(plist.contains("<string>--minimized</string>"));
        assert!(plist.contains("<key>RunAtLoad</key>\n  <true/>"));

        let minimal = build_macos_launch_agent_plist(Path::new("/usr/local/bin/visiglot"), false);
        assert!(!minimal.contains("--minimized"));
    }

    #[test]
    fn prefers_velopack_root_stub_for_autostart() {
        let dir = tempfile::tempdir().unwrap();
        let current = dir.path().join("current");
        std::fs::create_dir_all(&current).unwrap();
        let current_exe = current.join("visiglot.exe");
        std::fs::write(&current_exe, b"bin").unwrap();

        assert_eq!(resolve_autostart_exe(&current_exe), current_exe);

        let root_stub = dir.path().join("visiglot.exe");
        std::fs::write(dir.path().join("Update.exe"), b"upd").unwrap();
        std::fs::write(&root_stub, b"stub").unwrap();
        assert_eq!(resolve_autostart_exe(&current_exe), root_stub);
    }
}
