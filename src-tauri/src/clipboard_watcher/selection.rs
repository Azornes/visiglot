//! Selection capture, paste-back, and pop-up translation triggers.

use crate::config::SettingsManager;
use super::input_sim::{get_cursor_pos, simulate_ctrl_c};
#[cfg(windows)]
use super::input_sim::{simulate_ctrl_v, wait_for_modifiers_release};
use super::ClipboardWatcher;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_clipboard_manager::ClipboardExt;

/// Przechwytuje bieżące zaznaczenie tekstu użytkownika: zwalnia klawisze modyfikatorów,
/// symuluje Ctrl+C i oczekuje do 350 ms na zaktualizowanie bufora schowka przez system operacyjny.
pub async fn capture_selected_text(app_handle: &AppHandle) -> Option<String> {
    #[cfg(windows)]
    let initial_seq = unsafe { windows::Win32::System::DataExchange::GetClipboardSequenceNumber() };

    // 1. Wait briefly for modifier release and then simulate Ctrl+C
    #[cfg(windows)]
    {
        wait_for_modifiers_release().await;
        simulate_ctrl_c().await;
    }
    #[cfg(not(windows))]
    {
        simulate_ctrl_c().await;
    }

    // 2. Wait up to 350ms for clipboard sequence number to change and text to appear
    let deadline = tokio::time::Instant::now() + tokio::time::Duration::from_millis(350);

    while tokio::time::Instant::now() < deadline {
        tokio::time::sleep(tokio::time::Duration::from_millis(25)).await;

        #[cfg(windows)]
        let current_seq = unsafe { windows::Win32::System::DataExchange::GetClipboardSequenceNumber() };
        #[cfg(windows)]
        let changed = current_seq != initial_seq;
        #[cfg(not(windows))]
        let changed = true;

        if changed {
            if let Ok(t) = app_handle.clipboard().read_text() {
                let trimmed = t.trim();
                if !trimmed.is_empty() {
                    return Some(trimmed.to_string());
                }
            }
        }
    }

    None
}

/// Zapisuje tekst do schowka systemowego, czeka 50ms na zatwierdzenie bufora przez OS
/// i symuluje skrót Ctrl+V w aktywnym oknie docelowym.
pub async fn paste_text_to_focused_window(
    app_handle: &AppHandle,
    text: &str,
) -> Result<(), String> {
    if text.trim().is_empty() {
        return Ok(());
    }

    // Suppress watcher from capturing Visiglot's own text write
    if let Some(watcher) = app_handle.try_state::<Arc<ClipboardWatcher>>() {
        watcher.set_last_text(text);
    }

    app_handle
        .clipboard()
        .write_text(text.to_string())
        .map_err(|e| format!("Błąd zapisu do schowka: {}", e))?;

    // Short sleep to ensure OS clipboard commitment
    tokio::time::sleep(tokio::time::Duration::from_millis(50)).await;

    #[cfg(windows)]
    simulate_ctrl_v().await;

    Ok(())
}

pub async fn trigger_selection_translate(app_handle: &AppHandle) {
    let captured_text = capture_selected_text(app_handle).await;

    // 3. Get cursor position
    let (cx, cy) = get_cursor_pos();

    // 4. Show popup with either captured text or informative guidance
    let payload = match captured_text {
        Some(text) => serde_json::json!({
            "text": text,
            "error": null
        }),
        None => serde_json::json!({
            "text": "",
            "error": "Nie wykryto zaznaczonego tekstu. Zaznacz fragment tekstu kursorem myszy i wciśnij ponownie skrót tłumaczenia (Ctrl+Alt+T)."
        }),
    };

    // 5. If quick-popup window exists (or can be created), position and show it
    let popup_opt = app_handle
        .get_webview_window("quick-popup")
        .or_else(|| crate::get_or_create_quick_popup(app_handle).ok());
    if let Some(popup) = popup_opt {
        let _ = popup.set_position(tauri::PhysicalPosition::new(cx + 10, cy + 10));
        let _ = popup.show();
        let _ = popup.set_focus();
        let _ = popup.emit("quick-translate-request", payload);
    } else {
        // Fallback: emit global event to main window
        let _ = app_handle.emit("quick-translate-request", payload);
    }
}

pub async fn trigger_selection_replace(app_handle: &AppHandle) {
    let text = match capture_selected_text(app_handle).await {
        Some(t) => t,
        None => {
            log::warn!("[SelectionReplace] No text selection detected or Ctrl+C didn't update clipboard.");
            return;
        }
    };

    let settings_manager = match app_handle.try_state::<Arc<SettingsManager>>() {
        Some(sm) => sm,
        None => return,
    };
    let settings = settings_manager.get();
    let trans_settings = settings.translation.clone();
    let from_lang = trans_settings.source_language.clone();
    let to_lang = trans_settings.target_language.clone();

    // 3. Translate the captured text
    match crate::translation::TranslationManager::translate_for_app(
        &settings,
        &trans_settings,
        &text,
        &from_lang,
        &to_lang,
        None,
    )
    .await
    {
        Ok(translated) if !translated.trim().is_empty() => {
            log::info!(
                "[SelectionReplace] Translated {} chars -> replacing selection via Ctrl+V",
                text.len()
            );

            if let Err(e) = paste_text_to_focused_window(app_handle, &translated).await {
                log::error!("[SelectionReplace] Failed to paste translated text: {}", e);
                return;
            }

            // Emit event so UI can play a chime or log history
            let _ = app_handle.emit(
                "selection-replaced",
                serde_json::json!({
                    "original": text,
                    "translated": translated,
                    "provider": trans_settings.active_provider,
                    "sourceLang": from_lang,
                    "targetLang": to_lang
                }),
            );
        }
        Ok(_) => {
            log::warn!("[SelectionReplace] Translation returned empty string.");
        }
        Err(e) => {
            log::error!("[SelectionReplace] Translation failed: {}", e);
        }
    }
}
