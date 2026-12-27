# Security Policy

## Reporting a Vulnerability

Please do **not** open a public GitHub issue for security vulnerabilities.

Instead, report issues privately via [GitHub Security Advisories](https://github.com/Azornes/visiglot/security/advisories/new) (**Security → Advisories → Report a vulnerability** on this repository) with:
- A concise description of the vulnerability and affected component/file
- Reproduction steps or proof of concept
- Any suggested mitigation

We aim to acknowledge new security reports within 7 days and coordinate a fix before public disclosure. See also [GOVERNANCE.md](GOVERNANCE.md) for how security-sensitive changes are reviewed.

## Security Model Notes

- **API keys & settings**: User-configured API keys (LLM, DeepL, Groq, Vision, TTS, etc.) are stored locally in the user's application configuration directory. Settings backup exports redact secrets by default.
- **Local MCP bridge**: The live MCP HTTP/SSE bridge is opt-in and binds strictly to loopback (`127.0.0.1`) with a bearer token.
- **Native plugins & QuickJS extensions**: Native `.dll` plugins (`plugins/`) execute with full user-process privileges. Only install native plugins or JS extensions from sources you trust.
- **Tauri WebView CSP**: `src-tauri/tauri.conf.json` enforces a strict production CSP (`script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`, `form-action 'self'`, `base-uri 'self'`, and explicit `connect-src` for IPC and GitHub version checks; the startup theme/perf script lives in `public/boot.js` rather than inline in `index.html`). `devCsp` additionally permits Vite HMR loopback connections and dev inline refresh scripts. Avoid passing untrusted remote HTML into the app shell.
- **No bundled secrets**: Never commit `.env`, `settings.json`, `github_token.local.txt`, API keys, or browser session profiles.
