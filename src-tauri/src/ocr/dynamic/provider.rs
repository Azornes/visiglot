use super::manager::get_manager;
use crate::ocr::trait_def::OcrProvider;
use std::future::Future;
use std::pin::Pin;

pub struct DynamicOcrProvider {
    pub id: String,
    pub name: String,
    pub plugin_config: Option<serde_json::Value>,
}

impl DynamicOcrProvider {
    pub fn new(id: &str) -> Self {
        Self::with_config(id, None)
    }

    pub fn with_config(id: &str, plugin_config: Option<serde_json::Value>) -> Self {
        Self {
            id: id.to_string(),
            name: get_manager().resolve_provider_name(id),
            plugin_config,
        }
    }
}

impl OcrProvider for DynamicOcrProvider {
    fn name(&self) -> &str {
        &self.name
    }

    fn is_available(&self) -> bool {
        get_manager().is_provider_enabled(&self.id)
    }

    fn recognize<'a>(
        &'a self,
        image_bytes: &'a [u8],
        lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<String, String>> + Send + 'a>> {
        Box::pin(async move {
            let raw = get_manager()
                .recognize_with_config(&self.id, image_bytes, lang, self.plugin_config.clone())
                .await?;
            Ok(crate::ocr::color_analysis::extract_ocr_text(&raw))
        })
    }

    fn recognize_structured<'a>(
        &'a self,
        image_bytes: &'a [u8],
        lang: &'a str,
    ) -> Pin<
        Box<
            dyn Future<Output = Result<crate::ocr::trait_def::OcrStructuredResult, String>>
                + Send
                + 'a,
        >,
    > {
        Box::pin(async move {
            let raw = get_manager()
                .recognize_with_config(&self.id, image_bytes, lang, self.plugin_config.clone())
                .await?;
            Ok(crate::ocr::color_analysis::parse_and_enrich_structured_result(&raw, image_bytes))
        })
    }
}
