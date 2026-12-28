use crate::config::SettingsManager;
use crate::ocr::OcrEngineManager;
use crate::ocr::dynamic::{
    DynamicExtensionInfo, get_dynamic_ocr_engines as list_dyn_ocr,
    reload_dynamic_ocr_engines as reload_dyn_ocr, toggle_dynamic_ocr_engine as toggle_dyn_ocr,
};
use crate::screen::{ScreenBounds, capture_region};
use base64::Engine;
use serde::Serialize;
use std::sync::Arc;
use tauri::{Emitter, State};

#[derive(Serialize)]
pub struct OcrResultPayload {
    pub recognized_text: String,
    pub image_base64: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bounds: Option<ScreenBounds>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lines: Option<Vec<crate::ocr::DetectedLine>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color_profile: Option<crate::ocr::TextColorProfile>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub multi_results: Option<Vec<crate::ocr::MultiOcrResult>>,
}

fn select_structured_engine_for_multi(engines: &[String]) -> Option<&str> {
    engines
        .iter()
        .find(|e| {
            matches!(
                crate::ocr::canonicalize_ocr_id(e).as_ref(),
                "one_ocr" | "windows_ocr"
            )
        })
        .or_else(|| {
            engines.iter().find(|e| {
                let canon = crate::ocr::canonicalize_ocr_id(e);
                matches!(
                    canon.as_ref(),
                    "google_free" | "google_vision_ocr" | "pp_ocrv6" | "rapid_ocr" | "ocr_space"
                ) || canon.starts_with("pp_ocrv6:")
            })
        })
        .map(String::as_str)
}

async fn extract_structured_lines_for_multi(
    app_settings: Option<&crate::config::AppSettings>,
    engines: &[String],
    settings: &crate::config::OcrSettings,
    bytes: &[u8],
    lang: &str,
) -> Option<Vec<crate::ocr::DetectedLine>> {
    let struct_eng = select_structured_engine_for_multi(engines)?;
    let (_, provider) =
        OcrEngineManager::build_provider_for_app(app_settings, struct_eng, settings)?;
    provider
        .recognize_structured(bytes, lang)
        .await
        .ok()
        .and_then(|s| {
            if s.lines.is_empty() {
                None
            } else {
                Some(s.lines)
            }
        })
}

async fn process_captured_region_ocr(
    app_settings: Option<&crate::config::AppSettings>,
    bytes: &[u8],
    lang: &str,
    engine: Option<String>,
    multi_engines: Option<Vec<String>>,
    settings: &crate::config::OcrSettings,
) -> Result<OcrResultPayload, String> {
    let image_base64 = base64::engine::general_purpose::STANDARD.encode(bytes);

    let effective_multi = multi_engines.filter(|e| !e.is_empty()).or_else(|| {
        if settings.is_multi_engine && !settings.selected_multi_engines.is_empty() {
            Some(settings.selected_multi_engines.clone())
        } else {
            None
        }
    });

    let mut payload = if let Some(engines) = effective_multi {
        let multi_results =
            OcrEngineManager::run_ocr_multi_for_app(app_settings, &engines, settings, bytes, lang)
                .await;
        let first_success = multi_results
            .iter()
            .find(|r| r.success && !r.text.trim().is_empty())
            .map(|r| r.text.clone())
            .unwrap_or_else(|| {
                multi_results
                    .first()
                    .map(|r| r.text.clone())
                    .unwrap_or_default()
            });
        let color_profile = crate::ocr::color_analysis::analyze_image_colors(bytes);
        let lines =
            extract_structured_lines_for_multi(app_settings, &engines, settings, bytes, lang).await;

        OcrResultPayload {
            recognized_text: first_success,
            image_base64: Some(image_base64),
            bounds: None,
            lines,
            color_profile,
            multi_results: Some(multi_results),
        }
    } else {
        let effective_single = engine.as_deref().filter(|s| !s.is_empty()).or_else(|| {
            (!settings.active_engine.is_empty()).then_some(settings.active_engine.as_str())
        });
        let provider = effective_single.and_then(|engine_id| {
            OcrEngineManager::build_provider_for_app(app_settings, engine_id, settings)
        });

        let (text, lines, color_profile) = if let Some((_name, provider)) = provider {
            let structured = provider.recognize_structured(bytes, lang).await?;
            let lines = if structured.lines.is_empty() {
                None
            } else {
                Some(structured.lines)
            };
            (structured.text, lines, structured.color_profile)
        } else {
            let text =
                OcrEngineManager::run_ocr_for_app(app_settings, settings, bytes, lang).await?;
            let color_profile = crate::ocr::color_analysis::analyze_image_colors(bytes);
            (text, None, color_profile)
        };

        OcrResultPayload {
            recognized_text: text,
            image_base64: Some(image_base64),
            bounds: None,
            lines,
            color_profile,
            multi_results: None,
        }
    };

    payload.recognized_text =
        crate::ocr::clean_ocr_text(&payload.recognized_text, &settings.text_clean);
    Ok(payload)
}

