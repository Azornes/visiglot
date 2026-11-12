use abi_stable::{
    export_root_module,
    prefix_type::PrefixTypeTrait,
    sabi_extern_fn,
    sabi_trait::TD_Opaque,
    std_types::{RBoxError, ROk, ROption, RResult, RStr, RString},
};
use ocr_translator_sdk::*;
use reqwest::blocking::Client;
use serde::Deserialize;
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

        let resp = match execute_openai_tts(
            &self.client,
            OpenAiTtsRequest {
                endpoint,
                api_key: Some(self.config.openai_api_key.as_str()),
                model: model_to_use,
                text: trimmed_text,
                voice: voice_to_use,
                speed: self.config.speed,
                provider_label: "Serwer TTS",
            },
        ) {
            Ok(r) => r,
            Err(e) => return RResult::RErr(RBoxError::new(e)),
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
    use base64::{Engine, engine::general_purpose::STANDARD};

    #[test]
    fn test_custom_http_tts_plugin_init() {
        let mut plugin = CustomHttpTtsPlugin::new();
        let cfg = r#"{"custom_endpoint":"http://localhost:8880/v1/audio/speech","custom_model":"kokoro","speed":1.0}"#;
        assert!(plugin.init(RStr::from(cfg)).is_ok());
        assert_eq!(plugin.config.custom_endpoint, "http://localhost:8880/v1/audio/speech");
        assert_eq!(plugin.config.custom_model, "kokoro");
        assert_eq!(plugin.config.speed, 1.0);
    }

    #[test]
    fn test_custom_http_tts_empty_text_and_mock_server() {
        use std::io::{Read, Write};
        use std::net::TcpListener;

        let plugin = CustomHttpTtsPlugin::new();
        assert!(plugin
            .synthesize(RStr::from("   "), RStr::from("en"), RStr::from(""))
            .is_err());

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let handle = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut buf = [0u8; 4096];
            let n = stream.read(&mut buf).unwrap();
            let req = String::from_utf8_lossy(&buf[..n]).to_string();
            let body = req.split("\r\n\r\n").nth(1).unwrap_or("").to_string();
            let payload = b"FAKE_MP3";
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                payload.len()
            );
            stream.write_all(resp.as_bytes()).unwrap();
            stream.write_all(payload).unwrap();
            (req, body)
        });

        let mut plugin = CustomHttpTtsPlugin::new();
        let cfg = serde_json::json!({
            "custom_endpoint": format!("http://{}/v1/audio/speech", addr),
            "custom_model": "kokoro",
            "openai_api_key": "secret-token",
            "speed": 9.0
        })
        .to_string();
        plugin.init(RStr::from(cfg.as_str())).unwrap();

        let res = plugin
            .synthesize(RStr::from("Hello"), RStr::from("en"), RStr::from("nova"))
            .unwrap();
        let (raw_req, body) = handle.join().unwrap();
        assert!(raw_req.to_lowercase().contains("authorization: bearer secret-token"));
        let sent: serde_json::Value = serde_json::from_str(&body).unwrap();
        assert_eq!(sent["model"], "kokoro");
        assert_eq!(sent["input"], "Hello");
        assert_eq!(sent["voice"], "nova");
        assert_eq!(sent["response_format"], "mp3");
        assert_eq!(sent["speed"], 4.0);

        let parsed: TtsAudioResponse = serde_json::from_str(res.as_str()).unwrap();
        assert_eq!(parsed.format, "mp3");
        assert_eq!(parsed.sample_rate, 24000);
        assert_eq!(parsed.channels, 1);
        assert_eq!(STANDARD.decode(&parsed.audio_base64).unwrap(), b"FAKE_MP3");
    }
}
