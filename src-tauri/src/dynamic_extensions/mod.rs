pub mod loader;
pub mod manager;
pub mod manifest;
pub mod runtime;
pub mod store;

pub use loader::{
    LoadedDynamicExtension, default_extensions_dir, load_single_extension, project_extensions_dir,
    save_extension_manifest,
};
pub use manager::DynamicExtensionManager;
pub use manifest::{DynamicExtensionInfo, DynamicExtensionManifest};
pub use runtime::{
    DEFAULT_USER_AGENT, JsPluginCallSpec, call_exported_entrypoint, evaluate_module_or_script,
    execute_js_plugin_call, execute_quickjs_task, extract_text_or_fields, inject_plugin_config,
    js_error, resolve_possible_promise, setup_common_js_globals,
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

        let manifest: DynamicExtensionManifest =
            serde_json::from_str(json).expect("valid manifest");
        assert_eq!(manifest.id, "test_ext");
        assert_eq!(manifest.name, "Test Extension");
        assert_eq!(manifest.version, "1.2.3");
        assert!(manifest.enabled);
        assert_eq!(manifest.priority, 50);
        assert_eq!(
            manifest.supported_languages,
            Some(vec!["pl".to_string(), "en".to_string()])
        );

        let info = DynamicExtensionInfo::from_manifest(
            &manifest,
            &std::path::PathBuf::from("/path/to/ext"),
        );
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

            let parsed_host: String = ctx
                .eval("new URL('https://example.com/api/test?q=1').host")
                .unwrap();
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
            let script_obj =
                "export default { translate(t) { return { translatedText: 'Result: ' + t }; } };";
            let val = evaluate_module_or_script(&ctx, script_obj, "translate").unwrap();
            let called = call_exported_entrypoint(&ctx, val, &["translate"], ("Foo",)).unwrap();
            let text =
                extract_text_or_fields(&ctx, called, &["translatedText", "text"], None, "Error")
                    .unwrap();
            assert_eq!(text, "Result: Foo");

            // 3. Test object with method returning lines structure (JSON)
            let script_structured =
                "export default { recognize(b) { return { lines: [{ text: 'Bar' }] }; } };";
            let val = evaluate_module_or_script(&ctx, script_structured, "recognize").unwrap();
            let called =
                call_exported_entrypoint(&ctx, val, &["recognize", "ocr"], ("img_bytes",)).unwrap();
            let json_text =
                extract_text_or_fields(&ctx, called, &["text"], Some("lines"), "Error").unwrap();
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

    #[test]
    fn test_js_providers_end_to_end_behavior_before_and_after_unification() {
        let rt = Runtime::new().unwrap();
        let ctx = Context::full(&rt).unwrap();
        let client = reqwest::Client::new();

        ctx.with(|ctx| {
            setup_common_js_globals(&ctx, &client, "TestProviders", &[], None).unwrap();

            let basic_html: String = ctx
                .eval("decodeHtml('&amp;&lt;&gt;&quot;&#39;') + '|' + stripTags('<span>Hello <b>world</b></span>')")
                .unwrap();
            assert_eq!(basic_html, "&<>\"'|Hello world");

            // Load and test cambridge, linguee, transmart, youdao, ocr_space, google_vision_free
            let cambridge_src = include_str!("../../../extensions/translators/cambridge/provider.js");
            let cambridge_obj = evaluate_module_or_script(&ctx, cambridge_src, "translate").unwrap();
            ctx.globals().set("__cambridge", cambridge_obj).unwrap();

            let linguee_src = include_str!("../../../extensions/translators/linguee/provider.js");
            let linguee_obj = evaluate_module_or_script(&ctx, linguee_src, "translate").unwrap();
            ctx.globals().set("__linguee", linguee_obj).unwrap();

            let transmart_src = include_str!("../../../extensions/translators/transmart/provider.js");
            let transmart_obj = evaluate_module_or_script(&ctx, transmart_src, "translate").unwrap();
            ctx.globals().set("__transmart", transmart_obj).unwrap();

            let youdao_src = include_str!("../../../extensions/translators/youdao/provider.js");
            let youdao_obj = evaluate_module_or_script(&ctx, youdao_src, "translate").unwrap();
            ctx.globals().set("__youdao", youdao_obj).unwrap();

            let ocr_space_src = include_str!("../../../extensions/ocr/ocr_space/provider.js");
            let ocr_space_obj = evaluate_module_or_script(&ctx, ocr_space_src, "recognize").unwrap();
            ctx.globals().set("__ocr_space", ocr_space_obj).unwrap();

            let gv_src = include_str!("../../../extensions/ocr/google_vision_free/provider.js");
            let gv_obj = evaluate_module_or_script(&ctx, gv_src, "recognize").unwrap();
            ctx.globals().set("__gv", gv_obj).unwrap();

            let _: () = ctx
                .eval(
                    r#"
                    globalThis.__testOut = null;
                    globalThis.__testErr = null;
                    (async () => {
                        const camCtx = {
                            fetch: async () => ({
                                ok: true,
                                status: 200,
                                body: '<span class="trans dtrans">zamek</span> <span class="trans dtrans">pałac</span>'
                            })
                        };
                        const camRes = await __cambridge.translate("castle", "en", "pl", camCtx);

                        const linCtx = {
                            fetch: async () => ({
                                ok: true,
                                status: 200,
                                body: '<span class="tag_trans"><a class="dictLink">szybki&nbsp;&ndash;&nbsp;zwinny</a></span>'
                            })
                        };
                        const linRes = await __linguee.translate("fast", "en", "pl", linCtx);

                        const tmCtx = {
                            fetch: async (url) => {
                                if (url.includes("transmart.qq.com")) {
                                    return { ok: true, status: 200, body: JSON.stringify({ auto_translation: ["Heaven Sword"] }), json() { return { auto_translation: ["Heaven Sword"] }; } };
                                }
                                return { ok: true, status: 200, body: '["Niebiański Miecz"]', json() { return ["Niebiański Miecz"]; } };
                            }
                        };
                        const tmRes = await __transmart.translate("天剑", "zh", "pl", tmCtx);

                        const ydCtx = {
                            fetch: async (url) => {
                                if (url.includes("aidemo.youdao.com")) {
                                    return { ok: true, status: 200, body: JSON.stringify({ errorCode: "0", translation: ["Dragon Seal"] }), json() { return { errorCode: "0", translation: ["Dragon Seal"] }; } };
                                }
                                return { ok: true, status: 200, body: '["Pieczęć Smoka"]', json() { return ["Pieczęć Smoka"]; } };
                            }
                        };
                        const ydRes = await __youdao.translate("龙印", "zh", "pl", ydCtx);

                        const ocrCtx = {
                            apiKey: "test-key",
                            fetch: async () => ({
                                ok: true,
                                status: 200,
                                body: JSON.stringify({
                                    IsErroredOnProcessing: false,
                                    ParsedResults: [{
                                        ParsedText: "Hello World",
                                        TextOverlay: {
                                            Lines: [{
                                                LineText: "Hello World",
                                                Words: [
                                                    { WordText: "Hello", Left: 10, Top: 20, Width: 40, Height: 15 },
                                                    { WordText: "World", Left: 55, Top: 18, Width: 45, Height: 17 }
                                                ]
                                            }]
                                        }
                                    }]
                                }),
                                json() { return JSON.parse(this.body); }
                            })
                        };
                        const ocrSpaceRes = await __ocr_space.recognize("AAAA", "en", ocrCtx);

                        const gvCtx = {
                            captchaToken: "test_token_0123456789abcdef",
                            fetch: async () => ({
                                ok: true,
                                status: 200,
                                body: JSON.stringify({
                                    responses: [{
                                        fullTextAnnotation: {
                                            text: "Save Game",
                                            pages: [{
                                                blocks: [{
                                                    paragraphs: [{
                                                        words: [
                                                            {
                                                                boundingBox: { vertices: [{ x: 10, y: 10 }, { x: 50, y: 26 }] },
                                                                symbols: [{ text: "Save" }]
                                                            },
                                                            {
                                                                boundingBox: { vertices: [{ x: 56, y: 10 }, { x: 100, y: 28 }] },
                                                                symbols: [{ text: "Game", property: { detectedBreak: { type: "LINE_BREAK" } } }]
                                                            }
                                                        ]
                                                    }]
                                                }]
                                            }]
                                        }
                                    }]
                                }),
                                json() { return JSON.parse(this.body); }
                            })
                        };
                        const gvRes = await __gv.recognize("AAAA", "en", gvCtx);

                        globalThis.__testOut = JSON.stringify({
                            camRes,
                            linRes,
                            tmRes,
                            ydRes,
                            ocrSpaceLine: ocrSpaceRes.lines[0],
                            gvLine: gvRes.lines[0]
                        });
                    })().catch((e) => {
                        globalThis.__testErr = String(e && e.stack ? e.stack : e);
                    });
                    "#,
                )
                .unwrap();

            ctx.drain_jobs().unwrap();

            let err: Option<String> = ctx.globals().get("__testErr").unwrap();
            assert!(err.is_none(), "JS provider test failed: {:?}", err);
            let out: String = ctx.globals().get("__testOut").unwrap();
            let parsed: serde_json::Value = serde_json::from_str(&out).unwrap();
            assert_eq!(parsed["camRes"], "zamek; pałac");
            assert_eq!(parsed["linRes"], "szybki - zwinny");
            assert_eq!(parsed["tmRes"], "Niebiański Miecz");
            assert_eq!(parsed["ydRes"], "Pieczęć Smoka");
            assert_eq!(parsed["ocrSpaceLine"]["x"], 10);
            assert_eq!(parsed["ocrSpaceLine"]["y"], 18);
            assert_eq!(parsed["ocrSpaceLine"]["width"], 90);
            assert_eq!(parsed["ocrSpaceLine"]["height"], 17);
            assert_eq!(parsed["gvLine"]["x"], 10);
            assert_eq!(parsed["gvLine"]["y"], 10);
            assert_eq!(parsed["gvLine"]["width"], 90);
            assert_eq!(parsed["gvLine"]["height"], 18);
        });
    }

    #[test]
    fn test_all_bundled_extensions_load_and_evaluate_in_quickjs() {
        use rquickjs::CatchResultExt;

        let extensions_root =
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../extensions");
        let rt = Runtime::new().expect("create QuickJS runtime");
        let client = reqwest::Client::new();

        let mut total_checked = 0usize;
        for (category, entrypoints) in [
            ("ocr", &["recognize", "ocr"][..]),
            ("translators", &["translate"][..]),
        ] {
            let category_dir = extensions_root.join(category);
            assert!(
                category_dir.is_dir(),
                "Missing bundled extensions directory: {}",
                category_dir.display()
            );

            let mut dirs: Vec<std::path::PathBuf> = std::fs::read_dir(&category_dir)
                .expect("read category dir")
                .filter_map(|entry| entry.ok().map(|e| e.path()))
                .filter(|path| path.is_dir())
                .collect();
            dirs.sort();
            assert!(
                !dirs.is_empty(),
                "No extensions found in {}",
                category_dir.display()
            );

            let mut seen_ids = std::collections::HashSet::new();
            for ext_dir in dirs {
                let loaded = load_single_extension(&ext_dir).unwrap_or_else(|e| {
                    panic!("Failed to load extension {}: {e}", ext_dir.display())
                });
                let id_key = loaded.manifest.id.to_lowercase();
                assert!(
                    seen_ids.insert(id_key),
                    "Duplicate extension id '{}' in category '{}' ({})",
                    loaded.manifest.id,
                    category,
                    ext_dir.display()
                );

                // Fresh Context per extension prevents cross-extension global state leakage.
                let ctx = Context::full(&rt).expect("create QuickJS context");
                ctx.with(|ctx| {
                    setup_common_js_globals(&ctx, &client, "TestBundledExt", &[], None)
                        .expect("setup QuickJS globals");

                    // Ensure module evaluation never performs network I/O.
                    ctx.eval::<(), _>(
                        r#"
                        globalThis.context.fetch = function() {
                            throw new Error("Network requests are forbidden during extension load validation");
                        };
                        "#,
                    )
                    .expect("stub context.fetch");

                    let exported =
                        evaluate_module_or_script(&ctx, &loaded.script_code, entrypoints[0])
                            .catch(&ctx)
                            .unwrap_or_else(|e| {
                                panic!(
                                    "Failed to evaluate {} ({}): {e}",
                                    loaded.manifest.id,
                                    ext_dir.display()
                                )
                            });

                    let has_entrypoint = if exported.as_function().is_some() {
                        true
                    } else if let Some(obj) = exported.as_object() {
                        entrypoints
                            .iter()
                            .any(|name| obj.get::<_, rquickjs::Function>(*name).is_ok())
                    } else {
                        false
                    };
                    assert!(
                        has_entrypoint,
                        "Extension '{}' ({}) does not export a default function or any of {:?}",
                        loaded.manifest.id,
                        ext_dir.display(),
                        entrypoints
                    );
                });

                total_checked += 1;
            }
        }

        assert!(
            total_checked >= 2,
            "Expected bundled OCR and translator extensions to be verified"
        );
    }
}
