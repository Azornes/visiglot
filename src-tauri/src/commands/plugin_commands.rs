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
            let mut trans_settings = settings_state.get().translation;
            let active_id = if !norm_id.starts_with("dynamic:")
                && crate::translation::dynamic::get_manager().get_translator(norm_id).is_some()
            {
                format!("dynamic:{}", norm_id)
            } else {
                norm_id.to_string()
            };
            trans_settings.active_provider = active_id;

            match TranslationManager::translate(&trans_settings, "Hello, world!", "en", "pl").await {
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
            let ocr_settings = settings_state.get().ocr;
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
    } else {
        Err("Obsługiwane są wyłącznie pliki wtyczek .dll lub .js".to_string())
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
