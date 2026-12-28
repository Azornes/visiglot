//! Lightweight active foreground window & process inspector for automatic Game Profile switching.

#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ForegroundWindowInfo {
    pub process_name: String,
    pub window_title: String,
    pub pid: u32,
}

/// Extracts the lowercase executable filename (e.g. `eldenring.exe`) from a full OS path.
pub fn extract_exe_basename(path: &str) -> String {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    trimmed
        .rsplit(['\\', '/'])
        .next()
        .unwrap_or(trimmed)
        .trim()
        .to_lowercase()
}

/// Queries the currently focused OS window title and executable name.
/// Returns `None` when no foreground window is available or on unsupported platforms.
#[cfg(windows)]
pub fn get_foreground_window_info() -> Option<ForegroundWindowInfo> {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{
        OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
        QueryFullProcessImageNameW,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowTextW, GetWindowThreadProcessId,
    };

    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.0.is_null() {
            return None;
        }

        let mut title_buf = [0u16; 512];
        let title_len = GetWindowTextW(hwnd, &mut title_buf);
        let window_title = if title_len > 0 {
            String::from_utf16_lossy(&title_buf[..title_len as usize])
                .trim()
                .to_string()
        } else {
            String::new()
        };

        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid == 0 {
            return None;
        }

        let mut process_name = String::new();
        if let Ok(handle) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
            let mut path_buf = [0u16; 1024];
            let mut path_len = path_buf.len() as u32;
            let ok = QueryFullProcessImageNameW(
                handle,
                PROCESS_NAME_WIN32,
                windows::core::PWSTR(path_buf.as_mut_ptr()),
                &mut path_len,
            );
            let _ = CloseHandle(handle);
            if ok.is_ok() && path_len > 0 {
                let full_path = String::from_utf16_lossy(&path_buf[..path_len as usize]);
                process_name = extract_exe_basename(&full_path);
            }
        }

        Some(ForegroundWindowInfo {
            process_name,
            window_title,
            pid,
        })
    }
}

#[cfg(not(windows))]
pub fn get_foreground_window_info() -> Option<ForegroundWindowInfo> {
    let windows = xcap::Window::all().ok()?;
    for window in windows {
        if !window.is_focused().unwrap_or(false) {
            continue;
        }
        let pid = window.pid().unwrap_or(0);
        let window_title = window.title().unwrap_or_default().trim().to_string();
        let process_name = extract_exe_basename(&window.app_name().unwrap_or_default());
        if pid == 0 && process_name.is_empty() && window_title.is_empty() {
            continue;
        }
        return Some(ForegroundWindowInfo {
            process_name,
            window_title,
            pid,
        });
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_exe_basename_across_separators() {
        assert_eq!(
            extract_exe_basename(
                r"C:\Program Files\Steam\steamapps\common\ELDEN RING\Game\eldenring.exe"
            ),
            "eldenring.exe"
        );
        assert_eq!(extract_exe_basename("/usr/bin/mpv"), "mpv");
        assert_eq!(extract_exe_basename("  "), "");
    }
}
