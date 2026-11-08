use super::trait_def::TranslationProvider;
use ocr_translator_sdk::{
    build_chat_completion_payload, build_custom_llm_prompt, custom_llm_auth_header,
    custom_llm_endpoint, custom_llm_model, parse_chat_completion_response, ChatCompletionResponse,
};
use reqwest::header::{HeaderMap, HeaderValue, AUTHORIZATION, CONTENT_TYPE};
use reqwest::Client;
use std::future::Future;
use std::pin::Pin;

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
        let trimmed_url = api_url.trim();
        let url = if trimmed_url.is_empty() {
            "https://api.openai.com/v1".to_string()
        } else {
            trimmed_url.trim_end_matches('/').to_string()
        };

        Self {
            client: Client::new(),
            api_url: url,
            api_key,
            model: custom_llm_model(&model).to_string(),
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
        from_lang: &'a str,
        to_lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<String, String>> + Send + 'a>> {
        Box::pin(async move {
            let endpoint = custom_llm_endpoint(&self.api_url);
            let sys_prompt = build_custom_llm_prompt(to_lang, from_lang, self.system_prompt.as_deref());

            let mut headers = HeaderMap::new();
            headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
            if let Some(auth_val) = custom_llm_auth_header(&self.api_key) {
                if let Ok(hv) = HeaderValue::from_str(&auth_val) {
                    headers.insert(AUTHORIZATION, hv);
                }
            }

            let payload = build_chat_completion_payload(&self.model, &sys_prompt, text, 0.3);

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

            parse_chat_completion_response(&resp)
        })
    }
}
