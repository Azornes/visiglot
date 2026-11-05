use super::languages::normalize_language_code;
use super::trait_def::TranslationProvider;
use reqwest::Client;
use serde::Deserialize;
use serde_json::Value;
use std::future::Future;
use std::pin::Pin;

#[allow(dead_code)]
#[derive(Deserialize)]
struct MyMemoryResponseData {
    #[serde(rename = "translatedText")]
    translated_text: String,
}

#[allow(dead_code)]
#[derive(Deserialize)]
struct MyMemoryResponse {
    #[serde(rename = "responseData")]
    response_data: Option<MyMemoryResponseData>,
    #[serde(rename = "responseStatus")]
    response_status: Option<Value>,
}

pub struct MultiTranslators {
    client: Client,
    pub service_name: String,
}

impl MultiTranslators {
    pub fn new(service_name: String) -> Self {
        Self {
            client: Client::new(),
            service_name,
        }
    }
}

impl TranslationProvider for MultiTranslators {
    fn name(&self) -> &'static str {
        "Multi-Translators"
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
            let from = normalize_language_code(from_lang);
            let to = normalize_language_code(to_lang);

            // 1. Try MyMemory
            let langpair = format!("{}|{}", from, to);
            let url = "https://api.mymemory.translated.net/get";

            if let Ok(res) = self
                .client
                .get(url)
                .query(&[("q", text), ("langpair", &langpair)])
                .send()
                .await
            {
                if res.status().is_success() {
                    if let Ok(json) = res.json::<MyMemoryResponse>().await {
                        if let Some(data) = json.response_data {
                            if !data.translated_text.is_empty()
                                && !data.translated_text.contains("MYMEMORY WARNING")
                            {
                                return Ok(data.translated_text);
                            }
                        }
                    }
                }
            }

            // 2. Try Lingva fallback
            let lingva_url = format!(
                "https://lingva.ml/api/v1/{}/{}/{}",
                from,
                to,
                urlencoding::encode(text)
            );

            if let Ok(res) = self.client.get(&lingva_url).send().await {
                if res.status().is_success() {
                    if let Ok(json) = res.json::<Value>().await {
                        if let Some(trans) = json.get("translation").and_then(|t| t.as_str()) {
                            return Ok(trans.to_string());
                        }
                    }
                }
            }

            Err("Wszyscy alternatywni dostawcy zwrócili błąd".to_string())
        })
    }
}

mod urlencoding {
    pub fn encode(s: &str) -> String {
        let mut encoded = String::new();
        for b in s.as_bytes() {
            match b {
                b'a'..=b'z' | b'A'..=b'Z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                    encoded.push(*b as char);
                }
                b' ' => encoded.push_str("%20"),
                _ => encoded.push_str(&format!("%{:02X}", b)),
            }
        }
        encoded
    }
}
