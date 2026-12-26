// Detects ClickFix / fake-fix malware lures in GitHub issues, PR comments, and discussions
// (download-and-run PowerShell/shell pipelines, encoded commands, Windows LOLBins, char-code
// obfuscation, and password-protected external archives).
//
// Designed for .github/workflows/comment-guard.yml running from the default branch with
// untrusted text handled strictly as data.

export function normalize(text) {
  return String(text ?? '')
    .replace(/[\u200b-\u200d\u2060\ufeff]/g, '')
    .replace(/[`^]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

const TRUSTED_ASSOCIATIONS = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);

export function isTrusted(user, authorAssociation) {
  const login = String(user?.login ?? '').toLowerCase();
  if (user?.type === 'Bot' || login.endsWith('[bot]')) return true;
  return TRUSTED_ASSOCIATIONS.has(String(authorAssociation ?? '').toUpperCase());
}

const RUN_PATTERNS = [
  /\biex\b/,
  /\binvoke-expression\b/,
  /\[scriptblock\]::create/,
  /\|\s*(?:ba|z|da)?sh\b/,
  /\b(?:ba|z)?sh\s+<\(/,
  /\b(?:ba|z)?sh\s+-c\s+["']?\$\(/,
];

const FETCH_PATTERNS = [
  /\birm\b/,
  /\biwr\b/,
  /\binvoke-restmethod\b/,
  /\binvoke-webrequest\b/,
  /\bdownloadstring\b/,
  /\bdownloaddata\b/,
  /\bnet\.webclient\b/,
  /\bstart-bitstransfer\b/,
  /\bcurl\b/,
  /\bwget\b/,
];

// Official one-line tool installers people legitimately cite in build/setup help.
export const ALLOWED_INSTALLERS = [
  /^get\.scoop\.sh(?:\/|$)/,
  /^sh\.rustup\.rs(?:\/|$)/,
  /^win\.rustup\.rs(?:\/|$)/,
  /^raw\.githubusercontent\.com\/homebrew\/install\//,
  /^astral\.sh\/uv\//,
  /^bun\.sh\/install/,
  /^deno\.land\/install/,
];

const REACH = 160;

function onlyKnownInstallers(windowText) {
  const urls = windowText.match(/(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s)>"'|;]*)?/g) || [];
  if (urls.length === 0) return false;
  return urls.every((raw) => {
    const rest = raw.replace(/^https?:\/\//, '');
    return ALLOWED_INSTALLERS.some((pattern) => pattern.test(rest));
  });
}

function near(text, firstSet, secondSet, reach = REACH) {
  for (const re of firstSet) {
    const globalRe = new RegExp(re.source, 'g');
    let match;
    while ((match = globalRe.exec(text)) !== null) {
      const start = Math.max(0, match.index - reach);
      const windowText = text.slice(start, match.index + match[0].length + reach);
      if (onlyKnownInstallers(windowText)) continue;
      for (const other of secondSet) {
        if (other.test(windowText)) {
          return true;
        }
      }
    }
  }
  return false;
}

const RULES = [
  {
    id: 'download-and-run',
    why: 'downloads code from the internet and executes it directly',
    test: (t) => near(t, RUN_PATTERNS, FETCH_PATTERNS),
  },
  {
    id: 'encoded-command',
    why: 'runs an obfuscated or Base64-encoded PowerShell command',
    test: (t) =>
      /\bpowershell(?:\.exe)?\b[^\n]{0,80}?\s-e(?:nc|ncodedcommand|c)?\s+[a-z0-9+/=]{40,}/.test(t) ||
      /frombase64string[^\n]{0,200}?\b(?:iex|invoke-expression)\b|\b(?:iex|invoke-expression)\b[^\n]{0,200}?frombase64string/.test(t),
  },
  {
    id: 'windows-downloader',
    why: "uses a built-in Windows binary to download and run remote code",
    test: (t) =>
      /\bmshta(?:\.exe)?\s+["']?(?:https?:|vbscript:|javascript:)/.test(t) ||
      /\bcertutil(?:\.exe)?\s[^\n]{0,60}-urlcache\b/.test(t) ||
      /\bbitsadmin(?:\.exe)?\s[^\n]{0,60}\/transfer\b/.test(t) ||
      /\bregsvr32(?:\.exe)?\s[^\n]{0,60}\/i:\s*https?:/.test(t) ||
      /\brundll32(?:\.exe)?\s[^\n]{0,60}javascript:/.test(t) ||
      /\bmsiexec(?:\.exe)?\s[^\n]{0,40}\/(?:i|package)\s*["']?https?:/.test(t),
  },
  {
    id: 'char-built-command',
    why: 'builds a hidden command from character codes',
    test: (t) => /(?:\[char\]\s*0?x?[0-9a-f]+\s*[+,]\s*){6,}/.test(t),
  },
  {
    id: 'locked-archive',
    why: 'links an external password-protected archive',
    test: (t) => {
      const hasExternalArchive =
        /https?:\/\/(?!(?:www\.)?github\.com\/azornes\/)[^\s)>"']+\.(?:zip|rar|7z)\b/.test(t) ||
        /https?:\/\/(?:www\.)?(?:mega\.nz|mediafire\.com|gofile\.io|pixeldrain\.com|catbox\.moe|files\.catbox\.moe|anonfiles\.\w+|transfer\.sh)\/[^\s)>"']+/.test(t);
      const mentionsPassword = /(?:\b(?:password|unzip\s+with|extract\s+with)\b|\b(?:pass|pw)\s*[:=])/i.test(t);
      return hasExternalArchive && mentionsPassword;
    },
  },
];

export function findLure(rawText) {
  const normalized = normalize(rawText);
  if (!normalized) return null;
  for (const rule of RULES) {
    if (rule.test(normalized)) {
      return { rule: rule.id, why: rule.why };
    }
  }
  return null;
}

export function formatWarning(kind, why) {
  const noun = kind === 'post' ? 'post' : 'comment';
  return (
    `> **Safety notice:** An automated check flagged the ${noun} above because it ${why}. ` +
    `Do **not** copy, run, or extract untrusted commands or archives from comments.\n>\n` +
    `> A maintainer will review this shortly. If you already ran something from it, disconnect ` +
    `from the internet, scan your system, and rotate any saved API keys or credentials.`
  );
}
