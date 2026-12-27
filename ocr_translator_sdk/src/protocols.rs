use crate::languages::{to_deepl_source, to_deepl_target, to_english_name, to_google_code};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

// ==========================================
// 1. Google Translate Protocol
// ==========================================
pub const GOOGLE_TRANSLATE_URL: &str = "https://clients5.google.com/translate_a/t";
pub const GOOGLE_TRANSLATE_USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

pub fn google_translate_query_params<'a>(
    text: &'a str,
    from_lang: &'a str,
    to_lang: &'a str,
) -> [(&'static str, &'a str); 4] {
    let sl = to_google_code(from_lang);
    let tl = to_google_code(to_lang);
    [
        ("client", "dict-chrome-ex"),
        ("sl", sl),
        ("tl", tl),
        ("q", text),
    ]
}

pub fn parse_google_translate_response(json: &Value, fallback_text: &str) -> String {
    if let Some(first) = json.as_array().and_then(|arr| arr.first()) {
        if let Some(str_val) = first
            .as_array()
            .and_then(|inner| inner.first())
            .and_then(|s| s.as_str())
        {
            return str_val.to_string();
        } else if let Some(str_val) = first.as_str() {
            return str_val.to_string();
        }
    }

    if let Some(sentences) = json.get("sentences").and_then(|s| s.as_array()) {
        let mut full_trans = String::new();
        for sentence in sentences {
            if let Some(trans) = sentence.get("trans").and_then(|t| t.as_str()) {
                full_trans.push_str(trans);
            }
        }
        if !full_trans.is_empty() {
            return full_trans;
        }
    }

    fallback_text.to_string()
}

// ==========================================
// 2. DeepL Protocol
// ==========================================
#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
pub struct DeepLTranslation {
    pub text: String,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize, PartialEq, Eq)]
pub struct DeepLResponse {
    pub translations: Option<Vec<DeepLTranslation>>,
    pub message: Option<String>,
}

pub fn deepl_endpoint(api_key: &str) -> &'static str {
    if api_key.trim().ends_with(":fx") {
        "https://api-free.deepl.com/v2/translate"
    } else {
        "https://api.deepl.com/v2/translate"
    }
}

pub fn deepl_auth_header(api_key: &str) -> String {
    format!("DeepL-Auth-Key {}", api_key.trim())
}

pub fn build_deepl_payload(text: &str, from_lang: &str, to_lang: &str) -> Value {
    let target_lang = to_deepl_target(to_lang);
    let source_lang = to_deepl_source(from_lang);

    let mut payload = json!({
        "text": [text],
        "target_lang": target_lang
    });

    if let Some(src) = source_lang {
        payload["source_lang"] = json!(src);
    }

    payload
}

pub fn parse_deepl_response(resp: &DeepLResponse, fallback_text: &str) -> Result<String, String> {
    if let Some(first) = resp.translations.as_deref().and_then(|t| t.first()) {
        return Ok(first.text.clone());
    }

    if let Some(msg) = &resp.message {
        return Err(msg.clone());
    }

    if !fallback_text.is_empty() {
        Ok(fallback_text.to_string())
    } else {
        Err("Unknown DeepL error".to_string())
    }
}

// ==========================================
// 3. OpenAI / Custom LLM Protocol
// ==========================================
#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
pub struct ChatMessage {
    pub content: String,
    #[serde(default)]
    pub role: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
pub struct ChatChoice {
    pub message: ChatMessage,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize, PartialEq)]
pub struct ChatCompletionResponse {
    pub choices: Option<Vec<ChatChoice>>,
    pub error: Option<Value>,
}

pub const DEFAULT_OPENAI_BASE_URL: &str = "https://api.openai.com/v1";
pub const DEFAULT_OPENAI_MODEL: &str = "gpt-4o-mini";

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

/// Extracts `choices[0].message.content` from a standard OpenAI chat completion JSON payload.
pub fn extract_chat_completion_content(body: &Value) -> Option<&str> {
    body["choices"][0]["message"]["content"].as_str()
}

