use crate::ocr::trait_def::{OcrProvider, OcrStructuredResult};
use crate::plugins::get_native_plugin_manager;
use abi_stable::std_types::{RResult, RSlice, RStr};
use std::future::Future;
use std::pin::Pin;

pub struct NativePluginOcr {
    plugin_id: String,
    config_json: String,
}

impl NativePluginOcr {
    pub fn new(plugin_id: impl Into<String>, config_json: impl Into<String>) -> Self {
        Self {
            plugin_id: plugin_id.into(),
            config_json: config_json.into(),
        }
    }

    async fn execute_raw_ocr(&self, image_bytes: &[u8]) -> Result<String, String> {
        let plugin_id = self.plugin_id.clone();
        let config_json = self.config_json.clone();
        let bytes_owned = image_bytes.to_vec();

        tokio::task::spawn_blocking(move || {
            let mgr = get_native_plugin_manager();
            let mut engine = mgr
                .create_ocr(&plugin_id)
                .ok_or_else(|| format!("Nie znaleziono wtyczki OCR '{}'", plugin_id))?;

            // Inicjalizacja konfiguracją JSON
            let _ = engine.init(RStr::from(config_json.as_str()));

            // Dekodowanie obrazu do surowych pikseli RGBA8
            let img = image::load_from_memory(&bytes_owned)
                .map_err(|e| format!("Błąd dekodowania obrazu na potrzeby OCR: {}", e))?;
            let rgba = img.to_rgba8();
            let width = rgba.width();
            let height = rgba.height();
            let raw_bytes = rgba.into_raw();

            // Wywołanie natywnego silnika wtyczki z zerowym narzutem
            match engine.recognize(RSlice::from_slice(&raw_bytes), width, height) {
                RResult::ROk(result) => Ok(result.into_string()),
                RResult::RErr(err) => Err(err.to_string()),
            }
        })
        .await
        .map_err(|e| format!("Błąd zadania wtyczki OCR: {}", e))?
    }
}

impl OcrProvider for NativePluginOcr {
    fn name(&self) -> &str {
        &self.plugin_id
    }

    fn is_available(&self) -> bool {
        get_native_plugin_manager().has_ocr(&self.plugin_id)
    }

    fn recognize<'a>(
        &'a self,
        image_bytes: &'a [u8],
        _lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<String, String>> + Send + 'a>> {
        Box::pin(async move {
            let raw = self.execute_raw_ocr(image_bytes).await?;
            if let Ok(structured) = serde_json::from_str::<OcrStructuredResult>(&raw) {
                Ok(structured.text)
            } else {
                Ok(raw)
            }
        })
    }

    fn recognize_structured<'a>(
        &'a self,
        image_bytes: &'a [u8],
        _lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<OcrStructuredResult, String>> + Send + 'a>> {
        Box::pin(async move {
            let raw = self.execute_raw_ocr(image_bytes).await?;
            let mut structured = if let Ok(s) = serde_json::from_str::<OcrStructuredResult>(&raw) {
                s
            } else {
                OcrStructuredResult {
                    text: raw,
                    lines: Vec::new(),
                    color_profile: None,
                }
            };

            if structured.color_profile.is_none() {
                structured.color_profile = crate::ocr::color_analysis::analyze_image_colors(image_bytes);
            }
            crate::ocr::color_analysis::enrich_lines_with_style(image_bytes, &mut structured.lines);

            Ok(structured)
        })
    }
}
