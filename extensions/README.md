# Dynamic QuickJS Plugins

Extension system powered by QuickJS (`rquickjs`). It lets you add and modify translation and OCR providers without recompiling the desktop application.

## Plugin Directories

Plugins are grouped into two types:
1. Translators: `extensions/translators/`
2. Optical Character Recognition (OCR): `extensions/ocr/`

The application loads them from two locations:
- Project directory: `extensions/translators/` and `extensions/ocr/`
- User data directory (AppData):
  - `%LOCALAPPDATA%\visiglot\extensions\translators\`
  - `%LOCALAPPDATA%\visiglot\extensions\ocr\`

```
extensions/
├── translators/
│   ├── mymemory/
│   │   ├── manifest.json
│   │   └── provider.js
│   ├── tartunlp/
│   │   ├── manifest.json
│   │   └── provider.js
│   └── libretranslate/
│       ├── manifest.json
│       └── provider.js
└── ocr/
    └── example-template/
        ├── manifest.json
        └── provider.js
```

> Unofficial web-scraper and proxy extensions (including `bing`, `lingva`, `ocr_space`, etc.) are maintained in the public [`Azornes/visiglot-community-plugins`](https://github.com/Azornes/visiglot-community-plugins) repository and can be installed in one click from the built-in Marketplace.

## Plugin Structure

Each plugin consists of two files inside its own directory:

### 1. `manifest.json`
Plugin metadata (engine details, badges, and configuration schema):
```json
{
  "id": "my_service",
  "name": "My New Service",
  "version": "1.0.0",
  "description": "What this plugin does",
  "author": "Your Name / Community",
  "enabled": true,
  "priority": 100,
  "specialization": "Custom Specialization (e.g. Technical Translation)",
  "highlights": [
    "Highlight 1 — e.g. high accuracy",
    "Highlight 2 — e.g. free tier with no key required"
  ],
  "proTip": "Practical tip displayed in the plugin details modal.",
  "bestFor": ["RPG games", "Technical documentation"],
  "weaknesses": ["Requires an internet connection"],
  "supportedLanguages": ["en", "pl", "de", "ja"],
  "configSchema": [
    {
      "id": "api_key",
      "label": "API Key",
      "type": "secret",
      "placeholder": "Enter API key...",
      "hint": "API key from the provider dashboard"
    }
  ]
}
```
The application automatically generates UI cards, benchmark entries, and plugin settings fields from this metadata with no app code changes required.

### 2. `provider.js`
JavaScript code executed inside the QuickJS runtime.

For translators (`extensions/translators/`):
```javascript
export default {
    async translate(text, fromLang, toLang, context) {
        const res = await context.fetch("https://api.example.com/translate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ q: text, from: fromLang, to: toLang })
        });
        const data = res.json();
        return data.translatedText;
    }
};
```

For OCR (`extensions/ocr/`):
```javascript
export default {
    async recognize(imageBase64, lang, context) {
        const res = await context.fetch("https://api.ocr-example.com/parse", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ image: imageBase64, language: lang })
        });
        const data = res.json();
        return data.recognizedText;
    }
};
```

## `context` Objects and Helpers

* `context.fetch(url, options)`: asynchronous HTTP request performed via the Rust `reqwest` client:
  * `method`: `"GET"`, `"POST"`, `"PUT"`
  * `headers`: header dictionary (e.g. `{ "Content-Type": "application/json" }`)
  * `body`: request body
  * `timeout`: request timeout in seconds
  * Returns an object with `status`, `ok`, `url`, `body`, plus `text()` and `json()` methods.
* `context.userAgent`: default Chrome `User-Agent` header.
* `console.log(...)`, `console.warn(...)`, `console.error(...)`: logging forwarded to the Rust console.
* Built-in helpers: `rot13(str)`, `atob(str)`, `btoa(str)`, `URL`, `encodeURIComponent`, `decodeURIComponent`.

## Editing and Reloading

1. Edit `provider.js`.
2. Click "Reload Plugins" in the application settings.
3. The updated logic takes effect immediately without rebuilding the app (`cargo build`).
