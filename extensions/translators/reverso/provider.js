export default {
    async translate(text, fromLang, toLang, context) {
        if (!text || !text.trim()) {
            return "";
        }

        const langMap = {
            "en": "eng",
            "pl": "pol",
            "de": "ger",
            "fr": "fra",
            "es": "spa",
            "it": "ita",
            "ru": "rus",
            "zh": "chi",
            "ja": "jpn",
            "ar": "ara",
            "nl": "dut",
            "he": "heb",
            "pt": "por",
            "ro": "rum",
            "tr": "tur",
            "uk": "ukr",
            "sv": "swe"
        };

        const rawFrom = (!fromLang || fromLang === "auto") ? "en" : fromLang.toLowerCase();
        const rawTo = (!toLang) ? "pl" : toLang.toLowerCase();

        const from = langMap[rawFrom] || (rawFrom.length === 3 ? rawFrom : "eng");
        const to = langMap[rawTo] || (rawTo.length === 3 ? rawTo : "pol");

        const data = {
            input: text,
            from: from,
            to: to,
            format: "text",
            options: {
                origin: "translation.web",
                sentenceSplitter: true,
                contextResults: true,
                languageDetection: false
            }
        };

        const res = await context.fetch("https://api.reverso.net/translate/v1/translation", {
            method: "POST",
            headers: {
                "Content-Type": "application/json; charset=utf-8",
                "Accept": "application/json",
                "Origin": "https://www.reverso.net",
                "Referer": "https://www.reverso.net/text-translation"
            },
            body: JSON.stringify(data)
        });

        if (!res.ok) {
            throw new Error(`Reverso API zwróciło status HTTP ${res.status}: ${res.body.slice(0, 100)}`);
        }

        const json = res.json();
        if (json && Array.isArray(json.translation) && json.translation.length > 0) {
            return json.translation.join(" ");
        }

        if (json && json.text) {
            return json.text;
        }

        throw new Error("Brak pola translation w odpowiedzi Reverso");
    }
};
