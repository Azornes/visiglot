use abi_stable::{
    export_root_module,
    prefix_type::PrefixTypeTrait,
    sabi_extern_fn,
    sabi_trait::TD_Opaque,
    std_types::{RBoxError, ROk, ROption, RResult, RSlice, RSome, RStr, RString},
};
use ocr_translator_sdk::*;
use reqwest::blocking::multipart::{Form, Part};
use reqwest::blocking::Client;
use serde::Deserialize;
use serde_json::Value;

#[derive(Default, Deserialize)]
struct OpenAiSpeechConfig {
    #[serde(default)]
    openai_api_key: String,
    #[serde(default)]
    openai_api_url: String,
    #[serde(default)]
    fallback_openai_api_key: String,
    #[serde(default)]
    fallback_openai_api_url: String,
}

pub struct OpenAiWhisperPlugin {
    client: Client,
    config: OpenAiSpeechConfig,
}

impl OpenAiWhisperPlugin {
    pub fn new() -> Self {
        Self {
            client: Client::new(),
            config: OpenAiSpeechConfig::default(),
        }
    }

    fn to_whisper_lang(lang: &str) -> Option<&'static str> {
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
            _ => None,
        }
    }
}

impl SpeechEngine for OpenAiWhisperPlugin {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        if !config_json.is_empty() {
            if let Ok(cfg) = serde_json::from_str::<OpenAiSpeechConfig>(config_json.as_str()) {
                self.config = cfg;
            }
        }
        ROk(())
    }

    fn transcribe(
        &self,
        audio_bytes: RSlice<'_, u8>,
        format: RStr<'_>,
        lang: RStr<'_>,
    ) -> RResult<RString, RBoxError> {
        let api_key = if !self.config.openai_api_key.trim().is_empty() {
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

        let endpoint = if base_url.ends_with("/audio/transcriptions") {
            base_url.to_string()
        } else {
            format!("{}/audio/transcriptions", base_url.trim_end_matches('/'))
        };

        let fmt_str = format.as_str().to_lowercase();
        let mime_type = match fmt_str.as_str() {
            "wav" => "audio/wav",
            "mp3" => "audio/mpeg",
            "ogg" => "audio/ogg",
            "webm" => "audio/webm",
            "m4a" => "audio/mp4",
            _ => "application/octet-stream",
        };

        let filename = format!("audio.{}", fmt_str);
        let part = match Part::bytes(audio_bytes.as_slice().to_vec())
            .file_name(filename)
            .mime_str(mime_type)
        {
            Ok(p) => p,
            Err(e) => {
                return RResult::RErr(RBoxError::new(std::io::Error::new(
                    std::io::ErrorKind::Other,
                    format!("Błąd przygotowania danych audio: {}", e),
                )))
            }
        };

        let mut form = Form::new()
            .part("file", part)
            .text("model", "whisper-1")
            .text("response_format", "json");

        if let Some(w_lang) = Self::to_whisper_lang(lang.as_str()) {
            form = form.text("language", w_lang.to_string());
        }

        let resp = match self
            .client
            .post(&endpoint)
            .bearer_auth(api_key)
            .multipart(form)
            .send()
        {
            Ok(r) => r,
            Err(e) => {
                return RResult::RErr(RBoxError::new(std::io::Error::new(
                    std::io::ErrorKind::Other,
                    format!("Błąd zapytania OpenAI Whisper: {}", e),
                )))
            }
        };

        if !resp.status().is_success() {
            let status = resp.status();
            let err_body = resp.text().unwrap_or_default();
            return RResult::RErr(RBoxError::new(std::io::Error::new(
                std::io::ErrorKind::Other,
                format!("OpenAI Whisper zwróciło błąd {}: {}", status, err_body),
            )));
        }

        let json: Value = match resp.json() {
            Ok(j) => j,
            Err(e) => {
                return RResult::RErr(RBoxError::new(std::io::Error::new(
                    std::io::ErrorKind::Other,
                    format!("Błąd parsowania odpowiedzi JSON OpenAI: {}", e),
                )))
            }
        };

        if let Some(text) = json.get("text").and_then(|t| t.as_str()) {
            ROk(RString::from(text.trim()))
        } else {
            RResult::RErr(RBoxError::new(std::io::Error::new(
                std::io::ErrorKind::Other,
                "Brak pola 'text' w odpowiedzi OpenAI Whisper",
            )))
        }
    }
}

#[export_root_module]
pub fn get_library() -> PluginModule_Ref {
    PluginModule {
        plugin_name,
        create_ocr: default_create_ocr,
        create_translator: default_create_translator,
        create_speech,
        create_text_hook: default_create_text_hook,
    }
    .leak_into_prefix()
}

#[sabi_extern_fn]
pub fn plugin_name() -> RStr<'static> {
    RStr::from("OpenAI Whisper STT")
}

#[sabi_extern_fn]
pub fn create_speech() -> ROption<SpeechEngineBox> {
    RSome(SpeechEngine_TO::from_value(OpenAiWhisperPlugin::new(), TD_Opaque))
}
