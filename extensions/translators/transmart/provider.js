export default {
    async translate(text, fromLang, toLang, context) {
        if (!text || !text.trim()) {
            return "";
        }

        const langMap = {
            "zh": "zh",
            "zh-cn": "zh",
            "zh-tw": "zh-TW",
            "en": "en",
            "ja": "ja",
            "ko": "ko",
            "fr": "fr",
            "es": "es",
            "de": "de",
            "ru": "ru",
            "it": "it",
            "pt": "pt",
            "vi": "vi",
            "th": "th"
        };

        const rawFrom = (!fromLang || fromLang === "auto") ? "auto" : fromLang.toLowerCase();
        const rawTo = (!toLang) ? "pl" : toLang.toLowerCase();

        const from = (rawFrom === "auto") ? "auto" : (langMap[rawFrom] || rawFrom);
        const nativeTo = langMap[rawTo];

        const callTranSmart = async (srcText, srcLang, tgtLang) => {
            const clientKey = "browser-chrome-windows-10-" + Date.now();
            const payload = {
                header: {
                    fn: "auto_translation",
                    client_key: clientKey
                },
                type: "plain",
                source: {
                    lang: srcLang,
                    text_list: [srcText]
                },
                target: {
                    lang: tgtLang
                }
            };

            const res = await context.fetch("https://transmart.qq.com/api/imt", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "User-Agent": context.userAgent || "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                    "Referer": "https://transmart.qq.com/",
                    "Origin": "https://transmart.qq.com"
                },
                body: JSON.stringify(payload),
                timeout: 6
            });

            if (!res.ok) {
                throw new Error(`Tencent TranSmart HTTP ${res.status}: ${res.body.slice(0, 100)}`);
            }

            const json = res.json();
            if (json && Array.isArray(json.auto_translation) && json.auto_translation.length > 0) {
                return json.auto_translation.join("\n").trim();
            }

            if (json && json.header && json.header.ret_code && json.header.ret_code !== "succ") {
                throw new Error(`Tencent TranSmart ret_code: ${json.header.ret_code}`);
            }

            throw new Error("Brak pola auto_translation w odpowiedzi Tencent TranSmart");
        };

        const callAuxTranslator = async (srcText, srcLang, tgtLang) => {
            const sl = (!srcLang || srcLang === "auto") ? "auto" : srcLang.toLowerCase();
            const tl = (!tgtLang) ? "pl" : tgtLang.toLowerCase();

            try {
                const c5Url = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(tl)}&q=${encodeURIComponent(srcText)}`;
                const res = await context.fetch(c5Url, {
                    headers: {
                        "User-Agent": context.userAgent || "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
                    },
                    timeout: 8
                });
                if (res.ok) {
                    const json = res.json();
                    if (Array.isArray(json) && json.length > 0) {
                        const first = json[0];
                        if (typeof first === "string" && first.trim()) {
                            return first.trim();
                        } else if (Array.isArray(first) && first.length > 0 && typeof first[0] === "string" && first[0].trim()) {
                            return first[0].trim();
                        }
                    }
                }
            } catch (_e) {}

            try {
                const gtxUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(srcText)}`;
                const res = await context.fetch(gtxUrl, {
                    headers: {
                        "User-Agent": context.userAgent || "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
                    },
                    timeout: 8
                });
                if (res.ok) {
                    const json = res.json();
                    if (Array.isArray(json) && Array.isArray(json[0])) {
                        const translated = json[0].map((s) => (s && s[0]) || "").join("");
                        if (translated.trim()) {
                            return translated.trim();
                        }
                    }
                }
            } catch (_e) {}

            throw new Error("Błąd pomocniczego translatora");
        };

        // 1. Jeśli język docelowy jest bezpośrednio wspierany przez silnik TranSmart (np. zh, en, ja, ko, fr, de...)
        if (nativeTo) {
            try {
                return await callTranSmart(text, from, nativeTo);
            } catch (_err) {
                // Fallback na wypadek chwilowej niedostępności lub błędu SSL/sieci
                return await callAuxTranslator(text, from, nativeTo);
            }
        }

        // 2. Jeśli język docelowy to np. 'pl' (niewspierany bezpośrednio przez sieć neuronową Tencent):
        // Jeśli tekst źródłowy to chiński/japoński/koreański -> najpierw tłumacz TranSmartem do EN (zachowując terminologię Xianxia/Wuxia), a potem do PL
        const isAsianSource = ["zh", "zh-cn", "zh-tw", "ja", "ko"].includes(from);
        if (isAsianSource) {
            try {
                const enPivot = await callTranSmart(text, from, "en");
                if (enPivot) {
                    try {
                        return await callAuxTranslator(enPivot, "en", rawTo);
                    } catch {
                        return enPivot;
                    }
                }
            } catch {
                // jeśli TranSmart zawiedzie, przejdź do bezpośredniego tłumaczenia pomocniczego
            }
        }

        // 3. Bezpośrednie tłumaczenie pomocnicze dla par niewspieranych przez TranSmart (np. en -> pl)
        return await callAuxTranslator(text, from, rawTo);
    }
};
