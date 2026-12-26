use futures_util::{SinkExt, StreamExt};
use serde::Deserialize;
use serde_json::{Value, json};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};
use tokio::net::TcpListener;
use tokio_tungstenite::{connect_async, tungstenite::Message};

static MSG_COUNTER: AtomicU64 = AtomicU64::new(1);

#[derive(Debug, Deserialize)]
#[allow(dead_code)]
pub struct CdpTarget {
    pub id: String,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(rename = "type")]
    pub target_type: String,
    pub url: String,
    #[serde(rename = "webSocketDebuggerUrl")]
    pub websocket_debugger_url: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct CdpResponse {
    pub id: u64,
    #[serde(default)]
    pub result: Option<Value>,
    #[serde(default)]
    pub error: Option<Value>,
}

/// Znajduje wolny port TCP dla CDP.
pub async fn find_free_port(fallback: u16) -> u16 {
    if let Ok(listener) = TcpListener::bind("127.0.0.1:0").await
        && let Ok(addr) = listener.local_addr()
    {
        return addr.port();
    }
    fallback
}

/// Sprawdza czy port debugowania Chromium nasłuchuje.
pub async fn is_port_open(port: u16, timeout_ms: u64) -> bool {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_millis(timeout_ms))
        .build();

    if let Ok(client) = client {
        let url = format!("http://127.0.0.1:{}/json/version", port);
        client.get(&url).send().await.is_ok()
    } else {
        false
    }
}

/// Czeka aż port debugowania CDP zacznie odpowiadać.
pub async fn wait_for_cdp_port(port: u16, timeout: Duration, poll_interval: Duration) -> bool {
    let start = Instant::now();
    while start.elapsed() < timeout {
        tokio::time::sleep(poll_interval).await;
        if is_port_open(port, 700).await {
            return true;
        }
    }
    false
}

/// Wyciąga wartość zwrotną `Runtime.evaluate` z obiektu `result` odpowiedzi CDP.
pub fn parse_cdp_eval_value(res: &Value) -> Value {
    res.get("result")
        .and_then(|r| r.get("value"))
        .or_else(|| res.get("value"))
        .cloned()
        .unwrap_or(Value::Null)
}

/// Ewaluuje kod JavaScript na stronie przez protokół CDP WebSocket.
pub async fn evaluate_js(ws_url: &str, js_code: &str, timeout: Duration) -> Result<Value, String> {
    let (mut ws_stream, _) = connect_async(ws_url)
        .await
        .map_err(|e| format!("Błąd połączenia WebSocket z CDP ({}): {}", ws_url, e))?;

    let req_id = MSG_COUNTER.fetch_add(1, Ordering::SeqCst);
    let payload = json!({
        "id": req_id,
        "method": "Runtime.evaluate",
        "params": {
            "expression": js_code,
            "returnByValue": true,
            "awaitPromise": true
        }
    });

    let msg = Message::Text(payload.to_string().into());
    ws_stream
        .send(msg)
        .await
        .map_err(|e| format!("Błąd wysyłania komendy CDP: {}", e))?;

    let start = Instant::now();
    while start.elapsed() < timeout {
        if let Ok(Some(msg)) = tokio::time::timeout(Duration::from_secs(3), ws_stream.next()).await
        {
            match msg {
                Ok(Message::Text(txt)) => {
                    if let Ok(resp) = serde_json::from_str::<CdpResponse>(&txt)
                        && resp.id == req_id
                    {
                        if let Some(err) = resp.error {
                            return Err(format!("Błąd CDP: {}", err));
                        }
                        if let Some(res) = resp.result {
                            if let Some(exc) = res.get("exceptionDetails") {
                                return Err(format!("Wyjątek JS: {}", exc));
                            }
                            let val = parse_cdp_eval_value(&res);
                            return Ok(val);
                        }
                        return Ok(Value::Null);
                    }
                }
                Ok(Message::Close(_)) => {
                    return Err("Połączenie CDP WebSocket zostało zamknięte".to_string());
                }
                Err(e) => return Err(format!("Błąd odczytu WebSocket CDP: {}", e)),
                _ => {}
            }
        }
    }

    Err("Timeout odpowiedzi CDP evaluate_js".to_string())
}

