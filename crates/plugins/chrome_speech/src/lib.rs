use abi_stable::std_types::{RBoxError, ROk, RResult, RSlice, RStr, RString};
use ocr_translator_sdk::*;
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::path::PathBuf;
use std::process::Child;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::broadcast;

static CHROME_SERVICE: OnceLock<Arc<ChromeSpeechCore>> = OnceLock::new();

fn resolve_chrome_speech_lang(lang: &str) -> String {
    let trimmed = lang.trim();
    if trimmed.is_empty() || normalize_canonical_code(trimmed) == "auto" {
        return "pl-PL".to_string();
    }
    if trimmed.contains('-') || trimmed.contains('_') {
        return trimmed.replace('_', "-");
    }
    let mapped = to_bcp47_code(trimmed);
    if mapped.is_empty() {
        trimmed.to_string()
    } else {
        mapped.to_string()
    }
}

fn get_service() -> &'static Arc<ChromeSpeechCore> {
    CHROME_SERVICE.get_or_init(|| {
        let app_data = dirs::data_local_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("visiglot");
        let service = Arc::new(ChromeSpeechCore::new(app_data, None));
        let service_clone = service.clone();
        shared_tokio_runtime().spawn(async move {
            if let Err(e) = service_clone.run_http_server().await {
                log::error!("[ChromeSpeech] Błąd serwera HTTP: {}", e);
            }
        });
        service
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChromeCommand {
    pub action: String, // "start", "stop", "idle", "exit"
    #[serde(default)]
    pub lang: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChromeSpeechEvent {
    pub r#type: String, // "started", "interim", "final", "error", "ended"
    #[serde(default)]
    pub text: Option<String>,
    #[serde(default)]
    pub error: Option<String>,
}

pub struct ChromeSpeechCore {
    chrome_path: Option<PathBuf>,
    app_data_dir: PathBuf,
    is_running: Arc<AtomicBool>,
    idle_generation: Arc<AtomicU64>,
    command_tx: broadcast::Sender<ChromeCommand>,
    pending_cmd: Arc<Mutex<Option<ChromeCommand>>>,
    server_port: Arc<Mutex<Option<u16>>>,
    child_process: Arc<Mutex<Option<Child>>>,
    event_queue: Arc<Mutex<VecDeque<ChromeSpeechEvent>>>,
}

impl ChromeSpeechCore {
    pub fn new(app_data_dir: PathBuf, custom_chrome_path: Option<&str>) -> Self {
        let (command_tx, _) = broadcast::channel(32);
        let chrome_path = detect_browser_path("chrome", custom_chrome_path.unwrap_or_default());

        Self {
            chrome_path,
            app_data_dir,
            is_running: Arc::new(AtomicBool::new(false)),
            idle_generation: Arc::new(AtomicU64::new(0)),
            command_tx,
            pending_cmd: Arc::new(Mutex::new(None)),
            server_port: Arc::new(Mutex::new(None)),
            child_process: Arc::new(Mutex::new(None)),
            event_queue: Arc::new(Mutex::new(VecDeque::new())),
        }
    }

    pub fn is_available(&self) -> bool {
        self.chrome_path.is_some()
    }

    pub async fn run_http_server(self: Arc<Self>) -> Result<(), String> {
        let listener = TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|e| format!("Nie można otworzyć portu TCP: {}", e))?;

        let port = listener.local_addr().map_err(|e| e.to_string())?.port();

        {
            let mut port_guard = self.server_port.lock().unwrap();
            *port_guard = Some(port);
        }

        log::info!(
            "[ChromeSpeech] Mostek HTTP nasłuchuje na 127.0.0.1:{}",
            port
        );

        loop {
            let (mut socket, _) = match listener.accept().await {
                Ok(res) => res,
                Err(_) => continue,
            };

            let service_arc = self.clone();
            tokio::spawn(async move {
                let mut buf = vec![0u8; 16384];
                let n = match socket.read(&mut buf).await {
                    Ok(n) if n > 0 => n,
                    _ => return,
                };

                let request = String::from_utf8_lossy(&buf[..n]);
                let first_line = request.lines().next().unwrap_or("");
                let mut parts = first_line.split_whitespace();
                let method = parts.next().unwrap_or("");
                let path = parts.next().unwrap_or("/");

                if method == "GET" && (path == "/" || path == "/index.html") {
                    let html = include_str!("webspeech_bridge.html");
                    let response = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                        html.len(),
                        html
                    );
                    let _ = socket.write_all(response.as_bytes()).await;
                } else if method == "GET" && path.starts_with("/command") {
                    let pending = {
                        let mut guard = service_arc.pending_cmd.lock().unwrap();
                        guard.take()
                    };

                    let cmd = if let Some(p) = pending {
                        p
                    } else {
                        let mut rx = service_arc.command_tx.subscribe();
                        tokio::select! {
                            Ok(c) = rx.recv() => c,
                            _ = tokio::time::sleep(Duration::from_secs(25)) => ChromeCommand {
                                action: "idle".to_string(),
                                lang: String::new(),
                            }
                        }
                    };

                    let body = serde_json::to_string(&cmd)
                        .unwrap_or_else(|_| "{\"action\":\"idle\"}".to_string());
                    let response = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                        body.len(),
                        body
                    );
                    let _ = socket.write_all(response.as_bytes()).await;
                } else if method == "POST" && path.starts_with("/event") {
                    if let Some(body_start) = request.find("\r\n\r\n") {
                        let json_str = &request[body_start + 4..];
                        if let Ok(event) = serde_json::from_str::<ChromeSpeechEvent>(json_str) {
                            if event.r#type == "started" {
                                service_arc.is_running.store(true, Ordering::SeqCst);
                            } else if event.r#type == "ended" || event.r#type == "error" {
                                service_arc.is_running.store(false, Ordering::SeqCst);
                            }
                            // Umieść zdarzenie w kolejce do odpytania przez aplikację
                            let mut queue = service_arc.event_queue.lock().unwrap();
                            if queue.len() > 100 {
                                queue.pop_front();
                            }
                            queue.push_back(event);
                        }
                    }

                    let response = "HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok";
                    let _ = socket.write_all(response.as_bytes()).await;
                } else {
                    let response =
                        "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
                    let _ = socket.write_all(response.as_bytes()).await;
                }
            });
        }
    }

    pub fn ensure_chrome_running(&self) -> Result<u16, String> {
        let port = {
            let port_guard = self.server_port.lock().unwrap();
            match *port_guard {
                Some(p) => p,
                None => {
                    return Err(
                        "Mostek HTTP dla Chrome nie został jeszcze zainicjalizowany".to_string()
                    );
                }
            }
        };

        let chrome_exe = self.chrome_path.as_ref().ok_or_else(|| {
            "Nie odnaleziono przeglądarki Google Chrome na tym komputerze".to_string()
        })?;

        let mut child_guard = self.child_process.lock().unwrap();
        let needs_spawn = match child_guard.as_mut() {
            Some(child) => match child.try_wait() {
                Ok(Some(_)) => true,
                Ok(None) => false,
                Err(_) => true,
            },
            None => true,
        };

        if needs_spawn {
            let profile_dir = self.app_data_dir.join("chrome_speech_profile");
            let _ = std::fs::create_dir_all(&profile_dir);

            let url = format!("http://127.0.0.1:{}/", port);

            #[cfg(target_os = "windows")]
            let mut cmd = std::process::Command::new(chrome_exe);
            #[cfg(target_os = "windows")]
            {
                cmd.arg(format!("--app={}", url))
                    .arg("--use-fake-ui-for-media-stream")
                    .arg(format!("--user-data-dir={}", profile_dir.display()))
                    .arg("--window-position=-32000,-32000")
                    .arg("--window-size=250,250")
                    .arg("--no-first-run")
                    .arg("--no-default-browser-check")
                    .arg("--disable-background-networking")
                    .arg("--disable-sync")
                    .arg("--disable-default-apps")
                    .arg("--disable-popup-blocking")
                    .arg("--disable-session-crashed-bubble")
                    .arg("--hide-crash-restore-bubble");
            }

            #[cfg(not(target_os = "windows"))]
            let mut cmd = std::process::Command::new(chrome_exe);
            #[cfg(not(target_os = "windows"))]
            {
                cmd.arg(format!("--app={}", url))
                    .arg("--use-fake-ui-for-media-stream")
                    .arg(format!("--user-data-dir={}", profile_dir.display()))
                    .arg("--window-position=-32000,-32000")
                    .arg("--window-size=250,250");
            }

            match cmd.spawn() {
                Ok(c) => {
                    log::info!(
                        "[ChromeSpeech] Uruchomiono proces Google Chrome w tle (PID: {})",
                        c.id()
                    );
                    *child_guard = Some(c);
                }
                Err(e) => {
                    return Err(format!("Nie udało się uruchomić Google Chrome: {}", e));
                }
            }
        }

        Ok(port)
    }

    pub fn start_listening(&self, lang: &str) -> Result<(), String> {
        self.idle_generation.fetch_add(1, Ordering::SeqCst);
        let _ = self.ensure_chrome_running()?;

        let lang_code = resolve_chrome_speech_lang(lang);

        let cmd = ChromeCommand {
            action: "start".to_string(),
            lang: lang_code,
        };

        {
            let mut guard = self.pending_cmd.lock().unwrap();
            *guard = Some(cmd.clone());
        }

        let _ = self.command_tx.send(cmd);
        Ok(())
    }

    pub fn stop_listening(&self) -> Result<(), String> {
        self.is_running.store(false, Ordering::SeqCst);
        let cmd = ChromeCommand {
            action: "stop".to_string(),
            lang: String::new(),
        };

        {
            let mut guard = self.pending_cmd.lock().unwrap();
            *guard = Some(cmd.clone());
        }

        let _ = self.command_tx.send(cmd);
        Ok(())
    }

    pub fn terminate(&self) {
        let _ = self.stop_listening();

        let exit_cmd = ChromeCommand {
            action: "exit".to_string(),
            lang: String::new(),
        };
        let _ = self.command_tx.send(exit_cmd);

        let mut child_guard = self.child_process.lock().unwrap();
        if let Some(mut child) = child_guard.take() {
            let pid = child.id();
            log::info!(
                "[ChromeSpeech] Zamykanie dedykowanego procesu Chrome (PID: {})",
                pid
            );

            #[cfg(target_os = "windows")]
            {
                use std::os::windows::process::CommandExt;
                let _ = std::process::Command::new("taskkill")
                    .args(["/F", "/T", "/PID", &pid.to_string()])
                    .creation_flags(0x08000000)
                    .status();
            }

            let _ = child.kill();
        }
    }

    pub fn poll_event(&self) -> Option<ChromeSpeechEvent> {
        let mut queue = self.event_queue.lock().unwrap();
        queue.pop_front()
    }
}

