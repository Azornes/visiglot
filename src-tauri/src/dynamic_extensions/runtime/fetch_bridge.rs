use rquickjs::{function::Opt, Ctx, Function, Object, Result as QResult, Value};
use std::collections::HashMap;

pub const DEFAULT_USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

pub(super) fn install_fetch_and_context<'js>(
    ctx: &Ctx<'js>,
    client: &reqwest::Client,
    lang_info: &[(&str, &str)],
    captcha_token: Option<&str>,
) -> QResult<()> {
    let globals = ctx.globals();

    // context.fetch i __rawFetch
    let client_clone = client.clone();
    let raw_fetch_fn = Function::new(
        ctx.clone(),
        move |url: String, options: Opt<Value<'_>>| -> QResult<Vec<String>> {
            let mut method = reqwest::Method::GET;
            let mut headers_map: HashMap<String, String> = HashMap::new();
            let mut body_str: Option<String> = None;
            let mut timeout_secs: u64 = 60;

            if let Some(opts) = options.0.and_then(|v| v.into_object()) {
                if let Ok(m) = opts.get::<_, String>("method") {
                    if let Ok(parsed_method) =
                        reqwest::Method::from_bytes(m.to_uppercase().as_bytes())
                    {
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
                    for k in headers_obj.keys::<String>().flatten() {
                        if let Ok(v) = headers_obj.get::<_, String>(&k) {
                            headers_map.insert(k, v);
                        }
                    }
                }
            }

            let client = client_clone.clone();
            let req_url = url.clone();

            let res = tokio::runtime::Handle::current().block_on(async move {
                let mut req = client.request(method, &req_url);
                if !headers_map.contains_key("User-Agent")
                    && !headers_map.contains_key("user-agent")
                {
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
                let mut header_pairs: Vec<(String, String)> = Vec::new();
                let mut cookie_parts: Vec<String> = Vec::new();
                for (name, value) in resp.headers().iter() {
                    let key = name.as_str().to_ascii_lowercase();
                    if let Ok(val_str) = value.to_str() {
                        header_pairs.push((key.clone(), val_str.to_string()));
                        if key == "set-cookie" {
                            if let Some(pair) = val_str.split(';').next().map(str::trim) {
                                if !pair.is_empty() {
                                    cookie_parts.push(pair.to_string());
                                }
                            }
                        }
                    }
                }
                let headers_json =
                    serde_json::to_string(&header_pairs).unwrap_or_else(|_| "[]".to_string());
                let cookies_str = cookie_parts.join("; ");
                let text = resp
                    .text()
                    .await
                    .map_err(|e| format!("Błąd odczytu odpowiedzi: {e}"))?;

                Ok::<_, String>((status, final_url, text, headers_json, cookies_str))
            });

            match res {
                Ok((status, final_url, text, headers_json, cookies_str)) => {
                    Ok(vec![
                        status.to_string(),
                        final_url,
                        text,
                        headers_json,
                        cookies_str,
                    ])
                }
                Err(err) => Ok(vec![
                    "0".to_string(),
                    url,
                    err,
                    "[]".to_string(),
                    String::new(),
                ]),
            }
        },
    )?;

    globals.set("__rawFetch", raw_fetch_fn)?;

    // Budowanie context JS
    let mut context_fields = format!(
        r#"
            userAgent: {user_agent:?},
            fetch: function(fetchUrl, options) {{
                const [statusStr, finalUrl, body, headersJson, cookiesStr] = globalThis.__rawFetch(fetchUrl, options || {{}});
                const status = parseInt(statusStr, 10);
                if (status === 0) {{
                    throw new Error(body);
                }}
                const headerMap = Object.create(null);
                try {{
                    const pairs = JSON.parse(headersJson || "[]");
                    for (let i = 0; i < pairs.length; i++) {{
                        const k = String(pairs[i][0] || "").toLowerCase();
                        const v = String(pairs[i][1] || "");
                        if (!k) continue;
                        headerMap[k] = headerMap[k] !== undefined ? (headerMap[k] + ", " + v) : v;
                    }}
                }} catch (_e) {{}}
                const headersObj = {{
                    get: function(name) {{
                        const key = String(name || "").toLowerCase();
                        return Object.prototype.hasOwnProperty.call(headerMap, key) ? headerMap[key] : null;
                    }},
                    has: function(name) {{
                        const key = String(name || "").toLowerCase();
                        return Object.prototype.hasOwnProperty.call(headerMap, key);
                    }},
                    entries: function() {{
                        return Object.keys(headerMap).map(function(k) {{ return [k, headerMap[k]]; }});
                    }}
                }};
                const headerKeys = Object.keys(headerMap);
                for (let i = 0; i < headerKeys.length; i++) {{
                    const hk = headerKeys[i];
                    if (hk !== "get" && hk !== "has" && hk !== "entries") {{
                        headersObj[hk] = headerMap[hk];
                    }}
                }}
                return {{
                    status: status,
                    ok: status >= 200 && status < 300,
                    url: finalUrl,
                    body: body,
                    headers: headersObj,
                    cookies: cookiesStr || "",
                    text: function() {{ return this.body; }},
                    json: function() {{ return JSON.parse(this.body); }}
                }};
            }},
        "#,
        user_agent = DEFAULT_USER_AGENT,
    );

    for (k, v) in lang_info {
        context_fields.push_str(&format!("{k}: {v:?},\n"));
    }

    if let Some(token) = captcha_token {
        context_fields.push_str(&format!("captchaToken: {token:?},\ntoken: {token:?},\n"));
    }

    let setup_context_js = format!(
        r#"
        globalThis.context = {{
            decodeHtml: globalThis.decodeHtml,
            stripTags: globalThis.stripTags,
            parseJsonSafe: globalThis.parseJsonSafe,
            extractBetween: globalThis.extractBetween,
            {context_fields}
        }};
        globalThis.fetch = globalThis.context.fetch;
        if (typeof globalThis.__CONFIG__ === "undefined") {{
            globalThis.__CONFIG__ = {{}};
            globalThis.pluginConfig = globalThis.__CONFIG__;
        }}
        globalThis.context.config = globalThis.__CONFIG__;
        "#
    );
    ctx.eval::<(), _>(&*setup_context_js)?;

    Ok(())
}
