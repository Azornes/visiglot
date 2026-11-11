export default {
    async translate(text, fromLang, toLang, context) {
        if (!text || !text.trim()) {
            return "";
        }

        const from = (!fromLang || fromLang === "auto") ? "any source language" : fromLang;
        const to = (!toLang) ? "Polish" : toLang;

        const cfg = (context && context.config) || {};
        // Klucz API Gemini - z konfiguracji wtyczki lub kontekstu
        const apiKey = String(cfg.api_key || cfg.apiKey || (context && context.apiKey) || "").trim();
        if (!apiKey) {
            throw new Error("Brak klucza API Google Gemini — wpisz go w Ustawieniach wtyczki (aistudio.google.com)");
        }

        const prompt = `Translate the following text into ${to} (from ${from}). Return ONLY the translated text without commentary, quotes or formatting:\n\n${text}`;

        const model = String(cfg.model || (context && context.model) || "gemini-2.5-flash").trim() || "gemini-2.5-flash";
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

        const res = await context.fetch(url, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                contents: [
                    {
                        role: "user",
                        parts: [
                            { text: prompt }
                        ]
                    }
                ]
            }),
            timeout: 25
        });

        if (!res.ok) {
            throw new Error(`Google Gemini HTTP ${res.status}: ${res.body.slice(0, 120)}`);
        }

        const json = res.json();
        if (json && Array.isArray(json.candidates) && json.candidates.length > 0) {
            const candidate = json.candidates[0];
            if (candidate.content && Array.isArray(candidate.content.parts)) {
                const resultText = candidate.content.parts
                    .map(p => p.text || "")
                    .join("");
                return resultText.trim();
            }
        }

        throw new Error("Nieprawidłowa odpowiedź z API Google Gemini");
    }
};
