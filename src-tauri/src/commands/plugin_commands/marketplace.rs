use super::install::{install_plugin_file, InstallPluginResponse};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginUpdateInfo {
    pub id: String,
    pub name: String,
    pub current_version: String,
    pub new_version: String,
    pub manifest_uri: String,
    pub changelog: Option<String>,
}

pub fn compare_semver(v1: &str, v2: &str) -> std::cmp::Ordering {
    let parse_nums = |v: &str| {
        v.split('.')
            .filter_map(|s| {
                s.chars()
                    .take_while(|c| c.is_ascii_digit())
                    .collect::<String>()
                    .parse::<u32>()
                    .ok()
            })
            .collect::<Vec<_>>()
    };
    let n1 = parse_nums(v1);
    let n2 = parse_nums(v2);
    n1.cmp(&n2)
}

#[tauri::command]
pub async fn check_plugin_updates() -> Result<Vec<PluginUpdateInfo>, String> {
    let mut all_extensions = crate::translation::dynamic::get_manager().list();
    all_extensions.extend(crate::ocr::dynamic::get_dynamic_ocr_engines());

    let client = reqwest::Client::builder()
        .user_agent("Visiglot-Plugin-Updater/1.0")
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| format!("Błąd klienta HTTP: {}", e))?;

    let mut updates = Vec::new();

    for ext in all_extensions {
        if let Some(uri) = &ext.manifest_uri {
            let clean_uri = uri.trim();
            if !clean_uri.starts_with("http://") && !clean_uri.starts_with("https://") {
                continue;
            }
            if let Ok(resp) = client.get(clean_uri).send().await {
                if resp.status().is_success() {
                    if let Ok(remote_val) = resp.json::<serde_json::Value>().await {
                        if let Some(remote_ver) =
                            remote_val.get("version").and_then(|v| v.as_str())
                        {
                            if compare_semver(remote_ver, &ext.version)
                                == std::cmp::Ordering::Greater
                            {
                                updates.push(PluginUpdateInfo {
                                    id: ext.id.clone(),
                                    name: ext.name.clone(),
                                    current_version: ext.version.clone(),
                                    new_version: remote_ver.to_string(),
                                    manifest_uri: clean_uri.to_string(),
                                    changelog: remote_val
                                        .get("description")
                                        .and_then(|v| v.as_str())
                                        .map(ToString::to_string),
                                });
                            }
                        }
                    }
                }
            }
        }
    }

    Ok(updates)
}

#[tauri::command]
pub async fn update_plugin_from_manifest(
    manifest_uri: String,
) -> Result<InstallPluginResponse, String> {
    let client = reqwest::Client::builder()
        .user_agent("Visiglot-Plugin-Updater/1.0")
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| format!("Błąd klienta HTTP: {}", e))?;

    let resp = client
        .get(&manifest_uri)
        .send()
        .await
        .map_err(|e| format!("Błąd pobierania manifestu aktualizacji: {}", e))?;

    if !resp.status().is_success() {
        return Err(format!("Serwer zwrócił kod HTTP {}", resp.status()));
    }

    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Błąd odczytu danych manifestu: {}", e))?
        .to_vec();

    install_plugin_file("update_manifest.json".to_string(), Some(bytes), None).await
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketplacePluginItem {
    pub id: String,
    pub name: String,
    pub version: String,
    pub author: Option<String>,
    pub category: String,
    pub description: String,
    pub manifest_uri: String,
    pub icon_url: Option<String>,
    pub is_installed: bool,
    pub installed_version: Option<String>,
    pub update_available: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketplaceIndexResponse {
    pub name: String,
    pub url: String,
    pub plugins: Vec<MarketplacePluginItem>,
}

#[tauri::command]
pub async fn fetch_marketplace_plugins(
    custom_url: Option<String>,
) -> Result<MarketplaceIndexResponse, String> {
    let target_url = custom_url
        .filter(|u| !u.trim().is_empty())
        .unwrap_or_else(|| {
            "https://raw.githubusercontent.com/visiglot/community-plugins/main/marketplace.json"
                .to_string()
        });

    let client = reqwest::Client::builder()
        .user_agent("Visiglot-Marketplace/1.0")
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| format!("Błąd klienta HTTP: {}", e))?;

    let mut remote_plugins_raw: Vec<serde_json::Value> = Vec::new();
    let mut catalog_name = "Katalog Społeczności Visiglot".to_string();

    if let Ok(resp) = client.get(&target_url).send().await {
        if resp.status().is_success() {
            if let Ok(val) = resp.json::<serde_json::Value>().await {
                if let Some(n) = val.get("name").and_then(|v| v.as_str()) {
                    catalog_name = n.to_string();
                }
                if let Some(arr) = val.get("plugins").and_then(|v| v.as_array()) {
                    remote_plugins_raw = arr.clone();
                }
            }
        }
    }

    let installed_translators = crate::translation::dynamic::get_manager().list();
    let installed_ocr = crate::ocr::dynamic::get_dynamic_ocr_engines();

    let mut plugin_items = Vec::new();
    for p in remote_plugins_raw {
        let id = p
            .get("id")
            .and_then(|v| v.as_str())
            .unwrap_or_default()
            .to_string();
        if id.is_empty() {
            continue;
        }
        let name = p
            .get("name")
            .and_then(|v| v.as_str())
            .unwrap_or(&id)
            .to_string();
        let version = p
            .get("version")
            .and_then(|v| v.as_str())
            .unwrap_or("1.0.0")
            .to_string();
        let author = p
            .get("author")
            .and_then(|v| v.as_str())
            .map(ToString::to_string);
        let category = p
            .get("category")
            .and_then(|v| v.as_str())
            .unwrap_or("translator")
            .to_string();
        let description = p
            .get("description")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let manifest_uri = p
            .get("manifestUri")
            .or_else(|| p.get("manifest_uri"))
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let icon_url = p
            .get("iconUrl")
            .or_else(|| p.get("icon_url"))
            .and_then(|v| v.as_str())
            .map(ToString::to_string);

        let installed_ext = if category == "ocr" {
            installed_ocr.iter().find(|e| e.id == id)
        } else {
            installed_translators.iter().find(|e| e.id == id)
        };

        let is_installed = installed_ext.is_some();
        let installed_version = installed_ext.map(|e| e.version.clone());
        let update_available = if let Some(ref inst_ver) = installed_version {
            compare_semver(&version, inst_ver) == std::cmp::Ordering::Greater
        } else {
            false
        };

        plugin_items.push(MarketplacePluginItem {
            id,
            name,
            version,
            author,
            category,
            description,
            manifest_uri,
            icon_url,
            is_installed,
            installed_version,
            update_available,
        });
    }

    Ok(MarketplaceIndexResponse {
        name: catalog_name,
        url: target_url,
        plugins: plugin_items,
    })
}

