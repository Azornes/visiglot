pub mod cleaner;
pub mod color_analysis;
pub mod dynamic;
pub mod layout_engine;
pub mod native_plugin;
pub mod tool_detection;
pub mod trait_def;

pub use cleaner::clean_ocr_text;
pub use dynamic::{DynamicExtensionInfo, DynamicOcrManager, DynamicOcrProvider};
pub use native_plugin::NativePluginOcr;
pub use tool_detection::{
    ExternalOcrTool, detect_capture2text_exe_from_config, detect_tesseract_exe_from_config,
    find_external_ocr_exe,
};
pub use trait_def::{
    BlockKind, ColorSpan, DetectedLine, DetectedWord, HorizontalAlign, OcrProvider,
    OcrStructuredResult, OverflowAxis, Rect, TextColorProfile,
};

use crate::config::OcrSettings;
use std::borrow::Cow;
use std::collections::HashMap;
use std::sync::{Arc, OnceLock};

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct MultiOcrResult {
    pub engine: String,
    pub success: bool,
    pub text: String,
    pub error: Option<String>,
    pub duration_ms: u64,
}

#[derive(Debug, Default, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct SharedOcrAliasRulesRaw {
    #[serde(default)]
    ppocrv6_prefixes: Vec<String>,
    #[serde(default)]
    ppocrv6_tiers: HashMap<String, String>,
    #[serde(default)]
    default_ppocrv6_tier: String,
    #[serde(default)]
    aliases: HashMap<String, Vec<String>>,
}

#[derive(Debug, Default, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct SharedCatalogOcrRulesSection {
    #[serde(default)]
    ocr_aliases: SharedOcrAliasRulesRaw,
}

#[derive(Debug, Default, serde::Deserialize)]
struct SharedCatalogOcrRulesRoot {
    #[serde(default)]
    rules: SharedCatalogOcrRulesSection,
}

struct CompiledOcrAliasRules {
    ppocrv6_prefixes: Vec<String>,
    ppocrv6_tiers: HashMap<String, String>,
    default_ppocrv6_tier: String,
    alias_to_canonical: HashMap<String, String>,
}

static OCR_ALIAS_RULES: OnceLock<CompiledOcrAliasRules> = OnceLock::new();

fn shared_ocr_alias_rules() -> &'static CompiledOcrAliasRules {
    OCR_ALIAS_RULES.get_or_init(|| {
        let raw = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../catalog.json"));
        let parsed = serde_json::from_str::<SharedCatalogOcrRulesRoot>(raw)
            .map(|root| root.rules.ocr_aliases)
            .unwrap_or_default();
        let mut alias_to_canonical = HashMap::new();
        for (canonical, alias_list) in parsed.aliases {
            alias_to_canonical.insert(canonical.clone(), canonical.clone());
            for alias in alias_list {
                alias_to_canonical.insert(alias, canonical.clone());
            }
        }
        CompiledOcrAliasRules {
            ppocrv6_prefixes: parsed.ppocrv6_prefixes,
            ppocrv6_tiers: parsed.ppocrv6_tiers,
            default_ppocrv6_tier: if parsed.default_ppocrv6_tier.is_empty() {
                "small".to_string()
            } else {
                parsed.default_ppocrv6_tier
            },
            alias_to_canonical,
        }
    })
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

    let rules = shared_ocr_alias_rules();
    if rules
        .ppocrv6_prefixes
        .iter()
        .any(|prefix| clean.starts_with(prefix))
    {
        let sub = clean.split(':').nth(1).unwrap_or("");
        let norm_tier = rules
            .ppocrv6_tiers
            .get(sub)
            .map(String::as_str)
            .unwrap_or(&rules.default_ppocrv6_tier);
        return Cow::Owned(format!("pp_ocrv6:{norm_tier}"));
    }

    if let Some(canonical) = rules.alias_to_canonical.get(clean) {
        return Cow::Borrowed(canonical.as_str());
    }

    if clean == trimmed {
        Cow::Borrowed(trimmed)
    } else {
        Cow::Owned(clean.to_string())
    }
}

