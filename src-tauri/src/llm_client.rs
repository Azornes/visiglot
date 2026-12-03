use serde::de::DeserializeOwned;
use std::time::Duration;

pub use ocr_translator_sdk::protocols::{
    build_chat_completion_payload_with_options, build_openai_endpoint,
    extract_chat_completion_content, format_bearer_header, normalize_model_name,
    normalize_openai_base_url, DEFAULT_OPENAI_BASE_URL, DEFAULT_OPENAI_MODEL,
};

#[derive(Debug)]
pub(crate) enum HttpJsonError {
    Request(reqwest::Error),
    HttpStatus {
        status: reqwest::StatusCode,
        body: String,
    },
    JsonParse(reqwest::Error),
}

impl HttpJsonError {
    pub(crate) fn format_with_prefix(&self, prefix: &str) -> String {
        match self {
            Self::Request(error) | Self::JsonParse(error) => error.to_string(),
            Self::HttpStatus { status, body } => format!("{prefix} {status}: {body}"),
        }
    }

    pub(crate) fn source_error(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::Request(error) | Self::JsonParse(error) => Some(error),
            Self::HttpStatus { .. } => None,
        }
    }
}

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

impl From<HttpJsonError> for OpenAiHttpError {
    fn from(err: HttpJsonError) -> Self {
        match err {
            HttpJsonError::Request(e) => Self::Network(e.to_string()),
            HttpJsonError::HttpStatus { status, body } => Self::HttpStatus { status, body },
            HttpJsonError::JsonParse(e) => Self::JsonParse(e.to_string()),
        }
    }
}

/// Sends a prebuilt `reqwest::RequestBuilder`, validates HTTP success status, and deserializes JSON.
pub(crate) async fn send_json_request<T: DeserializeOwned>(
    req: reqwest::RequestBuilder,
) -> Result<T, HttpJsonError> {
    let resp = req.send().await.map_err(HttpJsonError::Request)?;

    let status = resp.status();
    if !status.is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(HttpJsonError::HttpStatus { status, body });
    }

    resp.json::<T>().await.map_err(HttpJsonError::JsonParse)
}

/// Returns true if the normalized OpenAI-compatible URL targets a local inference server
/// (`localhost`, loopback, `0.0.0.0`, or default Ollama/LM Studio ports `:11434` / `:1234`).
pub fn is_local_openai_url(api_url: &str) -> bool {
    let base_url = normalize_openai_base_url(api_url).to_ascii_lowercase();
    base_url.contains("localhost")
        || base_url.contains("127.0.0.1")
        || base_url.contains("0.0.0.0")
        || base_url.contains(":11434")
        || base_url.contains(":1234")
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
    send_json_request(req).await.map_err(OpenAiHttpError::from)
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

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OpenAiEndpointError {
    MissingUrl,
    MissingApiKey,
}

/// Validates and normalizes an OpenAI-compatible base URL and checks that external endpoints have an API key.
pub fn validate_openai_endpoint(
    api_url: &str,
    api_key: &str,
) -> Result<String, OpenAiEndpointError> {
    let raw_url = api_url.trim().trim_end_matches('/');
    if raw_url.is_empty() {
        return Err(OpenAiEndpointError::MissingUrl);
    }
    if !is_local_openai_url(raw_url) && api_key.trim().is_empty() {
        return Err(OpenAiEndpointError::MissingApiKey);
    }
    Ok(raw_url.to_string())
}

pub struct OpenAiChatRequest<'a> {
    pub api_url: &'a str,
    pub api_key: &'a str,
    pub model: &'a str,
    pub system_prompt: Option<&'a str>,
    pub user_prompt: &'a str,
    pub temperature: f32,
    pub max_tokens: u32,
    pub timeout: Duration,
}

pub struct OpenAiChatCompletionResponse {
    pub model: String,
    pub body: serde_json::Value,
    pub content: Option<String>,
}

