use super::custom_llm::CustomLlmTranslator;
use super::native_plugin::NativePluginTranslator;
use super::trait_def::TranslationProvider;
use std::future::Future;
use std::pin::Pin;

pub struct GrokTranslator {
    llm: CustomLlmTranslator,
    web: NativePluginTranslator,
    has_api_key: bool,
}

impl GrokTranslator {
    pub fn new(
        api_key: String,
        chrome_path: String,
        browser_type: String,
        port: u16,
        web_url: String,
    ) -> Self {
        let has_api_key = !api_key.trim().is_empty();
        let config_json = serde_json::json!({
            "grok_chrome_path": chrome_path,
            "grok_browser_type": browser_type,
            "grok_port": port,
            "grok_web_url": web_url,
        })
        .to_string();

        Self {
            llm: CustomLlmTranslator::new(
                "https://api.x.ai/v1".to_string(),
                api_key,
                "grok-beta".to_string(),
                Some("You are Grok, an intelligent AI translator. Translate the text accurately into the target language. Preserve line numbers and formatting.".to_string()),
            ),
            web: NativePluginTranslator::new("grok_web_translator", config_json),
            has_api_key,
        }
    }
}

impl TranslationProvider for GrokTranslator {
    fn name(&self) -> &str {
        "Grok"
    }

    fn is_available(&self) -> bool {
        self.has_api_key || self.web.is_available()
    }

    fn translate<'a>(
        &'a self,
        text: &'a str,
        from_lang: &'a str,
        to_lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<String, String>> + Send + 'a>> {
        Box::pin(async move {
            // 1. Jeśli użytkownik podał klucz x.ai API, spróbuj przez oficjalne API
            if self.has_api_key {
                if let Ok(res) = self.llm.translate(text, from_lang, to_lang).await {
                    return Ok(res);
                }
            }

            // 2. Jeśli brak klucza lub API zawiodło, spróbuj przez wtyczkę Grok Web (CDP) jeśli jest dostępna
            if self.web.is_available() {
                if let Ok(res) = self.web.translate(text, from_lang, to_lang).await {
                    return Ok(res);
                }
            }

            // 3. Fallback na Google Free jeśli żadne nie zadziałało
            let fallback = super::google_free::GoogleFreeTranslator::new();
            fallback.translate(text, from_lang, to_lang).await
        })
    }
}
