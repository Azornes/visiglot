export default {
    async recognize(imageBase64, lang, context) {
        if (!imageBase64 || !imageBase64.trim()) {
            return "";
        }

        const token = (context && (context.captchaToken || context.token)) || "";
        if (!token || token.length < 20) {
            throw new Error(
                "Brak ważnego tokenu reCAPTCHA dla Google Free Vision.\n" +
                "Kliknij ikonę tarczy 🛡️ w Visiglot, aby otworzyć okno weryfikacji i rozwiązać reCAPTCHA!"
            );
        }

        const encodedServiceUrl = encodeURIComponent("https://vision.googleapis.com/v1/images:annotate");
        const url = `https://cxl-services.appspot.com/proxy?url=${encodedServiceUrl}&token=${encodeURIComponent(token)}`;

        const payload = {
            requests: [
                {
                    image: {
                        content: imageBase64
                    },
                    features: [
                        { type: "DOCUMENT_TEXT_DETECTION", maxResults: 50 },
                        { type: "TEXT_DETECTION", maxResults: 50 }
                    ]
                }
            ]
        };

        const res = await context.fetch(url, {
            method: "POST",
            headers: {
                "Content-Type": "text/plain;charset=UTF-8",
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
                "Origin": "https://cloud.google.com",
                "Referer": "https://cloud.google.com/"
            },
            body: JSON.stringify(payload)
        });

        if (!res.ok) {
            if (res.status === 502 || res.status === 401 || res.status === 403) {
                throw new Error(
                    `Google Free Vision odrzuciło zapytanie (HTTP ${res.status}). Token reCAPTCHA wygasł lub został już zużyty.\n` +
                    `Rozwiąż test reCAPTCHA ponownie w oknie resolvera 🛡️, lub przełącz silnik OCR na szybki i bezlimitowy Windows Media OCR!`
                );
            }
            throw new Error(`Google Free Vision błąd HTTP ${res.status}: ${res.body}`);
        }

        const data = res.json();
        if (data && data.responses && data.responses.length > 0) {
            const first = data.responses[0];
            if (first.fullTextAnnotation && first.fullTextAnnotation.text) {
                return first.fullTextAnnotation.text;
            }
            if (first.textAnnotations && first.textAnnotations.length > 0) {
                return first.textAnnotations[0].description || "";
            }
        }

        return "";
    }
};
