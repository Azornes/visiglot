// Read-only PR changed-files hygiene checker (conflict markers, secrets, private paths,
// and changelog fragments). Designed to run even on docs-only pull requests.
//
// Security model:
//   - On pull requests, runs the base branch's copy of scripts/ against raw git objects.
//   - Never checks out or executes pull request code.
//
// Usage:
//   node scripts/pr-files.mjs --diff <base>...<head>
//   node scripts/pr-files.mjs --all [--ref HEAD]

import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { findSecret, isFragmentPath, parseFragment } from './changelog.mjs';
import { findLocalPath } from './pr-description.mjs';
import { batchReadBlobs, isProbablyBinaryPath, parseUnifiedDiffAddedLines } from './supply-chain.mjs';

const CONFLICT_START_RE = /^<{7}(?:\s|$)/;
const CONFLICT_END_RE = /^>{7}(?:\s|$)/;
const CONFLICT_MID_RE = /^={7}\s*$/;
const TEST_OR_CHECKER_PATH_RE =
  /(?:^scripts\/(?:pr-description|pr-files|changelog|supply-chain|comment-guard)(?:\.test)?\.mjs$|\.(?:test|spec)\.[cm]?[jt]sx?$)/i;

function normalizePath(filePath) {
  return String(filePath ?? '').replace(/\\/g, '/');
}

function hasMergeConflict(lines) {
  let sawStart = false;
  let sawMid = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (CONFLICT_START_RE.test(line)) {
      sawStart = true;
      sawMid = false;
    } else if (sawStart && CONFLICT_MID_RE.test(line)) {
      sawMid = true;
    } else if (sawStart && sawMid && CONFLICT_END_RE.test(line)) {
      return i + 1;
    }
  }
  return null;
}

export function scanPrFile(filePath, content, { addedLines = null } = {}) {
  const file = normalizePath(filePath);
  const text = String(content ?? '').replace(/\r\n/g, '\n');
  const lines = text.split('\n');
  const findings = [];

  const conflictLine = hasMergeConflict(lines);
  if (conflictLine !== null) {
    findings.push({
      rule: 'conflict-marker',
      file,
      line: conflictLine,
      message: 'Contains unresolved git merge conflict markers.',
    });
  }

  if (isFragmentPath(file)) {
    const parsed = parseFragment(text, file);
    if (!parsed.valid) {
      for (const err of parsed.errors) {
        findings.push({ rule: 'changelog-fragment', file, line: 1, message: err });
      }
    }
  }

  const lineEntries =
    addedLines !== null ? addedLines : lines.map((lineText, idx) => ({ line: idx + 1, text: lineText }));
  const skipFixturePatterns = TEST_OR_CHECKER_PATH_RE.test(file);

  if (!skipFixturePatterns) {
    for (const entry of lineEntries) {
      if (findSecret(entry.text)) {
        findings.push({
          rule: 'secret',
          file,
          line: entry.line,
          message: 'Appears to contain a hardcoded secret or API token.',
        });
      }
      if (findLocalPath(entry.text)) {
        findings.push({
          rule: 'private-path',
          file,
          line: entry.line,
          message: 'Contains a personal local filesystem path (e.g. C:\\Users\\... or /home/...).',
        });
      }
    }
  }

  return findings;
}

function git(args, { encoding = 'utf8', maxBuffer = 64 * 1024 * 1024 } = {}) {
  return execFileSync('git', args, { encoding, maxBuffer, stdio: ['ignore', 'pipe', 'pipe'] });
}

function scanDiffRange(spec) {
  const parts = spec.split('...');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error(`Expected --diff <base>...<head>, got "${spec}"`);
  }
  const headRef = parts[1];
  const diffText = git(['diff', '--no-ext-diff', '--no-color', '-U0', spec]);
  const addedByFile = parseUnifiedDiffAddedLines(diffText);
  const candidateFiles = [...addedByFile.keys()].filter((file) => !isProbablyBinaryPath(file));
  const blobs = batchReadBlobs(headRef, candidateFiles);
  const findings = [];

  for (const file of candidateFiles) {
    const content = blobs.get(file);
    if (content === undefined) continue;
    findings.push(...scanPrFile(file, content, { addedLines: addedByFile.get(file) }));
  }

  return { scanned: addedByFile.size, findings };
}

function scanAllTracked(ref) {
  const files = git(['ls-tree', '-r', '-z', '--name-only', ref])
    .split('\0')
    .filter((file) => file && !isProbablyBinaryPath(file));
  const blobs = batchReadBlobs(ref, files);
  const findings = [];

  for (const [file, content] of blobs.entries()) {
    findings.push(...scanPrFile(file, content));
  }

  return { scanned: blobs.size, findings };
}

function parseArgs(argv) {
  let diff = null;
  let all = false;
  let ref = 'HEAD';
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--diff') {
      diff = argv[i + 1] ?? '';
      i += 1;
    } else if (arg === '--all') {
      all = true;
    } else if (arg === '--ref') {
      ref = argv[i + 1] ?? 'HEAD';
      i += 1;
    }
  }
  return { diff, all, ref };
}

function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if (!opts.diff && !opts.all) {
    console.error('Usage: node scripts/pr-files.mjs --diff <base>...<head> | --all [--ref HEAD]');
    return 1;
  }

  const result = opts.diff ? scanDiffRange(opts.diff) : scanAllTracked(opts.ref);
  if (result.findings.length > 0) {
    for (const f of result.findings) {
      console.error(`::error file=${f.file},line=${f.line}::[${f.rule}] ${f.message}`);
    }
    console.error(`PR files check FAILED (${result.findings.length} finding(s) across ${result.scanned} file(s)).`);
    return 1;
  }

  console.log(`PR files check passed (${result.scanned} file(s), 0 findings).`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main();
}
