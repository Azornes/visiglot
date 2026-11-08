use crate::config::SettingsManager;
use crate::plugins::get_native_plugin_manager;
use abi_stable::std_types::{RResult, RStr};
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use tauri::State;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GrokWebStatus {
    pub is_running: bool,
    pub is_connected: bool,
    pub is_logged_in: bool,
    pub current_url: String,
    pub browser_path: String,
    pub port: u16,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn launch_grok_web(
    settings_state: State<'_, Arc<SettingsManager>>,
) -> Result<GrokWebStatus, String> {
    let settings = settings_state.get();
    let config_json = serde_json::to_string(&settings.translation).unwrap_or_default();

    tokio::task::spawn_blocking(move || {
        let mgr = get_native_plugin_manager();
        let mut engine = mgr
            .create_translator("grok_web_translator")
            .ok_or_else(|| "Wtyczka 'grok_web_translator.dll' nie została znaleziona w folderze plugins/. Skompiluj lub pobierz wtyczkę Grok Web.".to_string())?;

        let _ = engine.init(RStr::from(config_json.as_str()));
        match engine.translate(RStr::from("launch"), RStr::from("__ACTION__"), RStr::from("")) {
            RResult::ROk(resp) => {
                serde_json::from_str::<GrokWebStatus>(resp.as_str())
                    .map_err(|e| format!("Błąd parsowania statusu Grok Web: {}", e))
            }
            RResult::RErr(err) => Err(err.to_string()),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_grok_web_status(
    settings_state: State<'_, Arc<SettingsManager>>,
) -> Result<GrokWebStatus, String> {
    let settings = settings_state.get();
    let port = if settings.translation.grok_port == 0 {
        9222
    } else {
        settings.translation.grok_port
    };
    let config_json = serde_json::to_string(&settings.translation).unwrap_or_default();

    tokio::task::spawn_blocking(move || {
        let mgr = get_native_plugin_manager();
        let mut engine = match mgr.create_translator("grok_web_translator") {
            Some(e) => e,
            None => {
                return Ok(GrokWebStatus {
                    is_running: false,
                    is_connected: false,
                    is_logged_in: false,
                    current_url: "https://grok.com".to_string(),
                    browser_path: String::new(),
                    port,
                    error: Some("Wtyczka 'grok_web_translator.dll' nie jest zainstalowana w folderze plugins/".to_string()),
                });
            }
        };

        let _ = engine.init(RStr::from(config_json.as_str()));
        match engine.translate(RStr::from("status"), RStr::from("__ACTION__"), RStr::from("")) {
            RResult::ROk(resp) => {
                serde_json::from_str::<GrokWebStatus>(resp.as_str())
                    .map_err(|e| format!("Błąd parsowania statusu Grok Web: {}", e))
            }
            RResult::RErr(err) => Err(err.to_string()),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn test_grok_web_translation(
    text: String,
    to_lang: String,
    settings_state: State<'_, Arc<SettingsManager>>,
) -> Result<String, String> {
    let settings = settings_state.get();
    let config_json = serde_json::to_string(&settings.translation).unwrap_or_default();

    tokio::task::spawn_blocking(move || {
        let mgr = get_native_plugin_manager();
        let mut engine = mgr
            .create_translator("grok_web_translator")
            .ok_or_else(|| "Wtyczka 'grok_web_translator.dll' nie została znaleziona w folderze plugins/".to_string())?;

        let _ = engine.init(RStr::from(config_json.as_str()));
        match engine.translate(RStr::from(text.as_str()), RStr::from("auto"), RStr::from(to_lang.as_str())) {
            RResult::ROk(res) => Ok(res.into_string()),
            RResult::RErr(err) => Err(err.to_string()),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}