#[derive(Debug, Clone)]
pub struct BrowserLaunchOptions<'a> {
    pub target_url: &'a str,
    pub browser_type: &'a str,
    pub custom_path: Option<&'a str>,
    pub profile_subfolder: &'a str,
    pub custom_profile_dir: Option<&'a str>,
    pub port: u16,
    pub as_app_window: bool,
    pub window_size: Option<(u32, u32)>,
    pub extra_args: &'a [&'a str],
}

impl<'a> Default for BrowserLaunchOptions<'a> {
    fn default() -> Self {
        Self {
            target_url: "",
            browser_type: "auto",
            custom_path: None,
            profile_subfolder: "default",
            custom_profile_dir: None,
            port: 9222,
            as_app_window: false,
            window_size: None,
            extra_args: &[],
        }
    }
}

/// Rozwiązuje dedykowaną ścieżkę do profilu przeglądarki Chromium w LOCALAPPDATA lub TEMP.
pub fn resolve_profile_dir(subfolder: &str) -> PathBuf {
    let dir = crate::resolve_browser_profile_dir(subfolder);
    let _ = std::fs::create_dir_all(&dir);
    dir
}

/// Uruchamia proces przeglądarki Chromium z portem CDP, profilem i flagami izolacji.
pub async fn spawn_cdp_browser(
    options: &BrowserLaunchOptions<'_>,
) -> Result<std::process::Child, String> {
    let browser_exe = crate::detect_browser_path(options.browser_type, options.custom_path.unwrap_or_default())
        .ok_or_else(|| "Nie odnaleziono wspieranej przeglądarki Chromium (Chrome, Edge, Brave). Podaj ścieżkę w Ustawieniach.".to_string())?;

    let profile_dir = if let Some(custom) = options.custom_profile_dir {
        if !custom.trim().is_empty() {
            let p = PathBuf::from(custom.trim());
            let _ = std::fs::create_dir_all(&p);
            p
        } else {
            resolve_profile_dir(options.profile_subfolder)
        }
    } else {
        resolve_profile_dir(options.profile_subfolder)
    };

    let mut cmd = std::process::Command::new(&browser_exe);
    if options.as_app_window {
        cmd.arg(format!("--app={}", options.target_url));
    } else if !options.target_url.is_empty() {
        cmd.arg(options.target_url);
    }
    cmd.arg(format!("--remote-debugging-port={}", options.port))
        .arg(format!("--user-data-dir={}", profile_dir.display()))
        .arg("--no-first-run")
        .arg("--no-default-browser-check")
        .arg("--disable-session-crashed-bubble")
        .arg("--hide-crash-restore-bubble");

    if let Some((w, h)) = options.window_size {
        cmd.arg(format!("--window-size={},{}", w, h));
    }

    for arg in options.extra_args {
        cmd.arg(*arg);
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x00000200); // CREATE_NEW_PROCESS_GROUP
    }

    let child = cmd.spawn().map_err(|e| {
        format!(
            "Błąd uruchamiania procesu przeglądarki {:?}: {}",
            browser_exe, e
        )
    })?;

    if wait_for_cdp_port(
        options.port,
        Duration::from_secs(10),
        Duration::from_millis(250),
    )
    .await
    {
        return Ok(child);
    }

    Err(format!(
        "Przeglądarka uruchomiona, lecz port CDP {} nie odpowiada po 10 sekundach",
        options.port
    ))
}

/// Odpytuje port debugera o WebSocket URL aktywnej karty spełniającej filtr URL.
pub async fn get_tab_ws_by_url_filter<F>(
    port: u16,
    timeout: Duration,
    filter: F,
) -> Result<String, String>
where
    F: Fn(&str) -> bool,
{
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(2))
        .build()
        .map_err(|e| e.to_string())?;

    let list_url = format!("http://127.0.0.1:{}/json/list", port);
    let start = Instant::now();

    while start.elapsed() < timeout {
        if let Ok(resp) = client.get(&list_url).send().await
            && let Ok(targets) = resp.json::<Vec<CdpTarget>>().await
        {
            for target in &targets {
                if target.target_type == "page"
                    && filter(&target.url)
                    && let Some(ws) = &target.websocket_debugger_url
                {
                    return Ok(ws.clone());
                }
            }
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    }

    // Fallback: jakakolwiek strona http z debuggerem
    if let Ok(resp) = client.get(&list_url).send().await
        && let Ok(targets) = resp.json::<Vec<CdpTarget>>().await
    {
        for target in targets {
            if target.target_type == "page"
                && (target.url.starts_with("http") || target.url.starts_with("data:"))
                && let Some(ws) = target.websocket_debugger_url
            {
                return Ok(ws);
            }
        }
    }

    Err(format!(
        "Błąd: brak aktywnej karty z debuggerem na porcie {}",
        port
    ))
}

