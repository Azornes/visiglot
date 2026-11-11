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

        const bodyParams = `base64Image=data:image/png;base64,${encodeURIComponent(imageBase64)}&language=${encodeURIComponent(ocrLang)}&isOverlayRequired=true`;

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
            const first = data.ParsedResults[0];
            const parsedText = (first.ParsedText || "").trim();
            const rawLines = (first.TextOverlay && Array.isArray(first.TextOverlay.Lines))
                ? first.TextOverlay.Lines
                : [];

            const lines = [];
            for (const rl of rawLines) {
                const rawWords = Array.isArray(rl.Words) ? rl.Words : [];
                const words = [];
                let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

                for (const rw of rawWords) {
                    const wText = (rw.WordText || "").trim();
                    if (!wText) continue;
                    const wx = Math.max(0, Math.round(Number(rw.Left) || 0));
                    const wy = Math.max(0, Math.round(Number(rw.Top) || 0));
                    const ww = Math.max(1, Math.round(Number(rw.Width) || 1));
                    const wh = Math.max(1, Math.round(Number(rw.Height) || 1));
                    if (wx < minX) minX = wx;
                    if (wy < minY) minY = wy;
                    if (wx + ww > maxX) maxX = wx + ww;
                    if (wy + wh > maxY) maxY = wy + wh;
                    words.push({
                        text: wText,
                        x: wx,
                        y: wy,
                        width: ww,
                        height: wh
                    });
                }

                const lineText = (rl.LineText || words.map(w => w.text).join(" ")).trim();
                if (!lineText) continue;

                if (minX === Infinity) {
                    minX = 0;
                    minY = Math.max(0, Math.round(Number(rl.MinTop) || 0));
                    maxX = 100;
                    maxY = minY + Math.max(1, Math.round(Number(rl.MaxHeight) || 16));
                }

                lines.push({
                    text: lineText,
                    x: minX,
                    y: minY,
                    width: Math.max(1, maxX - minX),
                    height: Math.max(1, maxY - minY),
                    words
                });
            }

            return {
                text: parsedText,
                lines
            };
        }

        return { text: "", lines: [] };
    }
};
