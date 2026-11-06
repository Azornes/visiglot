use abi_stable::{
    export_root_module,
    prefix_type::PrefixTypeTrait,
    sabi_extern_fn,
    sabi_trait::TD_Opaque,
    std_types::{RBoxError, RNone, ROk, ROption, RResult, RSome, RStr, RString},
};
use ocr_translator_sdk::*;
use reqwest::blocking::Client;
use reqwest::header::{HeaderMap, HeaderValue, USER_AGENT};
use serde_json::Value;

pub struct GoogleFreeTranslator {
    client: Client,
}

impl GoogleFreeTranslator {
    pub fn new() -> Self {
        Self {
            client: Client::new(),
        }
    }

    fn to_google_code(lang: &str) -> &str {
        match lang.to_lowercase().as_str() {
            "pl" | "pol" | "polish" => "pl",
            "en" | "eng" | "english" => "en",
            "de" | "ger" | "german" => "de",
            "fr" | "fre" | "fra" | "french" => "fr",
            "es" | "spa" | "spanish" => "es",
            "it" | "ita" | "italian" => "it",
            "ja" | "jpn" | "japanese" => "ja",
            "zh" | "chi" | "zho" | "chinese" | "zh-cn" => "zh-CN",
            "zh-tw" => "zh-TW",
            "ko" | "kor" | "korean" => "ko",
            "ru" | "rus" | "russian" => "ru",
            "uk" | "ukr" | "ukrainian" => "uk",
            "cs" | "cze" | "ces" | "czech" => "cs",
            "sk" | "slo" | "slk" | "slovak" => "sk",
            _ => "auto",
        }
    }
}

impl TranslatorEngine for GoogleFreeTranslator {
    fn init(&mut self, _config_json: RStr<'_>) -> RResult<(), RBoxError> {
        ROk(())
    }

    fn translate(&self, text: RStr<'_>, from: RStr<'_>, to: RStr<'_>) -> RResult<RString, RBoxError> {
        let sl = Self::to_google_code(from.as_str());
        let tl = Self::to_google_code(to.as_str());

        let url = "https://clients5.google.com/translate_a/t";
        let mut headers = HeaderMap::new();
        headers.insert(
            USER_AGENT,
            HeaderValue::from_static("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"),
        );

        let params = [
            ("client", "dict-chrome-ex"),
            ("sl", sl),
            ("tl", tl),
            ("q", text.as_str()),
        ];

        let res = match self.client.get(url).headers(headers).query(&params).send() {
            Ok(r) => r,
            Err(e) => return RResult::RErr(RBoxError::new(std::io::Error::new(std::io::ErrorKind::Other, e.to_string()))),
        };

        if !res.status().is_success() {
            return RResult::RErr(RBoxError::new(std::io::Error::new(
                std::io::ErrorKind::Other,
                format!("HTTP error {}", res.status()),
            )));
        }

        let json: Value = match res.json() {
            Ok(j) => j,
            Err(e) => return RResult::RErr(RBoxError::new(std::io::Error::new(std::io::ErrorKind::Other, e.to_string()))),
        };

        if let Some(arr) = json.as_array() {
            if let Some(first) = arr.first() {
                if let Some(inner_arr) = first.as_array() {
                    if let Some(str_val) = inner_arr.first().and_then(|s| s.as_str()) {
                        return ROk(RString::from(str_val));
                    }
                } else if let Some(str_val) = first.as_str() {
                    return ROk(RString::from(str_val));
                }
            }
        }

        if let Some(sentences) = json.get("sentences").and_then(|s| s.as_array()) {
            let mut full = String::new();
            for s in sentences {
                if let Some(t) = s.get("trans").and_then(|t| t.as_str()) {
                    full.push_str(t);
                }
            }
            if !full.is_empty() {
                return ROk(RString::from(full));
            }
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
    RStr::from("Google Translate")
}

#[sabi_extern_fn]
pub fn create_ocr() -> ROption<OcrEngineBox> {
    RNone
}

#[sabi_extern_fn]
pub fn create_translator() -> ROption<TranslatorEngineBox> {
    RSome(TranslatorEngine_TO::from_value(GoogleFreeTranslator::new(), TD_Opaque))
}
