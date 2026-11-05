export default {
    async recognize(imageBase64, lang, context) {
        if (!imageBase64 || !imageBase64.trim()) {
            return "";
        }

        const url = "https://cxl-services.appspot.com/proxy?url=https://vision.googleapis.com/v1/images:annotate&token=03AG";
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
                "Content-Type": "text/plain;charset=UTF-8"
            },
            body: JSON.stringify(payload)
        });

        if (!res.ok) {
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
