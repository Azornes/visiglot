pub mod loader;
pub mod manifest;
pub mod runtime;
pub mod store;

pub use loader::{
    default_extensions_dir, load_single_extension, project_extensions_dir,
    save_extension_manifest, LoadedDynamicExtension,
};
pub use manifest::{DynamicExtensionInfo, DynamicExtensionManifest};
pub use runtime::{
    call_exported_entrypoint, evaluate_module_or_script, execute_quickjs_task,
    extract_text_or_fields, js_error, resolve_possible_promise, setup_common_js_globals,
    DEFAULT_USER_AGENT,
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
}
