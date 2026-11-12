use rquickjs::{
    function::Opt, CatchResultExt, Context, Ctx, Function, Object, Result as QResult, Runtime,
    Value,
};
use std::collections::HashMap;

pub const DEFAULT_USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

pub fn js_error<'js, T>(ctx: &Ctx<'js>, msg: &str) -> QResult<T> {
    let err_val: Value<'js> = ctx.eval(format!(r#"new Error({msg:?})"#))?;
    Err(ctx.throw(err_val))
}

pub fn setup_common_js_globals<'js>(
    ctx: &Ctx<'js>,
    client: &reqwest::Client,
    log_tag: &str,
    lang_info: &[(&str, &str)],
    captcha_token: Option<&str>,
) -> QResult<()> {
    let globals = ctx.globals();

    // 1. Obiekt console z logowaniem do systemowego logu
    let console = Object::new(ctx.clone())?;
    let tag_log = log_tag.to_string();
    let log_fn = Function::new(ctx.clone(), move |_msg: String| -> QResult<()> {
        log::info!("[{tag_log}] {_msg}");
        Ok(())
    })?;
    let tag_warn = log_tag.to_string();
    let warn_fn = Function::new(ctx.clone(), move |_msg: String| -> QResult<()> {
        log::warn!("[{tag_warn}] {_msg}");
        Ok(())
    })?;
    let tag_err = log_tag.to_string();
    let error_fn = Function::new(ctx.clone(), move |_msg: String| -> QResult<()> {
        log::error!("[{tag_err}] {_msg}");
        Ok(())
    })?;

    console.set("log", log_fn.clone())?;
    console.set("info", log_fn)?;
    console.set("warn", warn_fn)?;
    console.set("error", error_fn)?;
    globals.set("console", console)?;

    // 2. Helpery rot13, atob, btoa, md5, URL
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

        if (typeof globalThis.md5 !== "function") {
            globalThis.md5 = function(string) {
                function rotateLeft(lValue, iNumBits) {
                    return (lValue << iNumBits) | (lValue >>> (32 - iNumBits));
                }
                function addUnsigned(lX, lY) {
                    var lX4 = (lX & 0x40000000), lY4 = (lY & 0x40000000), lX8 = (lX & 0x80000000), lY8 = (lY & 0x80000000);
                    var lResult = (lX & 0x3FFFFFFF) + (lY & 0x3FFFFFFF);
                    if (lX4 & lY4) return (lResult ^ 0x80000000 ^ lX8 ^ lY8);
                    if (lX4 | lY4) {
                        if (lResult & 0x40000000) return (lResult ^ 0xC0000000 ^ lX8 ^ lY8);
                        else return (lResult ^ 0x40000000 ^ lX8 ^ lY8);
                    } else return (lResult ^ lX8 ^ lY8);
                }
                function F(x, y, z) { return (x & y) | ((~x) & z); }
                function G(x, y, z) { return (x & z) | (y & (~z)); }
                function H(x, y, z) { return (x ^ y ^ z); }
                function I(x, y, z) { return (y ^ (x | (~z))); }
                function FF(a, b, c, d, x, s, ac) {
                    a = addUnsigned(a, addUnsigned(addUnsigned(F(b, c, d), x), ac));
                    return addUnsigned(rotateLeft(a, s), b);
                }
                function GG(a, b, c, d, x, s, ac) {
                    a = addUnsigned(a, addUnsigned(addUnsigned(G(b, c, d), x), ac));
                    return addUnsigned(rotateLeft(a, s), b);
                }
                function HH(a, b, c, d, x, s, ac) {
                    a = addUnsigned(a, addUnsigned(addUnsigned(H(b, c, d), x), ac));
                    return addUnsigned(rotateLeft(a, s), b);
                }
                function II(a, b, c, d, x, s, ac) {
                    a = addUnsigned(a, addUnsigned(addUnsigned(I(b, c, d), x), ac));
                    return addUnsigned(rotateLeft(a, s), b);
                }
                function convertToWordArray(string) {
                    var lWordCount;
                    var lMessageLength = string.length;
                    var lNumberOfWords_temp1 = lMessageLength + 8;
                    var lNumberOfWords_temp2 = (lNumberOfWords_temp1 - (lNumberOfWords_temp1 % 64)) / 64;
                    var lNumberOfWords = (lNumberOfWords_temp2 + 1) * 16;
                    var lWordArray = Array(lNumberOfWords - 1);
                    var lBytePosition = 0;
                    var lByteCount = 0;
                    while (lByteCount < lMessageLength) {
                        lWordCount = (lByteCount - (lByteCount % 4)) / 4;
                        lBytePosition = (lByteCount % 4) * 8;
                        lWordArray[lWordCount] = (lWordArray[lWordCount] | (string.charCodeAt(lByteCount) << lBytePosition));
                        lByteCount++;
                    }
                    lWordCount = (lByteCount - (lByteCount % 4)) / 4;
                    lBytePosition = (lByteCount % 4) * 8;
                    lWordArray[lWordCount] = lWordArray[lWordCount] | (0x80 << lBytePosition);
                    lWordArray[lNumberOfWords - 2] = lMessageLength << 3;
                    lWordArray[lNumberOfWords - 1] = lMessageLength >>> 29;
                    return lWordArray;
                }
                function wordToHex(lValue) {
                    var WordToHexValue = '', WordToHexValue_temp = '', lByte, lCount;
                    for (lCount = 0; lCount <= 3; lCount++) {
                        lByte = (lValue >>> (lCount * 8)) & 255;
                        WordToHexValue_temp = '0' + lByte.toString(16);
                        WordToHexValue = WordToHexValue + WordToHexValue_temp.substr(WordToHexValue_temp.length - 2, 2);
                    }
                    return WordToHexValue;
                }
                function utf8Encode(string) {
                    string = String(string).replace(/\r\n/g, '\n');
                    var utftext = '';
                    for (var n = 0; n < string.length; n++) {
                        var c = string.charCodeAt(n);
                        if (c < 128) {
                            utftext += String.fromCharCode(c);
                        } else if ((c > 127) && (c < 2048)) {
                            utftext += String.fromCharCode((c >> 6) | 192);
                            utftext += String.fromCharCode((c & 63) | 128);
                        } else {
                            utftext += String.fromCharCode((c >> 12) | 224);
                            utftext += String.fromCharCode(((c >> 6) & 63) | 128);
                            utftext += String.fromCharCode((c & 63) | 128);
                        }
                    }
                    return utftext;
                }
                var x = Array();
                var k, AA, BB, CC, DD, a, b, c, d;
                var S11 = 7, S12 = 12, S13 = 17, S14 = 22;
                var S21 = 5, S22 = 9, S23 = 14, S24 = 20;
                var S31 = 4, S32 = 11, S33 = 16, S34 = 23;
                var S41 = 6, S42 = 10, S43 = 15, S44 = 21;
                string = utf8Encode(string);
                x = convertToWordArray(string);
                a = 0x67452301; b = 0xEFCDAB89; c = 0x98BADCFE; d = 0x10325476;
                for (k = 0; k < x.length; k += 16) {
                    AA = a; BB = b; CC = c; DD = d;
                    a = FF(a, b, c, d, x[k + 0], S11, 0xD76AA478);
                    d = FF(d, a, b, c, x[k + 1], S12, 0xE8C7B756);
                    c = FF(c, d, a, b, x[k + 2], S13, 0x242070DB);
                    b = FF(b, c, d, a, x[k + 3], S14, 0xC1BDCEEE);
                    a = FF(a, b, c, d, x[k + 4], S11, 0xF57C0FAF);
                    d = FF(d, a, b, c, x[k + 5], S12, 0x4787C62A);
                    c = FF(c, d, a, b, x[k + 6], S13, 0xA8304613);
                    b = FF(b, c, d, a, x[k + 7], S14, 0xFD469501);
                    a = FF(a, b, c, d, x[k + 8], S11, 0x698098D8);
                    d = FF(d, a, b, c, x[k + 9], S12, 0x8B44F7AF);
                    c = FF(c, d, a, b, x[k + 10], S13, 0xFFFF5BB1);
                    b = FF(b, c, d, a, x[k + 11], S14, 0x895CD7BE);
                    a = FF(a, b, c, d, x[k + 12], S11, 0x6B901122);
                    d = FF(d, a, b, c, x[k + 13], S12, 0xFD987193);
                    c = FF(c, d, a, b, x[k + 14], S13, 0xA679438E);
                    b = FF(b, c, d, a, x[k + 15], S14, 0x49B40821);
                    a = GG(a, b, c, d, x[k + 1], S21, 0xF61E2562);
                    d = GG(d, a, b, c, x[k + 6], S22, 0xC040B340);
                    c = GG(c, d, a, b, x[k + 11], S23, 0x265E5A51);
                    b = GG(b, c, d, a, x[k + 0], S24, 0xE9B6C7AA);
                    a = GG(a, b, c, d, x[k + 5], S21, 0xD62F105D);
                    d = GG(d, a, b, c, x[k + 10], S22, 0x2441453);
                    c = GG(c, d, a, b, x[k + 15], S23, 0xD8A1E681);
                    b = GG(b, c, d, a, x[k + 4], S24, 0xE7D3FBC8);
                    a = GG(a, b, c, d, x[k + 9], S21, 0x21E1CDE6);
                    d = GG(d, a, b, c, x[k + 14], S22, 0xC33707D6);
                    c = GG(c, d, a, b, x[k + 3], S23, 0xF4D50D87);
                    b = GG(b, c, d, a, x[k + 8], S24, 0x455A14ED);
                    a = GG(a, b, c, d, x[k + 13], S21, 0xA9E3E905);
                    d = GG(d, a, b, c, x[k + 2], S22, 0xFCEFA3F8);
                    c = GG(c, d, a, b, x[k + 7], S23, 0x676F02D9);
                    b = GG(b, c, d, a, x[k + 12], S24, 0x8D2A4C8A);
                    a = HH(a, b, c, d, x[k + 5], S31, 0xFFFA3942);
                    d = HH(d, a, b, c, x[k + 8], S32, 0x8771F681);
                    c = HH(c, d, a, b, x[k + 11], S33, 0x6D9D6122);
                    b = HH(b, c, d, a, x[k + 14], S34, 0xFDE5380C);
                    a = HH(a, b, c, d, x[k + 1], S31, 0xA4BEEA44);
                    d = HH(d, a, b, c, x[k + 4], S32, 0x4BDECFA9);
                    c = HH(c, d, a, b, x[k + 7], S33, 0xF6BB4B60);
                    b = HH(b, c, d, a, x[k + 10], S34, 0xBEBFBC70);
                    a = HH(a, b, c, d, x[k + 13], S31, 0x289B7EC6);
                    d = HH(d, a, b, c, x[k + 0], S32, 0xEAA127FA);
                    c = HH(c, d, a, b, x[k + 3], S33, 0xD4EF3085);
                    b = HH(b, c, d, a, x[k + 6], S34, 0x4881D05);
                    a = HH(a, b, c, d, x[k + 9], S31, 0xD9D4D039);
                    d = HH(d, a, b, c, x[k + 12], S32, 0xE6DB99E5);
                    c = HH(c, d, a, b, x[k + 15], S33, 0x1FA27CF8);
                    b = HH(b, c, d, a, x[k + 2], S34, 0xC4AC5665);
                    a = II(a, b, c, d, x[k + 0], S41, 0xF4292244);
                    d = II(d, a, b, c, x[k + 7], S42, 0x432AFF97);
                    c = II(c, d, a, b, x[k + 14], S43, 0xAB9423A7);
                    b = II(b, c, d, a, x[k + 5], S44, 0xFC93A039);
                    a = II(a, b, c, d, x[k + 12], S41, 0x655B59C3);
                    d = II(d, a, b, c, x[k + 3], S42, 0x8F0CCC92);
                    c = II(c, d, a, b, x[k + 10], S43, 0xFFEFF47D);
                    b = II(b, c, d, a, x[k + 1], S44, 0x85845DD1);
                    a = II(a, b, c, d, x[k + 8], S41, 0x6FA87E4F);
                    d = II(d, a, b, c, x[k + 15], S42, 0xFE2CE6E0);
                    c = II(c, d, a, b, x[k + 6], S43, 0xA3014314);
                    b = II(b, c, d, a, x[k + 13], S44, 0x4E0811A1);
                    a = II(a, b, c, d, x[k + 4], S41, 0xF7537E82);
                    d = II(d, a, b, c, x[k + 11], S42, 0xBD3AF235);
                    c = II(c, d, a, b, x[k + 2], S43, 0x2AD7D2BB);
                    b = II(b, c, d, a, x[k + 9], S44, 0xEB86D391);
                    a = addUnsigned(a, AA);
                    b = addUnsigned(b, BB);
                    c = addUnsigned(c, CC);
                    d = addUnsigned(d, DD);
                }
                return (wordToHex(a) + wordToHex(b) + wordToHex(c) + wordToHex(d)).toLowerCase();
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

        if (typeof globalThis.decodeHtml !== "function") {
            globalThis.decodeHtml = function(html) {
                if (!html || typeof html !== "string") return "";
                return html
                    .replace(/&amp;/g, "&")
                    .replace(/&lt;/g, "<")
                    .replace(/&gt;/g, ">")
                    .replace(/&quot;/g, '"')
                    .replace(/&#39;/g, "'")
                    .replace(/&apos;/g, "'")
                    .replace(/&#x2F;/gi, "/")
                    .replace(/&#(\d+);/g, function(match, dec) {
                        return String.fromCharCode(dec);
                    });
            };
        }

        if (typeof globalThis.stripTags !== "function") {
            globalThis.stripTags = function(html) {
                if (!html || typeof html !== "string") return "";
                return html
                    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
                    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, "")
                    .replace(/<[^>]+>/g, " ")
                    .replace(/\s+/g, " ")
                    .trim();
            };
        }

        if (typeof globalThis.parseJsonSafe !== "function") {
            globalThis.parseJsonSafe = function(str, fallback) {
                if (typeof fallback === "undefined") fallback = null;
                if (!str || typeof str !== "string") return fallback;
                try {
                    let clean = str.trim();
                    if (clean.charCodeAt(0) === 0xFEFF) clean = clean.slice(1);
                    if (clean.startsWith("```")) {
                        clean = clean.replace(/^```[a-z]*\s*/i, "").replace(/```\s*$/, "").trim();
                    }
                    return JSON.parse(clean);
                } catch (e) {
                    return fallback;
                }
            };
        }

        if (typeof globalThis.extractBetween !== "function") {
            globalThis.extractBetween = function(str, startToken, endToken) {
                if (!str || typeof str !== "string") return "";
                const sIdx = str.indexOf(startToken);
                if (sIdx === -1) return "";
                const afterStart = sIdx + startToken.length;
                const eIdx = str.indexOf(endToken, afterStart);
                if (eIdx === -1) return str.slice(afterStart);
                return str.slice(afterStart, eIdx);
            };
        }
        "#,
    )?;

    // 3. context.fetch i __rawFetch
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
                    Ok(vec![status.to_string(), final_url, text, headers_json, cookies_str])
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

    let module_obj = Object::new(ctx.clone())?;
    let exports_obj = Object::new(ctx.clone())?;
    module_obj.set("exports", exports_obj)?;
    globals.set("module", module_obj)?;

    Ok(())
}

pub fn inject_plugin_config<'js>(ctx: &Ctx<'js>, config: &serde_json::Value) -> QResult<()> {
    let json_str = serde_json::to_string(config).unwrap_or_else(|_| "{}".to_string());
    let inject_js = format!(
        r#"
        globalThis.__CONFIG__ = JSON.parse({json_str:?});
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
                &format!("Eksportowany obiekt wtyczki nie posiada żadnej z metod: {:?}", method_names),
            );
        }
    } else {
        return js_error(
            ctx,
            &format!("Skrypt wtyczki nie eksportuje funkcji ani obiektu z metodami: {:?}", method_names),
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
        if let Some(key) = serialize_if_key {
            if obj.contains_key(key).unwrap_or(false) {
                let json_fn: Function = ctx.eval("JSON.stringify")?;
                let json_str: String = json_fn.call((obj.clone(),))?;
                return Ok(json_str);
            }
        }

        for &field in candidate_fields {
            if let Ok(text) = obj.get::<_, String>(field) {
                return Ok(text);
            }
        }
    }

    js_error(ctx, error_msg)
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
