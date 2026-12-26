// Zero-dependency changelog fragment tool for Visiglot.
// Usage:
//   node scripts/changelog.mjs check
//   node scripts/changelog.mjs new <Added|Changed|Deprecated|Removed|Fixed|Security> [slug]
//   node scripts/changelog.mjs show

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const SECTIONS = ['Added', 'Changed', 'Deprecated', 'Removed', 'Fixed', 'Security'];
export const CHANGES_DIR = 'changes';

const CONFLICT_RE = /^(?:<{7}|={7}|>{7})(?:\s|$)/m;
const SECRET_PATTERNS = [
  /\bghp_[A-Za-z0-9]{20,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
  /\bAIza[0-9A-Za-z\-_]{20,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bsk-[A-Za-z0-9\-_]{24,}\b/,
];

export function isFragmentPath(filePath) {
  const normalized = String(filePath ?? '').replace(/\\/g, '/');
  if (!/^changes\/[^/]+\.md$/i.test(normalized)) return false;
  return path.posix.basename(normalized).toLowerCase() !== 'readme.md';
}

export function sanitizeSlug(raw) {
  const cleaned = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/\//g, '-')
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
  return cleaned || 'change';
}

export function findSecret(text) {
  const source = String(text ?? '');
  for (const re of SECRET_PATTERNS) {
    if (re.test(source)) return re.source;
  }
  return null;
}

export function parseFragment(content, fileName = 'fragment.md') {
  const errors = [];
  const text = String(content ?? '').replace(/\r\n/g, '\n');

  if (CONFLICT_RE.test(text)) {
    errors.push(`${fileName}: contains merge conflict markers`);
  }
  if (findSecret(text)) {
    errors.push(`${fileName}: appears to contain a secret or API token`);
  }

  const lines = text.split('\n');
  const headingMatches = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (/^#{1,6}\s+/.test(line)) {
      headingMatches.push({ line, index: i });
    }
  }

  if (headingMatches.length !== 1) {
    errors.push(
      `${fileName}: expected exactly 1 section heading (### ${SECTIONS.join('|')}), found ${headingMatches.length}`,
    );
    return { valid: false, section: null, entries: [], errors };
  }

  const headingMatch = /^###\s+([A-Za-z]+)$/.exec(headingMatches[0].line);
  if (!headingMatch || !SECTIONS.includes(headingMatch[1])) {
    errors.push(
      `${fileName}: invalid heading "${headingMatches[0].line}" (expected one of: ${SECTIONS.map((s) => `### ${s}`).join(', ')})`,
    );
    return { valid: false, section: null, entries: [], errors };
  }

  const section = headingMatch[1];
  const bodyLines = lines.slice(headingMatches[0].index + 1);
  const entries = [];
  let current = null;

  const isSingleLineComment = (value) =>
    value.startsWith('<!--') && value.endsWith('-->') && !value.slice(4, -3).includes('-->');

  for (const rawLine of bodyLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('- ')) {
      if (current) entries.push(current);
      const item = trimmed.slice(2).trim();
      if (!item || isSingleLineComment(item)) {
        errors.push(`${fileName}: bullet entry is empty or placeholder text`);
        current = null;
      } else {
        current = item;
      }
    } else if (isSingleLineComment(trimmed)) {
      continue;
    } else if (current) {
      current = `${current} ${trimmed}`;
    } else {
      errors.push(`${fileName}: unexpected text before bullet entry: "${trimmed.slice(0, 60)}"`);
    }
  }
  if (current) entries.push(current);

  if (entries.length === 0) {
    errors.push(`${fileName}: must include at least one "- " bullet entry under ### ${section}`);
  }

  return {
    valid: errors.length === 0,
    section,
    entries,
    errors,
  };
}

export function loadFragments(rootDir = process.cwd()) {
  const dir = path.join(rootDir, CHANGES_DIR);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => name.toLowerCase().endsWith('.md') && name.toLowerCase() !== 'readme.md')
    .sort((a, b) => a.localeCompare(b))
    .map((name) => ({
      name,
      relPath: `${CHANGES_DIR}/${name}`,
      content: fs.readFileSync(path.join(dir, name), 'utf8'),
    }));
}

export function formatUnreleased(parsedFragments) {
  const grouped = new Map(SECTIONS.map((s) => [s, []]));
  for (const frag of parsedFragments) {
    if (!frag.valid || !frag.section) continue;
    const bucket = grouped.get(frag.section);
    if (!bucket) continue;
    for (const entry of frag.entries) {
      bucket.push(`- ${entry}`);
    }
  }

  const parts = [];
  for (const section of SECTIONS) {
    const items = grouped.get(section);
    if (items.length === 0) continue;
    parts.push(`### ${section}\n\n${items.join('\n')}`);
  }
  return parts.length > 0 ? parts.join('\n\n') : '_No unreleased changelog fragments._';
}

function getCurrentBranch() {
  try {
    return execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return 'change';
  }
}

function main(argv = process.argv.slice(2)) {
  const [command = 'check', arg1, arg2] = argv;

  if (command === 'check') {
    const files = loadFragments();
    let errorCount = 0;
    for (const file of files) {
      const result = parseFragment(file.content, file.relPath);
      if (!result.valid) {
        for (const err of result.errors) {
          console.error(`ERROR: ${err}`);
          errorCount += 1;
        }
      }
    }
    if (errorCount > 0) {
      console.error(`Changelog check failed (${errorCount} error(s)).`);
      return 1;
    }
    console.log(`Changelog check passed (${files.length} fragment(s)).`);
    return 0;
  }

  if (command === 'show') {
    const files = loadFragments();
    const parsed = files.map((file) => parseFragment(file.content, file.relPath));
    const invalid = parsed.flatMap((p) => p.errors);
    if (invalid.length > 0) {
      for (const err of invalid) console.error(`ERROR: ${err}`);
      return 1;
    }
    console.log(formatUnreleased(parsed));
    return 0;
  }

  if (command === 'new') {
    const section = SECTIONS.find((s) => s.toLowerCase() === String(arg1 ?? '').toLowerCase());
    if (!section) {
      console.error(`Usage: node scripts/changelog.mjs new <${SECTIONS.join('|')}> [slug]`);
      return 1;
    }
    const baseSlug = sanitizeSlug(arg2 || getCurrentBranch());
    const dir = path.join(process.cwd(), CHANGES_DIR);
    fs.mkdirSync(dir, { recursive: true });
    let target = path.join(dir, `${baseSlug}.md`);
    let counter = 2;
    while (fs.existsSync(target)) {
      target = path.join(dir, `${baseSlug}-${counter}.md`);
      counter += 1;
    }
    fs.writeFileSync(target, `### ${section}\n\n- **Short title**: describe the user-visible change.\n`, 'utf8');
    console.log(`Created ${path.relative(process.cwd(), target).replace(/\\/g, '/')}`);
    return 0;
  }

  console.error(`Unknown command: ${command}. Expected check, new, or show.`);
  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main();
}
