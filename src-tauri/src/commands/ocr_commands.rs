use crate::config::SettingsManager;
use crate::ocr::dynamic::{
    get_dynamic_ocr_engines as list_dyn_ocr, reload_dynamic_ocr_engines as reload_dyn_ocr,
    toggle_dynamic_ocr_engine as toggle_dyn_ocr, DynamicExtensionInfo,
};
use crate::ocr::{OcrEngineManager, OcrProvider};
use crate::screen::{capture_full_screen as screen_cap_full, capture_region, ScreenBounds};
use base64::Engine;
use serde::Serialize;
use std::sync::Arc;
use tauri::State;

#[derive(Serialize)]
pub struct FullScreenCaptureResult {
    pub bounds: ScreenBounds,
    pub image_base64: String,
}

#[derive(Serialize)]
pub struct OcrResultPayload {
    pub recognized_text: String,
    pub image_base64: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bounds: Option<ScreenBounds>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lines: Option<Vec<crate::ocr::DetectedLine>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color_profile: Option<crate::ocr::TextColorProfile>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub multi_results: Option<Vec<crate::ocr::MultiOcrResult>>,
}

async fn extract_structured_lines_for_multi(
    engines: &[String],
    settings: &crate::config::OcrSettings,
    bytes: &[u8],
    lang: &str,
) -> Option<Vec<crate::ocr::DetectedLine>> {
    if engines.iter().any(|e| crate::ocr::canonicalize_ocr_id(e) == "windows_ocr") {
        let win_provider = crate::ocr::WindowsOcr::new();
        win_provider.recognize_structured(bytes, lang).await.ok().and_then(|mut s| {
            crate::ocr::color_analysis::enrich_lines_with_style(bytes, &mut s.lines);
            if s.lines.is_empty() { None } else { Some(s.lines) }
        })
    } else if let Some(struct_eng) = engines.iter().find(|e| {
        let canon = crate::ocr::canonicalize_ocr_id(e);
        canon == "google_free" || canon == "google_vision_ocr"
    }) {
        if let Some((_, provider)) = OcrEngineManager::build_provider(struct_eng, settings) {
            provider.recognize_structured(bytes, lang).await.ok().and_then(|mut s| {
                crate::ocr::color_analysis::enrich_lines_with_style(bytes, &mut s.lines);
                if s.lines.is_empty() { None } else { Some(s.lines) }
            })
        } else {
            None
        }
    } else {
        None
    }
}

async fn process_captured_region_ocr(
    bytes: &[u8],
    lang: &str,
    engine: Option<String>,
    multi_engines: Option<Vec<String>>,
    settings: &crate::config::OcrSettings,
) -> Result<OcrResultPayload, String> {
    let image_base64 = base64::engine::general_purpose::STANDARD.encode(bytes);

    let effective_multi = multi_engines.filter(|e| !e.is_empty()).or_else(|| {
        if settings.is_multi_engine && !settings.selected_multi_engines.is_empty() {
            Some(settings.selected_multi_engines.clone())
        } else {
            None
        }
    });

    let mut payload = if let Some(engines) = effective_multi {
        let multi_results =
            OcrEngineManager::run_ocr_multi(&engines, settings, bytes, lang).await;
        let first_success = multi_results
            .iter()
            .find(|r| r.success && !r.text.trim().is_empty())
            .map(|r| r.text.clone())
            .unwrap_or_else(|| {
                multi_results
                    .first()
                    .map(|r| r.text.clone())
                    .unwrap_or_default()
            });
        let color_profile = crate::ocr::color_analysis::analyze_image_colors(bytes);
        let lines = extract_structured_lines_for_multi(&engines, settings, bytes, lang).await;

        OcrResultPayload {
            recognized_text: first_success,
            image_base64: Some(image_base64),
            bounds: None,
            lines,
            color_profile,
            multi_results: Some(multi_results),
        }
    } else {
        let effective_single = engine.as_deref().filter(|s| !s.is_empty())
            .or_else(|| if !settings.active_engine.is_empty() { Some(settings.active_engine.as_str()) } else { None });

        let (text, lines, color_profile) = if let Some(engine_id) = effective_single {
            if let Some((_name, provider)) = OcrEngineManager::build_provider(engine_id, settings) {
                let mut structured = provider.recognize_structured(bytes, lang).await?;
                crate::ocr::color_analysis::enrich_lines_with_style(bytes, &mut structured.lines);
                let lines = if structured.lines.is_empty() { None } else { Some(structured.lines) };
                (structured.text, lines, structured.color_profile)
            } else {
                let text = OcrEngineManager::run_ocr(settings, bytes, lang).await?;
                let color_profile = crate::ocr::color_analysis::analyze_image_colors(bytes);
                (text, None, color_profile)
            }
        } else {
            let text = OcrEngineManager::run_ocr(settings, bytes, lang).await?;
            let color_profile = crate::ocr::color_analysis::analyze_image_colors(bytes);
            (text, None, color_profile)
        };

        OcrResultPayload {
            recognized_text: text,
            image_base64: Some(image_base64),
            bounds: None,
            lines,
            color_profile,
            multi_results: None,
        }
    };

    payload.recognized_text = crate::ocr::clean_ocr_text(&payload.recognized_text, &settings.text_clean);
    Ok(payload)
}