#[tauri::command]
pub async fn export_plugin_bundle(
    plugin_id: String,
    category: Option<String>,
) -> Result<String, String> {
    let clean_id = plugin_id.replace("dynamic:", "").trim().to_string();
    if clean_id.is_empty() {
        return Err("Brak identyfikatora wtyczki do wyeksportowania".to_string());
    }

    let is_ocr = category.as_deref().map(|c| c == "ocr").unwrap_or(false)
        || clean_id.contains("ocr");
    let subfolder = if is_ocr { "ocr" } else { "translators" };

    let proj_dir = crate::dynamic_extensions::project_extensions_dir(subfolder);
    let def_dir = crate::dynamic_extensions::default_extensions_dir(subfolder);

    let mut plugin_dir = None;
    if let Some(p) = proj_dir {
        let candidate = p.join(&clean_id);
        if candidate.exists() {
            plugin_dir = Some(candidate);
        }
    }
    if plugin_dir.is_none() {
        let candidate = def_dir.join(&clean_id);
        if candidate.exists() {
            plugin_dir = Some(candidate);
        }
    }

    let dir = plugin_dir.ok_or_else(|| {
        format!(
            "Nie znaleziono katalogu dynamicznej wtyczki: {} w extensions/{}",
            clean_id, subfolder
        )
    })?;

    let manifest_path = dir.join("manifest.json");
    if !manifest_path.exists() {
        return Err(format!("Wtyczka nie zawiera pliku manifest.json w {:?}", dir));
    }

    let manifest_content = std::fs::read_to_string(&manifest_path)
        .map_err(|e| format!("Błąd odczytu manifest.json: {}", e))?;
    let mut manifest_val: serde_json::Value = serde_json::from_str(&manifest_content)
        .map_err(|e| format!("Nieprawidłowa struktura manifest.json: {}", e))?;

    let entrypoint_name = manifest_val
        .get("entrypoint")
        .and_then(|v| v.as_str())
        .unwrap_or("index.js");
    let entrypoint_path = dir.join(entrypoint_name);

    if !entrypoint_path.exists() {
        return Err(format!(
            "Nie znaleziono pliku skryptu wejściowego: {:?}",
            entrypoint_path
        ));
    }

    let script_content = std::fs::read_to_string(&entrypoint_path)
        .map_err(|e| format!("Błąd odczytu pliku skryptu {}: {}", entrypoint_name, e))?;

    if let Some(obj) = manifest_val.as_object_mut() {
        obj.insert(
            "payload".to_string(),
            serde_json::Value::String(script_content),
        );
    } else {
        return Err("Plik manifest.json nie jest obiektem JSON".to_string());
    }

    serde_json::to_string_pretty(&manifest_val)
        .map_err(|e| format!("Błąd serializacji pakietu wtyczki: {}", e))
}
