use crate::config::SettingsManager;
use crate::ocr::OcrEngineManager;
use crate::plugins::{get_native_plugin_manager, NativePluginInfo};
use crate::translation::TranslationManager;
use crate::tts::TtsManager;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Instant;
use tauri::State;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PluginTestResult {
    pub ok: bool,
    pub duration_ms: u64,
    pub message: String,
    pub details: Option<String>,
}

#[tauri::command]
pub fn get_native_plugins() -> Vec<NativePluginInfo> {
    get_native_plugin_manager().list_plugins()
}

#[tauri::command]
pub fn reload_native_plugins() -> Vec<NativePluginInfo> {
    get_native_plugin_manager().reload()
}

fn create_test_image_png() -> Vec<u8> {
    let img = image::RgbImage::from_pixel(64, 32, image::Rgb([255, 255, 255]));
    let mut cursor = std::io::Cursor::new(Vec::new());
    let _ = img.write_to(&mut cursor, image::ImageFormat::Png);
    cursor.into_inner()
}

#[tauri::command]
pub async fn test_plugin_health(
    kind: String,
    plugin_id: String,
    settings_state: State<'_, Arc<SettingsManager>>,
) -> Result<PluginTestResult, String> {
    let start = Instant::now();
    let norm_kind = kind.to_lowercase();
    let norm_id = plugin_id.trim();

    match norm_kind.as_str() {
        "translator" | "translation" => {
            let app_settings = settings_state.get();
            let mut trans_settings = app_settings.translation.clone();
            let active_id = if !norm_id.starts_with("dynamic:")
                && crate::translation::dynamic::get_manager().get_translator(norm_id).is_some()
            {
                format!("dynamic:{}", norm_id)
            } else {
                norm_id.to_string()
            };
            trans_settings.active_provider = active_id;

            match TranslationManager::translate_for_app(
                &app_settings,
                &trans_settings,
                "Hello, world!",
                "en",
                "pl",
                None,
            )
            .await
            {
                Ok(res) => {
                    let duration_ms = start.elapsed().as_millis() as u64;
                    let msg = if res.trim().is_empty() {
                        "Tłumaczenie zwróciło pusty wynik".to_string()
                    } else {
                        format!("Tłumaczenie udane: \"{}\"", res.trim())
                    };
                    Ok(PluginTestResult {
                        ok: true,
                        duration_ms,
                        message: msg,
                        details: Some(format!("Test: \"Hello, world!\" -> \"{}\"", res.trim())),
                    })
                }
                Err(err) => {
                    let duration_ms = start.elapsed().as_millis() as u64;
                    Ok(PluginTestResult {
                        ok: false,
                        duration_ms,
                        message: format!("Błąd silnika tłumaczenia: {}", err),
                        details: Some(err),
                    })
                }
            }
        }
        "ocr" => {
            let app_settings = settings_state.get();
            let ocr_settings = OcrEngineManager::effective_ocr_settings(&app_settings);
            let provider_opt = OcrEngineManager::build_provider(norm_id, &ocr_settings);

            let (prov_name, provider) = match provider_opt {
                Some(p) => p,
                None => {
                    let duration_ms = start.elapsed().as_millis() as u64;
                    return Ok(PluginTestResult {
                        ok: false,
                        duration_ms,
                        message: format!("Nie udało się zainicjalizować wtyczki OCR: {}", norm_id),
                        details: Some("Brakujący provider lub nieobsługiwany identyfikator".to_string()),
                    });
                }
            };

            let test_image_bytes = create_test_image_png();
            match provider.recognize(&test_image_bytes, "en").await {
                Ok(text) => {
                    let duration_ms = start.elapsed().as_millis() as u64;
                    Ok(PluginTestResult {
                        ok: true,
                        duration_ms,
                        message: format!("Silnik OCR ({}) zainicjalizowany i przetestowany pomyślnie", prov_name),
                        details: if text.trim().is_empty() {
                            None
                        } else {
                            Some(format!("Rozpoznany tekst: {}", text.trim()))
                        },
                    })
                }
                Err(err) => {
                    let duration_ms = start.elapsed().as_millis() as u64;
                    Ok(PluginTestResult {
                        ok: false,
                        duration_ms,
                        message: format!("Błąd testu OCR ({}): {}", prov_name, err),
                        details: Some(err),
                    })
                }
            }
        }
        "tts" => {
            let manager = TtsManager::new(settings_state.inner().clone());
            match manager.synthesize("Test", "pl", Some(norm_id), None, None).await {
                Ok(audio) => {
                    let duration_ms = start.elapsed().as_millis() as u64;
                    let size_info = format!("{} bajtów", audio.audio_base64.len());
                    Ok(PluginTestResult {
                        ok: true,
                        duration_ms,
                        message: "Synteza mowy TTS działa poprawnie".to_string(),
                        details: Some(format!("Format: {}, rozmiar próbki: {}", audio.format, size_info)),
                    })
                }
                Err(err) => {
                    let duration_ms = start.elapsed().as_millis() as u64;
                    Ok(PluginTestResult {
                        ok: false,
                        duration_ms,
                        message: format!("Błąd syntezy mowy TTS: {}", err),
                        details: Some(err),
                    })
                }
            }
        }
        "speech" | "stt" => {
            let native_mgr = get_native_plugin_manager();
            let clean_id = norm_id.strip_prefix("plugin:").unwrap_or(norm_id);
            if clean_id == "chrome_speech" || clean_id == "web_speech" {
                let duration_ms = start.elapsed().as_millis() as u64;
                Ok(PluginTestResult {
                    ok: true,
                    duration_ms,
                    message: "Moduł mowy systemowej/Chrome jest gotowy".to_string(),
                    details: None,
                })
            } else if native_mgr.has_speech(clean_id) {
                let duration_ms = start.elapsed().as_millis() as u64;
                Ok(PluginTestResult {
                    ok: true,
                    duration_ms,
                    message: format!("Wtyczka STT {} jest załadowana i dostępna", clean_id),
                    details: None,
                })
            } else {
                let duration_ms = start.elapsed().as_millis() as u64;
                Ok(PluginTestResult {
                    ok: false,
                    duration_ms,
                    message: format!("Moduł STT {} nie jest załadowany", norm_id),
                    details: Some("Sprawdź czy plik wtyczki .dll lub model znajduje się w odpowiednim folderze".to_string()),
                })
            }
        }
        _ => Err(format!("Nieznany rodzaj wtyczki: {}", kind)),
    }
}

