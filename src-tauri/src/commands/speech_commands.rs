use crate::config::SettingsManager;
use crate::speech::SpeechManager;
use base64::Engine;
use std::sync::Arc;
use tauri::State;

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
