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
    if let Some(audio_mgr) =
        app.try_state::<Arc<crate::speech::audio_capture::NativeAudioManager>>()
    {
        audio_mgr.sync_from_settings(&app, &settings.speech);
    }
    if let Some(ac_state) = app.try_state::<crate::audiocpp::AudioCppState>()
        && let Ok(mut ac) = ac_state.lock()
    {
        ac.set_server_limits(
            settings.tts.audiocpp_max_loaded_models,
            settings.tts.audiocpp_idle_unload_sec,
        );
    }
    if !settings.speech.local_asr_device.eq_ignore_ascii_case("cpu") {
        crate::speech::transcribe_worker::get_transcribe_supervisor().retry_gpu();
    }
    Ok(())
}

fn sanitize_managed_subdir(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Missing engine identifier for managed model directory".to_string());
    }
    let canonical = crate::commands::model_commands::canonical_engine_name(trimmed);
    let sanitized: String = canonical
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '_' || c == '-' {
                c
            } else {
                '_'
            }
        })
        .collect();
    if sanitized.is_empty() || sanitized.trim_matches('_').is_empty() {
        return Err("Invalid engine identifier for managed model directory".to_string());
    }
    Ok(sanitized)
}

fn files_have_identical_bytes(a: &std::path::Path, b: &std::path::Path) -> std::io::Result<bool> {
    use std::io::Read;

    let meta_a = std::fs::metadata(a)?;
    let meta_b = std::fs::metadata(b)?;
    if meta_a.len() != meta_b.len() {
        return Ok(false);
    }

    let mut reader_a = std::io::BufReader::new(std::fs::File::open(a)?);
    let mut reader_b = std::io::BufReader::new(std::fs::File::open(b)?);
    let mut buf_a = [0u8; 64 * 1024];
    let mut buf_b = [0u8; 64 * 1024];

    loop {
        let n_a = reader_a.read(&mut buf_a)?;
        let n_b = reader_b.read(&mut buf_b)?;
        if n_a != n_b || buf_a[..n_a] != buf_b[..n_b] {
            return Ok(false);
        }
        if n_a == 0 {
            return Ok(true);
        }
    }
}

fn resolve_managed_import_dir(
    settings_manager: &SettingsManager,
    category: &str,
    engine_id: Option<&str>,
) -> Result<std::path::PathBuf, String> {
    let app_data_dir = settings_manager.app_data_dir();
    match category.trim().to_ascii_lowercase().as_str() {
        "voices" => Ok(app_data_dir.join("voices")),
        "sounds" => Ok(app_data_dir.join("sounds")),
        "model" | "models" => {
            let subdir = sanitize_managed_subdir(engine_id.unwrap_or(""))?;
            let app_settings = settings_manager.get();
            let global_models_dir = app_settings.global_models_dir.trim();
            if !global_models_dir.is_empty() {
                Ok(std::path::PathBuf::from(global_models_dir).join(subdir))
            } else {
                Ok(app_data_dir.join("models").join(subdir))
            }
        }
        other => Err(format!("Unsupported managed folder category: '{other}'")),
    }
}

