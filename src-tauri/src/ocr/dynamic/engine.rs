use crate::dynamic_extensions::{
    evaluate_module_or_script, js_error, setup_common_js_globals,
};
use rquickjs::{CatchResultExt, Context, Ctx, Function, Result as QResult, Runtime, Value};

#[derive(Clone, Default)]
pub struct DynamicOcrScriptEngine;

impl DynamicOcrScriptEngine {
    pub fn new() -> Self {
        Self
    }

    pub async fn execute_recognize(
        &self,
        script_code: String,
        image_base64: String,
        lang: String,
        client: reqwest::Client,
    ) -> Result<String, String> {
        tokio::task::spawn_blocking(move || {
            let rt = Runtime::new().map_err(|e| format!("Błąd tworzenia QuickJS runtime: {e}"))?;
            let ctx = Context::full(&rt).map_err(|e| format!("Błąd tworzenia kontekstu QuickJS: {e}"))?;

            let result = ctx.with(|ctx| {
                let captcha_token = super::get_captcha_token();
                setup_common_js_globals(
                    &ctx,
                    &client,
                    "DynamicOcrJS",
                    &[("lang", &lang)],
                    captcha_token.as_deref(),
                )
                .map_err(|e| format!("Błąd konfiguracji globals QuickJS OCR: {e}"))?;

                evaluate_ocr_script(&ctx, &script_code, &image_base64, &lang)
                    .catch(&ctx)
                    .map_err(|e| e.to_string())
            });

            drop(ctx);
            rt.run_gc();

            result.map_err(|e| format!("Błąd wykonania skryptu OCR: {e}"))
        })
        .await
        .map_err(|e| format!("Błąd wątku roboczego QuickJS: {e}"))?
    }
}

fn evaluate_ocr_script<'js>(
    ctx: &Ctx<'js>,
    script: &str,
    image_base64: &str,
    lang: &str,
) -> QResult<String> {
    let ocr_val = evaluate_module_or_script(ctx, script, "recognize")?;
    let context_obj: Value<'js> = ctx.globals().get("context")?;

    let call_res = if let Some(func) = ocr_val.as_function() {
        func.call::<_, Value<'js>>((image_base64, lang, context_obj))?
    } else if let Some(obj) = ocr_val.as_object() {
        if let Ok(rec_func) = obj.get::<_, Function>("recognize") {
            rec_func.call::<_, Value<'js>>((image_base64, lang, context_obj))?
        } else if let Ok(rec_func) = obj.get::<_, Function>("ocr") {
            rec_func.call::<_, Value<'js>>((image_base64, lang, context_obj))?
        } else {
            return js_error(ctx, "Eksportowany obiekt wtyczki nie posiada metody 'recognize'");
        }
    } else {
        return js_error(
            ctx,
            "Skrypt wtyczki OCR nie eksportuje funkcji ani obiektu z metodą 'recognize'",
        );
    };

    let final_value = if let Some(promise) = call_res.as_promise() {
        promise.finish::<Value<'js>>()?
    } else {
        call_res
    };

    if let Some(obj) = final_value.as_object() {
        if obj.contains_key("lines").unwrap_or(false) {
            let json_fn: Function = ctx.eval("JSON.stringify")?;
            let json_str: String = json_fn.call((obj.clone(),))?;
            return Ok(json_str);
        }
        if let Ok(t) = obj.get::<_, String>("recognizedText") {
            return Ok(t);
        }
        if let Ok(t) = obj.get::<_, String>("recognized_text") {
            return Ok(t);
        }
        if let Ok(t) = obj.get::<_, String>("text") {
            return Ok(t);
        }
        if let Ok(t) = obj.get::<_, String>("content") {
            return Ok(t);
        }
    }

    if let Some(s) = final_value.as_string() {
        return s.to_string();
    }

    js_error(
        ctx,
        "Metoda 'recognize' musi zwrócić string lub obiekt z polem 'recognizedText' / 'text'",
    )
}
