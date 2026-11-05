export default {
    async translate(text, fromLang, toLang, context) {
        if (!text || !text.trim()) {
            return "";
        }

        const from = (!fromLang || fromLang === "auto") ? "en" : fromLang.toLowerCase();
        const to = (!toLang) ? "pl" : toLang.toLowerCase();

        const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(from)}|${encodeURIComponent(to)}`;
        const res = await context.fetch(url, {
            headers: {
                "Accept": "application/json"
            }
        });

        if (!res.ok) {
            throw new Error(`MyMemory HTTP ${res.status}: ${res.body}`);
        }

        const json = res.json();
        if (json && json.responseData && json.responseData.translatedText) {
            const translated = json.responseData.translatedText;
            if (!translated.includes("MYMEMORY WARNING")) {
                return translated;
            }
        }

        throw new Error("MyMemory nie zwróciło poprawnego tłumaczenia");
    }
};
