pub mod loader;
pub mod manager;
pub mod manifest;
pub mod runtime;
pub mod store;

pub use loader::{
    default_extensions_dir, load_single_extension, project_extensions_dir,
    save_extension_manifest, LoadedDynamicExtension,
};
pub use manager::DynamicExtensionManager;
pub use manifest::{DynamicExtensionInfo, DynamicExtensionManifest};
pub use runtime::{
    call_exported_entrypoint, evaluate_module_or_script, execute_js_plugin_call,
    execute_quickjs_task, extract_text_or_fields, inject_plugin_config, js_error,
    resolve_possible_promise, setup_common_js_globals, JsPluginCallSpec, DEFAULT_USER_AGENT,
};
pub use store::DynamicExtensionStore;

#[cfg(test)]
mod tests {
    use super::*;
    use rquickjs::{Context, Runtime};

    #[test]
    fn test_manifest_deserialization() {
        let json = r#"{
            "id": "test_ext",
            "name": "Test Extension",
            "version": "1.2.3",
            "description": "Test Desc",
            "author": "Tester",
            "enabled": true,
            "priority": 50,
            "supportedLanguages": ["pl", "en"]
        }"#;

        let manifest: DynamicExtensionManifest = serde_json::from_str(json).expect("valid manifest");
        assert_eq!(manifest.id, "test_ext");
        assert_eq!(manifest.name, "Test Extension");
        assert_eq!(manifest.version, "1.2.3");
        assert_eq!(manifest.enabled, true);
        assert_eq!(manifest.priority, 50);
        assert_eq!(manifest.supported_languages, Some(vec!["pl".to_string(), "en".to_string()]));

