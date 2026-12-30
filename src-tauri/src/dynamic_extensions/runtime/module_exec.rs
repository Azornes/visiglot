use rquickjs::{Ctx, Function, Object, Result as QResult, Value};

pub fn js_error<'js, T>(ctx: &Ctx<'js>, msg: &str) -> QResult<T> {
    let encoded = serde_json::to_string(msg).unwrap_or_else(|_| "\"error\"".to_string());
    let err_val: Value<'js> = ctx.eval(format!("new Error({encoded})"))?;
    Err(ctx.throw(err_val))
}

pub fn inject_plugin_config<'js>(ctx: &Ctx<'js>, config: &serde_json::Value) -> QResult<()> {
    let json_str = serde_json::to_string(config).unwrap_or_else(|_| "{}".to_string());
    let json_literal = serde_json::to_string(&json_str).unwrap_or_else(|_| "\"{}\"".to_string());
    let inject_js = format!(
        r#"
        globalThis.__CONFIG__ = JSON.parse({json_literal});
        globalThis.pluginConfig = globalThis.__CONFIG__;
        if (globalThis.context) {{
            const cfg = (globalThis.__CONFIG__ && typeof globalThis.__CONFIG__ === "object") ? globalThis.__CONFIG__ : {{}};
            globalThis.context.config = cfg;
            for (const key of Object.keys(cfg)) {{
                if (globalThis.context[key] === undefined) {{
                    globalThis.context[key] = cfg[key];
                }}
            }}
            const aliasMap = {{
                api_key: ["apiKey", "token", "caiyunToken", "niutransApiKey", "baiduApiKey"],
                apiKey: ["apiKey", "token", "caiyunToken", "niutransApiKey", "baiduApiKey"],
                api_url: ["apiUrl"],
                model: ["model"],
                token: ["caiyunToken", "token", "api_key", "apiKey"],
                caiyunToken: ["caiyunToken"],
                app_id: ["appId", "baiduAppId", "volcengineAppId"],
                secret_key: ["secretKey", "baiduSecretKey", "volcengineSecret"],
                client_id: ["naverClientId"],
                client_secret: ["naverClientSecret"]
            }};
            for (const srcKey of Object.keys(aliasMap)) {{
                const val = cfg[srcKey];
                if (typeof val === "string" && val.trim().length > 0) {{
                    for (const dstKey of aliasMap[srcKey]) {{
                        if (!globalThis.context[dstKey]) {{
                            globalThis.context[dstKey] = val.trim();
                        }}
                    }}
                }}
            }}
            if (typeof cfg.api_key === "string" && cfg.api_key.trim().length > 0 && !globalThis.context.caiyunToken) {{
                globalThis.context.caiyunToken = cfg.api_key.trim();
            }}
        }}
        "#
    );
    ctx.eval::<(), _>(&*inject_js)
}

pub fn evaluate_module_or_script<'js>(
    ctx: &Ctx<'js>,
    script: &str,
    fallback_fn_name: &str,
) -> QResult<Value<'js>> {
    let is_esm = script.contains("export default") || script.contains("export const");

    if is_esm {
        let module = rquickjs::Module::declare(ctx.clone(), "provider.js", script)?;
        let (evaluated, _promise) = module.eval()?;
        let namespace = evaluated.namespace()?;
        namespace.get("default")
    } else {
        let val: Value<'js> = ctx.eval(script)?;
        if !val.is_undefined() && !val.is_null() {
            Ok(val)
        } else {
            let module: Object<'js> = ctx.globals().get("module")?;
            let exports: Value<'js> = module.get("exports")?;
            if !exports.is_undefined() && !exports.is_null() && exports.is_object() {
                Ok(exports)
            } else {
                ctx.globals().get(fallback_fn_name)
            }
        }
    }
}

pub fn resolve_possible_promise<'js>(val: Value<'js>) -> QResult<Value<'js>> {
    if let Some(promise) = val.as_promise() {
        promise.finish::<Value<'js>>()
    } else {
        Ok(val)
    }
}

pub fn call_exported_entrypoint<'js, A: rquickjs::function::IntoArgs<'js>>(
    ctx: &Ctx<'js>,
    val: Value<'js>,
    method_names: &[&str],
    args: A,
) -> QResult<Value<'js>> {
    let call_res = if let Some(func) = val.as_function() {
        func.call::<_, Value<'js>>(args)?
    } else if let Some(obj) = val.as_object() {
        let mut target_func: Option<Function<'js>> = None;
        for &method in method_names {
            if let Ok(func) = obj.get::<_, Function<'js>>(method) {
                target_func = Some(func);
                break;
            }
        }
        if let Some(func) = target_func {
            func.call::<_, Value<'js>>(args)?
        } else {
            return js_error(
                ctx,
                &format!(
                    "Eksportowany obiekt wtyczki nie posiada żadnej z metod: {:?}",
                    method_names
                ),
            );
        }
    } else {
        return js_error(
            ctx,
            &format!(
                "Skrypt wtyczki nie eksportuje funkcji ani obiektu z metodami: {:?}",
                method_names
            ),
        );
    };

    resolve_possible_promise(call_res)
}

pub fn extract_text_or_fields<'js>(
    ctx: &Ctx<'js>,
    val: Value<'js>,
    candidate_fields: &[&str],
    serialize_if_key: Option<&str>,
    error_msg: &str,
) -> QResult<String> {
    if let Some(s) = val.as_string() {
        return s.to_string();
    }

    if let Some(obj) = val.as_object() {
        if let Some(key) = serialize_if_key
            && obj.contains_key(key).unwrap_or(false)
        {
            let json_fn: Function = ctx.eval("JSON.stringify")?;
            let json_str: String = json_fn.call((obj.clone(),))?;
            return Ok(json_str);
        }

        for &field in candidate_fields {
            if let Ok(text) = obj.get::<_, String>(field) {
                return Ok(text);
            }
        }
    }

    js_error(ctx, error_msg)
}
