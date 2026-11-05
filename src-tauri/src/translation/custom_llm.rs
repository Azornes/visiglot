use super::trait_def::TranslationProvider;
use reqwest::header::{HeaderMap, HeaderValue, AUTHORIZATION, CONTENT_TYPE};
use reqwest::Client;
use serde::Deserialize;
use serde_json::{json, Value};
use std::future::Future;
use std::pin::Pin;

#[derive(Deserialize)]
struct ChatChoice {
    message: ChatMessage,
}

#[derive(Deserialize)]
struct ChatMessage {
    content: String,
}

#[derive(Deserialize)]
struct ChatCompletionResponse {
    choices: Option<Vec<ChatChoice>>,
    error: Option<Value>,
}

pub struct CustomLlmTranslator {
    client: Client,
    pub api_url: String,
    pub api_key: String,
    pub model: String,
    pub system_prompt: Option<String>,
}

impl CustomLlmTranslator {
    pub fn new(
        api_url: String,
        api_key: String,
        model: String,
        system_prompt: Option<String>,
    ) -> Self {
        let url = if api_url.trim().is_empty() {
            "https://api.openai.com/v1".to_string()
        } else {
            api_url.trim().trim_end_matches('/').to_string()
        };

        let mod_name = if model.trim().is_empty() {
            "gpt-4o-mini".to_string()
        } else {
            model
        };

        Self {
            client: Client::new(),
            api_url: url,
            api_key,
            model: mod_name,
            system_prompt,
        }
    }
}

impl TranslationProvider for CustomLlmTranslator {
    fn name(&self) -> &'static str {
        "OpenAI / Custom LLM"
    }

    fn is_available(&self) -> bool {
        // Can be available if api_key is present or if using a local URL (e.g. localhost/127.0.0.1)
        !self.api_key.trim().is_empty()
            || self.api_url.contains("localhost")
            || self.api_url.contains("127.0.0.1")
    }

    fn translate<'a>(
        &'a self,
        text: &'a str,
        _from_lang: &'a str,
        to_lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<String, String>> + Send + 'a>> {
        Box::pin(async move {
            let endpoint = format!("{}/chat/completions", self.api_url);

            let target_name = crate::translation::languages::to_english_name(to_lang);
            let sys_prompt = self.system_prompt.clone().unwrap_or_else(|| {
                if _from_lang == "chat" {
                    "Jesteś profesjonalnym asystentem AI ds. tłumaczeń, terminologii Donghua (chińskie animacje, xianxia/wuxia, poziomy kultywacji, techniki) oraz stylistyki napisów. Odpowiadaj rzeczowo, pomocnie i po polsku.".to_string()
                } else {
                    format!(
                        "You are a professional translator. Translate the given text accurately into {}. Maintain the original formatting, line breaks, and numbering exactly. Output only the translated text, without commentary, greetings, or extra explanations.",
                        target_name
                    )
                }
            });

            let mut headers = HeaderMap::new();
            headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
            if !self.api_key.trim().is_empty() {
                if let Ok(auth_val) = HeaderValue::from_str(&format!("Bearer {}", self.api_key.trim())) {
                    headers.insert(AUTHORIZATION, auth_val);
                }
            }

            let payload = json!({
                "model": self.model,
                "messages": [
                    { "role": "system", "content": sys_prompt },
                    { "role": "user", "content": text }
                ],
                "temperature": 0.3
            });

            let res = self
                .client
                .post(&endpoint)
                .headers(headers)
                .json(&payload)
                .send()
                .await
                .map_err(|e| format!("LLM network error: {}", e))?;

            if !res.status().is_success() {
                let status = res.status();
                let err_text = res.text().await.unwrap_or_default();
                return Err(format!("LLM API error ({}): {}", status, err_text));
            }

            let resp: ChatCompletionResponse = res
                .json()
                .await
                .map_err(|e| format!("Failed to parse LLM response: {}", e))?;

            if let Some(choices) = resp.choices {
                if let Some(first) = choices.first() {
                    return Ok(first.message.content.trim().to_string());
                }
            }

            if let Some(err) = resp.error {
                return Err(format!("LLM error response: {}", err));
            }

            Err("Empty response from LLM".to_string())
        })
    }
}
