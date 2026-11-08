use super::trait_def::TranslationProvider;
use ocr_translator_sdk::{
    build_deepl_payload, deepl_auth_header, deepl_endpoint, parse_deepl_response, DeepLResponse,
};
use reqwest::header::{HeaderMap, HeaderValue, AUTHORIZATION};
use reqwest::Client;
use std::future::Future;
use std::pin::Pin;

pub struct DeepLTranslator {
    client: Client,
    pub api_key: String,
}

impl DeepLTranslator {
    pub fn new(api_key: String) -> Self {
        Self {
            client: Client::new(),
            api_key,
        }
    }
}

impl TranslationProvider for DeepLTranslator {
    fn name(&self) -> &'static str {
        "DeepL"
    }

    fn is_available(&self) -> bool {
        !self.api_key.trim().is_empty()
    }

    fn translate<'a>(
        &'a self,
        text: &'a str,
        from_lang: &'a str,
        to_lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<String, String>> + Send + 'a>> {
        Box::pin(async move {
            if !self.is_available() {
                return Err("DeepL API Key is not configured in Settings".to_string());
            }

            let key = self.api_key.trim();
            let base_url = deepl_endpoint(key);

            let mut headers = HeaderMap::new();
            headers.insert(
                AUTHORIZATION,
                HeaderValue::from_str(&deepl_auth_header(key))
                    .map_err(|e| e.to_string())?,
            );

            let payload = build_deepl_payload(text, from_lang, to_lang);

            let res = self
                .client
                .post(base_url)
                .headers(headers)
                .json(&payload)
                .send()
                .await
                .map_err(|e| format!("DeepL network error: {}", e))?;

            if !res.status().is_success() {
                let err_text = res.text().await.unwrap_or_default();
                return Err(format!("DeepL API error: {}", err_text));
            }

            let resp: DeepLResponse = res
                .json()
                .await
                .map_err(|e| format!("Failed to parse DeepL response: {}", e))?;

            parse_deepl_response(&resp, text)
        })
    }
}
