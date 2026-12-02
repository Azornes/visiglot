use crate::ocr::trait_def::{OcrProvider, OcrStructuredResult};
use crate::plugins::{get_native_plugin_manager, run_native_plugin_task};
use abi_stable::std_types::RSlice;
use std::future::Future;
use std::pin::Pin;

pub struct NativePluginOcr {
    plugin_id: String,
    config_json: String,
}

fn has_one_ocr_available(config_json: &str) -> bool {
    #[derive(serde::Deserialize, Default)]
    struct OneOcrAvailCfg {
        #[serde(default, alias = "models_dir", alias = "models_path", alias = "model_dir")]
        one_ocr_models_dir: String,
        #[serde(default, alias = "dll_path")]
        one_ocr_dll_path: String,
        #[serde(default, alias = "model_path")]
        one_ocr_model_path: String,
    }

    let cfg = serde_json::from_str::<OneOcrAvailCfg>(config_json).unwrap_or_default();
    let local_data = dirs::data_local_dir();
    ocr_translator_sdk::detect_one_ocr_artifact(
        &cfg.one_ocr_dll_path,
        &cfg.one_ocr_model_path,
        &cfg.one_ocr_models_dir,
        local_data.as_deref(),
    )
    .is_some()
}

impl NativePluginOcr {
    pub fn new(plugin_id: impl Into<String>, config_json: impl Into<String>) -> Self {
        Self {
            plugin_id: plugin_id.into(),
            config_json: config_json.into(),
        }
    }

    fn build_runtime_config_json(config_json: &str, lang: &str) -> String {
        let trimmed_lang = lang.trim();
        if trimmed_lang.is_empty() {
            return config_json.to_string();
        }
        if let Ok(mut value) = serde_json::from_str::<serde_json::Value>(config_json)
            && let Some(obj) = value.as_object_mut()
        {
            obj.insert(
                "language".to_string(),
                serde_json::Value::String(trimmed_lang.to_string()),
            );
            return value.to_string();
        }
        serde_json::json!({ "language": trimmed_lang }).to_string()
    }

