pub mod cdp_browser;
pub mod custom_llm;
pub mod deepl;
pub mod dynamic;
pub mod google_free;
pub mod grok;
pub mod grok_web;
pub mod languages;
pub mod native_plugin;
pub mod trait_def;

pub use cdp_browser::{CdpBrowserManager, GrokWebStatus};
pub use custom_llm::CustomLlmTranslator;
pub use deepl::DeepLTranslator;
pub use dynamic::{DynamicExtensionInfo, DynamicTranslatorManager, DynamicTranslatorProvider};
pub use google_free::GoogleFreeTranslator;
pub use grok::GrokTranslator;
pub use grok_web::GrokWebTranslator;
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

        // 0. Sprawdź, czy to wtyczka natywna .dll (np. "plugin:grok_translator_plugin" lub po nazwie/ID)
        let native_mgr = crate::plugins::get_native_plugin_manager();
        let native_id = if let Some(stripped) = active.strip_prefix("plugin:") {
            Some(stripped)
        } else if native_mgr.has_translator(active) {
            Some(active)
        } else {
            None
        };

        let config_json = serde_json::to_string(settings).unwrap_or_default();

        if let Some(id) = native_id {
            return Box::new(NativePluginTranslator::new(id, config_json));
        }

        // 1. Sprawdź, czy to wtyczka dynamiczna (np. "dynamic:bing" lub po ID "bing")
        let dynamic_id = if let Some(stripped) = active.strip_prefix("dynamic:") {
            Some(stripped)
        } else if dynamic::get_manager().get_translator(active).is_some() {
            Some(active)
        } else {
            None
        };

        if let Some(id) = dynamic_id {
            return Box::new(DynamicTranslatorProvider::new(id));
        }

        match active {
            "GoogleFree" => {
                if native_mgr.has_translator("google_free_translator") {
                    Box::new(NativePluginTranslator::new("google_free_translator", config_json))
                } else {
                    Box::new(GoogleFreeTranslator::new())
                }
            }
            "DeepL" => {
                if native_mgr.has_translator("deepl_translator") {
                    Box::new(NativePluginTranslator::new("deepl_translator", config_json))
                } else {
                    Box::new(DeepLTranslator::new(settings.deepl_api_key.clone()))
                }
            }
            "OpenAI" | "ChatGPT" | "CustomLLM" => {
                if native_mgr.has_translator("custom_llm_translator") {
                    Box::new(NativePluginTranslator::new("custom_llm_translator", config_json))
                } else {
                    Box::new(CustomLlmTranslator::new(
                        settings.openai_api_url.clone(),
                        settings.openai_api_key.clone(),
                        settings.openai_model.clone(),
                        system_prompt,
                    ))
                }
            }
            "GrokWeb" => {
                Box::new(GrokWebTranslator::new_with_prompt(
                    settings.grok_browser_type.clone(),
                    settings.grok_chrome_path.clone(),
                    settings.grok_port,
                    settings.grok_web_url.clone(),
                    system_prompt,
                ))
            }
            "Grok" => {
                if native_mgr.has_translator("grok_translator") {
                    Box::new(NativePluginTranslator::new("grok_translator", config_json))
                } else if native_mgr.has_translator("grok_translator_plugin") {
                    Box::new(NativePluginTranslator::new("grok_translator_plugin", config_json))
                } else {
                    Box::new(GrokTranslator::new(
                        settings.openai_api_key.clone(),
                        settings.grok_chrome_path.clone(),
                        settings.grok_browser_type.clone(),
                        settings.grok_port,
                        settings.grok_web_url.clone(),
                    ))
                }
            }
            "Multi" | "MyMemory" => Box::new(DynamicTranslatorProvider::new("mymemory")),
            "Bing" => Box::new(DynamicTranslatorProvider::new("bing")),
            "Lingva" => Box::new(DynamicTranslatorProvider::new("lingva")),
            "Reverso" => Box::new(DynamicTranslatorProvider::new("reverso")),
            "LibreTranslate" => Box::new(DynamicTranslatorProvider::new("libretranslate")),
            "TartuNLP" => Box::new(DynamicTranslatorProvider::new("tartunlp")),
            "Yandex" => Box::new(DynamicTranslatorProvider::new("yandex")),
            "DuckDuckGo" | "DuckDuckGoLLM" => Box::new(DynamicTranslatorProvider::new("duckduckgo")),
            "Gemini" => Box::new(DynamicTranslatorProvider::new("gemini")),
            "Fallback" => Box::new(DynamicTranslatorProvider::new("fallback")),
            "Papago" | "NaverPapago" => Box::new(DynamicTranslatorProvider::new("papago")),
            "TranSmart" | "Tencent" | "Transmart" => Box::new(DynamicTranslatorProvider::new("transmart")),
            "Baidu" | "BaiduFanyi" => Box::new(DynamicTranslatorProvider::new("baidu")),
            "Caiyun" => Box::new(DynamicTranslatorProvider::new("caiyun")),
            "Youdao" => Box::new(DynamicTranslatorProvider::new("youdao")),
            "Volcengine" | "Volcano" => Box::new(DynamicTranslatorProvider::new("volcengine")),
            "NiuTrans" => Box::new(DynamicTranslatorProvider::new("niutrans")),
            "Alibaba" => Box::new(DynamicTranslatorProvider::new("alibaba")),
            "Pons" => Box::new(DynamicTranslatorProvider::new("pons")),
            "Linguee" => Box::new(DynamicTranslatorProvider::new("linguee")),
            "QCRI" => Box::new(DynamicTranslatorProvider::new("qcri")),
            "Cambridge" => Box::new(DynamicTranslatorProvider::new("cambridge")),
            _ => {
                if native_mgr.has_translator("google_free_translator") {
                    Box::new(NativePluginTranslator::new("google_free_translator", config_json))
                } else {
                    Box::new(GoogleFreeTranslator::new())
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
        if settings.active_provider == "Disabled" {
            return Ok(text.to_string());
        }

        let provider = Self::get_provider_with_prompt(settings, system_prompt);
        provider.translate(text, from_lang, to_lang).await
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
        assert!(provider.is_available());
    }

    #[test]
    fn test_get_provider_with_prompt_grok_web() {
        let mut settings = TranslationSettings::default();
        settings.active_provider = "GrokWeb".to_string();

        let provider = TranslationManager::get_provider_with_prompt(
            &settings,
            Some("Specialized grok subtitle prompt".to_string()),
        );
        assert_eq!(provider.name(), "GrokWeb");
    }
}
