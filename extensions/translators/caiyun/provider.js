export default {
    async translate(text, fromLang, toLang, context) {
        if (!text || !text.trim()) {
            return "";
        }

        const langMap = {
            "zh": "zh",
            "zh-cn": "zh",
            "en": "en",
            "ja": "ja",
            "pl": "pl"
        };

        const rawFrom = (!fromLang || fromLang === "auto") ? "auto" : fromLang.toLowerCase();
        const rawTo = (!toLang) ? "en" : toLang.toLowerCase();

        const from = (rawFrom === "auto") ? "auto" : (langMap[rawFrom] || rawFrom);
        const to = langMap[rawTo] || rawTo;

        const cfg = (context && context.config) || {};
        const token = String(cfg.api_key || cfg.token || cfg.caiyunToken || (context && context.caiyunToken) || "").trim();
        if (!token) {
            throw new Error("Brak tokenu API Caiyun — wpisz własny token w Ustawieniach wtyczki");
        }

        const transType = (from === "auto") ? `auto2${to}` : `${from}2${to}`;

        const payload = {
            source: [text],
            trans_type: transType,
            request_id: "ocr-translator-" + Date.now(),
            detect: true
        };

        const res = await context.fetch("https://api.interpreter.caiyunai.com/v1/translator", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "x-authorization": "token " + token,
                "User-Agent": context.userAgent || "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
            },
            body: JSON.stringify(payload),
            timeout: 15
        });

        if (!res.ok) {
            throw new Error(`Caiyun HTTP ${res.status}: ${res.body.slice(0, 100)}`);
        }

        const json = res.json();
        if (json && Array.isArray(json.target) && json.target.length > 0) {
            return json.target.join("\n").trim();
        }

        throw new Error("Brak pola target w odpowiedzi Caiyun");
    }
};