#[tauri::command]
pub async fn capture_full_screen() -> Result<FullScreenCaptureResult, String> {
    let (bounds, bytes) = screen_cap_full()?;
    let image_base64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(FullScreenCaptureResult {
        bounds,
        image_base64,
    })
}

pub(crate) fn normalize_bounds(x1: i32, y1: i32, x2: i32, y2: i32) -> ScreenBounds {
    ScreenBounds {
        x: x1.min(x2),
        y: y1.min(y2),
        width: (x2 - x1).abs(),
        height: (y2 - y1).abs(),
    }
}

pub(crate) fn save_ocr_area_if_enabled(
    settings_manager: &SettingsManager,
    x1: i32,
    y1: i32,
    x2: i32,
    y2: i32,
) {
    let settings = settings_manager.get();
    if settings.ocr.last_ocr_area_mode == "on" {
        let _ = settings_manager.update(|s| {
            s.ocr.last_ocr_x = x1;
            s.ocr.last_ocr_y = y1;
            s.ocr.last_ocr_x2 = x2;
            s.ocr.last_ocr_y2 = y2;
            s.ocr.last_ocr_area_mode = "saved".to_string();
        });
    }
}

async fn capture_process_and_save_bounds(
    coords: (i32, i32, i32, i32),
    lang: &str,
    engine: Option<String>,
    multi_engines: Option<Vec<String>>,
    settings_manager: &SettingsManager,
    save_area: bool,
) -> Result<OcrResultPayload, String> {
    let (x1, y1, x2, y2) = coords;
    let bytes = capture_region(x1, y1, x2, y2)?;

    if save_area {
        save_ocr_area_if_enabled(settings_manager, x1, y1, x2, y2);
    }

    let settings = settings_manager.get();
    let mut payload =
        process_captured_region_ocr(&bytes, lang, engine, multi_engines, &settings.ocr).await?;
    payload.bounds = Some(normalize_bounds(x1, y1, x2, y2));
    Ok(payload)
}

#[tauri::command]
pub async fn start_interactive_snipping(
    lang: String,
    engine: Option<String>,
    multi_engines: Option<Vec<String>>,
    settings_state: State<'_, Arc<SettingsManager>>,
) -> Result<Option<OcrResultPayload>, String> {
    let bounds = tokio::task::spawn_blocking(|| {
        #[cfg(windows)]
        {
            crate::screen::run_native_snipping_overlay()
        }
        #[cfg(not(windows))]
        {
            None
        }
    })
    .await
    .map_err(|e| e.to_string())?;

    let bounds = match bounds {
        Some(b) => b,
        None => return Ok(None),
    };

    let x1 = bounds.x;
    let y1 = bounds.y;
    let x2 = bounds.x + bounds.width;
    let y2 = bounds.y + bounds.height;

    let payload = capture_process_and_save_bounds(
        (x1, y1, x2, y2),
        &lang,
        engine,
        multi_engines,
        &settings_state,
        true,
    )
    .await?;

    Ok(Some(payload))
}

#[tauri::command]
pub async fn capture_and_ocr(
    x1: i32,
    y1: i32,
    x2: i32,
    y2: i32,
    lang: String,
    engine: Option<String>,
    multi_engines: Option<Vec<String>>,
    settings_state: State<'_, Arc<SettingsManager>>,
) -> Result<OcrResultPayload, String> {
    capture_process_and_save_bounds(
        (x1, y1, x2, y2),
        &lang,
        engine,
        multi_engines,
        &settings_state,
        true,
    )
    .await
}

#[tauri::command]
pub async fn ocr_last_saved_area(
    lang: String,
    engine: Option<String>,
    multi_engines: Option<Vec<String>>,
    settings_state: State<'_, Arc<SettingsManager>>,
) -> Result<OcrResultPayload, String> {
    let settings = settings_state.get();
    let x1 = settings.ocr.last_ocr_x;
    let y1 = settings.ocr.last_ocr_y;
    let x2 = settings.ocr.last_ocr_x2;
    let y2 = settings.ocr.last_ocr_y2;

    if x1 == x2 && y1 == y2 {
        return Err("Brak zapisanego obszaru OCR. Wybierz obszar na ekranie.".to_string());
    }

    capture_process_and_save_bounds(
        (x1, y1, x2, y2),
        &lang,
        engine,
        multi_engines,
        &settings_state,
        false,
    )
    .await
}

