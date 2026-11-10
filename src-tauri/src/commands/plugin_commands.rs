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
            trans_settings.active_provider = norm_id.to_string();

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
