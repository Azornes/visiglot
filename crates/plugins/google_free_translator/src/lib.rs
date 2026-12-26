use abi_stable::std_types::{RBoxError, ROk, RResult, RStr, RString};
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
}

impl TranslatorEngine for GoogleFreeTranslator {
    fn init(&mut self, _config_json: RStr<'_>) -> RResult<(), RBoxError> {
        ROk(())
    }

    fn translate(
        &self,
        text: RStr<'_>,
        from: RStr<'_>,
        to: RStr<'_>,
    ) -> RResult<RString, RBoxError> {
        let params = google_translate_query_params(text.as_str(), from.as_str(), to.as_str());

        let mut headers = HeaderMap::new();
        headers.insert(
            USER_AGENT,
            HeaderValue::from_static(GOOGLE_TRANSLATE_USER_AGENT),
        );

        let res = match self
            .client
            .get(GOOGLE_TRANSLATE_URL)
            .headers(headers)
            .query(&params)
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
            return RResult::RErr(RBoxError::new(std::io::Error::new(
                std::io::ErrorKind::Other,
                format!("HTTP error {}", res.status()),
            )));
        }

        let json: Value = match res.json() {
            Ok(j) => j,
            Err(e) => {
                return RResult::RErr(RBoxError::new(std::io::Error::new(
                    std::io::ErrorKind::Other,
                    e.to_string(),
                )));
            }
        };

        let result = parse_google_translate_response(&json, text.as_str());
        ROk(RString::from(result))
    }
}

export_visiglot_plugin!(name: "Google Translate", translator: GoogleFreeTranslator::new());
