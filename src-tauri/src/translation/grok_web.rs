use super::cdp_browser::CdpBrowserManager;
use super::trait_def::TranslationProvider;
use std::future::Future;
use std::pin::Pin;

pub struct GrokWebTranslator {
    pub browser_type: String,
    pub custom_browser_path: String,
    pub port: u16,
    pub target_url: String,
    pub system_prompt: Option<String>,
}

impl GrokWebTranslator {
    pub fn new(
        browser_type: String,
        custom_browser_path: String,
        port: u16,
        target_url: String,
    ) -> Self {
        Self::new_with_prompt(browser_type, custom_browser_path, port, target_url, None)
    }

    pub fn new_with_prompt(
        browser_type: String,
        custom_browser_path: String,
        port: u16,
        target_url: String,
        system_prompt: Option<String>,
    ) -> Self {
        Self {
            browser_type,
            custom_browser_path,
            port: if port == 0 { 9222 } else { port },
            target_url: if target_url.trim().is_empty() {
                "https://grok.com".to_string()
            } else {
                target_url
            },
            system_prompt,
        }
    }
}

impl TranslationProvider for GrokWebTranslator {
    fn name(&self) -> &str {
        "GrokWeb"
    }

    fn is_available(&self) -> bool {
        CdpBrowserManager::detect_browser_path(&self.browser_type, &self.custom_browser_path).is_some()
    }

    fn translate<'a>(
        &'a self,
        text: &'a str,
        from_lang: &'a str,
        to_lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<String, String>> + Send + 'a>> {
        Box::pin(async move {
            let prompt = if let Some(sys) = &self.system_prompt {
                format!(
                    "{}\n\nTranslate the following numbered lines into {}. Keep the exact same numbering format (1., 2., 3., etc.). Return ONLY the numbered translations, nothing else:\n\n{}",
                    sys, to_lang, text
                )
            } else if text.contains("\n1.") || text.starts_with("1.") {
                // Paczka napisów z numeracją linii
                format!(
                    "Translate the following numbered lines into {}. Keep the exact same numbering format (1., 2., 3., etc.). Return ONLY the numbered translations, nothing else:\n\n{}",
                    to_lang, text
                )
            } else {
                // Zwykłe tłumaczenie pojedynczego tekstu / OCR
                format!(
                    "Translate the following text accurately from {} to {}. Return ONLY the translation, with no explanation or extra notes:\n\n{}",
                    from_lang, to_lang, text
                )
            };

            CdpBrowserManager::send_prompt_and_wait(
                &self.browser_type,
                &self.custom_browser_path,
                self.port,
                &self.target_url,
                &prompt,
                180,
            )
            .await
        })
    }
}
