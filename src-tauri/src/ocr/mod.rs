pub mod baidu;
pub mod capture2text;
pub mod captcha_resolver;
pub mod cleaner;
pub mod cli_runner;
pub mod color_analysis;
pub mod dynamic;
pub mod google_vision;
pub mod layout_engine;
pub mod native_plugin;
pub mod rapid_ocr;
pub mod tesseract;
pub mod trait_def;
pub mod windows_ocr;

pub use baidu::BaiduAipOcr;
pub use capture2text::Capture2TextOcr;
pub use captcha_resolver::CaptchaResolverService;
pub use cleaner::clean_ocr_text;
pub use cli_runner::{format_cli_ocr_result, run_cli_command, TempImageFile};
pub use dynamic::{DynamicExtensionInfo, DynamicOcrManager, DynamicOcrProvider};
pub use google_vision::GoogleVisionOcr;
pub use native_plugin::NativePluginOcr;
pub use rapid_ocr::RapidOcr;
pub use tesseract::TesseractOcr;
pub use trait_def::{
    BlockKind, ColorSpan, DetectedLine, DetectedWord, HorizontalAlign, OcrProvider,
    OcrStructuredResult, OverflowAxis, Rect, TextColorProfile,
};
pub use windows_ocr::WindowsOcr;

use crate::config::OcrSettings;
use std::borrow::Cow;
use std::sync::Arc;

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct MultiOcrResult {
    pub engine: String,
    pub success: bool,
    pub text: String,
    pub error: Option<String>,
    pub duration_ms: u64,
}

/// Kanonizuje aliasy identyfikatorów silników OCR do standardowych nazw:
/// "windows_ocr", "google_free", "tesseract", "rapid_ocr", "baidu", "capture2text", "google_vision_ocr".
pub fn canonicalize_ocr_id(id: &str) -> Cow<'_, str> {
    let trimmed = id.trim();
    let lower = trimmed.to_ascii_lowercase();
    let clean = lower
        .strip_prefix("plugin:")
        .or_else(|| lower.strip_prefix("dynamic:"))
        .unwrap_or(&lower);

    match clean {
        "windows_ocr" | "windows_local" | "windows" => Cow::Borrowed("windows_ocr"),
        "google_free" | "google_vision_free" => Cow::Borrowed("google_free"),
        "tesseract" | "tesseract_ocr" => Cow::Borrowed("tesseract"),
        "rapid_ocr" | "rapid" => Cow::Borrowed("rapid_ocr"),
        "baidu" | "baidu_ocr" => Cow::Borrowed("baidu"),
        "capture2text" | "capture2text_ocr" => Cow::Borrowed("capture2text"),
        "google_api" | "google_vision" | "google_vision_ocr" => Cow::Borrowed("google_vision_ocr"),
        _ => {
            if clean == trimmed {
                Cow::Borrowed(trimmed)
            } else {
                Cow::Owned(clean.to_string())
            }
        }
    }
}

pub struct OcrEngineManager;

