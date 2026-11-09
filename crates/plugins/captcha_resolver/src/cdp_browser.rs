use futures_util::{SinkExt, StreamExt};
use serde::Deserialize;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::process::Child;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};
use tokio::net::TcpListener;
use tokio_tungstenite::{connect_async, tungstenite::protocol::Message};

static MSG_COUNTER: AtomicU64 = AtomicU64::new(1);

#[derive(Debug, Deserialize)]
pub struct CdpTarget {
    pub id: String,
    pub title: String,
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

pub struct CdpBrowserManager;

impl CdpBrowserManager {
    /// Wykrywa dostępną przeglądarkę Chromium (Chrome, Edge, Brave)
    pub fn detect_browser_path(custom_path: Option<&str>) -> Option<PathBuf> {
        if let Some(cp) = custom_path {
            let p = PathBuf::from(cp);
            if p.exists() {
                return Some(p);
            }
        }

        // 1. Google Chrome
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
            let p = PathBuf::from(&local_app_data).join(r"Google\Chrome\Application\chrome.exe");
            if p.exists() {
                return Some(p);
            }
        }

        // 2. Microsoft Edge (obecny domyślnie na każdym systemie Windows 10/11)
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
            let p = PathBuf::from(&local_app_data).join(r"Microsoft\Edge\Application\msedge.exe");
            if p.exists() {
                return Some(p);
            }
        }

        // 3. Brave Browser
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
            let p = PathBuf::from(&local_app_data).join(r"BraveSoftware\Brave-Browser\Application\brave.exe");
            if p.exists() {
                return Some(p);
            }
        }

        None
    }

    /// Pobiera dedykowany katalog profilu dla Captcha Resolver
    pub fn get_profile_dir() -> PathBuf {
        dirs::data_local_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("visiglot")
            .join("browser_profiles")
            .join("captcha_resolver")
    }

    /// Znajduje wolny port TCP dla CDP
    pub async fn find_free_port() -> u16 {
        if let Ok(listener) = TcpListener::bind("127.0.0.1:0").await {
            if let Ok(addr) = listener.local_addr() {
                return addr.port();
            }
        }
        9444
    }

    /// Sprawdza czy port debugowania nasłuchuje
    pub async fn is_port_open(port: u16) -> bool {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_millis(500))
            .build();

        if let Ok(client) = client {
            let url = format!("http://127.0.0.1:{}/json/version", port);
            client.get(&url).send().await.is_ok()
        } else {
            false
        }
    }

    /// Uruchamia przeglądarkę w trybie aplikacji standalone z portem debugowania
    pub async fn spawn_app_window(
        target_url: &str,
        custom_path: Option<&str>,
        port: u16,
    ) -> Result<Child, String> {
        let browser_exe = Self::detect_browser_path(custom_path).ok_or_else(|| {
            "Nie odnaleziono przeglądarki Chromium (Chrome, Edge, Brave) do otwarcia resolvera reCAPTCHA".to_string()
        })?;

        let profile_dir = Self::get_profile_dir();
        let _ = std::fs::create_dir_all(&profile_dir);

        log::info!(
            "[CaptchaResolver CDP] Uruchamianie okna aplikacji: {:?} na porcie {} (profil: {:?})",
            browser_exe,
            port,
            profile_dir
        );

        let mut cmd = std::process::Command::new(&browser_exe);
        cmd.arg(format!("--app={}", target_url))
            .arg(format!("--remote-debugging-port={}", port))
            .arg(format!("--user-data-dir={}", profile_dir.display()))
            .arg("--window-size=460,580")
            .arg("--no-first-run")
            .arg("--no-default-browser-check")
            .arg("--disable-session-crashed-bubble")
            .arg("--hide-crash-restore-bubble");

        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x00000200); // CREATE_NEW_PROCESS_GROUP
        }

        let child = cmd
            .spawn()
            .map_err(|e| format!("Błąd uruchamiania procesu przeglądarki {:?}: {}", browser_exe, e))?;

        let start = Instant::now();
        while start.elapsed() < Duration::from_secs(10) {
            tokio::time::sleep(Duration::from_millis(250)).await;
            if Self::is_port_open(port).await {
                log::info!("[CaptchaResolver CDP] Przeglądarka gotowa na porcie {}", port);
                return Ok(child);
            }
        }

        Err(format!("Przeglądarka uruchomiona, lecz port CDP {} nie odpowiada", port))
    }

    /// Pobiera websocket debugger URL dla aktywnej karty
    pub async fn get_tab_ws(port: u16) -> Result<String, String> {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(2))
            .build()
            .map_err(|e| e.to_string())?;

        let list_url = format!("http://127.0.0.1:{}/json/list", port);
        let start = Instant::now();
        let timeout = Duration::from_secs(8);

        while start.elapsed() < timeout {
            if let Ok(resp) = client.get(&list_url).send().await {
                if let Ok(targets) = resp.json::<Vec<CdpTarget>>().await {
                    // 1. Priorytet: karta z docelowym adresem Vision / Cloud
                    for target in &targets {
                        if target.target_type == "page" {
                            if target.url.contains("vision") || target.url.contains("cloud.google") {
                                if let Some(ws) = &target.websocket_debugger_url {
                                    return Ok(ws.clone());
                                }
                            }
                        }
                    }

                    // 2. Karta HTTP/HTTPS (o ile nie jest stroną rozszerzenia ani pustą)
                    for target in &targets {
                        if target.target_type == "page" && target.url.starts_with("http") {
                            if let Some(ws) = &target.websocket_debugger_url {
                                return Ok(ws.clone());
                            }
                        }
                    }
                }
            }
            tokio::time::sleep(Duration::from_millis(200)).await;
        }

        // Fallback: jakakolwiek strona z debuggerem
        if let Ok(resp) = client.get(&list_url).send().await {
            if let Ok(targets) = resp.json::<Vec<CdpTarget>>().await {
                for target in targets {
                    if target.target_type == "page" {
                        if let Some(ws) = target.websocket_debugger_url {
                            return Ok(ws);
                        }
                    }
                }
            }
        }

        Err("Brak aktywnej karty z webSocketDebuggerUrl w przeglądarce".to_string())
    }

    /// Wykonuje kod JavaScript na stronie za pomocą CDP
    pub async fn evaluate_js(ws_url: &str, js_code: &str) -> Result<Value, String> {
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

        let timeout = Duration::from_secs(10);
        let start = Instant::now();

        while start.elapsed() < timeout {
            if let Ok(Some(msg)) = tokio::time::timeout(Duration::from_secs(2), ws_stream.next()).await {
                match msg {
                    Ok(Message::Text(txt)) => {
                        if let Ok(resp) = serde_json::from_str::<CdpResponse>(&txt) {
                            if resp.id == req_id {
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
                    }
                    Ok(Message::Close(_)) => return Err("Połączenie CDP WebSocket zostało zamknięte".to_string()),
                    _ => {}
                }
            }
        }

        Err("Timeout odpowiedzi CDP evaluate_js".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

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
        let res = resp.result.unwrap();
        let val = res
            .get("result")
            .and_then(|r| r.get("value"))
            .or_else(|| res.get("value"))
            .cloned()
            .unwrap_or(Value::Null);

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
        let res = resp.result.unwrap();
        let val = res
            .get("result")
            .and_then(|r| r.get("value"))
            .or_else(|| res.get("value"))
            .cloned()
            .unwrap_or(Value::Null);

        assert_eq!(val.as_str().unwrap(), "VISIGLOT_SOLVED:tok_abc");
    }
}
