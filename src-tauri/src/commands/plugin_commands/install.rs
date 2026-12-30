use crate::plugins::NativePluginManager;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstallPluginResponse {
    pub kind: String,
    pub file_name: String,
    pub destination_path: String,
    pub message: String,
}

#[tauri::command]
pub async fn open_plugins_folder(kind: Option<String>) -> Result<String, String> {
    let target_dir = match kind.as_deref() {
        Some("dynamic_translators") => super::resolve_extension_base_dir(false),
        Some("dynamic_ocr") => super::resolve_extension_base_dir(true),
        Some("dynamic") | Some("extensions") => {
            crate::dynamic_extensions::loader::resolve_extensions_root_dir()
        }
        _ => NativePluginManager::get_primary_plugin_dir(),
    };

    crate::commands::reveal_path_in_explorer(&target_dir)?;

    Ok(target_dir.to_string_lossy().to_string())
}

pub(super) fn build_scaffold_files(
    category: &str,
    clean_id: &str,
    name: &str,
    author: Option<&str>,
) -> (String, String) {
    let author_str = author.unwrap_or("Developer");
    let manifest = serde_json::json!({
        "id": clean_id,
        "name": name,
        "version": "1.0.0",
        "description": format!("{name} - wtyczka dynamiczna QuickJS"),
        "author": author_str,
        "enabled": true,
        "config_schema": [
            {
                "id": "api_key",
                "label": "Klucz API",
                "type": "secret",
                "placeholder": "Wprowadź klucz autoryzacji..."
            },
            {
                "id": "api_url",
                "label": "Adres URL serwera",
                "type": "text",
                "defaultValue": "https://api.example.com",
                "urlProtocol": true
            }
        ]
    });
    let manifest_content =
        serde_json::to_string_pretty(&manifest).unwrap_or_else(|_| "{}".to_string());
    let name_json = serde_json::to_string(name).unwrap_or_else(|_| "\"Plugin\"".to_string());

    let script_content = if category == "ocr" {
        format!(
            r#"/**
 * Wtyczka OCR Visiglot (QuickJS)
 * @param {{string}} imageBase64 - Obraz w formacie Base64 (PNG/JPEG)
 * @param {{string}} lang - Kod języka rozpoznawania (np. "en", "pl")
 * @param {{object}} context - Środowisko wykonawcze (context.fetch, context.config itp.)
 */
const PLUGIN_NAME = {name_json};

export default {{
    async recognize(imageBase64, lang, context) {{
        console.log(`[${{PLUGIN_NAME}}] Rozpoznawanie tekstu dla języka: ${{lang}}`);
        const config = context.config || {{}};
        const apiUrl = config.api_url || "https://api.example.com";
        const apiKey = config.api_key || "";

        return `[Rozpoznany tekst przez wtyczkę ${{PLUGIN_NAME}}]`;
    }}
}};
"#
        )
    } else {
        format!(
            r#"/**
 * Wtyczka Tłumacza Visiglot (QuickJS)
 * @param {{string}} text - Tekst wejściowy do przetłumaczenia
 * @param {{string}} fromLang - Język źródłowy (np. "auto", "en")
 * @param {{string}} toLang - Język docelowy (np. "pl")
 * @param {{object}} context - Środowisko wykonawcze (context.fetch, context.config itp.)
 */
const PLUGIN_NAME = {name_json};

export default {{
    async translate(text, fromLang, toLang, context) {{
        console.log(`[${{PLUGIN_NAME}}] Tłumaczenie: "${{text.slice(0, 30)}}..." (${{fromLang}} -> ${{toLang}})`);
        const config = context.config || {{}};
        const apiUrl = config.api_url || "https://api.example.com";
        const apiKey = config.api_key || "";

        return `[${{PLUGIN_NAME}}] ${{text}}`;
    }}
}};
"#
        )
    };

    (manifest_content, script_content)
}

