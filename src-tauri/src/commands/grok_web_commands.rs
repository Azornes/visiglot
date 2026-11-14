use crate::config::SettingsManager;
use crate::plugins::get_native_plugin_manager;
use abi_stable::std_types::{RResult, RStr};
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

/// Zwraca domyślny katalog profilu Groka dla Visiglot
pub fn resolve_visiglot_grok_profile() -> PathBuf {
    let base = if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        PathBuf::from(local_app_data).join("visiglot")
    } else {
        std::env::temp_dir().join("visiglot")
    };
    base.join("browser_profiles").join("grok")
}

/// Sprawdza czy na dysku istnieje profil sesji Groka z oryginalnego ocrTranslator3
pub fn detect_python_grok_profile() -> Option<PathBuf> {
    let candidates = [
        r"D:\Programowanie\Projekty\Python\HelpApps\ocrTranslator3\grok_chrome_profile",
        r"..\ocrTranslator3\grok_chrome_profile",
        r"..\HelpApps\ocrTranslator3\grok_chrome_profile",
        r"..\..\Python\HelpApps\ocrTranslator3\grok_chrome_profile",
    ];
    for cand in &candidates {
        let p = PathBuf::from(cand);
        if p.exists() && (p.join("Local State").exists() || p.join("Default").exists()) {
            return Some(p);
        }
    }
    None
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
    Ok(detect_python_grok_profile().map(|p| p.to_string_lossy().to_string()))
}

#[tauri::command]
pub async fn copy_grok_profile_from_source(
    source_path: Option<String>,
) -> Result<String, String> {
    let src = if let Some(sp) = source_path.filter(|s| !s.trim().is_empty()) {
        PathBuf::from(sp)
    } else if let Some(detected) = detect_python_grok_profile() {
        detected
    } else {
        return Err("Nie odnaleziono profilu źródłowego z ocrTranslator3".to_string());
    };

    if !src.exists() {
        return Err(format!("Katalog źródłowy nie istnieje: {}", src.display()));
    }

    let dst = resolve_visiglot_grok_profile();
    tokio::task::spawn_blocking(move || {
        copy_dir_recursive(&src, &dst)
            .map_err(|e| format!("Błąd kopiowania profilu: {}", e))?;
        Ok::<String, String>(dst.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| e.to_string())?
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
                let fallback_dir = if !settings.translation.grok_profile_dir.is_empty() {
                    settings.translation.grok_profile_dir.clone()
                } else {
                    detect_python_grok_profile()
                        .map(|p| p.to_string_lossy().to_string())
                        .unwrap_or_else(|| resolve_visiglot_grok_profile().to_string_lossy().to_string())
                };

                return Ok(GrokWebStatus {
                    is_running: false,
                    is_connected: false,
                    is_logged_in: false,
                    current_url: "https://grok.com".to_string(),
                    browser_path: String::new(),
                    profile_dir: fallback_dir,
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