#[tauri::command]
pub async fn ocr_image_base64(
    image_base64: String,
    lang: String,
    engine: Option<String>,
    settings_state: State<'_, Arc<SettingsManager>>,
) -> Result<String, String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(&image_base64)
        .map_err(|e| format!("Invalid base64 image: {}", e))?;

    let settings = settings_state.get();
    let text = if let Some((_name, provider)) =
        engine.as_deref().and_then(|id| OcrEngineManager::build_provider(id, &settings.ocr))
    {
        provider.recognize(&bytes, &lang).await?
    } else {
        OcrEngineManager::run_ocr(&settings.ocr, &bytes, &lang).await?
    };

    Ok(crate::ocr::clean_ocr_text(&text, &settings.ocr.text_clean))
}

#[tauri::command]
pub async fn clean_text(
    text: String,
    settings: Option<crate::config::TextCleanSettings>,
    settings_state: State<'_, Arc<SettingsManager>>,
) -> Result<String, String> {
    let clean_settings = settings.unwrap_or_else(|| settings_state.get().ocr.text_clean);
    Ok(crate::ocr::clean_ocr_text(&text, &clean_settings))
}

#[tauri::command]
pub async fn ocr_image_multi(
    image_base64: String,
    lang: String,
    engines: Vec<String>,
    settings_state: State<'_, Arc<SettingsManager>>,
) -> Result<Vec<crate::ocr::MultiOcrResult>, String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(&image_base64)
        .map_err(|e| format!("Invalid base64 image: {}", e))?;

    let settings = settings_state.get();
    let results = OcrEngineManager::run_ocr_multi(&engines, &settings.ocr, &bytes, &lang).await;
    Ok(results)
}

#[tauri::command]
pub fn get_dynamic_ocr_engines() -> Vec<DynamicExtensionInfo> {
    list_dyn_ocr()
}

#[tauri::command]
pub fn reload_dynamic_ocr_engines() -> Result<Vec<DynamicExtensionInfo>, String> {
    reload_dyn_ocr()?;
    Ok(list_dyn_ocr())
}

#[tauri::command]
pub fn toggle_dynamic_ocr_engine(id: String, enabled: bool) -> Result<bool, String> {
    toggle_dyn_ocr(&id, enabled)
}