impl OcrEngineManager {
    pub fn build_provider(
        engine_id: &str,
        settings: &OcrSettings,
    ) -> Option<(String, Box<dyn OcrProvider>)> {
        let native_mgr = crate::plugins::get_native_plugin_manager();
        let config_json = serde_json::to_string(settings).unwrap_or_default();
        let canonical = canonicalize_ocr_id(engine_id);

        match canonical.as_ref() {
            "windows_ocr" => {
                Some(("Windows OCR".to_string(), Box::new(WindowsOcr::new())))
            }
            "google_free" => {
                Some((
                    "Google Vision Free".to_string(),
                    Box::new(dynamic::DynamicOcrProvider::new("google_vision_free")),
                ))
            }
            "tesseract" => {
                if native_mgr.has_ocr("tesseract_ocr") {
                    Some(("Tesseract (.dll)".to_string(), Box::new(NativePluginOcr::new("tesseract_ocr", &config_json))))
                } else {
                    Some((
                        "Tesseract".to_string(),
                        Box::new(TesseractOcr::new(settings.tesseract_exe_path.clone())),
                    ))
                }
            }
            "rapid_ocr" => {
                if native_mgr.has_ocr("rapid_ocr") {
                    Some(("RapidOCR (.dll)".to_string(), Box::new(NativePluginOcr::new("rapid_ocr", &config_json))))
                } else {
                    Some(("RapidOCR".to_string(), Box::new(RapidOcr::new())))
                }
            }
            "baidu" => {
                if native_mgr.has_ocr("baidu_ocr") {
                    Some(("Baidu AIP (.dll)".to_string(), Box::new(NativePluginOcr::new("baidu_ocr", &config_json))))
                } else {
                    Some((
                        "Baidu AIP".to_string(),
                        Box::new(BaiduAipOcr::new(
                            settings.baidu_app_id.clone(),
                            settings.baidu_api_key.clone(),
                            settings.baidu_secret_key.clone(),
                        )),
                    ))
                }
            }
            "capture2text" => {
                if native_mgr.has_ocr("capture2text_ocr") {
                    Some(("Capture2Text (.dll)".to_string(), Box::new(NativePluginOcr::new("capture2text_ocr", &config_json))))
                } else {
                    Some((
                        "Capture2Text".to_string(),
                        Box::new(Capture2TextOcr::new(
                            settings.capture2text_exe_path.clone(),
                        )),
                    ))
                }
            }
            "google_vision_ocr" => {
                if native_mgr.has_ocr("google_vision_ocr") {
                    Some(("Google Cloud Vision (.dll)".to_string(), Box::new(NativePluginOcr::new("google_vision_ocr", &config_json))))
                } else {
                    Some((
                        "Google Cloud Vision".to_string(),
                        Box::new(GoogleVisionOcr::new_api(
                            settings.google_vision_creds_path.clone(),
                        )),
                    ))
                }
            }
            other => {
                let clean_id = other.strip_prefix("dynamic:").unwrap_or(other);
                for dyn_p in dynamic::get_dynamic_ocr_providers() {
                    if dyn_p.manifest.id == clean_id {
                        return Some((
                            dyn_p.manifest.name.clone(),
                            Box::new(dynamic::DynamicOcrProvider::new(&dyn_p.manifest.id)),
                        ));
                    }
                }
                let clean_plugin_id = other.strip_prefix("plugin:").unwrap_or(other);
                for plugin in native_mgr.list_plugins() {
                    if plugin.has_ocr && plugin.id == clean_plugin_id {
                        return Some((
                            plugin.name.clone(),
                            Box::new(NativePluginOcr::new(plugin.id, &config_json)),
                        ));
                    }
                }
                None
            }
        }
    }

    pub async fn run_ocr_multi(
        engines: &[String],
        settings: &OcrSettings,
        image_bytes: &[u8],
        lang: &str,
    ) -> Vec<MultiOcrResult> {
        let mut providers = Vec::new();
        for engine_id in engines {
            if let Some((name, provider)) = Self::build_provider(engine_id, settings) {
                providers.push((engine_id.clone(), name, provider));
            }
        }

        if providers.is_empty() {
            if let Some((name, provider)) = Self::build_provider("windows_ocr", settings) {
                providers.push(("windows_ocr".to_string(), name, provider));
            }
        }

        let mut tasks = Vec::new();
        let bytes_arc = Arc::new(image_bytes.to_vec());
        let lang_string = lang.to_string();

        for (engine_id, _name, provider) in providers {
            let bytes_clone = bytes_arc.clone();
            let lang_clone = lang_string.clone();
            tasks.push(async move {
                let start = std::time::Instant::now();
                let res = provider.recognize(&bytes_clone, &lang_clone).await;
                let elapsed = start.elapsed().as_millis() as u64;
                match res {
                    Ok(text) => MultiOcrResult {
                        engine: engine_id,
                        success: true,
                        text,
                        error: None,
                        duration_ms: elapsed,
                    },
                    Err(err) => MultiOcrResult {
                        engine: engine_id,
                        success: false,
                        text: String::new(),
                        error: Some(err),
                        duration_ms: elapsed,
                    },
                }
            });
        }

        futures_util::future::join_all(tasks).await
    }

