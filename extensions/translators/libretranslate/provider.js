export default {
    async translate(text, fromLang, toLang, context) {
        if (!text || !text.trim()) {
            return "";
        }

        const from = (!fromLang || fromLang === "auto") ? "auto" : fromLang.toLowerCase();
        const to = (!toLang) ? "pl" : toLang.toLowerCase();

        const cfg = (context && context.config) || {};
        const customUrlRaw = String(cfg.api_url || cfg.apiUrl || "").trim();
        const apiKey = String(cfg.api_key || cfg.apiKey || "").trim();

        const normalizeTranslateUrl = (raw) => {
            const cleaned = raw.replace(/\/+$/, "");
            return cleaned.endsWith("/translate") ? cleaned : `${cleaned}/translate`;
        };

        // Lista instancji (najpierw własna konfiguracja i localhost, potem publiczne mirrory)
        const instances = [];
        if (customUrlRaw) {
            instances.push(normalizeTranslateUrl(customUrlRaw));
        }
        for (const fallbackHost of [
            "http://127.0.0.1:5000/translate",
            "https://translate.terraprint.co/translate",
            "https://libretranslate.de/translate"
        ]) {
            if (!instances.includes(fallbackHost)) {
                instances.push(fallbackHost);
            }
        }

        let lastError = null;

        for (const host of instances) {
            try {
                const payload = {
                    q: text,
                    source: from,
                    target: to,
                    format: "text"
                };
                if (apiKey) {
                    payload.api_key = apiKey;
                }
                const res = await context.fetch(host, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        "Accept": "application/json"
                    },
                    body: JSON.stringify(payload),
                    timeout: 10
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
