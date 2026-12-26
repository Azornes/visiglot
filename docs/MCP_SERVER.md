# Visiglot MCP Server (`scripts/visiglot-mcp.mjs`)

Lightweight, zero-dependency Model Context Protocol server (JSON-RPC 2.0 over `stdio`) operating on Visiglot project files (`*.audiobook.json`, `*.stdproj`).

## Manual Usage

```bash
npm run mcp
# or specify a custom projects directory:
node scripts/visiglot-mcp.mjs --dir "C:/Path/To/Projects"
```

Without `--dir` or the `VISIGLOT_DATA_DIR` environment variable, the server automatically looks for the Visiglot application data directory (`%APPDATA%/com.visiglot.app`, `%APPDATA%/visiglot`, `~/.local/share/...`, or `~/Library/Application Support/...`), falling back to the current working directory if none exists.

## MCP Client Configuration (Claude Desktop / Cursor / Antigravity)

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

## Available Tools

- `list_projects` — lists `*.audiobook.json` and `*.stdproj` files in `ROOT_DIR`.
- `get_audiobook_dispatch_packet` — builds a `visiglot.audiobooks.dispatch.v1` packet.
- `apply_audiobook_dispatch` — atomically saves changes to `spokenTextOverride` / `text`.
- `get_subtitle_dispatch_packet` — builds a `visiglot.subtitles.dispatch.v1` packet.
- `apply_subtitle_dispatch` — atomically saves `translatedText` and speaker tags (`diarizedTranscript`).
- `analyze_early_repair` — detects multi-subtitle speech blocks ending noticeably ahead of schedule.
