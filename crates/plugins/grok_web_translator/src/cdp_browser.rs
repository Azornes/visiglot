use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};
use tokio_tungstenite::connect_async;
use tokio_tungstenite::tungstenite::Message;

static MSG_COUNTER: AtomicU64 = AtomicU64::new(1);

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GrokWebStatus {
    pub is_running: bool,
    pub is_connected: bool,
    pub is_logged_in: bool,
    pub current_url: String,
    pub browser_path: String,
    pub port: u16,
    pub error: Option<String>,
}

#[derive(Debug, Deserialize)]
#[allow(dead_code)]
struct CdpTarget {
    id: String,
    title: Option<String>,
    #[serde(rename = "type")]
    target_type: String,
    url: String,
    #[serde(rename = "webSocketDebuggerUrl")]
    websocket_debugger_url: Option<String>,
}

#[derive(Debug, Deserialize)]
struct CdpResponse {
    id: u64,
    result: Option<Value>,
    error: Option<Value>,
}

pub struct CdpBrowserManager;

impl CdpBrowserManager {
    /// Wykrywa dostępną ścieżkę do przeglądarki Chrome, Edge, Brave lub własnej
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
                let p = PathBuf::from(local_app_data).join(r"BraveSoftware\Brave-Browser\Application\brave.exe");
                if p.exists() {
                    return Some(p);
                }
            }
        }

        None
    }

    /// Pobiera dedykowany katalog profilu dla Grok Web
    pub fn get_profile_dir() -> PathBuf {
        if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
            let p = PathBuf::from(local_app_data)
                .join("ocr-subtitle-translator")
                .join("browser_profiles")
                .join("grok");
            let _ = std::fs::create_dir_all(&p);
            p
        } else {
            let p = std::env::temp_dir().join("grok_chrome_profile");
            let _ = std::fs::create_dir_all(&p);
            p
        }
    }

    /// Sprawdza czy port debugowania Chrome nasłuchuje
    pub async fn is_port_open(port: u16) -> bool {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_millis(700))
            .build();

        if let Ok(client) = client {
            let url = format!("http://127.0.0.1:{}/json/version", port);
            client.get(&url).send().await.is_ok()
        } else {
            false
        }
    }

    /// Uruchamia przeglądarkę z portem debugowania i profilem jeśli jeszcze nie działa
    pub async fn ensure_browser_running(
        browser_type: &str,
        custom_path: &str,
        port: u16,
        target_url: &str,
    ) -> Result<PathBuf, String> {
        if Self::is_port_open(port).await {
            log::info!("[CDP] Port {} jest już otwarty i aktywny", port);
            let bpath = Self::detect_browser_path(browser_type, custom_path)
                .unwrap_or_else(|| PathBuf::from("browser.exe"));
            return Ok(bpath);
        }

        let browser_exe = Self::detect_browser_path(browser_type, custom_path)
            .ok_or_else(|| "Nie odnaleziono wspieranej przeglądarki (Chrome, Edge, Brave). Podaj ścieżkę w Ustawieniach.".to_string())?;

        let profile_dir = Self::get_profile_dir();

        log::info!(
            "[CDP] Uruchamianie przeglądarki: {:?} z portem: {}, profil: {:?}",
            browser_exe,
            port,
            profile_dir
        );

        let mut cmd = std::process::Command::new(&browser_exe);
        cmd.arg(format!("--remote-debugging-port={}", port))
            .arg(format!("--user-data-dir={}", profile_dir.display()))
            .arg("--no-first-run")
            .arg("--no-default-browser-check")
            .arg("--disable-session-crashed-bubble")
            .arg("--hide-crash-restore-bubble")
            .arg(target_url);

        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            // CREATE_NEW_PROCESS_GROUP
            cmd.creation_flags(0x00000200);
        }

        cmd.spawn()
            .map_err(|e| format!("Błąd uruchamiania przeglądarki {:?}: {}", browser_exe, e))?;

        // Czekaj na otwarcie portu max 10 sekund
        let start = Instant::now();
        while start.elapsed() < Duration::from_secs(10) {
            tokio::time::sleep(Duration::from_millis(300)).await;
            if Self::is_port_open(port).await {
                log::info!("[CDP] Przeglądarka pomyślnie uruchomiona i nasłuchuje na porcie {}", port);
                return Ok(browser_exe);
            }
        }

        Err(format!("Przeglądarka została uruchomiona, ale port {} nie odpowiada po 10 sekundach", port))
    }

    /// Pobiera listę kart lub tworzy nową kartę z Grokiem i zwraca adres WebSocket
    pub async fn get_or_create_grok_tab_ws(port: u16, target_url: &str) -> Result<String, String> {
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

        // 1. Sprawdź czy jest otwarta karta z Grokiem
        for target in &targets {
            if target.target_type == "page" {
                let u = target.url.to_lowercase();
                if u.contains("grok.com") || u.contains("grok.x.ai") || u.contains("x.ai") {
                    if let Some(ws) = &target.websocket_debugger_url {
                        // Aktywuj kartę (przenieś na wierzch)
                        let act_url = format!("http://127.0.0.1:{}/json/activate/{}", port, target.id);
                        let _ = client.post(&act_url).send().await;
                        return Ok(ws.clone());
                    }
                }
            }
        }

        // 2. Jeśli nie ma, otwórz nową kartę z podanym adresem
        log::info!("[CDP] Otwieranie nowej karty z Grokiem: {}", target_url);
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

        // Daj stronie chwilę na rozpoczęcie ładowania
        tokio::time::sleep(Duration::from_millis(1500)).await;

        target
            .websocket_debugger_url
            .ok_or_else(|| "Nowo utworzona karta nie posiada webSocketDebuggerUrl".to_string())
    }

    /// Ewaluuje kod JavaScript na stronie przez protokół CDP WebSocket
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

        let timeout = Duration::from_secs(15);
        let start = Instant::now();

        while start.elapsed() < timeout {
            if let Ok(Some(msg)) = tokio::time::timeout(Duration::from_secs(3), ws_stream.next()).await {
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
                                    let val = res.get("result").and_then(|r| r.get("value")).cloned().unwrap_or(Value::Null);
                                    return Ok(val);
                                }
                                return Ok(Value::Null);
                            }
                        }
                    }
                    Ok(Message::Close(_)) => break,
                    Err(e) => return Err(format!("Błąd odczytu WebSocket CDP: {}", e)),
                    _ => {}
                }
            }
        }

        Err("Timeout oczekiwania na odpowiedź CDP".to_string())
    }

    /// Sprawdza stan Groka w przeglądarce
    pub async fn check_status(port: u16, target_url: &str) -> GrokWebStatus {
        let browser_path = Self::detect_browser_path("auto", "")
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default();

        let is_running = Self::is_port_open(port).await;
        if !is_running {
            return GrokWebStatus {
                is_running: false,
                is_connected: false,
                is_logged_in: false,
                current_url: target_url.to_string(),
                browser_path,
                port,
                error: Some(format!("Port debugowania {} nie jest otwarty (przeglądarka nie działa)", port)),
            };
        }

        let ws_res = Self::get_or_create_grok_tab_ws(port, target_url).await;
        let ws_url = match ws_res {
            Ok(u) => u,
            Err(e) => {
                return GrokWebStatus {
                    is_running: true,
                    is_connected: false,
                    is_logged_in: false,
                    current_url: target_url.to_string(),
                    browser_path,
                    port,
                    error: Some(format!("Nie można podłączyć się do karty: {}", e)),
                };
            }
        };

        let check_script = r#"
        (() => {
            const hasInput = !!document.querySelector('textarea, div[contenteditable="true"], [role="textbox"]');
            const isStopBtn = !!document.querySelector('button[aria-label*="Stop" i], button[title*="Stop" i], button[aria-label*="Zatrzymaj" i]');
            const isThinking = !!document.querySelector('.thinking-container, [class*="thinking"], [class*="thought-process"], details[open]');
            const isLoginBtn = !!document.querySelector('a[href*="/login" i], button[data-testid*="login" i], a[href*="login" i]');
            return {
                hasInput,
                isStopBtn,
                isThinking,
                isLoginBtn,
                url: window.location.href,
                title: document.title
            };
        })()
        "#;

        match Self::evaluate_js(&ws_url, check_script).await {
            Ok(val) => {
                let has_input = val.get("hasInput").and_then(|v| v.as_bool()).unwrap_or(false);
                let is_login = val.get("isLoginBtn").and_then(|v| v.as_bool()).unwrap_or(false);
                let url = val.get("url").and_then(|v| v.as_str()).unwrap_or(target_url).to_string();

                let is_logged_in = has_input && !is_login;

                GrokWebStatus {
                    is_running: true,
                    is_connected: true,
                    is_logged_in,
                    current_url: url,
                    browser_path,
                    port,
                    error: if is_logged_in {
                        None
                    } else {
                        Some("Zaloguj się w oknie przeglądarki Groka (lub przejdź weryfikację Cloudflare)".to_string())
                    },
                }
            }
            Err(e) => GrokWebStatus {
                is_running: true,
                is_connected: false,
                is_logged_in: false,
                current_url: target_url.to_string(),
                browser_path,
                port,
                error: Some(format!("Błąd komunikacji JS: {}", e)),
            },
        }
    }

    /// Wysyła prompt do Groka i oczekuje na kompletną przetłumaczoną odpowiedź
    pub async fn send_prompt_and_wait(
        browser_type: &str,
        custom_path: &str,
        port: u16,
        target_url: &str,
        prompt: &str,
        timeout_secs: u64,
    ) -> Result<String, String> {
        // 1. Upewnij się, że przeglądarka działa
        Self::ensure_browser_running(browser_type, custom_path, port, target_url).await?;

        // 2. Połącz się z kartą
        let ws_url = Self::get_or_create_grok_tab_ws(port, target_url).await?;

        // 3. Sprawdź stan początkowy - czy pole tekstowe jest dostępne
        let init_check_script = r#"
        (() => {
            const input = document.querySelector('textarea, div[contenteditable="true"], [role="textbox"]');
            return { hasInput: !!input };
        })()
        "#;

        let init_val = Self::evaluate_js(&ws_url, init_check_script).await?;
        if !init_val.get("hasInput").and_then(|v| v.as_bool()).unwrap_or(false) {
            return Err("Nie odnaleziono pola tekstowego na stronie Groka. Zaloguj się w oknie przeglądarki i spróbuj ponownie.".to_string());
        }

        // Zapamiętaj liczbę wiadomości przed wysłaniem
        let snapshot_script = r#"
        (() => {
            const msgs = document.querySelectorAll('div[data-testid="message"], div[class*="message"], article, .prose');
            return msgs.length;
        })()
        "#;
        let initial_msg_count = Self::evaluate_js(&ws_url, snapshot_script)
            .await
            .ok()
            .and_then(|v| v.as_u64())
            .unwrap_or(0);

        // 4. Wstrzyknij prompt i kliknij wyślij
        let escaped_prompt = serde_json::to_string(prompt).unwrap_or_else(|_| "\"\"".to_string());
        let send_script = format!(
            r#"
            ((text) => {{
                const input = document.querySelector('textarea, div[contenteditable="true"], [role="textbox"]');
                if (!input) return {{ ok: false, error: "Brak pola wprowadzania" }};

                input.focus();
                if (input.tagName.toLowerCase() === 'textarea') {{
                    const proto = window.HTMLTextAreaElement.prototype;
                    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
                    if (setter) {{ setter.call(input, text); }} else {{ input.value = text; }}
                }} else {{
                    input.innerText = text;
                }}

                input.dispatchEvent(new Event('input', {{ bubbles: true }}));
                input.dispatchEvent(new Event('change', {{ bubbles: true }}));

                setTimeout(() => {{
                    const submitBtn = document.querySelector(
                        'button[type="submit"], button[aria-label*="Submit" i], button[aria-label*="Send" i], button[aria-label*="Wyślij" i]'
                    );
                    if (submitBtn && !submitBtn.disabled) {{
                        submitBtn.click();
                    }} else {{
                        input.dispatchEvent(new KeyboardEvent('keydown', {{
                            key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true
                        }}));
                    }}
                }}, 150);

                return {{ ok: true }};
            }})({})
            "#,
            escaped_prompt
        );

        let send_res = Self::evaluate_js(&ws_url, &send_script).await?;
        if !send_res.get("ok").and_then(|v| v.as_bool()).unwrap_or(false) {
            let err_msg = send_res.get("error").and_then(|v| v.as_str()).unwrap_or("Błąd wysyłania");
            return Err(format!("Nie udało się wysłać promptu do Groka: {}", err_msg));
        }

        log::info!("[CDP Grok] Prompt wysłany, oczekiwanie na odpowiedź (max {}s)...", timeout_secs);

        // 5. Oczekiwanie na rozpoczęcie i zakończenie generowania
        // Daj 1.5 sekundy na zainicjowanie
        tokio::time::sleep(Duration::from_millis(1500)).await;

        let extract_script = format!(
            r#"
            ((minMsgCount) => {{
                const selectors = [
                    'div[data-testid="message"]',
                    'div[class*="message"]',
                    'article',
                    '.prose',
                    'div[class*="response"]'
                ];
                let messages = [];
                for (const sel of selectors) {{
                    const found = document.querySelectorAll(sel);
                    if (found.length > 0) {{
                        messages = Array.from(found);
                        break;
                    }}
                }}

                const isStopBtn = !!document.querySelector(
                    'button[aria-label*="Stop" i], button[title*="Stop" i], button[aria-label*="Zatrzymaj" i], button[aria-label*="Przerwij" i]'
                );

                if (messages.length === 0) {{
                    return {{ ok: true, generating: isStopBtn, text: "", msgCount: 0 }};
                }}

                // Pobierz ostatnią wiadomość (odpowiedź asystenta)
                const lastMsg = messages[messages.length - 1];

                // Klonujemy węzeł i usuwamy kontenery myślenia
                const clone = lastMsg.cloneNode(true);
                const toRemove = clone.querySelectorAll(
                    '.thinking-container, [class*="thinking-container"], [class*="thought-process"], div[class*="thinking"], details'
                );
                toRemove.forEach(el => el.remove());

                let rawText = clone.innerText || clone.textContent || "";

                // Wzorzec usuwający linie ze statusem myślenia (np. "myślano przez 4 s", "thought for 3s")
                const thinkingRegex = /^(?:(?:my[sś]lano\s+przez|my[sś]la(?:[lł]|la|[łl]a|[łl]o|li)?\s+przez|my[sś]li(?:\s+przez)?|working(?:\s+for)?|thought\s+for|thinking(?:\s+for)?)\s+\d+(?:[.,]\d+)?\s*(?:s|sec|second|seconds|sek|sekund\w*)\b.*|(?:pracuj[ąac]|thinking|thought|my[sś]l\w*)\s*\.\.\.*)$/i;

                const lines = rawText.split('\n')
                    .filter(l => !thinkingRegex.test(l.trim()));

                const cleanText = lines.join('\n').trim();

                return {{
                    ok: true,
                    generating: isStopBtn,
                    text: cleanText,
                    msgCount: messages.length
                }};
            }})({})
            "#,
            initial_msg_count
        );

        let start_time = Instant::now();
        let mut previous_text = String::new();
        let mut last_change_time = Instant::now();
        let overall_timeout = Duration::from_secs(timeout_secs);

        loop {
            tokio::time::sleep(Duration::from_millis(500)).await;

            if start_time.elapsed() > overall_timeout {
                log::warn!("[CDP Grok] Przekroczono limit czasu oczekiwania na odpowiedź");
                if !previous_text.is_empty() {
                    return Ok(Self::clean_markdown_fences(&previous_text));
                }
                return Err("Przekroczono limit czasu oczekiwania na odpowiedź od Groka".to_string());
            }

            let res = match Self::evaluate_js(&ws_url, &extract_script).await {
                Ok(v) => v,
                Err(e) => {
                    log::warn!("[CDP Grok] Błąd pollingu JS: {}", e);
                    continue;
                }
            };

            let generating = res.get("generating").and_then(|v| v.as_bool()).unwrap_or(false);
            let current_text = res.get("text").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();

            if !current_text.is_empty() {
                if current_text != previous_text {
                    previous_text = current_text.clone();
                    last_change_time = Instant::now();
                } else if !generating && last_change_time.elapsed() >= Duration::from_millis(2000) {
                    // Generowanie zakończone, tekst jest stabilny od co najmniej 2 sekund
                    log::info!("[CDP Grok] Zakończono generowanie odpowiedzi (długość: {} znaków)", current_text.len());
                    return Ok(Self::clean_markdown_fences(&current_text));
                }
            }
        }
    }

    /// Usuwa ewentualne otaczające znaczniki markdown ``` z odpowiedzi
    fn clean_markdown_fences(text: &str) -> String {
        let trimmed = text.trim();
        if trimmed.starts_with("```") {
            let mut lines: Vec<&str> = trimmed.lines().collect();
            if !lines.is_empty() && lines[0].starts_with("```") {
                lines.remove(0);
            }
            if !lines.is_empty() && lines.last().is_some_and(|l| l.starts_with("```")) {
                lines.pop();
            }
            lines.join("\n").trim().to_string()
        } else {
            trimmed.to_string()
        }
    }
}
