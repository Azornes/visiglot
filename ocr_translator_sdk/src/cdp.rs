use futures_util::{SinkExt, StreamExt};
use serde::Deserialize;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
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

/// Wykrywa dostępną ścieżkę do przeglądarki Chromium (Chrome, Edge, Brave) lub własnej.
pub fn detect_browser_path(browser_type: &str, custom_path: &str) -> Option<PathBuf> {
    if !custom_path.trim().is_empty() {
        let p = PathBuf::from(custom_path.trim());
        if p.exists() {
            return Some(p);
        }
    }

    let btype = browser_type.to_lowercase();

    // 1. Google Chrome
    if btype == "chrome" || btype == "auto" {
        let chrome_candidates = [
            r"C:\Program Files\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        ];
        for c in &chrome_candidates {
            let p = Path::new(c);
            if p.exists() {
                return Some(p.to_path_buf());
            }
        }
        if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
            let p = PathBuf::from(local_app_data).join(r"Google\Chrome\Application\chrome.exe");
            if p.exists() {
                return Some(p);
            }
        }
    }

    // 2. Microsoft Edge (obecny domyślnie na każdym Windows 10/11)
    if btype == "edge" || btype == "auto" {
        let edge_candidates = [
            r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
            r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        ];
        for c in &edge_candidates {
            let p = Path::new(c);
            if p.exists() {
                return Some(p.to_path_buf());
            }
        }
        if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
            let p = PathBuf::from(local_app_data).join(r"Microsoft\Edge\Application\msedge.exe");
            if p.exists() {
                return Some(p);
            }
        }
    }

    // 3. Brave Browser
    if btype == "brave" || btype == "auto" {
        let brave_candidates = [
            r"C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe",
        ];
        for c in &brave_candidates {
            let p = Path::new(c);
            if p.exists() {
                return Some(p.to_path_buf());
            }
        }
        if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
            let p = PathBuf::from(local_app_data)
                .join(r"BraveSoftware\Brave-Browser\Application\brave.exe");
            if p.exists() {
                return Some(p);
            }
        }
    }

    None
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

    let msg = Message::Text(payload.to_string());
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
                            let val = res
                                .get("result")
                                .and_then(|r| r.get("value"))
                                .or_else(|| res.get("value"))
                                .cloned()
                                .unwrap_or(Value::Null);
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_detect_browser_path_custom_file() {
        let tmp = std::env::temp_dir().join(format!("sdk_cdp_test_{}.exe", std::process::id()));
        std::fs::write(&tmp, b"stub").unwrap();
        assert_eq!(
            detect_browser_path("chrome", &tmp.to_string_lossy()),
            Some(tmp.clone())
        );
        let _ = std::fs::remove_file(&tmp);
    }

    #[tokio::test]
    async fn test_is_port_open_false_on_closed_port() {
        let port = find_free_port(9444).await;
        assert!(!is_port_open(port, 300).await);
    }
}
