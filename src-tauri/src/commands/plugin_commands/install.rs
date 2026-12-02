use crate::plugins::NativePluginManager;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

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
        Some("dynamic_translators") => {
            crate::dynamic_extensions::project_extensions_dir("translators")
                .unwrap_or_else(|| crate::dynamic_extensions::default_extensions_dir("translators"))
        }
        Some("dynamic_ocr") => crate::dynamic_extensions::project_extensions_dir("ocr")
            .unwrap_or_else(|| crate::dynamic_extensions::default_extensions_dir("ocr")),
        Some("dynamic") | Some("extensions") => {
            if PathBuf::from("extensions").exists() {
                PathBuf::from("extensions")
            } else if PathBuf::from("../extensions").exists() {
                PathBuf::from("../extensions")
            } else {
                let base = dirs::data_local_dir().unwrap_or_else(|| PathBuf::from("."));
                base.join("visiglot").join("extensions")
            }
        }
        _ => NativePluginManager::get_primary_plugin_dir(),
    };

    crate::commands::reveal_path_in_explorer(&target_dir)?;

    Ok(target_dir.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn scaffold_dynamic_extension(
    category: String,
    id: String,
    name: String,
    author: Option<String>,
) -> Result<String, String> {
    let clean_id = id
        .trim()
        .to_lowercase()
        .chars()
        .filter(|c| c.is_alphanumeric() || *c == '_')
        .collect::<String>();

    if clean_id.is_empty() {
        return Err("Identyfikator wtyczki nie może być pusty".to_string());
    }

    let subfolder = if category == "ocr" { "ocr" } else { "translators" };

    let base_dir = crate::dynamic_extensions::project_extensions_dir(subfolder)
        .unwrap_or_else(|| crate::dynamic_extensions::default_extensions_dir(subfolder));

    let plugin_dir = base_dir.join(&clean_id);
    if plugin_dir.exists() {
        return Err(format!("Folder wtyczki '{}' już istnieje", clean_id));
    }

    std::fs::create_dir_all(&plugin_dir)
        .map_err(|e| format!("Błąd tworzenia folderu wtyczki: {}", e))?;

    let author_str = author.unwrap_or_else(|| "Developer".to_string());
    let manifest_content = format!(
        r#"{{
  "id": "{clean_id}",
  "name": "{name}",
  "version": "1.0.0",
  "description": "{name} - wtyczka dynamiczna QuickJS",
  "author": "{author_str}",
  "enabled": true,
  "config_schema": [
    {{
      "id": "api_key",
      "label": "Klucz API",
      "type": "secret",
      "placeholder": "Wprowadź klucz autoryzacji..."
    }},
    {{
      "id": "api_url",
      "label": "Adres URL serwera",
      "type": "text",
      "defaultValue": "https://api.example.com",
      "urlProtocol": true
    }}
  ]
}}"#
    );

    let script_content = if category == "ocr" {
        format!(
            r#"/**
 * Wtyczka OCR Visiglot (QuickJS)
 * @param {{string}} imageBase64 - Obraz w formacie Base64 (PNG/JPEG)
 * @param {{string}} lang - Kod języka rozpoznawania (np. "en", "pl")
 * @param {{object}} context - Środowisko wykonawcze (context.fetch, context.config itp.)
 */
export default {{
    async recognize(imageBase64, lang, context) {{
        console.log(`[{name}] Rozpoznawanie tekstu dla języka: ${{lang}}`);
        const config = context.config || {{}};
        const apiUrl = config.api_url || "https://api.example.com";
        const apiKey = config.api_key || "";

        return `[Rozpoznany tekst przez wtyczkę {name}]`;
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
export default {{
    async translate(text, fromLang, toLang, context) {{
        console.log(`[{name}] Tłumaczenie: "${{text.slice(0, 30)}}..." (${{fromLang}} -> ${{toLang}})`);
        const config = context.config || {{}};
        const apiUrl = config.api_url || "https://api.example.com";
        const apiKey = config.api_key || "";

        return `[{name}] ${{text}}`;
    }}
}};
"#
        )
    };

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

    if lower_name.ends_with(".dll") {
        let base_dir = NativePluginManager::get_primary_plugin_dir();
        std::fs::create_dir_all(&base_dir)
            .map_err(|e| format!("Błąd tworzenia folderu wtyczek: {}", e))?;
        let target_path = base_dir.join(&clean_name);

        if let Some(src) = source_path {
            let src_path = PathBuf::from(src);
            if src_path.exists() {
                std::fs::copy(&src_path, &target_path)
                    .map_err(|e| format!("Błąd kopiowania pliku DLL: {}", e))?;
            } else if let Some(data) = file_data {
                std::fs::write(&target_path, data)
                    .map_err(|e| format!("Błąd zapisu pliku DLL: {}", e))?;
            } else {
                return Err("Brak danych pliku źródłowego".to_string());
            }
        } else if let Some(data) = file_data {
            std::fs::write(&target_path, data)
                .map_err(|e| format!("Błąd zapisu pliku DLL: {}", e))?;
        } else {
            return Err("Brak danych pliku źródłowego".to_string());
        }

        Ok(InstallPluginResponse {
            kind: "native".to_string(),
            file_name: clean_name,
            destination_path: target_path.to_string_lossy().to_string(),
            message: "Pomyślnie zainstalowano bibliotekę wtyczki DLL".to_string(),
        })
    } else if lower_name.ends_with(".js") {
        let (is_ocr, data_bytes) = if let Some(src) = &source_path {
            let src_path = PathBuf::from(src);
            if src_path.exists() {
                let content = std::fs::read(&src_path).map_err(|e| e.to_string())?;
                let preview =
                    String::from_utf8_lossy(&content[..content.len().min(4096)]).to_lowercase();
                let ocr = preview.contains("ocr")
                    || preview.contains("recognize")
                    || lower_name.contains("ocr");
                (ocr, Some(content))
            } else {
                let preview = file_data
                    .as_ref()
                    .map(|d| String::from_utf8_lossy(&d[..d.len().min(4096)]).to_lowercase())
                    .unwrap_or_default();
                let ocr = preview.contains("ocr")
                    || preview.contains("recognize")
                    || lower_name.contains("ocr");
                (ocr, file_data)
            }
        } else {
            let preview = file_data
                .as_ref()
                .map(|d| String::from_utf8_lossy(&d[..d.len().min(4096)]).to_lowercase())
                .unwrap_or_default();
            let ocr = preview.contains("ocr")
                || preview.contains("recognize")
                || lower_name.contains("ocr");
            (ocr, file_data)
        };

        let subfolder = if is_ocr { "ocr" } else { "translators" };
        let base_dir = crate::dynamic_extensions::project_extensions_dir(subfolder)
            .unwrap_or_else(|| crate::dynamic_extensions::default_extensions_dir(subfolder));

        std::fs::create_dir_all(&base_dir)
            .map_err(|e| format!("Błąd tworzenia folderu rozszerzeń: {}", e))?;
        let target_path = base_dir.join(&clean_name);

        if let Some(bytes) = data_bytes {
            std::fs::write(&target_path, bytes)
                .map_err(|e| format!("Błąd zapisu pliku skryptu: {}", e))?;
        } else {
            return Err("Brak danych pliku skryptu".to_string());
        }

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
        let json_bytes = if let Some(src) = &source_path {
            std::fs::read(src).map_err(|e| format!("Błąd odczytu pliku JSON: {}", e))?
        } else if let Some(d) = file_data {
            d
        } else {
            return Err("Brak danych pliku JSON".to_string());
        };

        let val: serde_json::Value = serde_json::from_slice(&json_bytes)
            .map_err(|e| format!("Nieprawidłowy format JSON: {}", e))?;

        if let Some(id_val) = val.get("id").and_then(|v| v.as_str()) {
            let clean_id = id_val
                .trim()
                .to_lowercase()
                .chars()
                .filter(|c| c.is_alphanumeric() || *c == '_')
                .collect::<String>();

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
                    let subfolder = if is_ocr { "ocr" } else { "translators" };

                    let base_dir = crate::dynamic_extensions::project_extensions_dir(subfolder)
                        .unwrap_or_else(|| {
                            crate::dynamic_extensions::default_extensions_dir(subfolder)
                        });
                    let plugin_dir = base_dir.join(&clean_id);
                    std::fs::create_dir_all(&plugin_dir)
                        .map_err(|e| format!("Błąd tworzenia folderu rozszerzenia: {}", e))?;

                    // 1. Zapisz kod do głównego pliku skryptu wtyczki (`provider.js`)
                    let script_file = crate::dynamic_extensions::loader::PRIMARY_PLUGIN_SCRIPT_FILE;
                    if let Some(code) = val.get("payload").and_then(|v| v.as_str()) {
                        std::fs::write(plugin_dir.join(script_file), code)
                            .map_err(|e| format!("Błąd zapisu {script_file}: {}", e))?;
                    } else if let Some(uri) = payload_uri {
                        let client = super::build_plugin_http_client("Visiglot/1.0", None)?;
                        let code = client
                            .get(uri)
                            .send()
                            .await
                            .map_err(|e| format!("Błąd pobierania payloadURI: {}", e))?
                            .text()
                            .await
                            .map_err(|e| format!("Błąd odczytu payloadURI: {}", e))?;
                        std::fs::write(plugin_dir.join(script_file), code)
                            .map_err(|e| format!("Błąd zapisu pobranego {script_file}: {}", e))?;
                    } else {
                        return Err(
                            "Pakiet wtyczki JSON musi zawierać pole 'payload' z kodem lub 'payloadURI'"
                                .to_string(),
                        );
                    }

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

        Err("Plik JSON nie jest prawidłowym pakietem wtyczki (brak wymaganego identyfikatora 'id')"
            .to_string())
    } else {
        Err("Obsługiwane są wyłącznie pliki wtyczek .dll, .js lub .json".to_string())
    }
}

#[tauri::command]
pub async fn install_plugin_from_url(url: String) -> Result<InstallPluginResponse, String> {
    let raw_url = url.trim();
    if !raw_url.starts_with("http://") && !raw_url.starts_with("https://") {
        return Err("Adres URL musi zaczynać się od http:// lub https://".to_string());
    }

    let final_url = if raw_url.contains("github.com") && raw_url.contains("/blob/") {
        raw_url
            .replace("github.com", "raw.githubusercontent.com")
            .replace("/blob/", "/")
    } else {
        raw_url.to_string()
    };

    let client = super::build_plugin_http_client("Visiglot-Plugin-Manager/1.0", None)?;

    let response = client
        .get(&final_url)
        .send()
        .await
        .map_err(|e| format!("Błąd pobierania wtyczki z adresu URL: {}", e))?;

    if !response.status().is_success() {
        return Err(format!("Serwer zwrócił błąd HTTP: {}", response.status()));
    }

    let url_parsed = reqwest::Url::parse(&final_url)
        .map_err(|e| format!("Nieprawidłowy adres URL: {}", e))?;

    let default_name = "downloaded_plugin.js";
    let mut file_name = url_parsed
        .path_segments()
        .and_then(|segments| segments.last())
        .filter(|name| !name.trim().is_empty())
        .unwrap_or(default_name)
        .to_string();

    if !file_name.ends_with(".js") && !file_name.ends_with(".dll") && !file_name.ends_with(".json")
    {
        file_name = format!("{}.js", file_name);
    }

    let bytes = response
        .bytes()
        .await
        .map_err(|e| format!("Błąd odczytu danych odpowiedzi: {}", e))?
        .to_vec();

    install_plugin_file(file_name, Some(bytes), None).await
}
