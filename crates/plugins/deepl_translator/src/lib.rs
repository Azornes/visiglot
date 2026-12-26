use abi_stable::std_types::{RBoxError, ROk, RResult, RStr, RString};
use ocr_translator_sdk::*;
use reqwest::blocking::Client;
use reqwest::header::{AUTHORIZATION, HeaderMap, HeaderValue};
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
        init_json_config(&mut self.config, config_json)
    }

    fn translate(
        &self,
        text: RStr<'_>,
        from: RStr<'_>,
        to: RStr<'_>,
    ) -> RResult<RString, RBoxError> {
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

        let res = match self
            .client
            .post(base_url)
            .headers(headers)
            .json(&payload)
            .send()
        {
            Ok(r) => r,
            Err(e) => {
                return RResult::RErr(RBoxError::new(std::io::Error::new(
                    std::io::ErrorKind::Other,
                    e.to_string(),
                )));
            }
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
            Err(e) => {
                return RResult::RErr(RBoxError::new(std::io::Error::new(
                    std::io::ErrorKind::Other,
                    e.to_string(),
                )));
            }
        };

        match parse_deepl_response(&resp, text.as_str()) {
            Ok(trans) => ROk(RString::from(trans)),
            Err(err) => RResult::RErr(RBoxError::new(std::io::Error::new(
                std::io::ErrorKind::Other,
                err,
            ))),
        }
    }
}

export_visiglot_plugin!(name: "DeepL Translator", translator: DeepLTranslator::new());