pub struct ChromeSpeechPlugin;

impl ChromeSpeechPlugin {
    pub fn new() -> Self {
        Self
    }
}

impl Default for ChromeSpeechPlugin {
    fn default() -> Self {
        Self::new()
    }
}

impl SpeechEngine for ChromeSpeechPlugin {
    fn init(&mut self, _config_json: RStr<'_>) -> RResult<(), RBoxError> {
        let _ = get_service();
        ROk(())
    }

    fn transcribe(
        &self,
        audio_bytes: RSlice<'_, u8>,
        format: RStr<'_>,
        lang: RStr<'_>,
    ) -> RResult<RString, RBoxError> {
        let service = get_service();

        if format.as_str() == "__CMD__" {
            let cmd = lang.as_str();
            match cmd {
                "start" => {
                    let target_lang = String::from_utf8_lossy(audio_bytes.as_slice());
                    if let Err(e) = service.start_listening(&target_lang) {
                        return RResult::RErr(RBoxError::new(std::io::Error::other(e)));
                    }
                    return ROk(RString::from("ok"));
                }
                "stop" => {
                    let _ = service.stop_listening();
                    return ROk(RString::from("ok"));
                }
                "poll" => {
                    if let Some(event) = service.poll_event() {
                        let json = serde_json::to_string(&event).unwrap_or_default();
                        return ROk(RString::from(json));
                    }
                    return ROk(RString::from(""));
                }
                "is_available" => {
                    return ROk(RString::from(if service.is_available() {
                        "true"
                    } else {
                        "false"
                    }));
                }
                "terminate" => {
                    service.terminate();
                    return ROk(RString::from("ok"));
                }
                _ => {}
            }
        }

        RResult::RErr(RBoxError::new(std::io::Error::new(
            std::io::ErrorKind::Unsupported,
            "ChromeSpeech jest silnikiem czasu rzeczywistego (WebSpeech API) - użyj poleceń start/stop/poll.",
        )))
    }
}

