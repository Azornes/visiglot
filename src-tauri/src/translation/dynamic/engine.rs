use crate::dynamic_extensions::{
    evaluate_module_or_script, js_error, setup_common_js_globals,
};
use rquickjs::{CatchResultExt, Context, Ctx, Function, Result as QResult, Runtime, Value};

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
        tokio::task::spawn_blocking(move || {
            let rt = Runtime::new().map_err(|e| format!("Błąd tworzenia QuickJS runtime: {e}"))?;
            let ctx = Context::full(&rt).map_err(|e| format!("Błąd tworzenia kontekstu QuickJS: {e}"))?;

            let result = ctx.with(|ctx| {
                setup_common_js_globals(
                    &ctx,
                    &client,
                    "DynamicTranslatorJS",
                    &[
                        ("fromLang", &from_lang),
                        ("toLang", &to_lang),
                        ("lang", &to_lang),
                    ],
                    None,
                )
                .map_err(|e| format!("Błąd konfiguracji globals QuickJS: {e}"))?;

                evaluate_translate_script(&ctx, &script_code, &text, &from_lang, &to_lang)
                    .catch(&ctx)
                    .map_err(|e| e.to_string())
            });

            drop(ctx);
            rt.run_gc();

            result.map_err(|e| format!("Błąd wykonania skryptu tłumacza: {e}"))
        })
        .await
        .map_err(|e| format!("Błąd wątku roboczego QuickJS: {e}"))?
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

    let final_value = if let Some(promise) = call_res.as_promise() {
        promise.finish::<Value<'js>>()?
    } else {
        call_res
    };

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
