function decodeHtmlEntities(str) {
    return str
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, "\"")
        .replace(/&#39;|&apos;/g, "'")
        .replace(/&nbsp;/g, " ")
        .replace(/&ndash;/g, "-")
        .replace(/&mdash;/g, "—");
}

export default {
    async translate(text, fromLang, toLang, context) {
        if (!text || !text.trim()) {
            return "";
        }

        const langMap = {
            "en": "english",
            "pl": "polish",
            "de": "german",
            "fr": "french",
            "es": "spanish",
            "it": "italian",
            "pt": "portuguese",
            "ru": "russian",
            "ja": "japanese",
            "zh": "chinese",
            "zh-cn": "chinese",
            "zh-tw": "chinese"
        };

        const rawFrom = (!fromLang || fromLang === "auto") ? "en" : fromLang.toLowerCase();
        const rawTo = (!toLang) ? "pl" : toLang.toLowerCase();

        const from = langMap[rawFrom] || rawFrom;
        const to = langMap[rawTo] || rawTo;

        const url = `https://www.linguee.com/${from}-${to}/search/?source=${from}&query=${encodeURIComponent(text)}`;

        const res = await context.fetch(url, {
            headers: {
                "User-Agent": context.userAgent || "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                "Accept": "text/html,application/xhtml+xml"
            },
            timeout: 15
        });

        if (!res.ok) {
            throw new Error(`Linguee HTTP ${res.status}`);
        }

        const html = res.body || "";
        const results = [];
        let match;

        // Linguee używa pojedynczych lub podwójnych cudzysłowów w class='tag_trans' / class='dictLink'
        const transRegex = /<span[^>]*class=['"][^'"]*tag_trans[^'"]*['"][^>]*>[\s\S]*?<a[^>]*class=['"][^'"]*dictLink[^'"]*['"][^>]*>([\s\S]*?)<\/a>/g;
        while ((match = transRegex.exec(html)) !== null) {
            const cleanText = decodeHtmlEntities(match[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim());
            if (cleanText && cleanText.length > 1 && !results.includes(cleanText)) {
                results.push(cleanText);
            }
        }

        if (results.length === 0) {
            const featuredRegex = /<a[^>]*class=['"][^'"]*dictLink\s+featured[^'"]*['"][^>]*>([\s\S]*?)<\/a>/g;
            while ((match = featuredRegex.exec(html)) !== null) {
                const cleanText = decodeHtmlEntities(match[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim());
                if (cleanText && cleanText.length > 1 && !results.includes(cleanText)) {
                    results.push(cleanText);
                }
            }
        }

        if (results.length > 0) {
            return results.slice(0, 3).join("; ");
        }

        throw new Error("Linguee nie znalazło pasujących haseł słownikowych dla podanego zapytania");
    }
};
