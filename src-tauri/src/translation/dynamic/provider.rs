use super::manager::get_manager;
use crate::translation::trait_def::TranslationProvider;
use std::future::Future;
use std::pin::Pin;

pub struct DynamicTranslatorProvider {
    pub id: String,
    pub name: String,
    pub plugin_config: Option<serde_json::Value>,
}

impl DynamicTranslatorProvider {
    pub fn new(id: &str) -> Self {
        Self::with_config(id, None)
    }

    pub fn with_config(id: &str, plugin_config: Option<serde_json::Value>) -> Self {
        let name = if let Some(p) = get_manager().get_translator(id) {
            p.manifest.name
        } else {
            id.to_string()
        };

        Self {
            id: id.to_string(),
            name,
            plugin_config,
        }
    }
}

impl TranslationProvider for DynamicTranslatorProvider {
    fn name(&self) -> &str {
        &self.name
    }

    fn is_available(&self) -> bool {
        get_manager()
            .get_translator(&self.id)
            .map(|p| p.manifest.enabled)
            .unwrap_or(false)
    }

    fn translate<'a>(
        &'a self,
        text: &'a str,
        from_lang: &'a str,
        to_lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<String, String>> + Send + 'a>> {
        Box::pin(async move {
            get_manager()
                .translate_with_config(&self.id, text, from_lang, to_lang, self.plugin_config.clone())
                .await
        })
    }
}
