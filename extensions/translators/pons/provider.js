export default {
    async translate(text, fromLang, toLang, context) {
        if (!text || !text.trim()) {
            return "";
        }

        const langMap = {
            "pl": "pl",
            "en": "en",
            "de": "de",
            "fr": "fr",
            "es": "es",
            "it": "it",
            "ru": "ru"
        };

        const rawFrom = (!fromLang || fromLang === "auto") ? "en" : fromLang.toLowerCase();
        const rawTo = (!toLang) ? "pl" : toLang.toLowerCase();

        const from = langMap[rawFrom] || rawFrom;
        const to = langMap[rawTo] || rawTo;

        const url = `https://en.pons.com/translate/${from}-${to}/${encodeURIComponent(text)}`;

        const res = await context.fetch(url, {
            headers: {
                "User-Agent": context.userAgent || "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                "Accept": "text/html,application/xhtml+xml"
            },
            timeout: 15
        });

        if (!res.ok) {
            throw new Error(`PONS HTTP ${res.status}`);
        }

        const html = res.body;

        // Wyciąganie tłumaczeń ze znaczników <div class="target"> lub <a ... class="dictLink">
        const targetRegex = /<div class="target"[^>]*>([\s\S]*?)<\/div>/g;
        let match;
        const results = [];
        while ((match = targetRegex.exec(html)) !== null) {
            const cleanText = match[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
            if (cleanText && !results.includes(cleanText)) {
                results.push(cleanText);
            }
        }

        if (results.length > 0) {
            return results.slice(0, 3).join("; ");
        }

        throw new Error("PONS nie znalazł definicji ani tłumaczenia dla podanego tekstu");
    }
};
