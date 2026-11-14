/**
 * Dynamiczna Wtyczka Tłumacza dla Visiglot
 * 
 * Kod jest wykonywany w lekkim środowisku JavaScript (QuickJS) wewnątrz Rusta.
 * Każda zmiana w tym pliku jest aktywna po kliknięciu "Przeładuj wtyczki" w aplikacji.
 */
export default {
    /**
     * Główna funkcja tłumacząca tekst.
     * @param {string} text - Tekst do przetłumaczenia
     * @param {string} fromLang - Kod języka źródłowego (np. "en", "auto")
     * @param {string} toLang - Kod języka docelowego (np. "pl")
     * @param {object} context - Obiekt z narzędziami udostępnionymi przez Rust
     * @returns {Promise<string|object>} - Przetłumaczony tekst lub obiekt { translatedText: "..." }
     */
    async translate(text, _fromLang, _toLang, _context) {
        if (!text || !text.trim()) {
            return "";
        }

        throw new Error("Wtyczka 'Przykładowy Szablon Wtyczki' jest przykładowym szablonem deweloperskim — zaimplementuj logikę pobierania tłumaczeń w extensions/translators/example-template/provider.js lub wyłącz wtyczkę w Ustawieniach.");
    }
};
