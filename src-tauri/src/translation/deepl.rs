use super::languages::normalize_language_code;
use super::trait_def::TranslationProvider;
use reqwest::header::{HeaderMap, HeaderValue, AUTHORIZATION};
use reqwest::Client;
use serde::Deserialize;
use serde_json::json;
use std::future::Future;
use std::pin::Pin;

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
            let base_url = if key.ends_with(":fx") {
                "https://api-free.deepl.com/v2/translate"
            } else {
                "https://api.deepl.com/v2/translate"
            };

            let target_lang = normalize_language_code(to_lang).to_uppercase();
            let source_lang = normalize_language_code(from_lang).to_uppercase();

            let mut headers = HeaderMap::new();
            headers.insert(
                AUTHORIZATION,
                HeaderValue::from_str(&format!("DeepL-Auth-Key {}", key))
                    .map_err(|e| e.to_string())?,
            );

            let mut payload = json!({
                "text": [text],
                "target_lang": target_lang
            });

            if source_lang != "AUTO" {
                payload["source_lang"] = json!(source_lang);
            }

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

            if let Some(translations) = resp.translations {
                if let Some(first) = translations.first() {
                    return Ok(first.text.clone());
                }
            }

            Err(resp.message.unwrap_or_else(|| "Unknown DeepL error".to_string()))
        })
    }
}
