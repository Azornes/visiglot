use ocr_translator_sdk::{
    GrokWebStatus,
    cdp::{self, BrowserLaunchOptions},
    detect_browser_path, resolve_grok_profile_dir,
};
use serde_json::Value;
use std::path::PathBuf;
use std::time::{Duration, Instant};

const GROK_COOKIE_AND_INPUT_JS: &str = r#"
const cookieBtn = document.querySelector('#accept-recommended-btn-handler, #onetrust-accept-btn-handler');
if (cookieBtn) cookieBtn.click();
const input = document.querySelector('.tiptap.ProseMirror, .ProseMirror, .tiptap, div[contenteditable="true"], div[role="textbox"], textarea:not([aria-hidden="true"]):not([tabindex="-1"])');
"#;

const GROK_MESSAGE_SELECTORS_JS: &str = r#"[
    '.response-content-markdown',
    'div.message-bubble',
    'div[data-testid="message"]',
    'div[class*="message"]',
    'div[class*="text"]',
    'article',
    '.prose',
    'div[class*="response"]'
]"#;

pub struct CdpBrowserManager;

impl CdpBrowserManager {
    /// Sprawdza czy port debugowania Chrome nasłuchuje
    pub async fn is_port_open(port: u16) -> bool {
        cdp::is_port_open(port, 700).await
    }

    /// Uruchamia przeglądarkę z portem debugowania i profilem jeśli jeszcze nie działa
    pub async fn ensure_browser_running(
        browser_type: &str,
        custom_path: &str,
        custom_profile: &str,
        port: u16,
        target_url: &str,
    ) -> Result<PathBuf, String> {
        if Self::is_port_open(port).await {
            log::info!("[CDP Grok] Port {} jest już otwarty i aktywny", port);
            let bpath = detect_browser_path(browser_type, custom_path)
                .unwrap_or_else(|| PathBuf::from("browser.exe"));
            return Ok(bpath);
        }

        let browser_exe = detect_browser_path(browser_type, custom_path)
            .ok_or_else(|| "Nie odnaleziono wspieranej przeglądarki (Chrome, Edge, Brave). Podaj ścieżkę w Ustawieniach.".to_string())?;

        let custom_opt = if custom_path.trim().is_empty() {
            None
        } else {
            Some(custom_path)
        };

        let effective_profile = resolve_grok_profile_dir(custom_profile, true);
        let profile_str = effective_profile.to_string_lossy().to_string();
        log::info!(
            "[CDP Grok] Uruchamianie przeglądarki z profilem: {}",
            profile_str
        );

        let opts = BrowserLaunchOptions {
            target_url,
            browser_type,
            custom_path: custom_opt,
            profile_subfolder: "grok",
            custom_profile_dir: Some(&profile_str),
            port,
            as_app_window: false,
            window_size: None,
            extra_args: &[],
        };

        cdp::spawn_cdp_browser(&opts).await?;
        Ok(browser_exe)
    }

    /// Pobiera listę kart lub tworzy nową kartę z Grokiem i zwraca adres WebSocket
    pub async fn get_or_create_grok_tab_ws(port: u16, target_url: &str) -> Result<String, String> {
        cdp::get_or_create_tab_ws(port, target_url, true, |url| {
            let u = url.to_lowercase();
            u.contains("grok.com") || u.contains("grok.x.ai") || u.contains("x.ai")
        })
        .await
    }

    /// Ewaluuje kod JavaScript na stronie przez protokół CDP WebSocket
    pub async fn evaluate_js(ws_url: &str, js_code: &str) -> Result<Value, String> {
        cdp::evaluate_js(ws_url, js_code, Duration::from_secs(15)).await
    }

    /// Sprawdza stan Groka w przeglądarce
    pub async fn check_status(port: u16, custom_profile: &str, target_url: &str) -> GrokWebStatus {
        let browser_path = detect_browser_path("auto", "")
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default();
        let profile_dir = resolve_grok_profile_dir(custom_profile, true)
            .to_string_lossy()
            .to_string();

        let is_running = Self::is_port_open(port).await;
        if !is_running {
            return GrokWebStatus {
                is_running: false,
                is_connected: false,
                is_logged_in: false,
                current_url: target_url.to_string(),
                browser_path,
                profile_dir,
                port,
                error: Some(format!(
                    "Port debugowania {} nie jest otwarty (przeglądarka nie działa)",
                    port
                )),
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
                    profile_dir,
                    port,
                    error: Some(format!("Nie można podłączyć się do karty: {}", e)),
                };
            }
        };

