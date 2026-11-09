#![allow(clippy::collapsible_if)]

pub mod cdp_browser;
pub mod script;

use abi_stable::{
    export_root_module,
    prefix_type::PrefixTypeTrait,
    sabi_extern_fn,
    sabi_trait::TD_Opaque,
    std_types::{RBoxError, ROk, ROption, RResult, RSlice, RStr, RString},
};
use base64::Engine;
use cdp_browser::CdpBrowserManager;
use ocr_translator_sdk::*;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::io::Cursor;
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
                    let port = CdpBrowserManager::find_free_port().await;

                    let child = CdpBrowserManager::spawn_app_window(
                        &target_url,
                        custom_path.as_deref(),
                        port,
                    )
                    .await?;

                    {
                        let mut cg = ACTIVE_CHILD.lock().unwrap();
                        *cg = Some(child);
                    }
                    {
                        let mut pg = ACTIVE_PORT.lock().unwrap();
                        *pg = Some(port);
                    }

                    // Połącz przez CDP i wstrzyknij skrypt
                    let ws_url = CdpBrowserManager::get_tab_ws(port).await?;
                    log::info!("[CaptchaResolver] Karta CDP odnaleziona: {}", ws_url);

                    let init_script = script::get_init_script();
                    let _ = CdpBrowserManager::evaluate_js(&ws_url, init_script).await;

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

                            if let Ok(val) = CdpBrowserManager::evaluate_js(&ws_clone, check_expr).await {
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
                                                let _ = CdpBrowserManager::evaluate_js(&ws_clone, "window.close()").await;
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
                                            let _ = CdpBrowserManager::evaluate_js(&ws_clone, init_script).await;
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
                                    let _ = CdpBrowserManager::evaluate_js(&ws_clone, init_script).await;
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
                    "Brak ważnego tokenu reCAPTCHA dla Google Free Vision.\nKliknij ikonę tarczy 🛡️ w Visiglot, aby otworzyć okno weryfikacji i rozwiązać reCAPTCHA!".to_string()
                );
            }
        };

        let img_buf = match image::RgbaImage::from_raw(width, height, rgba_ptr.as_slice().to_vec()) {
            Some(b) => b,
            None => {
                return Err("Niepoprawny bufor obrazu RGBA".to_string());
            }
        };

        let mut png_bytes = Vec::new();
        if let Err(e) = img_buf.write_to(&mut Cursor::new(&mut png_bytes), image::ImageFormat::Png) {
            return Err(format!("Błąd kodowania PNG: {}", e));
        }

        let b64 = base64::engine::general_purpose::STANDARD.encode(&png_bytes);
        let encoded_service_url = "https%3A%2F%2Fvision.googleapis.com%2Fv1%2Fimages%3Aannotate";
        let url = format!("https://cxl-services.appspot.com/proxy?url={}&token={}", encoded_service_url, urlencoding_encode(&token));

        let payload = serde_json::json!({
            "requests": [
                {
                    "image": {
                        "content": b64
                    },
                    "features": [
                        { "type": "DOCUMENT_TEXT_DETECTION", "maxResults": 50 },
                        { "type": "TEXT_DETECTION", "maxResults": 50 }
                    ]
                }
            ]
        });

        let client = reqwest::blocking::Client::builder()
            .timeout(Duration::from_secs(15))
            .build()
            .map_err(|e| e.to_string())?;

        let resp = client
            .post(&url)
            .header("Content-Type", "text/plain;charset=UTF-8")
            .header("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36")
            .header("Origin", "https://cloud.google.com")
            .header("Referer", "https://cloud.google.com/")
            .body(payload.to_string())
            .send()
            .map_err(|e| e.to_string())?;

        if !resp.status().is_success() {
            let status = resp.status();
            if status.as_u16() == 502 || status.as_u16() == 401 || status.as_u16() == 403 {
                return Err(format!("Google Free Vision odrzuciło zapytanie (HTTP {}). Token reCAPTCHA wygasł.\nRozwiąż test reCAPTCHA ponownie w oknie resolvera 🛡️!", status));
            }
            return Err(format!("Google Free Vision błąd HTTP {}", status));
        }

        let body_json: Value = resp.json().map_err(|e| e.to_string())?;

        let structured = parse_vision_response(&body_json);
        Ok(serde_json::to_string(&structured).unwrap_or_default())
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

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DetectedWord {
    pub text: String,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub confidence: Option<f32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DetectedLine {
    pub text: String,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub confidence: Option<f32>,
    pub words: Vec<DetectedWord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OcrStructuredResult {
    pub text: String,
    pub lines: Vec<DetectedLine>,
}

fn parse_vision_response(data: &Value) -> OcrStructuredResult {
    let mut full_text = String::new();
    let mut lines = Vec::new();

    if let Some(responses) = data.get("responses").and_then(|r| r.as_array()) {
        if let Some(first) = responses.first() {
            if let Some(fta) = first.get("fullTextAnnotation") {
                if let Some(text) = fta.get("text").and_then(|t| t.as_str()) {
                    full_text = text.trim().to_string();
                }
            }

            if let Some(text_annotations) = first.get("textAnnotations").and_then(|t| t.as_array()) {
                if full_text.is_empty() {
                    if let Some(desc) = text_annotations.first().and_then(|a| a.get("description")).and_then(|d| d.as_str()) {
                        full_text = desc.trim().to_string();
                    }
                }

                for ann in text_annotations.iter().skip(1) {
                    if let Some(wtext) = ann.get("description").and_then(|d| d.as_str()) {
                        let w = wtext.trim();
                        if w.is_empty() {
                            continue;
                        }
                        let (x, y, width, height) = extract_poly_box(ann.get("boundingPoly"));
                        lines.push(DetectedLine {
                            text: w.to_string(),
                            x,
                            y,
                            width,
                            height,
                            confidence: None,
                            words: vec![DetectedWord {
                                text: w.to_string(),
                                x,
                                y,
                                width,
                                height,
                                confidence: None,
                            }],
                        });
                    }
                }
            }
        }
    }

    OcrStructuredResult {
        text: full_text,
        lines,
    }
}

fn extract_poly_box(poly: Option<&Value>) -> (i32, i32, u32, u32) {
    let mut min_x = i32::MAX;
    let mut min_y = i32::MAX;
    let mut max_x = i32::MIN;
    let mut max_y = i32::MIN;

    if let Some(vertices) = poly.and_then(|p| p.get("vertices")).and_then(|v| v.as_array()) {
        for v in vertices {
            let x = v.get("x").and_then(|n| n.as_i64()).unwrap_or(0) as i32;
            let y = v.get("y").and_then(|n| n.as_i64()).unwrap_or(0) as i32;
            min_x = min_x.min(x);
            min_y = min_y.min(y);
            max_x = max_x.max(x);
            max_y = max_y.max(y);
        }
    }

    if min_x == i32::MAX {
        (0, 0, 1, 1)
    } else {
        (
            min_x.max(0),
            min_y.max(0),
            (max_x - min_x).max(1) as u32,
            (max_y - min_y).max(1) as u32,
        )
    }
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