#[tauri::command]
pub fn probe_roi_change(
    x1: i32,
    y1: i32,
    x2: i32,
    y2: i32,
    engine_state: State<'_, std::sync::Mutex<crate::screen::RoiChangeWatchEngine>>,
) -> Result<crate::screen::RoiWatchEvaluation, String> {
    let bounds = normalize_bounds(x1, y1, x2, y2);
    if bounds.width < 2 || bounds.height < 2 {
        return Err("ROI bounds are too small for pixel change detection".to_string());
    }
    let raw_img = crate::screen::capture_region_raw(&bounds)?;
    let now_ms = crate::runtime_utils::unix_timestamp_ms();
    let mut engine = engine_state
        .lock()
        .map_err(|_| "ROI watch engine mutex poisoned".to_string())?;
    Ok(engine.evaluate_rgba(raw_img.as_raw(), raw_img.width(), raw_img.height(), now_ms))
}

#[tauri::command]
pub fn reset_roi_watch_state(
    engine_state: State<'_, std::sync::Mutex<crate::screen::RoiChangeWatchEngine>>,
) -> Result<(), String> {
    let mut engine = engine_state
        .lock()
        .map_err(|_| "ROI watch engine mutex poisoned".to_string())?;
    engine.reset();
    Ok(())
}

#[tauri::command]
pub fn get_foreground_window_info() -> Option<crate::screen::ForegroundWindowInfo> {
    crate::screen::get_foreground_window_info()
}

pub(crate) fn normalize_bounds(x1: i32, y1: i32, x2: i32, y2: i32) -> ScreenBounds {
    ScreenBounds {
        x: x1.min(x2),
        y: y1.min(y2),
        width: (x2 - x1).abs(),
        height: (y2 - y1).abs(),
    }
}

pub(crate) fn save_ocr_area_if_enabled(
    settings_manager: &SettingsManager,
    x1: i32,
    y1: i32,
    x2: i32,
    y2: i32,
) {
    let settings = settings_manager.get();
    if settings.ocr.last_ocr_area_mode == "on" {
        let _ = settings_manager.update(|s| {
            s.ocr.last_ocr_x = x1;
            s.ocr.last_ocr_y = y1;
            s.ocr.last_ocr_x2 = x2;
            s.ocr.last_ocr_y2 = y2;
            s.ocr.last_ocr_area_mode = "saved".to_string();
        });
    }
}

async fn capture_process_and_save_bounds(
    coords: (i32, i32, i32, i32),
    lang: &str,
    engine: Option<String>,
    multi_engines: Option<Vec<String>>,
    settings_manager: &SettingsManager,
    save_area: bool,
) -> Result<OcrResultPayload, String> {
    let (x1, y1, x2, y2) = coords;
    let bytes = capture_region(x1, y1, x2, y2)?;

    if save_area {
        save_ocr_area_if_enabled(settings_manager, x1, y1, x2, y2);
    }

    let settings = settings_manager.get();
    let effective_ocr = OcrEngineManager::effective_ocr_settings(&settings);
    let mut payload = process_captured_region_ocr(
        Some(&settings),
        &bytes,
        lang,
        engine,
        multi_engines,
        &effective_ocr,
    )
    .await?;
    payload.bounds = Some(normalize_bounds(x1, y1, x2, y2));
    Ok(payload)
}

