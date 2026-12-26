/// Returns canonical 2-letter Whisper language code or None for auto-detect.
pub fn to_whisper_lang(lang: &str) -> Option<&'static str> {
    let clean = lang.trim().to_lowercase();
    if clean == "auto" || clean.is_empty() {
        return None;
    }
    match clean.as_str() {
        "pl" | "pol" | "polish" => Some("pl"),
        "en" | "eng" | "english" => Some("en"),
        "de" | "ger" | "german" => Some("de"),
        "fr" | "fre" | "fra" | "french" => Some("fr"),
        "es" | "spa" | "spanish" => Some("es"),
        "it" | "ita" | "italian" => Some("it"),
        "ja" | "jpn" | "japanese" => Some("ja"),
        "zh" | "chi" | "zho" | "chinese" | "zh-cn" | "zh-tw" => Some("zh"),
        "ko" | "kor" | "korean" => Some("ko"),
        "ru" | "rus" | "russian" => Some("ru"),
        "uk" | "ukr" | "ukrainian" => Some("uk"),
        "cs" | "cze" | "ces" | "czech" => Some("cs"),
        "sk" | "slo" | "slk" | "slovak" => Some("sk"),
        other => {
            if other.len() == 2 {
                match other {
                    "pt" => Some("pt"),
                    "nl" => Some("nl"),
                    "tr" => Some("tr"),
                    "sv" => Some("sv"),
                    "ar" => Some("ar"),
                    "hi" => Some("hi"),
                    _ => None,
                }
            } else {
                None
            }
        }
    }
}

/// Returns the MIME content-type for standard audio extensions.
pub fn audio_mime_type(format: &str) -> &'static str {
    match format.trim().to_lowercase().as_str() {
        "wav" => "audio/wav",
        "mp3" => "audio/mpeg",
        "ogg" => "audio/ogg",
        "webm" => "audio/webm",
        "m4a" => "audio/mp4",
        _ => "application/octet-stream",
    }
}

#[cfg(feature = "whisper_client")]
use crate::SpeechEngine;
#[cfg(feature = "whisper_client")]
use abi_stable::std_types::{RBoxError, ROk, RResult, RSlice, RStr, RString};
#[cfg(feature = "whisper_client")]
use serde::Deserialize;

#[cfg(feature = "whisper_client")]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum WhisperProviderKind {
    OpenAi,
    Groq,
    Custom,
}

#[cfg(feature = "whisper_client")]
#[derive(Clone, Debug, Deserialize, Default)]
pub struct WhisperEngineConfig {
    #[serde(default)]
    pub openai_api_key: String,
    #[serde(default)]
    pub fallback_openai_api_key: String,
    #[serde(default)]
    pub openai_api_url: String,
    #[serde(default)]
    pub fallback_openai_api_url: String,
    #[serde(default)]
    pub groq_api_key: String,
    #[serde(default)]
    pub custom_endpoint: String,
    #[serde(default)]
    pub custom_model: String,
}

#[cfg(feature = "whisper_client")]
pub struct GenericWhisperEngine {
    client: reqwest::blocking::Client,
    config: WhisperEngineConfig,
    kind: WhisperProviderKind,
}

#[cfg(feature = "whisper_client")]
impl GenericWhisperEngine {
    pub fn new(kind: WhisperProviderKind) -> Self {
        Self {
            client: reqwest::blocking::Client::new(),
            config: WhisperEngineConfig::default(),
            kind,
        }
    }

    pub fn openai() -> Self {
        Self::new(WhisperProviderKind::OpenAi)
    }

    pub fn groq() -> Self {
        Self::new(WhisperProviderKind::Groq)
    }

    pub fn custom() -> Self {
        Self::new(WhisperProviderKind::Custom)
    }

    pub fn config(&self) -> &WhisperEngineConfig {
        &self.config
    }

    pub fn kind(&self) -> WhisperProviderKind {
        self.kind
    }
}