pub(crate) fn import_setting_file_impl(
    source_path: &str,
    category: &str,
    engine_id: Option<&str>,
    allowed_extensions: Option<&[String]>,
    settings_manager: &SettingsManager,
) -> Result<String, String> {
    let trimmed = source_path.trim().trim_matches('"');
    if trimmed.is_empty() {
        return Err("Source file path is empty".to_string());
    }
    let src = std::path::PathBuf::from(trimmed);
    if !src.is_file() {
        return Err(format!("Source path is not a file: {trimmed}"));
    }

    if let Some(exts) = allowed_extensions {
        let normalized_exts: Vec<String> = exts
            .iter()
            .map(|e| e.trim().trim_start_matches('.').to_ascii_lowercase())
            .filter(|e| !e.is_empty())
            .collect();
        if !normalized_exts.is_empty() {
            let actual_ext = src
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.to_ascii_lowercase())
                .unwrap_or_default();
            if !normalized_exts.contains(&actual_ext) {
                return Err(format!(
                    "Unsupported file extension '.{actual_ext}'. Allowed: {}",
                    normalized_exts.join(", ")
                ));
            }
        }
    }

    let dest_dir = resolve_managed_import_dir(settings_manager, category, engine_id)?;
    std::fs::create_dir_all(&dest_dir).map_err(|e| {
        format!(
            "Failed to create target directory '{}': {e}",
            dest_dir.display()
        )
    })?;

    let clean_src = crate::ocr::tool_detection::to_clean_abs_path(&src);
    let clean_dest_dir = crate::ocr::tool_detection::to_clean_abs_path(&dest_dir);

    let is_voices_category = category.trim().eq_ignore_ascii_case("voices");
    let converted_wav_bytes: Option<Vec<u8>> = if is_voices_category {
        let raw_bytes = std::fs::read(&src)
            .map_err(|e| format!("Failed to read source voice file '{}': {e}", src.display()))?;
        let ext_lower = src
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        let is_wav =
            (raw_bytes.len() >= 12 && &raw_bytes[0..4] == b"RIFF" && &raw_bytes[8..12] == b"WAVE")
                || (ext_lower == "wav" && raw_bytes.starts_with(b"RIFF"));
        if is_wav {
            None
        } else {
            let ext = if ext_lower.is_empty() {
                "mp3"
            } else {
                ext_lower.as_str()
            };
            let pcm = crate::speech::audio_decode::decode_audio_bytes_to_mono_pcm(
                &raw_bytes, ext, 44_100,
            )
            .map_err(|e| format!("Failed to decode voice file '{}': {e}", src.display()))?;
            let wav = crate::audio::encode_mono_s16le_wav_from_f32(&pcm, 44_100)?;
            Some(wav)
        }
    } else {
        None
    };

    if clean_src.parent() == Some(clean_dest_dir.as_path()) && converted_wav_bytes.is_none() {
        return Ok(clean_src.to_string_lossy().to_string());
    }

    let file_name_os = src
        .file_name()
        .ok_or_else(|| "Source file has no valid file name".to_string())?;
    let raw_name = file_name_os.to_string_lossy();
    let safe_name: String = raw_name
        .chars()
        .map(|c| {
            if matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') || c.is_control() {
                '_'
            } else {
                c
            }
        })
        .collect();
    let safe_name = safe_name.trim();
    if safe_name.is_empty() || safe_name == "." || safe_name == ".." {
        return Err("Invalid source file name".to_string());
    }

    let target_name = if converted_wav_bytes.is_some() {
        let stem = std::path::Path::new(safe_name)
            .file_stem()
            .and_then(|s| s.to_str())
            .filter(|s| !s.is_empty())
            .unwrap_or("voice");
        format!("{stem}.wav")
    } else {
        safe_name.to_string()
    };

    let mut dest_path = dest_dir.join(&target_name);
    let matches_existing = |candidate: &std::path::Path| -> bool {
        if let Some(ref wav) = converted_wav_bytes {
            std::fs::read(candidate).map(|b| b == *wav).unwrap_or(false)
        } else {
            files_have_identical_bytes(&src, candidate).unwrap_or(false)
        }
    };

    if dest_path.exists() {
        if matches_existing(&dest_path) {
            return Ok(crate::ocr::tool_detection::to_clean_abs_path(&dest_path)
                .to_string_lossy()
                .to_string());
        }
        let stem = std::path::Path::new(&target_name)
            .file_stem()
            .and_then(|s| s.to_str())
            .filter(|s| !s.is_empty())
            .unwrap_or("file");
        let ext = std::path::Path::new(&target_name)
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("");

        let mut resolved = None;
        for idx in 2..=9999 {
            let candidate_name = if ext.is_empty() {
                format!("{stem}_{idx}")
            } else {
                format!("{stem}_{idx}.{ext}")
            };
            let candidate = dest_dir.join(candidate_name);
            if !candidate.exists() || matches_existing(&candidate) {
                resolved = Some(candidate);
                break;
            }
        }
        dest_path =
            resolved.ok_or_else(|| "Could not allocate unique target file name".to_string())?;
    }

    if !dest_path.exists() {
        if let Some(ref wav) = converted_wav_bytes {
            std::fs::write(&dest_path, wav).map_err(|e| {
                format!(
                    "Failed to write converted WAV '{}': {e}",
                    dest_path.display()
                )
            })?;
        } else {
            std::fs::copy(&src, &dest_path).map_err(|e| {
                format!(
                    "Failed to copy '{}' to '{}': {e}",
                    src.display(),
                    dest_path.display()
                )
            })?;
        }
    }

    Ok(crate::ocr::tool_detection::to_clean_abs_path(&dest_path)
        .to_string_lossy()
        .to_string())
}

