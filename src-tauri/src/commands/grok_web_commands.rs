use crate::config::{SettingsManager, TranslationSettings};
use crate::plugins::{get_native_plugin_manager, run_native_plugin_task};
use abi_stable::std_types::RStr;
use ocr_translator_sdk::{detect_legacy_grok_profile, resolve_browser_profile_dir};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::State;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GrokWebStatus {
    pub is_running: bool,
    pub is_connected: bool,
    pub is_logged_in: bool,
    pub current_url: String,
    pub browser_path: String,
    #[serde(default)]
    pub profile_dir: String,
    pub port: u16,
    pub error: Option<String>,
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(dst)?;
    for entry in std::fs::read_dir(src)? {
        let entry = entry?;
        let ty = entry.file_type()?;
        let dest_path = dst.join(entry.file_name());
        if ty.is_dir() {
            let name = entry.file_name();
            let s = name.to_string_lossy();
            if s == "Crashpad" || s == "component_crx_cache" || s == "GrShaderCache" {
                continue;
            }
            copy_dir_recursive(&entry.path(), &dest_path)?;
        } else {
            let _ = std::fs::copy(entry.path(), dest_path);
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn auto_detect_grok_profile() -> Result<Option<String>, String> {
    Ok(detect_legacy_grok_profile().map(|p| p.to_string_lossy().to_string()))
}

#[tauri::command]
pub async fn copy_grok_profile_from_source(
    source_path: Option<String>,
) -> Result<String, String> {
    let src = if let Some(sp) = source_path.filter(|s| !s.trim().is_empty()) {
        PathBuf::from(sp)
    } else if let Some(detected) = detect_legacy_grok_profile() {
        detected
    } else {
        return Err("Nie odnaleziono profilu źródłowego z ocrTranslator3".to_string());
    };

    if !src.exists() {
        return Err(format!("Katalog źródłowy nie istnieje: {}", src.display()));
    }

    let dst = resolve_browser_profile_dir("grok");
    tokio::task::spawn_blocking(move || {
        copy_dir_recursive(&src, &dst)
            .map_err(|e| format!("Błąd kopiowania profilu: {}", e))?;
        Ok::<String, String>(dst.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

fn build_missing_plugin_status(translation: &TranslationSettings) -> GrokWebStatus {
    let port = if translation.grok_port == 0 {
        9222
    } else {
        translation.grok_port
    };
    let fallback_dir = if !translation.grok_profile_dir.is_empty() {
        translation.grok_profile_dir.clone()
    } else {
        detect_legacy_grok_profile()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_else(|| resolve_browser_profile_dir("grok").to_string_lossy().to_string())
    };

    GrokWebStatus {
        is_running: false,
        is_connected: false,
        is_logged_in: false,
        current_url: "https://grok.com".to_string(),
        browser_path: String::new(),
        profile_dir: fallback_dir,
        port,
        error: Some("Wtyczka 'grok_web_translator.dll' nie jest zainstalowana w folderze plugins/".to_string()),
    }
}

async fn execute_grok_web_call(
    config_json: String,
    text: String,
    from_lang: String,
    to_lang: String,
) -> Result<String, String> {
    run_native_plugin_task(
        "grok_web_translator".to_string(),
        config_json,
        "Nie znaleziono wtyczki Grok Web (grok_web_translator.dll)",
        "Błąd zadania wtyczki Grok Web",
        |mgr, id| mgr.create_translator(id),
        |engine, cfg| engine.init(cfg),
        move |engine| {
            Ok(engine.translate(
                RStr::from(text.as_str()),
                RStr::from(from_lang.as_str()),
                RStr::from(to_lang.as_str()),
            ))
        },
    )
    .await
}

async fn execute_grok_web_status_action(
    action: &str,
    config_json: String,
) -> Result<GrokWebStatus, String> {
    let resp = execute_grok_web_call(
        config_json,
        action.to_string(),
        "__ACTION__".to_string(),
        String::new(),
    )
    .await?;
    serde_json::from_str::<GrokWebStatus>(&resp)
        .map_err(|e| format!("Błąd parsowania statusu Grok Web: {}", e))
}

#[tauri::command]
pub async fn launch_grok_web(
    settings_state: State<'_, Arc<SettingsManager>>,
) -> Result<GrokWebStatus, String> {
    let settings = settings_state.get();
    let config_json = serde_json::to_string(&settings.translation).unwrap_or_default();
    execute_grok_web_status_action("launch", config_json).await
}

#[tauri::command]
pub async fn get_grok_web_status(
    settings_state: State<'_, Arc<SettingsManager>>,
) -> Result<GrokWebStatus, String> {
    let settings = settings_state.get();
    if !get_native_plugin_manager().has_translator("grok_web_translator") {
        return Ok(build_missing_plugin_status(&settings.translation));
    }
    let config_json = serde_json::to_string(&settings.translation).unwrap_or_default();
    execute_grok_web_status_action("status", config_json).await
}

#[tauri::command]
pub async fn test_grok_web_translation(
    text: String,
    to_lang: String,
    settings_state: State<'_, Arc<SettingsManager>>,
) -> Result<String, String> {
    let settings = settings_state.get();
    let config_json = serde_json::to_string(&settings.translation).unwrap_or_default();
    execute_grok_web_call(config_json, text, "auto".to_string(), to_lang).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn build_missing_plugin_status_uses_default_port_and_custom_profile() {
        let mut ts = TranslationSettings::default();
        ts.grok_port = 0;
        ts.grok_profile_dir = "C:\\profiles\\custom_grok".to_string();

        let status = build_missing_plugin_status(&ts);
        assert!(!status.is_running);
        assert!(!status.is_connected);
        assert!(!status.is_logged_in);
        assert_eq!(status.port, 9222);
        assert_eq!(status.profile_dir, "C:\\profiles\\custom_grok");
        assert!(status.error.as_deref().unwrap_or_default().contains("grok_web_translator.dll"));

        ts.grok_port = 9333;
        let custom_port_status = build_missing_plugin_status(&ts);
        assert_eq!(custom_port_status.port, 9333);
    }

    #[test]
    fn grok_web_status_deserializes_valid_payload() {
        let json = r#"{
            "is_running": true,
            "is_connected": true,
            "is_logged_in": false,
            "current_url": "https://grok.com",
            "browser_path": "C:\\Program Files\\Chrome\\chrome.exe",
            "profile_dir": "C:\\Users\\test\\grok",
            "port": 9222,
            "error": "Zaloguj się"
        }"#;
        let parsed: GrokWebStatus = serde_json::from_str(json).expect("valid GrokWebStatus JSON");
        assert!(parsed.is_running);
        assert!(parsed.is_connected);
        assert!(!parsed.is_logged_in);
        assert_eq!(parsed.port, 9222);
        assert_eq!(parsed.error.as_deref(), Some("Zaloguj się"));
    }

    #[test]
    fn grok_web_status_rejects_invalid_payload() {
        let res = serde_json::from_str::<GrokWebStatus>("not-json");
        assert!(res.is_err());
    }
}