#[tauri::command]
pub async fn scaffold_dynamic_extension(
    category: String,
    id: String,
    name: String,
    author: Option<String>,
) -> Result<String, String> {
    let clean_id = super::sanitize_plugin_id(&id);

    if clean_id.is_empty() {
        return Err("Identyfikator wtyczki nie może być pusty".to_string());
    }

    let base_dir = super::resolve_extension_base_dir(category == "ocr");

    let plugin_dir = base_dir.join(&clean_id);
    if plugin_dir.exists() {
        return Err(format!("Folder wtyczki '{}' już istnieje", clean_id));
    }

    std::fs::create_dir_all(&plugin_dir)
        .map_err(|e| format!("Błąd tworzenia folderu wtyczki: {}", e))?;

    let (manifest_content, script_content) =
        build_scaffold_files(&category, &clean_id, &name, author.as_deref());

    let script_file = crate::dynamic_extensions::loader::PRIMARY_PLUGIN_SCRIPT_FILE;
    let manifest_path = plugin_dir.join("manifest.json");
    let script_path = plugin_dir.join(script_file);

    std::fs::write(&manifest_path, manifest_content)
        .map_err(|e| format!("Błąd zapisu manifest.json: {}", e))?;
    std::fs::write(&script_path, script_content)
        .map_err(|e| format!("Błąd zapisu {script_file}: {}", e))?;

    let _ = crate::commands::reveal_path_in_explorer(&plugin_dir);

    Ok(plugin_dir.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn install_plugin_file(
    file_name: String,
    file_data: Option<Vec<u8>>,
    source_path: Option<String>,
) -> Result<InstallPluginResponse, String> {
    let clean_name = std::path::Path::new(&file_name)
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "Nieprawidłowa nazwa pliku".to_string())?
        .to_string();

    let lower_name = clean_name.to_lowercase();

    let native_ext = std::env::consts::DLL_SUFFIX;
    if lower_name.ends_with(native_ext) {
        let base_dir = NativePluginManager::get_primary_plugin_dir();
        std::fs::create_dir_all(&base_dir)
            .map_err(|e| format!("Błąd tworzenia folderu wtyczek: {}", e))?;
        let target_path = base_dir.join(&clean_name);

        if let Some(src) = source_path.as_deref()
            && std::path::Path::new(src).exists()
        {
            std::fs::copy(src, &target_path)
                .map_err(|e| format!("Błąd kopiowania pliku biblioteki wtyczki: {}", e))?;
        } else if let Some(data) = file_data {
            std::fs::write(&target_path, data)
                .map_err(|e| format!("Błąd zapisu pliku biblioteki wtyczki: {}", e))?;
        } else {
            return Err("Brak danych pliku źródłowego".to_string());
        }

        Ok(InstallPluginResponse {
            kind: "native".to_string(),
            file_name: clean_name,
            destination_path: target_path.to_string_lossy().to_string(),
            message: format!(
                "Pomyślnie zainstalowano bibliotekę wtyczki ({})",
                native_ext.to_ascii_uppercase()
            ),
        })
    } else if lower_name.ends_with(".js") {
        let bytes = super::read_uploaded_or_local_bytes(
            source_path.as_deref(),
            file_data,
            "",
            "Brak danych pliku skryptu",
        )?;
        let is_ocr = super::detect_ocr_script_heuristic(&lower_name, &bytes);
        let base_dir = super::resolve_extension_base_dir(is_ocr);

        std::fs::create_dir_all(&base_dir)
            .map_err(|e| format!("Błąd tworzenia folderu rozszerzeń: {}", e))?;
        let target_path = base_dir.join(&clean_name);

        std::fs::write(&target_path, bytes)
            .map_err(|e| format!("Błąd zapisu pliku skryptu: {}", e))?;

        Ok(InstallPluginResponse {
            kind: if is_ocr {
                "dynamic_ocr".to_string()
            } else {
                "dynamic_translator".to_string()
            },
            file_name: clean_name,
            destination_path: target_path.to_string_lossy().to_string(),
            message: format!(
                "Pomyślnie zainstalowano skrypt QuickJS ({})",
                if is_ocr { "OCR" } else { "Tłumacz" }
            ),
        })
    } else if lower_name.ends_with(".json") {
        let json_bytes = super::read_uploaded_or_local_bytes(
            source_path.as_deref(),
            file_data,
            "Błąd odczytu pliku JSON: ",
            "Brak danych pliku JSON",
        )?;

        let val: serde_json::Value = serde_json::from_slice(&json_bytes)
            .map_err(|e| format!("Nieprawidłowy format JSON: {}", e))?;

        if let Some(id_val) = val.get("id").and_then(|v| v.as_str()) {
            let clean_id = super::sanitize_plugin_id(id_val);

            if !clean_id.is_empty() {
                let payload_opt = val.get("payload").and_then(|v| v.as_str());
                let payload_uri = val
                    .get("payloadUri")
                    .or_else(|| val.get("payload_uri"))
                    .and_then(|v| v.as_str());

                if payload_opt.is_some() || payload_uri.is_some() {
                    let is_ocr = val
                        .get("type")
                        .and_then(|v| v.as_str())
                        .map(|t| t == "ocr")
                        .unwrap_or(false)
                        || clean_id.contains("ocr");
                    let base_dir = super::resolve_extension_base_dir(is_ocr);
                    let plugin_dir = base_dir.join(&clean_id);

                    // Fetch and validate payload BEFORE creating plugin_dir so invalid URIs or HTTP errors leave no empty dir.
                    let script_bytes: Vec<u8> = if let Some(code) =
                        val.get("payload").and_then(|v| v.as_str())
                    {
                        code.as_bytes().to_vec()
                    } else if let Some(uri) = payload_uri {
                        let clean_uri = super::validate_http_plugin_url(uri)?;
                        super::fetch_plugin_bytes_from_url(
                            clean_uri,
                            "Visiglot/1.0",
                            None,
                            "Błąd pobierania payloadURI: ",
                            "Serwer zwrócił błąd HTTP dla payloadURI: ",
                        )
                        .await?
                    } else {
                        return Err(
                                "Pakiet wtyczki JSON musi zawierać pole 'payload' z kodem lub 'payloadURI'"
                                    .to_string(),
                            );
                    };

                    std::fs::create_dir_all(&plugin_dir)
                        .map_err(|e| format!("Błąd tworzenia folderu rozszerzenia: {}", e))?;

                    // 1. Zapisz kod do głównego pliku skryptu wtyczki (`provider.js`)
                    let script_file = crate::dynamic_extensions::loader::PRIMARY_PLUGIN_SCRIPT_FILE;
                    std::fs::write(plugin_dir.join(script_file), script_bytes)
                        .map_err(|e| format!("Błąd zapisu {script_file}: {}", e))?;

                    // 2. Zapisz manifest.json bez olbrzymiego inline payload
                    let mut clean_manifest = val.clone();
                    if let Some(obj) = clean_manifest.as_object_mut() {
                        obj.remove("payload");
                    }
                    let manifest_str =
                        serde_json::to_string_pretty(&clean_manifest).unwrap_or_default();
                    std::fs::write(plugin_dir.join("manifest.json"), manifest_str)
                        .map_err(|e| format!("Błąd zapisu manifest.json: {}", e))?;

                    return Ok(InstallPluginResponse {
                        kind: if is_ocr {
                            "dynamic_ocr".to_string()
                        } else {
                            "dynamic_translator".to_string()
                        },
                        file_name: clean_name,
                        destination_path: plugin_dir.to_string_lossy().to_string(),
                        message: format!(
                            "Pomyślnie zainstalowano samowystarczalną wtyczkę JSON ({})",
                            clean_id
                        ),
                    });
                }
            }
        }

        Err(
            "Plik JSON nie jest prawidłowym pakietem wtyczki (brak wymaganego identyfikatora 'id')"
                .to_string(),
        )
    } else {
        Err(format!(
            "Obsługiwane są wyłącznie pliki wtyczek {native_ext}, .js lub .json"
        ))
    }
}

pub(super) fn normalize_github_blob_url(raw_url: &str) -> String {
    let Ok(mut parsed) = reqwest::Url::parse(raw_url) else {
        return raw_url.to_string();
    };
    let is_github = matches!(
        parsed.host_str(),
        Some("github.com") | Some("www.github.com")
    );
    if !is_github {
        return raw_url.to_string();
    }
    let path = parsed.path().to_string();
    let Some(idx) = path.find("/blob/") else {
        return raw_url.to_string();
    };
    let rewritten_path = format!("{}/{}", &path[..idx], &path[idx + "/blob/".len()..]);
    if parsed.set_host(Some("raw.githubusercontent.com")).is_err() {
        return raw_url.to_string();
    }
    parsed.set_path(&rewritten_path);
    parsed.to_string()
}

#[tauri::command]
pub async fn install_plugin_from_url(url: String) -> Result<InstallPluginResponse, String> {
    let raw_url = super::validate_http_plugin_url(&url)?;

    let final_url = normalize_github_blob_url(raw_url);

    let bytes = super::fetch_plugin_bytes_from_url(
        &final_url,
        "Visiglot-Plugin-Manager/1.0",
        None,
        "Błąd pobierania wtyczki z adresu URL: ",
        "Serwer zwrócił błąd HTTP: ",
    )
    .await?;

    let url_parsed =
        reqwest::Url::parse(&final_url).map_err(|e| format!("Nieprawidłowy adres URL: {}", e))?;

    let default_name = "downloaded_plugin.js";
    let mut file_name = url_parsed
        .path_segments()
        .and_then(|mut segments| segments.next_back())
        .filter(|name| !name.trim().is_empty())
        .unwrap_or(default_name)
        .to_string();

    if !file_name.ends_with(".js")
        && !file_name.ends_with(std::env::consts::DLL_SUFFIX)
        && !file_name.ends_with(".json")
    {
        file_name = format!("{}.js", file_name);
    }

    install_plugin_file(file_name, Some(bytes), None).await
}
