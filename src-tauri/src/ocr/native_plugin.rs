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
        if !get_native_plugin_manager().has_ocr(&self.plugin_id) {
            return false;
        }

        match self.plugin_id.as_str() {
            "tesseract_ocr" | "tesseract" => {
                #[derive(serde::Deserialize)]
                struct TessCfg {
                    #[serde(default)]
                    tesseract_exe_path: String,
                }
                if let Ok(cfg) = serde_json::from_str::<TessCfg>(&self.config_json) {
                    let p = cfg.tesseract_exe_path.trim();
                    if !p.is_empty() && std::path::Path::new(p).is_file() {
                        true
                    } else {
                        let candidates = [
                            std::path::PathBuf::from(r"C:\Program Files\Tesseract-OCR\tesseract.exe"),
                            std::path::PathBuf::from(r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe"),
                            std::path::PathBuf::from("models/tesseract/tesseract.exe"),
                            std::path::PathBuf::from("src-tauri/models/tesseract/tesseract.exe"),
                            std::path::PathBuf::from("plugins_bin/tesseract/tesseract.exe"),
                        ];
                        candidates.iter().any(|c| c.is_file())
                            || dirs::data_local_dir().map(|d| {
                                d.join("Programs").join("Tesseract-OCR").join("tesseract.exe").is_file()
                                    || d.join("Tesseract-OCR").join("tesseract.exe").is_file()
                                    || d.join("visiglot").join("models").join("tesseract").join("tesseract.exe").is_file()
                            }).unwrap_or(false)
                            || std::env::var("PATH").map(|path_var| {
                                std::env::split_paths(&path_var).any(|dir| dir.join("tesseract.exe").is_file())
                            }).unwrap_or(false)
                    }
                } else {
                    false
                }
            }
            "capture2text_ocr" | "capture2text" => {
                #[derive(serde::Deserialize)]
                struct C2tCfg {
                    #[serde(default)]
                    capture2text_exe_path: String,
                }
                if let Ok(cfg) = serde_json::from_str::<C2tCfg>(&self.config_json) {
                    let p = cfg.capture2text_exe_path.trim();
                    if !p.is_empty() && std::path::Path::new(p).is_file() {
                        true
                    } else {
                        let candidates = [
                            std::path::PathBuf::from("src-tauri/models/capture2text/Capture2Text_CLI.exe"),
                            std::path::PathBuf::from("models/capture2text/Capture2Text_CLI.exe"),
                            std::path::PathBuf::from("plugins/capture2text/Capture2Text_CLI.exe"),
                            std::path::PathBuf::from(r"C:\Program Files\Capture2Text\Capture2Text_CLI.exe"),
                        ];
                        candidates.iter().any(|c| c.is_file())
                            || dirs::data_local_dir().map(|d| {
                                d.join("visiglot").join("models").join("capture2text").join("Capture2Text_CLI.exe").is_file()
                                    || d.join("Capture2Text").join("Capture2Text_CLI.exe").is_file()
                            }).unwrap_or(false)
                            || std::env::var("PATH").map(|path_var| {
                                std::env::split_paths(&path_var).any(|dir| dir.join("Capture2Text_CLI.exe").is_file())
                            }).unwrap_or(false)
                    }
                } else {
                    false
                }
            }
            "baidu_ocr" | "baidu" => {
                #[derive(serde::Deserialize)]
                struct BaiduCfg {
                    #[serde(default)]
                    baidu_api_key: String,
                    #[serde(default)]
                    baidu_secret_key: String,
                }
                if let Ok(cfg) = serde_json::from_str::<BaiduCfg>(&self.config_json) {
                    !cfg.baidu_api_key.trim().is_empty() && !cfg.baidu_secret_key.trim().is_empty()
                } else {
                    false
                }
            }
            "google_vision_ocr" | "google_vision" => {
                #[derive(serde::Deserialize)]
                struct GVisCfg {
                    #[serde(default)]
                    google_vision_creds_path: String,
                }
                if let Ok(cfg) = serde_json::from_str::<GVisCfg>(&self.config_json) {
                    !cfg.google_vision_creds_path.trim().is_empty()
                } else {
                    false
                }
            }
            "pp_ocrv6" => {
                #[derive(serde::Deserialize)]
                struct PpCfg {
                    #[serde(default)]
                    pp_ocrv6_tier: String,
                    #[serde(default)]
                    pp_ocrv6_models_dir: String,
                }
                if let Ok(cfg) = serde_json::from_str::<PpCfg>(&self.config_json) {
                    let tier = match cfg.pp_ocrv6_tier.trim().to_ascii_lowercase().as_str() {
                        "tiny" => "tiny",
                        "medium" | "base" => "medium",
                        _ => "small",
                    };
                    let det_name = format!("PP-OCRv6_det_{}.onnx", tier);
                    let det_alt = format!("ppocrv6_{}_det.onnx", tier);
                    let custom_dir = std::path::PathBuf::from(cfg.pp_ocrv6_models_dir.trim());
                    if !cfg.pp_ocrv6_models_dir.trim().is_empty()
                        && (custom_dir.join(&det_name).is_file() || custom_dir.join(&det_alt).is_file())
                    {
                        true
                    } else {
                        let candidate_dirs = [
                            std::path::PathBuf::from("models/pp_ocrv6"),
                            std::path::PathBuf::from("src-tauri/models/pp_ocrv6"),
                        ];
                        candidate_dirs.iter().any(|d| d.join(&det_name).is_file() || d.join(&det_alt).is_file())
                            || dirs::data_local_dir().map(|d| {
                                let p = d.join("visiglot").join("models").join("pp_ocrv6");
                                p.join(&det_name).is_file() || p.join(&det_alt).is_file()
                            }).unwrap_or(false)
                    }
                } else {
                    true
                }
            }
            _ => true,
        }
    }

    fn recognize<'a>(
        &'a self,
        image_bytes: &'a [u8],
        _lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<String, String>> + Send + 'a>> {
        Box::pin(async move {
            let raw = self.execute_raw_ocr(image_bytes).await?;
            Ok(crate::ocr::color_analysis::extract_ocr_text(&raw))
        })
    }

    fn recognize_structured<'a>(
        &'a self,
        image_bytes: &'a [u8],
        _lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<OcrStructuredResult, String>> + Send + 'a>> {
        Box::pin(async move {
            let raw = self.execute_raw_ocr(image_bytes).await?;
            Ok(crate::ocr::color_analysis::parse_and_enrich_structured_result(&raw, image_bytes))
        })
    }
}
