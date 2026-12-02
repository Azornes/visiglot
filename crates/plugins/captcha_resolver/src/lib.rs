#![allow(clippy::collapsible_if)]

pub mod script;

use abi_stable::{
    export_root_module,
    prefix_type::PrefixTypeTrait,
    sabi_extern_fn,
    sabi_trait::TD_Opaque,
    std_types::{RBoxError, ROk, ROption, RResult, RSlice, RStr, RString},
};
use ocr_translator_sdk::cdp::{self, BrowserLaunchOptions};
use ocr_translator_sdk::*;
use serde::{Deserialize, Serialize};
use std::process::Child;
use std::sync::{Arc, Mutex, OnceLock, RwLock};
use std::time::Duration;
use tokio::runtime::Runtime;

static TOKIO_RT: OnceLock<Runtime> = OnceLock::new();
static SOLVED_TOKEN: RwLock<Option<String>> = RwLock::new(None);
static ACTIVE_CHILD: Mutex<Option<Child>> = Mutex::new(None);
static ACTIVE_PORT: Mutex<Option<u16>> = Mutex::new(None);

fn get_runtime() -> &'static Runtime {
    TOKIO_RT.get_or_init(|| {
        tokio::runtime::Builder::new_multi_thread()
            .enable_all()
            .build()
            .expect("Failed to initialize Tokio runtime for CaptchaResolver")
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ResolverCommand {
    pub action: String, // "open", "poll", "close", "get_token"
    #[serde(default)]
    pub mode: Option<String>,
}

#[derive(Default, Deserialize)]
struct CaptchaResolverConfig {
    #[serde(default)]
    custom_chrome_path: Option<String>,
}

pub struct CaptchaResolverPlugin {
    config: Arc<RwLock<CaptchaResolverConfig>>,
}

impl CaptchaResolverPlugin {
    pub fn new() -> Self {
        Self {
            config: Arc::new(RwLock::new(CaptchaResolverConfig::default())),
        }
    }

    fn handle_command(&self, cmd_json: &str) -> RResult<RString, RBoxError> {
        let cmd: ResolverCommand = match serde_json::from_str(cmd_json) {
            Ok(c) => c,
            Err(e) => {
                return RResult::RErr(RBoxError::new(std::io::Error::new(
                    std::io::ErrorKind::InvalidInput,
                    format!("Błąd deserializacji komendy: {}", e),
                )));
            }
        };

        match cmd.action.as_str() {
            "open" => {
                let mode = cmd.mode;
                let cfg_guard = self.config.read().unwrap();
                let custom_path = cfg_guard.custom_chrome_path.clone();
                drop(cfg_guard);

                if let Ok(mut lock) = SOLVED_TOKEN.write() {
                    *lock = None;
                }

                let rt = get_runtime();
                let res = rt.block_on(async move {
                    // Zamknij ewentualną poprzednią instancję
                    Self::close_active();

                    let target_url = script::resolve_url(mode.as_deref());
                    let port = cdp::find_free_port(9444).await;

                    let opts = BrowserLaunchOptions {
                        target_url: &target_url,
                        browser_type: "auto",
                        custom_path: custom_path.as_deref(),
                        profile_subfolder: "captcha_resolver",
                        custom_profile_dir: None,
                        port,
                        as_app_window: true,
                        window_size: Some((460, 580)),
                        extra_args: &[],
                    };
                    let child = cdp::spawn_cdp_browser(&opts).await?;

                    {
                        let mut cg = ACTIVE_CHILD.lock().unwrap();
                        *cg = Some(child);
                    }
                    {
                        let mut pg = ACTIVE_PORT.lock().unwrap();
                        *pg = Some(port);
                    }

                    // Połącz przez CDP i wstrzyknij skrypt
                    let ws_url = cdp::get_tab_ws_by_url_filter(port, Duration::from_secs(8), |url| {
                        url.contains("vision") || url.contains("cloud.google") || url.starts_with("http")
                    })
                    .await?;
                    log::info!("[CaptchaResolver] Karta CDP odnaleziona: {}", ws_url);

                    let init_script = script::get_init_script();
                    let _ = cdp::evaluate_js(&ws_url, init_script, Duration::from_secs(10)).await;

                    // Uruchom asynchroniczny monitor rozwiązania reCAPTCHA w tle
                    let ws_clone = ws_url.clone();
                    tokio::spawn(async move {
                        let init_script = script::get_init_script();
                        let mut consecutive_errors = 0;
                        for i in 0..600 {
                            tokio::time::sleep(Duration::from_millis(300)).await;

                            let check_expr = r#"
                                (function() {
                                    // 1. Sprawdź jawnie ustawiony token w obiekcie window
                                    if (window.__visiglotToken && window.__visiglotToken.length > 20) {
                                        return { status: 'solved', token: window.__visiglotToken };
                                    }
                                    // 2. Tytuł okna (VISIGLOT_SOLVED:...)
                                    if (document.title && document.title.startsWith('VISIGLOT_SOLVED:')) {
                                        const t = document.title.substring('VISIGLOT_SOLVED:'.length).trim();
                                        if (t.length > 20) return { status: 'solved', token: t };
                                    }
                                    // 3. Hash w URL (#visiglot_solved=...)
                                    if (window.location.hash && window.location.hash.includes('visiglot_solved=')) {
                                        const match = window.location.hash.match(/visiglot_solved=([^&]+)/);
                                        if (match) {
                                            const t = decodeURIComponent(match[1]).trim();
                                            if (t.length > 20) return { status: 'solved', token: t };
                                        }
                                    }
                                    // 4. Pole odpowiedzi reCAPTCHA
                                    const el = document.querySelector('input[name="g-recaptcha-response"], textarea[name="g-recaptcha-response"], #g-recaptcha-response');
                                    if (el && el.value && el.value.trim().length > 20) {
                                        return { status: 'solved', token: el.value.trim() };
                                    }
                                    // 5. Własność captchaToken na vs-app
                                    const vsApp = document.querySelector('vs-app');
                                    if (vsApp && vsApp.captchaToken && vsApp.captchaToken.length > 20) {
                                        return { status: 'solved', token: vsApp.captchaToken };
                                    }
                                    // 6. Własność captchaToken na cloud-demo-captcha
                                    const root = vsApp && vsApp.shadowRoot ? vsApp.shadowRoot : document;
                                    const captcha = root.querySelector('cloud-demo-captcha');
                                    if (captcha && captcha.captchaToken && captcha.captchaToken.length > 20) {
                                        return { status: 'solved', token: captcha.captchaToken };
                                    }
                                    // 7. Globalna instancja grecaptcha
                                    if (typeof grecaptcha !== 'undefined' && grecaptcha.getResponse) {
                                        try {
                                            const r = grecaptcha.getResponse();
                                            if (r && r.trim().length > 20) return { status: 'solved', token: r.trim() };
                                        } catch(e) {}
                                    }

                                    return { 
                                        status: 'waiting', 
                                        injected: !!window.__visiglotInjected 
                                    };
                                })()
                            "#;

                            if let Ok(val) = cdp::evaluate_js(&ws_clone, check_expr, Duration::from_secs(10)).await {
                                consecutive_errors = 0;
                                if let Some(status) = val.get("status").and_then(|s| s.as_str()) {
                                    if status == "solved" {
                                        if let Some(tok_val) = val.get("token").and_then(|t| t.as_str()) {
                                            let tok = tok_val.trim();
                                            if tok.len() > 20 {
                                                log::info!("[CaptchaResolver] Wykryto rozwiązanie reCAPTCHA przez CDP! Długość tokenu: {}", tok.len());
                                                if let Ok(mut lock) = SOLVED_TOKEN.write() {
                                                    *lock = Some(tok.to_string());
                                                }
                                                // Próba zamknięcia okna przeglądarki
                                                let _ = cdp::evaluate_js(&ws_clone, "window.close()", Duration::from_secs(10)).await;
                                                tokio::time::sleep(Duration::from_millis(300)).await;
                                                Self::close_active();
                                                break;
                                            }
                                        }
                                    } else if status == "waiting" {
                                        let injected = val.get("injected").and_then(|b| b.as_bool()).unwrap_or(false);
                                        // Jeśli skrypt nie jest jeszcze wstrzyknięty, wstrzyknij ponownie
                                        if !injected && (i % 3 == 0) {
                                            log::debug!("[CaptchaResolver] Ponowna iniekcja skryptu (krok {})...", i);
                                            let _ = cdp::evaluate_js(&ws_clone, init_script, Duration::from_secs(10)).await;
                                        }
                                    }
                                }
                            } else {
                                consecutive_errors += 1;
                                if consecutive_errors > 20 {
                                    // Przeglądarka została zamknięta przez użytkownika
                                    log::info!("[CaptchaResolver] Okno przeglądarki zostało zamknięte (brak połączenia CDP).");
                                    Self::close_active();
                                    break;
                                }
                                if i % 4 == 0 {
                                    let _ = cdp::evaluate_js(&ws_clone, init_script, Duration::from_secs(10)).await;
                                }
                            }
                        }
                    });

                    Ok::<(), String>(())
                });

                match res {
                    Ok(_) => ROk(RString::from("opened")),
                    Err(e) => RResult::RErr(RBoxError::new(std::io::Error::other(e))),
                }
            }
            "poll" => {
                let token_opt = SOLVED_TOKEN.read().ok().and_then(|lock| lock.clone());
                let result = token_opt.unwrap_or_default();
                ROk(RString::from(result))
            }
            "close" => {
                Self::close_active();
                ROk(RString::from("closed"))
            }
            "get_token" => {
                let token_opt = SOLVED_TOKEN.read().ok().and_then(|lock| lock.clone());
                let result = token_opt.unwrap_or_default();
                ROk(RString::from(result))
            }
            other => RResult::RErr(RBoxError::new(std::io::Error::new(
                std::io::ErrorKind::InvalidInput,
                format!("Nieznana akcja CaptchaResolver: {}", other),
            ))),
        }
    }

    fn close_active() {
        let mut child_guard = ACTIVE_CHILD.lock().unwrap();
        if let Some(mut child) = child_guard.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
        let mut port_guard = ACTIVE_PORT.lock().unwrap();
        *port_guard = None;
    }

    fn perform_ocr(&self, rgba_ptr: RSlice<'_, u8>, width: u32, height: u32) -> RResult<RString, RBoxError> {
        match self.do_perform_ocr(rgba_ptr, width, height) {
            Ok(json_res) => ROk(RString::from(json_res)),
            Err(e) => RResult::RErr(RBoxError::new(std::io::Error::other(e))),
        }
    }

    fn do_perform_ocr(&self, rgba_ptr: RSlice<'_, u8>, width: u32, height: u32) -> Result<String, String> {
        let token = match SOLVED_TOKEN.read().ok().and_then(|l| l.clone()) {
            Some(t) if !t.trim().is_empty() => t,
            _ => {
                return Err(
                    "Brak ważnego tokenu reCAPTCHA dla Google Free Vision.\nKliknij ikonę tarczy w Visiglot, aby otworzyć okno weryfikacji i rozwiązać reCAPTCHA!".to_string()
                );
            }
        };

        let encoded_service_url = "https%3A%2F%2Fvision.googleapis.com%2Fv1%2Fimages%3Aannotate";
        let url = format!("https://cxl-services.appspot.com/proxy?url={}&token={}", encoded_service_url, urlencoding_encode(&token));
        let client = GoogleVisionClient::new(Some(15))?;
        let headers = [
            ("Content-Type", "text/plain;charset=UTF-8"),
            ("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"),
            ("Origin", "https://cloud.google.com"),
            ("Referer", "https://cloud.google.com/"),
        ];

        let req = GoogleVisionRequest {
            url: &url,
            extra_headers: &headers,
            raw_json_body: true,
            check_http_status: true,
        };
        match client.execute_rgba(&req, rgba_ptr.as_slice(), width, height) {
            Ok(structured) => Ok(serde_json::to_string(&structured).unwrap_or_default()),
            Err(GoogleVisionCallError::HttpStatus(status)) => {
                if status == 502 || status == 401 || status == 403 {
                    Err(format!("Google Free Vision odrzuciło zapytanie (HTTP {}). Token reCAPTCHA wygasł.\nRozwiąż test reCAPTCHA ponownie w oknie resolvera!", status))
                } else {
                    Err(format!("Google Free Vision błąd HTTP {}", status))
                }
            }
            Err(GoogleVisionCallError::ImageEncode(e))
            | Err(GoogleVisionCallError::Network(e))
            | Err(GoogleVisionCallError::JsonParse(e))
            | Err(GoogleVisionCallError::ApiError(e)) => Err(e),
        }
    }
}

fn urlencoding_encode(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        match b {
            b'a'..=b'z' | b'A'..=b'Z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            _ => {
                out.push_str(&format!("%{:02X}", b));
            }
        }
    }
    out
}

