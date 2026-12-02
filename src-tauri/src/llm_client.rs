use serde::de::DeserializeOwned;
use std::time::Duration;

pub const DEFAULT_OPENAI_BASE_URL: &str = "https://api.openai.com/v1";
pub const DEFAULT_OPENAI_MODEL: &str = "gpt-4o-mini";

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

/// Normalizes an OpenAI-compatible base URL, defaulting empty values to `https://api.openai.com/v1`
/// and stripping trailing slashes.
pub fn normalize_openai_base_url(api_url: &str) -> String {
    let raw_url = api_url.trim();
    if raw_url.is_empty() {
        DEFAULT_OPENAI_BASE_URL.to_string()
    } else {
        raw_url.trim_end_matches('/').to_string()
    }
}

/// Builds an OpenAI-compatible endpoint URL for a path suffix (e.g. `"/chat/completions"` or `"/models"`),
/// avoiding duplicate suffixes when the user already provided the full endpoint URL.
pub fn build_openai_endpoint(api_url: &str, suffix: &str) -> String {
    let base_url = normalize_openai_base_url(api_url);
    let normalized_suffix = if suffix.starts_with('/') {
        suffix.to_string()
    } else {
        format!("/{suffix}")
    };

    if base_url.ends_with(&normalized_suffix) {
        base_url
    } else {
        format!("{base_url}{normalized_suffix}")
    }
}

/// Normalizes an LLM model identifier, defaulting empty values to `gpt-4o-mini`.
pub fn normalize_model_name(model: &str) -> String {
    let trimmed = model.trim();
    if trimmed.is_empty() {
        DEFAULT_OPENAI_MODEL.to_string()
    } else {
        trimmed.to_string()
    }
}

/// Formats an optional `Authorization` header value, preserving an existing `Bearer ` prefix case-insensitively.
pub fn format_bearer_header(api_key: &str) -> Option<String> {
    let trimmed = api_key.trim();
    if trimmed.is_empty() {
        None
    } else if trimmed.to_ascii_lowercase().starts_with("bearer ") {
        Some(trimmed.to_string())
    } else {
        Some(format!("Bearer {trimmed}"))
    }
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

/// Extracts `choices[0].message.content` from a standard OpenAI chat completion JSON payload.
pub fn extract_chat_completion_content(body: &serde_json::Value) -> Option<&str> {
    body["choices"][0]["message"]["content"].as_str()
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
