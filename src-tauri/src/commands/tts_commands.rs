use crate::audiocpp::AudioCppState;
use crate::config::SettingsManager;
use crate::gemini_api::GeminiApiClient;
use crate::plugins::get_native_plugin_manager;
use crate::python_backend::{PythonBackendState, TtsSynthesisOptions};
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
    options: Option<TtsSynthesisOptions>,
    settings_manager: State<'_, Arc<SettingsManager>>,
    python_backend: State<'_, PythonBackendState>,
    audiocpp_state: State<'_, AudioCppState>,
) -> Result<TtsAudioResult, String> {
    let lang_code = lang.unwrap_or_else(|| "pl".to_string());
    let manager = TtsManager::new(settings_manager.inner().clone())
        .with_runtime_states(
            Some(python_backend.inner().clone()),
            Some(audiocpp_state.inner().clone()),
        );

    manager
        .synthesize_with_options(
            &text,
            &lang_code,
            provider.as_deref(),
            voice.as_deref(),
            speed,
            options,
        )
        .await
}

#[tauri::command]
pub async fn is_tts_plugin_available(plugin_id: String) -> Result<bool, String> {
    let mgr = get_native_plugin_manager();
    let clean = plugin_id.strip_prefix("plugin:").unwrap_or(&plugin_id);
    Ok(mgr.has_tts(clean))
}

#[tauri::command]
pub async fn list_gemini_tts_models(
    api_url: Option<String>,
    api_key: Option<String>,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<Vec<String>, String> {
    let settings = settings_manager.get();
    let resolved_url = api_url
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| settings.tts.gemini_api_url.clone());
    let resolved_key = api_key
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| settings.tts.gemini_api_key.clone());

    let body = GeminiApiClient::new(resolved_url, resolved_key)
        .get_json("v1beta/models", "Gemini model list request failed")
        .await
        .map_err(|e| e.to_string())?;
    let models = body["models"]
        .as_array()
        .ok_or_else(|| "Unexpected Gemini model list response: missing models array".to_string())?;

    let mut names: Vec<String> = models
        .iter()
        .filter_map(|m| {
            m["name"]
                .as_str()
                .or_else(|| m["id"].as_str())
                .or_else(|| m["model"].as_str())
        })
        .map(|n| n.trim_start_matches("models/").to_string())
        .filter(|n| n.to_ascii_lowercase().contains("tts"))
        .collect();
    names.sort();
    names.dedup();
    Ok(names)
}
