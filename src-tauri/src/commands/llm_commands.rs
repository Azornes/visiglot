use crate::llm_client::{
    apply_bearer_auth, build_http_client, build_openai_endpoint, execute_openai_json,
    extract_chat_completion_content, get_openai_json, normalize_model_name, OpenAiHttpError,
};
use serde::{Deserialize, Serialize};
use std::time::Duration;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LlmTestResult {
    pub success: bool,
    pub latency_ms: u64,
    pub reply: String,
    pub error: Option<String>,
}

impl LlmTestResult {
    fn failure(latency_ms: u64, error: String) -> Self {
        Self {
            success: false,
            latency_ms,
            reply: String::new(),
            error: Some(error),
        }
    }
}

#[derive(Clone, Copy)]
struct OpenAiErrorMessages {
    network_prefix: &'static str,
    json_prefix: &'static str,
    include_http_error_word: bool,
}

const CHAT_ERROR_MESSAGES: OpenAiErrorMessages = OpenAiErrorMessages {
    network_prefix: "Błąd sieci / brak połączenia z serwerem",
    json_prefix: "Błąd parsowania JSON odpowiedzi",
    include_http_error_word: true,
};

const MODELS_ERROR_MESSAGES: OpenAiErrorMessages = OpenAiErrorMessages {
    network_prefix: "Nie udało się pobrać modeli",
    json_prefix: "Błąd parsowania listy modeli",
    include_http_error_word: false,
};

fn format_openai_http_error(err: OpenAiHttpError, msgs: OpenAiErrorMessages) -> String {
    match err {
        OpenAiHttpError::ClientBuild(e) => format!("Błąd klienta HTTP: {}", e),
        OpenAiHttpError::Network(e) => format!("{}: {}", msgs.network_prefix, e),
        OpenAiHttpError::HttpStatus { status, body } => {
            if msgs.include_http_error_word {
                format!("HTTP {} error: {}", status, body)
            } else {
                format!("HTTP {}: {}", status, body)
            }
        }
        OpenAiHttpError::JsonParse(e) => format!("{}: {}", msgs.json_prefix, e),
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelListResult {
    pub success: bool,
    pub models: Vec<String>,
    pub error: Option<String>,
}

#[derive(Debug, Deserialize)]
struct OpenAiModelItem {
    id: String,
}

#[derive(Debug, Deserialize)]
struct OpenAiModelsResponse {
    #[serde(default)]
    data: Vec<OpenAiModelItem>,
}

#[tauri::command]
pub async fn test_llm_connection(
    api_url: String,
    api_key: String,
    model: String,
) -> Result<LlmTestResult, String> {
    let endpoint = build_openai_endpoint(&api_url, "/chat/completions");
    let target_model = normalize_model_name(&model);

    let client = match build_http_client(Duration::from_secs(15)) {
        Ok(c) => c,
        Err(e) => {
            return Ok(LlmTestResult::failure(
                0,
                format_openai_http_error(e, CHAT_ERROR_MESSAGES),
            ));
        }
    };

    let payload = serde_json::json!({
        "model": target_model,
        "messages": [
            {
                "role": "user",
                "content": "Odpowiedz tylko jednym słowem: 'Działa'"
            }
        ],
        "max_tokens": 20,
        "temperature": 0.1
    });

    let req = apply_bearer_auth(client.post(&endpoint), &api_key).json(&payload);
    let t0 = std::time::Instant::now();
    let body: serde_json::Value = match execute_openai_json(req).await {
        Ok(b) => b,
        Err(e) => {
            let elapsed = t0.elapsed().as_millis() as u64;
            return Ok(LlmTestResult::failure(
                elapsed,
                format_openai_http_error(e, CHAT_ERROR_MESSAGES),
            ));
        }
    };
    let elapsed = t0.elapsed().as_millis() as u64;

    let reply = extract_chat_completion_content(&body)
        .unwrap_or("Połączono pomyślnie (brak treści odpowiedzi)")
        .trim()
        .to_string();

    Ok(LlmTestResult {
        success: true,
        latency_ms: elapsed,
        reply,
        error: None,
    })
}

#[tauri::command]
pub async fn fetch_llm_models(
    api_url: String,
    api_key: String,
) -> Result<ModelListResult, String> {
    let data: OpenAiModelsResponse =
        match get_openai_json(&api_url, "/models", &api_key, Duration::from_secs(10)).await {
            Ok(d) => d,
            Err(e) => {
                return Ok(ModelListResult {
                    success: false,
                    models: vec![],
                    error: Some(format_openai_http_error(e, MODELS_ERROR_MESSAGES)),
                });
            }
        };

    let mut models: Vec<String> = data.data.into_iter().map(|m| m.id).collect();
    models.sort();

    Ok(ModelListResult {
        success: true,
        models,
        error: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use reqwest::StatusCode;

    #[test]
    fn formats_all_openai_http_error_variants_for_chat_and_models() {
        assert_eq!(
            format_openai_http_error(
                OpenAiHttpError::ClientBuild("tls init".into()),
                CHAT_ERROR_MESSAGES
            ),
            "Błąd klienta HTTP: tls init"
        );
        assert_eq!(
            format_openai_http_error(
                OpenAiHttpError::Network("timeout".into()),
                CHAT_ERROR_MESSAGES
            ),
            "Błąd sieci / brak połączenia z serwerem: timeout"
        );
        assert_eq!(
            format_openai_http_error(
                OpenAiHttpError::HttpStatus {
                    status: StatusCode::BAD_GATEWAY,
                    body: "upstream".into(),
                },
                CHAT_ERROR_MESSAGES
            ),
            "HTTP 502 Bad Gateway error: upstream"
        );
        assert_eq!(
            format_openai_http_error(
                OpenAiHttpError::JsonParse("eof".into()),
                CHAT_ERROR_MESSAGES
            ),
            "Błąd parsowania JSON odpowiedzi: eof"
        );

        assert_eq!(
            format_openai_http_error(
                OpenAiHttpError::ClientBuild("tls init".into()),
                MODELS_ERROR_MESSAGES
            ),
            "Błąd klienta HTTP: tls init"
        );
        assert_eq!(
            format_openai_http_error(
                OpenAiHttpError::Network("conn refused".into()),
                MODELS_ERROR_MESSAGES
            ),
            "Nie udało się pobrać modeli: conn refused"
        );
        assert_eq!(
            format_openai_http_error(
                OpenAiHttpError::HttpStatus {
                    status: StatusCode::UNAUTHORIZED,
                    body: "bad key".into(),
                },
                MODELS_ERROR_MESSAGES
            ),
            "HTTP 401 Unauthorized: bad key"
        );
        assert_eq!(
            format_openai_http_error(
                OpenAiHttpError::JsonParse("unexpected".into()),
                MODELS_ERROR_MESSAGES
            ),
            "Błąd parsowania listy modeli: unexpected"
        );
    }

    #[test]
    fn llm_test_result_failure_populates_error_payload() {
        let failed = LlmTestResult::failure(42, "boom".into());
        assert!(!failed.success);
        assert_eq!(failed.latency_ms, 42);
        assert_eq!(failed.reply, "");
        assert_eq!(failed.error.as_deref(), Some("boom"));
    }
}
