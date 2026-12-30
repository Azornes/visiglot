use super::engine::DynamicScriptEngine;

crate::define_dynamic_extension_manager!(
    manager = DynamicTranslatorManager,
    engine = DynamicScriptEngine,
    category = "translators",
    timeout_secs = 20,
    init_err = "Inicjalizacja DynamicTranslatorManager nie powiodła się",
    list_fn = get_dynamic_translators,
    reload_fn = reload_dynamic_translators,
    toggle_fn = toggle_dynamic_translator,
);

impl DynamicTranslatorManager {
    pub async fn translate_with_config(
        &self,
        id: &str,
        text: &str,
        from_lang: &str,
        to_lang: &str,
        plugin_config: Option<serde_json::Value>,
    ) -> Result<String, String> {
        let provider = self.inner.get_enabled_provider(id, "tłumacza")?;

        self.inner
            .engine()
            .execute_translate_with_config(
                provider.script_code,
                text.to_string(),
                from_lang.to_string(),
                to_lang.to_string(),
                self.inner.client().clone(),
                plugin_config,
            )
            .await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_engine_evaluate_esm() {
        let engine = DynamicScriptEngine::new();
        let client = reqwest::Client::new();
        let script = r#"
        export default {
            async translate(text, fromLang, toLang, context) {
                return `Przetłumaczono: ${text} (${fromLang} -> ${toLang})`;
            }
        };
        "#;

        let result = engine
            .execute_translate_with_config(
                script.to_string(),
                "Witaj".to_string(),
                "pl".to_string(),
                "en".to_string(),
                client,
                None,
            )
            .await;

        assert!(result.is_ok());
        assert_eq!(result.unwrap(), "Przetłumaczono: Witaj (pl -> en)");
    }

    #[tokio::test]
    async fn test_engine_evaluate_commonjs_object() {
        let engine = DynamicScriptEngine::new();
        let client = reqwest::Client::new();
        let script = r#"
        module.exports = {
            translate: function(text, fromLang, toLang, context) {
                return {
                    translatedText: "Sukces obiektu: " + text
                };
            }
        };
        "#;

        let result = engine
            .execute_translate_with_config(
                script.to_string(),
                "Test".to_string(),
                "auto".to_string(),
                "pl".to_string(),
                client,
                None,
            )
            .await;

        assert!(result.is_ok());
        assert_eq!(result.unwrap(), "Sukces obiektu: Test");
    }

    #[tokio::test]
    async fn test_engine_helpers_rot13_and_b64() {
        let engine = DynamicScriptEngine::new();
        let client = reqwest::Client::new();
        let script = r#"
        export default {
            async translate(text, fromLang, toLang, context) {
                const encoded = btoa(text);
                const decoded = atob(encoded);
                const rot = rot13(decoded);
                return rot;
            }
        };
        "#;

        let result = engine
            .execute_translate_with_config(
                script.to_string(),
                "hello".to_string(),
                "en".to_string(),
                "pl".to_string(),
                client,
                None,
            )
            .await;

        assert!(result.is_ok());
        assert_eq!(result.unwrap(), "uryyb");
    }

    #[tokio::test]
    async fn test_engine_headers_getter_structure() {
        let engine = DynamicScriptEngine::new();
        let client = reqwest::Client::new();
        let script = r#"
        export default {
            async translate(text, fromLang, toLang, context) {
                const dummyResp = {
                    headers: {
                        get: function(name) {
                            return name === "x-test" ? "success" : null;
                        }
                    }
                };
                return dummyResp.headers.get("x-test");
            }
        };
        "#;

        let result = engine
            .execute_translate_with_config(
                script.to_string(),
                "test".to_string(),
                "en".to_string(),
                "pl".to_string(),
                client,
                None,
            )
            .await;

        assert!(result.is_ok());
        assert_eq!(result.unwrap(), "success");
    }

    #[test]
    fn test_manager_discovery_of_bundled_extensions() {
        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let temp_dir = std::env::temp_dir().join(format!("test_ext_mgr_{nonce}"));
        let mgr = DynamicTranslatorManager::init_with_dir(temp_dir.clone()).unwrap();

        for id in [
            "mymemory",
            "libretranslate",
            "tartunlp",
            "gemini",
            "caiyun",
            "volcengine",
            "niutrans",
            "hy_mt3",
        ] {
            assert!(
                mgr.get_provider(id).is_some(),
                "Wtyczka '{id}' powinna zostać odnaleziona w katalogu projektu"
            );
        }

        let list = mgr.list();
        assert!(list.iter().any(|t| t.id == "mymemory"));
        assert!(list.iter().any(|t| t.id == "libretranslate"));
        assert!(list.iter().any(|t| t.id == "tartunlp"));
        assert!(list.iter().any(|t| t.id == "gemini"));
        assert!(list.iter().any(|t| t.id == "hy_mt3"));

        let _ = std::fs::remove_dir_all(temp_dir);
    }

    #[tokio::test]
    async fn test_bundled_keyed_extensions_validate_missing_keys_and_parse_in_quickjs() {
        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let temp_dir = std::env::temp_dir().join(format!("test_ext_keys_{nonce}"));
        let mgr = DynamicTranslatorManager::init_with_dir(temp_dir.clone()).unwrap();

        for (id, expected_substr) in [
            ("gemini", "Brak klucza API Google Gemini"),
            ("niutrans", "Brak klucza API NiuTrans"),
            ("caiyun", "Brak tokenu API Caiyun"),
        ] {
            let err = mgr
                .translate_with_config(id, "Hello", "en", "pl", None)
                .await
                .expect_err(&format!("{id} without key should return clear error"));
            assert!(
                err.contains(expected_substr),
                "Expected '{expected_substr}' for {id}, got: {err}"
            );
        }

        // Verify configSchema loaded from manifest.json
        let gem = mgr.list().into_iter().find(|e| e.id == "gemini").unwrap();
        assert!(
            gem.config_schema
                .as_ref()
                .map(|s| !s.is_empty())
                .unwrap_or(false),
            "gemini manifest should expose configSchema"
        );

        let _ = std::fs::remove_dir_all(&temp_dir);
    }

    #[tokio::test]
    async fn test_hy_mt3_extension_uses_user_only_prompt_glossary_and_sampling_params() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        use tokio::net::TcpListener;

        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let temp_dir = std::env::temp_dir().join(format!("test_ext_hymt3_{nonce}"));
        let mgr = DynamicTranslatorManager::init_with_dir(temp_dir.clone()).unwrap();

        let hymt3 = mgr
            .list()
            .into_iter()
            .find(|e| e.id == "hy_mt3")
            .expect("hy_mt3 manifest should be loaded");
        assert_eq!(hymt3.execution_type.as_deref(), Some("llm"));
        assert!(
            hymt3
                .config_schema
                .as_ref()
                .map(|s| s.len() >= 5)
                .unwrap_or(false),
            "hy_mt3 manifest should expose configSchema fields"
        );

        // Blank text short-circuits cleanly without network call
        let blank = mgr
            .translate_with_config("hy_mt3", "   ", "en", "pl", None)
            .await
            .expect("blank input should return empty string");
        assert_eq!(blank, "");

        // Spin up local mock OpenAI-compatible server to inspect the exact Hy-MT3 payload
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let server_handle = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut buf = Vec::new();
            let mut tmp = [0u8; 4096];
            loop {
                let n = socket.read(&mut tmp).await.unwrap();
                if n == 0 {
                    break;
                }
                buf.extend_from_slice(&tmp[..n]);
                let raw = String::from_utf8_lossy(&buf);
                if let Some(hdr_end) = raw.find("\r\n\r\n") {
                    let headers = &raw[..hdr_end];
                    let content_len = headers
                        .lines()
                        .find_map(|l| {
                            let lower = l.to_ascii_lowercase();
                            lower
                                .strip_prefix("content-length:")
                                .and_then(|v| v.trim().parse::<usize>().ok())
                        })
                        .unwrap_or(0);
                    if buf.len() >= hdr_end + 4 + content_len {
                        break;
                    }
                }
            }

            let raw = String::from_utf8_lossy(&buf).to_string();
            let body_str = raw.split("\r\n\r\n").nth(1).unwrap_or("");
            let req_json: serde_json::Value = serde_json::from_str(body_str).unwrap();

            let resp_body = serde_json::json!({
                "choices": [{
                    "message": {
                        "content": "<think>internal</think>1. {\\an8}Użyj Kondensacja Qi teraz!"
                    }
                }]
            })
            .to_string();
            let http_resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                resp_body.len(),
                resp_body
            );
            socket.write_all(http_resp.as_bytes()).await.unwrap();
            req_json
        });

        let cfg = serde_json::json!({
            "api_url": format!("http://{addr}/v1"),
            "model": "hy-mt3:1.8b",
            "temperature": "0.7",
            "top_p": "0.6",
            "top_k": "20",
            "repetition_penalty": "1.05",
            "glossary_entries": [
                {
                    "source": "Qi Condensation",
                    "target": "Kondensacja Qi",
                    "source_lang": "en",
                    "target_lang": "pl",
                    "enabled": true
                }
            ]
        });

        let translated = mgr
            .translate_with_config(
                "hy_mt3",
                "1. {\\an8}Use Qi Condensation now!",
                "en",
                "pl",
                Some(cfg),
            )
            .await
            .expect("hy_mt3 mock request should succeed");

        assert_eq!(translated, "1. {\\an8}Użyj Kondensacja Qi teraz!");

        let captured = server_handle.await.unwrap();
        let messages = captured["messages"].as_array().unwrap();
        assert_eq!(
            messages.len(),
            1,
            "Hy-MT3 should use a single user message without a system prompt"
        );
        assert_eq!(messages[0]["role"], "user");
        let prompt_content = messages[0]["content"].as_str().unwrap();
        assert!(prompt_content.contains("Polish"));
        assert!(prompt_content.contains("Qi Condensation"));
        assert!(prompt_content.contains("Kondensacja Qi"));
        assert!((captured["temperature"].as_f64().unwrap() - 0.7).abs() < 1e-6);
        assert!((captured["top_p"].as_f64().unwrap() - 0.6).abs() < 1e-6);
        assert_eq!(captured["top_k"], 20);
        assert!((captured["repetition_penalty"].as_f64().unwrap() - 1.05).abs() < 1e-6);

        let _ = std::fs::remove_dir_all(&temp_dir);
    }

    async fn run_provider_with_mock_fetch(
        script_code: &str,
        mock_fetch_js: &str,
        text: &str,
        from_lang: &str,
        to_lang: &str,
    ) -> Result<String, String> {
        use crate::dynamic_extensions::{
            call_exported_entrypoint, evaluate_module_or_script, execute_quickjs_task,
            extract_text_or_fields,
        };
        use rquickjs::Value;

        let script = script_code.to_string();
        let mock_js = mock_fetch_js.to_string();
        let text_owned = text.to_string();
        let from_owned = from_lang.to_string();
        let to_owned = to_lang.to_string();

        execute_quickjs_task(
            reqwest::Client::new(),
            "MockExtTest",
            "tłumacza",
            vec![
                ("fromLang", from_owned.clone()),
                ("toLang", to_owned.clone()),
                ("lang", to_owned.clone()),
            ],
            None,
            move |ctx| {
                ctx.eval::<(), _>(mock_js.as_str())?;
                let val = evaluate_module_or_script(ctx, &script, "translate")?;
                let context_obj: Value<'_> = ctx.globals().get("context")?;
                let res = call_exported_entrypoint(
                    ctx,
                    val,
                    &["translate"],
                    (
                        text_owned.as_str(),
                        from_owned.as_str(),
                        to_owned.as_str(),
                        context_obj,
                    ),
                )?;
                extract_text_or_fields(
                    ctx,
                    res,
                    &[
                        "translatedText",
                        "translated_text",
                        "translation",
                        "result",
                        "text",
                    ],
                    None,
                    "missing translation",
                )
            },
        )
        .await
    }

    #[tokio::test]
    async fn test_bundled_api_extensions_execute_with_mock_fetch() {
        let mymemory_js = include_str!("../../../../extensions/translators/mymemory/provider.js");
        let tartunlp_js = include_str!("../../../../extensions/translators/tartunlp/provider.js");

        let res_mm = run_provider_with_mock_fetch(
            mymemory_js,
            r#"
            context.fetch = async function(url) {
                if (url.includes("api.mymemory.translated.net")) {
                    const data = { responseData: { translatedText: "Czesc MyMemory" } };
                    return { ok: true, status: 200, body: JSON.stringify(data), json() { return data; } };
                }
                return { ok: false, status: 500, body: "", json() { return null; } };
            };
            "#,
            "Hello",
            "en",
            "pl",
        )
        .await
        .expect("mymemory mock fetch should succeed");
        assert_eq!(res_mm, "Czesc MyMemory");

        let res_tn = run_provider_with_mock_fetch(
            tartunlp_js,
            r#"
            context.fetch = async function(url) {
                if (url.includes("api.tartunlp.ai")) {
                    const data = { result: "Tere Tartu" };
                    return { ok: true, status: 200, body: JSON.stringify(data), json() { return data; } };
                }
                return { ok: false, status: 500, body: "", json() { return null; } };
            };
            "#,
            "Hello",
            "en",
            "et",
        )
        .await
        .expect("tartunlp mock fetch should succeed");
        assert_eq!(res_tn, "Tere Tartu");
    }

    #[tokio::test]
    async fn test_translator_manager_validates_missing_and_disabled_plugin() {
        let temp_dir =
            std::env::temp_dir().join(format!("test_tr_ext_val_{}", uuid::Uuid::new_v4()));
        let plugin_dir = temp_dir.join("disabled_tr");
        std::fs::create_dir_all(&plugin_dir).unwrap();
        std::fs::write(
            plugin_dir.join("manifest.json"),
            r#"{"id":"disabled_tr","name":"Disabled Tr","version":"1.0.0","description":"desc","author":"test","enabled":false}"#,
        )
        .unwrap();
        std::fs::write(
            plugin_dir.join("provider.js"),
            "export default { translate(t) { return t; } };",
        )
        .unwrap();

        let mgr = DynamicTranslatorManager::init_with_dir(temp_dir.clone()).unwrap();

        let missing_err = mgr
            .translate_with_config("nonexistent_tr_id", "hello", "en", "pl", None)
            .await
            .unwrap_err();
        assert!(missing_err.contains("Nie znaleziono wtyczki tłumacza"));

        let disabled_err = mgr
            .translate_with_config("disabled_tr", "hello", "en", "pl", None)
            .await
            .unwrap_err();
        assert!(disabled_err.contains("jest wyłączona"));

        let _ = std::fs::remove_dir_all(temp_dir);
    }

    #[test]
    fn test_dynamic_translator_provider_metadata_and_availability() {
        use super::super::provider::DynamicTranslatorProvider;
        use crate::translation::trait_def::TranslationProvider;

        let missing = DynamicTranslatorProvider::new("definitely_missing_tr_xyz");
        assert_eq!(missing.name(), "definitely_missing_tr_xyz");
        assert!(!missing.is_available());
    }
}
