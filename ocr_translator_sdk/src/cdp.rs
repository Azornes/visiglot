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
    let base = if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        PathBuf::from(local_app_data).join("visiglot")
    } else {
        std::env::temp_dir().join("visiglot")
    };
    let dir = base.join("browser_profiles").join(subfolder);
    let _ = std::fs::create_dir_all(&dir);
    dir
}

/// Uruchamia proces przeglądarki Chromium z portem CDP, profilem i flagami izolacji.
pub async fn spawn_cdp_browser(options: &BrowserLaunchOptions<'_>) -> Result<std::process::Child, String> {
    let browser_exe = detect_browser_path(options.browser_type, options.custom_path.unwrap_or_default())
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

    let child = cmd
        .spawn()
        .map_err(|e| format!("Błąd uruchamiania procesu przeglądarki {:?}: {}", browser_exe, e))?;

    if wait_for_cdp_port(options.port, Duration::from_secs(10), Duration::from_millis(250)).await {
        return Ok(child);
    }

    Err(format!("Przeglądarka uruchomiona, lecz port CDP {} nie odpowiada po 10 sekundach", options.port))
}

/// Odpytuje port debugera o WebSocket URL aktywnej karty spełniającej filtr URL.
pub async fn get_tab_ws_by_url_filter<F>(port: u16, timeout: Duration, filter: F) -> Result<String, String>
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
                if target.target_type == "page" && filter(&target.url) {
                    if let Some(ws) = &target.websocket_debugger_url {
                        return Ok(ws.clone());
                    }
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
            if target.target_type == "page" && (target.url.starts_with("http") || target.url.starts_with("data:")) {
                if let Some(ws) = target.websocket_debugger_url {
                    return Ok(ws);
                }
            }
        }
    }

    Err(format!("Błąd: brak aktywnej karty z debuggerem na porcie {}", port))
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
        assert_eq!(opt.as_app_window, false);
    }
}
