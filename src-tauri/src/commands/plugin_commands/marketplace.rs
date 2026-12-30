use super::install::{InstallPluginResponse, install_plugin_file};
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

fn parse_semver(raw: &str) -> (Vec<u32>, Option<Vec<&str>>) {
    let trimmed = raw.trim();
    let stripped = trimmed
        .strip_prefix('v')
        .or_else(|| trimmed.strip_prefix('V'))
        .unwrap_or(trimmed);
    let no_build = stripped.split('+').next().unwrap_or(stripped);
    let (core_part, pre_part) = match no_build.split_once('-') {
        Some((c, p)) if !p.is_empty() => (c, Some(p.split('.').collect::<Vec<_>>())),
        Some((c, _)) => (c, None),
        None => (no_build, None),
    };
    let core = core_part
        .split('.')
        .map(|s| {
            s.chars()
                .take_while(|c| c.is_ascii_digit())
                .collect::<String>()
                .parse::<u32>()
                .unwrap_or(0)
        })
        .collect::<Vec<_>>();
    (core, pre_part)
}

pub fn compare_semver(v1: &str, v2: &str) -> std::cmp::Ordering {
    let (n1, pre1) = parse_semver(v1);
    let (n2, pre2) = parse_semver(v2);
    let max_len = n1.len().max(n2.len());
    for i in 0..max_len {
        let a = n1.get(i).copied().unwrap_or(0);
        let b = n2.get(i).copied().unwrap_or(0);
        let ord = a.cmp(&b);
        if ord != std::cmp::Ordering::Equal {
            return ord;
        }
    }
    match (pre1, pre2) {
        (None, None) => std::cmp::Ordering::Equal,
        (Some(_), None) => std::cmp::Ordering::Less,
        (None, Some(_)) => std::cmp::Ordering::Greater,
        (Some(p1), Some(p2)) => {
            for (a, b) in p1.iter().zip(p2.iter()) {
                let ord = match (a.parse::<u32>(), b.parse::<u32>()) {
                    (Ok(na), Ok(nb)) => na.cmp(&nb),
                    (Ok(_), Err(_)) => std::cmp::Ordering::Less,
                    (Err(_), Ok(_)) => std::cmp::Ordering::Greater,
                    (Err(_), Err(_)) => a.cmp(b),
                };
                if ord != std::cmp::Ordering::Equal {
                    return ord;
                }
            }
            p1.len().cmp(&p2.len())
        }
    }
}

#[tauri::command]
pub async fn check_plugin_updates() -> Result<Vec<PluginUpdateInfo>, String> {
    let mut all_extensions = crate::translation::dynamic::get_manager().list();
    all_extensions.extend(crate::ocr::dynamic::get_dynamic_ocr_engines());

    let client = super::build_plugin_http_client("Visiglot-Plugin-Updater/1.0", Some(10))?;

    let mut updates = Vec::new();

    for ext in all_extensions {
        if let Some(uri) = &ext.manifest_uri {
            let clean_uri = uri.trim();
            if !clean_uri.starts_with("http://") && !clean_uri.starts_with("https://") {
                continue;
            }
            if let Ok(resp) = client.get(clean_uri).send().await
                && resp.status().is_success()
                && let Ok(remote_val) = resp.json::<serde_json::Value>().await
                && let Some(remote_ver) = remote_val.get("version").and_then(|v| v.as_str())
                && compare_semver(remote_ver, &ext.version) == std::cmp::Ordering::Greater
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

    Ok(updates)
}

#[tauri::command]
pub async fn update_plugin_from_manifest(
    manifest_uri: String,
) -> Result<InstallPluginResponse, String> {
    let clean_uri = super::validate_http_plugin_url(&manifest_uri)?;
    let bytes = super::fetch_plugin_bytes_from_url(
        clean_uri,
        "Visiglot-Plugin-Updater/1.0",
        Some(15),
        "Błąd pobierania manifestu aktualizacji: ",
        "Serwer zwrócił kod HTTP ",
    )
    .await?;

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
            "https://raw.githubusercontent.com/Azornes/visiglot-community-plugins/main/marketplace.json"
                .to_string()
        });

    let client = super::build_plugin_http_client("Visiglot-Marketplace/1.0", Some(10))?;

    let mut remote_plugins_raw: Vec<serde_json::Value> = Vec::new();
    let mut catalog_name = "Katalog Społeczności Visiglot".to_string();

    if let Ok(resp) = client.get(&target_url).send().await
        && resp.status().is_success()
        && let Ok(val) = resp.json::<serde_json::Value>().await
    {
        if let Some(n) = val.get("name").and_then(|v| v.as_str()) {
            catalog_name = n.to_string();
        }
        if let Some(arr) = val.get("plugins").and_then(|v| v.as_array()) {
            remote_plugins_raw = arr.clone();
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

fn validate_export_plugin_id(raw: &str) -> Result<String, String> {
    let clean = raw
        .trim()
        .strip_prefix("dynamic:")
        .unwrap_or_else(|| raw.trim())
        .trim();
    if clean.is_empty() {
        return Err("Brak identyfikatora wtyczki do wyeksportowania".to_string());
    }
    if clean.contains("..")
        || clean.contains('/')
        || clean.contains('\\')
        || !clean
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Err(format!("Nieprawidłowy identyfikator wtyczki: {}", clean));
    }
    Ok(clean.to_string())
}

#[tauri::command]
pub async fn export_plugin_bundle(
    plugin_id: String,
    category: Option<String>,
) -> Result<String, String> {
    let clean_id = validate_export_plugin_id(&plugin_id)?;

    let is_ocr =
        category.as_deref().map(|c| c == "ocr").unwrap_or(false) || clean_id.contains("ocr");
    let subfolder = if is_ocr { "ocr" } else { "translators" };

    let proj_dir = crate::dynamic_extensions::project_extensions_dir(subfolder);
    let def_dir = crate::dynamic_extensions::default_extensions_dir(subfolder);

    let mut plugin_dir = None;
    for base in [proj_dir, Some(def_dir)].into_iter().flatten() {
        let candidate = base.join(&clean_id);
        if candidate.exists()
            && let (Ok(canon_base), Ok(canon_cand)) =
                (base.canonicalize(), candidate.canonicalize())
            && canon_cand.starts_with(&canon_base)
            && canon_cand != canon_base
        {
            plugin_dir = Some(canon_cand);
            break;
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
        return Err(format!(
            "Wtyczka nie zawiera pliku manifest.json w {:?}",
            dir
        ));
    }

    let manifest_content = std::fs::read_to_string(&manifest_path)
        .map_err(|e| format!("Błąd odczytu manifest.json: {}", e))?;
    let mut manifest_val: serde_json::Value = serde_json::from_str(&manifest_content)
        .map_err(|e| format!("Nieprawidłowa struktura manifest.json: {}", e))?;

    let explicit_entrypoint = manifest_val.get("entrypoint").and_then(|v| v.as_str());
    let entrypoint_path =
        crate::dynamic_extensions::loader::resolve_plugin_script_path(&dir, explicit_entrypoint)
            .ok_or_else(|| {
                let fallback_name = explicit_entrypoint
                    .unwrap_or(crate::dynamic_extensions::loader::PRIMARY_PLUGIN_SCRIPT_FILE);
                format!(
                    "Nie znaleziono pliku skryptu wejściowego: {:?}",
                    dir.join(fallback_name)
                )
            })?;
    let entrypoint_name = entrypoint_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(crate::dynamic_extensions::loader::PRIMARY_PLUGIN_SCRIPT_FILE);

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