/// Znajduje pasującą kartę CDP (opcjonalnie ją aktywując) albo otwiera nową z `target_url` i zwraca jej WebSocket URL.
pub async fn get_or_create_tab_ws<F>(
    port: u16,
    target_url: &str,
    activate_existing: bool,
    matcher: F,
) -> Result<String, String>
where
    F: Fn(&str) -> bool,
{
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(3))
        .build()
        .map_err(|e| e.to_string())?;

    let list_url = format!("http://127.0.0.1:{}/json/list", port);
    let resp = client
        .get(&list_url)
        .send()
        .await
        .map_err(|e| format!("Błąd odczytu listy kart z portu {}: {}", port, e))?;

    let targets: Vec<CdpTarget> = resp
        .json()
        .await
        .map_err(|e| format!("Błąd parsowania JSON kart: {}", e))?;

    for target in &targets {
        if target.target_type == "page"
            && matcher(&target.url)
            && let Some(ws) = &target.websocket_debugger_url
        {
            if activate_existing {
                let act_url = format!("http://127.0.0.1:{}/json/activate/{}", port, target.id);
                let _ = client.post(&act_url).send().await;
            }
            return Ok(ws.clone());
        }
    }

    let new_tab_url = format!("http://127.0.0.1:{}/json/new?{}", port, target_url);
    let new_resp = client
        .put(&new_tab_url)
        .send()
        .await
        .map_err(|e| format!("Błąd otwierania nowej karty: {}", e))?;

    let target: CdpTarget = new_resp
        .json()
        .await
        .map_err(|e| format!("Błąd parsowania nowej karty: {}", e))?;

    tokio::time::sleep(Duration::from_millis(1500)).await;

    target
        .websocket_debugger_url
        .ok_or_else(|| "Nowo utworzona karta nie posiada webSocketDebuggerUrl".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_is_port_open_false_on_closed_port() {
        let port = find_free_port(9444).await;
        assert!(!is_port_open(port, 300).await);
    }

    #[test]
    fn test_resolve_profile_dir() {
        let p = resolve_profile_dir("test_subfolder");
        assert!(p.ends_with("test_subfolder"));
        assert!(p.exists());
    }

    #[test]
    fn test_browser_launch_options_default() {
        let opt = BrowserLaunchOptions::default();
        assert_eq!(opt.browser_type, "auto");
        assert_eq!(opt.port, 9222);
        assert!(!opt.as_app_window);
    }

    #[test]
    fn test_cdp_response_parsing_nested_result() {
        let json_str = r#"{
            "id": 1,
            "result": {
                "result": {
                    "type": "object",
                    "value": {
                        "status": "solved",
                        "token": "test_token_12345678901234567890"
                    }
                }
            }
        }"#;
        let resp: CdpResponse = serde_json::from_str(json_str).unwrap();
        assert_eq!(resp.id, 1);
        let val = parse_cdp_eval_value(&resp.result.unwrap());
        assert_eq!(val.get("status").unwrap(), "solved");
        assert_eq!(val.get("token").unwrap(), "test_token_12345678901234567890");
    }

    #[test]
    fn test_cdp_response_parsing_primitive_string() {
        let json_str = r#"{
            "id": 2,
            "result": {
                "result": {
                    "type": "string",
                    "value": "VISIGLOT_SOLVED:tok_abc"
                }
            }
        }"#;
        let resp: CdpResponse = serde_json::from_str(json_str).unwrap();
        assert_eq!(resp.id, 2);
        let val = parse_cdp_eval_value(&resp.result.unwrap());
        assert_eq!(val.as_str().unwrap(), "VISIGLOT_SOLVED:tok_abc");
    }
}
