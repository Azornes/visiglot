use crate::config::SettingsManager;
use crate::plugins::get_native_plugin_manager;
use crate::tts::{TtsAudioResult, TtsManager};
use std::sync::Arc;
use tauri::State;

#[tauri::command]
pub async fn synthesize_speech(
    text: String,
    lang: Option<String>,
    provider: Option<String>,
    voice: Option<String>,
    speed: Option<f32>,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<TtsAudioResult, String> {
    let lang_code = lang.unwrap_or_else(|| "pl".to_string());
    let manager = TtsManager::new(settings_manager.inner().clone());

    manager
        .synthesize(
            &text,
            &lang_code,
            provider.as_deref(),
            voice.as_deref(),
            speed,
        )
        .await
}

#[tauri::command]
pub async fn is_tts_plugin_available(plugin_id: String) -> Result<bool, String> {
    let mgr = get_native_plugin_manager();
    let clean = plugin_id.strip_prefix("plugin:").unwrap_or(&plugin_id);
    Ok(mgr.has_tts(clean))
}
