# Dynamiczne wtyczki QuickJS

System rozszerzeń oparty na QuickJS (`rquickjs`). Pozwala dodawać i modyfikować serwisy tłumaczeń oraz OCR bez rekompilacji aplikacji desktopowej.

## Katalogi wtyczek

Wtyczki dzielą się na dwa typy:
1. Tłumacze: `extensions/translators/`
2. Rozpoznawanie tekstu (OCR): `extensions/ocr/`

Aplikacja ładuje je z dwóch lokalizacji:
- Katalog projektu: `extensions/translators/` oraz `extensions/ocr/`
- Dane użytkownika (AppData):
  - `%LOCALAPPDATA%\visiglot\extensions\translators\`
  - `%LOCALAPPDATA%\visiglot\extensions\ocr\`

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

## Struktura wtyczki

Każda wtyczka składa się z dwóch plików w dedykowanym folderze:

### 1. `manifest.json`
Metadane wtyczki (wszystkie informacje o silniku, plakietkach i konfiguracji):
```json
{
  "id": "moj_serwis",
  "name": "Mój nowy serwis",
  "version": "1.0.0",
  "description": "Opis działania wtyczki",
  "author": "Twoje Imię / Społeczność",
  "enabled": true,
  "priority": 100,
  "specialization": "Własna Specjalizacja (np. Tłumaczenia Techniczne)",
  "highlights": [
    "Zaleta 1 — np. wysoka dokładność",
    "Zaleta 2 — np. brak opłat i limitów"
  ],
  "proTip": "Praktyczna wskazówka wyświetlana w oknie szczegółów wtyczki.",
  "bestFor": ["Gry RPG", "Dokumentacja techniczna"],
  "weaknesses": ["Wymaga połączenia internetowego"],
  "supportedLanguages": ["en", "pl", "de", "ja"],
  "configSchema": [
    {
      "id": "api_key",
      "label": "Klucz API",
      "type": "secret",
      "placeholder": "Wpisz klucz API...",
      "hint": "Klucz z panelu serwisu"
    }
  ]
}
```
Aplikacja automatycznie generuje z tych danych karty w interfejsie użytkownika, systemie benchmarków oraz ustawieniach wtyczek bez konieczności modyfikacji kodu aplikacji.

### 2. `provider.js`
Kod JavaScript wykonywany wewnątrz silnika QuickJS.

Dla tłumaczy (`extensions/translators/`):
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

Dla OCR (`extensions/ocr/`):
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

## Obiekty i funkcje w `context`

* `context.fetch(url, options)`: asynchroniczne żądanie HTTP przez klienta `reqwest` w Rust:
  * `method`: `"GET"`, `"POST"`, `"PUT"`
  * `headers`: słownik nagłówków (np. `{ "Content-Type": "application/json" }`)
  * `body`: treść żądania
  * `timeout`: czas oczekiwania w sekundach
  * Zwraca obiekt z polami `status`, `ok`, `url`, `body` oraz metodami `text()` i `json()`.
* `context.userAgent`: domyślny nagłówek User-Agent przeglądarki Chrome.
* `console.log(...)`, `console.warn(...)`, `console.error(...)`: logowanie do konsoli Rusta.
* Funkcje pomocnicze: `rot13(str)`, `atob(str)`, `btoa(str)`, `URL`, `encodeURIComponent`, `decodeURIComponent`.

## Edycja i przeładowywanie

1. Zmodyfikuj kod w `provider.js`.
2. Kliknij "Przeładuj wtyczki" w ustawieniach aplikacji.
3. Nowa logika działa od razu, bez konieczności ponownego budowania aplikacji (`cargo build`).
