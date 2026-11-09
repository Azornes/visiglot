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
struct CustomSpeechConfig {
    #[serde(default)]
    custom_endpoint: String,
    #[serde(default)]
    custom_model: String,
    #[serde(default)]
    openai_api_key: String,
    #[serde(default)]
    groq_api_key: String,
}

pub struct CustomWhisperPlugin {
    client: Client,
    config: CustomSpeechConfig,
}

impl CustomWhisperPlugin {
    pub fn new() -> Self {
        Self {
            client: Client::new(),
            config: CustomSpeechConfig::default(),
        }
    }
}

impl SpeechEngine for CustomWhisperPlugin {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        if !config_json.is_empty() {
            if let Ok(cfg) = serde_json::from_str::<CustomSpeechConfig>(config_json.as_str()) {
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
        let endpoint = if !self.config.custom_endpoint.trim().is_empty() {
            self.config.custom_endpoint.trim().to_string()
        } else {
            "https://api.groq.com/openai/v1/audio/transcriptions".to_string()
        };

        let model = if !self.config.custom_model.trim().is_empty() {
            self.config.custom_model.trim().to_string()
        } else {
            "whisper-large-v3-turbo".to_string()
        };

        let api_key = if !self.config.openai_api_key.trim().is_empty() {
            Some(self.config.openai_api_key.trim())
        } else if !self.config.groq_api_key.trim().is_empty() {
            Some(self.config.groq_api_key.trim())
        } else {
            None
        };

        match execute_whisper_transcription(
            &self.client,
            &endpoint,
            api_key,
            &model,
            audio_bytes.as_slice(),
            format.as_str(),
            lang.as_str(),
            "Custom Whisper",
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
    RStr::from("Custom Whisper STT")
}

#[sabi_extern_fn]
pub fn create_speech() -> ROption<SpeechEngineBox> {
    RSome(SpeechEngine_TO::from_value(CustomWhisperPlugin::new(), TD_Opaque))
}
