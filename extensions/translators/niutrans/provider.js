export default {
    async translate(text, fromLang, toLang, context) {
        if (!text || !text.trim()) {
            return "";
        }

        const rawFrom = (!fromLang || fromLang === "auto") ? "auto" : fromLang.toLowerCase();
        const rawTo = (!toLang) ? "pl" : toLang.toLowerCase();

        const apikey = (context && context.niutransApiKey) || "";

        const payload = {
            from: rawFrom,
            to: rawTo,
            src_text: text
        };
        if (apikey) {
            payload.apikey = apikey;
        }

        const res = await context.fetch("https://api.niutrans.com/NiuTransServer/translation", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "User-Agent": context.userAgent || "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
            },
            body: JSON.stringify(payload),
            timeout: 15
        });

        if (!res.ok) {
            throw new Error(`NiuTrans HTTP ${res.status}: ${res.body.slice(0, 100)}`);
        }

        const json = res.json();
        if (json && json.tgt_text) {
            return json.tgt_text.trim();
        }

        throw new Error("Brak pola tgt_text w odpowiedzi NiuTrans");
    }
};
