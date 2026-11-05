pub mod custom_llm;
pub mod deepl;
pub mod google_free;
pub mod grok;
pub mod languages;
pub mod multi;
pub mod trait_def;

pub use custom_llm::CustomLlmTranslator;
pub use deepl::DeepLTranslator;
pub use google_free::GoogleFreeTranslator;
pub use grok::GrokTranslator;
pub use languages::{get_available_languages, normalize_language_code};
pub use multi::MultiTranslators;
pub use trait_def::TranslationProvider;

use crate::config::TranslationSettings;

pub struct TranslationManager;

impl TranslationManager {
    pub fn get_provider(settings: &TranslationSettings) -> Box<dyn TranslationProvider> {
        match settings.active_provider.as_str() {
            "DeepL" => Box::new(DeepLTranslator::new(settings.deepl_api_key.clone())),
            "OpenAI" | "ChatGPT" | "CustomLLM" => Box::new(CustomLlmTranslator::new(
                settings.openai_api_url.clone(),
                settings.openai_api_key.clone(),
                settings.openai_model.clone(),
                None,
            )),
            "Grok" => Box::new(GrokTranslator::new(
                settings.openai_api_key.clone(),
                settings.grok_chrome_path.clone(),
                settings.grok_chromedriver_path.clone(),
            )),
            "Multi" | "Bing" | "MyMemory" => {
                Box::new(MultiTranslators::new("MyMemory".to_string()))
            }
            _ => Box::new(GoogleFreeTranslator::new()),
        }
    }

    pub async fn translate(
        settings: &TranslationSettings,
        text: &str,
        from_lang: &str,
        to_lang: &str,
    ) -> Result<String, String> {
        if settings.active_provider == "Disabled" {
            return Ok(text.to_string());
        }

        let provider = Self::get_provider(settings);
        provider.translate(text, from_lang, to_lang).await
    }
}
