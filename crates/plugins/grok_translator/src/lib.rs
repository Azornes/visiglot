use abi_stable::{
    export_root_module,
    prefix_type::PrefixTypeTrait,
    sabi_extern_fn,
    sabi_trait::TD_Opaque,
    std_types::{RBoxError, RNone, ROk, ROption, RResult, RSome, RStr, RString},
};
use ocr_translator_sdk::*;
use reqwest::blocking::Client;
use serde::Deserialize;

#[derive(Default, Deserialize)]
struct GrokConfig {
    #[serde(default)]
    openai_api_key: String,
    #[serde(default)]
    prompt_prefix: String,
}

pub struct GrokTranslator {
    client: Client,
    config: GrokConfig,
}

impl TranslatorEngine for GrokTranslator {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        if !config_json.is_empty() {
            if let Ok(cfg) = serde_json::from_str::<GrokConfig>(config_json.as_str()) {
                self.config = cfg;
            }
        }
        ROk(())
    }

    fn translate(&self, text: RStr<'_>, from: RStr<'_>, to: RStr<'_>) -> RResult<RString, RBoxError> {
        let key = self.config.openai_api_key.trim();

        if !key.is_empty() {
            let user_content = if !self.config.prompt_prefix.is_empty() {
                format!("{}: {}", self.config.prompt_prefix, text.as_str())
            } else {
                text.as_str().to_string()
            };

            let sys_prompt = "You are Grok, an intelligent AI translator. Translate the text accurately into the target language. Preserve line numbers and formatting exactly.";
            match execute_chat_completion(
                &self.client,
                "https://api.x.ai/v1/chat/completions",
                Some(key),
                "grok-beta",
                sys_prompt,
                &user_content,
                0.3,
            ) {
                Ok(translated) => return ROk(RString::from(translated)),
                Err(err) => {
                    return RResult::RErr(RBoxError::new(std::io::Error::new(
                        std::io::ErrorKind::Other,
                        format!("Błąd x.ai Grok API: {}", err),
                    )));
                }
            }
        }

        // Tryb referencyjny / testowy (wyłącznie dla jednostkowych testów ABI ze specyficznym prefiksem TEST)
        if self.config.prompt_prefix == "TEST" {
            let translated = format!("[TEST] [Grok AI ({} -> {})]: {}", from.as_str(), to.as_str(), text.as_str());
            return ROk(RString::from(translated));
        }

        RResult::RErr(RBoxError::new(std::io::Error::new(
            std::io::ErrorKind::NotFound,
            "Brak klucza API x.ai Grok — wpisz klucz API w Ustawieniach (api.x.ai)",
        )))
    }
}

// Rejestracja pliku .dll jako RootModule
#[export_root_module]
pub fn get_library() -> PluginModule_Ref {
    PluginModule {
        plugin_name,
        create_ocr,
        create_translator,
        create_speech: default_create_speech,
        create_text_hook: default_create_text_hook,
        create_tts: default_create_tts,
}
    .leak_into_prefix()
}

#[sabi_extern_fn]
pub fn plugin_name() -> RStr<'static> {
    RStr::from("Grok AI Translator")
}

#[sabi_extern_fn]
pub fn create_ocr() -> ROption<OcrEngineBox> {
    RNone
}

#[sabi_extern_fn]
pub fn create_translator() -> ROption<TranslatorEngineBox> {
    let plugin = GrokTranslator {
        client: Client::new(),
        config: GrokConfig::default(),
    };
    RSome(TranslatorEngine_TO::from_value(plugin, TD_Opaque))
}
