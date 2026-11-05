export default {
    async recognize(imageBase64, lang, context) {
        if (!imageBase64 || !imageBase64.trim()) {
            return "";
        }

        const l = (lang || "").toLowerCase();
        let ocrLang = "eng";
        if (l.includes("pol") || l === "pl") {
            ocrLang = "pol";
        } else if (l.includes("ger") || l === "de") {
            ocrLang = "ger";
        } else if (l.includes("fre") || l === "fr") {
            ocrLang = "fre";
        } else if (l.includes("jpn") || l === "ja") {
            ocrLang = "jpn";
        } else if (l.includes("chi") || l === "zh") {
            ocrLang = "chs";
        }

        const bodyParams = `base64Image=data:image/png;base64,${encodeURIComponent(imageBase64)}&language=${encodeURIComponent(ocrLang)}&isOverlayRequired=false`;

        const res = await context.fetch("https://api.ocr.space/parse/image", {
            method: "POST",
            headers: {
                "Content-Type": "application/x-www-form-urlencoded",
                "apikey": "helloworld"
            },
            body: bodyParams
        });

        if (!res.ok) {
            throw new Error(`OCR.space HTTP ${res.status}: ${res.body}`);
        }

        const data = res.json();
        if (data && data.ParsedResults && data.ParsedResults.length > 0) {
            return data.ParsedResults[0].ParsedText || "";
        }

        return "";
    }
};
