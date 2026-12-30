use crate::llm_client::{
    OpenAiChatRequest, OpenAiEndpointError, OpenAiHttpError, get_openai_json,
    request_chat_completion, validate_openai_endpoint,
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
    judge_http_prefix: Option<&'static str>,
}

const CHAT_ERROR_MESSAGES: OpenAiErrorMessages = OpenAiErrorMessages {
    network_prefix: "Błąd sieci / brak połączenia z serwerem",
    json_prefix: "Błąd parsowania JSON odpowiedzi",
    include_http_error_word: true,
    judge_http_prefix: None,
};

const JUDGE_ERROR_MESSAGES: OpenAiErrorMessages = OpenAiErrorMessages {
    network_prefix: "Błąd sieci / brak połączenia z serwerem",
    json_prefix: "Błąd parsowania JSON odpowiedzi",
    include_http_error_word: false,
    judge_http_prefix: Some("Sędzia LLM zwrócił HTTP"),
};

const MODELS_ERROR_MESSAGES: OpenAiErrorMessages = OpenAiErrorMessages {
    network_prefix: "Nie udało się pobrać modeli",
    json_prefix: "Błąd parsowania listy modeli",
    include_http_error_word: false,
    judge_http_prefix: None,
};

fn format_openai_http_error(err: OpenAiHttpError, msgs: OpenAiErrorMessages) -> String {
    match err {
        OpenAiHttpError::ClientBuild(e) => format!("Błąd klienta HTTP: {}", e),
        OpenAiHttpError::Network(e) => format!("{}: {}", msgs.network_prefix, e),
        OpenAiHttpError::HttpStatus { status, body } => {
            if let Some(prefix) = msgs.judge_http_prefix {
                let trimmed: String = body.chars().take(180).collect();
                if trimmed.is_empty() {
                    format!("{} {}", prefix, status.as_u16())
                } else {
                    format!("{} {}: {}", prefix, status.as_u16(), trimmed)
                }
            } else if msgs.include_http_error_word {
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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LlmJudgeResult {
    pub content: String,
    pub model: String,
    pub duration_ms: u64,
}

#[tauri::command]
pub async fn test_llm_connection(
    api_url: String,
    api_key: String,
    model: String,
) -> Result<LlmTestResult, String> {
    let t0 = std::time::Instant::now();
    let response = match request_chat_completion(OpenAiChatRequest {
        api_url: &api_url,
        api_key: &api_key,
        model: &model,
        system_prompt: None,
        user_prompt: "Odpowiedz tylko jednym słowem: 'Działa'",
        temperature: 0.1,
        max_tokens: 20,
        timeout: Duration::from_secs(15),
    })
    .await
    {
        Ok(r) => r,
        Err(e) => {
            let elapsed = t0.elapsed().as_millis() as u64;
            return Ok(LlmTestResult::failure(
                elapsed,
                format_openai_http_error(e, CHAT_ERROR_MESSAGES),
            ));
        }
    };
    let elapsed = t0.elapsed().as_millis() as u64;

    let reply = response
        .content
        .as_deref()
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
pub async fn evaluate_llm_judge(
    prompt: String,
    api_url: String,
    api_key: String,
    model: String,
) -> Result<LlmJudgeResult, String> {
    let raw_url = validate_openai_endpoint(&api_url, &api_key).map_err(|err| match err {
        OpenAiEndpointError::MissingUrl => "Brak skonfigurowanego adresu API LLM. Przejdź do Ustawienia -> AI / LLM i wpisz adres endpointu (np. OpenAI, Groq, OpenRouter lub Ollama).".to_string(),
        OpenAiEndpointError::MissingApiKey => "Brak klucza API LLM dla zewnętrznego dostawcy. Uzupełnij klucz w zakładce Ustawienia -> AI / LLM.".to_string(),
    })?;

    let t0 = std::time::Instant::now();
    let response = request_chat_completion(OpenAiChatRequest {
        api_url: &raw_url,
        api_key: &api_key,
        model: &model,
        system_prompt: None,
        user_prompt: &prompt,
        temperature: 0.1,
        max_tokens: 450,
        timeout: Duration::from_secs(45),
    })
    .await
    .map_err(|err| format_openai_http_error(err, JUDGE_ERROR_MESSAGES))?;

    if let Some(err_msg) = response
        .body
        .get("error")
        .and_then(|e| e.get("message"))
        .and_then(|m| m.as_str())
    {
        return Err(format!("Błąd API LLM: {err_msg}"));
    }

    let content = response
        .content
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Model LLM-as-a-Judge zwrócił pustą odpowiedź.".to_string())?
        .to_string();

    let duration_ms = (t0.elapsed().as_millis() as u64).max(1);
    Ok(LlmJudgeResult {
        content,
        model: response.model,
        duration_ms,
    })
}

#[tauri::command]
pub async fn fetch_llm_models(api_url: String, api_key: String) -> Result<ModelListResult, String> {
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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalLlmUnloadResult {
    pub unloaded: bool,
    pub provider: String,
    pub message: String,
}

fn parse_loopback_url(raw: &str) -> Option<reqwest::Url> {
    let url = reqwest::Url::parse(raw.trim()).ok()?;
    if !matches!(url.scheme(), "http" | "https") {
        return None;
    }
    if !url.username().is_empty() || url.password().is_some() {
        return None;
    }
    let host = url.host_str()?;
    if !matches!(host, "127.0.0.1" | "localhost" | "[::1]") {
        return None;
    }
    Some(url)
}

fn is_loopback_http_url(raw: &str) -> bool {
    parse_loopback_url(raw).is_some()
}

fn extract_origin_url(raw: &str) -> Option<String> {
    let url = parse_loopback_url(raw)?;
    let host = url.host_str()?;
    let port_suffix = url.port().map(|p| format!(":{p}")).unwrap_or_default();
    Some(format!("{}://{}{}", url.scheme(), host, port_suffix))
}

/// Best-effort VRAM release for loopback LLM servers (Ollama `keep_alive: 0` or `llama-swap` `/unload`).
/// Refuses non-loopback hosts so cloud API keys/endpoints are never contacted.
#[tauri::command]
pub async fn unload_local_llm(
    api_url: String,
    model: String,
) -> Result<LocalLlmUnloadResult, String> {
    let trimmed_url = api_url.trim();
    if trimmed_url.is_empty() || !is_loopback_http_url(trimmed_url) {
        return Ok(LocalLlmUnloadResult {
            unloaded: false,
            provider: "remote".to_string(),
            message: "Skipped unload: configured LLM endpoint is not local/loopback.".to_string(),
        });
    }
    let Some(origin) = extract_origin_url(trimmed_url) else {
        return Ok(LocalLlmUnloadResult {
            unloaded: false,
            provider: "unknown".to_string(),
            message: "Skipped unload: invalid local LLM URL.".to_string(),
        });
    };

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(5))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;

    let model_name = model.trim();
    if !model_name.is_empty() {
        let ollama_url = format!("{origin}/api/generate");
        let payload = serde_json::json!({
            "model": model_name,
            "prompt": "",
            "stream": false,
            "keep_alive": 0
        });
        if let Ok(resp) = client.post(&ollama_url).json(&payload).send().await
            && resp.status().is_success()
        {
            return Ok(LocalLlmUnloadResult {
                unloaded: true,
                provider: "ollama".to_string(),
                message: format!("Requested Ollama unload for {model_name} (keep_alive=0)."),
            });
        }
    }

    // Official llama-swap unload endpoint (POST /api/models/unload), with legacy GET /unload fallback.
    let llama_swap_api_unload = format!("{origin}/api/models/unload");
    if let Ok(resp) = client.post(&llama_swap_api_unload).send().await
        && resp.status().is_success()
    {
        return Ok(LocalLlmUnloadResult {
            unloaded: true,
            provider: "llama-swap".to_string(),
            message: "Requested llama-swap POST /api/models/unload to release VRAM.".to_string(),
        });
    }

    let llama_swap_url = format!("{origin}/unload");
    if let Ok(resp) = client.get(&llama_swap_url).send().await
        && resp.status().is_success()
    {
        return Ok(LocalLlmUnloadResult {
            unloaded: true,
            provider: "llama-swap".to_string(),
            message: "Requested llama-swap /unload to release VRAM.".to_string(),
        });
    }

    Ok(LocalLlmUnloadResult {
        unloaded: false,
        provider: "local".to_string(),
        message:
            "No supported unload endpoint responded (Ollama /api/generate or llama-swap /api/models/unload)."
                .to_string(),
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalLlmRouterStatus {
    pub reachable: bool,
    pub provider: String,
    pub running_models: Vec<String>,
    pub message: String,
}

fn parse_running_model_names(json: &serde_json::Value) -> Vec<String> {
    let mut names = Vec::new();
    if let Some(arr) = json.get("running").and_then(|v| v.as_array()) {
        for item in arr {
            if let Some(name) = item
                .get("model")
                .or_else(|| item.get("id"))
                .and_then(|v| v.as_str())
            {
                names.push(name.to_string());
            } else if let Some(s) = item.as_str() {
                names.push(s.to_string());
            }
        }
    } else if let Some(arr) = json.as_array() {
        for item in arr {
            if let Some(name) = item
                .get("model")
                .or_else(|| item.get("id"))
                .and_then(|v| v.as_str())
            {
                names.push(name.to_string());
            }
        }
    } else if let Some(arr) = json.get("models").and_then(|v| v.as_array()) {
        for item in arr {
            if let Some(name) = item
                .get("name")
                .or_else(|| item.get("model"))
                .and_then(|v| v.as_str())
            {
                names.push(name.to_string());
            }
        }
    }
    names
}

/// Queries running models on a loopback `llama-swap` (`GET /running`) or Ollama (`GET /api/ps`) router.
#[tauri::command]
pub async fn get_local_llm_router_status(api_url: String) -> Result<LocalLlmRouterStatus, String> {
    let trimmed = api_url.trim();
    if trimmed.is_empty() || !is_loopback_http_url(trimmed) {
        return Ok(LocalLlmRouterStatus {
            reachable: false,
            provider: "remote".to_string(),
            running_models: Vec::new(),
            message: "Skipped: endpoint is not local/loopback.".to_string(),
        });
    }
    let Some(origin) = extract_origin_url(trimmed) else {
        return Ok(LocalLlmRouterStatus {
            reachable: false,
            provider: "unknown".to_string(),
            running_models: Vec::new(),
            message: "Invalid local URL.".to_string(),
        });
    };
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(4))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;

    if let Ok(resp) = client.get(format!("{origin}/running")).send().await
        && resp.status().is_success()
    {
        let body = resp.json::<serde_json::Value>().await.unwrap_or_default();
        let running_models = parse_running_model_names(&body);
        return Ok(LocalLlmRouterStatus {
            reachable: true,
            provider: "llama-swap".to_string(),
            message: format!("llama-swap online ({} active).", running_models.len()),
            running_models,
        });
    }

    if let Ok(resp) = client.get(format!("{origin}/api/ps")).send().await
        && resp.status().is_success()
    {
        let body = resp.json::<serde_json::Value>().await.unwrap_or_default();
        let running_models = parse_running_model_names(&body);
        return Ok(LocalLlmRouterStatus {
            reachable: true,
            provider: "ollama".to_string(),
            message: format!("Ollama online ({} active).", running_models.len()),
            running_models,
        });
    }

    Ok(LocalLlmRouterStatus {
        reachable: false,
        provider: "local".to_string(),
        running_models: Vec::new(),
        message: "No llama-swap (/running) or Ollama (/api/ps) router responded.".to_string(),
    })
}

/// Sends a loopback-only control action (`unload_all`, `pause`, `resume`, or `unload_model`) to `llama-swap`.
#[tauri::command]
pub async fn control_local_llm_router(
    api_url: String,
    action: String,
    model: Option<String>,
) -> Result<LocalLlmUnloadResult, String> {
    let trimmed = api_url.trim();
    if trimmed.is_empty() || !is_loopback_http_url(trimmed) {
        return Ok(LocalLlmUnloadResult {
            unloaded: false,
            provider: "remote".to_string(),
            message: "Refused: router control only targets loopback URLs.".to_string(),
        });
    }
    let Some(origin) = extract_origin_url(trimmed) else {
        return Err("Invalid loopback URL.".to_string());
    };
    let act = action.trim().to_ascii_lowercase();
    let route = match act.as_str() {
        "unload_all" => format!("{origin}/api/models/unload"),
        "pause" => format!("{origin}/api/models/pause"),
        "resume" => format!("{origin}/api/models/resume"),
        "unload_model" => {
            let m = model.unwrap_or_default().trim().to_string();
            if m.is_empty() || m.contains('/') || m.contains("..") {
                return Err("Invalid model identifier.".to_string());
            }
            format!("{origin}/api/models/unload/{m}")
        }
        _ => return Err("Unsupported router action.".to_string()),
    };
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(5))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;
    let resp = client
        .post(&route)
        .send()
        .await
        .map_err(|e| format!("llama-swap request failed: {e}"))?;
    if resp.status().is_success() {
        Ok(LocalLlmUnloadResult {
            unloaded: act != "resume",
            provider: "llama-swap".to_string(),
            message: format!("llama-swap action '{act}' succeeded."),
        })
    } else {
        Ok(LocalLlmUnloadResult {
            unloaded: false,
            provider: "llama-swap".to_string(),
            message: format!("llama-swap responded HTTP {} for '{act}'.", resp.status()),
        })
    }
}

#[tauri::command]
pub async fn get_live_mcp_bridge_status(
    bridge: tauri::State<'_, std::sync::Arc<crate::mcp_bridge::LiveMcpBridgeManager>>,
) -> Result<crate::mcp_bridge::LiveMcpBridgeStatus, String> {
    Ok(bridge.status().await)
}

#[tauri::command]
pub async fn start_live_mcp_bridge(
    app: tauri::AppHandle,
    bridge: tauri::State<'_, std::sync::Arc<crate::mcp_bridge::LiveMcpBridgeManager>>,
    settings_manager: tauri::State<'_, std::sync::Arc<crate::config::SettingsManager>>,
    audiocpp_state: tauri::State<'_, crate::audiocpp::AudioCppState>,
) -> Result<crate::mcp_bridge::LiveMcpBridgeStatus, String> {
    bridge
        .start(
            app,
            settings_manager.inner().clone(),
            audiocpp_state.inner().clone(),
        )
        .await
}

#[tauri::command]
pub async fn stop_live_mcp_bridge(
    bridge: tauri::State<'_, std::sync::Arc<crate::mcp_bridge::LiveMcpBridgeManager>>,
) -> Result<crate::mcp_bridge::LiveMcpBridgeStatus, String> {
    Ok(bridge.stop().await)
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

    #[test]
    fn judge_error_messages_truncate_http_body_and_handle_empty_body() {
        let long_body = "x".repeat(220);
        assert_eq!(
            format_openai_http_error(
                OpenAiHttpError::HttpStatus {
                    status: StatusCode::BAD_GATEWAY,
                    body: long_body,
                },
                JUDGE_ERROR_MESSAGES
            ),
            format!("Sędzia LLM zwrócił HTTP 502: {}", "x".repeat(180))
        );
        assert_eq!(
            format_openai_http_error(
                OpenAiHttpError::HttpStatus {
                    status: StatusCode::INTERNAL_SERVER_ERROR,
                    body: String::new(),
                },
                JUDGE_ERROR_MESSAGES
            ),
            "Sędzia LLM zwrócił HTTP 500"
        );
    }

    #[tokio::test]
    async fn evaluate_llm_judge_rejects_missing_url_or_remote_key() {
        let missing_url = evaluate_llm_judge(
            "prompt".into(),
            "   ".into(),
            "sk-test".into(),
            "gpt-4o-mini".into(),
        )
        .await
        .unwrap_err();
        assert!(missing_url.contains("Brak skonfigurowanego adresu API LLM"));

        let missing_key = evaluate_llm_judge(
            "prompt".into(),
            "https://api.openai.com/v1".into(),
            "   ".into(),
            "gpt-4o-mini".into(),
        )
        .await
        .unwrap_err();
        assert!(missing_key.contains("Brak klucza API LLM dla zewnętrznego dostawcy"));
    }

    #[test]
    fn loopback_guard_allows_only_local_llm_hosts() {
        assert!(is_loopback_http_url("http://127.0.0.1:11434/v1"));
        assert!(is_loopback_http_url("HTTP://127.0.0.1:11434/v1"));
        assert!(is_loopback_http_url("http://localhost:8080/v1"));
        assert!(is_loopback_http_url("http://[::1]:1234/v1"));
        assert!(!is_loopback_http_url("https://api.openai.com/v1"));
        assert!(!is_loopback_http_url("http://127.0.0.1.evil.com/v1"));
        assert!(!is_loopback_http_url("http://[::1]evil.com/v1"));
        assert!(!is_loopback_http_url("http://localhost@evil.com/v1"));
        assert_eq!(
            extract_origin_url("http://127.0.0.1:11434/v1/chat"),
            Some("http://127.0.0.1:11434".to_string())
        );
        assert_eq!(
            extract_origin_url("HTTP://[::1]:1234/v1/chat"),
            Some("http://[::1]:1234".to_string())
        );
    }
}
