use crate::config::SettingsManager;
use crate::ocr::dynamic::{
    get_dynamic_ocr_engines as list_dyn_ocr, reload_dynamic_ocr_engines as reload_dyn_ocr,
    toggle_dynamic_ocr_engine as toggle_dyn_ocr, DynamicOcrInfo,
};
use crate::ocr::OcrEngineManager;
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
    let recognized_text = OcrEngineManager::run_ocr(&settings.ocr, &bytes, &lang).await?;
    let image_base64 = base64::engine::general_purpose::STANDARD.encode(&bytes);

    Ok(Some(OcrResultPayload {
        recognized_text,
        image_base64: Some(image_base64),
    }))
}

#[tauri::command]
pub async fn capture_and_ocr(
    x1: i32,
    y1: i32,
    x2: i32,
    y2: i32,
    lang: String,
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

    let recognized_text = OcrEngineManager::run_ocr(&settings.ocr, &bytes, &lang).await?;
    let image_base64 = base64::engine::general_purpose::STANDARD.encode(&bytes);

    Ok(OcrResultPayload {
        recognized_text,
        image_base64: Some(image_base64),
    })
}

#[tauri::command]
pub async fn ocr_last_saved_area(
    lang: String,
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
    let recognized_text = OcrEngineManager::run_ocr(&settings.ocr, &bytes, &lang).await?;
    let image_base64 = base64::engine::general_purpose::STANDARD.encode(&bytes);

    Ok(OcrResultPayload {
        recognized_text,
        image_base64: Some(image_base64),
    })
}

#[tauri::command]
pub async fn ocr_image_base64(
    image_base64: String,
    lang: String,
    settings_state: State<'_, Arc<SettingsManager>>,
) -> Result<String, String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(&image_base64)
        .map_err(|e| format!("Invalid base64 image: {}", e))?;

    let settings = settings_state.get();
    OcrEngineManager::run_ocr(&settings.ocr, &bytes, &lang).await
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