/// Normalizes the model name and builds a standard `/chat/completions` JSON payload.
pub fn build_chat_completion_payload(
    model: &str,
    system_prompt: Option<&str>,
    user_prompt: &str,
    temperature: f32,
    max_tokens: u32,
) -> (String, serde_json::Value) {
    build_chat_completion_payload_with_options(
        model,
        system_prompt,
        user_prompt,
        f64::from(temperature),
        Some(max_tokens),
    )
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

/// Executes an OpenAI-compatible chat completion request and extracts the first choice text.
pub async fn request_chat_completion(
    req: OpenAiChatRequest<'_>,
) -> Result<OpenAiChatCompletionResponse, OpenAiHttpError> {
    let (model, payload) = build_chat_completion_payload(
        req.model,
        req.system_prompt,
        req.user_prompt,
        req.temperature,
        req.max_tokens,
    );
    let body = post_openai_chat_completions(
        req.api_url,
        req.api_key.trim(),
        req.timeout,
        &payload,
    )
    .await?;
    let content = extract_chat_completion_content(&body).map(str::to_string);
    Ok(OpenAiChatCompletionResponse {
        model,
        body,
        content,
    })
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
        assert!(is_local_openai_url("HTTP://LOCALHOST:8080/v1"));
        assert!(is_local_openai_url("http://127.0.0.1:8080/v1"));
        assert!(is_local_openai_url("http://0.0.0.0:11434/v1"));
        assert!(is_local_openai_url("http://192.168.1.25:1234/v1"));
        assert!(is_local_openai_url("http://my-ollama:11434/v1"));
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

    #[test]
    fn maps_shared_http_json_status_error_to_openai_http_error() {
        let http_err = HttpJsonError::HttpStatus {
            status: reqwest::StatusCode::TOO_MANY_REQUESTS,
            body: "rate limit".to_string(),
        };
        assert_eq!(
            http_err.format_with_prefix("LLM API"),
            "LLM API 429 Too Many Requests: rate limit"
        );
        let converted = OpenAiHttpError::from(http_err);
        assert_eq!(
            converted,
            OpenAiHttpError::HttpStatus {
                status: reqwest::StatusCode::TOO_MANY_REQUESTS,
                body: "rate limit".to_string(),
            }
        );
    }

    #[test]
    fn validates_openai_endpoints_and_builds_chat_payload() {
        assert_eq!(
            validate_openai_endpoint("  ", "sk-test"),
            Err(OpenAiEndpointError::MissingUrl)
        );
        assert_eq!(
            validate_openai_endpoint("https://api.openai.com/v1", "  "),
            Err(OpenAiEndpointError::MissingApiKey)
        );
        assert_eq!(
            validate_openai_endpoint("https://api.openai.com/v1/", "sk-test"),
            Ok("https://api.openai.com/v1".to_string())
        );
        assert_eq!(
            validate_openai_endpoint("http://localhost:11434/v1/", ""),
            Ok("http://localhost:11434/v1".to_string())
        );
        assert_eq!(
            validate_openai_endpoint("http://192.168.1.50:1234/v1", ""),
            Ok("http://192.168.1.50:1234/v1".to_string())
        );

        let (model_only, payload_user) =
            build_chat_completion_payload("  ", None, "hello", 0.1, 450);
        assert_eq!(model_only, "gpt-4o-mini");
        assert_eq!(payload_user["messages"].as_array().unwrap().len(), 1);
        assert_eq!(payload_user["messages"][0]["role"], "user");
        assert_eq!(payload_user["max_tokens"], 450);

        let (custom_model, payload_with_sys) = build_chat_completion_payload(
            " gpt-4o ",
            Some("  system rule "),
            "raw",
            0.1,
            256,
        );
        assert_eq!(custom_model, "gpt-4o");
        assert_eq!(payload_with_sys["messages"].as_array().unwrap().len(), 2);
        assert_eq!(payload_with_sys["messages"][0]["role"], "system");
        assert_eq!(payload_with_sys["messages"][0]["content"], "system rule");
    }
}
