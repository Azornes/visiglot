use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct TtsAudioResponse {
    pub format: String,
    pub sample_rate: u32,
    pub channels: u16,
    pub audio_base64: String,
    #[serde(default)]
    pub message: Option<String>,
}

/// Tworzy standardowy 44-bajtowy nagłówek WAV RIFF + próbki 16-bit PCM mono.
pub fn create_wav_pcm16_mono(pcm_samples: &[i16], sample_rate: u32) -> Vec<u8> {
    let channels: u16 = 1;
    let bits_per_sample: u16 = 16;
    let byte_rate = sample_rate * channels as u32 * (bits_per_sample as u32 / 8);
    let block_align = channels * (bits_per_sample / 8);
    let data_size = (pcm_samples.len() * 2) as u32;
    let chunk_size = 36 + data_size;

    let mut wav = Vec::with_capacity(44 + data_size as usize);
    wav.extend_from_slice(b"RIFF");
    wav.extend_from_slice(&chunk_size.to_le_bytes());
    wav.extend_from_slice(b"WAVE");
    wav.extend_from_slice(b"fmt ");
    wav.extend_from_slice(&16u32.to_le_bytes()); // subchunk1 size (16 for PCM)
    wav.extend_from_slice(&1u16.to_le_bytes()); // audio format (1 = PCM)
    wav.extend_from_slice(&channels.to_le_bytes());
    wav.extend_from_slice(&sample_rate.to_le_bytes());
    wav.extend_from_slice(&byte_rate.to_le_bytes());
    wav.extend_from_slice(&block_align.to_le_bytes());
    wav.extend_from_slice(&bits_per_sample.to_le_bytes());
    wav.extend_from_slice(b"data");
    wav.extend_from_slice(&data_size.to_le_bytes());

    for &sample in pcm_samples {
        wav.extend_from_slice(&sample.to_le_bytes());
    }

    wav
}

/// Buduje ujednolicony payload JSON zgodny z OpenAI Audio Speech API (MP3).
pub fn build_openai_tts_payload(
    model: &str,
    text: &str,
    voice: &str,
    speed: f32,
) -> serde_json::Value {
    serde_json::json!({
        "model": model,
        "input": text,
        "voice": voice,
        "response_format": "mp3",
        "speed": speed.clamp(0.25, 4.0),
    })
}

#[cfg(feature = "tts_client")]
pub struct OpenAiTtsRequest<'a> {
    pub endpoint: &'a str,
    pub api_key: Option<&'a str>,
    pub model: &'a str,
    pub text: &'a str,
    pub voice: &'a str,
    pub speed: f32,
    pub provider_label: &'a str,
}

#[cfg(feature = "tts_client")]
pub fn execute_openai_tts(
    client: &reqwest::blocking::Client,
    req: OpenAiTtsRequest<'_>,
) -> Result<TtsAudioResponse, std::io::Error> {
    use base64::{Engine, engine::general_purpose::STANDARD};

    let trimmed_text = req.text.trim();
    if trimmed_text.is_empty() {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "Tekst do syntezy jest pusty",
        ));
    }

    let payload = build_openai_tts_payload(req.model, trimmed_text, req.voice, req.speed);
    let mut http_req = client
        .post(req.endpoint)
        .header("Content-Type", "application/json");

    if let Some(key) = req.api_key.map(str::trim).filter(|k| !k.is_empty()) {
        http_req = http_req.header("Authorization", format!("Bearer {}", key));
    }

    let response = http_req
        .json(&payload)
        .send()
        .map_err(|e| {
            std::io::Error::new(
                std::io::ErrorKind::ConnectionRefused,
                format!("Błąd połączenia z {} ({}): {}", req.provider_label, req.endpoint, e),
            )
        })?;

    let status = response.status();
    if !status.is_success() {
        let err_body = response.text().unwrap_or_default();
        return Err(std::io::Error::other(format!(
            "{} zwróciło błąd (HTTP {}): {}",
            req.provider_label, status, err_body
        )));
    }

    let bytes = response.bytes().map_err(|e| {
        std::io::Error::new(
            std::io::ErrorKind::BrokenPipe,
            format!("Błąd odczytu strumienia audio z {}: {}", req.provider_label, e),
        )
    })?;

    Ok(TtsAudioResponse {
        format: "mp3".to_string(),
        sample_rate: 24000,
        channels: 1,
        audio_base64: STANDARD.encode(&bytes),
        message: None,
    })
}

