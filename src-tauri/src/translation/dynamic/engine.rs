use crate::dynamic_extensions::{
    JsPluginCallSpec, call_exported_entrypoint, execute_js_plugin_call,
};

#[derive(Clone, Default)]
pub struct DynamicScriptEngine;

const TRANSLATE_CALL_SPEC: JsPluginCallSpec = JsPluginCallSpec {
    log_tag: "DynamicTranslatorJS",
    error_label: "tłumacza",
    fallback_fn_name: "translate",
    result_fields: &[
        "translatedText",
        "translated_text",
        "translation",
        "result",
        "text",
    ],
    serialize_if_key: None,
    missing_result_err: "Metoda 'translate' musi zwrócić string lub obiekt z polem 'translatedText' / 'result'",
};

impl DynamicScriptEngine {
    pub fn new() -> Self {
        Self
    }

    pub async fn execute_translate_with_config(
        &self,
        script_code: String,
        text: String,
        from_lang: String,
        to_lang: String,
        client: reqwest::Client,
        plugin_config: Option<serde_json::Value>,
    ) -> Result<String, String> {
        let from_lang_clone = from_lang.clone();
        let to_lang_clone = to_lang.clone();
        execute_js_plugin_call(
            client,
            script_code,
            vec![
                ("fromLang", from_lang_clone),
                ("toLang", to_lang_clone.clone()),
                ("lang", to_lang_clone),
            ],
            None,
            plugin_config,
            TRANSLATE_CALL_SPEC,
            move |ctx, translator_val, context_obj| {
                call_exported_entrypoint(
                    ctx,
                    translator_val,
                    &["translate"],
                    (
                        text.as_str(),
                        from_lang.as_str(),
                        to_lang.as_str(),
                        context_obj,
                    ),
                )
            },
        )
        .await
    }
}