pub fn build_custom_llm_prompt(
    to_lang: &str,
    from_lang: &str,
    custom_prompt: Option<&str>,
) -> String {
    if let Some(prompt) = custom_prompt {
        let trimmed = prompt.trim();
        if !trimmed.is_empty() {
            return trimmed.to_string();
        }
    }

    if from_lang == "chat" {
        "Jesteś profesjonalnym asystentem AI ds. tłumaczeń, terminologii Donghua (chińskie animacje, xianxia/wuxia, poziomy kultywacji, techniki) oraz stylistyki napisów. Odpowiadaj rzeczowo, pomocnie i po polsku.".to_string()
    } else {
        let target_name = to_english_name(to_lang);
        format!(
            "You are a professional translator. Translate the given text accurately into {}. Maintain the original formatting, line breaks, and numbering exactly. Output only the translated text, without commentary, greetings, or extra explanations.",
            target_name
        )
    }
}

pub fn build_chat_completion_payload_with_options(
    model: &str,
    system_prompt: Option<&str>,
    user_text: &str,
    temperature: f64,
    max_tokens: Option<u32>,
) -> (String, Value) {
    let target_model = normalize_model_name(model);
    let mut messages = Vec::with_capacity(2);
    if let Some(sys) = system_prompt.map(str::trim).filter(|s| !s.is_empty()) {
        messages.push(json!({ "role": "system", "content": sys }));
    }
    messages.push(json!({ "role": "user", "content": user_text }));
    let mut payload = json!({
        "model": target_model,
        "messages": messages,
        "temperature": temperature
    });
    if let Some(tokens) = max_tokens {
        payload["max_tokens"] = json!(tokens);
    }
    (target_model, payload)
}

pub fn build_chat_completion_payload(
    model: &str,
    system_prompt: &str,
    user_text: &str,
    temperature: f64,
) -> Value {
    build_chat_completion_payload_with_options(
        model,
        Some(system_prompt),
        user_text,
        temperature,
        None,
    )
    .1
}

pub fn parse_chat_completion_response(resp: &ChatCompletionResponse) -> Result<String, String> {
    if let Some(first) = resp.choices.as_deref().and_then(|c| c.first()) {
        return Ok(first.message.content.trim().to_string());
    }

    if let Some(err) = &resp.error {
        if let Some(msg) = err.get("message").and_then(|m| m.as_str()) {
            return Err(format!("LLM error: {}", msg));
        }
        return Err(format!("LLM error response: {}", err));
    }

    Err("Empty response from LLM".to_string())
}

#[cfg(feature = "llm_client")]
pub fn execute_chat_completion(
    client: &reqwest::blocking::Client,
    endpoint: &str,
    api_key: Option<&str>,
    model: &str,
    system_prompt: &str,
    user_text: &str,
    temperature: f64,
) -> Result<String, String> {
    use reqwest::header::{AUTHORIZATION, CONTENT_TYPE, HeaderMap, HeaderValue};

    let mut headers = HeaderMap::new();
    headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
    if let Some(key) = api_key
        && let Some(auth_val) = format_bearer_header(key)
        && let Ok(hv) = HeaderValue::from_str(&auth_val)
    {
        headers.insert(AUTHORIZATION, hv);
    }

    let payload = build_chat_completion_payload(model, system_prompt, user_text, temperature);

    let res = client
        .post(endpoint)
        .headers(headers)
        .json(&payload)
        .send()
        .map_err(|e| format!("LLM network error: {}", e))?;

    if !res.status().is_success() {
        let status = res.status();
        let err_body = res.text().unwrap_or_default();
        return Err(format!("LLM API error ({}): {}", status, err_body));
    }

    let resp: ChatCompletionResponse = res
        .json()
        .map_err(|e| format!("Failed to parse LLM response: {}", e))?;

    parse_chat_completion_response(&resp)
}

#[cfg(feature = "llm_client")]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ChatTranslatorKind {
    OpenAiCompatible,
    Grok,
}

#[cfg(feature = "llm_client")]
#[derive(Default, Deserialize, Clone)]
pub struct ChatTranslatorEngineConfig {
    #[serde(default)]
    pub openai_api_url: String,
    #[serde(default)]
    pub openai_api_key: String,
    #[serde(default)]
    pub openai_model: String,
    #[serde(default)]
    pub custom_prompt: String,
    #[serde(default)]
    pub prompt_prefix: String,
}

/// Współdzielony silnik tłumaczenia oparty o API Chat Completions dla wtyczek OpenAI-compatible i Grok.
#[cfg(feature = "llm_client")]
pub struct GenericChatTranslatorEngine {
    kind: ChatTranslatorKind,
    client: reqwest::blocking::Client,
    config: ChatTranslatorEngineConfig,
}