    pub async fn run_ocr(
        settings: &OcrSettings,
        image_bytes: &[u8],
        lang: &str,
    ) -> Result<String, String> {
        let mut enabled_ids = Vec::new();
        if settings.windows_local {
            enabled_ids.push("windows_ocr".to_string());
        }
        if settings.google_free {
            enabled_ids.push("google_free".to_string());
        }
        if settings.tesseract {
            enabled_ids.push("tesseract".to_string());
        }
        if settings.rapid_ocr {
            enabled_ids.push("rapid_ocr".to_string());
        }
        if settings.baidu {
            enabled_ids.push("baidu".to_string());
        }
        if settings.capture2text {
            enabled_ids.push("capture2text".to_string());
        }
        if settings.google_api {
            enabled_ids.push("google_api".to_string());
        }

        for dyn_p in dynamic::get_dynamic_ocr_providers() {
            if dyn_p.manifest.id != "google_vision_free" && dyn_p.manifest.enabled {
                enabled_ids.push(dyn_p.manifest.id.clone());
            }
        }

        let native_mgr = crate::plugins::get_native_plugin_manager();
        for plugin in native_mgr.list_plugins() {
            if plugin.has_ocr
                && plugin.id != "windows_ocr"
                && plugin.id != "tesseract_ocr"
                && plugin.id != "rapid_ocr"
                && plugin.id != "baidu_ocr"
                && plugin.id != "capture2text_ocr"
                && plugin.id != "google_vision_ocr"
            {
                enabled_ids.push(plugin.id.to_string());
            }
        }

        if enabled_ids.is_empty() {
            enabled_ids.push("windows_ocr".to_string());
        }

        let results = Self::run_ocr_multi(&enabled_ids, settings, image_bytes, lang).await;

        if results.len() == 1 {
            let res = &results[0];
            if res.success {
                return Ok(res.text.clone());
            } else {
                return Err(res.error.clone().unwrap_or_else(|| "OCR error".to_string()));
            }
        }

        let mut output = String::new();
        for r in results {
            if r.success {
                output.push_str(&format!("- {}:\n{}\n\n", r.engine, r.text.trim()));
            } else {
                output.push_str(&format!(
                    "- {} (Błąd):\n{}\n\n",
                    r.engine,
                    r.error.as_deref().unwrap_or("Błąd").trim()
                ));
            }
        }

        Ok(output.trim().to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_multi_ocr_result_serialization() {
        let res = MultiOcrResult {
            engine: "windows_ocr".to_string(),
            success: true,
            text: "Rozpoznany tekst".to_string(),
            error: None,
            duration_ms: 45,
        };
        let json = serde_json::to_string(&res).expect("serialization should work");
        assert!(json.contains("windows_ocr"));
        assert!(json.contains("Rozpoznany tekst"));

        let deserialized: MultiOcrResult =
            serde_json::from_str(&json).expect("deserialization should work");
        assert_eq!(deserialized.engine, "windows_ocr");
        assert!(deserialized.success);
        assert_eq!(deserialized.duration_ms, 45);
    }

    #[test]
    fn test_canonicalize_ocr_id() {
        assert_eq!(canonicalize_ocr_id("windows_ocr"), "windows_ocr");
        assert_eq!(canonicalize_ocr_id("windows_local"), "windows_ocr");
        assert_eq!(canonicalize_ocr_id("windows"), "windows_ocr");
        assert_eq!(canonicalize_ocr_id("WINDOWS"), "windows_ocr");
        assert_eq!(canonicalize_ocr_id("plugin:windows_ocr"), "windows_ocr");

        assert_eq!(canonicalize_ocr_id("google_free"), "google_free");
        assert_eq!(canonicalize_ocr_id("google_vision_free"), "google_free");
        assert_eq!(canonicalize_ocr_id("dynamic:google_vision_free"), "google_free");

        assert_eq!(canonicalize_ocr_id("tesseract"), "tesseract");
        assert_eq!(canonicalize_ocr_id("tesseract_ocr"), "tesseract");
        assert_eq!(canonicalize_ocr_id("plugin:tesseract_ocr"), "tesseract");

        assert_eq!(canonicalize_ocr_id("rapid_ocr"), "rapid_ocr");
        assert_eq!(canonicalize_ocr_id("rapid"), "rapid_ocr");

        assert_eq!(canonicalize_ocr_id("baidu"), "baidu");
        assert_eq!(canonicalize_ocr_id("baidu_ocr"), "baidu");

        assert_eq!(canonicalize_ocr_id("capture2text"), "capture2text");
        assert_eq!(canonicalize_ocr_id("capture2text_ocr"), "capture2text");

        assert_eq!(canonicalize_ocr_id("google_api"), "google_vision_ocr");
        assert_eq!(canonicalize_ocr_id("google_vision"), "google_vision_ocr");
        assert_eq!(canonicalize_ocr_id("google_vision_ocr"), "google_vision_ocr");

        assert_eq!(canonicalize_ocr_id("custom_plugin"), "custom_plugin");
    }

    #[test]
    fn test_build_provider_resolution() {
        let settings = OcrSettings::default();
        assert!(OcrEngineManager::build_provider("windows_ocr", &settings).is_some());
        assert!(OcrEngineManager::build_provider("windows_local", &settings).is_some());
        assert!(OcrEngineManager::build_provider("google_free", &settings).is_some());
        assert!(OcrEngineManager::build_provider("google_vision_free", &settings).is_some());
        assert!(OcrEngineManager::build_provider("rapid_ocr", &settings).is_some());
        assert!(OcrEngineManager::build_provider("rapid", &settings).is_some());
        assert!(OcrEngineManager::build_provider("non_existent_engine_xyz", &settings).is_none());
    }

    #[test]
    fn test_ocr_settings_defaults() {
        let settings = OcrSettings::default();
        assert_eq!(settings.active_engine, "windows_ocr");
        assert!(!settings.is_multi_engine);
        assert!(settings.selected_multi_engines.contains(&"windows_ocr".to_string()));
        assert!(settings.selected_multi_engines.contains(&"google_free".to_string()));
    }
}