#[tauri::command]
pub async fn start_interactive_snipping(
    lang: String,
    engine: Option<String>,
    multi_engines: Option<Vec<String>>,
    settings_state: State<'_, Arc<SettingsManager>>,
) -> Result<Option<OcrResultPayload>, String> {
    #[cfg(target_os = "macos")]
    {
        let bytes = tokio::task::spawn_blocking(crate::screen::capture_macos_interactive_png)
            .await
            .map_err(|e| e.to_string())??;
        let Some(bytes) = bytes else {
            return Ok(None);
        };
        let settings = settings_state.get();
        let effective_ocr = OcrEngineManager::effective_ocr_settings(&settings);
        let payload = process_captured_region_ocr(
            Some(&settings),
            &bytes,
            &lang,
            engine,
            multi_engines,
            &effective_ocr,
        )
        .await?;
        Ok(Some(payload))
    }

    #[cfg(not(target_os = "macos"))]
    {
        let bounds: Option<ScreenBounds> = tokio::task::spawn_blocking(|| {
            #[cfg(windows)]
            {
                Ok::<Option<ScreenBounds>, String>(crate::screen::run_native_snipping_overlay())
            }
            #[cfg(target_os = "linux")]
            {
                crate::screen::run_linux_region_picker()
            }
            #[cfg(not(any(windows, target_os = "linux")))]
            {
                Ok::<Option<ScreenBounds>, String>(None)
            }
        })
        .await
        .map_err(|e| e.to_string())??;

        let bounds = match bounds {
            Some(b) => b,
            None => return Ok(None),
        };

        let x1 = bounds.x;
        let y1 = bounds.y;
        let x2 = bounds.x + bounds.width;
        let y2 = bounds.y + bounds.height;

        let payload = capture_process_and_save_bounds(
            (x1, y1, x2, y2),
            &lang,
            engine,
            multi_engines,
            &settings_state,
            true,
        )
        .await?;

        Ok(Some(payload))
    }
}

#[tauri::command]
pub async fn ocr_last_saved_area(
    lang: String,
    engine: Option<String>,
    multi_engines: Option<Vec<String>>,
    settings_state: State<'_, Arc<SettingsManager>>,
) -> Result<OcrResultPayload, String> {
    let settings = settings_state.get();
    let x1 = settings.ocr.last_ocr_x;
    let y1 = settings.ocr.last_ocr_y;
    let x2 = settings.ocr.last_ocr_x2;
    let y2 = settings.ocr.last_ocr_y2;

    if x1 == x2 && y1 == y2 {
        return Err("Brak zapisanego obszaru OCR. Wybierz obszar na ekranie.".to_string());
    }

    capture_process_and_save_bounds(
        (x1, y1, x2, y2),
        &lang,
        engine,
        multi_engines,
        &settings_state,
        false,
    )
    .await
}

#[tauri::command]
pub async fn ocr_image_base64(
    image_base64: String,
    lang: String,
    engine: Option<String>,
    settings_state: State<'_, Arc<SettingsManager>>,
) -> Result<String, String> {
    let bytes = super::decode_base64_payload(&image_base64)?;

    let settings = settings_state.get();
    let effective_ocr = OcrEngineManager::effective_ocr_settings(&settings);
    let text = if let Some((_name, provider)) = engine.as_deref().and_then(|id| {
        OcrEngineManager::build_provider_for_app(Some(&settings), id, &effective_ocr)
    }) {
        provider.recognize(&bytes, &lang).await?
    } else {
        OcrEngineManager::run_ocr_for_app(Some(&settings), &effective_ocr, &bytes, &lang).await?
    };

    Ok(crate::ocr::clean_ocr_text(&text, &settings.ocr.text_clean))
}

#[tauri::command]
pub async fn ocr_image_structured(
    image_base64: String,
    lang: String,
    engine: Option<String>,
    settings_state: State<'_, Arc<SettingsManager>>,
) -> Result<OcrResultPayload, String> {
    let bytes = super::decode_base64_payload(&image_base64)?;
    let settings = settings_state.get();
    let effective_ocr = OcrEngineManager::effective_ocr_settings(&settings);
    process_captured_region_ocr(Some(&settings), &bytes, &lang, engine, None, &effective_ocr).await
}

