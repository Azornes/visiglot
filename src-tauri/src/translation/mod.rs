pub mod dynamic;
pub mod languages;
pub mod native_plugin;
pub mod trait_def;

pub use dynamic::{DynamicExtensionInfo, DynamicTranslatorManager, DynamicTranslatorProvider};
pub use languages::{get_available_languages, normalize_canonical_code};
pub use native_plugin::NativePluginTranslator;
pub use trait_def::TranslationProvider;

use std::future::Future;
use std::pin::Pin;

use crate::config::{AppSettings, TranslationSettings};

struct UnavailableTranslatorProvider {
    requested_id: String,
    reason: String,
}

impl TranslationProvider for UnavailableTranslatorProvider {
    fn name(&self) -> &str {
        &self.requested_id
    }

    fn is_available(&self) -> bool {
        false
    }

    fn translate<'a>(
        &'a self,
        _text: &'a str,
        _from_lang: &'a str,
        _to_lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<String, String>> + Send + 'a>> {
        let msg = format!("[{}] {}", self.requested_id, self.reason);
        Box::pin(async move { Err(msg) })
    }
}

pub struct TranslationManager;

impl TranslationManager {
    /// Resolves per-plugin configuration for dynamic JS translators from `AppSettings.plugin_configs`
    /// (with fallback to matching LLM provider profiles in `llm.providers` or active `llm.provider`).
    pub fn resolve_dynamic_translator_config(
        app_settings: &AppSettings,
        plugin_id: &str,
    ) -> Option<serde_json::Value> {
        let lower = plugin_id.trim().to_ascii_lowercase();
        let mut merged = serde_json::Map::new();

        for key in [
            plugin_id,
            lower.as_str(),
            &format!("dynamic:{plugin_id}"),
            &format!("dynamic:{lower}"),
        ] {
            if let Some(serde_json::Value::Object(map)) = app_settings.plugin_configs.get(key) {
                for (k, v) in map {
                    merged.insert(k.clone(), v.clone());
                }
            }
        }

        let has_key = merged
            .get("api_key")
            .and_then(|v| v.as_str())
            .map(|s| !s.trim().is_empty())
            .unwrap_or(false);
        if !has_key {
            if let Some(profile) = app_settings.llm.providers.get(&lower) {
                if !profile.api_key.trim().is_empty() {
                    merged.insert(
                        "api_key".to_string(),
                        serde_json::Value::String(profile.api_key.trim().to_string()),
                    );
                }
                let model = if !profile.translation_model.trim().is_empty() {
                    profile.translation_model.trim()
                } else {
                    profile.model.trim()
                };
                if !model.is_empty() && !merged.contains_key("model") {
                    merged.insert(
                        "model".to_string(),
                        serde_json::Value::String(model.to_string()),
                    );
                }
            } else if (app_settings.llm.api_url.to_ascii_lowercase().contains(&lower)
                || app_settings.llm.model.to_ascii_lowercase().contains(&lower)
                || app_settings.llm.translation_model.to_ascii_lowercase().contains(&lower))
                && !app_settings.llm.api_key.trim().is_empty()
            {
                merged.insert(
                    "api_key".to_string(),
                    serde_json::Value::String(app_settings.llm.api_key.trim().to_string()),
                );
            }
        }

        if merged.is_empty() {
            None
        } else {
            Some(serde_json::Value::Object(merged))
        }
    }

    /// Resolves dynamic translator configuration together with runtime translation context
    /// (`system_prompt` / `custom_prompt` and active `glossary_entries`).
    pub fn resolve_dynamic_translator_config_with_context(
        app_settings: Option<&AppSettings>,
        trans_settings: &TranslationSettings,
        plugin_id: &str,
        system_prompt: Option<&str>,
    ) -> Option<serde_json::Value> {
        let mut merged = match app_settings.and_then(|app| Self::resolve_dynamic_translator_config(app, plugin_id)) {
            Some(serde_json::Value::Object(map)) => map,
            _ => serde_json::Map::new(),
        };

        if let Some(prompt) = system_prompt.map(str::trim).filter(|p| !p.is_empty()) {
            merged.insert(
                "system_prompt".to_string(),
                serde_json::Value::String(prompt.to_string()),
            );
            merged.insert(
                "custom_prompt".to_string(),
                serde_json::Value::String(prompt.to_string()),
            );
        }

        if trans_settings.glossary_enabled && !trans_settings.glossary_entries.is_empty() {
            let active_glossary: Vec<_> = trans_settings
                .glossary_entries
                .iter()
                .filter(|entry| {
                    entry.enabled
                        && !entry.source.trim().is_empty()
                        && !entry.target.trim().is_empty()
                })
                .cloned()
                .collect();
            if !active_glossary.is_empty() {
                if let Ok(val) = serde_json::to_value(active_glossary) {
                    merged.insert("glossary_entries".to_string(), val);
                }
            }
        }

        if merged.is_empty() {
            None
        } else {
            Some(serde_json::Value::Object(merged))
        }
    }

