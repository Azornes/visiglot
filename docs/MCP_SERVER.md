# Visiglot MCP Server (`scripts/visiglot-mcp.mjs`)

Lekki, bez-zależnościowy serwer Model Context Protocol (JSON-RPC 2.0 przez `stdio`) operujący na plikach projektów Visiglot (`*.audiobook.json`, `*.stdproj`).

## Uruchomienie ręczne

```bash
npm run mcp
# lub ze wskazaniem konkretnego katalogu projektów:
node scripts/visiglot-mcp.mjs --dir "C:/Sciezka/Do/Projektow"
```

Bez `--dir` oraz zmiennej `VISIGLOT_DATA_DIR` serwer automatycznie szuka katalogu danych aplikacji Visiglot (`%APPDATA%/com.visiglot.app`, `%APPDATA%/visiglot`, `~/.local/share/...` lub `~/Library/Application Support/...`), a jeśli żaden nie istnieje — używa bieżącego katalogu roboczego.

## Konfiguracja klienta MCP (Claude Desktop / Cursor / Antigravity)

```json
{
  "mcpServers": {
    "visiglot": {
      "command": "node",
      "args": ["<path-to-visiglot>/scripts/visiglot-mcp.mjs"],
      "env": {
        "VISIGLOT_DATA_DIR": ""
      }
    }
  }
}
```

## Dostępne narzędzia

- `list_projects` — listuje pliki `*.audiobook.json` i `*.stdproj` w `ROOT_DIR`.
- `get_audiobook_dispatch_packet` — buduje pakiet `visiglot.audiobooks.dispatch.v1`.
- `apply_audiobook_dispatch` — atomowo zapisuje zmiany `spokenTextOverride` / `text`.
- `get_subtitle_dispatch_packet` — buduje pakiet `visiglot.subtitles.dispatch.v1`.
- `apply_subtitle_dispatch` — atomowo zapisuje `translatedText` oraz tagi mówców (`diarizedTranscript`).
- `analyze_early_repair` — wykrywa wielonapisowe bloki mowy kończące się wyraźnie przed czasem.