#[cfg(feature = "whisper_client")]
impl SpeechEngine for GenericWhisperEngine {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        crate::init_json_config(&mut self.config, config_json)
    }

    fn transcribe(
        &self,
        audio_bytes: RSlice<'_, u8>,
        format: RStr<'_>,
        lang: RStr<'_>,
    ) -> RResult<RString, RBoxError> {
        let (endpoint, api_key, model, provider_name) = match self.kind {
            WhisperProviderKind::OpenAi => {
                let key = if !self.config.openai_api_key.trim().is_empty() {
                    self.config.openai_api_key.trim()
                } else if !self.config.fallback_openai_api_key.trim().is_empty() {
                    self.config.fallback_openai_api_key.trim()
                } else {
                    return RResult::RErr(RBoxError::new(std::io::Error::new(
                        std::io::ErrorKind::NotFound,
                        "Brak klucza API OpenAI w ustawieniach",
                    )));
                };

                let base_url = if !self.config.openai_api_url.trim().is_empty() {
                    self.config.openai_api_url.trim()
                } else if !self.config.fallback_openai_api_url.trim().is_empty() {
                    self.config.fallback_openai_api_url.trim()
                } else {
                    "https://api.openai.com/v1"
                };

                let ep = if base_url.ends_with("/audio/transcriptions") {
                    base_url.to_string()
                } else {
                    format!("{}/audio/transcriptions", base_url.trim_end_matches('/'))
                };

                (
                    ep,
                    Some(key.to_string()),
                    "whisper-1".to_string(),
                    "OpenAI Whisper",
                )
            }
            WhisperProviderKind::Groq => {
                let key = if !self.config.groq_api_key.trim().is_empty() {
                    self.config.groq_api_key.trim()
                } else if !self.config.openai_api_key.trim().is_empty() {
                    self.config.openai_api_key.trim()
                } else {
                    return RResult::RErr(RBoxError::new(std::io::Error::new(
                        std::io::ErrorKind::NotFound,
                        "Brak klucza API Groq w ustawieniach",
                    )));
                };

                (
                    "https://api.groq.com/openai/v1/audio/transcriptions".to_string(),
                    Some(key.to_string()),
                    "whisper-large-v3-turbo".to_string(),
                    "Groq Whisper",
                )
            }
            WhisperProviderKind::Custom => {
                let ep = if !self.config.custom_endpoint.trim().is_empty() {
                    self.config.custom_endpoint.trim().to_string()
                } else {
                    "https://api.groq.com/openai/v1/audio/transcriptions".to_string()
                };

                let mdl = if !self.config.custom_model.trim().is_empty() {
                    self.config.custom_model.trim().to_string()
                } else {
                    "whisper-large-v3-turbo".to_string()
                };

                let key = if !self.config.openai_api_key.trim().is_empty() {
                    Some(self.config.openai_api_key.trim().to_string())
                } else if !self.config.groq_api_key.trim().is_empty() {
                    Some(self.config.groq_api_key.trim().to_string())
                } else {
                    None
                };

                (ep, key, mdl, "Custom Whisper")
            }
        };

        match execute_whisper_transcription(
            &self.client,
            &endpoint,
            api_key.as_deref(),
            &model,
            audio_bytes.as_slice(),
            format.as_str(),
            lang.as_str(),
            provider_name,
        ) {
            Ok(text) => ROk(RString::from(text)),
            Err(e) => RResult::RErr(crate::sdk_err(e)),
        }
    }
}

