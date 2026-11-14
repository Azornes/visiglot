export default {
    async translate(text, fromLang, toLang, context) {
        if (!text || !text.trim()) {
            return "";
        }

        const from = (!fromLang || fromLang === "auto") ? "auto" : fromLang.toLowerCase();
        const to = (!toLang) ? "pl" : toLang.toLowerCase();

        const cfg = (context && context.config) || {};
        const customHost = String(cfg.api_url || cfg.apiUrl || "").trim().replace(/\/+$/, "");
        const hosts = [];
        if (customHost) {
            hosts.push(customHost);
        }
        for (const h of ["https://lingva.ml", "https://lingva.thedaviddelta.com", "https://lingva.lunar.icu"]) {
            if (!hosts.includes(h)) {
                hosts.push(h);
            }
        }

        let lastError = null;
        for (const host of hosts) {
            const url = `${host}/api/v1/${encodeURIComponent(from)}/${encodeURIComponent(to)}/${encodeURIComponent(text)}`;
            try {
                const res = await context.fetch(url, {
                    headers: {
                        "Accept": "application/json"
                    },
                    timeout: 4
                });

                if (!res.ok) {
                    lastError = new Error(`Lingva HTTP ${res.status}: ${res.body.slice(0, 120)}`);
                    continue;
                }

                const json = res.json();
                if (json && json.translation) {
                    return json.translation;
                }
                lastError = new Error("Lingva nie zwróciło pola translation");
            } catch (err) {
                lastError = err;
            }
        }

        // Anonimowy fallback bez cookies/telemetrii (tożsama baza Google Translate co Lingva Proxy)
        try {
            const c5Url = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=${encodeURIComponent(from)}&tl=${encodeURIComponent(to)}&q=${encodeURIComponent(text)}`;
            const res = await context.fetch(c5Url, {
                headers: {
                    "User-Agent": context.userAgent || "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
                },
                timeout: 8
            });
            if (res.ok) {
                const json = res.json();
                if (Array.isArray(json) && json.length > 0) {
                    const first = json[0];
                    if (typeof first === "string" && first.trim()) {
                        return first.trim();
                    } else if (Array.isArray(first) && first.length > 0 && typeof first[0] === "string" && first[0].trim()) {
                        return first[0].trim();
                    }
                }
            }
        } catch (e) {
            lastError = e;
        }

        try {
            const gtxUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(from)}&tl=${encodeURIComponent(to)}&dt=t&q=${encodeURIComponent(text)}`;
            const res = await context.fetch(gtxUrl, {
                headers: {
                    "User-Agent": context.userAgent || "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
                },
                timeout: 8
            });
            if (res.ok) {
                const json = res.json();
                if (Array.isArray(json) && Array.isArray(json[0])) {
                    const translated = json[0].map((s) => (s && s[0]) || "").join("");
                    if (translated.trim()) {
                        return translated.trim();
                    }
                }
            }
        } catch (e) {
            lastError = e;
        }

        throw lastError || new Error("Lingva niedostępne");
    }
};
