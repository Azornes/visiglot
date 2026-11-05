use std::collections::HashMap;
use rquickjs::{
    function::Opt, CatchResultExt, Context, Ctx, Function, Object, Result as QResult, Runtime, Value,
};

const DEFAULT_USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

#[derive(Clone, Default)]
pub struct DynamicScriptEngine;

impl DynamicScriptEngine {
    pub fn new() -> Self {
        Self
    }

    pub async fn execute_translate(
        &self,
        script_code: String,
        text: String,
        from_lang: String,
        to_lang: String,
        client: reqwest::Client,
    ) -> Result<String, String> {
        tokio::task::spawn_blocking(move || {
            let rt = Runtime::new().map_err(|e| format!("Błąd tworzenia QuickJS runtime: {e}"))?;
            let ctx = Context::full(&rt).map_err(|e| format!("Błąd tworzenia kontekstu QuickJS: {e}"))?;

            let result = ctx.with(|ctx| {
                setup_globals(&ctx, &client, &from_lang, &to_lang)
                    .map_err(|e| format!("Błąd konfiguracji globals QuickJS: {e}"))?;
                evaluate_translate_script(&ctx, &script_code, &text, &from_lang, &to_lang)
                    .catch(&ctx)
                    .map_err(|e| e.to_string())
            });

            drop(ctx);
            rt.run_gc();

            result.map_err(|e| format!("Błąd wykonania skryptu tłumacza: {e}"))
        })
        .await
        .map_err(|e| format!("Błąd wątku roboczego QuickJS: {e}"))?
    }
}

