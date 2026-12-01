use crate::config::{AppSettings, SettingsManager};
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use tauri::{Manager, State};

#[tauri::command]
pub fn get_settings(settings_state: State<'_, Arc<SettingsManager>>) -> AppSettings {
    let settings = settings_state.get();
    sync_measured_benchmarks_to_repo_files(&settings);
    settings
}

#[tauri::command]
pub fn save_settings(
    app: tauri::AppHandle,
    settings: AppSettings,
    settings_state: State<'_, Arc<SettingsManager>>,
) -> Result<(), String> {
    settings_state.save(settings.clone())?;
    sync_measured_benchmarks_to_repo_files(&settings);
    crate::update_global_shortcuts(&app, &settings);
    crate::autostart::apply_autostart(settings.ui.autostart_enabled, settings.ui.start_minimized);
    crate::tray::sync_from_settings(&app, &settings);
    if let Some(audio_mgr) = app.try_state::<Arc<crate::speech::audio_capture::NativeAudioManager>>() {
        audio_mgr.sync_from_settings(&app, &settings.speech);
    }
    if !settings.speech.local_asr_device.eq_ignore_ascii_case("cpu") {
        crate::speech::transcribe_worker::get_transcribe_supervisor().retry_gpu();
    }
    Ok(())
}

/// Automatically merges any `user_pc_live` benchmark measurements stored in
/// `settings.plugin_configs["visiglot_measured_benchmarks"]["json"]` directly into
/// the repository's `src/data/measuredTranslatorRaw.json` and `src/data/measuredOcrRaw.json`
/// files whenever running in a development / repository checkout.
fn sync_measured_benchmarks_to_repo_files(settings: &AppSettings) {
    let Some(cfg) = settings
        .plugin_configs
        .get("visiglot_measured_benchmarks")
    else {
        return;
    };

    let parsed: serde_json::Value = match cfg.get("json") {
        Some(serde_json::Value::String(s)) => {
            if s.trim().is_empty() {
                return;
            }
            let Ok(val) = serde_json::from_str(s) else {
                return;
            };
            val
        }
        Some(obj @ serde_json::Value::Object(_)) => obj.clone(),
        None if cfg.is_object() => cfg.clone(),
        _ => return,
    };

    let candidate_dirs = [
        std::path::PathBuf::from("src/data"),
        std::path::PathBuf::from("../src/data"),
    ];

    let Some(data_dir) = candidate_dirs.into_iter().find(|d| d.is_dir()) else {
        return;
    };

    if let Some(incoming_translators) = parsed.get("translators").and_then(|v| v.as_object()) {
        let tr_path = data_dir.join("measuredTranslatorRaw.json");
        merge_and_write_benchmark_map(&tr_path, incoming_translators, "samples");
    }

    if let Some(incoming_ocr) = parsed.get("ocr").and_then(|v| v.as_object()) {
        let ocr_path = data_dir.join("measuredOcrRaw.json");
        merge_and_write_benchmark_map(&ocr_path, incoming_ocr, "scenes");
    }
}

