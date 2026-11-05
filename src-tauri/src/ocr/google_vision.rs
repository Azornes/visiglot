use super::trait_def::OcrProvider;
use base64::Engine;
use reqwest::header::{HeaderMap, HeaderValue, CONTENT_TYPE, USER_AGENT};
use reqwest::Client;
use serde_json::{json, Value};
use std::future::Future;
use std::pin::Pin;

pub struct GoogleVisionOcr {
    pub client: Client,
    pub is_free_proxy: bool,
    pub api_key: Option<String>,
}

impl GoogleVisionOcr {
    pub fn new_free() -> Self {
        Self {
            client: Client::new(),
            is_free_proxy: true,
            api_key: None,
        }
    }

    pub fn new_api(api_key: String) -> Self {
        Self {
            client: Client::new(),
            is_free_proxy: false,
            api_key: if api_key.trim().is_empty() {
                None
            } else {
                Some(api_key)
            },
        }
    }
}

impl OcrProvider for GoogleVisionOcr {
    fn name(&self) -> &'static str {
        if self.is_free_proxy {
            "Google Free Vision"
        } else {
            "Google Cloud Vision API"
        }
    }

    fn is_available(&self) -> bool {
        if self.is_free_proxy {
            true
        } else {
            self.api_key.is_some()
        }
    }

    fn recognize<'a>(
        &'a self,
        image_bytes: &'a [u8],
        _lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<String, String>> + Send + 'a>> {
        Box::pin(async move {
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

            let response_val: Value = if self.is_free_proxy {
                let url = "https://cxl-services.appspot.com/proxy?url=https://vision.googleapis.com/v1/images:annotate&token=03AG";
                let mut headers = HeaderMap::new();
                headers.insert(
                    USER_AGENT,
                    HeaderValue::from_static("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"),
                );
                headers.insert(CONTENT_TYPE, HeaderValue::from_static("text/plain;charset=UTF-8"));

                let res = self
                    .client
                    .post(url)
                    .headers(headers)
                    .body(payload.to_string())
                    .send()
                    .await
                    .map_err(|e| format!("Google Free Vision network error: {}", e))?;

                if !res.status().is_success() {
                    return Err(format!("Google Free Vision HTTP status: {}", res.status()));
                }

                res.json().await.map_err(|e| format!("Google Free Vision json parse error: {}", e))?
            } else {
                let key = self.api_key.as_deref().unwrap_or_default();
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

                res.json().await.map_err(|e| format!("Google Vision API json parse error: {}", e))?
            };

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
