export default {
    async translate(text, fromLang, toLang, context) {
        if (!text || !text.trim()) {
            return "";
        }

        const rawFrom = (!fromLang || fromLang === "auto") ? "auto" : fromLang.toLowerCase();
        const rawTo = (!toLang) ? "pl" : toLang.toLowerCase();

        // Publiczny endpoint Alibaba Translate
        const url = "https://translate.alibaba.com/translation/text/translate";
        const formBody = `srcLang=${encodeURIComponent(rawFrom)}&tgtLang=${encodeURIComponent(rawTo)}&srcText=${encodeURIComponent(text)}&viewType=web`;

        const res = await context.fetch(url, {
            method: "POST",
            headers: {
                "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
                "User-Agent": context.userAgent || "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                "Referer": "https://translate.alibaba.com/"
            },
            body: formBody,
            timeout: 15
        });

        if (!res.ok) {
            throw new Error(`Alibaba HTTP ${res.status}: ${res.body.slice(0, 100)}`);
        }

        const json = res.json();
        if (json && json.data && json.data.translateText) {
            return json.data.translateText.trim();
        }

        throw new Error("Brak pola translateText w odpowiedzi Alibaba");
    }
};