#[tauri::command]
pub fn import_setting_file(
    source_path: String,
    category: String,
    engine_id: Option<String>,
    allowed_extensions: Option<Vec<String>>,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<String, String> {
    import_setting_file_impl(
        &source_path,
        &category,
        engine_id.as_deref(),
        allowed_extensions.as_deref(),
        settings_manager.inner(),
    )
}

/// Automatically merges any `user_pc_live` benchmark measurements stored in
/// `settings.plugin_configs["visiglot_measured_benchmarks"]["json"]` directly into
/// the repository's `src/data/measuredTranslatorRaw.json` and `src/data/measuredOcrRaw.json`
/// files whenever running in a development / repository checkout.
fn sync_measured_benchmarks_to_repo_files(settings: &AppSettings) {
    let Some(cfg) = settings.plugin_configs.get("visiglot_measured_benchmarks") else {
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
    let mut current_map: serde_json::Map<String, serde_json::Value> =
        std::fs::read_to_string(file_path)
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

        match current_map
            .get(engine_id)
            .and_then(|v| v.as_object())
            .cloned()
        {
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

    if changed && let Ok(pretty) = serde_json::to_string_pretty(&current_map) {
        let _ = std::fs::write(file_path, format!("{pretty}\n"));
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
        if (hex.len() == 6 || hex.len() == 8) && hex.is_ascii() {
            return crate::ocr::color_analysis::parse_hex_color(&s[..7]);
        } else if hex.len() == 3 {
            let r = u8::from_str_radix(&hex[0..1], 16).ok()? * 17;
            let g = u8::from_str_radix(&hex[1..2], 16).ok()? * 17;
            let b = u8::from_str_radix(&hex[2..3], 16).ok()? * 17;
            return Some((r, g, b));
        }
    }

    let inner = if let Some(stripped) = s.strip_prefix("rgba(") {
        stripped.strip_suffix(')')?
    } else {
        let stripped = s.strip_prefix("rgb(")?;
        stripped.strip_suffix(')')?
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
        use windows::Win32::Foundation::{COLORREF, HWND};
        use windows::Win32::Graphics::Dwm::{
            DWMWA_BORDER_COLOR, DWMWA_CAPTION_COLOR, DWMWA_TEXT_COLOR,
            DWMWA_USE_IMMERSIVE_DARK_MODE, DwmSetWindowAttribute,
        };
        use windows::core::BOOL;

        let hwnd = HWND(hwnd_raw as *mut core::ffi::c_void);

        let default_fallback = if is_dark == Some(false) {
            (248, 247, 242)
        } else {
            (44, 44, 42)
        };
        let (r, g, b) = parse_color(bg_color).unwrap_or(default_fallback);
        let bg_colorref = COLORREF(((b as u32) << 16) | ((g as u32) << 8) | (r as u32));

        // Determine dark mode (either explicit or by perceived luminance)
        let is_dark_mode = is_dark.unwrap_or_else(|| {
            let lum = crate::ocr::color_analysis::rgb_luminance((r, g, b)) / 255.0;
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
            let text_colorref = COLORREF(
                ((text_rgb.2 as u32) << 16) | ((text_rgb.1 as u32) << 8) | (text_rgb.0 as u32),
            );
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

/// Packs Win32 screen cursor coordinates into an `LPARAM` (`MAKELPARAM(x, y)`)
/// while preserving two's complement representation for negative multi-monitor coordinates.
#[cfg_attr(not(any(target_os = "windows", test)), allow(dead_code))]
fn pack_screen_points_lparam(x: i32, y: i32) -> isize {
    let x_u16 = (x as i16) as u16;
    let y_u16 = (y as i16) as u16;
    (((y_u16 as u32) << 16) | (x_u16 as u32)) as isize
}

/// Initiates a native OS window drag on Windows without hitting `tao`'s stuck
/// `window_state.dragging` guard (`tauri-apps/tao#1470`, introduced in `tao` 0.37.3
/// and still present in 0.38.0/0.38.1), where a drag invoked after mouse-up never
/// receives `WM_EXITSIZEMOVE` and silently blocks all future drags until a border resize.
#[tauri::command]
pub fn start_window_dragging(window: tauri::Window) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::Foundation::{HWND, LPARAM, POINT, WPARAM};
        use windows::Win32::UI::Input::KeyboardAndMouse::{
            GetAsyncKeyState, ReleaseCapture, VK_LBUTTON, VK_RBUTTON,
        };
        use windows::Win32::UI::WindowsAndMessaging::{
            GetCursorPos, GetSystemMetrics, HTCAPTION, PostMessageW, SM_SWAPBUTTON,
            WM_NCLBUTTONDOWN,
        };

        let hwnd_raw = window.hwnd().map_err(|e| e.to_string())?.0 as isize;
        window
            .run_on_main_thread(move || unsafe {
                let swapped = GetSystemMetrics(SM_SWAPBUTTON) != 0;
                let primary_vk = if swapped {
                    VK_RBUTTON.0 as i32
                } else {
                    VK_LBUTTON.0 as i32
                };
                if (GetAsyncKeyState(primary_vk) as u16 & 0x8000) == 0 {
                    return;
                }

                let mut pos = POINT { x: 0, y: 0 };
                if GetCursorPos(&mut pos).is_err() {
                    return;
                }
                let hwnd = HWND(hwnd_raw as *mut core::ffi::c_void);
                let lparam = LPARAM(pack_screen_points_lparam(pos.x, pos.y));
                let _ = ReleaseCapture();
                let _ = PostMessageW(
                    Some(hwnd),
                    WM_NCLBUTTONDOWN,
                    WPARAM(HTCAPTION as usize),
                    lparam,
                );
            })
            .map_err(|e| e.to_string())
    }
    #[cfg(not(target_os = "windows"))]
    {
        window.start_dragging().map_err(|e| e.to_string())
    }
}

#[tauri::command]
pub fn set_window_theme_color(
    window: tauri::Window,
    bg_color: String,
    text_color: Option<String>,
    is_dark: Option<bool>,
) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let hwnd = window.hwnd().map_err(|e| e.to_string())?.0 as isize;
        apply_native_window_theme_hwnd(hwnd, &bg_color, text_color.as_deref(), is_dark)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (window, bg_color, text_color, is_dark);
        Ok(())
    }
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
        SystemFontStyle {
            name: "Regular".into(),
            weight: 400,
            style: "normal".into(),
        },
        SystemFontStyle {
            name: "Italic".into(),
            weight: 400,
            style: "italic".into(),
        },
        SystemFontStyle {
            name: "Bold".into(),
            weight: 700,
            style: "normal".into(),
        },
        SystemFontStyle {
            name: "Bold Italic".into(),
            weight: 700,
            style: "italic".into(),
        },
    ];
    let names = [
        "Arial",
        "Calibri",
        "Cambria",
        "Consolas",
        "Courier New",
        "Georgia",
        "Impact",
        "Inter",
        "Roboto",
        "Segoe UI",
        "Tahoma",
        "Times New Roman",
        "Trebuchet MS",
        "Verdana",
    ];
    names
        .iter()
        .map(|&n| SystemFontFamily {
            name: n.to_string(),
            styles: default_styles.clone(),
        })
        .collect()
}

#[cfg(windows)]
unsafe fn read_dwrite_localized_name(
    names: &windows::Win32::Graphics::DirectWrite::IDWriteLocalizedStrings,
) -> Option<String> {
    use windows::core::{BOOL, w};

    let mut index = 0u32;
    let mut exists = BOOL(0);
    let _ = unsafe { names.FindLocaleName(w!("en-us"), &mut index, &mut exists) };
    if !exists.as_bool() {
        index = 0;
    }

    let len = unsafe { names.GetStringLength(index) }.unwrap_or(0);
    if len == 0 {
        return None;
    }
    let mut buf = vec![0u16; (len + 1) as usize];
    unsafe { names.GetString(index, &mut buf) }.ok()?;
    let decoded = String::from_utf16_lossy(&buf)
        .trim_matches('\0')
        .trim()
        .to_string();
    (!decoded.is_empty()).then_some(decoded)
}

#[cfg(windows)]
unsafe fn collect_family_styles(
    family: &windows::Win32::Graphics::DirectWrite::IDWriteFontFamily,
    font_count: u32,
    skip_simulated: bool,
    seen_names: &mut std::collections::HashSet<String>,
) -> Vec<SystemFontStyle> {
    let mut styles = Vec::new();
    for f in 0..font_count {
        let Ok(font) = (unsafe { family.GetFont(f) }) else {
            continue;
        };
        if skip_simulated && unsafe { font.GetSimulations() }.0 != 0 {
            continue;
        }
        let Ok(face_names) = (unsafe { font.GetFaceNames() }) else {
            continue;
        };
        let Some(face_name) = (unsafe { read_dwrite_localized_name(&face_names) }) else {
            continue;
        };
        if seen_names.insert(face_name.clone()) {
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
    styles
}

#[tauri::command]
pub fn get_system_font_families() -> Vec<SystemFontFamily> {
    #[cfg(windows)]
    {
        use std::collections::{BTreeMap, HashSet};
        use windows::Win32::Graphics::DirectWrite::{
            DWRITE_FACTORY_TYPE_SHARED, DWriteCreateFactory, IDWriteFactory, IDWriteFontCollection,
        };

        let factory_res: Result<IDWriteFactory, _> =
            unsafe { DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED) };
        if let Ok(factory) = factory_res {
            let mut collection: Option<IDWriteFontCollection> = None;
            if unsafe { factory.GetSystemFontCollection(&mut collection, false) }.is_ok()
                && let Some(collection) = collection
            {
                let count = unsafe { collection.GetFontFamilyCount() };
                let mut family_map: BTreeMap<String, Vec<SystemFontStyle>> = BTreeMap::new();

                for i in 0..count {
                    let Ok(family) = (unsafe { collection.GetFontFamily(i) }) else {
                        continue;
                    };
                    let Ok(names) = (unsafe { family.GetFamilyNames() }) else {
                        continue;
                    };
                    let Some(family_name) = (unsafe { read_dwrite_localized_name(&names) }) else {
                        continue;
                    };

                    if family_name.starts_with('@') {
                        continue;
                    }

                    let font_count = unsafe { family.GetFontCount() };
                    let mut seen_names = HashSet::new();

                    // 1. Pass: genuine non-simulated fonts; 2. Pass: fallback if all faces were simulated
                    let mut styles = unsafe {
                        collect_family_styles(&family, font_count, true, &mut seen_names)
                    };
                    if styles.is_empty() {
                        styles = unsafe {
                            collect_family_styles(&family, font_count, false, &mut seen_names)
                        };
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
                        let a_reg = a.name.eq_ignore_ascii_case("regular")
                            || a.name.eq_ignore_ascii_case("normal");
                        let b_reg = b.name.eq_ignore_ascii_case("regular")
                            || b.name.eq_ignore_ascii_case("normal");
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

        get_fallback_system_font_families()
    }
    #[cfg(not(windows))]
    {
        get_fallback_system_font_families()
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

    #[test]
    fn test_get_system_font_families() {
        let families = get_system_font_families();
        assert!(
            !families.is_empty(),
            "Should return at least one font family"
        );

        let bell_mt = families.iter().find(|f| f.name == "Bell MT");
        if let Some(bell) = bell_mt {
            let style_names: Vec<&str> = bell.styles.iter().map(|s| s.name.as_str()).collect();
            println!("Bell MT styles: {:?}", style_names);
            assert!(
                style_names.contains(&"Regular"),
                "Bell MT should have Regular style"
            );
            assert!(
                style_names.contains(&"Italic"),
                "Bell MT should have Italic style"
            );
            assert!(
                style_names.contains(&"Bold"),
                "Bell MT should have Bold style"
            );
        }

        let arial = families.iter().find(|f| f.name == "Arial");
        if let Some(ar) = arial {
            let style_names: Vec<&str> = ar.styles.iter().map(|s| s.name.as_str()).collect();
            println!("Arial styles: {:?}", style_names);
            assert!(
                style_names.contains(&"Regular"),
                "Arial should have Regular style"
            );
            assert!(
                style_names.contains(&"Bold"),
                "Arial should have Bold style"
            );
        }
    }

    #[test]
    fn test_import_setting_file_copies_dedups_and_renames_collisions() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let app_data = tmp.path().join("app_data");
        let source_dir = tmp.path().join("downloads");
        std::fs::create_dir_all(&app_data).expect("app_data");
        std::fs::create_dir_all(&source_dir).expect("source_dir");

        let sm = SettingsManager::new(app_data.clone());

        let wav1 = source_dir.join("hero.wav");
        std::fs::write(&wav1, b"RIFF_HERO_1").expect("write wav1");

        let exts = vec!["wav".to_string(), "mp3".to_string()];
        let copied_1 =
            import_setting_file_impl(&wav1.to_string_lossy(), "voices", None, Some(&exts), &sm)
                .expect("import wav1");
        assert_eq!(
            std::path::Path::new(&copied_1).parent(),
            Some(crate::ocr::tool_detection::to_clean_abs_path(&app_data.join("voices")).as_path())
        );
        assert_eq!(
            std::fs::read(&copied_1).expect("read copied_1"),
            b"RIFF_HERO_1"
        );

        // Re-importing the exact same file from source or from inside voices/ returns existing path
        let copied_dup =
            import_setting_file_impl(&wav1.to_string_lossy(), "voices", None, Some(&exts), &sm)
                .expect("dedup identical wav1");
        assert_eq!(copied_dup, copied_1);

        let copied_in_place = import_setting_file_impl(&copied_1, "voices", None, Some(&exts), &sm)
            .expect("in-place reuse");
        assert_eq!(copied_in_place, copied_1);

        // Different bytes with the same filename allocates hero_2.wav without overwriting
        let other_dir = tmp.path().join("other");
        std::fs::create_dir_all(&other_dir).expect("other_dir");
        let wav2 = other_dir.join("hero.wav");
        std::fs::write(&wav2, b"RIFF_HERO_DIFFERENT").expect("write wav2");

        let copied_2 =
            import_setting_file_impl(&wav2.to_string_lossy(), "voices", None, Some(&exts), &sm)
                .expect("import wav2 collision");
        assert_ne!(copied_2, copied_1);
        assert!(copied_2.ends_with("hero_2.wav"));
        assert_eq!(
            std::fs::read(&copied_1).expect("read original"),
            b"RIFF_HERO_1"
        );
        assert_eq!(
            std::fs::read(&copied_2).expect("read hero_2"),
            b"RIFF_HERO_DIFFERENT"
        );

        // Disallowed extension fails cleanly
        let bad_txt = source_dir.join("notes.txt");
        std::fs::write(&bad_txt, b"hello").expect("write bad_txt");
        let err =
            import_setting_file_impl(&bad_txt.to_string_lossy(), "voices", None, Some(&exts), &sm)
                .unwrap_err();
        assert!(err.contains("Unsupported file extension"));

        // Model category respects global_models_dir when configured
        let custom_models = tmp.path().join("custom_models");
        let mut s = sm.get();
        s.global_models_dir = custom_models.to_string_lossy().to_string();
        sm.save(s).expect("save custom global_models_dir");

        let onnx = source_dir.join("pp_doclayout_s.onnx");
        std::fs::write(&onnx, b"ONNX_BYTES").expect("write onnx");
        let model_exts = vec!["onnx".to_string()];
        let copied_model = import_setting_file_impl(
            &onnx.to_string_lossy(),
            "model",
            Some("pp_doclayout"),
            Some(&model_exts),
            &sm,
        )
        .expect("import model");
        assert_eq!(
            std::path::Path::new(&copied_model).parent(),
            Some(
                crate::ocr::tool_detection::to_clean_abs_path(&custom_models.join("pp_doclayout"))
                    .as_path()
            )
        );
    }

    #[test]
    fn pack_screen_points_lparam_preserves_signed_coordinates() {
        assert_eq!(pack_screen_points_lparam(0, 0), 0);
        assert_eq!(pack_screen_points_lparam(100, 200), (200 << 16) | 100);
        // Multi-monitor negative offsets wrap as 16-bit two's complement (MAKELPARAM).
        assert_eq!(pack_screen_points_lparam(-10, -20), 0xFFEC_FFF6);
        assert_eq!(pack_screen_points_lparam(-1, 50), (50 << 16) | 0xFFFF);
    }
}