        let info = DynamicExtensionInfo::from_manifest(&manifest, &std::path::PathBuf::from("/path/to/ext"));
        assert_eq!(info.id, "test_ext");
        assert_eq!(info.path, "/path/to/ext");
    }

    #[test]
    fn test_runtime_helpers_rot13_b64_md5_url() {
        let rt = Runtime::new().unwrap();
        let ctx = Context::full(&rt).unwrap();
        let client = reqwest::Client::new();

        ctx.with(|ctx| {
            setup_common_js_globals(&ctx, &client, "TestJS", &[("lang", "pl")], None).unwrap();

            let rot13: String = ctx.eval("globalThis.rot13('hello')").unwrap();
            assert_eq!(rot13, "uryyb");

            let b64: String = ctx.eval("globalThis.btoa('hello world')").unwrap();
            let decoded: String = ctx.eval(format!("globalThis.atob('{b64}')")).unwrap();
            assert_eq!(decoded, "hello world");

            let md5: String = ctx.eval("globalThis.md5('hello')").unwrap();
            assert_eq!(md5, "5d41402abc4b2a76b9719d911017c592");

            let parsed_host: String = ctx.eval("new URL('https://example.com/api/test?q=1').host").unwrap();
            assert_eq!(parsed_host, "example.com");
        });
    }

    #[test]
    fn test_runtime_evaluate_esm() {
        let rt = Runtime::new().unwrap();
        let ctx = Context::full(&rt).unwrap();
        let client = reqwest::Client::new();

        ctx.with(|ctx| {
            setup_common_js_globals(&ctx, &client, "TestJS", &[], None).unwrap();

            let script = r#"
            export default {
                greet(name) {
                    return `Hello, ${name}!`;
                }
            };
            "#;

            let val = evaluate_module_or_script(&ctx, script, "greet").unwrap();
            assert!(val.is_object());
            let obj = val.into_object().unwrap();
            let func: rquickjs::Function = obj.get("greet").unwrap();
            let result: String = func.call(("Visiglot",)).unwrap();
            assert_eq!(result, "Hello, Visiglot!");
        });
    }

    #[tokio::test]
    async fn test_execute_quickjs_task_lifecycle() {
        let client = reqwest::Client::new();
        let result = execute_quickjs_task(
            client,
            "TestLifecycleJS",
            "testu",
            vec![("lang", "en".to_string())],
            None,
            |ctx| {
                let val: String = ctx.eval("'QuickJS task executed successfully'")?;
                Ok(val)
            },
        )
        .await;

        assert_eq!(result.unwrap(), "QuickJS task executed successfully");
    }

    #[test]
    fn test_call_exported_entrypoint_and_extract_text() {
        let rt = Runtime::new().unwrap();
        let ctx = Context::full(&rt).unwrap();
        let client = reqwest::Client::new();

        ctx.with(|ctx| {
            setup_common_js_globals(&ctx, &client, "TestJS", &[], None).unwrap();

            // 1. Test direct function returning string
            let script_fn = "export default function(t) { return 'Echo: ' + t; }";
            let val = evaluate_module_or_script(&ctx, script_fn, "translate").unwrap();
            let called = call_exported_entrypoint(&ctx, val, &["translate"], ("World",)).unwrap();
            let text = extract_text_or_fields(&ctx, called, &["text"], None, "Error").unwrap();
            assert_eq!(text, "Echo: World");

            // 2. Test object with method returning object
            let script_obj = "export default { translate(t) { return { translatedText: 'Result: ' + t }; } };";
            let val = evaluate_module_or_script(&ctx, script_obj, "translate").unwrap();
            let called = call_exported_entrypoint(&ctx, val, &["translate"], ("Foo",)).unwrap();
            let text = extract_text_or_fields(
                &ctx,
                called,
                &["translatedText", "text"],
                None,
                "Error",
            ).unwrap();
            assert_eq!(text, "Result: Foo");

            // 3. Test object with method returning lines structure (JSON)
            let script_structured = "export default { recognize(b) { return { lines: [{ text: 'Bar' }] }; } };";
            let val = evaluate_module_or_script(&ctx, script_structured, "recognize").unwrap();
            let called = call_exported_entrypoint(&ctx, val, &["recognize", "ocr"], ("img_bytes",)).unwrap();
            let json_text = extract_text_or_fields(
                &ctx,
                called,
                &["text"],
                Some("lines"),
                "Error",
            ).unwrap();
            assert!(json_text.contains(r#"lines"#));
            assert!(json_text.contains(r#"Bar"#));
        });
    }

    #[test]
    fn test_inject_plugin_config_sets_config_and_legacy_aliases() {
        let rt = Runtime::new().unwrap();
        let ctx = Context::full(&rt).unwrap();
        let client = reqwest::Client::new();

        ctx.with(|ctx| {
            setup_common_js_globals(&ctx, &client, "TestCfg", &[], None).unwrap();
            let cfg = serde_json::json!({
                "api_key": "gem-test-123",
                "model": "gemini-2.5-flash",
                "app_id": "app-01",
                "secret_key": "sec-02",
                "client_id": "cid-03",
                "client_secret": "csec-04"
            });
            inject_plugin_config(&ctx, &cfg).unwrap();

            let res: String = ctx
                .eval(
                    "[context.config.api_key, context.apiKey, context.model, context.baiduAppId, context.baiduSecretKey, context.naverClientId, context.naverClientSecret, typeof context.fetch].join('|')",
                )
                .unwrap();
            assert_eq!(
                res,
                "gem-test-123|gem-test-123|gemini-2.5-flash|app-01|sec-02|cid-03|csec-04|function"
            );
        });
    }

    #[tokio::test]
    async fn test_quickjs_fetch_returns_headers_and_cookies() {
        use std::io::{Read, Write};
        use std::net::TcpListener;

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let server_handle = std::thread::spawn(move || {
            if let Ok((mut stream, _)) = listener.accept() {
                let mut buf = [0u8; 1024];
                let _ = stream.read(&mut buf);
                let resp = concat!(
                    "HTTP/1.1 200 OK\r\n",
                    "Content-Type: application/json\r\n",
                    "X-Vqd-4: vqd-token-xyz\r\n",
                    "Set-Cookie: sess=abc123; Path=/; HttpOnly\r\n",
                    "Set-Cookie: uid=999; Secure\r\n",
                    "Content-Length: 11\r\n",
                    "Connection: close\r\n\r\n",
                    "{\"ok\":true}"
                );
                let _ = stream.write_all(resp.as_bytes());
            }
        });

        let client = reqwest::Client::new();
        let url = format!("http://127.0.0.1:{port}/status");
        let output = execute_quickjs_task(
            client,
            "TestFetchHeadersJS",
            "fetch",
            vec![],
            None,
            move |ctx| {
                let js = format!(
                    r#"
                    (() => {{
                        const r = context.fetch({url:?});
                        return [
                            r.status,
                            r.headers.get("X-Vqd-4"),
                            r.headers["x-vqd-4"],
                            r.headers.has("content-type"),
                            r.cookies,
                            r.json().ok
                        ].join("|");
                    }})()
                    "#
                );
                let val: String = ctx.eval(js)?;
                Ok(val)
            },
        )
        .await
        .unwrap();

        let _ = server_handle.join();
        assert_eq!(
            output,
            "200|vqd-token-xyz|vqd-token-xyz|true|sess=abc123; uid=999|true"
        );
    }
}
