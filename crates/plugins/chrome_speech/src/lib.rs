use abi_stable::{
    export_root_module,
    prefix_type::PrefixTypeTrait,
    sabi_extern_fn,
    sabi_trait::TD_Opaque,
    std_types::{RBoxError, ROk, ROption, RResult, RSlice, RSome, RStr, RString},
};
use ocr_translator_sdk::*;
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::process::Child;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::runtime::Runtime;
use tokio::sync::broadcast;

static TOKIO_RT: OnceLock<Runtime> = OnceLock::new();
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

fn get_runtime() -> &'static Runtime {
    TOKIO_RT.get_or_init(|| {
        tokio::runtime::Builder::new_multi_thread()
            .enable_all()
            .build()
            .expect("Failed to initialize Tokio runtime for ChromeSpeech")
    })
}

fn get_service() -> &'static Arc<ChromeSpeechCore> {
    CHROME_SERVICE.get_or_init(|| {
        let app_data = dirs::data_local_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("visiglot");
        let service = Arc::new(ChromeSpeechCore::new(app_data, None));
        let service_clone = service.clone();
        get_runtime().spawn(async move {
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
        let chrome_path = Self::detect_chrome_path(custom_chrome_path);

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

    pub fn detect_chrome_path(custom_path: Option<&str>) -> Option<PathBuf> {
        if let Some(cp) = custom_path {
            let p = PathBuf::from(cp.trim());
            if p.exists() {
                return Some(p);
            }
        }

        let candidates = [
            r"C:\Program Files\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        ];

        for c in &candidates {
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

        None
    }

    pub async fn run_http_server(self: Arc<Self>) -> Result<(), String> {
        let listener = TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|e| format!("Nie można otworzyć portu TCP: {}", e))?;

        let port = listener
            .local_addr()
            .map_err(|e| e.to_string())?
            .port();

        {
            let mut port_guard = self.server_port.lock().unwrap();
            *port_guard = Some(port);
        }

        log::info!("[ChromeSpeech] Mostek HTTP nasłuchuje na 127.0.0.1:{}", port);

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

                    let body = serde_json::to_string(&cmd).unwrap_or_else(|_| "{\"action\":\"idle\"}".to_string());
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
                    let response = "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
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
                None => return Err("Mostek HTTP dla Chrome nie został jeszcze zainicjalizowany".to_string()),
            }
        };

        let chrome_exe = self
            .chrome_path
            .as_ref()
            .ok_or_else(|| "Nie odnaleziono przeglądarki Google Chrome na tym komputerze".to_string())?;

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
                    log::info!("[ChromeSpeech] Uruchomiono proces Google Chrome w tle (PID: {})", c.id());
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
            log::info!("[ChromeSpeech] Zamykanie dedykowanego procesu Chrome (PID: {})", pid);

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
                        return RResult::RErr(RBoxError::new(std::io::Error::new(std::io::ErrorKind::Other, e)));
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
                    return ROk(RString::from(if service.is_available() { "true" } else { "false" }));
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

// Rejestracja pliku .dll jako RootModule
#[export_root_module]
pub fn get_library() -> PluginModule_Ref {
    PluginModule {
        plugin_name,
        create_ocr: default_create_ocr,
        create_translator: default_create_translator,
        create_speech,
        create_text_hook: default_create_text_hook,
        create_tts: default_create_tts,
}
    .leak_into_prefix()
}

#[sabi_extern_fn]
pub fn plugin_name() -> RStr<'static> {
    RStr::from("Google Chrome WebSpeech Bridge")
}

#[sabi_extern_fn]
pub fn create_speech() -> ROption<SpeechEngineBox> {
    RSome(SpeechEngineBox::from_value(
        ChromeSpeechPlugin::new(),
        TD_Opaque,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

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
}
