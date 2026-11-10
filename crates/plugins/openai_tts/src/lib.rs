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
struct OpenAiTtsConfig {
    #[serde(default)]
    openai_api_key: String,
    #[serde(default = "default_model")]
    openai_model: String,
    #[serde(default = "default_voice")]
    openai_voice: String,
    #[serde(default = "default_speed")]
    speed: f32,
}

fn default_model() -> String {
    "tts-1".to_string()
}

fn default_voice() -> String {
    "alloy".to_string()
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

pub struct OpenAiTtsPlugin {
    client: Client,
    config: OpenAiTtsConfig,
}

impl Default for OpenAiTtsPlugin {
    fn default() -> Self {
        Self::new()
    }
}

impl OpenAiTtsPlugin {
    pub fn new() -> Self {
        let client = Client::builder()
            .timeout(Duration::from_secs(30))
            .build()
            .unwrap_or_else(|_| Client::new());

        Self {
            client,
            config: OpenAiTtsConfig {
                openai_api_key: String::new(),
                openai_model: default_model(),
                openai_voice: default_voice(),
                speed: 1.0,
            },
        }
    }
}

impl TtsEngine for OpenAiTtsPlugin {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        if !config_json.is_empty() {
            if let Ok(cfg) = serde_json::from_str::<OpenAiTtsConfig>(config_json.as_str()) {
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

        let api_key = self.config.openai_api_key.trim();
        if api_key.is_empty() {
            return RResult::RErr(RBoxError::new(std::io::Error::new(
                std::io::ErrorKind::NotFound,
                "Brak klucza API dla OpenAI TTS w konfiguracji",
            )));
        }

        let voice_to_use = if !voice.as_str().trim().is_empty() && voice.as_str() != "default" {
            voice.as_str().trim()
        } else if !self.config.openai_voice.trim().is_empty() {
            self.config.openai_voice.trim()
        } else {
            "alloy"
        };

        let model_to_use = if !self.config.openai_model.trim().is_empty() {
            self.config.openai_model.trim()
        } else {
            "tts-1"
        };

        let request_payload = serde_json::json!({
            "model": model_to_use,
            "input": trimmed_text,
            "voice": voice_to_use,
            "response_format": "mp3",
            "speed": self.config.speed.clamp(0.25, 4.0),
        });

        let response = match self
            .client
            .post("https://api.openai.com/v1/audio/speech")
            .header("Authorization", format!("Bearer {}", api_key))
            .header("Content-Type", "application/json")
            .json(&request_payload)
            .send()
        {
            Ok(resp) => resp,
            Err(e) => {
                return RResult::RErr(RBoxError::new(std::io::Error::new(
                    std::io::ErrorKind::ConnectionRefused,
                    format!("Błąd połączenia z OpenAI TTS: {}", e),
                )));
            }
        };

        let status = response.status();
        if !status.is_success() {
            let err_body = response.text().unwrap_or_default();
            return RResult::RErr(RBoxError::new(std::io::Error::new(
                std::io::ErrorKind::Other,
                format!("OpenAI TTS zwróciło błąd (HTTP {}): {}", status, err_body),
            )));
        }

        let bytes = match response.bytes() {
            Ok(b) => b,
            Err(e) => {
                return RResult::RErr(RBoxError::new(std::io::Error::new(
                    std::io::ErrorKind::BrokenPipe,
                    format!("Błąd pobierania audio z OpenAI TTS: {}", e),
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
    RStr::from("openai_tts")
}

#[sabi_extern_fn]
pub fn create_tts() -> ROption<TtsEngineBox> {
    ROption::RSome(TtsEngineBox::from_value(
        OpenAiTtsPlugin::new(),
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
    fn test_openai_tts_plugin_init() {
        let mut plugin = OpenAiTtsPlugin::new();
        let cfg = r#"{"openai_api_key":"sk-test123","openai_model":"tts-1-hd","openai_voice":"nova","speed":1.2}"#;
        assert!(plugin.init(RStr::from(cfg)).is_ok());
        assert_eq!(plugin.config.openai_api_key, "sk-test123");
        assert_eq!(plugin.config.openai_model, "tts-1-hd");
        assert_eq!(plugin.config.openai_voice, "nova");
        assert_eq!(plugin.config.speed, 1.2);
    }
}