pub fn is_ocr_engine_disabled(disabled_plugins: &[String], id: &str) -> bool {
    let canonical_target = canonicalize_ocr_id(id);
    disabled_plugins.iter().any(|entry| {
        if entry == id || canonicalize_ocr_id(entry) == canonical_target {
            return true;
        }
        if canonical_target.starts_with("pp_ocrv6:") {
            let lower = entry.trim().to_ascii_lowercase();
            let stripped = lower
                .strip_prefix("plugin:")
                .or_else(|| lower.strip_prefix("dynamic:"))
                .unwrap_or(&lower);
            return matches!(stripped, "pp_ocrv6" | "pp_ocrv6_ocr" | "ppocrv6");
        }
        false
    })
}

fn first_non_empty_json_str<'a>(
    obj: &'a serde_json::Map<String, serde_json::Value>,
    keys: &[&str],
) -> &'a str {
    keys.iter()
        .find_map(|key| {
            obj.get(*key)
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
        })
        .unwrap_or("")
}

/// Validates OCR plugin availability from serialized `OcrSettings` or partial plugin config JSON
/// using canonical engine IDs consistently across all providers.
pub fn is_ocr_config_json_available(plugin_id: &str, config_json: &str) -> bool {
    let canonical = canonicalize_ocr_id(plugin_id);
    let parsed_obj = serde_json::from_str::<serde_json::Value>(config_json)
        .ok()
        .and_then(|v| match v {
            serde_json::Value::Object(map) => Some(map),
            _ => None,
        });

    if canonical == "pp_ocrv6" || canonical.starts_with("pp_ocrv6:") {
        let Some(obj) = parsed_obj.as_ref() else {
            return false;
        };
        let tier_raw = first_non_empty_json_str(obj, &["pp_ocrv6_tier", "tier"]);
        let tier = if !tier_raw.is_empty() {
            tier_raw
        } else {
            canonical.strip_prefix("pp_ocrv6:").unwrap_or_default()
        };
        let models_dir = first_non_empty_json_str(
            obj,
            &[
                "pp_ocrv6_models_dir",
                "models_dir",
                "models_path",
                "model_dir",
            ],
        );
        return crate::commands::model_commands::has_ppocrv6_det_in_config(models_dir, tier);
    }

    match canonical.as_ref() {
        "tesseract" => parsed_obj
            .as_ref()
            .and_then(|obj| {
                detect_tesseract_exe_from_config(first_non_empty_json_str(
                    obj,
                    &["tesseract_exe_path", "executable_path", "exe_path"],
                ))
            })
            .is_some(),
        "capture2text" => parsed_obj
            .as_ref()
            .and_then(|obj| {
                detect_capture2text_exe_from_config(first_non_empty_json_str(
                    obj,
                    &["capture2text_exe_path", "executable_path", "exe_path"],
                ))
            })
            .is_some(),
        "baidu" => parsed_obj.as_ref().is_some_and(|obj| {
            !first_non_empty_json_str(obj, &["baidu_api_key"])
                .trim()
                .is_empty()
                && !first_non_empty_json_str(obj, &["baidu_secret_key"])
                    .trim()
                    .is_empty()
        }),
        "google_vision_ocr" => parsed_obj.as_ref().is_some_and(|obj| {
            !first_non_empty_json_str(obj, &["google_vision_creds_path"])
                .trim()
                .is_empty()
        }),
        "one_ocr" => {
            let empty_map = serde_json::Map::new();
            let obj = parsed_obj.as_ref().unwrap_or(&empty_map);
            let dll_path = first_non_empty_json_str(obj, &["one_ocr_dll_path", "dll_path"]);
            let model_path = first_non_empty_json_str(obj, &["one_ocr_model_path", "model_path"]);
            let models_dir = first_non_empty_json_str(
                obj,
                &[
                    "one_ocr_models_dir",
                    "models_dir",
                    "models_path",
                    "model_dir",
                ],
            );
            let local_data = dirs::data_local_dir();
            ocr_translator_sdk::detect_one_ocr_artifact(
                dll_path,
                model_path,
                models_dir,
                local_data.as_deref(),
            )
            .is_some()
        }
        _ => true,
    }
}