impl Default for CaptchaResolverPlugin {
    fn default() -> Self {
        Self::new()
    }
}

impl OcrEngine for CaptchaResolverPlugin {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        if !config_json.is_empty() {
            if let Ok(cfg) = serde_json::from_str::<CaptchaResolverConfig>(config_json.as_str()) {
                if let Ok(mut lock) = self.config.write() {
                    *lock = cfg;
                }
            }
        }
        ROk(())
    }

    fn recognize(&self, rgba_ptr: RSlice<'_, u8>, width: u32, height: u32) -> RResult<RString, RBoxError> {
        if width == 0 && height == 0 {
            if let Ok(cmd_str) = std::str::from_utf8(rgba_ptr.as_slice()) {
                return self.handle_command(cmd_str);
            }
        }
        self.perform_ocr(rgba_ptr, width, height)
    }
}

#[sabi_extern_fn]
pub fn create_ocr() -> ROption<OcrEngineBox> {
    ROption::RSome(OcrEngineBox::from_value(CaptchaResolverPlugin::new(), TD_Opaque))
}

#[sabi_extern_fn]
pub fn plugin_name() -> RStr<'static> {
    RStr::from("captcha_resolver")
}

#[export_root_module]
pub fn instantiate_root_module() -> PluginModule_Ref {
    PluginModule {
        plugin_name,
        create_ocr,
        create_translator: default_create_translator,
        create_speech: default_create_speech,
        create_text_hook: default_create_text_hook,
        create_tts: default_create_tts,
}
    .leak_into_prefix()
}


