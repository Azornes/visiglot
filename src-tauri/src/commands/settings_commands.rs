use crate::config::{AppSettings, SettingsManager};
use std::sync::Arc;
use tauri::State;

#[tauri::command]
pub fn get_settings(settings_state: State<'_, Arc<SettingsManager>>) -> AppSettings {
    settings_state.get()
}

#[tauri::command]
pub fn save_settings(
    app: tauri::AppHandle,
    settings: AppSettings,
    settings_state: State<'_, Arc<SettingsManager>>,
) -> Result<(), String> {
    settings_state.save(settings.clone())?;
    crate::update_global_shortcuts(&app, &settings);
    Ok(())
}

#[tauri::command]
pub fn set_window_title(window: tauri::Window, title: String) -> Result<(), String> {
    window.set_title(&title).map_err(|e| e.to_string())
}

/// Parses a hex or rgb color string into (r, g, b)
pub fn parse_color(color_str: &str) -> Option<(u8, u8, u8)> {
    let s = color_str.trim();
    if let Some(hex) = s.strip_prefix('#') {
        if hex.len() == 6 || hex.len() == 8 {
            let r = u8::from_str_radix(&hex[0..2], 16).ok()?;
            let g = u8::from_str_radix(&hex[2..4], 16).ok()?;
            let b = u8::from_str_radix(&hex[4..6], 16).ok()?;
            return Some((r, g, b));
        } else if hex.len() == 3 {
            let r = u8::from_str_radix(&hex[0..1], 16).ok()? * 17;
            let g = u8::from_str_radix(&hex[1..2], 16).ok()? * 17;
            let b = u8::from_str_radix(&hex[2..3], 16).ok()? * 17;
            return Some((r, g, b));
        }
    } else if let Some(inner) = s.strip_prefix("rgb(").and_then(|r| r.strip_suffix(')')) {
        let parts: Vec<&str> = inner.split(',').map(|p| p.trim()).collect();
        if parts.len() >= 3 {
            let r = parts[0].parse::<u8>().ok()?;
            let g = parts[1].parse::<u8>().ok()?;
            let b = parts[2].parse::<u8>().ok()?;
            return Some((r, g, b));
        }
    } else if let Some(inner) = s.strip_prefix("rgba(").and_then(|r| r.strip_suffix(')')) {
        let parts: Vec<&str> = inner.split(',').map(|p| p.trim()).collect();
        if parts.len() >= 3 {
            let r = parts[0].parse::<u8>().ok()?;
            let g = parts[1].parse::<u8>().ok()?;
            let b = parts[2].parse::<u8>().ok()?;
            return Some((r, g, b));
        }
    }
    None
}

/// Applies native title bar caption, text, and dark mode colors to a window HWND.
pub fn apply_native_window_theme_hwnd(
    hwnd_raw: isize,
    bg_color: &str,
    text_color: Option<&str>,
    is_dark: Option<bool>,
) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::Foundation::{BOOL, COLORREF, HWND};
        use windows::Win32::Graphics::Dwm::{
            DwmSetWindowAttribute, DWMWA_BORDER_COLOR, DWMWA_CAPTION_COLOR, DWMWA_TEXT_COLOR,
            DWMWA_USE_IMMERSIVE_DARK_MODE,
        };

        let hwnd = HWND(hwnd_raw as *mut core::ffi::c_void);

        let (r, g, b) = parse_color(bg_color).unwrap_or((44, 44, 42)); // fallback #2c2c2a
        let bg_colorref = COLORREF(((b as u32) << 16) | ((g as u32) << 8) | (r as u32));

        // Determine dark mode (either explicit or by perceived luminance)
        let is_dark_mode = is_dark.unwrap_or_else(|| {
            let lum = (0.299 * (r as f32) + 0.587 * (g as f32) + 0.114 * (b as f32)) / 255.0;
            lum < 0.5
        });

        unsafe {
            // 1. Controls window control buttons (close, minimize, maximize icon rendering)
            let dark_val = BOOL(if is_dark_mode { 1 } else { 0 });
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_USE_IMMERSIVE_DARK_MODE,
                &dark_val as *const _ as *const core::ffi::c_void,
                std::mem::size_of::<BOOL>() as u32,
            );

            // 2. Caption bar color (Windows 11 build 22000+)
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_CAPTION_COLOR,
                &bg_colorref as *const _ as *const core::ffi::c_void,
                std::mem::size_of::<COLORREF>() as u32,
            );

            // 3. Caption text color
            let text_rgb = if let Some(tc) = text_color.and_then(parse_color) {
                tc
            } else if is_dark_mode {
                (250, 249, 245) // light heading
            } else {
                (31, 30, 27) // dark heading
            };
            let text_colorref = COLORREF(((text_rgb.2 as u32) << 16) | ((text_rgb.1 as u32) << 8) | (text_rgb.0 as u32));
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_TEXT_COLOR,
                &text_colorref as *const _ as *const core::ffi::c_void,
                std::mem::size_of::<COLORREF>() as u32,
            );

            // 4. Subtle matching window border
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_BORDER_COLOR,
                &bg_colorref as *const _ as *const core::ffi::c_void,
                std::mem::size_of::<COLORREF>() as u32,
            );
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (hwnd_raw, bg_color, text_color, is_dark);
    }

    Ok(())
}

