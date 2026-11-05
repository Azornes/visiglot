export default {
    async translate(text, fromLang, toLang, context) {
        if (!text || !text.trim()) {
            return "";
        }

        const rawFrom = (!fromLang || fromLang === "auto") ? "auto" : fromLang.toLowerCase();
        const rawTo = (!toLang) ? "zh" : toLang.toLowerCase();

        // 1. Jeśli podano klucze AK/SK Volcengine
        const appid = (context && context.volcengineAppId) || "";
        const secret = (context && context.volcengineSecret) || "";

        if (appid && secret) {
            // Oficjalne żądanie podpisane HMAC-SHA256 Volcengine
            const url = `https://open.volcengineapi.com/?Action=TranslateText&Version=2020-06-01`;
            const payload = {
                TargetLanguage: rawTo,
                TextList: [text]
            };
            const res = await context.fetch(url, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload)
            });
            if (res.ok) {
                const json = res.json();
                if (json && Array.isArray(json.TranslationList) && json.TranslationList.length > 0) {
                    return json.TranslationList.map(t => t.Translation || "").join("\n").trim();
                }
            }
        }

        // 2. Web public endpoint ByteDance
        const webUrl = "https://translate.volcengine.com/api/translate/web";
        const payload = {
            from: rawFrom,
            to: rawTo,
            text: text
        };

        const res = await context.fetch(webUrl, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "User-Agent": context.userAgent || "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                "Referer": "https://translate.volcengine.com/"
            },
            body: JSON.stringify(payload),
            timeout: 15
        });

        if (res.ok) {
            const json = res.json();
            if (json && json.data && json.data.translation) {
                return json.data.translation;
            }
            if (json && json.translation) {
                return json.translation;
            }
        }

        throw new Error(`ByteDance Volcano: HTTP ${res.status} - ${res.body.slice(0, 100)}`);
    }
};