#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_vision_response_extracts_text_and_boxes() {
        let json = serde_json::json!({
            "responses": [{
                "fullTextAnnotation": { "text": "  Hello World  " },
                "textAnnotations": [
                    { "description": "Hello World" },
                    {
                        "description": "Hello",
                        "boundingPoly": {
                            "vertices": [
                                { "x": 10, "y": 20 },
                                { "x": 60, "y": 20 },
                                { "x": 60, "y": 40 },
                                { "x": 10, "y": 40 }
                            ]
                        }
                    },
                    {
                        "description": "World",
                        "boundingPoly": {
                            "vertices": [
                                { "x": 70, "y": 20 },
                                { "x": 130, "y": 40 }
                            ]
                        }
                    }
                ]
            }]
        });

        let parsed = parse_google_vision_response(&json);
        assert_eq!(parsed.text, "Hello World");
        assert_eq!(parsed.lines.len(), 2);
        assert_eq!(parsed.lines[0].text, "Hello");
        assert_eq!(
            (parsed.lines[0].x, parsed.lines[0].y, parsed.lines[0].width, parsed.lines[0].height),
            (10, 20, 50, 20)
        );
        assert_eq!(parsed.lines[1].text, "World");
        assert_eq!(
            (parsed.lines[1].x, parsed.lines[1].y, parsed.lines[1].width, parsed.lines[1].height),
            (70, 20, 60, 20)
        );
    }

    #[test]
    fn parse_vision_response_falls_back_to_first_annotation_text() {
        let json = serde_json::json!({
            "responses": [{
                "textAnnotations": [
                    { "description": "  Fallback Text  " }
                ]
            }]
        });
        let parsed = parse_google_vision_response(&json);
        assert_eq!(parsed.text, "Fallback Text");
        assert!(parsed.lines.is_empty());
    }

    #[test]
    fn test_perform_ocr_without_token_returns_guidance_error() {
        if let Ok(mut lock) = SOLVED_TOKEN.write() {
            *lock = None;
        }
        let plugin = CaptchaResolverPlugin::new();
        let rgba = [255u8; 4 * 4 * 4];
        let res = plugin.recognize(RSlice::from_slice(&rgba), 4, 4);
        match res {
            RResult::RErr(err) => {
                assert!(err.to_string().contains("reCAPTCHA"));
            }
            RResult::ROk(ok) => panic!("expected RErr without token, got ROk({})", ok),
        }
    }

    #[test]
    fn test_handle_command_poll_get_token_and_unknown() {
        let plugin = CaptchaResolverPlugin::new();
        let poll_res = plugin
            .recognize(RSlice::from_slice(br#"{"action":"poll"}"#), 0, 0)
            .unwrap();
        assert_eq!(poll_res.as_str(), "");

        let invalid_res = plugin.recognize(RSlice::from_slice(br#"{"action":"nope"}"#), 0, 0);
        assert!(matches!(invalid_res, RResult::RErr(_)));
    }
}
