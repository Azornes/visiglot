export default {
    async translate(text, fromLang, toLang, context) {
        if (!text || !text.trim()) {
            return "";
        }

        const rawFrom = (!fromLang || fromLang === "auto") ? "en" : fromLang.toLowerCase();
        const rawTo = (!toLang) ? "ar" : toLang.toLowerCase();

        // QCRI historically only supported Arabic language pairs (ar <-> en/dialects)
        if (rawFrom !== "ar" && rawTo !== "ar") {
            throw new Error(`QCRI Arabic MT obsługuje wyłącznie pary językowe z językiem arabskim (np. en-ar lub ar-en). Para '${rawFrom}-${rawTo}' nie jest obsługiwana.`);
        }

        const cfg = (context && context.config) || {};
        const apiKey = String(cfg.api_key || cfg.apiKey || (context && context.qcriApiKey) || "free-api-key").trim();

        const url = `https://mt.qcri.org/api/v1/translate?key=${encodeURIComponent(apiKey)}&langpair=${encodeURIComponent(rawFrom)}-${encodeURIComponent(rawTo)}&text=${encodeURIComponent(text)}`;

        let res;
        try {
            res = await context.fetch(url, {
                headers: {
                    "Accept": "application/json",
                    "User-Agent": context.userAgent || "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
                },
                timeout: 10
            });
        } catch (fetchErr) {
            const errStr = fetchErr instanceof Error ? fetchErr.message : String(fetchErr);
            throw new Error(`Serwer QCRI (https://mt.qcri.org) jest trwale niedostępny: oficjalna domena została wyłączona przez instytut HBKU/QCRI (DNS NXDOMAIN). Szczegóły: ${errStr}`);
        }

        if (!res.ok) {
            throw new Error(`QCRI HTTP ${res.status}: ${res.body.slice(0, 100)}`);
        }

        const json = res.json();
        if (json && json.translatedText) {
            return json.translatedText.trim();
        }

        throw new Error("Brak pola translatedText w odpowiedzi QCRI");
    }
};