#[tauri::command]
pub fn set_window_theme_color(
    window: tauri::Window,
    bg_color: String,
    text_color: Option<String>,
    is_dark: Option<bool>,
) -> Result<(), String> {
    let hwnd = window.hwnd().map_err(|e| e.to_string())?.0 as isize;
    apply_native_window_theme_hwnd(hwnd, &bg_color, text_color.as_deref(), is_dark)
}

fn clean_font_name(raw: &str) -> String {
    let s = raw.trim();
    if s.starts_with('@') || s.is_empty() {
        return String::new();
    }
    // Remove (TrueType), (OpenType), etc.
    let s = if let Some(idx) = s.rfind('(') {
        let inside = &s[idx..];
        if inside.contains("TrueType") || inside.contains("OpenType") || inside.contains("Type") {
            s[..idx].trim()
        } else {
            s
        }
    } else {
        s
    };

    // Remove style suffixes
    let suffixes = [
        " Bold Italic", " Bold", " Italic", " Kursywa",
        " Pogrubiona kursywa", " Pogrubiona", " Pogrubiony",
        " Półpogrubiona", " Półpogrubiony", " Cienka", " Cienki",
        " Light", " Regular", " Semi-Bold", " Semibold",
        " Medium", " ExtraBold", " Heavy", " Black",
    ];

    let mut result = s.to_string();
    for suffix in suffixes {
        if result.ends_with(suffix) {
            result = result[..result.len() - suffix.len()].trim().to_string();
        }
    }

    result
}

fn get_fallback_system_fonts() -> Vec<String> {
    vec![
        "Arial".into(),
        "Calibri".into(),
        "Cambria".into(),
        "Consolas".into(),
        "Courier New".into(),
        "Georgia".into(),
        "Impact".into(),
        "Inter".into(),
        "Roboto".into(),
        "Segoe UI".into(),
        "Tahoma".into(),
        "Times New Roman".into(),
        "Trebuchet MS".into(),
        "Verdana".into(),
    ]
}

#[tauri::command]
pub fn get_system_fonts() -> Vec<String> {
    #[cfg(windows)]
    {
        use std::collections::BTreeSet;
        use windows::core::{w, PWSTR};
        use windows::Win32::System::Registry::{
            RegCloseKey, RegEnumValueW, RegOpenKeyExW, HKEY, HKEY_LOCAL_MACHINE, KEY_READ,
        };

        let mut hkey = HKEY::default();
        let subkey = w!("SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts");
        let status = unsafe { RegOpenKeyExW(HKEY_LOCAL_MACHINE, subkey, 0, KEY_READ, &mut hkey) };

        if status.is_err() {
            return get_fallback_system_fonts();
        }

        let mut fonts = BTreeSet::new();
        let mut index = 0;
        let mut name_buf = [0u16; 260];

        loop {
            let mut name_len = name_buf.len() as u32;
            let res = unsafe {
                RegEnumValueW(
                    hkey,
                    index,
                    PWSTR(name_buf.as_mut_ptr()),
                    &mut name_len,
                    None,
                    None,
                    None,
                    None,
                )
            };

            if res.is_err() {
                break;
            }

            let raw_name = String::from_utf16_lossy(&name_buf[..name_len as usize]);
            let cleaned = clean_font_name(&raw_name);
            if !cleaned.is_empty() {
                fonts.insert(cleaned);
            }
            index += 1;
        }

        unsafe {
            let _ = RegCloseKey(hkey);
        }

        if fonts.is_empty() {
            get_fallback_system_fonts()
        } else {
            fonts.into_iter().collect()
        }
    }
    #[cfg(not(windows))]
    {
        get_fallback_system_fonts()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_color_hex_and_rgb() {
        assert_eq!(parse_color("#2c2c2a"), Some((0x2c, 0x2c, 0x2a)));
        assert_eq!(parse_color("#fff"), Some((255, 255, 255)));
        assert_eq!(parse_color("#182238"), Some((0x18, 0x22, 0x38)));
        assert_eq!(parse_color("#2c2c2aff"), Some((0x2c, 0x2c, 0x2a)));
        assert_eq!(parse_color("rgb(44, 44, 42)"), Some((44, 44, 42)));
        assert_eq!(parse_color("rgba(44, 44, 42, 0.9)"), Some((44, 44, 42)));
        assert_eq!(parse_color("invalid_color"), None);
    }
}