#[tauri::command]
pub async fn open_plugins_folder(kind: Option<String>) -> Result<String, String> {
    let target_dir = match kind.as_deref() {
        Some("dynamic_translators") => {
            crate::dynamic_extensions::project_extensions_dir("translators")
                .unwrap_or_else(|| crate::dynamic_extensions::default_extensions_dir("translators"))
        }
        Some("dynamic_ocr") => {
            crate::dynamic_extensions::project_extensions_dir("ocr")
                .unwrap_or_else(|| crate::dynamic_extensions::default_extensions_dir("ocr"))
        }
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
        _ => {
            if PathBuf::from("plugins").exists() {
                PathBuf::from("plugins")
            } else if PathBuf::from("../plugins").exists() {
                PathBuf::from("../plugins")
            } else {
                let base = dirs::data_local_dir().unwrap_or_else(|| PathBuf::from("."));
                base.join("visiglot").join("plugins")
            }
        }
    };

    let _ = std::fs::create_dir_all(&target_dir);

    #[cfg(target_os = "windows")]
    {
        let _ = std::process::Command::new("explorer.exe")
            .arg(&target_dir)
            .spawn()
            .map_err(|e| format!("Nie udało się uruchomić Eksploratora Windows: {}", e))?;
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = open::that(&target_dir).map_err(|e| e.to_string())?;
    }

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

    let manifest_path = plugin_dir.join("manifest.json");
    let script_path = plugin_dir.join("index.js");

    std::fs::write(&manifest_path, manifest_content)
        .map_err(|e| format!("Błąd zapisu manifest.json: {}", e))?;
    std::fs::write(&script_path, script_content)
        .map_err(|e| format!("Błąd zapisu index.js: {}", e))?;

    #[cfg(target_os = "windows")]
    {
        let _ = std::process::Command::new("explorer.exe")
            .arg(&plugin_dir)
            .spawn();
    }

    Ok(plugin_dir.to_string_lossy().to_string())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstallPluginResponse {
    pub kind: String,
    pub file_name: String,
    pub destination_path: String,
    pub message: String,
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
        let base_dir = if PathBuf::from("plugins").exists() {
            PathBuf::from("plugins")
        } else if PathBuf::from("../plugins").exists() {
            PathBuf::from("../plugins")
        } else {
            let base = dirs::data_local_dir().unwrap_or_else(|| PathBuf::from("."));
            base.join("visiglot").join("plugins")
        };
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
                let preview = String::from_utf8_lossy(&content[..content.len().min(4096)]).to_lowercase();
                let ocr = preview.contains("ocr") || preview.contains("recognize") || lower_name.contains("ocr");
                (ocr, Some(content))
            } else {
                let preview = file_data.as_ref().map(|d| String::from_utf8_lossy(&d[..d.len().min(4096)]).to_lowercase()).unwrap_or_default();
                let ocr = preview.contains("ocr") || preview.contains("recognize") || lower_name.contains("ocr");
                (ocr, file_data)
            }
        } else {
            let preview = file_data.as_ref().map(|d| String::from_utf8_lossy(&d[..d.len().min(4096)]).to_lowercase()).unwrap_or_default();
            let ocr = preview.contains("ocr") || preview.contains("recognize") || lower_name.contains("ocr");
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
            kind: if is_ocr { "dynamic_ocr".to_string() } else { "dynamic_translator".to_string() },
            file_name: clean_name,
            destination_path: target_path.to_string_lossy().to_string(),
            message: format!("Pomyślnie zainstalowano skrypt QuickJS ({})", if is_ocr { "OCR" } else { "Tłumacz" }),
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
                    .unwrap_or_else(|| crate::dynamic_extensions::default_extensions_dir(subfolder));
                let plugin_dir = base_dir.join(&clean_id);
                std::fs::create_dir_all(&plugin_dir)
                    .map_err(|e| format!("Błąd tworzenia folderu rozszerzenia: {}", e))?;

                // 1. Zapisz kod do index.js
                if let Some(code) = val.get("payload").and_then(|v| v.as_str()) {
                    std::fs::write(plugin_dir.join("index.js"), code)
                        .map_err(|e| format!("Błąd zapisu index.js: {}", e))?;
                } else if let Some(uri) = payload_uri {
                    let client = reqwest::Client::builder()
                        .user_agent("Visiglot/1.0")
                        .build()
                        .map_err(|e| e.to_string())?;
                    let code = client
                        .get(uri)
                        .send()
                        .await
                        .map_err(|e| format!("Błąd pobierania payloadURI: {}", e))?
                        .text()
                        .await
                        .map_err(|e| format!("Błąd odczytu payloadURI: {}", e))?;
                    std::fs::write(plugin_dir.join("index.js"), code)
                        .map_err(|e| format!("Błąd zapisu pobranego index.js: {}", e))?;
                } else {
                    return Err("Pakiet wtyczki JSON musi zawierać pole 'payload' z kodem lub 'payloadURI'".to_string());
                }

                // 2. Zapisz manifest.json bez olbrzymiego inline payload
                let mut clean_manifest = val.clone();
                if let Some(obj) = clean_manifest.as_object_mut() {
                    obj.remove("payload");
                }
                let manifest_str = serde_json::to_string_pretty(&clean_manifest).unwrap_or_default();
                std::fs::write(plugin_dir.join("manifest.json"), manifest_str)
                    .map_err(|e| format!("Błąd zapisu manifest.json: {}", e))?;

                return Ok(InstallPluginResponse {
                    kind: if is_ocr { "dynamic_ocr".to_string() } else { "dynamic_translator".to_string() },
                    file_name: clean_name,
                    destination_path: plugin_dir.to_string_lossy().to_string(),
                    message: format!("Pomyślnie zainstalowano samowystarczalną wtyczkę JSON ({})", clean_id),
                });
            }
        }
    }

        Err("Plik JSON nie jest prawidłowym pakietem wtyczki (brak wymaganego identyfikatora 'id')".to_string())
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
        raw_url.replace("github.com", "raw.githubusercontent.com").replace("/blob/", "/")
    } else {
        raw_url.to_string()
    };

    let client = reqwest::Client::builder()
        .user_agent("Visiglot-Plugin-Manager/1.0")
        .build()
        .map_err(|e| format!("Błąd klienta HTTP: {}", e))?;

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

    if !file_name.ends_with(".js") && !file_name.ends_with(".dll") && !file_name.ends_with(".json") {
        file_name = format!("{}.js", file_name);
    }

    let bytes = response
        .bytes()
        .await
        .map_err(|e| format!("Błąd odczytu danych odpowiedzi: {}", e))?
        .to_vec();

    install_plugin_file(file_name, Some(bytes), None).await
}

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
            .filter_map(|s| s.chars().take_while(|c| c.is_ascii_digit()).collect::<String>().parse::<u32>().ok())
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
                        if let Some(remote_ver) = remote_val.get("version").and_then(|v| v.as_str()) {
                            if compare_semver(remote_ver, &ext.version) == std::cmp::Ordering::Greater {
                                updates.push(PluginUpdateInfo {
                                    id: ext.id.clone(),
                                    name: ext.name.clone(),
                                    current_version: ext.version.clone(),
                                    new_version: remote_ver.to_string(),
                                    manifest_uri: clean_uri.to_string(),
                                    changelog: remote_val.get("description").and_then(|v| v.as_str()).map(ToString::to_string),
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
pub async fn update_plugin_from_manifest(manifest_uri: String) -> Result<InstallPluginResponse, String> {
    let client = reqwest::Client::builder()
        .user_agent("Visiglot-Plugin-Updater/1.0")
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| format!("Błąd klienta HTTP: {}", e))?;

    let resp = client.get(&manifest_uri).send().await
        .map_err(|e| format!("Błąd pobierania manifestu aktualizacji: {}", e))?;

    if !resp.status().is_success() {
        return Err(format!("Serwer zwrócił kod HTTP {}", resp.status()));
    }

    let bytes = resp.bytes().await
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
        .unwrap_or_else(|| "https://raw.githubusercontent.com/visiglot/community-plugins/main/marketplace.json".to_string());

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

    if remote_plugins_raw.is_empty() {
        remote_plugins_raw = vec![
            serde_json::json!({
                "id": "deepl_web",
                "name": "DeepL Web Translator",
                "version": "1.0.0",
                "author": "Visiglot Community",
                "category": "translator",
                "description": "Darmowe tłumaczenie przez DeepL Web bez konieczności rejestracji klucza API",
                "manifestUri": "https://raw.githubusercontent.com/visiglot/community-plugins/main/translators/deepl_web/manifest.json",
                "iconUrl": null
            }),
            serde_json::json!({
                "id": "google_web",
                "name": "Google Translate Web",
                "version": "1.0.0",
                "author": "Visiglot Community",
                "category": "translator",
                "description": "Szybki translator Google Web Scraper ze wsparciem dla 100+ języków",
                "manifestUri": "https://raw.githubusercontent.com/visiglot/community-plugins/main/translators/google_web/manifest.json",
                "iconUrl": null
            }),
            serde_json::json!({
                "id": "reverso_web",
                "name": "Reverso Context Translator",
                "version": "1.0.0",
                "author": "Visiglot Community",
                "category": "translator",
                "description": "Tłumaczenie fraz i zdań z uwzględnieniem kontekstu kulturowego Reverso",
                "manifestUri": "https://raw.githubusercontent.com/visiglot/community-plugins/main/translators/reverso_web/manifest.json",
                "iconUrl": null
            }),
            serde_json::json!({
                "id": "ocr_space_free",
                "name": "OCR.Space Cloud Engine",
                "version": "1.0.0",
                "author": "Visiglot Community",
                "category": "ocr",
                "description": "Chmurowy silnik OCR.Space z darmowym dostępem do API OCR",
                "manifestUri": "https://raw.githubusercontent.com/visiglot/community-plugins/main/ocr/ocr_space_free/manifest.json",
                "iconUrl": null
            }),
        ];
    }

    let installed_translators = crate::translation::dynamic::get_manager().list();
    let installed_ocr = crate::ocr::dynamic::get_dynamic_ocr_engines();

    let mut plugin_items = Vec::new();
    for p in remote_plugins_raw {
        let id = p.get("id").and_then(|v| v.as_str()).unwrap_or_default().to_string();
        if id.is_empty() { continue; }
        let name = p.get("name").and_then(|v| v.as_str()).unwrap_or(&id).to_string();
        let version = p.get("version").and_then(|v| v.as_str()).unwrap_or("1.0.0").to_string();
        let author = p.get("author").and_then(|v| v.as_str()).map(ToString::to_string);
        let category = p.get("category").and_then(|v| v.as_str()).unwrap_or("translator").to_string();
        let description = p.get("description").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let manifest_uri = p.get("manifestUri").or_else(|| p.get("manifest_uri")).and_then(|v| v.as_str()).unwrap_or("").to_string();
        let icon_url = p.get("iconUrl").or_else(|| p.get("icon_url")).and_then(|v| v.as_str()).map(ToString::to_string);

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
pub async fn export_plugin_bundle(plugin_id: String, category: Option<String>) -> Result<String, String> {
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
        format!("Nie znaleziono katalogu dynamicznej wtyczki: {} w extensions/{}", clean_id, subfolder)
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
        return Err(format!("Nie znaleziono pliku skryptu wejściowego: {:?}", entrypoint_path));
    }

    let script_content = std::fs::read_to_string(&entrypoint_path)
        .map_err(|e| format!("Błąd odczytu pliku skryptu {}: {}", entrypoint_name, e))?;

    if let Some(obj) = manifest_val.as_object_mut() {
        obj.insert("payload".to_string(), serde_json::Value::String(script_content));
    } else {
        return Err("Plik manifest.json nie jest obiektem JSON".to_string());
    }

    serde_json::to_string_pretty(&manifest_val)
        .map_err(|e| format!("Błąd serializacji pakietu wtyczki: {}", e))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_compare_semver_ordering() {
        assert_eq!(compare_semver("1.0.0", "1.0.0"), std::cmp::Ordering::Equal);
        assert_eq!(compare_semver("1.1.0", "1.0.0"), std::cmp::Ordering::Greater);
        assert_eq!(compare_semver("1.0.0", "1.1.0"), std::cmp::Ordering::Less);
        assert_eq!(compare_semver("2.0.0", "1.9.9"), std::cmp::Ordering::Greater);
        assert_eq!(compare_semver("1.0.1", "1.0.0"), std::cmp::Ordering::Greater);
    }

    #[tokio::test]
    async fn test_export_plugin_bundle_nonexistent() {
        let res = export_plugin_bundle("nonexistent_plugin_xyz123".to_string(), None).await;
        assert!(res.is_err());
        assert!(res.unwrap_err().contains("Nie znaleziono katalogu dynamicznej wtyczki"));
    }
}
