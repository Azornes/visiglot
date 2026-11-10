use abi_stable::{
    export_root_module,
    prefix_type::PrefixTypeTrait,
    sabi_extern_fn,
    sabi_trait::TD_Opaque,
    std_types::{RBoxError, ROk, ROption, RResult, RStr, RString},
};
use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use ocr_translator_sdk::*;
use reqwest::blocking::Client;
use serde::{Deserialize, Serialize};
use std::time::Duration;

#[derive(Default, Deserialize, Clone)]
struct CustomHttpTtsConfig {
    #[serde(default)]
    custom_endpoint: String,
    #[serde(default = "default_model")]
    custom_model: String,
    #[serde(default)]
    openai_api_key: String,
    #[serde(default = "default_speed")]
    speed: f32,
}

fn default_model() -> String {
    "kokoro".to_string()
}

fn default_speed() -> f32 {
    1.0
}

#[derive(Serialize, Deserialize, Debug)]
pub struct TtsAudioResponse {
    pub format: String,
    pub sample_rate: u32,
    pub channels: u16,
    pub audio_base64: String,
    #[serde(default)]
    pub message: Option<String>,
}

pub struct CustomHttpTtsPlugin {
    client: Client,
    config: CustomHttpTtsConfig,
}

impl Default for CustomHttpTtsPlugin {
    fn default() -> Self {
        Self::new()
    }
}

impl CustomHttpTtsPlugin {
    pub fn new() -> Self {
        let client = Client::builder()
            .timeout(Duration::from_secs(30))
            .build()
            .unwrap_or_else(|_| Client::new());

        Self {
            client,
            config: CustomHttpTtsConfig {
                custom_endpoint: String::new(),
                custom_model: default_model(),
                openai_api_key: String::new(),
                speed: 1.0,
            },
        }
    }
}

impl TtsEngine for CustomHttpTtsPlugin {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        if !config_json.is_empty() {
            if let Ok(cfg) = serde_json::from_str::<CustomHttpTtsConfig>(config_json.as_str()) {
                self.config = cfg;
            }
        }
        ROk(())
    }

    fn synthesize(
        &self,
        text: RStr<'_>,
        _lang: RStr<'_>,
        voice: RStr<'_>,
    ) -> RResult<RString, RBoxError> {
        let trimmed_text = text.as_str().trim();
        if trimmed_text.is_empty() {
            return RResult::RErr(RBoxError::new(std::io::Error::new(
                std::io::ErrorKind::InvalidInput,
                "Tekst do syntezy jest pusty",
            )));
        }

        let endpoint = if !self.config.custom_endpoint.trim().is_empty() {
            self.config.custom_endpoint.trim()
        } else {
            "http://localhost:8880/v1/audio/speech"
        };

        let voice_to_use = if !voice.as_str().trim().is_empty() && voice.as_str() != "default" {
            voice.as_str().trim()
        } else {
            "alloy"
        };

        let model_to_use = if !self.config.custom_model.trim().is_empty() {
            self.config.custom_model.trim()
        } else {
            "kokoro"
        };

        let request_payload = serde_json::json!({
            "model": model_to_use,
            "input": trimmed_text,
            "voice": voice_to_use,
            "response_format": "mp3",
            "speed": self.config.speed.clamp(0.25, 4.0),
        });

        let mut req = self
            .client
            .post(endpoint)
            .header("Content-Type", "application/json");

        if !self.config.openai_api_key.trim().is_empty() {
            req = req.header("Authorization", format!("Bearer {}", self.config.openai_api_key.trim()));
        }

        let response = match req.json(&request_payload).send() {
            Ok(resp) => resp,
            Err(e) => {
                return RResult::RErr(RBoxError::new(std::io::Error::new(
                    std::io::ErrorKind::ConnectionRefused,
                    format!("Błąd połączenia z serwerem TTS ({}): {}", endpoint, e),
                )));
            }
        };

        let status = response.status();
        if !status.is_success() {
            let err_body = response.text().unwrap_or_default();
            return RResult::RErr(RBoxError::new(std::io::Error::new(
                std::io::ErrorKind::Other,
                format!("Serwer TTS zwrócił błąd (HTTP {}): {}", status, err_body),
            )));
        }

        let bytes = match response.bytes() {
            Ok(b) => b,
            Err(e) => {
                return RResult::RErr(RBoxError::new(std::io::Error::new(
                    std::io::ErrorKind::BrokenPipe,
                    format!("Błąd pobierania audio z serwera TTS: {}", e),
                )));
            }
        };

        let b64 = STANDARD.encode(&bytes);
        let resp = TtsAudioResponse {
            audio_base64: b64,
            format: "mp3".to_string(),
            sample_rate: 24000,
            channels: 1,
            message: None,
        };

        let json = serde_json::to_string(&resp).unwrap_or_default();
        ROk(RString::from(json))
    }
}

#[sabi_extern_fn]
pub fn plugin_name() -> RStr<'static> {
    RStr::from("custom_http_tts")
}

#[sabi_extern_fn]
pub fn create_tts() -> ROption<TtsEngineBox> {
    ROption::RSome(TtsEngineBox::from_value(
        CustomHttpTtsPlugin::new(),
        TD_Opaque,
    ))
}

#[export_root_module]
pub fn get_library() -> PluginModule_Ref {
    PluginModule {
        plugin_name,
        create_ocr: default_create_ocr,
        create_translator: default_create_translator,
        create_speech: default_create_speech,
        create_text_hook: default_create_text_hook,
        create_tts,
    }
    .leak_into_prefix()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_custom_http_tts_plugin_init() {
        let mut plugin = CustomHttpTtsPlugin::new();
        let cfg = r#"{"custom_endpoint":"http://localhost:8880/v1/audio/speech","custom_model":"kokoro","speed":1.0}"#;
        assert!(plugin.init(RStr::from(cfg)).is_ok());
        assert_eq!(plugin.config.custom_endpoint, "http://localhost:8880/v1/audio/speech");
        assert_eq!(plugin.config.custom_model, "kokoro");
        assert_eq!(plugin.config.speed, 1.0);
    }
}
