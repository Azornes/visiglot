pub mod baidu;
pub mod capture2text;
pub mod dynamic;
pub mod google_vision;
pub mod rapid_ocr;
pub mod tesseract;
pub mod trait_def;
pub mod windows_ocr;

pub use baidu::BaiduAipOcr;
pub use capture2text::Capture2TextOcr;
pub use dynamic::{DynamicOcrInfo, DynamicOcrManager, DynamicOcrProvider};
pub use google_vision::GoogleVisionOcr;
pub use rapid_ocr::RapidOcr;
pub use tesseract::TesseractOcr;
pub use trait_def::OcrProvider;
pub use windows_ocr::WindowsOcr;

use crate::config::OcrSettings;
use std::sync::Arc;

pub struct OcrEngineManager;

impl OcrEngineManager {
    pub async fn run_ocr(
        settings: &OcrSettings,
        image_bytes: &[u8],
        lang: &str,
    ) -> Result<String, String> {
        let mut providers: Vec<(&str, Box<dyn OcrProvider>)> = Vec::new();

        if settings.windows_local {
            providers.push(("Windows OCR", Box::new(WindowsOcr::new())));
        }
        if settings.google_free {
            if dynamic::get_manager().get_provider("google_vision_free").is_some() {
                providers.push((
                    "Google Vision Free (Wtyczka)",
                    Box::new(dynamic::DynamicOcrProvider::new("google_vision_free")),
                ));
            } else {
                providers.push(("Google Free", Box::new(GoogleVisionOcr::new_free())));
            }
        }
        if settings.tesseract {
            providers.push((
                "Tesseract",
                Box::new(TesseractOcr::new(settings.tesseract_exe_path.clone())),
            ));
        }
        if settings.rapid_ocr {
            providers.push(("RapidOCR", Box::new(RapidOcr::new())));
        }
        if settings.baidu {
            providers.push((
                "Baidu AIP",
                Box::new(BaiduAipOcr::new(
                    settings.baidu_app_id.clone(),
                    settings.baidu_api_key.clone(),
                    settings.baidu_secret_key.clone(),
                )),
            ));
        }
        if settings.capture2text {
            providers.push((
                "Capture2Text",
                Box::new(Capture2TextOcr::new(
                    settings.capture2text_exe_path.clone(),
                )),
            ));
        }
        if settings.google_api {
            providers.push((
                "Google Cloud Vision",
                Box::new(GoogleVisionOcr::new_api(
                    settings.google_vision_creds_path.clone(),
                )),
            ));
        }

        // Dodaj pozostałe włączone dynamiczne wtyczki OCR (np. OCR.space)
        for dyn_p in dynamic::get_dynamic_ocr_providers() {
            if dyn_p.manifest.id != "google_vision_free" && dyn_p.manifest.enabled {
                let leaked_name: &'static str =
                    Box::leak(dyn_p.manifest.name.clone().into_boxed_str());
                providers.push((
                    leaked_name,
                    Box::new(dynamic::DynamicOcrProvider::new(&dyn_p.manifest.id)),
                ));
            }
        }

        if providers.is_empty() {
            // Default to Windows Local or Google Free if none enabled
            providers.push(("Windows OCR", Box::new(WindowsOcr::new())));
        }

        if providers.len() == 1 {
            let (_, provider) = &providers[0];
            return provider.recognize(image_bytes, lang).await;
        }

        // Multiple engines enabled: run concurrently
        let mut tasks = Vec::new();
        let bytes_arc = Arc::new(image_bytes.to_vec());
        let lang_string = lang.to_string();

        for (name, provider) in providers {
            let bytes_clone = bytes_arc.clone();
            let lang_clone = lang_string.clone();
            tasks.push(async move {
                let res = provider.recognize(&bytes_clone, &lang_clone).await;
                (name, res)
            });
        }

        let results = futures_util::future::join_all(tasks).await;

        let mut output = String::new();
        for (name, res) in results {
            match res {
                Ok(text) => {
                    output.push_str(&format!("- {}:\n{}\n\n", name, text.trim()));
                }
                Err(err) => {
                    output.push_str(&format!("- {} (Błąd):\n{}\n\n", name, err.trim()));
                }
            }
        }

        Ok(output.trim().to_string())
    }
}
