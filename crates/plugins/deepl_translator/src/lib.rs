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
use serde_json::json;

#[derive(Default, Deserialize)]
struct DeepLConfig {
    #[serde(default)]
    deepl_api_key: String,
}

#[derive(Deserialize)]
struct DeepLTranslation {
    text: String,
}

#[derive(Deserialize)]
struct DeepLResponse {
    translations: Option<Vec<DeepLTranslation>>,
    message: Option<String>,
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

    fn to_deepl_target(code: &str) -> &str {
        match code.to_uppercase().as_str() {
            "PL" | "POL" => "PL",
            "EN" | "ENG" | "EN-US" => "EN-US",
            "EN-GB" => "EN-GB",
            "DE" | "GER" => "DE",
            "FR" | "FRE" | "FRA" => "FR",
            "ES" | "SPA" => "ES",
            "IT" | "ITA" => "IT",
            "JA" | "JPN" => "JA",
            "ZH" | "ZH-CN" | "CHI" => "ZH",
            "RU" | "RUS" => "RU",
            "UK" | "UKR" => "UK",
            "CS" | "CZE" => "CS",
            "NL" | "DUT" => "NL",
            "PT" | "PT-PT" => "PT-PT",
            "PT-BR" => "PT-BR",
            _ => "PL",
        }
    }

    fn to_deepl_source(code: &str) -> Option<&str> {
        let u = code.to_uppercase();
        match u.as_str() {
            "AUTO" | "" => None,
            "PL" | "POL" => Some("PL"),
            "EN" | "ENG" => Some("EN"),
            "DE" | "GER" => Some("DE"),
            "FR" | "FRE" => Some("FR"),
            "ES" | "SPA" => Some("ES"),
            "IT" | "ITA" => Some("IT"),
            "JA" | "JPN" => Some("JA"),
            "ZH" | "ZH-CN" => Some("ZH"),
            "RU" | "RUS" => Some("RU"),
            "UK" | "UKR" => Some("UK"),
            "CS" | "CZE" => Some("CS"),
            _ => None,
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

        let base_url = if key.ends_with(":fx") {
            "https://api-free.deepl.com/v2/translate"
        } else {
            "https://api.deepl.com/v2/translate"
        };

        let target_lang = Self::to_deepl_target(to.as_str());
        let source_lang = Self::to_deepl_source(from.as_str());

        let mut headers = HeaderMap::new();
        if let Ok(hv) = HeaderValue::from_str(&format!("DeepL-Auth-Key {}", key)) {
            headers.insert(AUTHORIZATION, hv);
        }

        let mut payload = json!({
            "text": [text.as_str()],
            "target_lang": target_lang
        });

        if let Some(src) = source_lang {
            payload["source_lang"] = json!(src);
        }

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

        if let Some(translations) = resp.translations {
            if let Some(first) = translations.first() {
                return ROk(RString::from(first.text.as_str()));
            }
        }

        if let Some(msg) = resp.message {
            return RResult::RErr(RBoxError::new(std::io::Error::new(std::io::ErrorKind::Other, msg)));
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
