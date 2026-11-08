use super::trait_def::TranslationProvider;
use ocr_translator_sdk::{
    google_translate_query_params, parse_google_translate_response, GOOGLE_TRANSLATE_URL,
    GOOGLE_TRANSLATE_USER_AGENT,
};
use reqwest::header::{HeaderMap, HeaderValue, USER_AGENT};
use reqwest::Client;
use serde_json::Value;
use std::future::Future;
use std::pin::Pin;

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

impl TranslationProvider for GoogleFreeTranslator {
    fn name(&self) -> &'static str {
        "Google Free"
    }

    fn is_available(&self) -> bool {
        true
    }

    fn translate<'a>(
        &'a self,
        text: &'a str,
        from_lang: &'a str,
        to_lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<String, String>> + Send + 'a>> {
        Box::pin(async move {
            let params = google_translate_query_params(text, from_lang, to_lang);

            let mut headers = HeaderMap::new();
            headers.insert(
                USER_AGENT,
                HeaderValue::from_static(GOOGLE_TRANSLATE_USER_AGENT),
            );

            let res = self
                .client
                .get(GOOGLE_TRANSLATE_URL)
                .headers(headers)
                .query(&params)
                .send()
                .await
                .map_err(|e| format!("Google Free translation request failed: {}", e))?;

            if !res.status().is_success() {
                return Err(format!("Google Free translation HTTP error: {}", res.status()));
            }

            let json: Value = res
                .json()
                .await
                .map_err(|e| format!("Failed to parse Google response: {}", e))?;

            Ok(parse_google_translate_response(&json, text))
        })
    }
}
