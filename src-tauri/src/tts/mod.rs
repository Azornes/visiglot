use crate::config::SettingsManager;
use crate::plugins::get_native_plugin_manager;
use abi_stable::std_types::{RResult, RStr};
use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use std::time::Duration;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TtsAudioResult {
    pub audio_base64: String,
    pub format: String,
    pub sample_rate: u32,
    pub channels: u16,
    #[serde(default)]
    pub message: Option<String>,
}

pub fn try_synthesize_with_piper_cli(
    text: &str,
    voice: &str,
    piper_dir: &str,
) -> Option<TtsAudioResult> {
    use base64::Engine;
    use std::io::Write;
    use std::path::PathBuf;

    let dir = if !piper_dir.trim().is_empty() {
        PathBuf::from(piper_dir.trim())
    } else {
        let candidates = [
            PathBuf::from("models/piper"),
            PathBuf::from("models/tts/piper"),
            PathBuf::from("../models/piper"),
        ];
        candidates
            .iter()
            .find(|p| p.exists())
            .cloned()
            .unwrap_or_else(|| PathBuf::from("models/piper"))
    };

    let onnx_path = dir.join(format!("{}.onnx", voice));
    let json_path = dir.join(format!("{}.onnx.json", voice));

    if !onnx_path.is_file() {
        return None;
    }

    let piper_exe = crate::commands::find_piper_exe(&dir)?;
    let temp_wav = std::env::temp_dir().join(format!("visiglot_piper_{}.wav", uuid::Uuid::new_v4()));

    let mut cmd = std::process::Command::new(&piper_exe);
    cmd.args(&[
        "-m",
        onnx_path.to_str()?,
        "-c",
        json_path.to_str()?,
        "-f",
        temp_wav.to_str()?,
    ]);

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }

    cmd.stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::piped());

    let mut child = cmd.spawn().ok()?;
    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(text.as_bytes());
    }

    let output = child.wait_with_output().ok()?;
    if output.status.success() && temp_wav.is_file() {
        if let Ok(wav_bytes) = std::fs::read(&temp_wav) {
            let _ = std::fs::remove_file(&temp_wav);
            let b64 = base64::engine::general_purpose::STANDARD.encode(&wav_bytes);
            return Some(TtsAudioResult {
                audio_base64: b64,
                format: "wav".to_string(),
                sample_rate: 22050,
                channels: 1,
                message: None,
            });
        }
    }

    let _ = std::fs::remove_file(&temp_wav);
    None
}

pub struct TtsManager {
    settings_manager: Arc<SettingsManager>,
    http_client: reqwest::Client,
}

impl TtsManager {
    pub fn new(settings_manager: Arc<SettingsManager>) -> Self {
        let http_client = reqwest::Client::builder()
            .timeout(Duration::from_secs(30))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        Self {
            settings_manager,
            http_client,
        }
    }