        let check_script = format!(
            r#"
        (() => {{
            {GROK_COOKIE_AND_INPUT_JS}
            const isStopBtn = !!document.querySelector('button[aria-label*="Stop" i], button[title*="Stop" i], button[aria-label*="Zatrzymaj" i], button[aria-label*="Przerwij" i], button[data-composer-action="stop"]');
            const isThinking = !!document.querySelector('.thinking-container, [class*="thinking"], [class*="thought-process"], details[open]');
            const loginLink = document.querySelector('a[href*="/login" i], a[href*="login" i], button[data-testid*="login" i]');
            const hasInput = !!input;
            const isLoginBtn = !!loginLink && !hasInput;
            return {{
                hasInput,
                isStopBtn,
                isThinking,
                isLoginBtn,
                url: window.location.href,
                title: document.title
            }};
        }})()
        "#
        );

        match Self::evaluate_js(&ws_url, &check_script).await {
            Ok(val) => {
                let has_input = val
                    .get("hasInput")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                let is_login = val
                    .get("isLoginBtn")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                let url = val
                    .get("url")
                    .and_then(|v| v.as_str())
                    .unwrap_or(target_url)
                    .to_string();

                let is_logged_in = has_input && !is_login;

                GrokWebStatus {
                    is_running: true,
                    is_connected: true,
                    is_logged_in,
                    current_url: url,
                    browser_path,
                    profile_dir,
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
                profile_dir,
                port,
                error: Some(format!("Błąd komunikacji JS: {}", e)),
            },
        }
    }

    /// Wysyła prompt do Groka i oczekuje na kompletną przetłumaczoną odpowiedź
    pub async fn send_prompt_and_wait(
        browser_type: &str,
        custom_path: &str,
        custom_profile: &str,
        port: u16,
        target_url: &str,
        prompt: &str,
        timeout_secs: u64,
    ) -> Result<String, String> {
        // 1. Upewnij się, że przeglądarka działa
        Self::ensure_browser_running(browser_type, custom_path, custom_profile, port, target_url)
            .await?;

        // 2. Połącz się z kartą
        let ws_url = Self::get_or_create_grok_tab_ws(port, target_url).await?;

        // 3. Sprawdź stan początkowy - czy pole tekstowe jest dostępne (oczekiwanie do 15s na załadowanie strony)
        let init_check_script = format!(
            r#"
        (() => {{
            {GROK_COOKIE_AND_INPUT_JS}
            return {{ hasInput: !!input }};
        }})()
        "#
        );

        let init_wait_start = Instant::now();
        let mut has_input = false;
        while init_wait_start.elapsed() < Duration::from_secs(15) {
            if let Ok(init_val) = Self::evaluate_js(&ws_url, &init_check_script).await
                && init_val
                    .get("hasInput")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false)
            {
                has_input = true;
                break;
            }
            tokio::time::sleep(Duration::from_millis(500)).await;
        }

        if !has_input {
            return Err("Nie odnaleziono pola tekstowego na stronie Groka. Zaloguj się w oknie przeglądarki i spróbuj ponownie.".to_string());
        }

        // Zapamiętaj wiadomości istniejące w czacie przed wysłaniem nowego promptu
        // (zapobiega pomyłkowemu odczytaniu poprzednich odpowiedzi lub echa wysłanego promptu)
        let snapshot_script = format!(
            r#"
        (() => {{
            const selectors = {GROK_MESSAGE_SELECTORS_JS};
            let found = [];
            for (const sel of selectors) {{
                const els = document.querySelectorAll(sel);
                if (els.length > 0) {{
                    found = Array.from(els);
                    break;
                }}
            }}
            const texts = found.map(el => {{
                const clone = el.cloneNode(true);
                const toRemove = clone.querySelectorAll('.thinking-container, [class*="thinking"], [class*="thought"], details');
                toRemove.forEach(r => r.remove());
                return (clone.innerText || clone.textContent || "").trim();
            }}).filter(Boolean);

            return {{
                count: found.length,
                texts: texts
            }};
        }})()
        "#
        );

