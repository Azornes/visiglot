use crate::config::SettingsManager;
use crate::plugins::get_native_plugin_manager;
use crate::translation::NativePluginTranslator;
use crate::translation::trait_def::TranslationProvider;
use ocr_translator_sdk::{WebSessionStatus, resolve_browser_profile_dir};
use std::sync::Arc;
use tauri::State;

fn build_plugin_config_json(settings: &crate::config::AppSettings, plugin_id: &str) -> String {
    let mut map = match serde_json::to_value(&settings.translation) {
        Ok(serde_json::Value::Object(m)) => m,
        _ => serde_json::Map::new(),
    };
    let overrides = settings.resolve_plugin_config_map(plugin_id, false);
    for (k, v) in overrides {
        map.insert(k, v);
    }
    serde_json::Value::Object(map).to_string()
}

fn build_missing_plugin_status(plugin_id: &str) -> WebSessionStatus {
    let fallback_dir = resolve_browser_profile_dir(plugin_id)
        .to_string_lossy()
        .to_string();

    WebSessionStatus {
        is_running: false,
        is_connected: false,
        is_logged_in: false,
        current_url: String::new(),
        browser_path: String::new(),
        profile_dir: fallback_dir,
        port: 9222,
        error: Some(format!(
            "Wtyczka '{plugin_id}.dll' nie jest zainstalowana w folderze plugins/"
        )),
    }
}

async fn execute_web_translator_action(
    plugin_id: &str,
    action: &str,
    config_json: String,
) -> Result<WebSessionStatus, String> {
    let provider = NativePluginTranslator::new(plugin_id, config_json);
    let resp = provider.translate(action, "__ACTION__", "").await?;
    serde_json::from_str::<WebSessionStatus>(&resp)
        .map_err(|e| format!("Błąd parsowania statusu sesji przeglądarkowej: {}", e))
}

#[tauri::command]
pub async fn launch_web_translator(
    plugin_id: String,
    settings_state: State<'_, Arc<SettingsManager>>,
) -> Result<WebSessionStatus, String> {
    let trimmed = plugin_id.trim();
    if trimmed.is_empty() {
        return Err("Wymagany jest identyfikator wtyczki (plugin_id).".to_string());
    }
    let settings = settings_state.get();
    let config_json = build_plugin_config_json(&settings, trimmed);
    execute_web_translator_action(trimmed, "launch", config_json).await
}

#[tauri::command]
pub async fn get_web_translator_status(
    plugin_id: String,
    settings_state: State<'_, Arc<SettingsManager>>,
) -> Result<WebSessionStatus, String> {
    let trimmed = plugin_id.trim();
    if trimmed.is_empty() {
        return Err("Wymagany jest identyfikator wtyczki (plugin_id).".to_string());
    }
    if !get_native_plugin_manager().has_translator(trimmed) {
        return Ok(build_missing_plugin_status(trimmed));
    }
    let settings = settings_state.get();
    let config_json = build_plugin_config_json(&settings, trimmed);
    execute_web_translator_action(trimmed, "status", config_json).await
}

#[tauri::command]
pub async fn test_web_translator(
    plugin_id: String,
    text: String,
    to_lang: String,
    settings_state: State<'_, Arc<SettingsManager>>,
) -> Result<String, String> {
    let trimmed = plugin_id.trim();
    if trimmed.is_empty() {
        return Err("Wymagany jest identyfikator wtyczki (plugin_id).".to_string());
    }
    let settings = settings_state.get();
    let config_json = build_plugin_config_json(&settings, trimmed);
    let provider = NativePluginTranslator::new(trimmed, config_json);
    provider.translate(&text, "auto", &to_lang).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn build_missing_plugin_status_reports_missing_dll() {
        let status = build_missing_plugin_status("custom_web_plugin");
        assert!(!status.is_running);
        assert!(!status.is_connected);
        assert!(!status.is_logged_in);
        assert_eq!(status.port, 9222);
        assert!(
            status
                .error
                .as_deref()
                .unwrap_or_default()
                .contains("custom_web_plugin.dll")
        );
    }

    #[test]
    fn build_plugin_config_json_merges_plugin_configs_overrides() {
        let mut settings = crate::config::AppSettings::default();
        settings.plugin_configs.insert(
            "demo_web".to_string(),
            serde_json::json!({ "custom_port": 9444 }),
        );
        let merged = build_plugin_config_json(&settings, "demo_web");
        let parsed: serde_json::Value = serde_json::from_str(&merged).unwrap();
        assert_eq!(parsed["custom_port"], 9444);
    }

    #[tokio::test]
    async fn web_translator_provider_reports_missing_plugin_cleanly() {
        let provider = NativePluginTranslator::new("nonexistent_web_plugin_xyz", "{}");
        assert!(!provider.is_available());
        let err = provider.translate("hello", "en", "pl").await.unwrap_err();
        assert!(err.contains("nonexistent_web_plugin_xyz"));
    }
}