#[tauri::command]
pub async fn open_google_captcha_resolver(
    app: tauri::AppHandle,
    mode: Option<String>,
) -> Result<(), String> {
    use tauri::{Manager, WebviewWindowBuilder};

    log::info!("[CaptchaResolver] Żądanie otwarcia resolvera reCAPTCHA (tryb: {:?})", mode);

    let url_str = match mode.as_deref() {
        Some("docs") => "https://cloud.google.com/vision/docs/drag-and-drop".to_string(),
        Some("local") => {
            let local_path = std::path::PathBuf::from("GoogleFreeVision/1.html");
            if local_path.exists() {
                format!("file:///{}", local_path.to_string_lossy().replace('\\', "/"))
            } else {
                "https://www.gstatic.com/cloud-site-ux/vision/vision.min.html".to_string()
            }
        }
        // Domyślnie otwieramy bezpośrednio uproszczony moduł Vision Demo (sam obszar upload + reCAPTCHA)
        _ => "https://www.gstatic.com/cloud-site-ux/vision/vision.min.html".to_string(),
    };

    let parsed_url = tauri::Url::parse(&url_str).map_err(|e| {
        let err_msg = format!("Nieprawidłowy adres URL dla resolvera reCAPTCHA: {}", e);
        log::error!("[CaptchaResolver] {}", err_msg);
        err_msg
    })?;

    // Jeśli okno resolvera już istnieje, przywracamy je i nawigujemy bez niszczenia,
    // co całkowicie eliminuje asynchroniczny wyścig WebView2 i błąd HRESULT 0x8007139F!
    for (label, win) in app.webview_windows() {
        if label.starts_with("google_captcha_resolver") {
            log::info!("[CaptchaResolver] Poprzednia instancja okna reCAPTCHA ({}) już istnieje - przywracanie i odświeżanie.", label);
            let _ = win.unminimize();
            let _ = win.show();
            let _ = win.set_focus();
            let _ = win.navigate(parsed_url.clone());
            spawn_captcha_monitor(win.clone(), app.clone());
            return Ok(());
        }
    }

    let url = tauri::WebviewUrl::External(parsed_url);

    let init_script = r##"
        (function() {
            // Skrypt inicjalizacyjny uruchamia się we wszystkich ramkach, w tym iframe Google reCAPTCHA.
            // Pasek statusu i modyfikacje tworzymy TYLKO w oknie głównym (top frame)!
            // Zapobiega to wstrzykiwaniu podwójnego paska statusu do ramki iframe reCAPTCHA!
            if (window.top !== window) {
                return;
            }

            console.log('[Visiglot reCAPTCHA] Inicjalizacja skryptu w oknie głównym:', window.location.href);

            // Poprawny, zweryfikowany plik JPEG 32x32 z pełnymi nagłówkami SOI i EOI
            const POINT_JPG_BASE64 = "/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAAgACADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAURLAF+9FFFAH/9k=";

            function createPointFile() {
                try {
                    const bin = atob(POINT_JPG_BASE64);
                    const u8 = new Uint8Array(bin.length);
                    for (let i = 0; i < bin.length; i++) {
                        u8[i] = bin.charCodeAt(i);
                    }
                    return new File([u8], "point.jpg", { type: "image/jpeg" });
                } catch(e) {
                    console.error('[Visiglot reCAPTCHA] Błąd tworzenia pliku:', e);
                    return null;
                }
            }

            let isSolved = false;
            function notifySolved(token) {
                if (isSolved) return;
                isSolved = true;
                const tok = token || '';
                console.log('[Visiglot reCAPTCHA] Rozwiązano reCAPTCHA! Token:', tok ? (tok.substring(0, 15) + '...') : '(pusty)');
                
                // 1. Bezpośrednia zmiana tytułu i hasha URL - backend w Rust natychmiast
                // odczytuje to z kontrolera okna bez potrzeby istnienia window.__TAURI__!
                try {
                    document.title = "VISIGLOT_SOLVED:" + tok;
                    window.location.hash = "#visiglot_solved=" + encodeURIComponent(tok);
                } catch(e) {}

                try {
                    window.top.postMessage({ type: 'VISIGLOT_CAPTCHA_SOLVED', token: tok }, '*');
                } catch(e) {}

                const statusEl = document.getElementById('visiglot-msg');
                if (statusEl) {
                    statusEl.textContent = 'Sukces! Zamykanie okna...';
                    statusEl.style.color = '#4ade80';
                }
            }

            function safeAddStyle(id, css) {
                if (document.getElementById(id)) return true;
                const target = document.head || document.documentElement || document.body;
                if (!target) return false;
                try {
                    const st = document.createElement('style');
                    st.id = id;
                    st.textContent = css;
                    target.appendChild(st);
                    return true;
                } catch(e) {
                    return false;
                }
            }

            // =========================================================================
            // TRYB A: BEZPOŚREDNI STANDALONE MODUŁ VISION DEMO (gstatic.com/vision.min.html)
            // =========================================================================
            function setupStandaloneDemo() {
                console.log('[Visiglot reCAPTCHA] Uruchamianie trybu standalone dla vs-app...');

                const demoCss = `
                    html, body {
                        background: #191918 !important;
                        color: #e0e0e0 !important;
                        overflow: hidden !important;
                        margin: 0 !important;
                        padding: 38px 0 0 0 !important;
                        width: 100vw !important;
                        height: 100vh !important;
                        box-sizing: border-box !important;
                        display: flex !important;
                        flex-direction: column !important;
                        align-items: center !important;
                        justify-content: center !important;
                        font-family: system-ui, -apple-system, sans-serif !important;
                    }
                    vs-app {
                        margin: 0 auto !important;
                        padding: 10px !important;
                        width: 100% !important;
                        max-width: 460px !important;
                    }
                    .dropzone {
                        border-color: #4a5568 !important;
                        background-color: #242424 !important;
                        color: #e2e8f0 !important;
                        cursor: pointer !important;
                    }
                    #tabs, paper-tabs, vs-landmarks, vs-faces, vs-objects, vs-logos, vs-labels, vs-web, vs-properties, vs-safe-search {
                        display: none !important;
                    }
                `;

                setInterval(() => {
                    safeAddStyle('visiglot-demo-style', demoCss);

                    // Pasek statusu - WYŁĄCZNIE w oknie głównym (window === window.top), nigdy wewnątrz iframe!
                    if (window === window.top && document.body && !document.getElementById('visiglot-status-bar')) {
                        const bar = document.createElement('div');
                        bar.id = 'visiglot-status-bar';
                        bar.style.cssText = 'position:fixed;top:0;left:0;right:0;height:34px;background:#1e1e1e;color:#a8c7fa;font-family:system-ui,-apple-system,sans-serif;font-size:12px;display:flex;align-items:center;justify-content:space-between;padding:0 12px;z-index:2147483647;border-bottom:1px solid #333;box-sizing:border-box;';
                        bar.innerHTML = '<span style="display:flex;align-items:center;gap:6px;"><span>🛡️</span><b style="color:#e2e8f0;">Visiglot reCAPTCHA</b><span style="color:#666;">•</span><span id="visiglot-msg" style="color:#94a3b8;">Automatyczne wstrzykiwanie obrazka...</span></span><button id="visiglot-refresh" style="background:#2d3748;color:#e2e8f0;border:1px solid #4a5568;padding:2px 8px;border-radius:4px;cursor:pointer;font-size:11px;">Odśwież</button>';
                        document.body.prepend(bar);

                        const refBtn = document.getElementById('visiglot-refresh');
                        if (refBtn) {
                            refBtn.onclick = () => window.location.reload();
                        }
                    }
                }, 200);

                let captchaFound = false;
                let attempts = 0;

                function doInject() {
                    if (captchaFound || isSolved) return;
                    attempts++;

                    const vsApp = document.querySelector('vs-app');
                    if (!vsApp) {
                        if (attempts < 150) setTimeout(doInject, 100);
                        return;
                    }

                    // Aplikuj styl wewnątrz shadowRoot
                    if (vsApp.shadowRoot && !vsApp.shadowRoot.querySelector('#visiglot-shadow-style')) {
                        try {
                            const s = document.createElement('style');
                            s.id = 'visiglot-shadow-style';
                            s.textContent = `
                                :host {
                                    background: #191918 !important;
                                    color: #e0e0e0 !important;
                                    margin: 0 auto !important;
                                    padding: 8px !important;
                                }
                                .dropzone {
                                    background: #242424 !important;
                                    border: 2px dashed #4b5563 !important;
                                    color: #f3f4f6 !important;
                                    cursor: pointer !important;
                                }
                                .dropzone-text, .dropzone-text-mobile {
                                    color: #d1d5db !important;
                                }
                                #tabs, paper-tabs {
                                    display: none !important;
                                }
                            `;
                            vsApp.shadowRoot.appendChild(s);
                        } catch(e) {}
                    }

                    const root = vsApp.shadowRoot || vsApp;
                    const file = createPointFile();

                    // Podepnij bezpośredni klik na dropzone, by ręczne kliknięcie natychmiast wywoływało injection
                    const dropzone = root.querySelector('.dropzone');
                    if (dropzone && !dropzone._visiglotHooked) {
                        dropzone._visiglotHooked = true;
                        dropzone.addEventListener('click', (ev) => {
                            ev.preventDefault();
                            ev.stopPropagation();
                            triggerInjection(vsApp, file);
                        }, true);
                    }

                    // Czy Polymer lub shadowRoot są gotowe do przyjęcia pliku
                    const isPolymerReady = typeof vsApp.readFile_ === 'function' || typeof vsApp.set === 'function';
                    if (!isPolymerReady && !dropzone) {
                        if (attempts < 150) setTimeout(doInject, 100);
                        return;
                    }

                    triggerInjection(vsApp, file);

                    // Sprawdź czy reCAPTCHA jest już widoczna
                    checkCaptchaVisible(vsApp);

                    if (!captchaFound && attempts < 150) {
                        setTimeout(doInject, 350);
                    }
                }

                function triggerInjection(vsApp, file) {
                    console.log('[Visiglot reCAPTCHA] Próba aktywacji w vs-app (próba ' + attempts + ')');

                    // 1. Bezpośrednie wywołanie metody readFile_ na komponencie vs-app
                    if (typeof vsApp.readFile_ === 'function' && file) {
                        try {
                            vsApp.readFile_([file]);
                        } catch(e) {
                            console.warn('[Visiglot reCAPTCHA] vsApp.readFile_ error:', e);
                        }
                    }

                    // 2. Bezpośrednie wymuszenie stanu showCaptcha w Polymerze
                    try {
                        if (typeof vsApp.set === 'function') {
                            vsApp.set('showCaptcha', true);
                            vsApp.set('showPreview', true);
                            if (file) vsApp.set('currentFile', file);
                        } else {
                            vsApp.showCaptcha = true;
                            vsApp.showPreview = true;
                            if (file) vsApp.currentFile = file;
                        }
                    } catch(e) {}

                    // 3. Sprawdź fileInput w shadowRoot
                    const root = vsApp.shadowRoot || vsApp;
                    const fileInput = root.querySelector('#input') || root.querySelector('input[type="file"]');
                    if (fileInput && file) {
                        try {
                            const dt = new DataTransfer();
                            dt.items.add(file);
                            fileInput.files = dt.files;
                            fileInput.dispatchEvent(new Event('change', { bubbles: true }));
                        } catch(e) {}
                    }
                }

                function checkCaptchaVisible(vsApp) {
                    const root = vsApp.shadowRoot || vsApp;
                    const captchaEl = root.querySelector('cloud-demo-captcha') 
                        || document.querySelector('cloud-demo-captcha') 
                        || document.querySelector('iframe[src*="recaptcha"]');
                    
                    if (captchaEl) {
                        captchaFound = true;
                        const msg = document.getElementById('visiglot-msg');
                        if (msg && !isSolved) {
                            msg.textContent = 'Rozwiąż test reCAPTCHA poniżej...';
                            msg.style.color = '#38bdf8';
                        }
                    }
                }

                if (document.readyState === 'loading') {
                    document.addEventListener('DOMContentLoaded', doInject);
                } else {
                    doInject();
                }

                // Nasłuchuj zdarzenia rozwiązania
                window.addEventListener('cloud-demo-captcha-solved', (ev) => {
                    notifySolved(ev && ev.detail ? ev.detail.token : '');
                }, true);

                // Cykliczny skaner tokenu (sprawdza shadowRoot, document i grecaptcha)
                setInterval(() => {
                    if (isSolved) return;
                    try {
                        const vsApp = document.querySelector('vs-app');
                        const root = vsApp && vsApp.shadowRoot ? vsApp.shadowRoot : document;
                        const captcha = root.querySelector('cloud-demo-captcha');
                        const cRoot = captcha && captcha.shadowRoot ? captcha.shadowRoot : root;

                        const tokenEl = cRoot.querySelector('input[name="g-recaptcha-response"], textarea[name="g-recaptcha-response"], #g-recaptcha-response')
                            || document.querySelector('input[name="g-recaptcha-response"], textarea[name="g-recaptcha-response"], #g-recaptcha-response');
                        if (tokenEl && tokenEl.value && tokenEl.value.length > 20) {
                            notifySolved(tokenEl.value);
                            return;
                        }

                        if (typeof grecaptcha !== 'undefined' && grecaptcha.getResponse) {
                            const resp = grecaptcha.getResponse();
                            if (resp && resp.length > 20) {
                                notifySolved(resp);
                                return;
                            }
                        }
                    } catch(e) {}
                }, 300);
            }

            // =========================================================================
            // TRYB B: DOKUMENTACJA GOOGLE CLOUD (cloud.google.com/vision/docs/drag-and-drop)
            // =========================================================================
            function setupDocsPage() {
                console.log('[Visiglot reCAPTCHA] Uruchamianie trybu izolacji dla strony Google Docs...');

                const topCss = `
                    html, body {
                        margin: 0 !important;
                        padding: 0 !important;
                        width: 100vw !important;
                        height: 100vh !important;
                        overflow: hidden !important;
                        background: #191918 !important;
                        color: #e0e0e0 !important;
                        font-family: system-ui, -apple-system, sans-serif !important;
                    }
                    header, nav, footer,
                    devsite-header, devsite-footer, devsite-book-nav, devsite-toc, devsite-feedback,
                    devsite-content-footer, devsite-hats-survey, .devsite-nav, .devsite-banner,
                    .devsite-top-section, .devsite-collapsible-section, .devsite-doc-set-nav,
                    .devsite-utility-footer, aside, .note, .special, ul, ol, h1, h2, h3, h4,
                    #try-it-for-yourself {
                        display: none !important;
                    }
                    cloudx-demo {
                        position: fixed !important;
                        top: 34px !important;
                        left: 0 !important;
                        width: 100vw !important;
                        height: calc(100vh - 34px) !important;
                        z-index: 2147483640 !important;
                        background: #191918 !important;
                        margin: 0 !important;
                        padding: 0 !important;
                        display: flex !important;
                        align-items: center !important;
                        justify-content: center !important;
                    }
                    cloudx-demo iframe {
                        width: 100vw !important;
                        height: calc(100vh - 34px) !important;
                        border: none !important;
                        margin: 0 !important;
                        padding: 0 !important;
                        background: #191918 !important;
                    }
                `;

                const topTimer = setInterval(() => {
                    safeAddStyle('visiglot-top-style', topCss);

                    if (window === window.top && document.body && !document.getElementById('visiglot-status-bar')) {
                        const bar = document.createElement('div');
                        bar.id = 'visiglot-status-bar';
                        bar.style.cssText = 'position:fixed;top:0;left:0;right:0;height:34px;background:#1e1e1e;color:#a8c7fa;font-family:system-ui,-apple-system,sans-serif;font-size:12px;display:flex;align-items:center;justify-content:space-between;padding:0 12px;z-index:2147483647;border-bottom:1px solid #333;box-sizing:border-box;';
                        bar.innerHTML = '<span style="display:flex;align-items:center;gap:6px;"><span>🛡️</span><b style="color:#e2e8f0;">Visiglot reCAPTCHA</b><span style="color:#666;">•</span><span id="visiglot-msg" style="color:#94a3b8;">Ładowanie modułu Vision...</span></span><button id="visiglot-refresh" style="background:#2d3748;color:#e2e8f0;border:1px solid #4a5568;padding:2px 8px;border-radius:4px;cursor:pointer;font-size:11px;">Odśwież</button>';
                        document.body.prepend(bar);

                        const refBtn = document.getElementById('visiglot-refresh');
                        if (refBtn) {
                            refBtn.onclick = () => window.location.reload();
                        }
                    }

                    const demo = document.querySelector('cloudx-demo');
                    if (demo && document.body) {
                        if (demo.parentElement !== document.body) {
                            document.body.prepend(demo);
                        }
                        for (const child of Array.from(document.body.children)) {
                            if (child !== demo && child.id !== 'visiglot-status-bar') {
                                child.style.setProperty('display', 'none', 'important');
                            }
                        }
                        const msg = document.getElementById('visiglot-msg');
                        if (msg && !isSolved) {
                            msg.textContent = 'Rozwiąż test reCAPTCHA poniżej...';
                        }
                    }
                }, 50);

                window.addEventListener('message', (ev) => {
                    if (ev.data && (ev.data.type === 'VISIGLOT_CAPTCHA_SOLVED' || ev.data === 'recaptcha-solved')) {
                        notifySolved(ev.data.token || '');
                    }
                });
            }

            // Automatyczne dopasowanie trybu do bieżącej strony
            if (window.location.href.includes('vision.min.html') || !!document.querySelector('vs-app')) {
                setupStandaloneDemo();
            } else if (window.top !== window) {
                setupStandaloneDemo();
            } else {
                setupDocsPage();
            }
        })();
    "##;

    let captcha_data_dir = app
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("visiglot"))
        .join("captcha_webview");
    let _ = std::fs::create_dir_all(&captcha_data_dir);

    let win_label = "google_captcha_resolver";
    let window_result = WebviewWindowBuilder::new(&app, win_label, url.clone())
        .title("🛡️ Weryfikacja Google reCAPTCHA (Vision)")
        .inner_size(460.0, 560.0)
        .min_inner_size(360.0, 400.0)
        .resizable(true)
        .always_on_top(true)
        .center()
        .additional_browser_args("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --no-proxy-server")
        .data_directory(captcha_data_dir.clone())
        .initialization_script(init_script)
        .build();

    let final_res = match window_result {
        Ok(win) => Ok(win),
        Err(e) => {
            log::warn!("[CaptchaResolver] Pierwsza próba utworzenia okna nie powiodła się ({}). Próba z unikalnym identyfikatorem...", e);
            let alt_label = format!("google_captcha_resolver_{}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(1));
            WebviewWindowBuilder::new(&app, &alt_label, url)
                .title("🛡️ Weryfikacja Google reCAPTCHA (Vision)")
                .inner_size(460.0, 560.0)
                .min_inner_size(360.0, 400.0)
                .resizable(true)
                .always_on_top(true)
                .center()
                .additional_browser_args("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --no-proxy-server")
                .data_directory(captcha_data_dir)
                .initialization_script(init_script)
                .build()
        }
    };

    match final_res {
        Ok(win) => {
            log::info!("[CaptchaResolver] Okno weryfikacji reCAPTCHA zostało pomyślnie utworzone.");
            spawn_captcha_monitor(win, app);
            Ok(())
        }
        Err(e) => {
            let err_msg = format!("Błąd otwarcia okna weryfikacji reCAPTCHA: {}", e);
            log::error!("[CaptchaResolver] {}", err_msg);
            Err(err_msg)
        }
    }
}

