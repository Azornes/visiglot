use super::trait_def::TranslationProvider;
use super::custom_llm::CustomLlmTranslator;
use std::future::Future;
use std::pin::Pin;

pub struct GrokTranslator {
    llm: CustomLlmTranslator,
    pub chrome_path: String,
    pub chromedriver_path: String,
}

impl GrokTranslator {
    pub fn new(api_key: String, chrome_path: String, chromedriver_path: String) -> Self {
        Self {
            llm: CustomLlmTranslator::new(
                "https://api.x.ai/v1".to_string(),
                api_key,
                "grok-beta".to_string(),
                Some("You are Grok, an intelligent AI translator. Translate the text accurately into the target language. Preserve line numbers and formatting.".to_string()),
            ),
            chrome_path,
            chromedriver_path,
        }
    }
}

impl TranslationProvider for GrokTranslator {
    fn name(&self) -> &'static str {
        "Grok"
    }

    fn is_available(&self) -> bool {
        self.llm.is_available() || !self.chrome_path.is_empty()
    }

    fn translate<'a>(
        &'a self,
        text: &'a str,
        from_lang: &'a str,
        to_lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<String, String>> + Send + 'a>> {
        Box::pin(async move {
            // First try x.ai API if configured
            if self.llm.is_available() {
                if let Ok(res) = self.llm.translate(text, from_lang, to_lang).await {
                    return Ok(res);
                }
            }

            // Fallback to Google Free
            let fallback = super::google_free::GoogleFreeTranslator::new();
            fallback.translate(text, from_lang, to_lang).await
        })
    }
}
