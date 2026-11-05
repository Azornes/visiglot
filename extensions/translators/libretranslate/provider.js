export default {
    async translate(text, fromLang, toLang, context) {
        if (!text || !text.trim()) {
            return "";
        }

        const from = (!fromLang || fromLang === "auto") ? "auto" : fromLang.toLowerCase();
        const to = (!toLang) ? "pl" : toLang.toLowerCase();

        // Lista instancji publicznych i lokalnych LibreTranslate
        const instances = [
            "https://translate.terraprint.co/translate",
            "https://libretranslate.de/translate",
            "http://127.0.0.1:5000/translate"
        ];

        let lastError = null;

        for (const host of instances) {
            try {
                const res = await context.fetch(host, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        "Accept": "application/json"
                    },
                    body: JSON.stringify({
                        q: text,
                        source: from,
                        target: to,
                        format: "text"
                    })
                });

                if (res.ok) {
                    const json = res.json();
                    if (json && json.translatedText) {
                        return json.translatedText;
                    }
                } else {
                    lastError = new Error(`Instancja ${host} zwróciła HTTP ${res.status}`);
                }
            } catch (err) {
                lastError = err;
            }
        }

        throw new Error(`Wszystkie instancje LibreTranslate były niedostępne. Ostatni błąd: ${lastError ? lastError.message : "nieznany"}`);
    }
};