fn apply_plugin_override(
    target: &mut String,
    app_settings: &crate::config::AppSettings,
    plugin_id: &str,
    keys: &[&str],
) {
    if let Some(val) = app_settings.first_plugin_config_str(&[plugin_id], keys) {
        *target = val;
    }
}

pub struct OcrEngineManager;

impl OcrEngineManager {
    /// Resolves effective `OcrSettings` by applying `plugin_configs` overrides and `global_models_dir` fallback.
    pub fn effective_ocr_settings(app_settings: &crate::config::AppSettings) -> OcrSettings {
        let mut ocr = app_settings.ocr.clone();

        if let Some(tier) = app_settings.first_plugin_config_str(&["pp_ocrv6"], &["tier"]) {
            ocr.pp_ocrv6_tier = ocr_translator_sdk::normalize_ppocrv6_tier(&tier).to_string();
        }
        apply_plugin_override(
            &mut ocr.pp_ocrv6_device,
            app_settings,
            "pp_ocrv6",
            &["device"],
        );
        apply_plugin_override(
            &mut ocr.pp_ocrv6_models_dir,
            app_settings,
            "pp_ocrv6",
            &["models_dir", "models_path", "model_dir"],
        );

        apply_plugin_override(
            &mut ocr.rapid_ocr_device,
            app_settings,
            "rapid_ocr",
            &["device"],
        );
        apply_plugin_override(
            &mut ocr.rapid_ocr_models_dir,
            app_settings,
            "rapid_ocr",
            &["models_dir", "models_path", "model_dir"],
        );

        apply_plugin_override(
            &mut ocr.pp_doclayout_device,
            app_settings,
            "pp_doclayout",
            &["device"],
        );
        apply_plugin_override(
            &mut ocr.pp_doclayout_model_path,
            app_settings,
            "pp_doclayout",
            &["model_path", "pp_doclayout_model_path", "models_dir"],
        );

        apply_plugin_override(
            &mut ocr.one_ocr_models_dir,
            app_settings,
            "one_ocr",
            &[
                "models_dir",
                "models_path",
                "model_dir",
                "one_ocr_models_dir",
            ],
        );
        apply_plugin_override(
            &mut ocr.one_ocr_dll_path,
            app_settings,
            "one_ocr",
            &["dll_path", "one_ocr_dll_path"],
        );
        apply_plugin_override(
            &mut ocr.one_ocr_model_path,
            app_settings,
            "one_ocr",
            &["model_path", "one_ocr_model_path"],
        );

        apply_plugin_override(
            &mut ocr.capture2text_exe_path,
            app_settings,
            "capture2text_ocr",
            &["executable_path", "exe_path", "capture2text_exe_path"],
        );
        apply_plugin_override(
            &mut ocr.tesseract_exe_path,
            app_settings,
            "tesseract_ocr",
            &["executable_path", "exe_path", "tesseract_exe_path"],
        );

        let global_dir = app_settings.global_models_dir.trim();
        if !global_dir.is_empty() {
            if ocr.pp_ocrv6_models_dir.trim().is_empty() {
                let candidate = std::path::PathBuf::from(global_dir).join("pp_ocrv6");
                if candidate.exists() {
                    ocr.pp_ocrv6_models_dir = candidate.to_string_lossy().to_string();
                }
            }
            if ocr.rapid_ocr_models_dir.trim().is_empty() {
                let candidate = std::path::PathBuf::from(global_dir).join("rapid_ocr");
                if candidate.exists() {
                    ocr.rapid_ocr_models_dir = candidate.to_string_lossy().to_string();
                }
            }
            if ocr.one_ocr_models_dir.trim().is_empty() {
                let candidate = std::path::PathBuf::from(global_dir).join("one_ocr");
                if candidate.exists() {
                    ocr.one_ocr_models_dir = candidate.to_string_lossy().to_string();
                }
            }
        }

        if ocr.capture2text_exe_path.trim().is_empty()
            && let Some(p) = tool_detection::find_external_ocr_exe(
                tool_detection::ExternalOcrTool::Capture2Text,
                std::path::Path::new("models/capture2text"),
                Some(app_settings),
                false,
            )
        {
            ocr.capture2text_exe_path = p.to_string_lossy().to_string();
        }

        if ocr.tesseract_exe_path.trim().is_empty()
            && let Some(p) = tool_detection::find_external_ocr_exe(
                tool_detection::ExternalOcrTool::Tesseract,
                std::path::Path::new("models/tesseract"),
                Some(app_settings),
                false,
            )
        {
            ocr.tesseract_exe_path = p.to_string_lossy().to_string();
        }

        ocr
    }