fn merge_and_write_benchmark_map(
    file_path: &std::path::Path,
    incoming_map: &serde_json::Map<String, serde_json::Value>,
    sub_items_key: &str,
) {
    let mut current_map: serde_json::Map<String, serde_json::Value> = std::fs::read_to_string(file_path)
        .ok()
        .and_then(|content| serde_json::from_str(&content).ok())
        .unwrap_or_default();

    let mut changed = false;

    for (engine_id, incoming_val) in incoming_map {
        let Some(incoming_obj) = incoming_val.as_object() else {
            continue;
        };

        let incoming_tested = incoming_obj
            .get("tested")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        let is_user_pc = incoming_obj
            .get("testedInEnvironment")
            .and_then(|v| v.as_str())
            == Some("user_pc_live");

        match current_map.get(engine_id).and_then(|v| v.as_object()).cloned() {
            None => {
                current_map.insert(engine_id.clone(), incoming_val.clone());
                changed = true;
            }
            Some(existing_obj) => {
                let existing_tested = existing_obj
                    .get("tested")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                let existing_is_user_pc = existing_obj
                    .get("testedInEnvironment")
                    .and_then(|v| v.as_str())
                    == Some("user_pc_live");

                // Never overwrite a working (tested=true) engine with a failed (tested=false) run
                if existing_tested && !incoming_tested {
                    continue;
                }

                let should_update = if (incoming_tested && !existing_tested)
                    || (is_user_pc && !existing_is_user_pc)
                {
                    true
                } else if is_user_pc == existing_is_user_pc {
                    let existing_count = existing_obj
                        .get(sub_items_key)
                        .and_then(|v| v.as_object())
                        .map(|m| m.len())
                        .unwrap_or(0);
                    let incoming_count = incoming_obj
                        .get(sub_items_key)
                        .and_then(|v| v.as_object())
                        .map(|m| m.len())
                        .unwrap_or(0);
                    incoming_count >= existing_count
                } else {
                    false
                };

                if should_update {
                    let mut merged_obj = incoming_obj.clone();
                    // Preserve any existing sub-items (samples/scenes) not present in incoming_obj
                    if let (Some(existing_sub), Some(incoming_sub)) = (
                        existing_obj.get(sub_items_key).and_then(|v| v.as_object()),
                        incoming_obj.get(sub_items_key).and_then(|v| v.as_object()),
                    ) {
                        let mut combined_sub = existing_sub.clone();
                        for (k, v) in incoming_sub {
                            combined_sub.insert(k.clone(), v.clone());
                        }
                        merged_obj.insert(
                            sub_items_key.to_string(),
                            serde_json::Value::Object(combined_sub),
                        );
                    }
                    let merged_val = serde_json::Value::Object(merged_obj);
                    if current_map.get(engine_id) != Some(&merged_val) {
                        current_map.insert(engine_id.clone(), merged_val);
                        changed = true;
                    }
                }
            }
        }
    }

    if changed {
        if let Ok(pretty) = serde_json::to_string_pretty(&current_map) {
            let _ = std::fs::write(file_path, format!("{pretty}\n"));
        }
    }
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
    }

    let inner = if let Some(stripped) = s.strip_prefix("rgba(") {
        stripped.strip_suffix(')')?
    } else if let Some(stripped) = s.strip_prefix("rgb(") {
        stripped.strip_suffix(')')?
    } else {
        return None;
    };

    let clean = inner.replace('/', " ");
    let parts: Vec<&str> = if clean.contains(',') {
        clean.split(',').map(|p| p.trim()).collect()
    } else {
        clean.split_whitespace().collect()
    };

    if parts.len() >= 3 {
        let r = parts[0].trim().parse::<u8>().ok()?;
        let g = parts[1].trim().parse::<u8>().ok()?;
        let b = parts[2].trim().parse::<u8>().ok()?;
        return Some((r, g, b));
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

        let default_fallback = if is_dark == Some(false) { (248, 247, 242) } else { (44, 44, 42) };
        let (r, g, b) = parse_color(bg_color).unwrap_or(default_fallback);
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

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SystemFontStyle {
    pub name: String,
    pub weight: u32,
    pub style: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SystemFontFamily {
    pub name: String,
    pub styles: Vec<SystemFontStyle>,
}

fn get_fallback_system_font_families() -> Vec<SystemFontFamily> {
    let default_styles = vec![
        SystemFontStyle { name: "Regular".into(), weight: 400, style: "normal".into() },
        SystemFontStyle { name: "Italic".into(), weight: 400, style: "italic".into() },
        SystemFontStyle { name: "Bold".into(), weight: 700, style: "normal".into() },
        SystemFontStyle { name: "Bold Italic".into(), weight: 700, style: "italic".into() },
    ];
    let names = [
        "Arial", "Calibri", "Cambria", "Consolas", "Courier New",
        "Georgia", "Impact", "Inter", "Roboto", "Segoe UI",
        "Tahoma", "Times New Roman", "Trebuchet MS", "Verdana",
    ];
    names.iter().map(|&n| SystemFontFamily {
        name: n.to_string(),
        styles: default_styles.clone(),
    }).collect()
}

#[tauri::command]
pub fn get_system_font_families() -> Vec<SystemFontFamily> {
    #[cfg(windows)]
    {
        use std::collections::{BTreeMap, HashSet};
        use windows::core::w;
        use windows::Win32::Foundation::BOOL;
        use windows::Win32::Graphics::DirectWrite::{
            DWriteCreateFactory, IDWriteFactory, DWRITE_FACTORY_TYPE_SHARED,
            IDWriteFontCollection,
        };

        let factory_res: Result<IDWriteFactory, _> = unsafe { DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED) };
        if let Ok(factory) = factory_res {
            let mut collection: Option<IDWriteFontCollection> = None;
            if unsafe { factory.GetSystemFontCollection(&mut collection, false) }.is_ok() {
                if let Some(collection) = collection {
                    let count = unsafe { collection.GetFontFamilyCount() };
                    let mut family_map: BTreeMap<String, Vec<SystemFontStyle>> = BTreeMap::new();

                    for i in 0..count {
                        let Ok(family) = (unsafe { collection.GetFontFamily(i) }) else { continue };
                        let Ok(names) = (unsafe { family.GetFamilyNames() }) else { continue };

                        let mut index = 0u32;
                        let mut exists = BOOL(0);
                        let _ = unsafe { names.FindLocaleName(w!("en-us"), &mut index, &mut exists) };
                        if !exists.as_bool() {
                            index = 0;
                        }

                        let len = unsafe { names.GetStringLength(index) }.unwrap_or(0);
                        if len == 0 {
                            continue;
                        }
                        let mut name_buf = vec![0u16; (len + 1) as usize];
                        if unsafe { names.GetString(index, &mut name_buf) }.is_err() {
                            continue;
                        }

                        let family_name = String::from_utf16_lossy(&name_buf)
                            .trim_matches('\0')
                            .trim()
                            .to_string();

                        if family_name.is_empty() || family_name.starts_with('@') {
                            continue;
                        }

                        let font_count = unsafe { family.GetFontCount() };
                        let mut styles = Vec::new();
                        let mut seen_names = HashSet::new();

                        // 1. Pass: genuine non-simulated fonts
                        for f in 0..font_count {
                            let Ok(font) = (unsafe { family.GetFont(f) }) else { continue };
                            if unsafe { font.GetSimulations() }.0 != 0 {
                                continue;
                            }
                            let Ok(face_names) = (unsafe { font.GetFaceNames() }) else { continue };
                            let mut f_index = 0u32;
                            let mut f_exists = BOOL(0);
                            let _ = unsafe { face_names.FindLocaleName(w!("en-us"), &mut f_index, &mut f_exists) };
                            if !f_exists.as_bool() {
                                f_index = 0;
                            }
                            let f_len = unsafe { face_names.GetStringLength(f_index) }.unwrap_or(0);
                            let mut face_buf = vec![0u16; (f_len + 1) as usize];
                            if unsafe { face_names.GetString(f_index, &mut face_buf) }.is_ok() {
                                let face_name = String::from_utf16_lossy(&face_buf)
                                    .trim_matches('\0')
                                    .trim()
                                    .to_string();
                                if !face_name.is_empty() && seen_names.insert(face_name.clone()) {
                                    let weight = unsafe { font.GetWeight() }.0 as u32;
                                    let dwrite_style = unsafe { font.GetStyle() }.0;
                                    let style_str = match dwrite_style {
                                        1 => "oblique",
                                        2 => "italic",
                                        _ => "normal",
                                    };
                                    styles.push(SystemFontStyle {
                                        name: face_name,
                                        weight,
                                        style: style_str.to_string(),
                                    });
                                }
                            }
                        }

                        // 2. Pass: fallback if all faces were simulated
                        if styles.is_empty() {
                            for f in 0..font_count {
                                let Ok(font) = (unsafe { family.GetFont(f) }) else { continue };
                                let Ok(face_names) = (unsafe { font.GetFaceNames() }) else { continue };
                                let mut f_index = 0u32;
                                let mut f_exists = BOOL(0);
                                let _ = unsafe { face_names.FindLocaleName(w!("en-us"), &mut f_index, &mut f_exists) };
                                if !f_exists.as_bool() {
                                    f_index = 0;
                                }
                                let f_len = unsafe { face_names.GetStringLength(f_index) }.unwrap_or(0);
                                let mut face_buf = vec![0u16; (f_len + 1) as usize];
                                if unsafe { face_names.GetString(f_index, &mut face_buf) }.is_ok() {
                                    let face_name = String::from_utf16_lossy(&face_buf)
                                        .trim_matches('\0')
                                        .trim()
                                        .to_string();
                                    if !face_name.is_empty() && seen_names.insert(face_name.clone()) {
                                        let weight = unsafe { font.GetWeight() }.0 as u32;
                                        let dwrite_style = unsafe { font.GetStyle() }.0;
                                        let style_str = match dwrite_style {
                                            1 => "oblique",
                                            2 => "italic",
                                            _ => "normal",
                                        };
                                        styles.push(SystemFontStyle {
                                            name: face_name,
                                            weight,
                                            style: style_str.to_string(),
                                        });
                                    }
                                }
                            }
                        }

                        if styles.is_empty() {
                            styles.push(SystemFontStyle {
                                name: "Regular".to_string(),
                                weight: 400,
                                style: "normal".to_string(),
                            });
                        }

                        // Sort styles: Regular first, then by weight and style
                        styles.sort_by(|a, b| {
                            let a_reg = a.name.eq_ignore_ascii_case("regular") || a.name.eq_ignore_ascii_case("normal");
                            let b_reg = b.name.eq_ignore_ascii_case("regular") || b.name.eq_ignore_ascii_case("normal");
                            match (a_reg, b_reg) {
                                (true, false) => std::cmp::Ordering::Less,
                                (false, true) => std::cmp::Ordering::Greater,
                                _ => a.weight.cmp(&b.weight).then_with(|| a.style.cmp(&b.style)),
                            }
                        });

                        family_map.insert(family_name, styles);
                    }

                    if !family_map.is_empty() {
                        return family_map
                            .into_iter()
                            .map(|(name, styles)| SystemFontFamily { name, styles })
                            .collect();
                    }
                }
            }
        }

        get_fallback_system_font_families()
    }
    #[cfg(not(windows))]
    {
        get_fallback_system_font_families()
    }
}

#[tauri::command]
pub fn get_system_fonts() -> Vec<String> {
    get_system_font_families().into_iter().map(|f| f.name).collect()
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

    #[test]
    fn test_get_system_font_families() {
        let families = get_system_font_families();
        assert!(!families.is_empty(), "Should return at least one font family");
        
        let bell_mt = families.iter().find(|f| f.name == "Bell MT");
        if let Some(bell) = bell_mt {
            let style_names: Vec<&str> = bell.styles.iter().map(|s| s.name.as_str()).collect();
            println!("Bell MT styles: {:?}", style_names);
            assert!(style_names.contains(&"Regular"), "Bell MT should have Regular style");
            assert!(style_names.contains(&"Italic"), "Bell MT should have Italic style");
            assert!(style_names.contains(&"Bold"), "Bell MT should have Bold style");
        }

        let arial = families.iter().find(|f| f.name == "Arial");
        if let Some(ar) = arial {
            let style_names: Vec<&str> = ar.styles.iter().map(|s| s.name.as_str()).collect();
            println!("Arial styles: {:?}", style_names);
            assert!(style_names.contains(&"Regular"), "Arial should have Regular style");
            assert!(style_names.contains(&"Bold"), "Arial should have Bold style");
        }
    }
}
