export default {
    async translate(text, fromLang, toLang, context) {
        if (!text || !text.trim()) {
            return "";
        }

        const langMap = {
            "zh": "zh",
            "zh-cn": "zh",
            "zh-tw": "zh-tw",
            "en": "en",
            "pl": "pl",
            "de": "de",
            "fr": "fr",
            "es": "es",
            "it": "it",
            "ja": "ja",
            "ko": "ko",
            "ru": "ru",
            "pt": "pt",
            "ar": "ar",
            "vi": "vi",
            "th": "th",
            "tr": "tr"
        };

        const srcKey = (!fromLang || fromLang === "auto") ? "auto" : fromLang.toLowerCase();
        const tgtKey = (!toLang) ? "pl" : toLang.toLowerCase();

        const source = (srcKey === "auto") ? "auto" : (langMap[srcKey] || srcKey);
        const target = langMap[tgtKey] || tgtKey;

        const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";

        // 1. Pobierz stronę domową Alibaba, aby uzyskać ciasteczka sesyjne
        const hostRes = await context.fetch("https://translate.alibaba.com", {
            headers: {
                "User-Agent": ua,
                "Accept-Language": "en-US,en;q=0.9"
            }
        });

        const cookies = hostRes.cookies || "";

        // 2. Pobierz token CSRF
        const csrfRes = await context.fetch("https://translate.alibaba.com/api/translate/csrftoken", {
            headers: {
                "User-Agent": ua,
                "Referer": "https://translate.alibaba.com",
                "Cookie": cookies
            }
        });

        if (!csrfRes.ok) {
            throw new Error(`Błąd pobierania tokenu CSRF Alibaba (HTTP ${csrfRes.status})`);
        }

        const csrf = csrfRes.json();
        const csrfToken = (csrf && csrf.token) ? csrf.token : "";
        const csrfHeader = (csrf && csrf.headerName) ? csrf.headerName : "X-XSRF-TOKEN_PROPERTY_ITEM";

        // 3. Wyślij zapytanie o tłumaczenie
        const bodyParams = [
            "query=" + encodeURIComponent(text),
            "&srcLang=" + encodeURIComponent(source),
            "&tgtLang=" + encodeURIComponent(target),
            "&_csrf=" + encodeURIComponent(csrfToken),
            "&domain=general"
        ].join("");

        const reqHeaders = {
            "Content-Type": "application/x-www-form-urlencoded",
            "User-Agent": ua,
            "Referer": "https://translate.alibaba.com",
            "Origin": "https://translate.alibaba.com",
            "Cookie": cookies
        };
        if (csrfToken) {
            reqHeaders[csrfHeader] = csrfToken;
        }

        const res = await context.fetch("https://translate.alibaba.com/api/translate/text", {
            method: "POST",
            headers: reqHeaders,
            body: bodyParams
        });

        if (!res.ok) {
            throw new Error(`Błąd Alibaba Translate (HTTP ${res.status}): ${res.body}`);
        }

        const data = res.json();
        if (data && data.data && data.data.translateText) {
            return data.data.translateText;
        }

        if (data && data.message && !data.success) {
            throw new Error(`Alibaba Translate błąd: ${data.message}`);
        }

        throw new Error("Nieoczekiwana odpowiedź Alibaba Translate: " + res.body);
    }
};