#[cfg(feature = "tts_client")]
use abi_stable::std_types::{RBoxError, ROk, RResult, RStr, RString};
#[cfg(feature = "tts_client")]
use crate::TtsEngine;
#[cfg(feature = "tts_client")]
use std::time::Duration;

#[cfg(feature = "tts_client")]
fn default_tts_model() -> String {
    "tts-1".to_string()
}

#[cfg(feature = "tts_client")]
fn default_tts_voice() -> String {
    "alloy".to_string()
}

#[cfg(feature = "tts_client")]
fn default_custom_tts_model() -> String {
    "kokoro".to_string()
}

#[cfg(feature = "tts_client")]
fn default_tts_speed() -> f32 {
    1.0
}

#[cfg(feature = "tts_client")]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum HttpTtsProviderKind {
    OpenAi,
    Custom,
}

#[cfg(feature = "tts_client")]
#[derive(Clone, Debug, Deserialize)]
pub struct HttpTtsEngineConfig {
    #[serde(default)]
    pub openai_api_key: String,
    #[serde(default = "default_tts_model")]
    pub openai_model: String,
    #[serde(default = "default_tts_voice")]
    pub openai_voice: String,
    #[serde(default)]
    pub custom_endpoint: String,
    #[serde(default = "default_custom_tts_model")]
    pub custom_model: String,
    #[serde(default = "default_tts_speed")]
    pub speed: f32,
}

#[cfg(feature = "tts_client")]
impl Default for HttpTtsEngineConfig {
    fn default() -> Self {
        Self {
            openai_api_key: String::new(),
            openai_model: default_tts_model(),
            openai_voice: default_tts_voice(),
            custom_endpoint: String::new(),
            custom_model: default_custom_tts_model(),
            speed: default_tts_speed(),
        }
    }
}

#[cfg(feature = "tts_client")]
pub struct GenericHttpTtsEngine {
    client: reqwest::blocking::Client,
    config: HttpTtsEngineConfig,
    kind: HttpTtsProviderKind,
}

#[cfg(feature = "tts_client")]
impl Default for GenericHttpTtsEngine {
    fn default() -> Self {
        Self::new(HttpTtsProviderKind::OpenAi)
    }
}

#[cfg(feature = "tts_client")]
impl GenericHttpTtsEngine {
    pub fn new(kind: HttpTtsProviderKind) -> Self {
        let client = reqwest::blocking::Client::builder()
            .timeout(Duration::from_secs(30))
            .build()
            .unwrap_or_else(|_| reqwest::blocking::Client::new());

        Self {
            client,
            config: HttpTtsEngineConfig::default(),
            kind,
        }
    }

    pub fn openai() -> Self {
        Self::new(HttpTtsProviderKind::OpenAi)
    }

    pub fn custom() -> Self {
        Self::new(HttpTtsProviderKind::Custom)
    }

    pub fn config(&self) -> &HttpTtsEngineConfig {
        &self.config
    }

    pub fn kind(&self) -> HttpTtsProviderKind {
        self.kind
    }
}

