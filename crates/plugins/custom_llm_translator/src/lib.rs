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

    fn translate(&self, text: RStr<'_>, from: RStr<'_>, to: RStr<'_>) -> RResult<RString, RBoxError> {
        let endpoint = custom_llm_endpoint(&self.config.openai_api_url);
        let model = custom_llm_model(&self.config.openai_model);
        let sys_prompt = build_custom_llm_prompt(to.as_str(), from.as_str(), Some(&self.config.custom_prompt));

        let mut headers = HeaderMap::new();
        headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
        if let Some(auth) = custom_llm_auth_header(&self.config.openai_api_key) {
            if let Ok(hv) = HeaderValue::from_str(&auth) {
                headers.insert(AUTHORIZATION, hv);
            }
        }

        let payload = build_chat_completion_payload(model, &sys_prompt, text.as_str(), 0.3);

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

        match parse_chat_completion_response(&resp) {
            Ok(trans) => ROk(RString::from(trans)),
            Err(err) => RResult::RErr(RBoxError::new(std::io::Error::new(std::io::ErrorKind::Other, err))),
        }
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