    pub fn get_provider(settings: &TranslationSettings) -> Box<dyn TranslationProvider> {
        Self::build_provider(None, settings, None)
    }

    pub fn get_provider_with_prompt(
        settings: &TranslationSettings,
        system_prompt: Option<String>,
    ) -> Box<dyn TranslationProvider> {
        Self::build_provider(None, settings, system_prompt)
    }

    pub fn get_provider_for_app(
        app_settings: &AppSettings,
        trans_settings: &TranslationSettings,
        system_prompt: Option<String>,
    ) -> Box<dyn TranslationProvider> {
        Self::build_provider(Some(app_settings), trans_settings, system_prompt)
    }

    fn build_provider(
        app_settings: Option<&AppSettings>,
        settings: &TranslationSettings,
        system_prompt: Option<String>,
    ) -> Box<dyn TranslationProvider> {
        let active = settings.active_provider.as_str();

        let sys_prompt_ref = system_prompt.as_deref();

        let config_json = if let Some(sys_prompt) = sys_prompt_ref {
            let mut val = serde_json::to_value(settings).unwrap_or_default();
            if let Some(obj) = val.as_object_mut() {
                obj.insert(
                    "custom_prompt".to_string(),
                    serde_json::Value::String(sys_prompt.to_string()),
                );
                obj.insert(
                    "system_prompt".to_string(),
                    serde_json::Value::String(sys_prompt.to_string()),
                );
            }
            serde_json::to_string(&val).unwrap_or_default()
        } else {
            serde_json::to_string(settings).unwrap_or_default()
        };

        // 0. Sprawdź, czy to wtyczka natywna .dll z prefiksem (np. "plugin:google_free_translator")
        let native_mgr = crate::plugins::get_native_plugin_manager();
        if let Some(stripped) = active.strip_prefix("plugin:") {
            if native_mgr.has_translator(stripped) {
                return Box::new(NativePluginTranslator::new(stripped, config_json));
            }
            return Box::new(UnavailableTranslatorProvider {
                requested_id: active.to_string(),
                reason: format!("Natywna wtyczka '{}' nie jest załadowana w plugins/.", stripped),
            });
        }

        // 1. Sprawdź, czy to wtyczka dynamiczna JS z prefiksem (np. "dynamic:bing")
        if let Some(stripped) = active.strip_prefix("dynamic:") {
            let dyn_cfg = Self::resolve_dynamic_translator_config_with_context(
                app_settings,
                settings,
                stripped,
                sys_prompt_ref,
            );
            return Box::new(DynamicTranslatorProvider::with_config(stripped, dyn_cfg));
        }

        match active {
            "GoogleFree" | "google_free" | "google_free_translator" => {
                Box::new(NativePluginTranslator::new("google_free_translator", config_json))
            }
            "DeepL" | "deepl" | "deepl_translator" => {
                Box::new(NativePluginTranslator::new("deepl_translator", config_json))
            }
            "OpenAI" | "ChatGPT" | "CustomLLM" | "custom_llm" | "custom_llm_translator" => {
                Box::new(NativePluginTranslator::new("custom_llm_translator", config_json))
            }
            "GrokWeb" | "grok_web" | "grok_web_translator" => {
                Box::new(NativePluginTranslator::new("grok_web_translator", config_json))
            }
            "Grok" | "grok" | "grok_translator" => {
                Box::new(NativePluginTranslator::new("grok_translator", config_json))
            }
            "opus_mt" | "opus_mt_translator" => {
                if native_mgr.has_translator("opus_mt_translator") {
                    Box::new(NativePluginTranslator::new("opus_mt_translator", config_json))
                } else {
                    Box::new(UnavailableTranslatorProvider {
                        requested_id: active.to_string(),
                        reason: "Wtyczka lokalna opus_mt_translator nie jest dostępna na tym systemie (brak cichego fallbacku do GoogleFree).".to_string(),
                    })
                }
            }
            other => {
                let lower = other.to_ascii_lowercase();
                if dynamic::get_manager().get_translator(&lower).is_some() {
                    let dyn_cfg = Self::resolve_dynamic_translator_config_with_context(
                        app_settings,
                        settings,
                        &lower,
                        sys_prompt_ref,
                    );
                    Box::new(DynamicTranslatorProvider::with_config(&lower, dyn_cfg))
                } else if native_mgr.has_translator(other) {
                    Box::new(NativePluginTranslator::new(other, config_json))
                } else {
                    Box::new(UnavailableTranslatorProvider {
                        requested_id: active.to_string(),
                        reason: format!(
                            "Nieznany lub niedostępny silnik tłumaczenia '{}' (brak cichego fallbacku do GoogleFree).",
                            active
                        ),
                    })
                }
            }
        }
    }

