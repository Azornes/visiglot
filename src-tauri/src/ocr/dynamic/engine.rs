use crate::dynamic_extensions::{
    call_exported_entrypoint, evaluate_module_or_script, execute_quickjs_task,
    extract_text_or_fields, inject_plugin_config,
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
        self.execute_recognize_with_config(script_code, image_base64, lang, client, None).await
    }

    pub async fn execute_recognize_with_config(
        &self,
        script_code: String,
        image_base64: String,
        lang: String,
        client: reqwest::Client,
        plugin_config: Option<serde_json::Value>,
    ) -> Result<String, String> {
        let captcha_token = super::get_captcha_token();
        let lang_clone = lang.clone();
        execute_quickjs_task(
            client,
            "DynamicOcrJS",
            "OCR",
            vec![("lang", lang_clone)],
            captcha_token,
            move |ctx| {
                if let Some(cfg) = plugin_config.as_ref() {
                    inject_plugin_config(ctx, cfg)?;
                }
                evaluate_ocr_script(ctx, &script_code, &image_base64, &lang)
            },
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

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_ocr_engine_esm() {
        let engine = DynamicOcrScriptEngine::new();
        let client = reqwest::Client::new();
        let script = r#"
        export default {
            async recognize(imageBase64, lang, context) {
                return `Rozpoznano tekst (${lang}): ${imageBase64}`;
            }
        };
        "#;

        let res = engine
            .execute_recognize(
                script.to_string(),
                "b64data".to_string(),
                "pl".to_string(),
                client,
            )
            .await;
        assert!(res.is_ok());
        assert_eq!(res.unwrap(), "Rozpoznano tekst (pl): b64data");
    }

    #[tokio::test]
    async fn test_ocr_engine_with_config() {
        let engine = DynamicOcrScriptEngine::new();
        let client = reqwest::Client::new();
        let script = r#"
        export default {
            async recognize(imageBase64, lang, context) {
                const key = context.apiKey || (context.config && context.config.api_key);
                return `Key: ${key}, img: ${imageBase64}`;
            }
        };
        "#;

        let cfg = serde_json::json!({
            "api_key": "custom_key_123"
        });

        let res = engine
            .execute_recognize_with_config(
                script.to_string(),
                "imgdata".to_string(),
                "en".to_string(),
                client,
                Some(cfg),
            )
            .await;
        assert!(res.is_ok());
        assert_eq!(res.unwrap(), "Key: custom_key_123, img: imgdata");
    }
}
