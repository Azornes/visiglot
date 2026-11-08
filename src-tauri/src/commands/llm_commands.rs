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
    let raw_url = api_url.trim();
    let base_url = if raw_url.is_empty() {
        "https://api.openai.com/v1"
    } else {
        raw_url.trim_end_matches('/')
    };

    let endpoint = if base_url.ends_with("/chat/completions") {
        base_url.to_string()
    } else {
        format!("{}/chat/completions", base_url)
    };

    let target_model = if model.trim().is_empty() {
        "gpt-4o-mini".to_string()
    } else {
        model.trim().to_string()
    };

    let client = match reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            return Ok(LlmTestResult {
                success: false,
                latency_ms: 0,
                reply: String::new(),
                error: Some(format!("Błąd klienta HTTP: {}", e)),
            })
        }
    };

    let mut req = client.post(&endpoint);
    let trimmed_key = api_key.trim();
    if !trimmed_key.is_empty() {
        let auth_val = if trimmed_key.to_lowercase().starts_with("bearer ") {
            trimmed_key.to_string()
        } else {
            format!("Bearer {}", trimmed_key)
        };
        req = req.header("Authorization", auth_val);
    }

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

    let t0 = std::time::Instant::now();
    let resp = match req.json(&payload).send().await {
        Ok(r) => r,
        Err(e) => {
            let elapsed = t0.elapsed().as_millis() as u64;
            return Ok(LlmTestResult {
                success: false,
                latency_ms: elapsed,
                reply: String::new(),
                error: Some(format!("Błąd sieci / brak połączenia z serwerem: {}", e)),
            });
        }
    };

    let elapsed = t0.elapsed().as_millis() as u64;
    let status = resp.status();

    if !status.is_success() {
        let err_body = resp.text().await.unwrap_or_default();
        return Ok(LlmTestResult {
            success: false,
            latency_ms: elapsed,
            reply: String::new(),
            error: Some(format!("HTTP {} error: {}", status, err_body)),
        });
    }

    let body: serde_json::Value = match resp.json().await {
        Ok(b) => b,
        Err(e) => {
            return Ok(LlmTestResult {
                success: false,
                latency_ms: elapsed,
                reply: String::new(),
                error: Some(format!("Błąd parsowania JSON odpowiedzi: {}", e)),
            });
        }
    };

    let reply = body["choices"][0]["message"]["content"]
        .as_str()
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
    let raw_url = api_url.trim();
    let base_url = if raw_url.is_empty() {
        "https://api.openai.com/v1"
    } else {
        raw_url.trim_end_matches('/')
    };

    let endpoint = if base_url.ends_with("/models") {
        base_url.to_string()
    } else {
        format!("{}/models", base_url)
    };

    let client = match reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            return Ok(ModelListResult {
                success: false,
                models: vec![],
                error: Some(format!("Błąd klienta HTTP: {}", e)),
            })
        }
    };

    let mut req = client.get(&endpoint);
    let trimmed_key = api_key.trim();
    if !trimmed_key.is_empty() {
        let auth_val = if trimmed_key.to_lowercase().starts_with("bearer ") {
            trimmed_key.to_string()
        } else {
            format!("Bearer {}", trimmed_key)
        };
        req = req.header("Authorization", auth_val);
    }

    let resp = match req.send().await {
        Ok(r) => r,
        Err(e) => {
            return Ok(ModelListResult {
                success: false,
                models: vec![],
                error: Some(format!("Nie udało się pobrać modeli: {}", e)),
            });
        }
    };

    let status = resp.status();
    if !status.is_success() {
        let err_body = resp.text().await.unwrap_or_default();
        return Ok(ModelListResult {
            success: false,
            models: vec![],
            error: Some(format!("HTTP {}: {}", status, err_body)),
        });
    }

    let data: OpenAiModelsResponse = match resp.json().await {
        Ok(d) => d,
        Err(e) => {
            return Ok(ModelListResult {
                success: false,
                models: vec![],
                error: Some(format!("Błąd parsowania listy modeli: {}", e)),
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
