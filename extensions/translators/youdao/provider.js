export default {
    async translate(text, fromLang, toLang, context) {
        if (!text || !text.trim()) {
            return "";
        }

        const langMap = {
            "zh": "zh-CHS",
            "zh-cn": "zh-CHS",
            "zh-tw": "zh-CHT",
            "en": "en",
            "ja": "ja",
            "ko": "ko",
            "fr": "fr",
            "es": "es",
            "ru": "ru",
            "de": "de"
        };

        const rawFrom = (!fromLang || fromLang === "auto") ? "auto" : fromLang.toLowerCase();
        const rawTo = (!toLang) ? "pl" : toLang.toLowerCase();

        const from = (rawFrom === "auto") ? "auto" : (langMap[rawFrom] || rawFrom);
        const nativeTo = langMap[rawTo];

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

            throw new Error("Błąd pomocniczego tłumaczenia Youdao");
        };

        const callYoudaoDemo = async (srcText, srcFrom, srcTo) => {
            const url = "https://aidemo.youdao.com/trans";
            const formBody = `q=${encodeURIComponent(srcText)}&from=${encodeURIComponent(srcFrom)}&to=${encodeURIComponent(srcTo)}`;

            const res = await context.fetch(url, {
                method: "POST",
                headers: {
                    "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
                    "User-Agent": context.userAgent || "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                    "Referer": "https://ai.youdao.com/"
                },
                body: formBody,
                timeout: 8
            });

            if (!res.ok) {
                throw new Error(`Youdao HTTP ${res.status}`);
            }

            const json = res.json();
            if (json && Array.isArray(json.translation) && json.translation.length > 0) {
                return json.translation.join("\n").trim();
            }
            if (json && json.errorCode && String(json.errorCode) !== "0") {
                throw new Error(`Youdao errorCode: ${json.errorCode}`);
            }

            throw new Error("Brak pola translation w Youdao");
        };

        // 1. Jeśli para jest wspierana natywnie przez Youdao (np. en <-> zh-CHS, ja <-> zh-CHS)
        if (nativeTo) {
            try {
                return await callYoudaoDemo(text, from, nativeTo);
            } catch (_err) {
                // Jeśli Youdao demo jest przeciążone (kod 411) lub nie powiodło się, przełącz na stabilny fallback
                return await callAuxTranslator(text, from, nativeTo);
            }
        }

        // 2. Jeśli język docelowy nie jest natywnie obsługiwany przez Youdao (np. 'pl'):
        // Dla chińskiego/japońskiego/koreańskiego: przetłumacz Youdao na EN (słownik ACG/gier), a potem na PL
        const isAsian = ["zh", "zh-cn", "zh-tw", "zh-chs", "zh-cht", "ja", "ko"].includes(from.toLowerCase());
        if (isAsian) {
            try {
                const enTrans = await callYoudaoDemo(text, from, "en");
                if (enTrans) {
                    try {
                        return await callAuxTranslator(enTrans, "en", rawTo);
                    } catch {
                        return enTrans;
                    }
                }
            } catch {
                // Fallback na bezpośrednie tłumaczenie pomocnicze
            }
        }

        // 3. Bezpośrednie tłumaczenie pomocnicze dla innych par (np. en -> pl)
        return await callAuxTranslator(text, from, rawTo);
    }
};
