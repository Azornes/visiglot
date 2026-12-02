use crate::plugins::{get_native_plugin_manager, run_native_plugin_task};
use crate::translation::trait_def::TranslationProvider;
use abi_stable::std_types::RStr;
use std::future::Future;
use std::pin::Pin;

pub struct NativePluginTranslator {
    plugin_id: String,
    config_json: String,
}

impl NativePluginTranslator {
    pub fn new(plugin_id: impl Into<String>, config_json: impl Into<String>) -> Self {
        Self {
            plugin_id: plugin_id.into(),
            config_json: config_json.into(),
        }
    }
}

impl TranslationProvider for NativePluginTranslator {
    fn name(&self) -> &str {
        &self.plugin_id
    }

    fn is_available(&self) -> bool {
        get_native_plugin_manager().has_translator(&self.plugin_id)
    }

    fn translate<'a>(
        &'a self,
        text: &'a str,
        from_lang: &'a str,
        to_lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<String, String>> + Send + 'a>> {
        let plugin_id = self.plugin_id.clone();
        let config_json = self.config_json.clone();
        let text_owned = text.to_string();
        let from_owned = from_lang.to_string();
        let to_owned = to_lang.to_string();

        Box::pin(async move {
            run_native_plugin_task(
                plugin_id,
                config_json,
                "Nie znaleziono wtyczki tłumacza",
                "Błąd zadania wtyczki natywnej",
                |mgr, id| mgr.create_translator(id),
                |engine, cfg| engine.init(cfg),
                move |engine| {
                    Ok(engine.translate(
                        RStr::from(text_owned.as_str()),
                        RStr::from(from_owned.as_str()),
                        RStr::from(to_owned.as_str()),
                    ))
                },
            )
            .await
        })
    }
}
