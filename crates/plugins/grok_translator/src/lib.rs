use abi_stable::{
    export_root_module,
    prefix_type::PrefixTypeTrait,
    sabi_extern_fn,
    sabi_trait::TD_Opaque,
    std_types::{RBoxError, RNone, ROk, ROption, RResult, RSome, RStr, RString},
};
use ocr_translator_sdk::*;
use reqwest::blocking::Client;
use reqwest::header::{HeaderMap, HeaderValue, AUTHORIZATION, CONTENT_TYPE};
use serde::Deserialize;
use serde_json::{json, Value};

#[derive(Default, Deserialize)]
struct GrokConfig {
    #[serde(default)]
    openai_api_key: String,
    #[serde(default)]
    prompt_prefix: String,
}

#[derive(Deserialize)]
struct ChatChoice {
    message: ChatMessage,
}

#[derive(Deserialize)]
struct ChatMessage {
    content: String,
}

#[derive(Deserialize)]
struct ChatCompletionResponse {
    choices: Option<Vec<ChatChoice>>,
    #[allow(dead_code)]
    error: Option<Value>,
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

        // Jeśli klucz API do x.ai jest skonfigurowany, wysyłamy zapytanie do x.ai Grok API
        if !key.is_empty() {
            let endpoint = "https://api.x.ai/v1/chat/completions";
            let mut headers = HeaderMap::new();
            headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
            if let Ok(auth) = HeaderValue::from_str(&format!("Bearer {}", key)) {
                headers.insert(AUTHORIZATION, auth);
            }

            let sys_prompt = "You are Grok, an intelligent AI translator. Translate the text accurately into the target language. Preserve line numbers and formatting exactly.";

            let payload = json!({
                "model": "grok-beta",
                "messages": [
                    { "role": "system", "content": sys_prompt },
                    { "role": "user", "content": text.as_str() }
                ],
                "temperature": 0.3
            });

            if let Ok(res) = self.client.post(endpoint).headers(headers).json(&payload).send() {
                if res.status().is_success() {
                    if let Ok(resp) = res.json::<ChatCompletionResponse>() {
                        if let Some(choices) = resp.choices {
                            if let Some(first) = choices.first() {
                                return ROk(RString::from(first.message.content.trim()));
                            }
                        }
                    }
                }
            }
        }

        // Tryb referencyjny / fallback
        let prefix = if !self.config.prompt_prefix.is_empty() {
            format!("[{}] ", self.config.prompt_prefix)
        } else {
            String::new()
        };

        let translated = format!("{}[Grok AI ({} -> {})]: {}", prefix, from.as_str(), to.as_str(), text.as_str());
        ROk(RString::from(translated))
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
