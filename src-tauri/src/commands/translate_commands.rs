use crate::config::SettingsManager;
use crate::translation::dynamic::{
    get_dynamic_translators as list_dyn, reload_dynamic_translators as reload_dyn,
    toggle_dynamic_translator as toggle_dyn, DynamicExtensionInfo,
};
use crate::translation::{get_available_languages, TranslationManager};
use std::sync::Arc;
use tauri::State;

#[tauri::command]
pub async fn translate_text(
    text: String,
    from_lang: String,
    to_lang: String,
    provider: Option<String>,
    settings_state: State<'_, Arc<SettingsManager>>,
) -> Result<String, String> {
    let app_settings = settings_state.get();
    let mut settings = app_settings.translation.clone();
    if let Some(prov) = provider {
        settings.active_provider = prov;
    }

    TranslationManager::translate_for_app(&app_settings, &settings, &text, &from_lang, &to_lang, None)
        .await
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct MultiTranslationResult {
    pub provider: String,
    pub success: bool,
    pub text: String,
    pub error: Option<String>,
    pub duration_ms: u64,
}

#[tauri::command]
pub async fn translate_text_multi(
    text: String,
    from_lang: String,
    to_lang: String,
    providers: Vec<String>,
    settings_state: State<'_, Arc<SettingsManager>>,
) -> Result<Vec<MultiTranslationResult>, String> {
    let app_settings = settings_state.get();
    let base_settings = app_settings.translation.clone();
    let mut tasks = Vec::new();

    for provider in providers {
        let app_clone = app_settings.clone();
        let mut settings = base_settings.clone();
        settings.active_provider = provider.clone();
        let text_clone = text.clone();
        let from_clone = from_lang.clone();
        let to_clone = to_lang.clone();

        tasks.push(tokio::spawn(async move {
            let start = std::time::Instant::now();
            let res = TranslationManager::translate_for_app(
                &app_clone,
                &settings,
                &text_clone,
                &from_clone,
                &to_clone,
                None,
            )
            .await;
            let elapsed = start.elapsed().as_millis() as u64;
            match res {
                Ok(translated) => MultiTranslationResult {
                    provider,
                    success: true,
                    text: translated,
                    error: None,
                    duration_ms: elapsed,
                },
                Err(err) => {
                    let normalized = super::normalize_engine_error(&provider, &err);
                    MultiTranslationResult {
                        provider,
                        success: false,
                        text: String::new(),
                        error: Some(normalized),
                        duration_ms: elapsed,
                    }
                },
            }
        }));
    }

    let mut results = Vec::new();
    for task in tasks {
        if let Ok(res) = task.await {
            results.push(res);
        }
    }

    Ok(results)
}

#[tauri::command]
pub fn get_languages() -> Vec<(&'static str, &'static str)> {
    get_available_languages()
}

#[tauri::command]
pub fn get_dynamic_translators() -> Vec<DynamicExtensionInfo> {
    list_dyn()
}

#[tauri::command]
pub fn reload_dynamic_translators() -> Result<Vec<DynamicExtensionInfo>, String> {
    reload_dyn()?;
    Ok(list_dyn())
}

#[tauri::command]
pub fn toggle_dynamic_translator(id: String, enabled: bool) -> Result<bool, String> {
    toggle_dyn(&id, enabled)
}

#[tauri::command]
pub async fn trigger_selection_translate_now(app_handle: tauri::AppHandle) -> Result<(), String> {
    crate::clipboard_watcher::trigger_selection_translate(&app_handle).await;
    Ok(())
}

#[tauri::command]
pub fn hide_quick_popup(app_handle: tauri::AppHandle) -> Result<(), String> {
    use tauri::Manager;
    if let Some(popup) = app_handle.get_webview_window("quick-popup") {
        let _ = popup.hide();
    }
    Ok(())
}

static LAST_GAME_HUD_PAYLOAD: std::sync::RwLock<Option<serde_json::Value>> = std::sync::RwLock::new(None);

#[tauri::command]
pub fn get_game_hud_state() -> Option<serde_json::Value> {
    LAST_GAME_HUD_PAYLOAD.read().ok().and_then(|guard| guard.clone())
}

#[tauri::command]
pub fn show_game_hud(
    app_handle: tauri::AppHandle,
    text: String,
    x: Option<i32>,
    y: Option<i32>,
    width: Option<u32>,
    height: Option<u32>,
    mode: Option<String>,
    lines: Option<Vec<crate::ocr::DetectedLine>>,
    color_profile: Option<crate::ocr::TextColorProfile>,
) -> Result<(), String> {
    use tauri::{Emitter, Manager};
    let hud_opt = app_handle
        .get_webview_window("game-hud")
        .or_else(|| crate::get_or_create_game_hud(&app_handle).ok());
    if let Some(hud) = hud_opt {
        let sel_w = width.unwrap_or(240).max(40);
        let sel_h = height.unwrap_or(36).max(20);
        let is_inplace = mode.as_deref().unwrap_or("inplace") == "inplace";

        #[cfg(target_os = "windows")]
        {
            let _ = hud.set_background_color(Some(tauri::window::Color(0, 0, 0, 0)));
            let _ = window_vibrancy::clear_acrylic(&hud);
            if is_inplace {
                let _ = window_vibrancy::clear_blur(&hud);
            } else {
                let _ = window_vibrancy::apply_blur(&hud, Some((16, 20, 28, 80)));
            }
        }

        let (target_w, target_h, target_x, target_y) = if is_inplace {
            // In-place mode: window covers the exact bounding box of the recognized text
            let w = sel_w;
            let h = sel_h.max(20);
            let px = x.unwrap_or(100);
            let py = y.unwrap_or(100);
            (w, h, px, py)
        } else {
            // Floating tooltip mode: window floats above the selected area with generous spacing
            let char_count = text.chars().count();
            let est_w = ((char_count as u32 * 14) + 64).max(sel_w).max(180);
            let (w, h) = if est_w <= 850 {
                (est_w, sel_h.max(42))
            } else {
                let w = 720u32;
                let lines_cnt = ((char_count as u32 * 14) / 640 + 1).max(2);
                let h = (lines_cnt * 26 + 22).max(sel_h).max(52);
                (w, h)
            };

            let cur_x = x.unwrap_or(100);
            let cur_y = y.unwrap_or(100);
            let mut px = cur_x + ((sel_w as i32 - w as i32) / 2);
            if px < 10 {
                px = 10;
            }
            let py = if cur_y - (h as i32) - 6 >= 0 {
                cur_y - (h as i32) - 6
            } else {
                cur_y + (sel_h as i32) + 6
            };

            (w, h, px, py)
        };

        let payload = serde_json::json!({
            "text": text,
            "mode": if is_inplace { "inplace" } else { "floating" },
            "width": target_w,
            "height": target_h,
            "originX": x,
            "originY": y,
            "selW": sel_w,
            "selH": sel_h,
            "lines": lines,
            "colorProfile": color_profile,
        });

        if let Ok(mut guard) = LAST_GAME_HUD_PAYLOAD.write() {
            *guard = Some(payload.clone());
        }

        let _ = hud.set_size(tauri::PhysicalSize::new(target_w, target_h));
        let _ = hud.set_position(tauri::PhysicalPosition::new(target_x, target_y));

        let _ = hud.show();
        let _ = hud.set_always_on_top(true);
        let _ = hud.emit("game-hud-update", payload);
    }
    Ok(())
}

#[tauri::command]
pub fn hide_game_hud(app_handle: tauri::AppHandle) -> Result<(), String> {
    use tauri::Manager;
    if let Some(hud) = app_handle.get_webview_window("game-hud") {
        let _ = hud.hide();
    }
    Ok(())
}

#[tauri::command]
pub fn set_game_hud_position(app_handle: tauri::AppHandle, x: i32, y: i32) -> Result<(), String> {
    use tauri::Manager;
    if let Some(hud) = app_handle.get_webview_window("game-hud") {
        let _ = hud.set_position(tauri::PhysicalPosition::new(x, y));
    }
    Ok(())
}

#[tauri::command]
pub fn resize_game_hud(
    app_handle: tauri::AppHandle,
    width: u32,
    height: u32,
    x: Option<i32>,
    y: Option<i32>,
) -> Result<(), String> {
    use tauri::Manager;
    if let Some(hud) = app_handle.get_webview_window("game-hud") {
        let _ = hud.set_size(tauri::PhysicalSize::new(width, height));
        if let (Some(px), Some(py)) = (x, y) {
            let _ = hud.set_position(tauri::PhysicalPosition::new(px, py));
        }
    }
    Ok(())
}

#[tauri::command]
pub fn drag_game_hud(app_handle: tauri::AppHandle) -> Result<(), String> {
    use tauri::Manager;
    if let Some(hud) = app_handle.get_webview_window("game-hud") {
        let _ = hud.start_dragging();
    }
    Ok(())
}

#[tauri::command]
pub fn set_game_hud_click_through(app_handle: tauri::AppHandle, enabled: bool) -> Result<bool, String> {
    use tauri::Manager;
    if let Some(hud) = app_handle.get_webview_window("game-hud") {
        hud.set_ignore_cursor_events(enabled)
            .map_err(|e| e.to_string())?;
        return Ok(enabled);
    }
    Ok(false)
}

