use crate::dynamic_extensions::{
    evaluate_module_or_script, execute_quickjs_task, js_error, resolve_possible_promise,
};
use rquickjs::{Ctx, Function, Result as QResult, Value};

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
            move |ctx| evaluate_translate_script(ctx, &script_code, &text, &from_lang, &to_lang),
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

    let call_res = if let Some(func) = translator_val.as_function() {
        func.call::<_, Value<'js>>((text, from_lang, to_lang, context_obj))?
    } else if let Some(obj) = translator_val.as_object() {
        if let Ok(translate_func) = obj.get::<_, Function>("translate") {
            translate_func.call::<_, Value<'js>>((text, from_lang, to_lang, context_obj))?
        } else {
            return js_error(ctx, "Eksportowany obiekt wtyczki nie posiada metody 'translate'");
        }
    } else {
        return js_error(
            ctx,
            "Skrypt wtyczki nie eksportuje funkcji ani obiektu z metodą 'translate'",
        );
    };

    let final_value = resolve_possible_promise(call_res)?;

    if let Some(s) = final_value.as_string() {
        return s.to_string();
    }

    if let Some(obj) = final_value.as_object() {
        if let Ok(t) = obj.get::<_, String>("translatedText") {
            return Ok(t);
        }
        if let Ok(t) = obj.get::<_, String>("translated_text") {
            return Ok(t);
        }
        if let Ok(t) = obj.get::<_, String>("translation") {
            return Ok(t);
        }
        if let Ok(t) = obj.get::<_, String>("result") {
            return Ok(t);
        }
        if let Ok(t) = obj.get::<_, String>("text") {
            return Ok(t);
        }
    }

    js_error(
        ctx,
        "Metoda 'translate' musi zwrócić string lub obiekt z polem 'translatedText' / 'result'",
    )
}
