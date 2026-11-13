let cachedVqd = null;

function getHeaderCI(headers, name) {
    if (!headers) return null;
    if (typeof headers.get === "function") {
        const direct = headers.get(name);
        if (direct) return direct;
    }
    const target = name.toLowerCase();
    for (const key of Object.keys(headers)) {
        if (key.toLowerCase() === target && headers[key]) {
            return headers[key];
        }
    }
    return null;
}

async function getVqd(context) {
    if (cachedVqd) {
        return cachedVqd;
    }

    const res = await context.fetch("https://duckduckgo.com/duckchat/v1/status", {
        headers: {
            "x-vqd-accept": "1",
            "User-Agent": context.userAgent || "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
            "Accept": "*/*"
        }
    });

    if (!res.ok) {
        throw new Error(`Błąd pobierania tokenu sesji DuckDuckGo: HTTP ${res.status}`);
    }

    const vqd = getHeaderCI(res.headers, "x-vqd-4");

    if (!vqd) {
        const vqdHash = getHeaderCI(res.headers, "x-vqd-hash-1");
        if (vqdHash) {
            throw new Error("DuckDuckGo AI wymaga teraz weryfikacji przeglądarkowej (x-vqd-hash-1) niedostępnej w QuickJS");
        }
        throw new Error("Brak nagłówka x-vqd-4 w odpowiedzi DuckDuckGo status");
    }

    cachedVqd = vqd;
    return vqd;
}

export default {
    async translate(text, fromLang, toLang, context) {
        if (!text || !text.trim()) {
            return "";
        }

        const from = (!fromLang || fromLang === "auto") ? "any source language" : fromLang;
        const to = (!toLang) ? "Polish" : toLang;

        let vqd = await getVqd(context);

        const prompt = `You are a professional translator. Translate the following text into ${to} (from ${from}). Return ONLY the raw translation, without any explanations, notes, or markdown formatting.\n\nText to translate:\n${text}`;

        const payload = {
            model: "gpt-4o-mini",
            messages: [
                {
                    role: "user",
                    content: prompt
                }
            ]
        };

        const res = await context.fetch("https://duckduckgo.com/duckchat/v1/chat", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Accept": "text/event-stream",
                "x-vqd-4": vqd,
                "User-Agent": context.userAgent || "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
            },
            body: JSON.stringify(payload),
            timeout: 20
        });

        if (!res.ok) {
            cachedVqd = null; // Unieważnij token
            throw new Error(`DuckDuckGo Chat HTTP ${res.status}: ${res.body.slice(0, 100)}`);
        }

        // Zaktualizuj token VQD dla następnego żądania jeśli zwrócono nowy
        if (res.headers && typeof res.headers.get === "function") {
            const nextVqd = res.headers.get("x-vqd-4");
            if (nextVqd) cachedVqd = nextVqd;
        }

        // Parsowanie odpowiedzi SSE
        let fullMessage = "";
        const lines = res.body.split("\n");
        for (const line of lines) {
            const trimmed = line.trim();
            if (trimmed.startsWith("data: ")) {
                const dataPart = trimmed.slice(6).trim();
                if (dataPart === "[DONE]") break;
                try {
                    const parsed = JSON.parse(dataPart);
                    if (parsed.message) {
                        fullMessage += parsed.message;
                    }
                } catch {
                    // Ignoruj niepełne fragmenty JSON
                }
            }
        }

        if (fullMessage.trim()) {
            return fullMessage.trim();
        }

        throw new Error("DuckDuckGo nie zwróciło zawartości tłumaczenia");
    }
};