export_visiglot_plugin!(name: "Google Chrome WebSpeech Bridge", speech: ChromeSpeechPlugin::new());

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpStream;

    fn make_isolated_core(
        chrome_path: Option<PathBuf>,
        server_port: Option<u16>,
    ) -> ChromeSpeechCore {
        let (command_tx, _) = broadcast::channel(32);
        ChromeSpeechCore {
            chrome_path,
            app_data_dir: std::env::temp_dir()
                .join(format!("chrome_speech_unit_{}", std::process::id())),
            is_running: Arc::new(AtomicBool::new(false)),
            idle_generation: Arc::new(AtomicU64::new(0)),
            command_tx,
            pending_cmd: Arc::new(Mutex::new(None)),
            server_port: Arc::new(Mutex::new(server_port)),
            child_process: Arc::new(Mutex::new(None)),
            event_queue: Arc::new(Mutex::new(VecDeque::new())),
        }
    }

    async fn send_raw_http(port: u16, request: &str) -> String {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
        stream.write_all(request.as_bytes()).await.unwrap();
        let mut resp = Vec::new();
        stream.read_to_end(&mut resp).await.unwrap();
        String::from_utf8_lossy(&resp).into_owned()
    }

    #[test]
    fn resolves_bcp47_codes_via_sdk() {
        assert_eq!(resolve_chrome_speech_lang(""), "pl-PL");
        assert_eq!(resolve_chrome_speech_lang("auto"), "pl-PL");
        assert_eq!(resolve_chrome_speech_lang("pl"), "pl-PL");
        assert_eq!(resolve_chrome_speech_lang("en"), "en-US");
        assert_eq!(resolve_chrome_speech_lang("de"), "de-DE");
        assert_eq!(resolve_chrome_speech_lang("en-GB"), "en-GB");
        assert_eq!(resolve_chrome_speech_lang("pt_BR"), "pt-BR");
    }

    #[test]
    fn resolves_bcp47_edge_cases() {
        assert_eq!(resolve_chrome_speech_lang("   "), "pl-PL");
        assert_eq!(resolve_chrome_speech_lang("AUTO"), "pl-PL");
        assert_eq!(resolve_chrome_speech_lang("wykryj"), "pl-PL");
        assert_eq!(resolve_chrome_speech_lang("automatyczny"), "pl-PL");
        assert_eq!(resolve_chrome_speech_lang("Polish"), "pl-PL");
        assert_eq!(resolve_chrome_speech_lang("fr"), "fr-FR");
        assert_eq!(resolve_chrome_speech_lang("es"), "es-ES");
        assert_eq!(resolve_chrome_speech_lang("it"), "it-IT");
        assert_eq!(resolve_chrome_speech_lang("ja"), "ja-JP");
        assert_eq!(resolve_chrome_speech_lang("ko"), "ko-KR");
        assert_eq!(resolve_chrome_speech_lang("zh"), "zh-CN");
        assert_eq!(resolve_chrome_speech_lang("ru"), "ru-RU");
        assert_eq!(resolve_chrome_speech_lang("uk"), "uk-UA");
        assert_eq!(resolve_chrome_speech_lang("ar"), "ar-SA");
        assert_eq!(resolve_chrome_speech_lang("hi"), "hi-IN");
        assert_eq!(resolve_chrome_speech_lang("  en_US  "), "en-US");
        assert_eq!(resolve_chrome_speech_lang("zh_Hant_TW"), "zh-Hant-TW");
        // Unknown single token falls back via normalize_canonical_code("zz") -> "en" -> "en-US"
        assert_eq!(resolve_chrome_speech_lang("zz"), "en-US");
    }

    #[test]
    fn detects_custom_chrome_binary_path() {
        let tmp =
            std::env::temp_dir().join(format!("chrome_speech_test_{}.exe", std::process::id()));
        std::fs::write(&tmp, b"stub").unwrap();
        assert_eq!(
            detect_browser_path("chrome", &tmp.to_string_lossy()),
            Some(tmp.clone())
        );
        let _ = std::fs::remove_file(&tmp);
    }

    #[test]
    fn plugin_metadata_and_default_trait() {
        fn build_default<T: Default>() -> T {
            T::default()
        }
        assert_eq!(plugin_name().as_str(), "Google Chrome WebSpeech Bridge");
        assert!(create_speech().is_some());
        let _plugin = build_default::<ChromeSpeechPlugin>();
    }

    #[test]
    fn command_and_event_serde_roundtrip() {
        let cmd: ChromeCommand = serde_json::from_str(r#"{"action":"stop"}"#).unwrap();
        assert_eq!(cmd.action, "stop");
        assert!(cmd.lang.is_empty());

        let event: ChromeSpeechEvent =
            serde_json::from_str(r#"{"type":"final","text":"Hello"}"#).unwrap();
        assert_eq!(event.r#type, "final");
        assert_eq!(event.text.as_deref(), Some("Hello"));
        assert!(event.error.is_none());

        let err_event: ChromeSpeechEvent =
            serde_json::from_str(r#"{"type":"error","error":"not-allowed"}"#).unwrap();
        assert_eq!(err_event.r#type, "error");
        assert!(err_event.text.is_none());
        assert_eq!(err_event.error.as_deref(), Some("not-allowed"));
    }

    #[test]
    fn ensure_chrome_running_and_start_listening_error_without_port_or_binary() {
        let core_no_port = make_isolated_core(None, None);
        assert!(!core_no_port.is_available());
        let err = core_no_port.ensure_chrome_running().unwrap_err();
        assert!(err.contains("nie został jeszcze zainicjalizowany"));
        let start_err = core_no_port.start_listening("pl").unwrap_err();
        assert!(start_err.contains("nie został jeszcze zainicjalizowany"));
        assert_eq!(core_no_port.idle_generation.load(Ordering::SeqCst), 1);

        let core_no_chrome = make_isolated_core(None, Some(12345));
        let err = core_no_chrome.ensure_chrome_running().unwrap_err();
        assert!(err.contains("Nie odnaleziono przeglądarki Google Chrome"));
    }

    #[test]
    fn stop_terminate_and_poll_event_fifo() {
        let core = make_isolated_core(None, Some(12345));
        let mut rx = core.command_tx.subscribe();
        core.is_running.store(true, Ordering::SeqCst);

        assert!(core.stop_listening().is_ok());
        assert!(!core.is_running.load(Ordering::SeqCst));
        assert_eq!(rx.try_recv().unwrap().action, "stop");
        assert_eq!(
            core.pending_cmd.lock().unwrap().as_ref().unwrap().action,
            "stop"
        );

        core.terminate();
        assert_eq!(rx.try_recv().unwrap().action, "stop");
        assert_eq!(rx.try_recv().unwrap().action, "exit");

        assert!(core.poll_event().is_none());
        core.event_queue
            .lock()
            .unwrap()
            .push_back(ChromeSpeechEvent {
                r#type: "interim".to_string(),
                text: Some("first".to_string()),
                error: None,
            });
        core.event_queue
            .lock()
            .unwrap()
            .push_back(ChromeSpeechEvent {
                r#type: "final".to_string(),
                text: Some("second".to_string()),
                error: None,
            });
        assert_eq!(core.poll_event().unwrap().text.as_deref(), Some("first"));
        assert_eq!(core.poll_event().unwrap().text.as_deref(), Some("second"));
        assert!(core.poll_event().is_none());
    }

    #[tokio::test]
    async fn http_server_routes_commands_events_and_queue_bound() {
        let core = Arc::new(make_isolated_core(None, None));
        let server_core = core.clone();
        let server_task = tokio::spawn(async move {
            let _ = server_core.run_http_server().await;
        });

        let port = loop {
            if let Some(p) = *core.server_port.lock().unwrap() {
                break p;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        };

        let root_resp = send_raw_http(port, "GET / HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n").await;
        assert!(root_resp.starts_with("HTTP/1.1 200 OK"));
        assert!(root_resp.contains("Content-Type: text/html; charset=utf-8"));
        assert!(root_resp.contains("webkitSpeechRecognition"));

        let index_resp =
            send_raw_http(port, "GET /index.html HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n").await;
        assert!(index_resp.starts_with("HTTP/1.1 200 OK"));

        let not_found_resp =
            send_raw_http(port, "GET /missing HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n").await;
        assert!(not_found_resp.starts_with("HTTP/1.1 404 Not Found"));

        // Pending command takes precedence and is consumed once
        *core.pending_cmd.lock().unwrap() = Some(ChromeCommand {
            action: "start".to_string(),
            lang: "en-GB".to_string(),
        });
        let cmd_resp =
            send_raw_http(port, "GET /command HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n").await;
        assert!(cmd_resp.starts_with("HTTP/1.1 200 OK"));
        let cmd_body = cmd_resp.split("\r\n\r\n").nth(1).unwrap();
        let parsed_cmd: ChromeCommand = serde_json::from_str(cmd_body).unwrap();
        assert_eq!(parsed_cmd.action, "start");
        assert_eq!(parsed_cmd.lang, "en-GB");
        assert!(core.pending_cmd.lock().unwrap().is_none());

        // Event lifecycle updates is_running and ignores malformed JSON
        let post_event = |body: &str| {
            format!(
                "POST /event HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}",
                body.len()
            )
        };

        let r = send_raw_http(port, &post_event(r#"{"type":"started"}"#)).await;
        assert!(r.ends_with("\r\n\r\nok"));
        assert!(core.is_running.load(Ordering::SeqCst));

        let _ = send_raw_http(port, &post_event(r#"{"type":"interim","text":"hi"}"#)).await;
        assert!(core.is_running.load(Ordering::SeqCst));

        let _ = send_raw_http(port, &post_event("{malformed")).await;
        assert!(core.is_running.load(Ordering::SeqCst));

        let _ = send_raw_http(port, &post_event(r#"{"type":"error","error":"denied"}"#)).await;
        assert!(!core.is_running.load(Ordering::SeqCst));

        let _ = send_raw_http(port, &post_event(r#"{"type":"started"}"#)).await;
        assert!(core.is_running.load(Ordering::SeqCst));
        let _ = send_raw_http(port, &post_event(r#"{"type":"ended"}"#)).await;
        assert!(!core.is_running.load(Ordering::SeqCst));

        assert_eq!(core.poll_event().unwrap().r#type, "started");
        assert_eq!(core.poll_event().unwrap().text.as_deref(), Some("hi"));
        assert_eq!(core.poll_event().unwrap().error.as_deref(), Some("denied"));
        assert_eq!(core.poll_event().unwrap().r#type, "started");
        assert_eq!(core.poll_event().unwrap().r#type, "ended");
        assert!(core.poll_event().is_none());

        // Queue overflow drops oldest events beyond > 100 check (retains newest 101)
        for i in 0..105 {
            let body = format!(r#"{{"type":"final","text":"msg-{i}"}}"#);
            let _ = send_raw_http(port, &post_event(&body)).await;
        }
        assert_eq!(core.event_queue.lock().unwrap().len(), 101);
        assert_eq!(core.poll_event().unwrap().text.as_deref(), Some("msg-4"));

        // Broadcast command wakes up a long-polling GET /command request
        let poll_task = tokio::spawn(async move {
            send_raw_http(port, "GET /command HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n").await
        });
        tokio::time::sleep(Duration::from_millis(50)).await;
        let _ = core.command_tx.send(ChromeCommand {
            action: "stop".to_string(),
            lang: String::new(),
        });
        let poll_resp = poll_task.await.unwrap();
        let poll_body = poll_resp.split("\r\n\r\n").nth(1).unwrap();
        let polled_cmd: ChromeCommand = serde_json::from_str(poll_body).unwrap();
        assert_eq!(polled_cmd.action, "stop");

        server_task.abort();
    }

    #[test]
    fn plugin_transcribe_rejects_non_cmd_and_unknown_cmd() {
        let plugin = ChromeSpeechPlugin::new();
        let wav_err = plugin
            .transcribe(
                RSlice::from_slice(b"WAV"),
                RStr::from("wav"),
                RStr::from("pl"),
            )
            .unwrap_err()
            .to_string();
        assert!(wav_err.contains("WebSpeech API"));

        let unknown_cmd_err = plugin
            .transcribe(
                RSlice::from_slice(&[]),
                RStr::from("__CMD__"),
                RStr::from("unknown_action"),
            )
            .unwrap_err()
            .to_string();
        assert!(unknown_cmd_err.contains("WebSpeech API"));
    }
}
