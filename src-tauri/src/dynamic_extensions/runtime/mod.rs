mod fetch_bridge;
mod module_exec;
mod polyfills;

use rquickjs::{CatchResultExt, Context, Ctx, Object, Result as QResult, Runtime};

pub use fetch_bridge::DEFAULT_USER_AGENT;
pub use module_exec::{
    call_exported_entrypoint, evaluate_module_or_script, extract_text_or_fields,
    inject_plugin_config, js_error, resolve_possible_promise,
};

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
        let ctx = Context::full(&rt).map_err(|e| format!("Błąd tworzenia kontekstu QuickJS: {e}"))?;

        let lang_info_borrowed: Vec<(&str, &str)> = lang_info
            .iter()
            .map(|(k, v)| (*k, v.as_str()))
            .collect();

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
