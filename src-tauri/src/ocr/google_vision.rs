use super::trait_def::OcrProvider;
use base64::Engine;
use reqwest::Client;
use serde_json::{json, Value};
use std::future::Future;
use std::pin::Pin;

pub struct GoogleVisionOcr {
    pub client: Client,
    pub api_key: Option<String>,
}

impl GoogleVisionOcr {
    pub fn new_api(api_key: String) -> Self {
        Self {
            client: Client::new(),
            api_key: if api_key.trim().is_empty() {
                None
            } else {
                Some(api_key.trim().to_string())
            },
        }
    }
}

impl OcrProvider for GoogleVisionOcr {
    fn name(&self) -> &str {
        "Google Cloud Vision API"
    }

    fn is_available(&self) -> bool {
        self.api_key.is_some()
    }

    fn recognize<'a>(
        &'a self,
        image_bytes: &'a [u8],
        _lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<String, String>> + Send + 'a>> {
        Box::pin(async move {
            let key = match &self.api_key {
                Some(k) if !k.is_empty() => k,
                _ => return Err("Klucz API Google Cloud Vision nie został skonfigurowany w Ustawieniach".to_string()),
            };

            let base64_image =
                base64::engine::general_purpose::STANDARD.encode(image_bytes);

            let payload = json!({
                "requests": [
                    {
                        "image": {
                            "content": base64_image
                        },
                        "features": [
                            { "type": "DOCUMENT_TEXT_DETECTION", "maxResults": 50 },
                            { "type": "TEXT_DETECTION", "maxResults": 50 }
                        ]
                    }
                ]
            });

            let url = format!(
                "https://vision.googleapis.com/v1/images:annotate?key={}",
                key
            );

            let res = self
                .client
                .post(&url)
                .json(&payload)
                .send()
                .await
                .map_err(|e| format!("Google Vision API network error: {}", e))?;

            if !res.status().is_success() {
                let err_body = res.text().await.unwrap_or_default();
                return Err(format!("Google Vision API HTTP error: {}", err_body));
            }

            let response_val: Value = res
                .json()
                .await
                .map_err(|e| format!("Google Vision API json parse error: {}", e))?;

            // Extract text from responses[0].fullTextAnnotation.text or responses[0].textAnnotations[0].description
            if let Some(responses) = response_val.get("responses").and_then(|r| r.as_array()) {
                if let Some(first_resp) = responses.first() {
                    if let Some(text) = first_resp
                        .get("fullTextAnnotation")
                        .and_then(|fta| fta.get("text"))
                        .and_then(|t| t.as_str())
                    {
                        return Ok(text.trim().to_string());
                    }

                    if let Some(annotations) = first_resp
                        .get("textAnnotations")
                        .and_then(|a| a.as_array())
                    {
                        if let Some(first_ann) = annotations.first() {
                            if let Some(desc) = first_ann.get("description").and_then(|d| d.as_str()) {
                                return Ok(desc.trim().to_string());
                            }
                        }
                    }
                }
            }

            Ok("Nie znaleziono tekstu.".to_string())
        })
    }
}
