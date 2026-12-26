use serde::{Deserialize, Serialize};
use tauri::AppHandle;
use tauri_plugin_updater::UpdaterExt;

const DEFAULT_UPDATER_ENDPOINT: &str =
    "https://github.com/Azornes/visiglot/releases/latest/download/latest.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppUpdateInfo {
    /// One of `"unconfigured"`, `"up_to_date"`, `"available"`.
    pub status: String,
    pub current_version: String,
    pub latest_version: Option<String>,
    pub release_notes: Option<String>,
    pub date: Option<String>,
    pub endpoint: String,
}

fn resolve_updater_pubkey() -> Option<String> {
    let env_key = std::env::var("VISIGLOT_UPDATER_PUBKEY").ok();
    let compiled_key = option_env!("VISIGLOT_UPDATER_PUBKEY").map(str::to_string);
    env_key
        .or(compiled_key)
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn resolve_updater_endpoint() -> String {
    std::env::var("VISIGLOT_UPDATER_ENDPOINT")
        .ok()
        .or_else(|| option_env!("VISIGLOT_UPDATER_ENDPOINT").map(str::to_string))
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| DEFAULT_UPDATER_ENDPOINT.to_string())
}

fn build_updater(
    app: &AppHandle,
    endpoint: &str,
    pubkey: &str,
) -> Result<tauri_plugin_updater::Updater, String> {
    let parsed_url: reqwest::Url = endpoint
        .parse()
        .map_err(|e| format!("Nieprawidłowy adres endpointu aktualizacji '{endpoint}': {e}"))?;
    app.updater_builder()
        .endpoints(vec![parsed_url])
        .map_err(|e| format!("Błąd konfiguracji endpointu aktualizacji: {e}"))?
        .pubkey(pubkey)
        .build()
        .map_err(|e| format!("Błąd inicjalizacji updatera: {e}"))
}

#[tauri::command]
pub async fn check_app_update(app_handle: AppHandle) -> Result<AppUpdateInfo, String> {
    let current_version = app_handle.package_info().version.to_string();
    let endpoint = resolve_updater_endpoint();
    let Some(pubkey) = resolve_updater_pubkey() else {
        return Ok(AppUpdateInfo {
            status: "unconfigured".to_string(),
            current_version,
            latest_version: None,
            release_notes: None,
            date: None,
            endpoint,
        });
    };

    let updater = build_updater(&app_handle, &endpoint, &pubkey)?;
    match updater
        .check()
        .await
        .map_err(|e| format!("Nie udało się sprawdzić aktualizacji: {e}"))?
    {
        Some(update) => Ok(AppUpdateInfo {
            status: "available".to_string(),
            current_version,
            latest_version: Some(update.version.clone()),
            release_notes: update.body.clone(),
            date: update.date.map(|d| d.to_string()),
            endpoint,
        }),
        None => {
            let latest_version = Some(current_version.clone());
            Ok(AppUpdateInfo {
                status: "up_to_date".to_string(),
                current_version,
                latest_version,
                release_notes: None,
                date: None,
                endpoint,
            })
        }
    }
}

#[tauri::command]
pub async fn install_app_update(app_handle: AppHandle) -> Result<bool, String> {
    let endpoint = resolve_updater_endpoint();
    let Some(pubkey) = resolve_updater_pubkey() else {
        return Err(
            "Auto-updater nie ma skonfigurowanego klucza publicznego (VISIGLOT_UPDATER_PUBKEY)."
                .to_string(),
        );
    };

    let updater = build_updater(&app_handle, &endpoint, &pubkey)?;
    let Some(update) = updater
        .check()
        .await
        .map_err(|e| format!("Nie udało się sprawdzić aktualizacji: {e}"))?
    else {
        return Ok(false);
    };

    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|e| format!("Nie udało się pobrać lub zainstalować aktualizacji: {e}"))?;
    app_handle.restart();
}