fn setup_globals<'js>(
    ctx: &Ctx<'js>,
    client: &reqwest::Client,
    from_lang: &str,
    to_lang: &str,
) -> QResult<()> {
    let globals = ctx.globals();

    // 1. Obiekt console z logowaniem
    let console = Object::new(ctx.clone())?;
    let log_fn = Function::new(ctx.clone(), |_msg: String| -> QResult<()> {
        log::info!("[DynamicTranslatorJS] {_msg}");
        Ok(())
    })?;
    let warn_fn = Function::new(ctx.clone(), |_msg: String| -> QResult<()> {
        log::warn!("[DynamicTranslatorJS] {_msg}");
        Ok(())
    })?;
    let error_fn = Function::new(ctx.clone(), |_msg: String| -> QResult<()> {
        log::error!("[DynamicTranslatorJS] {_msg}");
        Ok(())
    })?;

    console.set("log", log_fn.clone())?;
    console.set("info", log_fn)?;
    console.set("warn", warn_fn)?;
    console.set("error", error_fn)?;
    globals.set("console", console)?;

    // 2. Helpery rot13, atob, btoa oraz klasa URL w JS
    ctx.eval::<(), _>(
        r#"
        if (typeof globalThis.rot13 !== "function") {
            globalThis.rot13 = function(s) {
                return String(s).replace(/[a-zA-Z]/g, function(c) {
                    return String.fromCharCode((c <= "Z" ? 90 : 122) >= (c = c.charCodeAt(0) + 13) ? c : c - 26);
                });
            };
        }

        if (typeof globalThis.atob !== "function") {
            const b64chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=";
            globalThis.atob = function(input) {
                const str = String(input).replace(/[\t\n\f\r ]+/g, "");
                let output = "";
                for (let bc = 0, bs = 0, buffer, i = 0;
                    buffer = str.charAt(i++);
                    ~buffer && (bs = bc % 4 ? bs * 64 + buffer : buffer,
                        bc++ % 4) ? output += String.fromCharCode(255 & bs >> (-2 * bc & 6)) : 0
                ) {
                    buffer = b64chars.indexOf(buffer);
                }
                return output;
            };
        }

        if (typeof globalThis.btoa !== "function") {
            const b64chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
            globalThis.btoa = function(input) {
                let str = String(input);
                let output = "";
                for (let block = 0, charCode, i = 0, map = b64chars;
                    str.charAt(i | 0) || (map = "=", i % 1);
                    output += map.charAt(63 & block >> 8 - i % 1 * 8)
                ) {
                    charCode = str.charCodeAt(i += 3/4);
                    if (charCode > 255) throw new Error("'btoa' failed: The string contains characters outside the Latin1 range.");
                    block = block << 8 | charCode;
                }
                return output;
            };
        }

        if (typeof globalThis.URL !== "function") {
            globalThis.URL = class URL {
                constructor(url, base) {
                    let full = String(url).trim();
                    if (base && !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(full)) {
                        const baseStr = String(base).trim();
                        if (full.startsWith("//")) {
                            const protoMatch = baseStr.match(/^([a-zA-Z][a-zA-Z0-9+.-]*:)/);
                            full = (protoMatch ? protoMatch[1] : "https:") + full;
                        } else if (full.startsWith("/")) {
                            const originMatch = baseStr.match(/^([a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^\/?#]+)/);
                            full = (originMatch ? originMatch[1] : baseStr) + full;
                        } else {
                            const dirMatch = baseStr.match(/^([a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^\/?#]+(?:\/.*\/|\/))/);
                            full = (dirMatch ? dirMatch[1] : (baseStr.endsWith("/") ? baseStr : baseStr + "/")) + full;
                        }
                    }
                    this.href = full;
                    const match = full.match(/^([a-zA-Z][a-zA-Z0-9+.-]*:)?(?:\/\/([^\/?#]*))?([^?#]*)(\?[^#]*)?(#.*)?$/);
                    this.protocol = (match && match[1]) || "";
                    this.host = (match && match[2]) || "";
                    this.hostname = this.host.split(":")[0];
                    this.port = this.host.includes(":") ? this.host.split(":")[1] : "";
                    this.pathname = (match && match[3]) || "/";
                    this.search = (match && match[4]) || "";
                    this.hash = (match && match[5]) || "";
                    this.origin = (this.protocol && this.host) ? `${this.protocol}//${this.host}` : "";

                    const searchStr = this.search.startsWith("?") ? this.search.slice(1) : this.search;
                    const params = {};
                    if (searchStr) {
                        for (const pair of searchStr.split("&")) {
                            if (!pair) continue;
                            const idx = pair.indexOf("=");
                            if (idx >= 0) {
                                const k = decodeURIComponent(pair.slice(0, idx));
                                const v = decodeURIComponent(pair.slice(idx + 1));
                                params[k] = v;
                            } else {
                                params[decodeURIComponent(pair)] = "";
                            }
                        }
                    }
                    this.searchParams = {
                        get(key) { return params[key] !== undefined ? params[key] : null; },
                        has(key) { return params[key] !== undefined; },
                        set(key, val) { params[key] = String(val); }
                    };
                }
                toString() { return this.href; }
            };
        }
        "#,
    )?;

    // 3. Obiekt context i funkcja __rawFetch
    let client_clone = client.clone();
    let raw_fetch_fn = Function::new(
        ctx.clone(),
        move |url: String, options: Opt<Object<'_>>| -> QResult<Vec<String>> {
            let mut method = reqwest::Method::GET;
            let mut headers_map: HashMap<String, String> = HashMap::new();
            let mut body_str: Option<String> = None;
            let mut timeout_secs: u64 = 15;

            if let Some(opts) = options.0 {
                if let Ok(m) = opts.get::<_, String>("method") {
                    if let Ok(parsed_method) = reqwest::Method::from_bytes(m.to_uppercase().as_bytes()) {
                        method = parsed_method;
                    }
                }
                if let Ok(body) = opts.get::<_, String>("body") {
                    body_str = Some(body);
                }
                if let Ok(to) = opts.get::<_, u64>("timeout") {
                    timeout_secs = to;
                }
                if let Ok(headers_obj) = opts.get::<_, Object>("headers") {
                    for key in headers_obj.keys::<String>() {
                        if let Ok(k) = key {
                            if let Ok(v) = headers_obj.get::<_, String>(&k) {
                                headers_map.insert(k, v);
                            }
                        }
                    }
                }
            }

            let client = client_clone.clone();
            let req_url = url.clone();

            let res = tokio::runtime::Handle::current().block_on(async move {
                let mut req = client.request(method, &req_url);
                if !headers_map.contains_key("User-Agent") && !headers_map.contains_key("user-agent") {
                    req = req.header("User-Agent", DEFAULT_USER_AGENT);
                }
                for (k, v) in headers_map {
                    req = req.header(k, v);
                }
                if let Some(body) = body_str {
                    req = req.body(body);
                }

                req = req.timeout(std::time::Duration::from_secs(timeout_secs));

                let resp = req
                    .send()
                    .await
                    .map_err(|e| format!("Błąd sieci fetch: {e}"))?;

                let status = resp.status().as_u16();
                let final_url = resp.url().to_string();
                let text = resp
                    .text()
                    .await
                    .map_err(|e| format!("Błąd odczytu odpowiedzi: {e}"))?;

                Ok::<_, String>((status, final_url, text))
            });

            match res {
                Ok((status, final_url, text)) => {
                    Ok(vec![status.to_string(), final_url, text])
                }
                Err(err) => Ok(vec!["0".to_string(), url, err]),
            }
        },
    )?;

    globals.set("__rawFetch", raw_fetch_fn)?;

    // Definiujemy context oraz wrapper fetch w JavaScript
    let setup_context_js = format!(
        r#"
        globalThis.context = {{
            userAgent: {user_agent:?},
            fromLang: {from_lang:?},
            toLang: {to_lang:?},
            fetch: function(fetchUrl, options) {{
                const [statusStr, finalUrl, body] = globalThis.__rawFetch(fetchUrl, options);
                const status = parseInt(statusStr, 10);
                if (status === 0) {{
                    throw new Error(body);
                }}
                return {{
                    status: status,
                    ok: status >= 200 && status < 300,
                    url: finalUrl,
                    body: body,
                    text: function() {{ return this.body; }},
                    json: function() {{ return JSON.parse(this.body); }}
                }};
            }}
        }};
        globalThis.fetch = globalThis.context.fetch;
        "#,
        user_agent = DEFAULT_USER_AGENT,
        from_lang = from_lang,
        to_lang = to_lang,
    );
    ctx.eval::<(), _>(&*setup_context_js)?;

    // Definiujemy module.exports na wypadek formatu CommonJS
    let module_obj = Object::new(ctx.clone())?;
    let exports_obj = Object::new(ctx.clone())?;
    module_obj.set("exports", exports_obj)?;
    globals.set("module", module_obj)?;

    Ok(())
}

fn js_error<'js, T>(ctx: &Ctx<'js>, msg: &str) -> QResult<T> {
    let err_val: Value<'js> = ctx.eval(format!(r#"new Error({msg:?})"#))?;
    Err(ctx.throw(err_val))
}

fn evaluate_translate_script<'js>(
    ctx: &Ctx<'js>,
    script: &str,
    text: &str,
    from_lang: &str,
    to_lang: &str,
) -> QResult<String> {
    let is_esm = script.contains("export default") || script.contains("export const");

    let translator_val: Value<'js> = if is_esm {
        let module = rquickjs::Module::declare(ctx.clone(), "provider.js", script)?;
        let (evaluated, _promise) = module.eval()?;
        let namespace = evaluated.namespace()?;
        namespace.get("default")?
    } else {
        let val: Value<'js> = ctx.eval(script)?;
        if !val.is_undefined() && !val.is_null() {
            val
        } else {
            let module: Object<'js> = ctx.globals().get("module")?;
            let exports: Value<'js> = module.get("exports")?;
            if !exports.is_undefined() && !exports.is_null() && exports.is_object() {
                exports
            } else {
                ctx.globals().get("translate")?
            }
        }
    };

    let context_obj: Value<'js> = ctx.globals().get("context")?;
    let call_res = if let Some(func) = translator_val.as_function() {
        func.call::<_, Value<'js>>((text, from_lang, to_lang, context_obj))?
    } else if let Some(obj) = translator_val.as_object() {
        if let Ok(translate_func) = obj.get::<_, Function>("translate") {
            translate_func.call::<_, Value<'js>>((text, from_lang, to_lang, context_obj))?
        } else {
            return js_error(ctx, "Eksportowany obiekt wtyczki nie posiada metody 'translate'");
        }
    } else {
        return js_error(
            ctx,
            "Skrypt wtyczki nie eksportuje funkcji ani obiektu z metodą 'translate'",
        );
    };

    let final_value = if let Some(promise) = call_res.as_promise() {
        promise.finish::<Value<'js>>()?
    } else {
        call_res
    };

    // 1. Jeśli zwrócono zwykły string
    if let Some(s) = final_value.as_string() {
        return s.to_string();
    }

    // 2. Jeśli zwrócono obiekt z polem translatedText, text, translation, result
    if let Some(obj) = final_value.as_object() {
        if let Ok(t) = obj.get::<_, String>("translatedText") {
            return Ok(t);
        }
        if let Ok(t) = obj.get::<_, String>("translated_text") {
            return Ok(t);
        }
        if let Ok(t) = obj.get::<_, String>("translation") {
            return Ok(t);
        }
        if let Ok(t) = obj.get::<_, String>("result") {
            return Ok(t);
        }
        if let Ok(t) = obj.get::<_, String>("text") {
            return Ok(t);
        }
    }

    js_error(
        ctx,
        "Metoda 'translate' musi zwrócić string lub obiekt z polem 'translatedText' / 'result'",
    )
}
