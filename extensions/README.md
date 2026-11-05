# 🧩 Dynamiczne Wtyczki (QuickJS Extensions)

Architektura rozszerzeń wzorowana na systemie wtyczek **QuickJS** (`rquickjs`), pozwalająca na tworzenie, naprawianie i dodawanie dowolnych serwisów tłumaczeń i OCR bez konieczności rekompilacji aplikacji desktopowej!

---

## 📁 Katalogi Wtyczek

Wtyczki są podzielone na dwie główne kategorie:
1. **Tłumacze**: `extensions/translators/`
2. **Rozpoznawanie tekstu (OCR)**: `extensions/ocr/`

Są one automatycznie skanowane z:
- **Katalogu aplikacji / projektu**: `extensions/translators/` oraz `extensions/ocr/`
- **Katalogu danych użytkownika (AppData)**:
  - `%LOCALAPPDATA%\ocr-subtitle-translator\extensions\translators\`
  - `%LOCALAPPDATA%\ocr-subtitle-translator\extensions\ocr\`

```
extensions/
├── translators/
│   ├── bing/
│   │   ├── manifest.json
│   │   └── provider.js
│   ├── mymemory/
│   │   ├── manifest.json
│   │   └── provider.js
│   └── lingva/
│       ├── manifest.json
│       └── provider.js
└── ocr/
    ├── google_vision_free/
    │   ├── manifest.json
    │   └── provider.js
    └── ocr_space/
        ├── manifest.json
        └── provider.js
```

---

## 📄 Struktura Wtyczki

Każda wtyczka składa się z dwóch plików w dedykowanym folderze:

### 1. `manifest.json`
Metadane wtyczki konfiguracyjnej:
```json
{
  "id": "moj_serwis",
  "name": "Mój Nowy Serwis",
  "version": "1.0.0",
  "description": "Opis działania wtyczki",
  "author": "Community",
  "enabled": true,
  "priority": 100
}
```

### 2. `provider.js`
Kod JavaScript wykonywany wewnątrz Rusta w mikro-silniku QuickJS.

#### Dla Tłumaczy (`extensions/translators/`):
```javascript
export default {
    async translate(text, fromLang, toLang, context) {
        const res = await context.fetch("https://api.serwis.pl/translate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ q: text, from: fromLang, to: toLang })
        });
        const data = res.json();
        return data.translatedText;
    }
};
```

#### Dla OCR (`extensions/ocr/`):
```javascript
export default {
    async recognize(imageBase64, lang, context) {
        const res = await context.fetch("https://api.ocr-serwis.pl/parse", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ image: imageBase64, language: lang })
        });
        const data = res.json();
        return data.recognizedText;
    }
};
```

---

## 🛠️ Obiekty i funkcje dostępne w `context`

* **`context.fetch(url, options)`** – Asynchroniczne żądanie HTTP przez natywnego klienta `reqwest` w Rust:
  * `method`: `"GET"`, `"POST"`, `"PUT"`
  * `headers`: słownik nagłówków (np. `{ "Content-Type": "..." }`)
  * `body`: string payload
  * `timeout`: czas oczekiwania w sekundach
  * Zwraca: `{ status, ok, url, body, text(), json() }`
* **`context.userAgent`** – Domyślny nagłówek User-Agent przeglądarki Chrome.
* **`console.log(...)` / `console.warn(...)` / `console.error(...)`** – Logowanie do konsoli Rusta.
* **`rot13(str)`**, **`atob(str)`**, **`btoa(str)`**, **`URL`**, **`encodeURIComponent`**, **`decodeURIComponent`**.

---

## 🚀 Jak edytować i przeładowywać?

1. Zmodyfikuj kod w `provider.js`.
2. Kliknij **"Przeładuj wtyczki"** w Ustawieniach aplikacji.
3. Nowa logika działa od razu, bez konieczności ponownego budowania aplikacji (`cargo build`)!
