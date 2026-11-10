pub mod dynamic;
pub mod languages;
pub mod native_plugin;
pub mod trait_def;

pub use dynamic::{DynamicExtensionInfo, DynamicTranslatorManager, DynamicTranslatorProvider};
pub use languages::{get_available_languages, normalize_canonical_code};
pub use native_plugin::NativePluginTranslator;
pub use trait_def::TranslationProvider;

use crate::config::TranslationSettings;

pub struct TranslationManager;

impl TranslationManager {
    pub fn get_provider(settings: &TranslationSettings) -> Box<dyn TranslationProvider> {
        Self::get_provider_with_prompt(settings, None)
    }

    pub fn get_provider_with_prompt(
        settings: &TranslationSettings,
        system_prompt: Option<String>,
    ) -> Box<dyn TranslationProvider> {
        let active = settings.active_provider.as_str();

        let config_json = if let Some(sys_prompt) = system_prompt {
            let mut val = serde_json::to_value(settings).unwrap_or_default();
            if let Some(obj) = val.as_object_mut() {
                obj.insert("custom_prompt".to_string(), serde_json::Value::String(sys_prompt.clone()));
                obj.insert("system_prompt".to_string(), serde_json::Value::String(sys_prompt));
            }
            serde_json::to_string(&val).unwrap_or_default()
        } else {
            serde_json::to_string(settings).unwrap_or_default()
        };

        // 0. Sprawdź, czy to wtyczka natywna .dll z prefiksem (np. "plugin:google_free_translator")
        let native_mgr = crate::plugins::get_native_plugin_manager();
        if let Some(stripped) = active.strip_prefix("plugin:") {
            return Box::new(NativePluginTranslator::new(stripped, config_json));
        }

        // 1. Sprawdź, czy to wtyczka dynamiczna JS z prefiksem (np. "dynamic:bing")
        if let Some(stripped) = active.strip_prefix("dynamic:") {
            return Box::new(DynamicTranslatorProvider::new(stripped));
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
            other => {
                let lower = other.to_ascii_lowercase();
                if dynamic::get_manager().get_translator(&lower).is_some() {
                    Box::new(DynamicTranslatorProvider::new(&lower))
                } else if native_mgr.has_translator(other) {
                    Box::new(NativePluginTranslator::new(other, config_json))
                } else {
                    Box::new(NativePluginTranslator::new("google_free_translator", config_json))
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
        Self::translate_with_prompt(settings, text, from_lang, to_lang, None).await
    }

    pub async fn translate_with_prompt(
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

        let provider = Self::get_provider_with_prompt(settings, system_prompt);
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
}
