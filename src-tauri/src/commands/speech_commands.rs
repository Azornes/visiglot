use crate::config::SettingsManager;
use crate::speech::{ChromeSpeechService, SpeechManager};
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
    let audio_bytes = super::decode_base64_payload(&audio_base64)?;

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
    crate::clipboard_watcher::paste_text_to_focused_window(&app_handle, &text).await
}
