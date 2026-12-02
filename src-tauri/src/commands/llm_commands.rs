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
        Err(OpenAiHttpError::ClientBuild(e)) | Err(OpenAiHttpError::Network(e)) | Err(OpenAiHttpError::JsonParse(e)) => {
            return Ok(LlmTestResult {
                success: false,
                latency_ms: 0,
                reply: String::new(),
                error: Some(format!("Błąd klienta HTTP: {}", e)),
            });
        }
        Err(OpenAiHttpError::HttpStatus { status, body }) => {
            return Ok(LlmTestResult {
                success: false,
                latency_ms: 0,
                reply: String::new(),
                error: Some(format!("HTTP {} error: {}", status, body)),
            });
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
            let error_msg = match e {
                OpenAiHttpError::ClientBuild(err) => format!("Błąd klienta HTTP: {}", err),
                OpenAiHttpError::Network(err) => {
                    format!("Błąd sieci / brak połączenia z serwerem: {}", err)
                }
                OpenAiHttpError::HttpStatus { status, body } => {
                    format!("HTTP {} error: {}", status, body)
                }
                OpenAiHttpError::JsonParse(err) => {
                    format!("Błąd parsowania JSON odpowiedzi: {}", err)
                }
            };
            return Ok(LlmTestResult {
                success: false,
                latency_ms: elapsed,
                reply: String::new(),
                error: Some(error_msg),
            });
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
                let error_msg = match e {
                    OpenAiHttpError::ClientBuild(err) => format!("Błąd klienta HTTP: {}", err),
                    OpenAiHttpError::Network(err) => format!("Nie udało się pobrać modeli: {}", err),
                    OpenAiHttpError::HttpStatus { status, body } => {
                        format!("HTTP {}: {}", status, body)
                    }
                    OpenAiHttpError::JsonParse(err) => {
                        format!("Błąd parsowania listy modeli: {}", err)
                    }
                };
                return Ok(ModelListResult {
                    success: false,
                    models: vec![],
                    error: Some(error_msg),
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
