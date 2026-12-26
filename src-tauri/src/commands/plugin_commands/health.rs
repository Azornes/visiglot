use crate::config::SettingsManager;
use crate::ocr::OcrEngineManager;
use crate::plugins::{NativePluginInfo, get_native_plugin_manager};
use crate::translation::TranslationManager;
use crate::tts::TtsManager;
use serde::{Deserialize, Serialize};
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
pub async fn get_native_plugins() -> Result<Vec<NativePluginInfo>, String> {
    tokio::task::spawn_blocking(|| get_native_plugin_manager().list_plugins())
        .await
        .map_err(|e| format!("Failed to list native plugins: {e}"))
}

#[tauri::command]
pub async fn reload_native_plugins(app: tauri::AppHandle) -> Result<Vec<NativePluginInfo>, String> {
    use tauri::Emitter;
    let list = tokio::task::spawn_blocking(|| get_native_plugin_manager().reload())
        .await
        .map_err(|e| format!("Failed to reload native plugins: {e}"))?;
    let _ = app.emit("native-plugins-updated", &list);
    Ok(list)
}

fn create_test_image_png() -> Vec<u8> {
    let img = image::RgbImage::from_pixel(64, 32, image::Rgb([255, 255, 255]));
    let mut cursor = std::io::Cursor::new(Vec::new());
    let _ = img.write_to(&mut cursor, image::ImageFormat::Png);
    cursor.into_inner()
}

fn test_text_hook_plugin_health(clean_id: &str, start: Instant) -> PluginTestResult {
    let native_mgr = get_native_plugin_manager();
    if !native_mgr.has_text_hook(clean_id) {
        let duration_ms = start.elapsed().as_millis() as u64;
        return PluginTestResult {
            ok: false,
            duration_ms,
            message: format!("Moduł Text Hooker {} nie jest załadowany", clean_id),
            details: Some(
                "Sprawdź czy plik wtyczki text_hooker.dll znajduje się w folderze plugins/"
                    .to_string(),
            ),
        };
    }

    match native_mgr.create_text_hook(clean_id) {
        Some(engine) => match engine.list_processes().into_result() {
            Ok(json) => {
                let proc_count = serde_json::from_str::<Vec<serde_json::Value>>(json.as_str())
                    .map(|list| list.len())
                    .unwrap_or(0);
                let duration_ms = start.elapsed().as_millis() as u64;
                PluginTestResult {
                    ok: true,
                    duration_ms,
                    message: format!(
                        "Wtyczka Text Hooker ({}) jest załadowana i gotowa",
                        clean_id
                    ),
                    details: Some(format!(
                        "Wykryto {} procesów możliwych do podłączenia",
                        proc_count
                    )),
                }
            }
            Err(err) => {
                let duration_ms = start.elapsed().as_millis() as u64;
                PluginTestResult {
                    ok: false,
                    duration_ms,
                    message: format!("Błąd inicjalizacji Text Hookera ({}): {:?}", clean_id, err),
                    details: Some(format!("{:?}", err)),
                }
            }
        },
        None => {
            let duration_ms = start.elapsed().as_millis() as u64;
            PluginTestResult {
                ok: false,
                duration_ms,
                message: format!(
                    "Nie udało się utworzyć instancji Text Hookera: {}",
                    clean_id
                ),
                details: None,
            }
        }
    }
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
                && crate::translation::dynamic::get_manager()
                    .get_provider(norm_id)
                    .is_some()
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
            let clean_id = norm_id.strip_prefix("plugin:").unwrap_or(norm_id);
            if get_native_plugin_manager().has_text_hook(clean_id) {
                return Ok(test_text_hook_plugin_health(clean_id, start));
            }
            let app_settings = settings_state.get();
            let ocr_settings = OcrEngineManager::effective_ocr_settings(&app_settings);
            let provider_opt = OcrEngineManager::build_provider_for_app(
                Some(&app_settings),
                norm_id,
                &ocr_settings,
            );

            let (prov_name, provider) = match provider_opt {
                Some(p) => p,
                None => {
                    let duration_ms = start.elapsed().as_millis() as u64;
                    return Ok(PluginTestResult {
                        ok: false,
                        duration_ms,
                        message: format!("Nie udało się zainicjalizować wtyczki OCR: {}", norm_id),
                        details: Some(
                            "Brakujący provider lub nieobsługiwany identyfikator".to_string(),
                        ),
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
                        message: format!(
                            "Silnik OCR ({}) zainicjalizowany i przetestowany pomyślnie",
                            prov_name
                        ),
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
            match manager
                .synthesize("Test", "pl", Some(norm_id), None, None)
                .await
            {
                Ok(audio) => {
                    let duration_ms = start.elapsed().as_millis() as u64;
                    if audio.audio_base64.trim().is_empty() && audio.format != "web_speech" {
                        let err_msg = audio
                            .message
                            .clone()
                            .filter(|m| !m.trim().is_empty())
                            .unwrap_or_else(|| {
                                "Synteza mowy TTS nie wygenerowała dźwięku (0 bajtów)".to_string()
                            });
                        return Ok(PluginTestResult {
                            ok: false,
                            duration_ms,
                            message: err_msg,
                            details: Some(format!(
                                "Format: {}, rozmiar próbki: 0 bajtów",
                                audio.format
                            )),
                        });
                    }
                    let size_info = format!("{} bajtów", audio.audio_base64.len());
                    Ok(PluginTestResult {
                        ok: true,
                        duration_ms,
                        message: "Synteza mowy TTS działa poprawnie".to_string(),
                        details: Some(format!(
                            "Format: {}, rozmiar próbki: {}",
                            audio.format, size_info
                        )),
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
            let clean_lower = clean_id.to_ascii_lowercase();
            if matches!(
                clean_lower.as_str(),
                "chrome_speech"
                    | "chromespeech"
                    | "chromewebspeech"
                    | "web_speech"
                    | "webspeech"
                    | "edge"
                    | "edgespeech"
            ) {
                let duration_ms = start.elapsed().as_millis() as u64;
                Ok(PluginTestResult {
                    ok: true,
                    duration_ms,
                    message: "Moduł mowy systemowej/przeglądarki jest gotowy".to_string(),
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
                    details: Some(
                        "Sprawdź czy plik wtyczki .dll lub model znajduje się w odpowiednim folderze"
                            .to_string(),
                    ),
                })
            }
        }
        "text_hook" | "text_hooker" | "hooker" => {
            let clean_id = norm_id.strip_prefix("plugin:").unwrap_or(norm_id);
            Ok(test_text_hook_plugin_health(clean_id, start))
        }
        _ => Err(format!("Nieznany rodzaj wtyczki: {}", kind)),
    }
}

#[cfg(test)]
mod tests {
    use super::test_text_hook_plugin_health;
    use std::time::Instant;

    #[test]
    fn test_text_hook_health_reports_missing_plugin_cleanly() {
        let res = test_text_hook_plugin_health("nonexistent_hook_plugin_xyz", Instant::now());
        assert!(!res.ok);
        assert!(res.message.contains("nonexistent_hook_plugin_xyz"));
    }
}