    async fn execute_raw_ocr(&self, image_bytes: &[u8], lang: &str) -> Result<String, String> {
        let plugin_id = self.plugin_id.clone();
        let config_json = Self::build_runtime_config_json(&self.config_json, lang);
        let bytes_owned = image_bytes.to_vec();

        run_native_plugin_task(
            plugin_id,
            config_json,
            "Nie znaleziono wtyczki OCR",
            "Błąd zadania wtyczki OCR",
            |mgr, id| mgr.create_ocr(id),
            |engine, cfg| engine.init(cfg),
            move |engine| {
                let img = image::load_from_memory(&bytes_owned)
                    .map_err(|e| format!("Błąd dekodowania obrazu na potrzeby OCR: {}", e))?;
                let rgba = img.to_rgba8();
                let width = rgba.width();
                let height = rgba.height();
                let raw_bytes = rgba.into_raw();
                Ok(engine.recognize(RSlice::from_slice(&raw_bytes), width, height))
            },
        )
        .await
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
                serde_json::from_str::<TessCfg>(&self.config_json)
                    .ok()
                    .and_then(|cfg| crate::ocr::tool_detection::detect_tesseract_exe_from_config(&cfg.tesseract_exe_path))
                    .is_some()
            }
            "capture2text_ocr" | "capture2text" => {
                #[derive(serde::Deserialize)]
                struct C2tCfg {
                    #[serde(default)]
                    capture2text_exe_path: String,
                }
                serde_json::from_str::<C2tCfg>(&self.config_json)
                    .ok()
                    .and_then(|cfg| crate::ocr::tool_detection::detect_capture2text_exe_from_config(&cfg.capture2text_exe_path))
                    .is_some()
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
                    crate::commands::model_commands::has_ppocrv6_det_in_config(
                        &cfg.pp_ocrv6_models_dir,
                        &cfg.pp_ocrv6_tier,
                    )
                } else {
                    true
                }
            }
            "one_ocr" => has_one_ocr_available(&self.config_json),
            _ => true,
        }
    }

    fn recognize<'a>(
        &'a self,
        image_bytes: &'a [u8],
        lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<String, String>> + Send + 'a>> {
        Box::pin(async move {
            let raw = self.execute_raw_ocr(image_bytes, lang).await?;
            Ok(crate::ocr::color_analysis::extract_ocr_text(&raw))
        })
    }

    fn recognize_structured<'a>(
        &'a self,
        image_bytes: &'a [u8],
        lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<OcrStructuredResult, String>> + Send + 'a>> {
        Box::pin(async move {
            let raw = self.execute_raw_ocr(image_bytes, lang).await?;
            Ok(crate::ocr::color_analysis::parse_and_enrich_structured_result(&raw, image_bytes))
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_build_runtime_config_json_injects_language() {
        let merged = NativePluginOcr::build_runtime_config_json(
            r#"{"tesseract_exe_path":"C:\\tess.exe"}"#,
            "pl",
        );
        let parsed: serde_json::Value = serde_json::from_str(&merged).unwrap();
        assert_eq!(parsed["tesseract_exe_path"], "C:\\tess.exe");
        assert_eq!(parsed["language"], "pl");

        let unchanged = NativePluginOcr::build_runtime_config_json(r#"{"a":1}"#, "   ");
        assert_eq!(unchanged, r#"{"a":1}"#);
    }

    #[test]
    fn test_native_plugin_ocr_is_available_respects_configured_paths() {
        let mgr = get_native_plugin_manager();
        let _ = mgr.reload();

        let tmp_dir = std::env::temp_dir().join(format!("visiglot_native_ocr_avail_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp_dir).unwrap();

        if mgr.has_ocr("tesseract_ocr") {
            let fake_tess = tmp_dir.join("tesseract.exe");
            std::fs::write(&fake_tess, b"MZ").unwrap();
            let cfg = serde_json::json!({ "tesseract_exe_path": fake_tess.to_string_lossy() }).to_string();
            let ocr = NativePluginOcr::new("tesseract_ocr", cfg);
            assert!(ocr.is_available());
        }

        if mgr.has_ocr("capture2text_ocr") {
            let fake_c2t = tmp_dir.join("Capture2Text_CLI.exe");
            std::fs::write(&fake_c2t, b"MZ").unwrap();
            let cfg = serde_json::json!({ "capture2text_exe_path": fake_c2t.to_string_lossy() }).to_string();
            let ocr = NativePluginOcr::new("capture2text_ocr", cfg);
            assert!(ocr.is_available());
        }

        if mgr.has_ocr("pp_ocrv6") {
            let pp_dir = tmp_dir.join("pp_ocrv6");
            std::fs::create_dir_all(&pp_dir).unwrap();
            std::fs::write(pp_dir.join("PP-OCRv6_det_medium.onnx"), b"onnx").unwrap();
            let cfg = serde_json::json!({
                "pp_ocrv6_tier": "base",
                "pp_ocrv6_models_dir": pp_dir.to_string_lossy(),
            })
            .to_string();
            let ocr = NativePluginOcr::new("pp_ocrv6", cfg);
            assert!(ocr.is_available());
        }

        let _ = std::fs::remove_dir_all(&tmp_dir);
    }

    #[test]
    fn test_has_one_ocr_available_with_configured_paths_and_models_dir() {
        let tmp_dir = std::env::temp_dir().join(format!(
            "visiglot_one_ocr_avail_{}",
            uuid::Uuid::new_v4()
        ));
        let snip_dir = tmp_dir.join("SnippingTool");
        std::fs::create_dir_all(&snip_dir).unwrap();
        let dll = snip_dir.join("oneocr.dll");
        let model = snip_dir.join("oneocr.onemodel");
        std::fs::write(&dll, b"MZ").unwrap();
        std::fs::write(&model, b"MODEL").unwrap();

        let cfg_dir = serde_json::json!({
            "one_ocr_models_dir": tmp_dir.to_string_lossy()
        })
        .to_string();
        assert!(has_one_ocr_available(&cfg_dir));

        let cfg_alias = serde_json::json!({
            "models_dir": tmp_dir.to_string_lossy()
        })
        .to_string();
        assert!(has_one_ocr_available(&cfg_alias));

        let cfg_explicit = serde_json::json!({
            "one_ocr_dll_path": dll.to_string_lossy(),
            "one_ocr_model_path": model.to_string_lossy()
        })
        .to_string();
        assert!(has_one_ocr_available(&cfg_explicit));

        let _ = std::fs::remove_dir_all(&tmp_dir);
    }
}
