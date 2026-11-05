# 🧩 Dynamiczne Wtyczki Tłumaczy (Dynamic Translator Extensions)

Architektura rozszerzeń wzorowana na systemie wtyczek **QuickJS** (`rquickjs`), pozwalająca na tworzenie, naprawianie i dodawanie dowolnych serwisów tłumaczeń bez konieczności rekompilacji aplikacji desktopowej!

---

## 📁 Gdzie znajdują się wtyczki?

Wtyczki są automatycznie skanowane z dwóch lokalizacji:
1. **Wersja deweloperska / wbudowana**:
   `extensions/translators/` (w katalogu głównym projektu lub obok pliku `.exe`)
2. **Katalog użytkownika (AppData)**:
   * **Windows**: `%LOCALAPPDATA%\ocr-subtitle-translator\extensions\translators\`
   * **Linux**: `~/.local/share/ocr-subtitle-translator/extensions/translators/`
   * **macOS**: `~/Library/Application Support/ocr-subtitle-translator/extensions/translators/`

Każde rozszerzenie znajduje się w osobnym podfolderze o identyfikatorze wtyczki:
```
extensions/translators/
├── bing/
│   ├── manifest.json
│   └── provider.js
├── mymemory/
│   ├── manifest.json
│   └── provider.js
└── moj-nowy-tlumacz/
    ├── manifest.json
    └── provider.js
```

---

## 📄 Struktura wtyczki

### 1. `manifest.json`
Plik z metadanymi wyświetlanymi w interfejsie użytkownika:
```json
{
  "id": "bing",
  "name": "Bing Translator",
  "version": "1.0.0",
  "description": "Dynamiczny tłumacz Microsoft Bing z tokenami sesyjnymi",
  "author": "Community",
  "enabled": true,
  "priority": 120
}
```

* `id` – unikalny identyfikator wtyczki (znaki alfanumeryczne, myślnik, podkreślnik).
* `name` – nazwa wyświetlana na liście dostawców w GUI.
* `version` – wersja wtyczki (semver, np. `1.0.0`).
* `description` – opis działania wtyczki.
* `enabled` – czy wtyczka jest aktywna (`true` / `false`).
* `priority` – priorytet wtyczki (wyższa liczba = wyżej na liście).

---

### 2. `provider.js`
Skrypt tłumaczący napisany w nowoczesnym JavaScript (ES Module lub CommonJS):

```javascript
export default {
    async translate(text, fromLang, toLang, context) {
        // 1. Wykonaj zapytanie sieciowe przez context.fetch (Rust reqwest)
        const res = await context.fetch("https://api.twojserwis.pl/translate", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                text: text,
                source: fromLang,
                target: toLang
            })
        });

        // 2. Odczytaj odpowiedź JSON
        const data = res.json();

        // 3. Zwróć string lub obiekt { translatedText: "..." }
        return data.translatedText;
    }
};
```

---

## 🛠️ Obiekty i funkcje dostępne w JavaScript

Wewnątrz skryptu `provider.js` dostępne są natywne narzędzia:

* **`context.fetch(url, options)`**
  * Asynchroniczne zapytanie HTTP wykonywane przez natywnego klienta Rust (`reqwest`).
  * Parametry `options`:
    * `method`: `"GET"`, `"POST"`, `"PUT"` (domyślnie `"GET"`)
    * `headers`: słownik nagłówków (np. `{ "Referer": "...", "Content-Type": "..." }`)
    * `body`: string z danymi (JSON, form-urlencoded itp.)
    * `timeout`: czas oczekiwania w sekundach (domyślnie `15`)
  * Obiekt odpowiedzi:
    * `res.status`: kod HTTP (np. `200`)
    * `res.ok`: `true` jeśli kod jest w przedziale 200–299
    * `res.url`: końcowy URL po ewentualnych przekierowaniach
    * `res.body`: treść odpowiedzi jako string
    * `res.text()`: zwraca treść odpowiedzi
    * `res.json()`: parsuje odpowiedź jako obiekt JSON

* **`context.userAgent`** – domyślny desktopowy User-Agent Chrome.
* **`context.fromLang` / `context.toLang`** – żądane języki.
* **`console.log(...)` / `console.warn(...)` / `console.error(...)`** – wypisywanie logów diagnostycznych do konsoli Rust.
* **`rot13(str)`**, **`atob(str)`**, **`btoa(str)`**, **`URL`**, **`encodeURIComponent`**, **`decodeURIComponent`**.

---

## 🚀 Jak zaktualizować lub naprawić wtyczkę?

1. Otwórz plik `provider.js` w notatniku lub VS Code.
2. Zmień adres URL, regex wyciągający token lub nagłówki.
3. Zapisz plik.
4. W aplikacji kliknij **"Przeładuj wtyczki"** w Ustawieniach.
5. Nowy algorytm działa natychmiast – **bez rekompilacji Rusta i bez przeładowywania aplikacji!**