    pub async fn synthesize(
        &self,
        text: &str,
        lang: &str,
        override_provider: Option<&str>,
        override_voice: Option<&str>,
        override_speed: Option<f32>,
    ) -> Result<TtsAudioResult, String> {
        let trimmed_text = text.trim();
        if trimmed_text.is_empty() {
            return Err("Tekst do syntezy mowy jest pusty".to_string());
        }

        let app_settings = self.settings_manager.get();
        let tts_cfg = &app_settings.tts;

        let provider_raw = override_provider
            .filter(|p| !p.trim().is_empty())
            .unwrap_or(tts_cfg.active_provider.as_str());

        let provider = match provider_raw {
            "web_speech" | "WebSpeech" | "system" => "web_speech",
            "piper" | "piper_tts" => "piper_tts",
            "pocket" | "pocket_tts" => "pocket_tts",
            "openai" | "openai_tts" | "OpenAI" => "openai_tts",
            "custom" | "custom_http" | "custom_http_tts" => "custom_http_tts",
            other => other.strip_prefix("plugin:").unwrap_or(other),
        };

        let voice = override_voice
            .filter(|v| !v.trim().is_empty())
            .unwrap_or(tts_cfg.voice.as_str());

        let speed = override_speed.unwrap_or(tts_cfg.speed);

        // 1. Web Speech API (WebView2 / JS execution)
        if provider == "web_speech" {
            return Ok(TtsAudioResult {
                audio_base64: String::new(),
                format: "web_speech".to_string(),
                sample_rate: 24000,
                channels: 1,
                message: Some("Web Speech API jest odtwarzane bezpośrednio przez silnik mowy przeglądarki".to_string()),
            });
        }

        // 2. Jeśli dostępna jest natywna wtyczka C-ABI w folderze plugins/, uruchamiamy ją priorytetowo!
        let mgr = get_native_plugin_manager();
        if mgr.has_tts(provider) {
            let text_owned = trimmed_text.to_string();
            let lang_owned = lang.to_string();
            let voice_owned = if voice != "default" && !voice.trim().is_empty() {
                voice.to_string()
            } else if provider == "piper_tts" {
                if !tts_cfg.piper_voice.trim().is_empty() {
                    tts_cfg.piper_voice.clone()
                } else {
                    "pl_PL-gosia-medium".to_string()
                }
            } else if provider == "openai_tts" {
                if !tts_cfg.openai_voice.is_empty() {
                    tts_cfg.openai_voice.clone()
                } else {
                    "alloy".to_string()
                }
            } else {
                String::new()
            };

            let plugin_key = provider.to_string();
            let piper_dir = tts_cfg.piper_models_dir.clone();
            let pocket_tier = tts_cfg.pocket_tier.clone();
            let pocket_dir = tts_cfg.pocket_models_dir.clone();
            let openai_key = if !tts_cfg.openai_api_key.trim().is_empty() {
                tts_cfg.openai_api_key.clone()
            } else if !app_settings.llm.api_key.trim().is_empty() {
                app_settings.llm.api_key.clone()
            } else {
                app_settings.translation.openai_api_key.clone()
            };
            let openai_model = if !tts_cfg.openai_model.is_empty() {
                tts_cfg.openai_model.clone()
            } else if !app_settings.llm.tts_model.is_empty() {
                app_settings.llm.tts_model.clone()
            } else {
                "tts-1".to_string()
            };
            let openai_voice = if !tts_cfg.openai_voice.is_empty() {
                tts_cfg.openai_voice.clone()
            } else {
                "alloy".to_string()
            };
            let custom_endpoint = tts_cfg.custom_endpoint.clone();
            let custom_model = if !tts_cfg.custom_model.is_empty() {
                tts_cfg.custom_model.clone()
            } else {
                "kokoro".to_string()
            };

            return tokio::task::spawn_blocking(move || {
                let mgr = get_native_plugin_manager();
                let mut engine = mgr.create_tts(&plugin_key).ok_or_else(|| {
                    format!("Wtyczka syntezy mowy (TTS) '{}' nie została znaleziona w folderze plugins/", plugin_key)
                })?;

                let config_json = serde_json::json!({
                    "voice": voice_owned,
                    "speed": speed,
                    "piper_models_dir": piper_dir,
                    "model_tier": pocket_tier,
                    "pocket_models_dir": pocket_dir,
                    "openai_api_key": openai_key,
                    "openai_model": openai_model,
                    "openai_voice": openai_voice,
                    "custom_endpoint": custom_endpoint,
                    "custom_model": custom_model,
                })
                .to_string();

                let _ = engine.init(RStr::from(config_json.as_str()));

                let result = engine.synthesize(
                    RStr::from(text_owned.as_str()),
                    RStr::from(lang_owned.as_str()),
                    RStr::from(voice_owned.as_str()),
                );

                match result {
                    RResult::ROk(json_str) => {
                        if let Ok(resp) = serde_json::from_str::<TtsAudioResult>(json_str.as_str()) {
                            if resp.audio_base64.trim().is_empty() && plugin_key == "piper_tts" {
                                if let Some(cli_res) = try_synthesize_with_piper_cli(&text_owned, &voice_owned, &piper_dir) {
                                    return Ok(cli_res);
                                }
                            }
                            Ok(resp)
                        } else {
                            Ok(TtsAudioResult {
                                audio_base64: json_str.as_str().to_string(),
                                format: "wav".to_string(),
                                sample_rate: 22050,
                                channels: 1,
                                message: None,
                            })
                        }
                    }
                    RResult::RErr(err) => {
                        if plugin_key == "piper_tts" {
                            if let Some(cli_res) = try_synthesize_with_piper_cli(&text_owned, &voice_owned, &piper_dir) {
                                return Ok(cli_res);
                            }
                        }
                        Err(format!("Błąd syntezy mowy wtyczki '{}': {}", plugin_key, err))
                    }
                }
            })
            .await
            .map_err(|e| format!("Błąd zadania syntezy mowy: {}", e))?;
        }

        // 3. Fallback awaryjny (gdyby biblioteki .dll w folderze plugins/ nie zostały skompilowane)
        match provider {
            "openai" | "openai_tts" => {
                let api_key = if !tts_cfg.openai_api_key.trim().is_empty() {
                    &tts_cfg.openai_api_key
                } else if !app_settings.llm.api_key.trim().is_empty() {
                    &app_settings.llm.api_key
                } else {
                    &app_settings.translation.openai_api_key
                };

                if api_key.trim().is_empty() {
                    return Err("Brak klucza API dla OpenAI TTS. Uzupełnij go w zakładce Synteza mowy lub Modele LLM & AI.".to_string());
                }

                let voice_to_use = if !voice.is_empty() && voice != "default" {
                    voice
                } else if !tts_cfg.openai_voice.is_empty() {
                    &tts_cfg.openai_voice
                } else {
                    "alloy"
                };

                let model_to_use = if !tts_cfg.openai_model.is_empty() {
                    &tts_cfg.openai_model
                } else if !app_settings.llm.tts_model.is_empty() {
                    &app_settings.llm.tts_model
                } else {
                    "tts-1"
                };

                let request_payload = serde_json::json!({
                    "model": model_to_use,
                    "input": trimmed_text,
                    "voice": voice_to_use,
                    "response_format": "mp3",
                    "speed": speed.clamp(0.25, 4.0),
                });

                let response = self
                    .http_client
                    .post("https://api.openai.com/v1/audio/speech")
                    .header("Authorization", format!("Bearer {}", api_key.trim()))
                    .header("Content-Type", "application/json")
                    .json(&request_payload)
                    .send()
                    .await
                    .map_err(|e| format!("Błąd połączenia z OpenAI TTS: {}", e))?;

                let status = response.status();
                if !status.is_success() {
                    let err_body = response.text().await.unwrap_or_default();
                    return Err(format!("OpenAI TTS zwróciło błąd (HTTP {}): {}", status, err_body));
                }

                let bytes = response
                    .bytes()
                    .await
                    .map_err(|e| format!("Błąd pobierania audio z OpenAI TTS: {}", e))?;

                let b64 = STANDARD.encode(&bytes);

                Ok(TtsAudioResult {
                    audio_base64: b64,
                    format: "mp3".to_string(),
                    sample_rate: 24000,
                    channels: 1,
                    message: None,
                })
            }
            "custom_http" | "custom_http_tts" => {
                let endpoint = tts_cfg.custom_endpoint.trim();
                if endpoint.is_empty() {
                    return Err("Adres własnego endpointu HTTP TTS jest pusty. Skonfiguruj go w ustawieniach TTS.".to_string());
                }

                let model = if !tts_cfg.custom_model.trim().is_empty() {
                    tts_cfg.custom_model.trim()
                } else {
                    "tts-1"
                };

                let voice_to_use = if !voice.is_empty() && voice != "default" {
                    voice
                } else {
                    "alloy"
                };

                let request_payload = serde_json::json!({
                    "model": model,
                    "input": trimmed_text,
                    "voice": voice_to_use,
                    "response_format": "mp3",
                    "speed": speed.clamp(0.25, 4.0),
                });

                let mut req = self
                    .http_client
                    .post(endpoint)
                    .header("Content-Type", "application/json");

                if !tts_cfg.openai_api_key.trim().is_empty() {
                    req = req.header("Authorization", format!("Bearer {}", tts_cfg.openai_api_key.trim()));
                }

                let response = req
                    .json(&request_payload)
                    .send()
                    .await
                    .map_err(|e| format!("Błąd połączenia z własnym serwerem TTS ({}): {}", endpoint, e))?;

                let status = response.status();
                if !status.is_success() {
                    let err_body = response.text().await.unwrap_or_default();
                    return Err(format!("Własny serwer TTS zwrócił błąd (HTTP {}): {}", status, err_body));
                }

                let bytes = response
                    .bytes()
                    .await
                    .map_err(|e| format!("Błąd odczytu strumienia audio z własnego TTS: {}", e))?;

                let b64 = STANDARD.encode(&bytes);

                Ok(TtsAudioResult {
                    audio_base64: b64,
                    format: "mp3".to_string(),
                    sample_rate: 24000,
                    channels: 1,
                    message: None,
                })
            }
            plugin_id => {
                // Native C-ABI plugin (np. piper_tts, pocket_tts)
                let text_owned = trimmed_text.to_string();
                let lang_owned = lang.to_string();
                let voice_owned = if voice != "default" && !voice.trim().is_empty() {
                    voice.to_string()
                } else if plugin_id == "piper_tts" {
                    if !tts_cfg.piper_voice.trim().is_empty() {
                        tts_cfg.piper_voice.clone()
                    } else {
                        "pl_PL-gosia-medium".to_string()
                    }
                } else {
                    String::new()
                };

                let plugin_key = plugin_id.to_string();
                let piper_dir = tts_cfg.piper_models_dir.clone();
                let pocket_dir = tts_cfg.pocket_models_dir.clone();
                let pocket_tier = tts_cfg.pocket_tier.clone();

                tokio::task::spawn_blocking(move || {
                    if plugin_key == "piper_tts" {
                        if let Some(cli_res) = try_synthesize_with_piper_cli(&text_owned, &voice_owned, &piper_dir) {
                            return Ok(cli_res);
                        }
                    }

                    let mgr = get_native_plugin_manager();
                    let mut engine = mgr.create_tts(&plugin_key).ok_or_else(|| {
                        format!("Wtyczka syntezy mowy (TTS) '{}' nie została znaleziona w folderze plugins/", plugin_key)
                    })?;

                    let config_json = serde_json::json!({
                        "voice": voice_owned,
                        "speed": speed,
                        "piper_models_dir": piper_dir,
                        "pocket_models_dir": pocket_dir,
                        "model_tier": pocket_tier,
                    })
                    .to_string();

                    let _ = engine.init(RStr::from(config_json.as_str()));

                    let result = engine.synthesize(
                        RStr::from(text_owned.as_str()),
                        RStr::from(lang_owned.as_str()),
                        RStr::from(voice_owned.as_str()),
                    );

                    match result {
                        RResult::ROk(json_str) => {
                            if let Ok(resp) = serde_json::from_str::<TtsAudioResult>(json_str.as_str()) {
                                if resp.audio_base64.trim().is_empty() && plugin_key == "piper_tts" {
                                    if let Some(cli_res) = try_synthesize_with_piper_cli(&text_owned, &voice_owned, &piper_dir) {
                                        return Ok(cli_res);
                                    }
                                }
                                Ok(resp)
                            } else {
                                Ok(TtsAudioResult {
                                    audio_base64: json_str.as_str().to_string(),
                                    format: "wav".to_string(),
                                    sample_rate: 22050,
                                    channels: 1,
                                    message: None,
                                })
                            }
                        }
                        RResult::RErr(err) => {
                            if plugin_key == "piper_tts" {
                                if let Some(cli_res) = try_synthesize_with_piper_cli(&text_owned, &voice_owned, &piper_dir) {
                                    return Ok(cli_res);
                                }
                            }
                            Err(format!("Błąd syntezy mowy wtyczki '{}': {}", plugin_key, err))
                        }
                    }
                })
                .await
                .map_err(|e| format!("Błąd zadania syntezy mowy: {}", e))?
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_web_speech_returns_client_indicator() {
        let temp_dir = std::env::temp_dir().join(format!("visiglot_tts_test_{}", uuid::Uuid::new_v4()));
        let sm = Arc::new(SettingsManager::new(temp_dir.clone()));
        let manager = TtsManager::new(sm);

        let res = manager
            .synthesize("Witaj świecie", "pl", Some("web_speech"), None, None)
            .await
            .expect("web_speech synthesis");

        assert_eq!(res.format, "web_speech");
        assert!(res.message.is_some());

        let _ = std::fs::remove_dir_all(temp_dir);
    }

    #[tokio::test]
    async fn test_empty_text_returns_error() {
        let temp_dir = std::env::temp_dir().join(format!("visiglot_tts_test_{}", uuid::Uuid::new_v4()));
        let sm = Arc::new(SettingsManager::new(temp_dir.clone()));
        let manager = TtsManager::new(sm);

        let res = manager
            .synthesize("   ", "pl", Some("web_speech"), None, None)
            .await;

        assert!(res.is_err());
        assert_eq!(res.unwrap_err(), "Tekst do syntezy mowy jest pusty");

        let _ = std::fs::remove_dir_all(temp_dir);
    }
}