        let snapshot_val = Self::evaluate_js(&ws_url, &snapshot_script).await.ok();
        let prior_texts = snapshot_val
            .as_ref()
            .and_then(|v| v.get("texts"))
            .and_then(|t| t.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|x| x.as_str().map(|s| s.to_string()))
                    .collect::<Vec<String>>()
            })
            .unwrap_or_default();

        // 4. Wstrzyknij prompt i kliknij wyślij (asynchronicznie z Promise)
        let escaped_prompt = serde_json::to_string(prompt).unwrap_or_else(|_| "\"\"".to_string());
        let send_script = format!(
            r#"
            ((text) => {{
                return new Promise((resolve) => {{
                    {GROK_COOKIE_AND_INPUT_JS}
                    if (!input) return resolve({{ ok: false, error: "Brak pola wprowadzania" }});

                    input.focus();
                    if (input.editor && input.editor.commands) {{
                        input.editor.commands.focus();
                        input.editor.commands.setContent(text);
                    }} else if (input.tagName.toLowerCase() === 'textarea') {{
                        const proto = window.HTMLTextAreaElement.prototype;
                        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
                        if (setter) {{ setter.call(input, text); }} else {{ input.value = text; }}
                    }} else {{
                        try {{
                            document.execCommand('selectAll', false, null);
                            document.execCommand('insertText', false, text);
                        }} catch (e) {{
                            input.innerText = text;
                        }}
                    }}

                    input.dispatchEvent(new Event('input', {{ bubbles: true }}));
                    input.dispatchEvent(new Event('change', {{ bubbles: true }}));

                    setTimeout(() => {{
                        const submitBtn = document.querySelector(
                            'button[data-testid="chat-submit"], button[data-composer-action="send"], button[aria-label*="Wyślij" i], button[aria-label*="Send" i], button[aria-label*="Submit" i], button[type="submit"]'
                        );
                        if (submitBtn && !submitBtn.disabled) {{
                            submitBtn.click();
                            resolve({{ ok: true, method: "button_click" }});
                        }} else {{
                            input.dispatchEvent(new KeyboardEvent('keydown', {{
                                key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true
                            }}));
                            resolve({{ ok: true, method: "enter_key" }});
                        }}
                    }}, 200);
                }});
            }})({})
            "#,
            escaped_prompt
        );

        let send_res = Self::evaluate_js(&ws_url, &send_script).await?;
        if !send_res
            .get("ok")
            .and_then(|v| v.as_bool())
            .unwrap_or(false)
        {
            let err_msg = send_res
                .get("error")
                .and_then(|v| v.as_str())
                .unwrap_or("Błąd wysyłania");
            return Err(format!(
                "Nie udało się wysłać promptu do Groka: {}",
                err_msg
            ));
        }

        log::info!(
            "[CDP Grok] Prompt wysłany, oczekiwanie na odpowiedź (max {}s)...",
            timeout_secs
        );

        // 5. Oczekiwanie na rozpoczęcie i zakończenie generowania
        tokio::time::sleep(Duration::from_millis(1500)).await;

        let prior_json = serde_json::to_string(&prior_texts).unwrap_or_else(|_| "[]".to_string());
        let extract_script = format!(
            r#"
            ((priorTexts, sentPrompt) => {{
                const selectors = {GROK_MESSAGE_SELECTORS_JS};
                let messages = [];
                for (const sel of selectors) {{
                    const found = document.querySelectorAll(sel);
                    if (found.length > 0) {{
                        messages = Array.from(found);
                        break;
                    }}
                }}

                const isStopBtn = !!document.querySelector(
                    'button[data-composer-action="stop"], button[aria-label*="Stop" i], button[title*="Stop" i], button[aria-label*="Zatrzymaj" i], button[aria-label*="Przerwij" i]'
                );

                const isThinkingElement = !!document.querySelector(
                    '.thinking-container, [class*="thinking"], [class*="thought"], details[open]'
                );

                const norm = (s) => (s || "").replace(/\s+/g, ' ').trim().toLowerCase();
                const normPrompt = norm(sentPrompt);
                const priorSet = new Set((priorTexts || []).map(norm));

                // Wzorzec usuwający linie ze statusem myślenia (identyczny jak w Python grok_free_selenium)
                const thinkingRegex = /^(?:(?:my[sś]lano\s+przez|my[sś]la(?:[lł]|la|[łl]a|[łl]o|li)?\s+przez|my[sś]li(?:\s+przez)?|my[sś]lenie(?:\s+przez)?|pracuj(?:a|ą|c|ąc)?(?:\s+przez)?|working(?:\s+for)?|thought\s+for|thinking(?:\s+for)?)\s+\d+(?:[.,]\d+)?\s*(?:s|sec|secs|second|seconds|sek|sekund\w*)\b.*|(?:pracuj(?:a|ą|c|ąc)|thinking|thought|my[sś]l\w*)\s*\.\.\.*)$/i;

                const looksLikePrompt = (text) => {{
                    const cand = norm(text);
                    if (!cand || !normPrompt) return false;
                    if (cand === normPrompt) return true;
                    if (cand.length >= 35 && normPrompt.includes(cand)) return true;
                    if (normPrompt.includes(cand) && /(?:^|\s)\d+\./.test(cand)) return true;
                    return false;
                }};

                let candidateText = "";
                let isThinkingOnly = false;

                for (let i = messages.length - 1; i >= 0; i--) {{
                    const msg = messages[i];
                    const clone = msg.cloneNode(true);
                    const toRemove = clone.querySelectorAll(
                        '.thinking-container, [class*="thinking"], [class*="thought"], details'
                    );
                    toRemove.forEach(el => el.remove());

                    let rawText = (clone.innerText || clone.textContent || "").trim();
                    if (rawText.startsWith("Grok")) {{
                        rawText = rawText.replace(/^Grok(?:Pracuje[^\n]*|Myśli[^\n]*|Thinking[^\n]*)?/i, '').trim();
                    }}

                    const normCand = norm(rawText);

                    if (!rawText || priorSet.has(normCand) || looksLikePrompt(rawText)) {{
                        continue;
                    }}

                    const lines = rawText.split('\n')
                        .map(l => l.trim())
                        .filter(l => l.length > 0 && !thinkingRegex.test(l));

                    const clean = lines.join('\n').trim();
                    if (clean.length > 0 && !looksLikePrompt(clean)) {{
                        candidateText = clean;
                        break;
                    }} else {{
                        isThinkingOnly = true;
                    }}
                }}

                const generating = isStopBtn || isThinkingElement || isThinkingOnly;

                return {{
                    ok: true,
                    generating,
                    text: candidateText,
                    msgCount: messages.length
                }};
            }})({}, {})
            "#,
            prior_json, escaped_prompt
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
                return Err(
                    "Przekroczono limit czasu oczekiwania na odpowiedź od Groka".to_string()
                );
            }

            let res = match Self::evaluate_js(&ws_url, &extract_script).await {
                Ok(v) => v,
                Err(e) => {
                    log::warn!("[CDP Grok] Błąd pollingu JS: {}", e);
                    continue;
                }
            };

            let generating = res
                .get("generating")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            let current_text = res
                .get("text")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();

            if !current_text.is_empty() {
                if current_text != previous_text {
                    previous_text = current_text.clone();
                    last_change_time = Instant::now();
                } else if !generating && last_change_time.elapsed() >= Duration::from_millis(2000) {
                    // Generowanie zakończone, tekst jest stabilny od co najmniej 2 sekund
                    log::info!(
                        "[CDP Grok] Zakończono generowanie odpowiedzi (długość: {} znaków)",
                        current_text.len()
                    );
                    return Ok(Self::clean_markdown_fences(&current_text));
                }
            }
        }
    }

    /// Usuwa ewentualne otaczające znaczniki markdown ``` z odpowiedzi
    pub fn clean_markdown_fences(text: &str) -> String {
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

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    async fn spawn_mock_cdp_http<F>(
        handler: F,
    ) -> (u16, Arc<Mutex<Vec<String>>>, tokio::task::JoinHandle<()>)
    where
        F: Fn(&str) -> (&'static str, String) + Send + Sync + 'static,
    {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let requests = Arc::new(Mutex::new(Vec::new()));
        let reqs_clone = requests.clone();
        let handler = Arc::new(handler);

        let task = tokio::spawn(async move {
            loop {
                let Ok((mut stream, _)) = listener.accept().await else {
                    break;
                };
                let reqs = reqs_clone.clone();
                let handler = handler.clone();
                tokio::spawn(async move {
                    let mut buf = [0u8; 4096];
                    let Ok(n) = stream.read(&mut buf).await else {
                        return;
                    };
                    if n == 0 {
                        return;
                    }
                    let req = String::from_utf8_lossy(&buf[..n]);
                    let first_line = req.lines().next().unwrap_or("").to_string();
                    reqs.lock().unwrap().push(first_line.clone());
                    let (status, body) = handler(&first_line);
                    let resp = format!(
                        "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                        body.len()
                    );
                    let _ = stream.write_all(resp.as_bytes()).await;
                });
            }
        });

        (port, requests, task)
    }

    #[test]
    fn test_detect_browser_path_custom_file_and_profile_dir() {
        let tmp = std::env::temp_dir().join(format!("grok_cdp_test_{}.exe", std::process::id()));
        std::fs::write(&tmp, b"stub").unwrap();
        let detected = detect_browser_path("chrome", &tmp.to_string_lossy());
        assert_eq!(detected, Some(tmp.clone()));
        let _ = std::fs::remove_file(&tmp);

        let profile_dir = resolve_grok_profile_dir("", true);
        let normalized = profile_dir.to_string_lossy().replace('\\', "/");
        assert!(
            normalized.ends_with("visiglot/browser_profiles/grok")
                || normalized.ends_with("ocr-subtitle-translator/browser_profiles/grok")
                || normalized.ends_with("grok_chrome_profile"),
            "Unexpected profile path: {}",
            normalized
        );
    }

    #[test]
    fn test_clean_markdown_fences() {
        let input = "```markdown\n1. Linia pierwsza\n2. Linia druga\n```";
        assert_eq!(
            CdpBrowserManager::clean_markdown_fences(input),
            "1. Linia pierwsza\n2. Linia druga"
        );

        let plain = "1. Zwykły tekst";
        assert_eq!(CdpBrowserManager::clean_markdown_fences(plain), plain);
    }

    #[test]
    fn test_clean_markdown_fences_edge_cases() {
        assert_eq!(
            CdpBrowserManager::clean_markdown_fences("  ```json\n{\"a\":1}\n```  "),
            "{\"a\":1}"
        );
        assert_eq!(CdpBrowserManager::clean_markdown_fences("```\n```"), "");
        assert_eq!(CdpBrowserManager::clean_markdown_fences("```"), "");
        assert_eq!(
            CdpBrowserManager::clean_markdown_fences("```text\nline1\nline2"),
            "line1\nline2"
        );
        let prefixed = "Here:\n```text\nhello\n```";
        assert_eq!(CdpBrowserManager::clean_markdown_fences(prefixed), prefixed);
        // Leading spaces before closing fence are not stripped by starts_with("```")
        let indented_close = "```\nhello\n  ```";
        assert_eq!(
            CdpBrowserManager::clean_markdown_fences(indented_close),
            "hello\n  ```"
        );
    }

    #[tokio::test]
    async fn test_is_port_open_returns_false_on_closed_port() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let unused_port = listener.local_addr().unwrap().port();
        drop(listener);
        assert!(!CdpBrowserManager::is_port_open(unused_port).await);
    }

    #[tokio::test]
    async fn test_ensure_browser_running_when_port_already_open() {
        let (port, reqs, task) = spawn_mock_cdp_http(|line| {
            if line.starts_with("GET /json/version ") {
                ("200 OK", r#"{"Browser":"Mock"}"#.to_string())
            } else {
                ("404 Not Found", "{}".to_string())
            }
        })
        .await;

        let res = CdpBrowserManager::ensure_browser_running(
            "nonexistent-browser",
            "Z:/definitely/missing/browser.exe",
            "",
            port,
            "https://grok.com",
        )
        .await;
        assert!(res.is_ok());
        assert!(
            reqs.lock()
                .unwrap()
                .iter()
                .any(|r| r.starts_with("GET /json/version "))
        );
        task.abort();
    }

    #[tokio::test]
    async fn test_get_or_create_grok_tab_ws_reuses_and_activates_matching_tab() {
        let (port, reqs, task) = spawn_mock_cdp_http(|line| {
            if line.starts_with("GET /json/list ") {
                (
                    "200 OK",
                    serde_json::json!([
                        {
                            "id": "bg1",
                            "type": "background_page",
                            "url": "https://grok.com/bg",
                            "webSocketDebuggerUrl": "ws://127.0.0.1/bg"
                        },
                        {
                            "id": "other",
                            "type": "page",
                            "url": "https://example.com",
                            "webSocketDebuggerUrl": "ws://127.0.0.1/other"
                        },
                        {
                            "id": "grok42",
                            "type": "page",
                            "url": "https://GROK.X.AI/chat",
                            "webSocketDebuggerUrl": "ws://127.0.0.1:9999/devtools/page/grok42"
                        }
                    ])
                    .to_string(),
                )
            } else if line.starts_with("POST /json/activate/grok42 ") {
                ("200 OK", r#""Target activated""#.to_string())
            } else {
                ("404 Not Found", "{}".to_string())
            }
        })
        .await;

        let ws = CdpBrowserManager::get_or_create_grok_tab_ws(port, "https://grok.com")
            .await
            .unwrap();
        assert_eq!(ws, "ws://127.0.0.1:9999/devtools/page/grok42");
        assert!(
            reqs.lock()
                .unwrap()
                .iter()
                .any(|r| r.starts_with("POST /json/activate/grok42 "))
        );
        task.abort();
    }

    #[tokio::test]
    async fn test_get_or_create_grok_tab_ws_creates_new_tab_when_missing() {
        let (port, reqs, task) = spawn_mock_cdp_http(|line| {
            if line.starts_with("GET /json/list ") {
                (
                    "200 OK",
                    serde_json::json!([
                        {
                            "id": "other",
                            "type": "page",
                            "url": "https://example.com",
                            "webSocketDebuggerUrl": "ws://127.0.0.1/other"
                        }
                    ])
                    .to_string(),
                )
            } else if line.starts_with("PUT /json/new?https://grok.com ") {
                (
                    "200 OK",
                    serde_json::json!({
                        "id": "new1",
                        "type": "page",
                        "url": "https://grok.com",
                        "webSocketDebuggerUrl": "ws://127.0.0.1:9999/devtools/page/new1"
                    })
                    .to_string(),
                )
            } else {
                ("404 Not Found", "{}".to_string())
            }
        })
        .await;

        let ws = CdpBrowserManager::get_or_create_grok_tab_ws(port, "https://grok.com")
            .await
            .unwrap();
        assert_eq!(ws, "ws://127.0.0.1:9999/devtools/page/new1");
        assert!(
            reqs.lock()
                .unwrap()
                .iter()
                .any(|r| r.starts_with("PUT /json/new?https://grok.com "))
        );
        task.abort();
    }

    #[tokio::test]
    async fn test_get_or_create_grok_tab_ws_errors_on_missing_ws_url_and_bad_json() {
        let (bad_port, _, bad_task) =
            spawn_mock_cdp_http(|_| ("200 OK", "{not-json".to_string())).await;
        let err = CdpBrowserManager::get_or_create_grok_tab_ws(bad_port, "https://grok.com")
            .await
            .unwrap_err();
        assert!(err.contains("Błąd parsowania JSON kart"));
        bad_task.abort();

        let (missing_port, _, missing_task) = spawn_mock_cdp_http(|line| {
            if line.starts_with("GET /json/list ") {
                ("200 OK", "[]".to_string())
            } else {
                (
                    "200 OK",
                    serde_json::json!({
                        "id": "new2",
                        "type": "page",
                        "url": "https://grok.com"
                    })
                    .to_string(),
                )
            }
        })
        .await;
        let err = CdpBrowserManager::get_or_create_grok_tab_ws(missing_port, "https://grok.com")
            .await
            .unwrap_err();
        assert!(err.contains("nie posiada webSocketDebuggerUrl"));
        missing_task.abort();
    }

    #[tokio::test]
    async fn test_check_status_closed_port_and_ws_failure() {
        let closed_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let closed_port = closed_listener.local_addr().unwrap().port();
        drop(closed_listener);

        let closed_status =
            CdpBrowserManager::check_status(closed_port, "", "https://grok.com").await;
        assert!(!closed_status.is_running);
        assert!(!closed_status.is_connected);
        assert!(!closed_status.is_logged_in);
        assert_eq!(closed_status.port, closed_port);

        let ws_url = format!("ws://127.0.0.1:{closed_port}/devtools/page/1");
        let ws_url_for_handler = ws_url.clone();
        let (port, _, task) = spawn_mock_cdp_http(move |line| {
            if line.starts_with("GET /json/version ") {
                ("200 OK", r#"{"Browser":"Mock"}"#.to_string())
            } else if line.starts_with("GET /json/list ") {
                (
                    "200 OK",
                    serde_json::json!([
                        {
                            "id": "tab1",
                            "type": "page",
                            "url": "https://grok.com/chat",
                            "webSocketDebuggerUrl": ws_url_for_handler
                        }
                    ])
                    .to_string(),
                )
            } else {
                ("200 OK", "ok".to_string())
            }
        })
        .await;

        let status = CdpBrowserManager::check_status(port, "", "https://grok.com").await;
        assert!(status.is_running);
        assert!(!status.is_connected);
        assert!(!status.is_logged_in);
        assert!(
            status
                .error
                .as_deref()
                .is_some_and(|e| e.contains("Błąd komunikacji JS"))
        );

        let eval_err = CdpBrowserManager::evaluate_js(&ws_url, "1+1")
            .await
            .unwrap_err();
        assert!(eval_err.contains("Błąd połączenia WebSocket"));
        task.abort();
    }
}
