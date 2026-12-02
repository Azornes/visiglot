use crate::dynamic_extensions::{
    call_exported_entrypoint, execute_js_plugin_call, JsPluginCallSpec,
};

#[derive(Clone, Default)]
pub struct DynamicOcrScriptEngine;

const OCR_CALL_SPEC: JsPluginCallSpec = JsPluginCallSpec {
    log_tag: "DynamicOcrJS",
    error_label: "OCR",
    fallback_fn_name: "recognize",
    result_fields: &["recognizedText", "recognized_text", "text", "content"],
    serialize_if_key: Some("lines"),
    missing_result_err: "Metoda 'recognize' musi zwrócić string lub obiekt z polem 'recognizedText' / 'text'",
};

impl DynamicOcrScriptEngine {
    pub fn new() -> Self {
        Self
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
        execute_js_plugin_call(
            client,
            script_code,
            vec![("lang", lang_clone)],
            captcha_token,
            plugin_config,
            OCR_CALL_SPEC,
            move |ctx, ocr_val, context_obj| {
                call_exported_entrypoint(
                    ctx,
                    ocr_val,
                    &["recognize", "ocr"],
                    (image_base64.as_str(), lang.as_str(), context_obj),
                )
            },
        )
        .await
    }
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
            .execute_recognize_with_config(
                script.to_string(),
                "b64data".to_string(),
                "pl".to_string(),
                client,
                None,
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

    #[tokio::test]
    async fn test_ocr_engine_extracts_object_and_lines() {
        let engine = DynamicOcrScriptEngine::new();
        let client = reqwest::Client::new();

        let obj_script = r#"
        export default {
            async recognize() {
                return { recognizedText: "Object text" };
            }
        };
        "#;
        let obj_res = engine
            .execute_recognize_with_config(
                obj_script.to_string(),
                "b64".to_string(),
                "en".to_string(),
                client.clone(),
                None,
            )
            .await
            .unwrap();
        assert_eq!(obj_res, "Object text");

        let lines_script = r#"
        export default {
            async ocr() {
                return { lines: [{ text: "Line 1" }] };
            }
        };
        "#;
        let lines_res = engine
            .execute_recognize_with_config(
                lines_script.to_string(),
                "b64".to_string(),
                "en".to_string(),
                client,
                None,
            )
            .await
            .unwrap();
        assert!(lines_res.contains("\"lines\""));
        assert!(lines_res.contains("Line 1"));
    }
}
