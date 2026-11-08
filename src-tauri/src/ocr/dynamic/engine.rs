use crate::dynamic_extensions::{
    call_exported_entrypoint, evaluate_module_or_script, execute_quickjs_task,
    extract_text_or_fields,
};
use rquickjs::{Ctx, Result as QResult, Value};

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
        let captcha_token = super::get_captcha_token();
        let lang_clone = lang.clone();
        execute_quickjs_task(
            client,
            "DynamicOcrJS",
            "OCR",
            vec![("lang", lang_clone)],
            captcha_token,
            move |ctx| evaluate_ocr_script(ctx, &script_code, &image_base64, &lang),
        )
        .await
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

    let final_val = call_exported_entrypoint(
        ctx,
        ocr_val,
        &["recognize", "ocr"],
        (image_base64, lang, context_obj),
    )?;

    extract_text_or_fields(
        ctx,
        final_val,
        &["recognizedText", "recognized_text", "text", "content"],
        Some("lines"),
        "Metoda 'recognize' musi zwrócić string lub obiekt z polem 'recognizedText' / 'text'",
    )
}