#[cfg(feature = "tts_client")]
impl TtsEngine for GenericHttpTtsEngine {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        if !config_json.is_empty() {
            if let Ok(cfg) = serde_json::from_str::<HttpTtsEngineConfig>(config_json.as_str()) {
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

        let (endpoint, api_key, model_to_use, voice_to_use, provider_label) = match self.kind {
            HttpTtsProviderKind::OpenAi => {
                let key = self.config.openai_api_key.trim();
                if key.is_empty() {
                    return RResult::RErr(RBoxError::new(std::io::Error::new(
                        std::io::ErrorKind::NotFound,
                        "Brak klucza API dla OpenAI TTS w konfiguracji",
                    )));
                }

                let voice_val = if !voice.as_str().trim().is_empty() && voice.as_str() != "default" {
                    voice.as_str().trim()
                } else if !self.config.openai_voice.trim().is_empty() {
                    self.config.openai_voice.trim()
                } else {
                    "alloy"
                };

                let model_val = if !self.config.openai_model.trim().is_empty() {
                    self.config.openai_model.trim()
                } else {
                    "tts-1"
                };

                (
                    "https://api.openai.com/v1/audio/speech",
                    Some(key),
                    model_val,
                    voice_val,
                    "OpenAI TTS",
                )
            }
            HttpTtsProviderKind::Custom => {
                let ep = if !self.config.custom_endpoint.trim().is_empty() {
                    self.config.custom_endpoint.trim()
                } else {
                    "http://localhost:8880/v1/audio/speech"
                };

                let voice_val = if !voice.as_str().trim().is_empty() && voice.as_str() != "default" {
                    voice.as_str().trim()
                } else {
                    "alloy"
                };

                let model_val = if !self.config.custom_model.trim().is_empty() {
                    self.config.custom_model.trim()
                } else {
                    "kokoro"
                };

                let key = if !self.config.openai_api_key.trim().is_empty() {
                    Some(self.config.openai_api_key.trim())
                } else {
                    None
                };

                (ep, key, model_val, voice_val, "Serwer TTS")
            }
        };

        let resp = match execute_openai_tts(
            &self.client,
            OpenAiTtsRequest {
                endpoint,
                api_key,
                model: model_to_use,
                text: trimmed_text,
                voice: voice_to_use,
                speed: self.config.speed,
                provider_label,
            },
        ) {
            Ok(r) => r,
            Err(e) => return RResult::RErr(RBoxError::new(e)),
        };

        let json = serde_json::to_string(&resp).unwrap_or_default();
        ROk(RString::from(json))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_create_wav_pcm16_mono_header() {
        let samples = [0i16, 1000, -1000];
        let wav = create_wav_pcm16_mono(&samples, 22050);
        assert_eq!(wav.len(), 44 + samples.len() * 2);
        assert_eq!(&wav[0..4], b"RIFF");
        assert_eq!(&wav[8..12], b"WAVE");
        assert_eq!(&wav[12..16], b"fmt ");
        assert_eq!(&wav[36..40], b"data");
        assert_eq!(u32::from_le_bytes(wav[24..28].try_into().unwrap()), 22050);
    }

    #[test]
    fn test_build_openai_tts_payload_clamps_speed() {
        let low = build_openai_tts_payload("tts-1", "hi", "alloy", 0.01);
        assert_eq!(low["speed"], 0.25);
        let high = build_openai_tts_payload("tts-1", "hi", "alloy", 10.0);
        assert_eq!(high["speed"], 4.0);
        assert_eq!(high["response_format"], "mp3");
    }

    #[cfg(feature = "tts_client")]
    #[test]
    fn test_generic_http_tts_engine_validation() {
        let mut openai_engine = GenericHttpTtsEngine::openai();
        assert_eq!(openai_engine.kind(), HttpTtsProviderKind::OpenAi);
        // Empty text error
        let empty_err = openai_engine.synthesize(RStr::from("   "), RStr::from("en"), RStr::from("alloy"));
        assert!(empty_err.is_err());
        assert!(empty_err.unwrap_err().to_string().contains("Tekst do syntezy jest pusty"));

        // Missing API key error
        let no_key_err = openai_engine.synthesize(RStr::from("Hello world"), RStr::from("en"), RStr::from("alloy"));
        assert!(no_key_err.is_err());
        assert!(no_key_err.unwrap_err().to_string().contains("Brak klucza API dla OpenAI TTS w konfiguracji"));

        let cfg = r#"{"openai_api_key":"sk-tts-test","openai_model":"tts-1-hd","openai_voice":"echo","speed":1.2}"#;
        assert!(openai_engine.init(RStr::from(cfg)).is_ok());
        assert_eq!(openai_engine.config().openai_api_key, "sk-tts-test");
        assert_eq!(openai_engine.config().openai_model, "tts-1-hd");
        assert_eq!(openai_engine.config().openai_voice, "echo");
        assert_eq!(openai_engine.config().speed, 1.2);

        let mut custom_engine = GenericHttpTtsEngine::custom();
        assert_eq!(custom_engine.kind(), HttpTtsProviderKind::Custom);
        let custom_cfg = r#"{"custom_endpoint":"http://localhost:9000/v1/audio/speech","custom_model":"my-kokoro"}"#;
        assert!(custom_engine.init(RStr::from(custom_cfg)).is_ok());
        assert_eq!(custom_engine.config().custom_endpoint, "http://localhost:9000/v1/audio/speech");
        assert_eq!(custom_engine.config().custom_model, "my-kokoro");
    }
}
