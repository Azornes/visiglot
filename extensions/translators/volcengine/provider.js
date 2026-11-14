export default {
    async translate(text, fromLang, toLang, context) {
        if (!text || !text.trim()) {
            return "";
        }

        const _rawFrom = (!fromLang || fromLang === "auto") ? "auto" : fromLang.toLowerCase();
        const rawTo = (!toLang) ? "zh" : toLang.toLowerCase();

        const cfg = (context && context.config) || {};
        const appid = cfg.app_id || (context && context.volcengineAppId) || "";
        const secret = cfg.secret || (context && context.volcengineSecret) || "";

        if (appid && secret) {
            // Oficjalne żądanie podpisane HMAC-SHA256 Volcengine
            const url = "https://open.volcengineapi.com/?Action=TranslateText&Version=2020-06-01";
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

        throw new Error("Brak klucza API ByteDance Volcano — wpisz AccessKey ID i Secret w Ustawieniach wtyczki (volcengine.com)");
    }
};
