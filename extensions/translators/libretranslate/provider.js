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

        // Lista instancji (najpierw własna konfiguracja i localhost, potem publiczny mirror)
        const instances = [];
        if (customUrlRaw) {
            instances.push(normalizeTranslateUrl(customUrlRaw));
        }
        for (const fallbackHost of [
            "http://127.0.0.1:5000/translate",
            "https://translate.terraprint.co/translate"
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
                    const bodyTrimmed = (res.body || "").trim();
                    if (bodyTrimmed.startsWith("<")) {
                        lastError = new Error(`Instancja ${host} zwróciła stronę HTML zamiast API JSON`);
                        continue;
                    }
                    let json = null;
                    try {
                        json = res.json();
                    } catch {
                        lastError = new Error(`Instancja ${host} zwróciła nieprawidłowy JSON`);
                        continue;
                    }
                    if (json && json.translatedText) {
                        return json.translatedText;
                    }
                    if (json && json.error) {
                        lastError = new Error(`LibreTranslate (${host}): ${json.error}`);
                    }
                } else {
                    lastError = new Error(`Instancja ${host} zwróciła HTTP ${res.status}`);
                }
            } catch (err) {
                lastError = err;
            }
        }

        throw new Error(`Brak działającej publicznej instancji LibreTranslate — skonfiguruj własny adres serwera lub klucz API (${lastError ? lastError.message : "niedostępne"})`);
    }
};