#[cfg(feature = "whisper_client")]
#[allow(clippy::too_many_arguments)]
pub fn execute_whisper_transcription(
    client: &reqwest::blocking::Client,
    endpoint: &str,
    api_key: Option<&str>,
    model: &str,
    audio_bytes: &[u8],
    format: &str,
    lang: &str,
    provider_name: &str,
) -> Result<String, String> {
    use reqwest::blocking::multipart::{Form, Part};
    use serde_json::Value;

    let fmt_str = format.to_lowercase();
    let mime_type = audio_mime_type(&fmt_str);
    let filename = format!("audio.{}", fmt_str);

    let part = Part::bytes(audio_bytes.to_vec())
        .file_name(filename)
        .mime_str(mime_type)
        .map_err(|e| format!("Błąd przygotowania danych audio: {}", e))?;

    let mut form = Form::new()
        .part("file", part)
        .text("model", model.to_string())
        .text("response_format", "json");

    if let Some(w_lang) = to_whisper_lang(lang) {
        form = form.text("language", w_lang.to_string());
    }

    let mut req = client.post(endpoint).multipart(form);
    if let Some(key) = api_key {
        let trimmed = key.trim();
        if !trimmed.is_empty() {
            req = req.bearer_auth(trimmed);
        }
    }

    let resp = req
        .send()
        .map_err(|e| format!("Błąd zapytania {}: {}", provider_name, e))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let err_body = resp.text().unwrap_or_default();
        return Err(format!(
            "{} zwróciło błąd {}: {}",
            provider_name, status, err_body
        ));
    }

    let json: Value = resp
        .json()
        .map_err(|e| format!("Błąd parsowania odpowiedzi JSON {}: {}", provider_name, e))?;

    if let Some(text) = json.get("text").and_then(|t| t.as_str()) {
        Ok(text.trim().to_string())
    } else {
        Err(format!("Brak pola 'text' w odpowiedzi {}", provider_name))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_to_whisper_lang() {
        assert_eq!(to_whisper_lang("auto"), None);
        assert_eq!(to_whisper_lang(""), None);
        assert_eq!(to_whisper_lang("pl"), Some("pl"));
        assert_eq!(to_whisper_lang("POLISH"), Some("pl"));
        assert_eq!(to_whisper_lang("en"), Some("en"));
        assert_eq!(to_whisper_lang("eng"), Some("en"));
        assert_eq!(to_whisper_lang("zh-cn"), Some("zh"));
    }

    #[test]
    fn test_audio_mime_type() {
        assert_eq!(audio_mime_type("wav"), "audio/wav");
        assert_eq!(audio_mime_type("mp3"), "audio/mpeg");
        assert_eq!(audio_mime_type("ogg"), "audio/ogg");
        assert_eq!(audio_mime_type("webm"), "audio/webm");
        assert_eq!(audio_mime_type("m4a"), "audio/mp4");
        assert_eq!(audio_mime_type("unknown"), "application/octet-stream");
    }

    #[cfg(feature = "whisper_client")]
    #[test]
    fn test_generic_whisper_engine_init_and_missing_keys() {
        let mut openai_engine = GenericWhisperEngine::openai();
        assert_eq!(openai_engine.kind(), WhisperProviderKind::OpenAi);
        let res_err =
            openai_engine.transcribe(RSlice::from_slice(&[]), RStr::from("wav"), RStr::from("en"));
        assert!(res_err.is_err());
        assert!(
            res_err
                .unwrap_err()
                .to_string()
                .contains("Brak klucza API OpenAI w ustawieniach")
        );

        let cfg = r#"{"openai_api_key":"sk-key-123","openai_api_url":"https://api.openai.com/v1"}"#;
        assert!(openai_engine.init(RStr::from(cfg)).is_ok());
        assert_eq!(openai_engine.config().openai_api_key, "sk-key-123");

        let groq_engine = GenericWhisperEngine::groq();
        assert_eq!(groq_engine.kind(), WhisperProviderKind::Groq);
        let groq_err =
            groq_engine.transcribe(RSlice::from_slice(&[]), RStr::from("wav"), RStr::from("en"));
        assert!(groq_err.is_err());
        assert!(
            groq_err
                .unwrap_err()
                .to_string()
                .contains("Brak klucza API Groq w ustawieniach")
        );

        let mut custom_engine = GenericWhisperEngine::custom();
        assert_eq!(custom_engine.kind(), WhisperProviderKind::Custom);
        let custom_cfg =
            r#"{"custom_endpoint":"http://localhost:8000/v1","custom_model":"custom-m"}"#;
        assert!(custom_engine.init(RStr::from(custom_cfg)).is_ok());
        assert_eq!(
            custom_engine.config().custom_endpoint,
            "http://localhost:8000/v1"
        );
        assert_eq!(custom_engine.config().custom_model, "custom-m");
    }
}
