use abi_stable::{
    export_root_module,
    prefix_type::PrefixTypeTrait,
    sabi_extern_fn,
    sabi_trait::TD_Opaque,
    std_types::{RBoxError, ROk, ROption, RResult, RSlice, RSome, RStr, RString},
};
use ocr_translator_sdk::*;
use reqwest::blocking::Client;
use serde::Deserialize;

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

        match execute_whisper_transcription(
            &self.client,
            &endpoint,
            Some(api_key),
            "whisper-1",
            audio_bytes.as_slice(),
            format.as_str(),
            lang.as_str(),
            "OpenAI Whisper",
        ) {
            Ok(text) => ROk(RString::from(text)),
            Err(e) => RResult::RErr(RBoxError::new(std::io::Error::new(
                std::io::ErrorKind::Other,
                e,
            ))),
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
        create_tts: default_create_tts,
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
