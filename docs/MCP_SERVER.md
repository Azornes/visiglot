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

### Live Bridge Tools (`127.0.0.1` via `mcp-live.json`)

- `live_status`, `live_list_projects`, `live_restart_audiocpp`
- `live_regenerate_segment`, `live_regenerate_dub_row`, `live_separate_stems`
- `live_audiobook_qa_summary`, `live_export_audiobook`
- `live_list_voices`, `live_bind_agent_voice` — inspect voices/consent metadata and persist per-agent voice bindings.
- `live_list_series`, `live_save_series`, `live_update_audiobook_roster` — manage cross-book series casts and project rosters.
- `live_queue_control` — broadcast `pause`, `resume`, or `cancel` events over SSE `/events`.