#[cfg(feature = "llm_client")]
impl GenericChatTranslatorEngine {
    pub fn openai_compatible() -> Self {
        Self {
            kind: ChatTranslatorKind::OpenAiCompatible,
            client: reqwest::blocking::Client::new(),
            config: ChatTranslatorEngineConfig::default(),
        }
    }

    pub fn grok() -> Self {
        Self {
            kind: ChatTranslatorKind::Grok,
            client: reqwest::blocking::Client::new(),
            config: ChatTranslatorEngineConfig::default(),
        }
    }
}

#[cfg(feature = "llm_client")]
impl crate::TranslatorEngine for GenericChatTranslatorEngine {
    fn init(
        &mut self,
        config_json: abi_stable::std_types::RStr<'_>,
    ) -> abi_stable::std_types::RResult<(), abi_stable::std_types::RBoxError> {
        crate::init_json_config(&mut self.config, config_json)
    }

    fn translate(
        &self,
        text: abi_stable::std_types::RStr<'_>,
        from: abi_stable::std_types::RStr<'_>,
        to: abi_stable::std_types::RStr<'_>,
    ) -> abi_stable::std_types::RResult<
        abi_stable::std_types::RString,
        abi_stable::std_types::RBoxError,
    > {
        use abi_stable::std_types::{RBoxError, ROk, RResult, RString};

        match self.kind {
            ChatTranslatorKind::OpenAiCompatible => {
                let endpoint =
                    build_openai_endpoint(&self.config.openai_api_url, "/chat/completions");
                let model = normalize_model_name(&self.config.openai_model);
                let sys_prompt = build_custom_llm_prompt(
                    to.as_str(),
                    from.as_str(),
                    Some(&self.config.custom_prompt),
                );
                match execute_chat_completion(
                    &self.client,
                    &endpoint,
                    Some(&self.config.openai_api_key),
                    &model,
                    &sys_prompt,
                    text.as_str(),
                    0.3,
                ) {
                    Ok(trans) => ROk(RString::from(trans)),
                    Err(err) => RResult::RErr(RBoxError::new(std::io::Error::other(err))),
                }
            }
            ChatTranslatorKind::Grok => {
                let key = self.config.openai_api_key.trim();
                if !key.is_empty() {
                    let user_content = if !self.config.prompt_prefix.is_empty() {
                        format!("{}: {}", self.config.prompt_prefix, text.as_str())
                    } else {
                        text.as_str().to_string()
                    };
                    let sys_prompt = "You are Grok, an intelligent AI translator. Translate the text accurately into the target language. Preserve line numbers and formatting exactly.";
                    return match execute_chat_completion(
                        &self.client,
                        "https://api.x.ai/v1/chat/completions",
                        Some(key),
                        "grok-beta",
                        sys_prompt,
                        &user_content,
                        0.3,
                    ) {
                        Ok(translated) => ROk(RString::from(translated)),
                        Err(err) => RResult::RErr(RBoxError::new(std::io::Error::other(format!(
                            "Błąd x.ai Grok API: {}",
                            err
                        )))),
                    };
                }
                if self.config.prompt_prefix == "TEST" {
                    let translated = format!(
                        "[TEST] [Grok AI ({} -> {})]: {}",
                        from.as_str(),
                        to.as_str(),
                        text.as_str()
                    );
                    return ROk(RString::from(translated));
                }
                RResult::RErr(RBoxError::new(std::io::Error::new(
                    std::io::ErrorKind::NotFound,
                    "Brak klucza API x.ai Grok — wpisz klucz API w Ustawieniach (api.x.ai)",
                )))
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_google_translate_params_and_parsing() {
        let params = google_translate_query_params("Hello world", "en", "pl");
        assert_eq!(params[0], ("client", "dict-chrome-ex"));
        assert_eq!(params[1], ("sl", "en"));
        assert_eq!(params[2], ("tl", "pl"));
        assert_eq!(params[3], ("q", "Hello world"));

        // Format 1: nested array
        let nested_json = json!([["Witaj świecie", "Hello world", null, null, 1]]);
        assert_eq!(
            parse_google_translate_response(&nested_json, "Hello world"),
            "Witaj świecie"
        );

        // Format 2: flat array
        let flat_json = json!(["Witaj świecie"]);
        assert_eq!(
            parse_google_translate_response(&flat_json, "Hello world"),
            "Witaj świecie"
        );

        // Format 3: sentences object
        let sentence_json = json!({
            "sentences": [
                { "trans": "Witaj " },
                { "trans": "świecie" }
            ]
        });
        assert_eq!(
            parse_google_translate_response(&sentence_json, "fallback"),
            "Witaj świecie"
        );

        // Fallback case
        let empty_json = json!({});
        assert_eq!(
            parse_google_translate_response(&empty_json, "fallback"),
            "fallback"
        );
    }

    #[test]
    fn test_deepl_protocol_endpoint_and_payload() {
        assert_eq!(
            deepl_endpoint("abcd-1234:fx"),
            "https://api-free.deepl.com/v2/translate"
        );
        assert_eq!(
            deepl_endpoint("abcd-1234"),
            "https://api.deepl.com/v2/translate"
        );
        assert_eq!(
            deepl_auth_header("my-secret-key "),
            "DeepL-Auth-Key my-secret-key"
        );

        let payload_with_src = build_deepl_payload("Hello", "en", "pl");
        assert_eq!(payload_with_src["text"], json!(["Hello"]));
        assert_eq!(payload_with_src["target_lang"], "PL");
        assert_eq!(payload_with_src["source_lang"], "EN");

        let payload_auto_src = build_deepl_payload("Hello", "auto", "pl");
        assert_eq!(payload_auto_src["source_lang"], Value::Null);

        let success_resp: DeepLResponse =
            serde_json::from_str(r#"{"translations":[{"text":"Witaj"}]}"#).unwrap();
        assert_eq!(
            parse_deepl_response(&success_resp, "Hello").unwrap(),
            "Witaj"
        );

        let err_resp: DeepLResponse =
            serde_json::from_str(r#"{"message":"Quota exceeded"}"#).unwrap();
        assert_eq!(
            parse_deepl_response(&err_resp, "Hello").unwrap_err(),
            "Quota exceeded"
        );
    }

    #[test]
    fn test_custom_llm_protocol_endpoint_and_payload() {
        assert_eq!(normalize_openai_base_url(""), DEFAULT_OPENAI_BASE_URL);
        assert_eq!(
            normalize_openai_base_url(" https://example.com/v1/// "),
            "https://example.com/v1"
        );
        assert_eq!(
            build_openai_endpoint("", "/chat/completions"),
            "https://api.openai.com/v1/chat/completions"
        );
        assert_eq!(
            build_openai_endpoint("http://localhost:11434/v1/", "/chat/completions"),
            "http://localhost:11434/v1/chat/completions"
        );
        assert_eq!(
            build_openai_endpoint(
                "https://api.groq.com/openai/v1/chat/completions",
                "/chat/completions"
            ),
            "https://api.groq.com/openai/v1/chat/completions"
        );

        assert_eq!(normalize_model_name(""), DEFAULT_OPENAI_MODEL);
        assert_eq!(normalize_model_name("  deepseek-chat  "), "deepseek-chat");

        assert_eq!(
            format_bearer_header(" sk-12345 "),
            Some("Bearer sk-12345".to_string())
        );
        assert_eq!(
            format_bearer_header("bearer my-token"),
            Some("bearer my-token".to_string())
        );
        assert_eq!(format_bearer_header("   "), None);

        assert_eq!(
            extract_chat_completion_content(&serde_json::json!({
                "choices": [{ "message": { "content": "OK" } }]
            })),
            Some("OK")
        );
        assert_eq!(
            extract_chat_completion_content(&serde_json::json!({})),
            None
        );

        let prompt_pl = build_custom_llm_prompt("pl", "en", None);
        assert!(prompt_pl.contains("Polish"));

        let prompt_chat = build_custom_llm_prompt("pl", "chat", None);
        assert!(prompt_chat.contains("Donghua"));

        let custom_override = build_custom_llm_prompt("pl", "en", Some("Custom rule"));
        assert_eq!(custom_override, "Custom rule");

        let payload = build_chat_completion_payload("gpt-4o", "sys", "usr", 0.5);
        assert_eq!(payload["model"], "gpt-4o");
        assert_eq!(payload["temperature"], 0.5);

        let (norm_model, opt_payload) =
            build_chat_completion_payload_with_options("  ", Some("  "), "usr", 0.2, Some(300));
        assert_eq!(norm_model, DEFAULT_OPENAI_MODEL);
        assert_eq!(opt_payload["messages"].as_array().unwrap().len(), 1);
        assert_eq!(opt_payload["max_tokens"], 300);

        let success_resp: ChatCompletionResponse = serde_json::from_str(
            r#"{"choices":[{"message":{"role":"assistant","content":"  Tłumaczenie tekstu  "}}]}"#,
        )
        .unwrap();
        assert_eq!(
            parse_chat_completion_response(&success_resp).unwrap(),
            "Tłumaczenie tekstu"
        );

        let err_resp: ChatCompletionResponse =
            serde_json::from_str(r#"{"error":{"message":"Invalid model"}}"#).unwrap();
        assert_eq!(
            parse_chat_completion_response(&err_resp).unwrap_err(),
            "LLM error: Invalid model"
        );

        let raw_err_resp: ChatCompletionResponse =
            serde_json::from_str(r#"{"error":"rate_limited"}"#).unwrap();
        assert_eq!(
            parse_chat_completion_response(&raw_err_resp).unwrap_err(),
            r#"LLM error response: "rate_limited""#
        );

        let empty_choices_resp: ChatCompletionResponse =
            serde_json::from_str(r#"{"choices":[]}"#).unwrap();
        assert_eq!(
            parse_chat_completion_response(&empty_choices_resp).unwrap_err(),
            "Empty response from LLM"
        );

        assert_eq!(
            parse_chat_completion_response(&ChatCompletionResponse::default()).unwrap_err(),
            "Empty response from LLM"
        );
    }

    #[cfg(feature = "llm_client")]
    mod llm_client_tests {
        use super::*;
        use crate::TranslatorEngine;
        use abi_stable::std_types::RStr;
        use std::io::{Read, Write};
        use std::net::TcpListener;
        use std::sync::mpsc;
        use std::thread;
        use std::time::Duration;

        fn spawn_mock_http_server(
            status_line: &'static str,
            content_type: &'static str,
            body: String,
        ) -> (String, mpsc::Receiver<String>, thread::JoinHandle<()>) {
            let listener = TcpListener::bind("127.0.0.1:0").expect("bind loopback");
            let addr = listener.local_addr().expect("local_addr");
            let (tx, rx) = mpsc::channel();
            let handle = thread::spawn(move || {
                let (mut stream, _) = listener.accept().expect("accept");
                let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
                let mut raw = Vec::new();
                let mut buf = [0u8; 4096];
                let header_end = loop {
                    let n = stream.read(&mut buf).expect("read request");
                    if n == 0 {
                        break None;
                    }
                    raw.extend_from_slice(&buf[..n]);
                    if let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
                        break Some(pos + 4);
                    }
                };
                if let Some(end) = header_end {
                    let headers = String::from_utf8_lossy(&raw[..end]);
                    let content_len = headers
                        .lines()
                        .find_map(|line| {
                            let (k, v) = line.split_once(':')?;
                            if k.trim().eq_ignore_ascii_case("content-length") {
                                v.trim().parse::<usize>().ok()
                            } else {
                                None
                            }
                        })
                        .unwrap_or(0);
                    while raw.len() < end + content_len {
                        let n = stream.read(&mut buf).expect("read body");
                        if n == 0 {
                            break;
                        }
                        raw.extend_from_slice(&buf[..n]);
                    }
                }
                let _ = tx.send(String::from_utf8_lossy(&raw).into_owned());
                let resp = format!(
                    "HTTP/1.1 {status_line}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = stream.write_all(resp.as_bytes());
                let _ = stream.flush();
            });
            (format!("http://{addr}"), rx, handle)
        }

        fn split_http_request(raw: &str) -> (&str, Value) {
            let (head, body) = raw
                .split_once("\r\n\r\n")
                .expect("HTTP header/body separator");
            let json: Value = serde_json::from_str(body).expect("valid JSON request body");
            (head, json)
        }

        #[test]
        fn test_openai_compatible_translate_loopback_success_and_headers() {
            let (base_url, rx, h) = spawn_mock_http_server(
                "200 OK",
                "application/json",
                r#"{"choices":[{"message":{"role":"assistant","content":"  Witaj świecie  "}}]}"#
                    .to_string(),
            );
            let mut engine = GenericChatTranslatorEngine::openai_compatible();
            assert_eq!(engine.kind, ChatTranslatorKind::OpenAiCompatible);

            let cfg = json!({
                "openai_api_url": format!("{base_url}/v1/"),
                "openai_api_key": "sk-test-123",
                "openai_model": "",
                "custom_prompt": ""
            });
            assert!(engine.init(RStr::from(cfg.to_string().as_str())).is_ok());

            let out = engine
                .translate(
                    RStr::from("Hello world"),
                    RStr::from("en"),
                    RStr::from("pl"),
                )
                .unwrap();
            let raw = rx.recv().unwrap();
            h.join().unwrap();

            assert_eq!(out.as_str(), "Witaj świecie");
            let (head, payload) = split_http_request(&raw);
            assert!(head.starts_with("POST /v1/chat/completions HTTP/1.1"));
            assert!(
                head.to_ascii_lowercase()
                    .contains("authorization: bearer sk-test-123")
            );
            assert!(
                head.to_ascii_lowercase()
                    .contains("content-type: application/json")
            );
            assert_eq!(payload["model"], DEFAULT_OPENAI_MODEL);
            assert_eq!(payload["temperature"], 0.3);
            assert!(
                payload["messages"][0]["content"]
                    .as_str()
                    .unwrap()
                    .contains("Polish")
            );
            assert_eq!(payload["messages"][1]["content"], "Hello world");
        }

        #[test]
        fn test_openai_compatible_full_endpoint_custom_prompt_and_chat_mode() {
            // Full endpoint URL should not duplicate /chat/completions; empty key omits Authorization;
            // custom_prompt overrides default system prompt.
            let (base_url, rx, h) = spawn_mock_http_server(
                "200 OK",
                "application/json",
                r#"{"choices":[{"message":{"content":"Custom OK"}}]}"#.to_string(),
            );
            let mut engine = GenericChatTranslatorEngine::openai_compatible();
            let cfg = json!({
                "openai_api_url": format!("{base_url}/api/chat/completions"),
                "openai_api_key": "   ",
                "openai_model": "  my-model  ",
                "custom_prompt": "  Reply strictly in upper case.  "
            });
            engine.init(RStr::from(cfg.to_string().as_str())).unwrap();

            let out = engine
                .translate(RStr::from("ping"), RStr::from("en"), RStr::from("pl"))
                .unwrap();
            let raw = rx.recv().unwrap();
            h.join().unwrap();

            assert_eq!(out.as_str(), "Custom OK");
            let (head, payload) = split_http_request(&raw);
            assert!(head.starts_with("POST /api/chat/completions HTTP/1.1"));
            assert!(!head.to_ascii_lowercase().contains("authorization:"));
            assert_eq!(payload["model"], "my-model");
            assert_eq!(
                payload["messages"][0]["content"],
                "Reply strictly in upper case."
            );

            // from = "chat" uses Donghua assistant prompt; existing bearer prefix is preserved.
            let (base_url2, rx2, h2) = spawn_mock_http_server(
                "200 OK",
                "application/json",
                r#"{"choices":[{"message":{"content":"Odpowiedź"}}]}"#.to_string(),
            );
            let cfg2 = json!({
                "openai_api_url": base_url2,
                "openai_api_key": "bearer preformatted-token",
                "openai_model": "gpt-4o",
                "custom_prompt": ""
            });
            engine.init(RStr::from(cfg2.to_string().as_str())).unwrap();

            let out2 = engine
                .translate(
                    RStr::from("Co to xianxia?"),
                    RStr::from("chat"),
                    RStr::from("pl"),
                )
                .unwrap();
            let raw2 = rx2.recv().unwrap();
            h2.join().unwrap();
            assert_eq!(out2.as_str(), "Odpowiedź");
            let (head2, payload2) = split_http_request(&raw2);
            assert!(
                head2
                    .to_ascii_lowercase()
                    .contains("authorization: bearer preformatted-token")
            );
            assert!(
                payload2["messages"][0]["content"]
                    .as_str()
                    .unwrap()
                    .contains("Donghua")
            );
        }

        #[test]
        fn test_openai_compatible_error_paths_and_init_retention() {
            let mut engine = GenericChatTranslatorEngine::openai_compatible();

            // HTTP 500 error
            let (base_url, _rx, h) = spawn_mock_http_server(
                "500 Internal Server Error",
                "text/plain",
                "server exploded".to_string(),
            );
            let cfg = json!({
                "openai_api_url": base_url,
                "openai_api_key": "sk-err"
            });
            engine.init(RStr::from(cfg.to_string().as_str())).unwrap();
            // Empty/malformed init keeps previous valid config.
            engine.init(RStr::from("")).unwrap();
            engine.init(RStr::from("{not-json")).unwrap();
            let http_err = engine
                .translate(RStr::from("Hi"), RStr::from("en"), RStr::from("pl"))
                .unwrap_err()
                .to_string();
            h.join().unwrap();
            assert!(http_err.contains("LLM API error (500"));
            assert!(http_err.contains("server exploded"));

            // Malformed JSON body on HTTP 200
            let (base_url, _rx, h) =
                spawn_mock_http_server("200 OK", "application/json", "{not-json".to_string());
            engine
                .init(RStr::from(
                    json!({ "openai_api_url": base_url }).to_string().as_str(),
                ))
                .unwrap();
            let parse_err = engine
                .translate(RStr::from("Hi"), RStr::from("en"), RStr::from("pl"))
                .unwrap_err()
                .to_string();
            h.join().unwrap();
            assert!(parse_err.contains("Failed to parse LLM response"));

            // API error JSON on HTTP 200
            let (base_url, _rx, h) = spawn_mock_http_server(
                "200 OK",
                "application/json",
                r#"{"error":{"message":"bad key"}}"#.to_string(),
            );
            engine
                .init(RStr::from(
                    json!({ "openai_api_url": base_url }).to_string().as_str(),
                ))
                .unwrap();
            let api_err = engine
                .translate(RStr::from("Hi"), RStr::from("en"), RStr::from("pl"))
                .unwrap_err()
                .to_string();
            h.join().unwrap();
            assert!(api_err.contains("LLM error: bad key"));

            // Empty choices on HTTP 200
            let (base_url, _rx, h) = spawn_mock_http_server(
                "200 OK",
                "application/json",
                r#"{"choices":[]}"#.to_string(),
            );
            engine
                .init(RStr::from(
                    json!({ "openai_api_url": base_url }).to_string().as_str(),
                ))
                .unwrap();
            let empty_err = engine
                .translate(RStr::from("Hi"), RStr::from("en"), RStr::from("pl"))
                .unwrap_err()
                .to_string();
            h.join().unwrap();
            assert!(empty_err.contains("Empty response from LLM"));

            // Closed loopback port yields network error without touching the internet.
            let closed_listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let closed_addr = closed_listener.local_addr().unwrap();
            drop(closed_listener);
            engine
                .init(RStr::from(
                    json!({ "openai_api_url": format!("http://{closed_addr}") })
                        .to_string()
                        .as_str(),
                ))
                .unwrap();
            let net_err = engine
                .translate(RStr::from("Hi"), RStr::from("en"), RStr::from("pl"))
                .unwrap_err()
                .to_string();
            assert!(net_err.contains("LLM network error"));
        }

        #[test]
        fn test_grok_missing_key_and_test_mode() {
            let mut engine = GenericChatTranslatorEngine::grok();
            assert_eq!(engine.kind, ChatTranslatorKind::Grok);

            let err = engine
                .translate(RStr::from("Hello"), RStr::from("en"), RStr::from("pl"))
                .unwrap_err();
            assert!(err.to_string().contains("Brak klucza API x.ai Grok"));
            assert_eq!(
                err.downcast_ref::<std::io::Error>().unwrap().kind(),
                std::io::ErrorKind::NotFound
            );

            // Whitespace-only key and lowercase "test" prefix still return NotFound.
            engine
                .init(RStr::from(
                    r#"{"openai_api_key":"   ","prompt_prefix":"test"}"#,
                ))
                .unwrap();
            let err_ws = engine
                .translate(RStr::from("Hello"), RStr::from("en"), RStr::from("pl"))
                .unwrap_err();
            assert!(err_ws.to_string().contains("Brak klucza API x.ai Grok"));

            // Exact "TEST" prefix returns offline mock translation.
            engine
                .init(RStr::from(
                    r#"{"openai_api_key":"  ","prompt_prefix":"TEST"}"#,
                ))
                .unwrap();
            // Empty / invalid init keeps TEST config.
            engine.init(RStr::from("")).unwrap();
            engine.init(RStr::from("{bad")).unwrap();
            let out = engine
                .translate(RStr::from("こんにちは"), RStr::from("ja"), RStr::from("en"))
                .unwrap();
            assert_eq!(out.as_str(), "[TEST] [Grok AI (ja -> en)]: こんにちは");
        }
    }
}