    /// Resolves per-plugin configuration for dynamic JS OCR engines from `AppSettings.plugin_configs`.
    pub fn resolve_dynamic_ocr_config(
        app_settings: &crate::config::AppSettings,
        plugin_id: &str,
    ) -> Option<serde_json::Value> {
        let merged = app_settings.resolve_plugin_config_map(plugin_id, true);
        if merged.is_empty() {
            None
        } else {
            Some(serde_json::Value::Object(merged))
        }
    }

    #[cfg(test)]
    pub fn build_provider(
        engine_id: &str,
        settings: &OcrSettings,
    ) -> Option<(String, Box<dyn OcrProvider>)> {
        Self::build_provider_for_app(None, engine_id, settings)
    }

    pub fn build_provider_for_app(
        app_settings: Option<&crate::config::AppSettings>,
        engine_id: &str,
        settings: &OcrSettings,
    ) -> Option<(String, Box<dyn OcrProvider>)> {
        let native_mgr = crate::plugins::get_native_plugin_manager();
        let config_json = serde_json::to_string(settings).unwrap_or_default();
        let canonical = canonicalize_ocr_id(engine_id);

        if canonical.starts_with("pp_ocrv6:") || canonical == "pp_ocrv6" {
            let tier = if let Some(sub) = canonical.strip_prefix("pp_ocrv6:") {
                sub
            } else if !settings.pp_ocrv6_tier.trim().is_empty() {
                settings.pp_ocrv6_tier.as_str()
            } else {
                "small"
            };
            let normalized_tier = ocr_translator_sdk::normalize_ppocrv6_tier(tier);
            let mut tier_settings = settings.clone();
            tier_settings.pp_ocrv6_tier = normalized_tier.to_string();
            let tier_config = serde_json::to_string(&tier_settings).unwrap_or_default();
            let tier_display = match normalized_tier {
                "tiny" => "PP-OCRv6 Tiny",
                "medium" => "PP-OCRv6 Medium",
                _ => "PP-OCRv6 Small",
            };
            return Some((
                tier_display.to_string(),
                Box::new(NativePluginOcr::new("pp_ocrv6", &tier_config)),
            ));
        }

        match canonical.as_ref() {
            "windows_ocr" => {
                if cfg!(not(windows)) {
                    return None;
                }
                Some((
                    "Windows OCR".to_string(),
                    Box::new(NativePluginOcr::new("windows_ocr", &config_json)),
                ))
            }
            "one_ocr" => {
                if cfg!(not(windows)) {
                    return None;
                }
                Some((
                    "Windows OneOCR".to_string(),
                    Box::new(NativePluginOcr::new("one_ocr", &config_json)),
                ))
            }
            "google_free" => {
                let dyn_cfg = app_settings
                    .and_then(|app| Self::resolve_dynamic_ocr_config(app, "google_vision_free"));
                Some((
                    "Google Vision Free".to_string(),
                    Box::new(dynamic::DynamicOcrProvider::with_config(
                        "google_vision_free",
                        dyn_cfg,
                    )),
                ))
            }
            "tesseract" => Some((
                "Tesseract".to_string(),
                Box::new(NativePluginOcr::new("tesseract_ocr", &config_json)),
            )),
            "rapid_ocr" => Some((
                "RapidOCR".to_string(),
                Box::new(NativePluginOcr::new("rapid_ocr", &config_json)),
            )),
            "baidu" => Some((
                "Baidu AIP".to_string(),
                Box::new(NativePluginOcr::new("baidu_ocr", &config_json)),
            )),
            "capture2text" => {
                if cfg!(not(windows)) {
                    return None;
                }
                Some((
                    "Capture2Text".to_string(),
                    Box::new(NativePluginOcr::new("capture2text_ocr", &config_json)),
                ))
            }
            "google_vision_ocr" => Some((
                "Google Cloud Vision".to_string(),
                Box::new(NativePluginOcr::new("google_vision_ocr", &config_json)),
            )),
            "mirage_ocr" => Some((
                "Mirage OCR".to_string(),
                Box::new(NativePluginOcr::new("mirage_ocr", &config_json)),
            )),

            "pp_doclayout" => Some((
                "PP-DocLayout-S".to_string(),
                Box::new(NativePluginOcr::new("pp_doclayout", &config_json)),
            )),
            other => {
                let clean_id = other.strip_prefix("dynamic:").unwrap_or(other);
                for dyn_p in dynamic::get_dynamic_ocr_providers() {
                    if dyn_p.manifest.id == clean_id {
                        let dyn_cfg = app_settings
                            .and_then(|app| Self::resolve_dynamic_ocr_config(app, clean_id));
                        return Some((
                            dyn_p.manifest.name.clone(),
                            Box::new(dynamic::DynamicOcrProvider::with_config(
                                &dyn_p.manifest.id,
                                dyn_cfg,
                            )),
                        ));
                    }
                }
                let clean_plugin_id = other.strip_prefix("plugin:").unwrap_or(other);
                for plugin in native_mgr.list_plugins() {
                    if plugin.has_ocr
                        && (plugin.id == clean_plugin_id || plugin.name == clean_plugin_id)
                    {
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

    pub async fn run_ocr_multi_for_app(
        app_settings: Option<&crate::config::AppSettings>,
        engines: &[String],
        settings: &OcrSettings,
        image_bytes: &[u8],
        lang: &str,
    ) -> Vec<MultiOcrResult> {
        let mut providers = Vec::new();
        for engine_id in engines {
            if let Some((name, provider)) =
                Self::build_provider_for_app(app_settings, engine_id, settings)
            {
                providers.push((engine_id.clone(), name, provider));
            }
        }

        if providers.is_empty() {
            let fallback_id = if cfg!(windows) {
                "windows_ocr"
            } else {
                "rapid_ocr"
            };
            if let Some((name, provider)) =
                Self::build_provider_for_app(app_settings, fallback_id, settings)
            {
                providers.push((fallback_id.to_string(), name, provider));
            }
        }

        let bytes_arc = Arc::new(image_bytes.to_vec());
        let lang_string = lang.to_string();
        let tasks = providers
            .into_iter()
            .map(|(engine_id, _name, provider)| {
                let bytes_clone = bytes_arc.clone();
                let lang_clone = lang_string.clone();
                (engine_id, async move {
                    provider.recognize(&bytes_clone, &lang_clone).await
                })
            })
            .collect();

        crate::commands::run_multi_engine_tasks(tasks, |outcome| MultiOcrResult {
            engine: outcome.id,
            success: outcome.success,
            text: outcome.text,
            error: outcome.error,
            duration_ms: outcome.duration_ms,
        })
        .await
    }

    pub async fn run_ocr_for_app(
        app_settings: Option<&crate::config::AppSettings>,
        settings: &OcrSettings,
        image_bytes: &[u8],
        lang: &str,
    ) -> Result<String, String> {
        let mut enabled_ids = Vec::new();
        if settings.windows_local {
            enabled_ids.push("windows_ocr".to_string());
        }
        if settings.one_ocr {
            enabled_ids.push("one_ocr".to_string());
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
                && plugin.id != "one_ocr"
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

        let results =
            Self::run_ocr_multi_for_app(app_settings, &enabled_ids, settings, image_bytes, lang)
                .await;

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

        assert_eq!(canonicalize_ocr_id("one_ocr"), "one_ocr");
        assert_eq!(canonicalize_ocr_id("oneocr"), "one_ocr");
        assert_eq!(canonicalize_ocr_id("windows_oneocr"), "one_ocr");
        assert_eq!(canonicalize_ocr_id("plugin:one_ocr"), "one_ocr");

        assert_eq!(canonicalize_ocr_id("google_free"), "google_free");
        assert_eq!(canonicalize_ocr_id("google_vision_free"), "google_free");
        assert_eq!(
            canonicalize_ocr_id("dynamic:google_vision_free"),
            "google_free"
        );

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
        assert_eq!(
            canonicalize_ocr_id("google_vision_ocr"),
            "google_vision_ocr"
        );

        assert_eq!(canonicalize_ocr_id("pp_ocrv6"), "pp_ocrv6");
        assert_eq!(canonicalize_ocr_id("pp_ocrv6:tiny"), "pp_ocrv6:tiny");
        assert_eq!(canonicalize_ocr_id("pp_ocrv6:small"), "pp_ocrv6:small");
        assert_eq!(canonicalize_ocr_id("pp_ocrv6:medium"), "pp_ocrv6:medium");
        assert_eq!(canonicalize_ocr_id("pp_ocrv6:base"), "pp_ocrv6:medium");
        assert_eq!(canonicalize_ocr_id("pp_ocrv6:server"), "pp_ocrv6:medium");
        assert_eq!(canonicalize_ocr_id("pp_ocrv6_tiny"), "pp_ocrv6:tiny");
        assert_eq!(canonicalize_ocr_id("pp_ocrv6_small"), "pp_ocrv6:small");
        assert_eq!(canonicalize_ocr_id("pp_ocrv6_medium"), "pp_ocrv6:medium");
        assert_eq!(canonicalize_ocr_id("ppocrv6"), "pp_ocrv6");
        assert_eq!(canonicalize_ocr_id("pp_ocr"), "pp_ocrv6");
        assert_eq!(canonicalize_ocr_id("pp_doclayout"), "pp_doclayout");
        assert_eq!(canonicalize_ocr_id("ppdoclayout"), "pp_doclayout");
        assert_eq!(canonicalize_ocr_id("doclayout"), "pp_doclayout");
        assert_eq!(canonicalize_ocr_id("mirage"), "mirage_ocr");
        assert_eq!(canonicalize_ocr_id("mirage_ocr"), "mirage_ocr");
        assert_eq!(canonicalize_ocr_id("cactus"), "mirage_ocr");
        assert_eq!(canonicalize_ocr_id("cactus_mirage"), "mirage_ocr");
        assert_eq!(canonicalize_ocr_id("ocr_space"), "ocr_space");
        assert_eq!(canonicalize_ocr_id("ocrspace"), "ocr_space");

        assert_eq!(canonicalize_ocr_id("custom_plugin"), "custom_plugin");
    }

    #[test]
    fn test_build_provider_resolution() {
        let settings = OcrSettings::default();
        if cfg!(windows) {
            assert!(OcrEngineManager::build_provider("windows_ocr", &settings).is_some());
            assert!(OcrEngineManager::build_provider("windows_local", &settings).is_some());
            assert!(OcrEngineManager::build_provider("one_ocr", &settings).is_some());
            assert!(OcrEngineManager::build_provider("oneocr", &settings).is_some());
            assert!(OcrEngineManager::build_provider("capture2text", &settings).is_some());
        } else {
            assert!(OcrEngineManager::build_provider("windows_ocr", &settings).is_none());
            assert!(OcrEngineManager::build_provider("windows_local", &settings).is_none());
            assert!(OcrEngineManager::build_provider("one_ocr", &settings).is_none());
            assert!(OcrEngineManager::build_provider("oneocr", &settings).is_none());
            assert!(OcrEngineManager::build_provider("capture2text", &settings).is_none());
        }
        assert!(OcrEngineManager::build_provider("google_free", &settings).is_some());
        assert!(OcrEngineManager::build_provider("google_vision_free", &settings).is_some());
        assert!(OcrEngineManager::build_provider("rapid_ocr", &settings).is_some());
        assert!(OcrEngineManager::build_provider("rapid", &settings).is_some());
        assert!(OcrEngineManager::build_provider("pp_ocrv6", &settings).is_some());
        assert!(OcrEngineManager::build_provider("pp_ocrv6:tiny", &settings).is_some());
        assert!(OcrEngineManager::build_provider("pp_ocrv6:small", &settings).is_some());
        assert!(OcrEngineManager::build_provider("pp_ocrv6:medium", &settings).is_some());
        let (tiny_name, _) = OcrEngineManager::build_provider("pp_ocrv6:tiny", &settings).unwrap();
        assert_eq!(tiny_name, "PP-OCRv6 Tiny");
        let (med_name, _) = OcrEngineManager::build_provider("pp_ocrv6:medium", &settings).unwrap();
        assert_eq!(med_name, "PP-OCRv6 Medium");
        let (base_name, _) = OcrEngineManager::build_provider("pp_ocrv6:base", &settings).unwrap();
        assert_eq!(base_name, "PP-OCRv6 Medium");
        assert!(OcrEngineManager::build_provider("non_existent_engine_xyz", &settings).is_none());
    }

    #[test]
    fn test_ocr_settings_defaults() {
        let settings = OcrSettings::default();
        let expected_default = if cfg!(windows) {
            "windows_ocr"
        } else {
            "rapid_ocr"
        };
        assert_eq!(settings.active_engine, expected_default);
        assert!(!settings.is_multi_engine);
        assert!(
            settings
                .selected_multi_engines
                .contains(&expected_default.to_string())
        );
        assert!(
            settings
                .selected_multi_engines
                .contains(&"google_free".to_string())
        );
    }

    #[test]
    fn test_effective_ocr_settings_applies_plugin_configs_and_global_dir() {
        let tmp_global =
            std::env::temp_dir().join(format!("visiglot_global_ocr_{}", std::process::id()));
        let pp_dir = tmp_global.join("pp_ocrv6");
        let _ = std::fs::create_dir_all(&pp_dir);

        let mut app_settings = crate::config::AppSettings {
            global_models_dir: tmp_global.to_string_lossy().to_string(),
            ..Default::default()
        };
        app_settings.plugin_configs.insert(
            "pp_ocrv6".to_string(),
            serde_json::json!({ "tier": "base" }),
        );

        let resolved = OcrEngineManager::effective_ocr_settings(&app_settings);
        let _ = std::fs::remove_dir_all(&tmp_global);

        assert_eq!(resolved.pp_ocrv6_tier, "medium");
        assert_eq!(
            resolved.pp_ocrv6_models_dir,
            pp_dir.to_string_lossy().to_string()
        );
    }

    #[test]
    fn test_effective_ocr_settings_resolves_capture2text_and_tesseract_plugin_configs() {
        let mut app_settings = crate::config::AppSettings::default();
        app_settings.plugin_configs.insert(
            "capture2text_ocr".to_string(),
            serde_json::json!({ "executable_path": "C:\\Tools\\Capture2Text_CLI.exe" }),
        );
        app_settings.plugin_configs.insert(
            "tesseract_ocr".to_string(),
            serde_json::json!({ "executable_path": "C:\\Tools\\tesseract.exe" }),
        );

        let resolved = OcrEngineManager::effective_ocr_settings(&app_settings);
        assert_eq!(
            resolved.capture2text_exe_path,
            "C:\\Tools\\Capture2Text_CLI.exe"
        );
        assert_eq!(resolved.tesseract_exe_path, "C:\\Tools\\tesseract.exe");
    }

    #[test]
    fn test_effective_ocr_settings_resolves_rapid_doclayout_and_one_ocr_plugin_configs() {
        let mut app_settings = crate::config::AppSettings::default();
        app_settings.plugin_configs.insert(
            "rapid_ocr".to_string(),
            serde_json::json!({ "device": "cuda", "models_path": "D:\\Models\\Rapid" }),
        );
        app_settings.plugin_configs.insert(
            "pp_doclayout".to_string(),
            serde_json::json!({ "device": "directml", "pp_doclayout_model_path": "D:\\Models\\doclayout.onnx" }),
        );
        app_settings.plugin_configs.insert(
            "one_ocr".to_string(),
            serde_json::json!({
                "one_ocr_models_dir": "D:\\OneOcr",
                "dll_path": "D:\\OneOcr\\oneocr.dll",
                "one_ocr_model_path": "D:\\OneOcr\\oneocr.onemodel"
            }),
        );

        let resolved = OcrEngineManager::effective_ocr_settings(&app_settings);
        assert_eq!(resolved.rapid_ocr_device, "cuda");
        assert_eq!(resolved.rapid_ocr_models_dir, "D:\\Models\\Rapid");
        assert_eq!(resolved.pp_doclayout_device, "directml");
        assert_eq!(
            resolved.pp_doclayout_model_path,
            "D:\\Models\\doclayout.onnx"
        );
        assert_eq!(resolved.one_ocr_models_dir, "D:\\OneOcr");
        assert_eq!(resolved.one_ocr_dll_path, "D:\\OneOcr\\oneocr.dll");
        assert_eq!(resolved.one_ocr_model_path, "D:\\OneOcr\\oneocr.onemodel");
    }

    #[test]
    fn test_resolve_dynamic_ocr_config() {
        let mut app = crate::config::AppSettings::default();
        app.plugin_configs.insert(
            "ocr_space".to_string(),
            serde_json::json!({ "api_key": "test_personal_key" }),
        );
        let cfg = OcrEngineManager::resolve_dynamic_ocr_config(&app, "ocr_space").unwrap();
        assert_eq!(cfg["api_key"], "test_personal_key");

        let cfg_dyn =
            OcrEngineManager::resolve_dynamic_ocr_config(&app, "dynamic:ocr_space").unwrap();
        assert_eq!(cfg_dyn["api_key"], "test_personal_key");

        let cfg_none = OcrEngineManager::resolve_dynamic_ocr_config(&app, "non_existent_plugin");
        assert!(cfg_none.is_none());
    }

    #[test]
    fn test_is_ocr_engine_disabled_canonical_and_ppocrv6_parent() {
        let disabled = vec![
            "tesseract_ocr".to_string(),
            "google_vision_free".to_string(),
            "pp_ocrv6".to_string(),
        ];
        assert!(is_ocr_engine_disabled(&disabled, "tesseract"));
        assert!(is_ocr_engine_disabled(&disabled, "tesseract_ocr"));
        assert!(is_ocr_engine_disabled(&disabled, "google_free"));
        assert!(is_ocr_engine_disabled(&disabled, "google_vision_free"));
        assert!(is_ocr_engine_disabled(&disabled, "pp_ocrv6"));
        assert!(is_ocr_engine_disabled(&disabled, "pp_ocrv6:tiny"));
        assert!(is_ocr_engine_disabled(&disabled, "pp_ocrv6:medium"));
        assert!(!is_ocr_engine_disabled(&disabled, "windows_ocr"));
    }

    #[test]
    fn test_is_ocr_config_json_available_rejects_invalid_json_consistently() {
        assert!(!is_ocr_config_json_available("pp_ocrv6", "{invalid json"));
        assert!(!is_ocr_config_json_available("baidu_ocr", "{invalid json"));
        assert!(!is_ocr_config_json_available(
            "tesseract_ocr",
            "{invalid json"
        ));
        assert!(!is_ocr_config_json_available(
            "google_vision_ocr",
            "{invalid json"
        ));
        assert!(is_ocr_config_json_available(
            "baidu",
            r#"{"baidu_api_key":"k","baidu_secret_key":"s"}"#
        ));
        assert!(!is_ocr_config_json_available(
            "baidu_ocr",
            r#"{"baidu_api_key":"k","baidu_secret_key":""}"#
        ));
    }
}