#[tauri::command]
pub async fn clean_text(
    text: String,
    settings: Option<crate::config::TextCleanSettings>,
    settings_state: State<'_, Arc<SettingsManager>>,
) -> Result<String, String> {
    let clean_settings = settings.unwrap_or_else(|| settings_state.get().ocr.text_clean);
    Ok(crate::ocr::clean_ocr_text(&text, &clean_settings))
}

#[tauri::command]
pub async fn ocr_image_multi(
    image_base64: String,
    lang: String,
    engines: Vec<String>,
    settings_state: State<'_, Arc<SettingsManager>>,
) -> Result<Vec<crate::ocr::MultiOcrResult>, String> {
    let bytes = super::decode_base64_payload(&image_base64)?;

    let settings = settings_state.get();
    let effective_ocr = OcrEngineManager::effective_ocr_settings(&settings);
    let results = OcrEngineManager::run_ocr_multi_for_app(
        Some(&settings),
        &engines,
        &effective_ocr,
        &bytes,
        &lang,
    )
    .await;
    Ok(results)
}

#[tauri::command]
pub fn get_dynamic_ocr_engines() -> Vec<DynamicExtensionInfo> {
    list_dyn_ocr()
}

#[tauri::command]
pub fn reload_dynamic_ocr_engines() -> Result<Vec<DynamicExtensionInfo>, String> {
    reload_dyn_ocr()?;
    Ok(list_dyn_ocr())
}

#[tauri::command]
pub fn toggle_dynamic_ocr_engine(id: String, enabled: bool) -> Result<bool, String> {
    toggle_dyn_ocr(&id, enabled)
}

#[tauri::command]
pub async fn open_google_captcha_resolver(
    app: tauri::AppHandle,
    mode: Option<String>,
) -> Result<(), String> {
    let mgr = crate::plugins::get_native_plugin_manager();
    let engine = mgr.create_ocr("captcha_resolver").ok_or_else(|| {
        "Wtyczka 'captcha_resolver.dll' nie została znaleziona w folderze plugins/".to_string()
    })?;

    let mode_str = mode.unwrap_or_else(|| "docs".to_string());
    let cmd = serde_json::json!({
        "action": "open",
        "mode": mode_str,
    })
    .to_string();

    match engine.recognize(
        abi_stable::std_types::RSlice::from_slice(cmd.as_bytes()),
        0,
        0,
    ) {
        abi_stable::std_types::RResult::ROk(_) => {
            let app_handle = app.clone();
            tauri::async_runtime::spawn(async move {
                for _ in 0..600 {
                    tokio::time::sleep(std::time::Duration::from_millis(300)).await;
                    let mgr = crate::plugins::get_native_plugin_manager();
                    if let Some(engine) = mgr.create_ocr("captcha_resolver") {
                        let poll_cmd = serde_json::json!({"action": "poll"}).to_string();
                        if let abi_stable::std_types::RResult::ROk(token_res) = engine.recognize(
                            abi_stable::std_types::RSlice::from_slice(poll_cmd.as_bytes()),
                            0,
                            0,
                        ) {
                            let s = token_res.as_str().trim();
                            if !s.is_empty() {
                                crate::ocr::dynamic::set_captcha_token(s);
                                let _ = app_handle.emit(
                                    "google-captcha-solved",
                                    serde_json::json!({
                                        "solved": true,
                                        "token": s
                                    }),
                                );
                                break;
                            }
                        }
                    } else {
                        break;
                    }
                }
            });
            Ok(())
        }
        abi_stable::std_types::RResult::RErr(err) => Err(err.to_string()),
    }
}

#[tauri::command]
pub async fn close_google_captcha_resolver(_app: tauri::AppHandle) -> Result<(), String> {
    let mgr = crate::plugins::get_native_plugin_manager();
    if let Some(engine) = mgr.create_ocr("captcha_resolver") {
        let cmd = serde_json::json!({"action": "close"}).to_string();
        let _ = engine.recognize(
            abi_stable::std_types::RSlice::from_slice(cmd.as_bytes()),
            0,
            0,
        );
    }
    Ok(())
}

