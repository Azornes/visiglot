export default {
    async translate(text, fromLang, toLang, context) {
        if (!text || !text.trim()) {
            return "";
        }

        const from = (!fromLang || fromLang === "auto") ? "any source language" : fromLang;
        const to = (!toLang) ? "Polish" : toLang;

        // Klucz API Gemini - może być podany w konfiguracji lub zmiennej środowiskowej
        const apiKey = (context && context.apiKey) || "";

        const prompt = `Translate the following text into ${to} (from ${from}). Return ONLY the translated text without commentary, quotes or formatting:\n\n${text}`;

        const model = "gemini-2.5-flash";
        const url = apiKey 
            ? `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`
            : `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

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
