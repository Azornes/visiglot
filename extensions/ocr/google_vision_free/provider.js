function extractBox(vertices) {
    if (!vertices || !vertices.length) {
        return { x: 0, y: 0, width: 1, height: 1 };
    }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const v of vertices) {
        const x = (v && typeof v.x === 'number') ? v.x : 0;
        const y = (v && typeof v.y === 'number') ? v.y : 0;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
    }
    if (minX === Infinity) return { x: 0, y: 0, width: 1, height: 1 };
    return {
        x: Math.max(0, Math.round(minX)),
        y: Math.max(0, Math.round(minY)),
        width: Math.max(1, Math.round(maxX - minX)),
        height: Math.max(1, Math.round(maxY - minY))
    };
}

function parseGoogleVisionResponse(data) {
    if (!data || !data.responses || !data.responses.length) {
        return { text: "", lines: [] };
    }
    const first = data.responses[0];
    const lines = [];
    let fullText = "";

    if (first.fullTextAnnotation) {
        fullText = (first.fullTextAnnotation.text || "").trim();
        const pages = first.fullTextAnnotation.pages || [];

        for (const page of pages) {
            for (const block of (page.blocks || [])) {
                for (const para of (block.paragraphs || [])) {
                    let curWords = [];
                    let curLineText = [];

                    function flushLine() {
                        if (curWords.length === 0) return;
                        let lineMinX = Infinity, lineMinY = Infinity, lineMaxX = -Infinity, lineMaxY = -Infinity;
                        for (const w of curWords) {
                            if (w.x < lineMinX) lineMinX = w.x;
                            if (w.y < lineMinY) lineMinY = w.y;
                            if (w.x + w.width > lineMaxX) lineMaxX = w.x + w.width;
                            if (w.y + w.height > lineMaxY) lineMaxY = w.y + w.height;
                        }
                        lines.push({
                            text: curLineText.join(" ").trim(),
                            x: Math.max(0, Math.round(lineMinX)),
                            y: Math.max(0, Math.round(lineMinY)),
                            width: Math.max(1, Math.round(lineMaxX - lineMinX)),
                            height: Math.max(1, Math.round(lineMaxY - lineMinY)),
                            words: curWords.slice()
                        });
                        curWords = [];
                        curLineText = [];
                    }

                    for (const word of (para.words || [])) {
                        let wordText = "";
                        let isLineEnd = false;
                        for (const sym of (word.symbols || [])) {
                            wordText += sym.text || "";
                            const bType = sym.property && sym.property.detectedBreak && sym.property.detectedBreak.type;
                            if (bType === "LINE_BREAK" || bType === "EOL_SURE_SPACE") {
                                isLineEnd = true;
                            }
                        }
                        if (!wordText) continue;

                        const box = extractBox(word.boundingBox ? word.boundingBox.vertices : []);
                        curWords.push({
                            text: wordText,
                            x: box.x,
                            y: box.y,
                            width: box.width,
                            height: box.height,
                            confidence: typeof word.confidence === 'number' ? word.confidence : undefined
                        });
                        curLineText.push(wordText);

                        if (isLineEnd) {
                            flushLine();
                        }
                    }
                    flushLine();
                }
            }
        }
    } else if (first.textAnnotations && first.textAnnotations.length > 0) {
        fullText = (first.textAnnotations[0].description || "").trim();
        const rawWords = [];
        for (let i = 1; i < first.textAnnotations.length; i++) {
            const ann = first.textAnnotations[i];
            const wText = (ann.description || "").trim();
            if (!wText) continue;
            const box = extractBox(ann.boundingPoly ? ann.boundingPoly.vertices : []);
            rawWords.push({ text: wText, ...box });
        }
        rawWords.sort((a, b) => {
            if (Math.abs(a.y - b.y) <= 8) return a.x - b.x;
            return a.y - b.y;
        });

        let curLine = null;
        for (const w of rawWords) {
            if (!curLine) {
                curLine = {
                    text: w.text,
                    x: w.x,
                    y: w.y,
                    width: w.width,
                    height: w.height,
                    words: [{ text: w.text, x: w.x, y: w.y, width: w.width, height: w.height }]
                };
            } else {
                const rowOverlap = Math.min(curLine.y + curLine.height, w.y + w.height) - Math.max(curLine.y, w.y);
                const isSameRow = rowOverlap > 0 || Math.abs(curLine.y - w.y) <= 8;
                if (isSameRow) {
                    curLine.text += " " + w.text;
                    const right = Math.max(curLine.x + curLine.width, w.x + w.width);
                    const bottom = Math.max(curLine.y + curLine.height, w.y + w.height);
                    curLine.x = Math.min(curLine.x, w.x);
                    curLine.y = Math.min(curLine.y, w.y);
                    curLine.width = right - curLine.x;
                    curLine.height = bottom - curLine.y;
                    curLine.words.push({ text: w.text, x: w.x, y: w.y, width: w.width, height: w.height });
                } else {
                    lines.push(curLine);
                    curLine = {
                        text: w.text,
                        x: w.x,
                        y: w.y,
                        width: w.width,
                        height: w.height,
                        words: [{ text: w.text, x: w.x, y: w.y, width: w.width, height: w.height }]
                    };
                }
            }
        }
        if (curLine) lines.push(curLine);
    }

    if (!fullText && lines.length > 0) {
        fullText = lines.map(l => l.text).join("\n");
    }

    return {
        text: fullText,
        lines: lines
    };
}

export default {
    async recognize(imageBase64, lang, context) {
        if (!imageBase64 || !imageBase64.trim()) {
            return { text: "", lines: [] };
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
            timeout: 60,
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
        return parseGoogleVisionResponse(data);
    }
};