    pub async fn translate(
        settings: &TranslationSettings,
        text: &str,
        from_lang: &str,
        to_lang: &str,
    ) -> Result<String, String> {
        Self::translate_internal(None, settings, text, from_lang, to_lang, None).await
    }

    pub async fn translate_with_prompt(
        settings: &TranslationSettings,
        text: &str,
        from_lang: &str,
        to_lang: &str,
        system_prompt: Option<String>,
    ) -> Result<String, String> {
        Self::translate_internal(None, settings, text, from_lang, to_lang, system_prompt).await
    }

    pub async fn translate_for_app(
        app_settings: &AppSettings,
        trans_settings: &TranslationSettings,
        text: &str,
        from_lang: &str,
        to_lang: &str,
        system_prompt: Option<String>,
    ) -> Result<String, String> {
        Self::translate_internal(
            Some(app_settings),
            trans_settings,
            text,
            from_lang,
            to_lang,
            system_prompt,
        )
        .await
    }

    async fn translate_internal(
        app_settings: Option<&AppSettings>,
        settings: &TranslationSettings,
        text: &str,
        from_lang: &str,
        to_lang: &str,
        system_prompt: Option<String>,
    ) -> Result<String, String> {
        let active = settings.active_provider.as_str();
        if active == "Disabled" || active == "None" || active.eq_ignore_ascii_case("disabled") {
            return Ok(text.to_string());
        }

        let provider = Self::build_provider(app_settings, settings, system_prompt);
        match provider.translate(text, from_lang, to_lang).await {
            Ok(res) => Ok(res),
            Err(err) => {
                let trimmed = err.trim();
                if trimmed.starts_with('[') {
                    Err(trimmed.to_string())
                } else {
                    Err(format!("[{}] {}", active, trimmed))
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_translate_disabled_provider_returns_original_text() {
        let mut settings = TranslationSettings::default();
        settings.active_provider = "Disabled".to_string();

        let original = "Hello Visiglot Subtitles";
        let res = TranslationManager::translate(&settings, original, "en", "pl")
            .await
            .expect("Disabled translation should return Ok");
        assert_eq!(res, original);

        let res_prompt = TranslationManager::translate_with_prompt(
            &settings,
            original,
            "en",
            "pl",
            Some("You are an assistant".to_string()),
        )
        .await
        .expect("Disabled with prompt should return Ok");
        assert_eq!(res_prompt, original);
    }

    #[test]
    fn test_get_provider_with_prompt_custom_llm() {
        let mut settings = TranslationSettings::default();
        settings.active_provider = "CustomLLM".to_string();
        settings.openai_api_url = "http://localhost:11434/v1".to_string();

        let provider = TranslationManager::get_provider_with_prompt(
            &settings,
            Some("Specialized prompt".to_string()),
        );
        let name = provider.name();
        assert!(
            name == "OpenAI / Custom LLM" || name == "custom_llm_translator",
            "Expected CustomLLM or native plugin, got: {}",
            name
        );
    }

    #[test]
    fn test_get_provider_with_prompt_grok_web() {
        let mut settings = TranslationSettings::default();
        settings.active_provider = "GrokWeb".to_string();

        let provider = TranslationManager::get_provider_with_prompt(
            &settings,
            Some("Specialized grok subtitle prompt".to_string()),
        );
        assert!(
            provider.name() == "GrokWeb" || provider.name() == "grok_web_translator",
            "Expected GrokWeb or grok_web_translator, got: {}",
            provider.name()
        );
    }

    #[test]
    fn test_resolve_dynamic_translator_config_reads_plugin_configs_and_gemini_fallback() {
        let mut app = AppSettings::default();
        app.plugin_configs.insert(
            "niutrans".to_string(),
            serde_json::json!({ "api_key": "niu-secret" }),
        );
        let niu = TranslationManager::resolve_dynamic_translator_config(&app, "niutrans")
            .expect("niutrans config should be resolved");
        assert_eq!(niu["api_key"], "niu-secret");

        app.llm.providers.insert(
            "gemini".to_string(),
            crate::config::settings::LlmProviderProfile {
                api_key: "gem-llm-key".to_string(),
                translation_model: "gemini-2.5-flash".to_string(),
                ..Default::default()
            },
        );
        let gem = TranslationManager::resolve_dynamic_translator_config(&app, "gemini")
            .expect("gemini fallback config should resolve from llm.providers");
        assert_eq!(gem["api_key"], "gem-llm-key");
        assert_eq!(gem["model"], "gemini-2.5-flash");
    }

    #[test]
    fn test_resolve_dynamic_translator_config_with_context_attaches_prompt_and_glossary() {
        let mut app = AppSettings::default();
        app.plugin_configs.insert(
            "hy_mt3".to_string(),
            serde_json::json!({ "model": "hy-mt3:7b" }),
        );
        app.translation.glossary_enabled = true;
        app.translation.glossary_entries = vec![
            crate::config::settings::GlossaryEntry {
                id: "g1".to_string(),
                source: "Qi Condensation".to_string(),
                target: "Kondensacja Qi".to_string(),
                source_lang: "en".to_string(),
                target_lang: "pl".to_string(),
                case_sensitive: false,
                is_regex: false,
                enabled: true,
                notes: "".to_string(),
            },
            crate::config::settings::GlossaryEntry {
                id: "g2".to_string(),
                source: "Disabled Term".to_string(),
                target: "Wyłączony".to_string(),
                source_lang: "".to_string(),
                target_lang: "".to_string(),
                case_sensitive: false,
                is_regex: false,
                enabled: false,
                notes: "".to_string(),
            },
        ];

        let resolved = TranslationManager::resolve_dynamic_translator_config_with_context(
            Some(&app),
            &app.translation,
            "hy_mt3",
            Some("Preserve numbered lines"),
        )
        .expect("hy_mt3 config with context should resolve");

        assert_eq!(resolved["model"], "hy-mt3:7b");
        assert_eq!(resolved["system_prompt"], "Preserve numbered lines");
        assert_eq!(resolved["custom_prompt"], "Preserve numbered lines");
        let glossary = resolved["glossary_entries"]
            .as_array()
            .expect("glossary_entries array should be attached");
        assert_eq!(glossary.len(), 1);
        assert_eq!(glossary[0]["source"], "Qi Condensation");
        assert_eq!(glossary[0]["target"], "Kondensacja Qi");
    }

    #[tokio::test]
    async fn test_unknown_and_unloaded_providers_never_fallback_to_google_free() {
        let mut settings = TranslationSettings::default();
        settings.active_provider = "nonexistent_engine_xyz".to_string();

        let provider = TranslationManager::get_provider(&settings);
        assert!(!provider.is_available());
        assert_eq!(provider.name(), "nonexistent_engine_xyz");

        let res = TranslationManager::translate(&settings, "Hello", "en", "pl").await;
        assert!(res.is_err());

        settings.active_provider = "opus_mt".to_string();
        let opus_provider = TranslationManager::get_provider(&settings);
        if !crate::plugins::get_native_plugin_manager().has_translator("opus_mt_translator") {
            assert!(!opus_provider.is_available());
            let opus_res = TranslationManager::translate(&settings, "Hello", "en", "pl").await;
            assert!(opus_res.is_err());
        }
    }
}
