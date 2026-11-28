use std::{error::Error, fmt, time::Duration};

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

impl GeminiApiError {
    pub(crate) fn http_status_body(&self) -> Option<(StatusCode, &str)> {
        match self {
            Self::Http { status, body, .. } => Some((*status, body)),
            Self::Request(_) | Self::Response(_) => None,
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

    #[allow(dead_code)]
    pub(crate) fn base_url(&self) -> &str {
        &self.api_url
    }

    #[allow(dead_code)]
    pub(crate) fn api_key(&self) -> &str {
        &self.api_key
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
        let response = req.send().await.map_err(GeminiApiError::Request)?;

        if !response.status().is_success() {
            let status = response.status();
            let body = response.text().await.unwrap_or_default();
            return Err(GeminiApiError::Http {
                prefix: error_prefix,
                status,
                body,
            });
        }

        response.json().await.map_err(GeminiApiError::Response)
    }
}
