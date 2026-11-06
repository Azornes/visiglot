use crate::config::SettingsManager;
use crate::translation::dynamic::{
    get_dynamic_translators as list_dyn, reload_dynamic_translators as reload_dyn,
    DynamicTranslatorInfo,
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
    let mut settings = settings_state.get().translation;
    if let Some(prov) = provider {
        settings.active_provider = prov;
    }

    TranslationManager::translate(&settings, &text, &from_lang, &to_lang).await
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
    let base_settings = settings_state.get().translation;
    let mut tasks = Vec::new();

    for provider in providers {
        let mut settings = base_settings.clone();
        settings.active_provider = provider.clone();
        let text_clone = text.clone();
        let from_clone = from_lang.clone();
        let to_clone = to_lang.clone();

        tasks.push(tokio::spawn(async move {
            let start = std::time::Instant::now();
            let res = TranslationManager::translate(&settings, &text_clone, &from_clone, &to_clone).await;
            let elapsed = start.elapsed().as_millis() as u64;
            match res {
                Ok(translated) => MultiTranslationResult {
                    provider,
                    success: true,
                    text: translated,
                    error: None,
                    duration_ms: elapsed,
                },
                Err(err) => MultiTranslationResult {
                    provider,
                    success: false,
                    text: String::new(),
                    error: Some(err),
                    duration_ms: elapsed,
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
pub fn get_dynamic_translators() -> Vec<DynamicTranslatorInfo> {
    list_dyn()
}

#[tauri::command]
pub fn reload_dynamic_translators() -> Result<Vec<DynamicTranslatorInfo>, String> {
    reload_dyn()?;
    Ok(list_dyn())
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

#[tauri::command]
pub fn show_game_hud(
    app_handle: tauri::AppHandle,
    text: String,
    x: Option<i32>,
    y: Option<i32>,
    width: Option<u32>,
    height: Option<u32>,
) -> Result<(), String> {
    use tauri::{Emitter, Manager};
    if let Some(hud) = app_handle.get_webview_window("game-hud") {
        let sel_w = width.unwrap_or(280).max(60);
        let sel_h = height.unwrap_or(36).max(24);

        // Window size strictly matches the selected area geometry (like original Python)
        let target_w = sel_w;
        let target_h = sel_h.max(28);

        let _ = hud.set_size(tauri::PhysicalSize::new(target_w, target_h));

        if let (Some(cur_x), Some(cur_y)) = (x, y) {
            // Position directly above the selected text: cur_y - target_h
            // (If at top edge of screen, place directly below: cur_y + sel_h)
            let target_y = if cur_y - (target_h as i32) >= 0 {
                cur_y - (target_h as i32)
            } else {
                cur_y + (sel_h as i32)
            };
            let _ = hud.set_position(tauri::PhysicalPosition::new(cur_x, target_y));
        }

        let _ = hud.set_always_on_top(true);
        let _ = hud.show();
        let _ = hud.emit(
            "game-hud-update",
            serde_json::json!({
                "text": text,
                "width": target_w,
                "height": target_h
            }),
        );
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
pub fn drag_game_hud(app_handle: tauri::AppHandle) -> Result<(), String> {
    use tauri::Manager;
    if let Some(hud) = app_handle.get_webview_window("game-hud") {
        let _ = hud.start_dragging();
    }
    Ok(())
}