#[tauri::command]
pub fn check_ocr_engines_availability(
    settings: State<'_, Arc<SettingsManager>>,
) -> Result<std::collections::HashMap<String, bool>, String> {
    let current_settings = settings.get();
    let effective_ocr = OcrEngineManager::effective_ocr_settings(&current_settings);
    let mut map = std::collections::HashMap::new();
    let disabled = &current_settings.disabled_plugins;
    let ids = [
        "windows_ocr",
        "one_ocr",
        "google_free",
        "tesseract",
        "rapid_ocr",
        "pp_ocrv6",
        "pp_ocrv6:tiny",
        "pp_ocrv6:small",
        "pp_ocrv6:medium",
        "pp_doclayout",
        "mirage_ocr",
        "baidu",
        "capture2text",
        "google_vision",
    ];
    for id in ids {
        if crate::ocr::is_ocr_engine_disabled(disabled, id) {
            map.insert(id.to_string(), false);
            map.insert(format!("{}_ocr", id), false);
            continue;
        }

        let is_avail = if let Some((_, provider)) =
            OcrEngineManager::build_provider_for_app(Some(&current_settings), id, &effective_ocr)
        {
            provider.is_available()
        } else {
            false
        };
        map.insert(id.to_string(), is_avail);
        map.insert(format!("{}_ocr", id), is_avail);
    }
    let native_mgr = crate::plugins::get_native_plugin_manager();
    for plugin in native_mgr.list_plugins() {
        if plugin.has_ocr {
            if crate::ocr::is_ocr_engine_disabled(disabled, &plugin.id) {
                map.insert(plugin.id.clone(), false);
                map.insert(format!("{}_ocr", plugin.id), false);
            } else {
                let avail = if let Some(existing) = map.get(&plugin.id) {
                    *existing
                } else if let Some((_, provider)) = OcrEngineManager::build_provider_for_app(
                    Some(&current_settings),
                    &plugin.id,
                    &effective_ocr,
                ) {
                    provider.is_available()
                } else {
                    true
                };
                map.entry(plugin.id.clone()).or_insert(avail);
                map.entry(format!("{}_ocr", plugin.id)).or_insert(avail);
            }
        }
    }
    for dyn_p in list_dyn_ocr() {
        let is_disabled = crate::ocr::is_ocr_engine_disabled(disabled, &dyn_p.id);
        map.insert(dyn_p.id, dyn_p.enabled && !is_disabled);
    }
    Ok(map)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::OcrSettings;

    #[tokio::test]
    async fn test_process_captured_region_ocr_multi_resolution() {
        let dummy_png = [
            0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48,
            0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00,
            0x00, 0x1F, 0x15, 0xC4, 0x89, 0x00, 0x00, 0x00, 0x0A, 0x49, 0x44, 0x41, 0x54, 0x78,
            0x9C, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00,
            0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
        ];

        let mut settings = OcrSettings {
            is_multi_engine: false,
            selected_multi_engines: vec![],
            ..Default::default()
        };

        // 1. Explicit multi_engines passed via argument overrides settings.is_multi_engine
        let res = process_captured_region_ocr(
            None,
            &dummy_png,
            "en",
            None,
            Some(vec!["non_existent_engine".to_string()]),
            &settings,
        )
        .await;
        assert!(res.is_ok());
        let payload = res.unwrap();
        assert!(payload.multi_results.is_some());
        assert!(payload.image_base64.is_some());

        // 2. Settings multi_engine used when no explicit engine passed
        settings.is_multi_engine = true;
        settings.selected_multi_engines = vec!["non_existent_engine_2".to_string()];
        let res2 = process_captured_region_ocr(None, &dummy_png, "en", None, None, &settings).await;
        assert!(res2.is_ok());
        let payload2 = res2.unwrap();
        assert!(payload2.multi_results.is_some());
    }

    #[test]
    fn test_normalize_bounds() {
        let b1 = normalize_bounds(10, 20, 110, 220);
        assert_eq!(b1.x, 10);
        assert_eq!(b1.y, 20);
        assert_eq!(b1.width, 100);
        assert_eq!(b1.height, 200);

        let b2 = normalize_bounds(110, 220, 10, 20);
        assert_eq!(b2.x, 10);
        assert_eq!(b2.y, 20);
        assert_eq!(b2.width, 100);
        assert_eq!(b2.height, 200);

        let b3 = normalize_bounds(50, 50, 50, 50);
        assert_eq!(b3.x, 50);
        assert_eq!(b3.y, 50);
        assert_eq!(b3.width, 0);
        assert_eq!(b3.height, 0);
    }

    #[test]
    fn test_save_ocr_area_if_enabled() {
        let temp_dir =
            std::env::temp_dir().join(format!("visiglot_test_ocr_{}", uuid::Uuid::new_v4()));
        let _ = std::fs::create_dir_all(&temp_dir);
        let mgr = SettingsManager::new(temp_dir.clone());

        // When mode is "off", saving area should be ignored
        let _ = mgr.update(|s| {
            s.ocr.last_ocr_area_mode = "off".to_string();
            s.ocr.last_ocr_x = 0;
            s.ocr.last_ocr_y = 0;
            s.ocr.last_ocr_x2 = 0;
            s.ocr.last_ocr_y2 = 0;
        });
        save_ocr_area_if_enabled(&mgr, 10, 20, 30, 40);
        let current = mgr.get();
        assert_eq!(current.ocr.last_ocr_area_mode, "off");
        assert_eq!(current.ocr.last_ocr_x, 0);

        // When mode is "on", saving area should update coords and transition mode to "saved"
        let _ = mgr.update(|s| {
            s.ocr.last_ocr_area_mode = "on".to_string();
        });
        save_ocr_area_if_enabled(&mgr, 15, 25, 35, 45);
        let updated = mgr.get();
        assert_eq!(updated.ocr.last_ocr_area_mode, "saved");
        assert_eq!(updated.ocr.last_ocr_x, 15);
        assert_eq!(updated.ocr.last_ocr_y, 25);
        assert_eq!(updated.ocr.last_ocr_x2, 35);
        assert_eq!(updated.ocr.last_ocr_y2, 45);

        let _ = std::fs::remove_dir_all(&temp_dir);
    }

    #[tokio::test]
    async fn test_extract_structured_lines_and_single_fallback_handle_unknown_engines() {
        let dummy_png = [
            0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48,
            0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00,
            0x00, 0x1F, 0x15, 0xC4, 0x89, 0x00, 0x00, 0x00, 0x0A, 0x49, 0x44, 0x41, 0x54, 0x78,
            0x9C, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00,
            0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
        ];
        let settings = OcrSettings::default();

        // Unknown / unsupported engines yield None rather than panicking
        let none_lines = extract_structured_lines_for_multi(
            None,
            &["tesseract".to_string(), "unknown_ocr".to_string()],
            &settings,
            &dummy_png,
            "en",
        )
        .await;
        assert!(none_lines.is_none());

        // Single-OCR path: unknown explicit engine and empty active_engine both take fallback identically
        let fallback_settings = OcrSettings {
            active_engine: String::new(),
            ..Default::default()
        };
        let res_no_active = process_captured_region_ocr(
            None,
            &dummy_png,
            "en",
            Some("unknown_ocr".to_string()),
            None,
            &fallback_settings,
        )
        .await;
        let res_empty_explicit = process_captured_region_ocr(
            None,
            &dummy_png,
            "en",
            Some(String::new()),
            None,
            &fallback_settings,
        )
        .await;
        assert_eq!(res_no_active.is_ok(), res_empty_explicit.is_ok());
    }

    #[test]
    fn test_select_structured_engine_for_multi_priority_and_variants() {
        assert_eq!(
            select_structured_engine_for_multi(&[
                "google_free".to_string(),
                "pp_ocrv6:small".to_string(),
                "one_ocr".to_string(),
            ]),
            Some("one_ocr")
        );
        assert_eq!(
            select_structured_engine_for_multi(&[
                "tesseract".to_string(),
                "windows_ocr".to_string(),
                "rapid_ocr".to_string(),
            ]),
            Some("windows_ocr")
        );
        assert_eq!(
            select_structured_engine_for_multi(&[
                "tesseract".to_string(),
                "pp_ocrv6:medium".to_string(),
                "ocr_space".to_string(),
            ]),
            Some("pp_ocrv6:medium")
        );
        assert_eq!(
            select_structured_engine_for_multi(&[
                "tesseract".to_string(),
                "plugin:rapid_ocr".to_string(),
            ]),
            Some("plugin:rapid_ocr")
        );
        assert_eq!(
            select_structured_engine_for_multi(&["tesseract".to_string(), "baidu".to_string()]),
            None
        );
        assert_eq!(select_structured_engine_for_multi(&[]), None);
    }
}
