/**
 * Dynamiczna Wtyczka OCR dla OCR & Subtitle Translator
 * 
 * Kod jest wykonywany w QuickJS wewnątrz Rusta.
 * Przyjmuje obrazek w formacie Base64 i zwraca rozpoznany tekst.
 */
export default {
    /**
     * Główna funkcja rozpoznająca tekst z obrazu.
     * @param {string} imageBase64 - Obraz w formacie Base64
     * @param {string} lang - Żądany język (np. "auto", "pl", "en")
     * @param {object} context - Narzędzia z Rusta (fetch, console, userAgent)
     * @returns {Promise<string|object>} - Rozpoznany tekst
     */
    async recognize(imageBase64, lang, _context) {
        if (!imageBase64 || !imageBase64.trim()) {
            return "";
        }

        console.log(`[Szablon OCR] Przetwarzam obraz (${imageBase64.length} znaków base64) dla języka: ${lang}`);

        // Wykonaj zapytanie sieciowe przez natywnego klienta Rust (context.fetch):
        // const res = await context.fetch("https://twoj-serwer-ocr.pl/api", {
        //     method: "POST",
        //     headers: { "Content-Type": "application/json" },
        //     body: JSON.stringify({ image: imageBase64, language: lang })
        // });
        // const data = res.json();
        // return data.text;

        return `[Rozpoznany tekst z wtyczki]: Obraz o wielkości ${imageBase64.length} bajtów`;
    }
};
