use super::languages::normalize_language_code;
use super::trait_def::TranslationProvider;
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
            let sl = normalize_language_code(from_lang);
            let tl = normalize_language_code(to_lang);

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
                ("q", text),
            ];

            let res = self
                .client
                .get(url)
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

            // If response is [[ "translated string", ... ]]
            if let Some(arr) = json.as_array() {
                if let Some(first) = arr.first() {
                    if let Some(inner_arr) = first.as_array() {
                        if let Some(str_val) = inner_arr.first().and_then(|s| s.as_str()) {
                            return Ok(str_val.to_string());
                        }
                    } else if let Some(str_val) = first.as_str() {
                        return Ok(str_val.to_string());
                    }
                }
            }

            // Fallback: check sentences structure
            if let Some(sentences) = json.get("sentences").and_then(|s| s.as_array()) {
                let mut full_trans = String::new();
                for sentence in sentences {
                    if let Some(trans) = sentence.get("trans").and_then(|t| t.as_str()) {
                        full_trans.push_str(trans);
                    }
                }
                if !full_trans.is_empty() {
                    return Ok(full_trans);
                }
            }

            Ok(text.to_string())
        })
    }
}
