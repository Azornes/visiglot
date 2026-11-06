use crate::config::SettingsManager;
use crate::speech::{ChromeSpeechService, SpeechManager};
use base64::Engine;
use std::sync::Arc;
use tauri::State;

#[tauri::command]
pub async fn start_chrome_speech(
    lang: String,
    chrome_service: State<'_, Arc<ChromeSpeechService>>,
) -> Result<(), String> {
    chrome_service.start_listening(lang)
}

#[tauri::command]
pub async fn stop_chrome_speech(
    chrome_service: State<'_, Arc<ChromeSpeechService>>,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<(), String> {
    let settings = settings_manager.get();
    let mode = settings.speech.chrome_process_mode.as_str();
    chrome_service.stop_listening_with_mode(mode)
}

#[tauri::command]
pub async fn is_chrome_speech_available(
    chrome_service: State<'_, Arc<ChromeSpeechService>>,
) -> Result<bool, String> {
    Ok(chrome_service.is_available())
}

#[tauri::command]
pub async fn transcribe_audio(
    audio_base64: String,
    format: String,
    lang: String,
    provider: Option<String>,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<String, String> {
    let clean_b64 = if let Some(idx) = audio_base64.find(',') {
        &audio_base64[idx + 1..]
    } else {
        &audio_base64
    };

    let audio_bytes = base64::engine::general_purpose::STANDARD
        .decode(clean_b64.trim())
        .map_err(|e| format!("Błąd dekodowania Base64 audio: {}", e))?;

    if audio_bytes.is_empty() {
        return Err("Przesłane dane audio są puste".to_string());
    }

    let manager = SpeechManager::new(settings_manager.inner().clone());
    manager
        .transcribe(&audio_bytes, &format, &lang, provider.as_deref())
        .await
}

#[tauri::command]
pub async fn paste_text_to_active_window(
    text: String,
    app_handle: tauri::AppHandle,
) -> Result<(), String> {
    use tauri_plugin_clipboard_manager::ClipboardExt;
    if text.trim().is_empty() {
        return Ok(());
    }

    app_handle
        .clipboard()
        .write_text(text)
        .map_err(|e| format!("Błąd zapisu do schowka: {}", e))?;

    // Wait 50ms to ensure clipboard buffer is committed by the OS
    tokio::time::sleep(tokio::time::Duration::from_millis(50)).await;

    crate::clipboard_watcher::simulate_ctrl_v().await;
    Ok(())
}
