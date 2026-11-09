use abi_stable::{
    export_root_module,
    prefix_type::PrefixTypeTrait,
    sabi_extern_fn,
    sabi_trait::TD_Opaque,
    std_types::{RBoxError, RNone, ROk, ROption, RResult, RSome, RStr, RString},
};
use ocr_translator_sdk::*;
use reqwest::blocking::Client;
use reqwest::header::{HeaderMap, HeaderValue, AUTHORIZATION};
use serde::Deserialize;

#[derive(Default, Deserialize)]
struct DeepLConfig {
    #[serde(default)]
    deepl_api_key: String,
}

pub struct DeepLTranslator {
    client: Client,
    config: DeepLConfig,
}

impl DeepLTranslator {
    pub fn new() -> Self {
        Self {
            client: Client::new(),
            config: DeepLConfig::default(),
        }
    }
}

impl TranslatorEngine for DeepLTranslator {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        if !config_json.is_empty() {
            if let Ok(cfg) = serde_json::from_str::<DeepLConfig>(config_json.as_str()) {
                self.config = cfg;
            }
        }
        ROk(())
    }

    fn translate(&self, text: RStr<'_>, from: RStr<'_>, to: RStr<'_>) -> RResult<RString, RBoxError> {
        let key = self.config.deepl_api_key.trim();
        if key.is_empty() {
            return RResult::RErr(RBoxError::new(std::io::Error::new(
                std::io::ErrorKind::NotFound,
                "DeepL API Key is not configured in Settings",
            )));
        }

        let base_url = deepl_endpoint(key);
        let mut headers = HeaderMap::new();
        if let Ok(hv) = HeaderValue::from_str(&deepl_auth_header(key)) {
            headers.insert(AUTHORIZATION, hv);
        }

        let payload = build_deepl_payload(text.as_str(), from.as_str(), to.as_str());

        let res = match self.client.post(base_url).headers(headers).json(&payload).send() {
            Ok(r) => r,
            Err(e) => return RResult::RErr(RBoxError::new(std::io::Error::new(std::io::ErrorKind::Other, e.to_string()))),
        };

        if !res.status().is_success() {
            let err_text = res.text().unwrap_or_default();
            return RResult::RErr(RBoxError::new(std::io::Error::new(
                std::io::ErrorKind::Other,
                format!("DeepL API error: {}", err_text),
            )));
        }

        let resp: DeepLResponse = match res.json() {
            Ok(j) => j,
            Err(e) => return RResult::RErr(RBoxError::new(std::io::Error::new(std::io::ErrorKind::Other, e.to_string()))),
        };

        match parse_deepl_response(&resp, text.as_str()) {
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
        create_tts: default_create_tts,
}
    .leak_into_prefix()
}

#[sabi_extern_fn]
pub fn plugin_name() -> RStr<'static> {
    RStr::from("DeepL Translator")
}

#[sabi_extern_fn]
pub fn create_ocr() -> ROption<OcrEngineBox> {
    RNone
}

#[sabi_extern_fn]
pub fn create_translator() -> ROption<TranslatorEngineBox> {
    RSome(TranslatorEngine_TO::from_value(DeepLTranslator::new(), TD_Opaque))
}
