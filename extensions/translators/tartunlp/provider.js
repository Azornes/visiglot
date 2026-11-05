export default {
    async translate(text, fromLang, toLang, context) {
        if (!text || !text.trim()) {
            return "";
        }

        const langMap = {
            "en": "eng",
            "et": "est",
            "de": "ger",
            "lt": "lit",
            "lv": "lav",
            "fi": "fin",
            "ru": "rus",
            "uk": "ukr",
            "no": "nor",
            "hu": "hun",
            "sv": "swe",
            "se": "sme"
        };

        const rawFrom = (!fromLang || fromLang === "auto") ? "en" : fromLang.toLowerCase();
        const rawTo = (!toLang) ? "et" : toLang.toLowerCase();

        const from = langMap[rawFrom] || (rawFrom.length === 3 ? rawFrom : "eng");
        const to = langMap[rawTo] || (rawTo.length === 3 ? rawTo : "est");

        const data = {
            text: text,
            src: from,
            tgt: to,
            domain: "general",
            application: "ocr-translator"
        };

        const res = await context.fetch("https://api.tartunlp.ai/translation/v2", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Accept": "application/json",
                "x-api-key": "public"
            },
            body: JSON.stringify(data),
            timeout: 25
        });

        if (!res.ok) {
            throw new Error(`TartuNLP HTTP ${res.status}: ${res.body.slice(0, 100)}`);
        }

        const json = res.json();
        if (json) {
            if (typeof json.result === "string") {
                return json.result;
            }
            if (Array.isArray(json.result) && json.result.length > 0) {
                return json.result.join(" ");
            }
        }

        throw new Error("Nieprawidłowa odpowiedź z API TartuNLP");
    }
};
