use rquickjs::{Ctx, Function, Object, Result as QResult};

pub(super) fn install_console_and_polyfills<'js>(ctx: &Ctx<'js>, log_tag: &str) -> QResult<()> {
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

    // 2. Helpery rot13, atob, btoa, md5, URL, decodeHtml, stripTags, parseJsonSafe, extractBetween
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

        if (typeof globalThis.translateViaGoogleFallback !== "function") {
            globalThis.translateViaGoogleFallback = async function(text, fromLang, toLang, options) {
                const opts = options || {};
                const sl = (!fromLang || fromLang === "auto") ? "auto" : String(fromLang).toLowerCase();
                const tl = !toLang ? "pl" : String(toLang).toLowerCase();
                const ctxObj = (typeof globalThis.context === "object" && globalThis.context) ? globalThis.context : null;
                const fetchFn = opts.fetch || (ctxObj && ctxObj.fetch);
                if (typeof fetchFn !== "function") {
                    throw new Error("Brak context.fetch dla translateViaGoogleFallback");
                }
                const userAgent = opts.userAgent || (ctxObj && ctxObj.userAgent) || "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36";
                const timeout = typeof opts.timeout === "number" ? opts.timeout : 8;
                const tryGtx = opts.tryGtx !== false;
                let lastError = null;

                try {
                    const c5Url = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(tl)}&q=${encodeURIComponent(text)}`;
                    const res = await fetchFn(c5Url, {
                        headers: { "User-Agent": userAgent },
                        timeout: timeout
                    });
                    if (res && res.ok) {
                        const json = res.json();
                        if (typeof json === "string" && json.trim()) {
                            return json.trim();
                        }
                        if (Array.isArray(json) && json.length > 0) {
                            const first = json[0];
                            if (typeof first === "string" && first.trim()) {
                                return first.trim();
                            }
                            if (Array.isArray(first) && first.length > 0 && typeof first[0] === "string" && first[0].trim()) {
                                return first[0].trim();
                            }
                        }
                    } else if (res) {
                        lastError = new Error(`Google clients5 HTTP ${res.status}`);
                    }
                } catch (e) {
                    lastError = e;
                }

                if (tryGtx) {
                    try {
                        const gtxUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(text)}`;
                        const res = await fetchFn(gtxUrl, {
                            headers: { "User-Agent": userAgent },
                            timeout: timeout
                        });
                        if (res && res.ok) {
                            const json = res.json();
                            if (Array.isArray(json) && Array.isArray(json[0])) {
                                const translated = json[0].map(function(s) { return (s && s[0]) || ""; }).join("");
                                if (translated.trim()) {
                                    return translated.trim();
                                }
                            }
                        } else if (res && !lastError) {
                            lastError = new Error(`Google gtx HTTP ${res.status}`);
                        }
                    } catch (e) {
                        lastError = e;
                    }
                }

                throw lastError || new Error("Google Translate fallback failed");
            };
        }

        if (typeof globalThis.translateWithPivotFallback !== "function") {
            globalThis.translateWithPivotFallback = async function(
                text,
                fromLang,
                rawToLang,
                nativeToLang,
                nativeTranslate,
                context,
                options
            ) {
                const opts = options || {};
                const ctxObj = context || ((typeof globalThis.context === "object" && globalThis.context) ? globalThis.context : null);
                const auxOptions = {
                    fetch: opts.fetch || (ctxObj && ctxObj.fetch),
                    userAgent: opts.userAgent || (ctxObj && ctxObj.userAgent),
                    timeout: typeof opts.timeout === "number" ? opts.timeout : 8
                };

                if (nativeToLang) {
                    try {
                        return await nativeTranslate(text, fromLang, nativeToLang);
                    } catch {
                        return await globalThis.translateViaGoogleFallback(text, fromLang, nativeToLang, auxOptions);
                    }
                }

                const asianSources = Array.isArray(opts.asianSourceCodes)
                    ? opts.asianSourceCodes
                    : ["zh", "zh-cn", "zh-tw", "zh-chs", "zh-cht", "ja", "ko"];
                const normalizedFrom = String(fromLang || "").toLowerCase();
                if (asianSources.includes(normalizedFrom)) {
                    try {
                        const enPivot = await nativeTranslate(text, fromLang, "en");
                        if (enPivot) {
                            try {
                                return await globalThis.translateViaGoogleFallback(enPivot, "en", rawToLang, auxOptions);
                            } catch {
                                return enPivot;
                            }
                        }
                    } catch {
                    }
                }

                return await globalThis.translateViaGoogleFallback(text, fromLang, rawToLang, auxOptions);
            };
        }
        "#,
    )?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::super::{evaluate_module_or_script, setup_common_js_globals};
    use rquickjs::{Context, Runtime};

    #[test]
    fn test_transmart_and_youdao_all_fallback_and_pivot_branches() {
        let rt = Runtime::new().unwrap();
        let ctx = Context::full(&rt).unwrap();
        let client = reqwest::Client::new();

        ctx.with(|ctx| {
            setup_common_js_globals(&ctx, &client, "TestPolyfills", &[], None).unwrap();

            let transmart_src = include_str!("../../../../extensions/translators/transmart/provider.js");
            let transmart_obj = evaluate_module_or_script(&ctx, transmart_src, "translate").unwrap();
            ctx.globals().set("__transmart", transmart_obj).unwrap();

            let youdao_src = include_str!("../../../../extensions/translators/youdao/provider.js");
            let youdao_obj = evaluate_module_or_script(&ctx, youdao_src, "translate").unwrap();
            ctx.globals().set("__youdao", youdao_obj).unwrap();

            let _: () = ctx
                .eval(
                    r#"
                    globalThis.__polyOut = null;
                    globalThis.__polyErr = null;
                    (async () => {
                        const makeCtx = (handler) => ({
                            fetch: async (url, opts) => handler(url, opts)
                        });

                        // 1. Native target supported (zh -> en), native succeeds without hitting Google
                        let hitGoogle1 = false;
                        const tmNativeOk = await __transmart.translate("天剑", "zh", "en", makeCtx((url) => {
                            if (url.includes("google")) hitGoogle1 = true;
                            return { ok: true, status: 200, body: "{}", json: () => ({ auto_translation: ["Heaven Sword"] }) };
                        }));

                        let hitGoogle2 = false;
                        const ydNativeOk = await __youdao.translate("龙印", "zh", "en", makeCtx((url) => {
                            if (url.includes("google")) hitGoogle2 = true;
                            return { ok: true, status: 200, body: "{}", json: () => ({ errorCode: "0", translation: ["Dragon Seal"] }) };
                        }));

                        // 2. Native target supported (zh -> en), native fails -> Google fallback
                        const tmNativeFail = await __transmart.translate("天剑", "zh", "en", makeCtx((url) => {
                            if (url.includes("transmart.qq.com")) return { ok: false, status: 503, body: "down" };
                            return { ok: true, status: 200, body: '["GF Sword"]', json: () => ["GF Sword"] };
                        }));
                        const ydNativeFail = await __youdao.translate("龙印", "zh", "en", makeCtx((url) => {
                            if (url.includes("aidemo.youdao.com")) return { ok: false, status: 411, body: "busy" };
                            return { ok: true, status: 200, body: '["GF Seal"]', json: () => ["GF Seal"] };
                        }));

                        // 3. Asian source -> unsupported target (zh -> pl): native en pivot succeeds, Google fails -> returns enPivot silently
                        const tmPivotGoogleFail = await __transmart.translate("天剑", "zh", "pl", makeCtx((url) => {
                            if (url.includes("transmart.qq.com")) return { ok: true, status: 200, body: "{}", json: () => ({ auto_translation: ["Sword Pivot"] }) };
                            return { ok: false, status: 500, body: "err" };
                        }));
                        const ydPivotGoogleFail = await __youdao.translate("龙印", "zh", "pl", makeCtx((url) => {
                            if (url.includes("aidemo.youdao.com")) return { ok: true, status: 200, body: "{}", json: () => ({ errorCode: "0", translation: ["Seal Pivot"] }) };
                            return { ok: false, status: 500, body: "err" };
                        }));

                        // 4. Asian source -> unsupported target (ja -> pl): native pivot fails -> direct Google fallback
                        let directFromJaTm = "";
                        const tmPivotNativeFail = await __transmart.translate("剣", "ja", "pl", makeCtx((url) => {
                            if (url.includes("transmart.qq.com")) return { ok: false, status: 502, body: "bad" };
                            if (url.includes("clients5.google.com")) {
                                directFromJaTm = url;
                                return { ok: true, status: 200, body: '["Miecz"]', json: () => ["Miecz"] };
                            }
                            return { ok: false, status: 404, body: "" };
                        }));

                        // 5. Non-Asian source -> unsupported target (en -> pl): skips native pivot completely, calls Google directly
                        let tmHitNativeForEn = false;
                        const tmNonAsian = await __transmart.translate("Hello", "en", "pl", makeCtx((url) => {
                            if (url.includes("transmart.qq.com")) tmHitNativeForEn = true;
                            return { ok: true, status: 200, body: '["Cześć"]', json: () => ["Cześć"] };
                        }));
                        let ydHitNativeForEn = false;
                        const ydNonAsian = await __youdao.translate("Hello", "en", "pl", makeCtx((url) => {
                            if (url.includes("aidemo.youdao.com")) ydHitNativeForEn = true;
                            return { ok: true, status: 200, body: '["Cześć"]', json: () => ["Cześć"] };
                        }));

                        globalThis.__polyOut = JSON.stringify({
                            tmNativeOk, hitGoogle1,
                            ydNativeOk, hitGoogle2,
                            tmNativeFail, ydNativeFail,
                            tmPivotGoogleFail, ydPivotGoogleFail,
                            tmPivotNativeFail, directFromJaTmHasJa: directFromJaTm.includes("sl=ja"),
                            tmNonAsian, tmHitNativeForEn,
                            ydNonAsian, ydHitNativeForEn
                        });
                    })().catch((e) => {
                        globalThis.__polyErr = String(e && e.stack ? e.stack : e);
                    });
                    "#,
                )
                .unwrap();

            while ctx.execute_pending_job() {}

            let err: Option<String> = ctx.globals().get("__polyErr").unwrap();
            assert!(err.is_none(), "Polyfills test failed: {:?}", err);
            let out: String = ctx.globals().get("__polyOut").unwrap();
            let v: serde_json::Value = serde_json::from_str(&out).unwrap();
            assert_eq!(v["tmNativeOk"], "Heaven Sword");
            assert_eq!(v["hitGoogle1"], false);
            assert_eq!(v["ydNativeOk"], "Dragon Seal");
            assert_eq!(v["hitGoogle2"], false);
            assert_eq!(v["tmNativeFail"], "GF Sword");
            assert_eq!(v["ydNativeFail"], "GF Seal");
            assert_eq!(v["tmPivotGoogleFail"], "Sword Pivot");
            assert_eq!(v["ydPivotGoogleFail"], "Seal Pivot");
            assert_eq!(v["tmPivotNativeFail"], "Miecz");
            assert_eq!(v["directFromJaTmHasJa"], true);
            assert_eq!(v["tmNonAsian"], "Cześć");
            assert_eq!(v["tmHitNativeForEn"], false);
            assert_eq!(v["ydNonAsian"], "Cześć");
            assert_eq!(v["ydHitNativeForEn"], false);
        });
    }
}