fn spawn_captcha_monitor(win: tauri::WebviewWindow, app: tauri::AppHandle) {
    use tauri::Emitter;
    tokio::spawn(async move {
        for _ in 0..600 {
            tokio::time::sleep(tokio::time::Duration::from_millis(300)).await;
            let title = match win.title() {
                Ok(t) => t,
                Err(_) => break, // Okno zostało zamknięte przez użytkownika
            };
            let url_hash = win.url().ok().and_then(|u| u.fragment().map(|f| f.to_string()));
            let token_opt = if let Some(token) = title.strip_prefix("VISIGLOT_SOLVED:") {
                Some(token.to_string())
            } else if let Some(hash) = &url_hash {
                hash.strip_prefix("visiglot_solved=").map(|t| t.to_string())
            } else {
                None
            };

            if let Some(token) = token_opt {
                log::info!("[CaptchaResolver] Wykryto rozwiązanie reCAPTCHA! Token: {}...", &token[..token.len().min(15)]);
                crate::ocr::dynamic::set_captcha_token(&token);
                let _ = app.emit("google-captcha-solved", serde_json::json!({
                    "solved": true,
                    "token": token
                }));
                let _ = win.set_title("🛡️ Sukces! Zamykanie...");
                tokio::time::sleep(tokio::time::Duration::from_millis(400)).await;
                let _ = win.destroy();
                break;
            }
        }
    });
}

