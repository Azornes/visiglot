use crate::ocr::trait_def::{OcrProvider, OcrStructuredResult};
use crate::plugins::{get_native_plugin_manager, run_native_plugin_task};
use abi_stable::std_types::RSlice;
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
        crate::ocr::is_ocr_config_json_available(&self.plugin_id, &self.config_json)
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

        let tmp_dir = std::env::temp_dir().join(format!(
            "visiglot_native_ocr_avail_{}",
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(&tmp_dir).unwrap();

        if mgr.has_ocr("tesseract_ocr") {
            let fake_tess = tmp_dir.join("tesseract.exe");
            std::fs::write(&fake_tess, b"MZ").unwrap();
            let cfg = serde_json::json!({ "tesseract_exe_path": fake_tess.to_string_lossy() })
                .to_string();
            let ocr = NativePluginOcr::new("tesseract_ocr", cfg);
            assert!(ocr.is_available());
        }

        if mgr.has_ocr("capture2text_ocr") {
            let fake_c2t = tmp_dir.join("Capture2Text_CLI.exe");
            std::fs::write(&fake_c2t, b"MZ").unwrap();
            let cfg = serde_json::json!({ "capture2text_exe_path": fake_c2t.to_string_lossy() })
                .to_string();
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
        let tmp_dir =
            std::env::temp_dir().join(format!("visiglot_one_ocr_avail_{}", uuid::Uuid::new_v4()));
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
        assert!(crate::ocr::is_ocr_config_json_available(
            "one_ocr", &cfg_dir
        ));

        let cfg_alias = serde_json::json!({
            "models_dir": tmp_dir.to_string_lossy()
        })
        .to_string();
        assert!(crate::ocr::is_ocr_config_json_available(
            "one_ocr", &cfg_alias
        ));

        let cfg_explicit = serde_json::json!({
            "one_ocr_dll_path": dll.to_string_lossy(),
            "one_ocr_model_path": model.to_string_lossy()
        })
        .to_string();
        assert!(crate::ocr::is_ocr_config_json_available(
            "one_ocr",
            &cfg_explicit
        ));

        let _ = std::fs::remove_dir_all(&tmp_dir);
    }
}
