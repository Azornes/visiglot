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
struct LlmConfig {
    #[serde(default)]
    openai_api_url: String,
    #[serde(default)]
    openai_api_key: String,
    #[serde(default)]
    openai_model: String,
    #[serde(default)]
    custom_prompt: String,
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
    error: Option<Value>,
}

pub struct CustomLlmTranslator {
    client: Client,
    config: LlmConfig,
}

impl CustomLlmTranslator {
    pub fn new() -> Self {
        Self {
            client: Client::new(),
            config: LlmConfig::default(),
        }
    }
}

impl TranslatorEngine for CustomLlmTranslator {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        if !config_json.is_empty() {
            if let Ok(cfg) = serde_json::from_str::<LlmConfig>(config_json.as_str()) {
                self.config = cfg;
            }
        }
        ROk(())
    }

    fn translate(&self, text: RStr<'_>, _from: RStr<'_>, to: RStr<'_>) -> RResult<RString, RBoxError> {
        let base_url = if self.config.openai_api_url.trim().is_empty() {
            "https://api.openai.com/v1"
        } else {
            self.config.openai_api_url.trim().trim_end_matches('/')
        };

        let endpoint = format!("{}/chat/completions", base_url);

        let model = if self.config.openai_model.trim().is_empty() {
            "gpt-4o-mini"
        } else {
            self.config.openai_model.trim()
        };

        let sys_prompt = if !self.config.custom_prompt.trim().is_empty() {
            self.config.custom_prompt.clone()
        } else {
            format!(
                "You are a professional translator. Translate accurately into {}. Maintain line breaks, formatting, and numbering exactly. Output only the translated text.",
                to.as_str()
            )
        };

        let mut headers = HeaderMap::new();
        headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
        if !self.config.openai_api_key.trim().is_empty() {
            if let Ok(auth) = HeaderValue::from_str(&format!("Bearer {}", self.config.openai_api_key.trim())) {
                headers.insert(AUTHORIZATION, auth);
            }
        }

        let payload = json!({
            "model": model,
            "messages": [
                {
                    "role": "system",
                    "content": sys_prompt
                },
                {
                    "role": "user",
                    "content": text.as_str()
                }
            ],
            "temperature": 0.3
        });

        let res = match self.client.post(&endpoint).headers(headers).json(&payload).send() {
            Ok(r) => r,
            Err(e) => return RResult::RErr(RBoxError::new(std::io::Error::new(std::io::ErrorKind::Other, e.to_string()))),
        };

        if !res.status().is_success() {
            let err_body = res.text().unwrap_or_default();
            return RResult::RErr(RBoxError::new(std::io::Error::new(
                std::io::ErrorKind::Other,
                format!("LLM API HTTP {}: {}", endpoint, err_body),
            )));
        }

        let resp: ChatCompletionResponse = match res.json() {
            Ok(j) => j,
            Err(e) => return RResult::RErr(RBoxError::new(std::io::Error::new(std::io::ErrorKind::Other, e.to_string()))),
        };

        if let Some(choices) = resp.choices {
            if let Some(first) = choices.first() {
                return ROk(RString::from(first.message.content.trim()));
            }
        }

        if let Some(err) = resp.error {
            return RResult::RErr(RBoxError::new(std::io::Error::new(
                std::io::ErrorKind::Other,
                err.to_string(),
            )));
        }

        ROk(RString::from(text.as_str()))
    }
}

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
    RStr::from("OpenAI / Custom LLM")
}

#[sabi_extern_fn]
pub fn create_ocr() -> ROption<OcrEngineBox> {
    RNone
}

#[sabi_extern_fn]
pub fn create_translator() -> ROption<TranslatorEngineBox> {
    RSome(TranslatorEngine_TO::from_value(CustomLlmTranslator::new(), TD_Opaque))
}
