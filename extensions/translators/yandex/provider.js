let cachedSid = null;
let cachedSidTime = 0;

async function getSid(context) {
    const now = Date.now();
    if (cachedSid && (now - cachedSidTime < 2 * 60 * 60 * 1000)) {
        return cachedSid;
    }

    const widgetUrl = "https://translate.yandex.net/website-widget/v1/widget.js?widgetId=ytWidget&pageLang=es&widgetTheme=light&autoMode=false";
    const res = await context.fetch(widgetUrl, {
        headers: {
            "User-Agent": context.userAgent || "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
            "Referer": "https://yandex.com/"
        }
    });

    if (!res.ok) {
        throw new Error(`Nie udało się pobrać widgetu Yandex (HTTP ${res.status})`);
    }

    const jsCode = res.body;
    const match = jsCode.match(/sid:\s*'([0-9a-f.]+)'/);
    if (!match || !match[1]) {
        throw new Error("Nie znaleziono tokenu SID w kodzie widgetu Yandex");
    }

    cachedSid = match[1];
    cachedSidTime = now;
    return cachedSid;
}

export default {
    async translate(text, fromLang, toLang, context) {
        if (!text || !text.trim()) {
            return "";
        }

        const sid = await getSid(context);
        const from = (!fromLang || fromLang === "auto") ? "auto" : fromLang.toLowerCase();
        const to = (!toLang) ? "pl" : toLang.toLowerCase();

        const langParam = from === "auto" ? to : `${from}-${to}`;
        const apiUrl = `https://translate.yandex.net/api/v1/tr.json/translate?srv=tr-url-widget&id=${encodeURIComponent(sid)}-0-0&lang=${encodeURIComponent(langParam)}&text=${encodeURIComponent(text)}`;

        const res = await context.fetch(apiUrl, {
            headers: {
                "User-Agent": context.userAgent || "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                "Referer": "https://translate.yandex.ru/"
            }
        });

        if (!res.ok) {
            // Unieważnij SID na wypadek wygaśnięcia
            cachedSid = null;
            throw new Error(`Yandex HTTP ${res.status}: ${res.body.slice(0, 100)}`);
        }

        const json = res.json();
        if (json && Array.isArray(json.text) && json.text.length > 0) {
            return json.text.join(" ");
        }

        throw new Error("Brak pola text w odpowiedzi Yandex");
    }
};
