use serde::de::DeserializeOwned;
use std::time::Duration;

pub use ocr_translator_sdk::protocols::{
    build_openai_endpoint, extract_chat_completion_content, format_bearer_header,
    normalize_model_name, normalize_openai_base_url, DEFAULT_OPENAI_BASE_URL, DEFAULT_OPENAI_MODEL,
};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OpenAiHttpError {
    ClientBuild(String),
    Network(String),
    HttpStatus {
        status: reqwest::StatusCode,
        body: String,
    },
    JsonParse(String),
}

/// Returns true if the normalized OpenAI-compatible URL targets a local loopback host.
pub fn is_local_openai_url(api_url: &str) -> bool {
    let base_url = normalize_openai_base_url(api_url);
    base_url.contains("localhost") || base_url.contains("127.0.0.1")
}

/// Builds a configured `reqwest::Client` with the requested timeout.
pub fn build_http_client(timeout: Duration) -> Result<reqwest::Client, OpenAiHttpError> {
    reqwest::Client::builder()
        .timeout(timeout)
        .build()
        .map_err(|e| OpenAiHttpError::ClientBuild(e.to_string()))
}

/// Attaches a `Bearer` authorization header to a request when `api_key` is non-empty.
pub fn apply_bearer_auth(
    req: reqwest::RequestBuilder,
    api_key: &str,
) -> reqwest::RequestBuilder {
    if let Some(auth_val) = format_bearer_header(api_key) {
        req.header("Authorization", auth_val)
    } else {
        req
    }
}

/// Executes a prebuilt `reqwest::RequestBuilder`, validates HTTP success status, and deserializes JSON.
pub async fn execute_openai_json<T: DeserializeOwned>(
    req: reqwest::RequestBuilder,
) -> Result<T, OpenAiHttpError> {
    let resp = req
        .send()
        .await
        .map_err(|e| OpenAiHttpError::Network(e.to_string()))?;

    let status = resp.status();
    if !status.is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(OpenAiHttpError::HttpStatus { status, body });
    }

    resp.json::<T>()
        .await
        .map_err(|e| OpenAiHttpError::JsonParse(e.to_string()))
}

/// Sends a GET request to an OpenAI-compatible endpoint (e.g. `"/models"`).
pub async fn get_openai_json<T: DeserializeOwned>(
    api_url: &str,
    suffix: &str,
    api_key: &str,
    timeout: Duration,
) -> Result<T, OpenAiHttpError> {
    let endpoint = build_openai_endpoint(api_url, suffix);
    let client = build_http_client(timeout)?;
    let req = apply_bearer_auth(client.get(&endpoint), api_key);
    execute_openai_json(req).await
}

/// Sends a POST request to an OpenAI-compatible `/chat/completions` endpoint.
pub async fn post_openai_chat_completions(
    api_url: &str,
    api_key: &str,
    timeout: Duration,
    payload: &serde_json::Value,
) -> Result<serde_json::Value, OpenAiHttpError> {
    let endpoint = build_openai_endpoint(api_url, "/chat/completions");
    let client = build_http_client(timeout)?;
    let req = apply_bearer_auth(client.post(&endpoint), api_key).json(payload);
    execute_openai_json(req).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_base_urls_and_endpoints_consistently() {
        assert_eq!(normalize_openai_base_url(""), DEFAULT_OPENAI_BASE_URL);
        assert_eq!(normalize_openai_base_url("   "), DEFAULT_OPENAI_BASE_URL);
        assert_eq!(
            normalize_openai_base_url(" https://example.com/v1/// "),
            "https://example.com/v1"
        );

        assert_eq!(
            build_openai_endpoint("https://api.groq.com/openai/v1/", "/chat/completions"),
            "https://api.groq.com/openai/v1/chat/completions"
        );
        assert_eq!(
            build_openai_endpoint(
                "https://api.groq.com/openai/v1/chat/completions",
                "/chat/completions"
            ),
            "https://api.groq.com/openai/v1/chat/completions"
        );
        assert_eq!(
            build_openai_endpoint("http://localhost:11434/v1/", "/models"),
            "http://localhost:11434/v1/models"
        );
        assert_eq!(
            build_openai_endpoint("http://localhost:11434/v1/models", "/models"),
            "http://localhost:11434/v1/models"
        );
    }

    #[test]
    fn formats_bearer_header_and_detects_local_urls() {
        assert_eq!(format_bearer_header(""), None);
        assert_eq!(format_bearer_header("   "), None);
        assert_eq!(format_bearer_header("sk-123"), Some("Bearer sk-123".to_string()));
        assert_eq!(
            format_bearer_header("bearer my-token"),
            Some("bearer my-token".to_string())
        );
        assert_eq!(
            format_bearer_header("Bearer MY_KEY"),
            Some("Bearer MY_KEY".to_string())
        );

        assert!(is_local_openai_url("http://localhost:11434/v1"));
        assert!(is_local_openai_url("http://127.0.0.1:8080/v1"));
        assert!(!is_local_openai_url("https://api.openai.com/v1"));
        assert!(!is_local_openai_url(""));
    }

    #[test]
    fn normalizes_model_name_and_extracts_chat_completion_content() {
        assert_eq!(normalize_model_name(""), "gpt-4o-mini");
        assert_eq!(normalize_model_name("   "), "gpt-4o-mini");
        assert_eq!(normalize_model_name("  gpt-4o  "), "gpt-4o");

        let body = serde_json::json!({
            "choices": [{
                "message": { "content": "Działa" }
            }]
        });
        assert_eq!(extract_chat_completion_content(&body), Some("Działa"));
        assert_eq!(extract_chat_completion_content(&serde_json::json!({})), None);
    }
}
