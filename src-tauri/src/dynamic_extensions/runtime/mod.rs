mod fetch_bridge;
mod module_exec;
mod polyfills;

use rquickjs::{CatchResultExt, Context, Ctx, Object, Result as QResult, Runtime, Value};

pub use fetch_bridge::DEFAULT_USER_AGENT;
pub use module_exec::{
    call_exported_entrypoint, evaluate_module_or_script, extract_text_or_fields,
    inject_plugin_config, js_error, resolve_possible_promise,
};

pub struct JsPluginCallSpec {
    pub log_tag: &'static str,
    pub error_label: &'static str,
    pub fallback_fn_name: &'static str,
    pub result_fields: &'static [&'static str],
    pub serialize_if_key: Option<&'static str>,
    pub missing_result_err: &'static str,
}

pub async fn execute_js_plugin_call<F>(
    client: reqwest::Client,
    script_code: String,
    lang_info: Vec<(&'static str, String)>,
    captcha_token: Option<String>,
    plugin_config: Option<serde_json::Value>,
    spec: JsPluginCallSpec,
    invoke_fn: F,
) -> Result<String, String>
where
    F: for<'js> FnOnce(&Ctx<'js>, Value<'js>, Value<'js>) -> QResult<Value<'js>> + Send + 'static,
{
    execute_quickjs_task(
        client,
        spec.log_tag,
        spec.error_label,
        lang_info,
        captcha_token,
        move |ctx| {
            if let Some(cfg) = plugin_config.as_ref() {
                inject_plugin_config(ctx, cfg)?;
            }
            let exported = evaluate_module_or_script(ctx, &script_code, spec.fallback_fn_name)?;
            let context_obj: Value<'_> = ctx.globals().get("context")?;
            let final_val = invoke_fn(ctx, exported, context_obj)?;
            extract_text_or_fields(
                ctx,
                final_val,
                spec.result_fields,
                spec.serialize_if_key,
                spec.missing_result_err,
            )
        },
    )
    .await
}

pub fn setup_common_js_globals<'js>(
    ctx: &Ctx<'js>,
    client: &reqwest::Client,
    log_tag: &str,
    lang_info: &[(&str, &str)],
    captcha_token: Option<&str>,
) -> QResult<()> {
    polyfills::install_console_and_polyfills(ctx, log_tag)?;
    fetch_bridge::install_fetch_and_context(ctx, client, lang_info, captcha_token)?;

    let globals = ctx.globals();
    let module_obj = Object::new(ctx.clone())?;
    let exports_obj = Object::new(ctx.clone())?;
    module_obj.set("exports", exports_obj)?;
    globals.set("module", module_obj)?;

    Ok(())
}

const QUICKJS_MEMORY_LIMIT_BYTES: usize = 128 * 1024 * 1024;
const QUICKJS_EXECUTION_TIMEOUT_SECS: u64 = 120;

pub async fn execute_quickjs_task<F, R>(
    client: reqwest::Client,
    log_tag: &'static str,
    error_label: &'static str,
    lang_info: Vec<(&'static str, String)>,
    captcha_token: Option<String>,
    task: F,
) -> Result<R, String>
where
    F: for<'js> FnOnce(&Ctx<'js>) -> QResult<R> + Send + 'static,
    R: Send + 'static,
{
    tokio::task::spawn_blocking(move || {
        let rt = Runtime::new().map_err(|e| format!("Błąd tworzenia QuickJS runtime: {e}"))?;
        rt.set_memory_limit(QUICKJS_MEMORY_LIMIT_BYTES);
        let deadline = std::time::Instant::now()
            + std::time::Duration::from_secs(QUICKJS_EXECUTION_TIMEOUT_SECS);
        rt.set_interrupt_handler(Some(Box::new(move || {
            std::time::Instant::now() >= deadline
        })));
        let ctx =
            Context::full(&rt).map_err(|e| format!("Błąd tworzenia kontekstu QuickJS: {e}"))?;

        let lang_info_borrowed: Vec<(&str, &str)> =
            lang_info.iter().map(|(k, v)| (*k, v.as_str())).collect();

        let result = ctx.with(|ctx| {
            setup_common_js_globals(
                &ctx,
                &client,
                log_tag,
                &lang_info_borrowed,
                captcha_token.as_deref(),
            )
            .map_err(|e| format!("Błąd konfiguracji globals QuickJS: {e}"))?;

            task(&ctx).catch(&ctx).map_err(|e| e.to_string())
        });

        drop(ctx);
        rt.run_gc();

        result.map_err(|e| format!("Błąd wykonania skryptu {error_label}: {e}"))
    })
    .await
    .map_err(|e| format!("Błąd wątku roboczego QuickJS: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn js_error_and_inject_plugin_config_handle_unicode_and_control_chars() {
        let rt = Runtime::new().unwrap();
        rt.set_memory_limit(QUICKJS_MEMORY_LIMIT_BYTES);
        let ctx = Context::full(&rt).unwrap();
        ctx.with(|ctx| {
            let tricky_msg = "Zażółć \"quoted\" \\ \n line2 \u{2028} end";
            let res: QResult<()> = js_error(&ctx, tricky_msg);
            assert!(res.is_err());

            let cfg = serde_json::json!({
                "api_key": "sk-\"test\"\\\n\u{2028}żółć",
                "api_url": "https://example.invalid/v1"
            });
            let globals = ctx.globals();
            globals
                .set("context", Object::new(ctx.clone()).unwrap())
                .unwrap();
            inject_plugin_config(&ctx, &cfg).expect("inject tricky JSON config");
            let read_back: String = ctx
                .eval("globalThis.context.apiKey")
                .expect("read aliased apiKey");
            assert_eq!(read_back, "sk-\"test\"\\\n\u{2028}żółć");
        });
    }

    #[test]
    fn quickjs_interrupt_handler_terminates_infinite_loop() {
        let rt = Runtime::new().unwrap();
        let deadline = std::time::Instant::now() + std::time::Duration::from_millis(80);
        rt.set_interrupt_handler(Some(Box::new(move || {
            std::time::Instant::now() >= deadline
        })));
        let ctx = Context::full(&rt).unwrap();
        let res = ctx.with(|ctx| ctx.eval::<i32, _>("while (true) {} 1;"));
        assert!(res.is_err(), "infinite loop must be interrupted");
    }

    #[test]
    fn quickjs_memory_limit_stops_unbounded_allocation() {
        let rt = Runtime::new().unwrap();
        rt.set_memory_limit(8 * 1024 * 1024);
        let ctx = Context::full(&rt).unwrap();
        let res = ctx.with(|ctx| {
            ctx.eval::<usize, _>(
                "const a = []; for (let i = 0; i < 1000000; i++) a.push('xxxxxxxxxxxx'.repeat(200)); a.length;",
            )
        });
        assert!(res.is_err(), "unbounded allocation must hit memory limit");
    }
}
