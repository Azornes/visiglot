use crate::dynamic_extensions::{
    call_exported_entrypoint, evaluate_module_or_script, execute_quickjs_task,
    extract_text_or_fields, inject_plugin_config,
};
use rquickjs::{Ctx, Result as QResult, Value};

#[derive(Clone, Default)]
pub struct DynamicScriptEngine;

impl DynamicScriptEngine {
    pub fn new() -> Self {
        Self
    }

    pub async fn execute_translate(
        &self,
        script_code: String,
        text: String,
        from_lang: String,
        to_lang: String,
        client: reqwest::Client,
    ) -> Result<String, String> {
        self.execute_translate_with_config(script_code, text, from_lang, to_lang, client, None)
            .await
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
        execute_quickjs_task(
            client,
            "DynamicTranslatorJS",
            "tłumacza",
            vec![
                ("fromLang", from_lang_clone),
                ("toLang", to_lang_clone.clone()),
                ("lang", to_lang_clone),
            ],
            None,
            move |ctx| {
                if let Some(cfg) = plugin_config.as_ref() {
                    inject_plugin_config(ctx, cfg)?;
                }
                evaluate_translate_script(ctx, &script_code, &text, &from_lang, &to_lang)
            },
        )
        .await
    }
}

fn evaluate_translate_script<'js>(
    ctx: &Ctx<'js>,
    script: &str,
    text: &str,
    from_lang: &str,
    to_lang: &str,
) -> QResult<String> {
    let translator_val = evaluate_module_or_script(ctx, script, "translate")?;
    let context_obj: Value<'js> = ctx.globals().get("context")?;

    let final_val = call_exported_entrypoint(
        ctx,
        translator_val,
        &["translate"],
        (text, from_lang, to_lang, context_obj),
    )?;

    extract_text_or_fields(
        ctx,
        final_val,
        &["translatedText", "translated_text", "translation", "result", "text"],
        None,
        "Metoda 'translate' musi zwrócić string lub obiekt z polem 'translatedText' / 'result'",
    )
}