#[tauri::command]
pub async fn close_google_captcha_resolver(app: tauri::AppHandle) -> Result<(), String> {
    use tauri::Manager;
    log::info!("[CaptchaResolver] Zamykanie okna resolvera reCAPTCHA");
    for (label, window) in app.webview_windows() {
        if label.starts_with("google_captcha_resolver") {
            let _ = window.destroy();
        }
    }
    Ok(())
}

#[tauri::command]
pub fn check_ocr_engines_availability(
    settings: State<'_, Arc<SettingsManager>>,
) -> Result<std::collections::HashMap<String, bool>, String> {
    let current_settings = settings.get();
    let mut map = std::collections::HashMap::new();
    let ids = [
        "windows_ocr",
        "google_free",
        "tesseract",
        "rapid_ocr",
        "baidu",
        "capture2text",
    ];
    for id in ids {
        if let Some((_, provider)) = OcrEngineManager::build_provider(id, &current_settings.ocr) {
            map.insert(id.to_string(), provider.is_available());
        } else {
            map.insert(id.to_string(), false);
        }
    }
    for dyn_p in list_dyn_ocr() {
        map.insert(dyn_p.id, dyn_p.enabled);
    }
    Ok(map)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::OcrSettings;

    #[tokio::test]
    async fn test_process_captured_region_ocr_multi_resolution() {
        let dummy_png = [
            0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48,
            0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00,
            0x00, 0x1F, 0x15, 0xC4, 0x89, 0x00, 0x00, 0x00, 0x0A, 0x49, 0x44, 0x41, 0x54, 0x78,
            0x9C, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00,
            0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
        ];

        let mut settings = OcrSettings::default();
        settings.is_multi_engine = false;
        settings.selected_multi_engines = vec![];

        // 1. Explicit multi_engines passed via argument overrides settings.is_multi_engine
        let res = process_captured_region_ocr(
            &dummy_png,
            "en",
            None,
            Some(vec!["non_existent_engine".to_string()]),
            &settings,
        )
        .await;
        assert!(res.is_ok());
        let payload = res.unwrap();
        assert!(payload.multi_results.is_some());
        assert!(payload.image_base64.is_some());

        // 2. Settings multi_engine used when no explicit engine passed
        settings.is_multi_engine = true;
        settings.selected_multi_engines = vec!["non_existent_engine_2".to_string()];
        let res2 = process_captured_region_ocr(&dummy_png, "en", None, None, &settings).await;
        assert!(res2.is_ok());
        let payload2 = res2.unwrap();
        assert!(payload2.multi_results.is_some());
    }

    #[test]
    fn test_normalize_bounds() {
        let b1 = normalize_bounds(10, 20, 110, 220);
        assert_eq!(b1.x, 10);
        assert_eq!(b1.y, 20);
        assert_eq!(b1.width, 100);
        assert_eq!(b1.height, 200);

        let b2 = normalize_bounds(110, 220, 10, 20);
        assert_eq!(b2.x, 10);
        assert_eq!(b2.y, 20);
        assert_eq!(b2.width, 100);
        assert_eq!(b2.height, 200);

        let b3 = normalize_bounds(50, 50, 50, 50);
        assert_eq!(b3.x, 50);
        assert_eq!(b3.y, 50);
        assert_eq!(b3.width, 0);
        assert_eq!(b3.height, 0);
    }

    #[test]
    fn test_save_ocr_area_if_enabled() {
        let temp_dir = std::env::temp_dir().join(format!("visiglot_test_ocr_{}", uuid::Uuid::new_v4()));
        let _ = std::fs::create_dir_all(&temp_dir);
        let mgr = SettingsManager::new(temp_dir.clone());

        // When mode is "off", saving area should be ignored
        let _ = mgr.update(|s| {
            s.ocr.last_ocr_area_mode = "off".to_string();
            s.ocr.last_ocr_x = 0;
            s.ocr.last_ocr_y = 0;
            s.ocr.last_ocr_x2 = 0;
            s.ocr.last_ocr_y2 = 0;
        });
        save_ocr_area_if_enabled(&mgr, 10, 20, 30, 40);
        let current = mgr.get();
        assert_eq!(current.ocr.last_ocr_area_mode, "off");
        assert_eq!(current.ocr.last_ocr_x, 0);

        // When mode is "on", saving area should update coords and transition mode to "saved"
        let _ = mgr.update(|s| {
            s.ocr.last_ocr_area_mode = "on".to_string();
        });
        save_ocr_area_if_enabled(&mgr, 15, 25, 35, 45);
        let updated = mgr.get();
        assert_eq!(updated.ocr.last_ocr_area_mode, "saved");
        assert_eq!(updated.ocr.last_ocr_x, 15);
        assert_eq!(updated.ocr.last_ocr_y, 25);
        assert_eq!(updated.ocr.last_ocr_x2, 35);
        assert_eq!(updated.ocr.last_ocr_y2, 45);

        let _ = std::fs::remove_dir_all(&temp_dir);
    }
}
