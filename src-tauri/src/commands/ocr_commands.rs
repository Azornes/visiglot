use crate::config::SettingsManager;
use crate::ocr::dynamic::{
    get_dynamic_ocr_engines as list_dyn_ocr, reload_dynamic_ocr_engines as reload_dyn_ocr,
    toggle_dynamic_ocr_engine as toggle_dyn_ocr, DynamicOcrInfo,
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

async fn process_captured_region_ocr(
    bytes: &[u8],
    lang: &str,
    engine: Option<String>,
    multi_engines: Option<Vec<String>>,
    settings: &crate::config::OcrSettings,
) -> Result<OcrResultPayload, String> {
    let image_base64 = base64::engine::general_purpose::STANDARD.encode(bytes);

    if let Some(engines) = multi_engines.filter(|e| !e.is_empty()) {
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
        let lines = if engines.iter().any(|e| e == "windows_ocr" || e == "windows") {
            let win_provider = crate::ocr::WindowsOcr::new();
            win_provider.recognize_structured(bytes, lang).await.ok().and_then(|s| {
                if s.lines.is_empty() { None } else { Some(s.lines) }
            })
        } else {
            None
        };
        return Ok(OcrResultPayload {
            recognized_text: first_success,
            image_base64: Some(image_base64),
            bounds: None,
            lines,
            color_profile,
            multi_results: Some(multi_results),
        });
    }

    if let Some((_name, provider)) = engine.as_deref().and_then(|id| OcrEngineManager::build_provider(id, settings)) {
        let mut structured = provider.recognize_structured(bytes, lang).await?;
        crate::ocr::color_analysis::enrich_lines_with_style(bytes, &mut structured.lines);
        return Ok(OcrResultPayload {
            recognized_text: structured.text,
            image_base64: Some(image_base64),
            bounds: None,
            lines: if structured.lines.is_empty() { None } else { Some(structured.lines) },
            color_profile: structured.color_profile,
            multi_results: None,
        });
    }

    if settings.is_multi_engine && !settings.selected_multi_engines.is_empty() {
        let multi_results =
            OcrEngineManager::run_ocr_multi(&settings.selected_multi_engines, settings, bytes, lang)
                .await;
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
        let lines = if settings.selected_multi_engines.iter().any(|e| e == "windows_ocr" || e == "windows") {
            let win_provider = crate::ocr::WindowsOcr::new();
            win_provider.recognize_structured(bytes, lang).await.ok().and_then(|s| {
                if s.lines.is_empty() { None } else { Some(s.lines) }
            })
        } else {
            None
        };
        return Ok(OcrResultPayload {
            recognized_text: first_success,
            image_base64: Some(image_base64),
            bounds: None,
            lines,
            color_profile,
            multi_results: Some(multi_results),
        });
    }

    if !settings.active_engine.is_empty() {
        if let Some((_name, provider)) =
            OcrEngineManager::build_provider(&settings.active_engine, settings)
        {
            let mut structured = provider.recognize_structured(bytes, lang).await?;
            crate::ocr::color_analysis::enrich_lines_with_style(bytes, &mut structured.lines);
            return Ok(OcrResultPayload {
                recognized_text: structured.text,
                image_base64: Some(image_base64),
                bounds: None,
                lines: if structured.lines.is_empty() { None } else { Some(structured.lines) },
                color_profile: structured.color_profile,
                multi_results: None,
            });
        }
    }

    let recognized_text = OcrEngineManager::run_ocr(settings, bytes, lang).await?;
    let color_profile = crate::ocr::color_analysis::analyze_image_colors(bytes);
    Ok(OcrResultPayload {
        recognized_text,
        image_base64: Some(image_base64),
        bounds: None,
        lines: None,
        color_profile,
        multi_results: None,
    })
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

    let settings = settings_state.get();

    // If "on", save this area for future reuse
    if settings.ocr.last_ocr_area_mode == "on" {
        let _ = settings_state.update(|s| {
            s.ocr.last_ocr_x = x1;
            s.ocr.last_ocr_y = y1;
            s.ocr.last_ocr_x2 = x2;
            s.ocr.last_ocr_y2 = y2;
            s.ocr.last_ocr_area_mode = "saved".to_string();
        });
    }

    let bytes = capture_region(x1, y1, x2, y2)?;
    let mut payload = process_captured_region_ocr(&bytes, &lang, engine, multi_engines, &settings.ocr).await?;
    payload.bounds = Some(bounds);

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
    let bytes = capture_region(x1, y1, x2, y2)?;
    let settings = settings_state.get();

    // If "on", save this area for future reuse
    if settings.ocr.last_ocr_area_mode == "on" {
        let _ = settings_state.update(|s| {
            s.ocr.last_ocr_x = x1;
            s.ocr.last_ocr_y = y1;
            s.ocr.last_ocr_x2 = x2;
            s.ocr.last_ocr_y2 = y2;
            s.ocr.last_ocr_area_mode = "saved".to_string();
        });
    }

    let mut payload = process_captured_region_ocr(&bytes, &lang, engine, multi_engines, &settings.ocr).await?;
    payload.bounds = Some(ScreenBounds {
        x: x1.min(x2),
        y: y1.min(y2),
        width: (x2 - x1).abs(),
        height: (y2 - y1).abs(),
    });
    Ok(payload)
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

    let bytes = capture_region(x1, y1, x2, y2)?;
    let mut payload = process_captured_region_ocr(&bytes, &lang, engine, multi_engines, &settings.ocr).await?;
    payload.bounds = Some(ScreenBounds {
        x: x1.min(x2),
        y: y1.min(y2),
        width: (x2 - x1).abs(),
        height: (y2 - y1).abs(),
    });
    Ok(payload)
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
    if let Some((_name, provider)) =
        engine.as_deref().and_then(|id| OcrEngineManager::build_provider(id, &settings.ocr))
    {
        return provider.recognize(&bytes, &lang).await;
    }
    OcrEngineManager::run_ocr(&settings.ocr, &bytes, &lang).await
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
pub fn get_dynamic_ocr_engines() -> Vec<DynamicOcrInfo> {
    list_dyn_ocr()
}

#[tauri::command]
pub fn reload_dynamic_ocr_engines() -> Result<Vec<DynamicOcrInfo>, String> {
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

    // If window already open, bring to front
    if let Some(existing) = app.get_webview_window("google_captcha_resolver") {
        let _ = existing.show();
        let _ = existing.unminimize();
        let _ = existing.set_focus();
        return Ok(());
    }

    let url_str = if mode.as_deref() == Some("local") {
        let local_path = r"D:\Programowanie\Projekty\Python\HelpApps\ocrTranslator3\GoogleFreeVision\1.html";
        if std::path::Path::new(local_path).exists() {
            format!("file:///{}", local_path.replace('\\', "/"))
        } else {
            "https://docs.cloud.google.com/vision/docs/drag-and-drop".to_string()
        }
    } else {
        "https://docs.cloud.google.com/vision/docs/drag-and-drop".to_string()
    };

    let parsed_url = tauri::Url::parse(&url_str)
        .map_err(|e| format!("Invalid URL: {}", e))?;
    let url = tauri::WebviewUrl::External(parsed_url);

    let init_script = r#"
        window.addEventListener('DOMContentLoaded', () => {
            const style = document.createElement('style');
            style.id = 'ocr-compact-style';
            style.innerHTML = `
                header, nav, footer, devsite-header, devsite-footer, devsite-book-nav,
                .devsite-nav, .devsite-banner, .devsite-top-section, .devsite-collapsible-section,
                article > h1, article > p:not(:has(cloudx-demo)), .devsite-feedback,
                devsite-content-footer, .devsite-toc {
                    display: none !important;
                }
                body, html {
                    background: #191918 !important;
                    color: #e0e0e0 !important;
                    margin: 0 !important;
                    padding: 8px !important;
                    overflow: auto !important;
                }
                devsite-content, article, .devsite-article-body, main {
                    margin: 0 !important;
                    padding: 0 !important;
                    background: transparent !important;
                    width: 100% !important;
                }
                cloudx-demo {
                    display: block !important;
                    margin: 0 auto !important;
                }
            `;
            document.head.appendChild(style);

            // Periodically check if reCAPTCHA was solved
            setInterval(() => {
                try {
                    let hasToken = false;
                    const tokenInputs = document.querySelectorAll('input[name="g-recaptcha-response"], #g-recaptcha-response, input[id*="recaptcha"]');
                    for (const inp of tokenInputs) {
                        if (inp.value && inp.value.length > 20) {
                            hasToken = true;
                            break;
                        }
                    }
                    if (!hasToken && typeof grecaptcha !== 'undefined' && grecaptcha.getResponse) {
                        const resp = grecaptcha.getResponse();
                        if (resp && resp.length > 20) {
                            hasToken = true;
                        }
                    }
                    if (hasToken && window.__TAURI__ && window.__TAURI__.event) {
                        window.__TAURI__.event.emit('google-captcha-solved', { solved: true });
                    }
                } catch(e) {}
            }, 1000);
        });
    "#;

    WebviewWindowBuilder::new(&app, "google_captcha_resolver", url)
        .title("🛡️ Weryfikacja Google reCAPTCHA (Vision)")
        .inner_size(440.0, 580.0)
        .min_inner_size(360.0, 380.0)
        .resizable(true)
        .always_on_top(true)
        .center()
        .initialization_script(init_script)
        .build()
        .map_err(|e| format!("Błąd otwarcia okna weryfikacji: {}", e))?;

    Ok(())
}

#[tauri::command]
pub async fn close_google_captcha_resolver(app: tauri::AppHandle) -> Result<(), String> {
    use tauri::Manager;
    if let Some(existing) = app.get_webview_window("google_captcha_resolver") {
        let _ = existing.close();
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
