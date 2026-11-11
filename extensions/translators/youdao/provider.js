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
            "pl": "pl",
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
        const to = langMap[rawTo] || rawTo;

        const url = "https://aidemo.youdao.com/trans";
        const formBody = `q=${encodeURIComponent(text)}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;

        const res = await context.fetch(url, {
            method: "POST",
            headers: {
                "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
                "User-Agent": context.userAgent || "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                "Referer": "https://ai.youdao.com/"
            },
            body: formBody,
            timeout: 15
        });

        if (!res.ok) {
            throw new Error(`Youdao HTTP ${res.status}: ${res.body.slice(0, 100)}`);
        }

        const json = res.json();
        if (json && Array.isArray(json.translation) && json.translation.length > 0) {
            return json.translation.join("\n").trim();
        }
        if (json && json.errorCode && String(json.errorCode) !== "0") {
            throw new Error(`Youdao API errorCode ${json.errorCode} (para ${from} -> ${to} nie jest obsługiwana przez darmowy endpoint demo)`);
        }

        throw new Error("Brak pola translation w odpowiedzi Youdao");
    }
};
