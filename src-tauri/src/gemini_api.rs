use std::{error::Error, fmt, time::Duration};

use crate::llm_client::{send_json_request, HttpJsonError};
use reqwest::{RequestBuilder, StatusCode};
use serde::Serialize;
use serde_json::Value;

#[derive(Debug)]
pub(crate) enum GeminiApiError {
    Request(reqwest::Error),
    Http {
        prefix: &'static str,
        status: StatusCode,
        body: String,
    },
    Response(reqwest::Error),
}

impl GeminiApiError {
    pub(crate) fn from_http_json(err: HttpJsonError, error_prefix: &'static str) -> Self {
        match err {
            HttpJsonError::Request(error) => Self::Request(error),
            HttpJsonError::HttpStatus { status, body } => Self::Http {
                prefix: error_prefix,
                status,
                body,
            },
            HttpJsonError::JsonParse(error) => Self::Response(error),
        }
    }
}

impl fmt::Display for GeminiApiError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Request(error) | Self::Response(error) => error.fmt(formatter),
            Self::Http {
                prefix,
                status,
                body,
            } => write!(formatter, "{prefix} {status}: {body}"),
        }
    }
}

impl Error for GeminiApiError {
    fn source(&self) -> Option<&(dyn Error + 'static)> {
        match self {
            Self::Request(error) | Self::Response(error) => Some(error),
            Self::Http { .. } => None,
        }
    }
}

pub(crate) struct GeminiApiClient {
    api_url: String,
    api_key: String,
    http: reqwest::Client,
}

impl GeminiApiClient {
    pub(crate) fn new(api_url: String, api_key: String) -> Self {
        Self {
            api_url: api_url.trim().trim_end_matches('/').to_string(),
            api_key: api_key.trim().to_string(),
            http: reqwest::Client::new(),
        }
    }

    pub(crate) fn endpoint(&self, path: &str) -> String {
        format!("{}/{}", self.api_url, path.trim_start_matches('/'))
    }

    pub(crate) async fn get_json(
        &self,
        path: &str,
        error_prefix: &'static str,
    ) -> Result<Value, GeminiApiError> {
        self.send_json(self.http.get(self.endpoint(path)), error_prefix)
            .await
    }

    pub(crate) async fn post_json<T>(
        &self,
        path: &str,
        payload: &T,
        timeout: Duration,
        error_prefix: &'static str,
    ) -> Result<Value, GeminiApiError>
    where
        T: Serialize + ?Sized,
    {
        self.send_json(
            self.http
                .post(self.endpoint(path))
                .json(payload)
                .timeout(timeout),
            error_prefix,
        )
        .await
    }

    async fn send_json(
        &self,
        request: RequestBuilder,
        error_prefix: &'static str,
    ) -> Result<Value, GeminiApiError> {
        let mut req = request;
        if !self.api_key.is_empty() {
            // Support both Google Gemini API (`x-goog-api-key`) and Bearer-compatible proxies.
            if self.api_url.contains("generativelanguage.googleapis.com") {
                req = req.header("x-goog-api-key", &self.api_key);
            } else {
                req = req.bearer_auth(&self.api_key);
            }
        }
        send_json_request(req)
            .await
            .map_err(|err| GeminiApiError::from_http_json(err, error_prefix))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_clean_endpoints_and_formats_http_errors() {
        let client = GeminiApiClient::new(
            "https://generativelanguage.googleapis.com/v1beta/".to_string(),
            "test-key".to_string(),
        );
        assert_eq!(
            client.endpoint("/models/gemini-2.5:generateContent"),
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5:generateContent"
        );

        let err = GeminiApiError::from_http_json(
            crate::llm_client::HttpJsonError::HttpStatus {
                status: StatusCode::FORBIDDEN,
                body: "denied".to_string(),
            },
            "Gemini TTS HTTP",
        );
        assert_eq!(err.to_string(), "Gemini TTS HTTP 403 Forbidden: denied");
    }
}
