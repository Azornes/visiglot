// Safe PR description & screenshot gate for Visiglot.
//
// Designed for .github/workflows/pr-description.yml on `pull_request_target`:
//   - NEVER checks out or executes pull request code.
//   - Reads PR metadata, body, changed file list, and `changes/*.md` fragments strictly as data
//     through the GitHub API.
//
// Local dry run:
//   node scripts/pr-description.mjs --pr <number> --repo Azornes/visiglot

import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { findSecret, isFragmentPath, parseFragment } from './changelog.mjs';

export const DEFAULT_REPO = 'Azornes/visiglot';
export const SCREENSHOTS_LABEL = 'needs-screenshots';
export const MARKER = '<!-- visiglot:pr-gate -->';
const FILES_LIMIT = 300;
const TRUSTED_ASSOCIATIONS = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);

const VISIBLE_PATH_RE =
  /^(?:src\/components\/|src\/windows\/|src\/App\.tsx$|src\/index\.css$|src\/i18n\/locales\/|public\/)/;
const TEST_FILE_RE = /(?:\.test\.|\.spec\.|__tests__\/)/;

const IMAGE_OR_VIDEO_RE =
  /!\[[^\]]*\]\(\s*(?:https?:\/\/|data:image\/)|<img\b[^>]*\bsrc\s*=\s*["']?https?:\/\/|<video\b[^>]*\bsrc\s*=\s*["']?https?:\/\/|https:\/\/(?:github\.com\/user-attachments\/assets|user-images\.githubusercontent\.com)\/[^\s)>"]+/i;
const SCREENSHOTS_NONE_RE = /^\s*screenshots:\s*none\s*\(([^)]{3,})\)/im;
const VERIFIED_LINE_RE = /^\s*verified:\s*(.+)$/im;
const NOT_VERIFIED_LINE_RE = /^\s*not verified:\s*(.+)$/im;
const AI_CHECKED_RE = /^\s*-\s*\[[xX]\]\s*(?:no ai was used|ai was used)\b/im;

const LOCAL_PATH_RES = [
  /\b[A-Za-z]:[\\/]Users[\\/](?!<|your_|example|runneradmin|runner\b)[A-Za-z0-9._-]{2,}[\\/]/i,
  /(?:^|[\s(`"'])\/Users\/(?!<|your_|example|runner\b)[A-Za-z0-9._-]{2,}\//i,
  /(?:^|[\s(`"'])\/home\/(?!<|your_|example|runner\b)[A-Za-z0-9._-]{2,}\//i,
];

export function findLocalPath(text) {
  const source = String(text ?? '');
  for (const re of LOCAL_PATH_RES) {
    if (re.test(source)) return re.source;
  }
  return null;
}

export function stripHtmlComments(text) {
  let result = String(text ?? '');
  while (true) {
    const start = result.indexOf('<!--');
    if (start === -1) break;
    const end = result.indexOf('-->', start + 4);
    if (end === -1) {
      result = result.slice(0, start);
      break;
    }
    result = result.slice(0, start) + result.slice(end + 3);
  }
  return result;
}

export function isBotUser(user) {
  const login = String(user?.login ?? '').toLowerCase();
  return user?.type === 'Bot' || login.endsWith('[bot]');
}

export function isOutsideAuthor(pr) {
  if (!pr || isBotUser(pr.user)) return false;
  return !TRUSTED_ASSOCIATIONS.has(String(pr.author_association ?? '').toUpperCase());
}

export function getVisibleFiles(files) {
  return (files ?? []).filter((file) => VISIBLE_PATH_RE.test(file) && !TEST_FILE_RE.test(file));
}

function hasMeaningfulValue(raw) {
  const value = String(raw ?? '').trim();
  if (!value) return false;
  return !/^[-–—?]+$/.test(value);
}

export function evaluatePr(pr, files, readFragment = () => '') {
  const results = [];
  if (isBotUser(pr?.user)) {
    return [{ rule: 'bot-skip', level: 'info', message: `Skipping automated PR from ${pr?.user?.login}.` }];
  }

  const rawBody = String(pr?.body ?? '');
  const body = stripHtmlComments(rawBody);

  const verifiedMatch = VERIFIED_LINE_RE.exec(body);
  if (!verifiedMatch || !hasMeaningfulValue(verifiedMatch[1])) {
    results.push({
      rule: 'pr-verified',
      level: 'error',
      message: 'Add a non-empty `Verified:` line describing what you actually ran or tested.',
    });
  }

  const notVerifiedMatch = NOT_VERIFIED_LINE_RE.exec(body);
  if (!notVerifiedMatch || !hasMeaningfulValue(notVerifiedMatch[1])) {
    results.push({
      rule: 'pr-not-verified',
      level: 'error',
      message: 'Add a non-empty `Not verified:` line (write `Not verified: none` if everything was verified).',
    });
  }

  const visibleFiles = getVisibleFiles(files);
  if (visibleFiles.length > 0) {
    const hasMedia = IMAGE_OR_VIDEO_RE.test(body);
    const hasNoneReason = SCREENSHOTS_NONE_RE.test(body);
    if (!hasMedia && !hasNoneReason) {
      results.push({
        rule: 'pr-screenshots',
        level: 'error',
        message: `Visible UI files changed (${visibleFiles.slice(0, 5).join(', ')}). Attach Before/After screenshots or write \`Screenshots: none (<reason>)\`.`,
      });
    }
  }

  if (!AI_CHECKED_RE.test(body)) {
    results.push({
      rule: 'pr-ai-disclosure',
      level: 'warning',
      message: 'Tick one checkbox under `## AI Assistance` (`No AI was used` or `AI was used`).',
    });
  }

  if (findLocalPath(body)) {
    results.push({
      rule: 'pr-private-path',
      level: 'error',
      message: 'Remove personal local filesystem paths (e.g. `C:\\Users\\...`, `/home/...`) from the PR description.',
    });
  }

  if (findSecret(rawBody)) {
    results.push({
      rule: 'pr-secret',
      level: 'error',
      message: 'PR description appears to contain a secret or API token. Remove it and rotate the key immediately.',
    });
  }

  for (const file of files ?? []) {
    if (!isFragmentPath(file)) continue;
    const text = readFragment(file);
    if (!text) continue;
    const parsed = parseFragment(text, file);
    if (!parsed.valid) {
      for (const err of parsed.errors) {
        results.push({ rule: 'pr-changelog-fragment', level: 'error', message: err });
      }
    }
  }

  return results;
}

export function formatGateComment(visibleFiles) {
  const sample = visibleFiles.slice(0, 8).map((f) => `- \`${f}\``).join('\n');
  const extra = visibleFiles.length > 8 ? `\n- ...and ${visibleFiles.length - 8} more` : '';
  return [
    MARKER,
    '### Screenshots needed',
    '',
    'This pull request modifies files that affect the UI or translations:',
    sample + extra,
    '',
    'To keep reviews fast and accurate, please update the PR description with:',
    '- **Before** (`master`) and **After** (this branch) screenshots or a short video (include light/dark themes and Arabic `ar` RTL when layout or text changes), **or**',
    '- `Screenshots: none (<brief reason>)` if nothing visible changed.',
    '',
    'Once you edit the description, this check will re-run automatically and remove the `needs-screenshots` label. This PR has been moved to draft in the meantime — mark it ready for review when updated.',
  ].join('\n');
}

export function formatPassedComment() {
  return [
    MARKER,
    '### Screenshots check passed',
    '',
    'Thanks for updating the pull request description. The `needs-screenshots` label has been removed — mark this PR ready for review when you are ready.',
  ].join('\n');
}

class GitHubApi {
  constructor(repo, token, apply) {
    this.repo = repo;
    this.token = token;
    this.apply = apply;
  }

  async request(endpoint, { method = 'GET', body, raw = false } = {}) {
    const url = endpoint.startsWith('https://') ? endpoint : `https://api.github.com/${endpoint}`;
    const headers = {
      Accept: raw ? 'application/vnd.github.raw' : 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'visiglot-pr-description',
    };
    if (this.token) {
      headers.Authorization = `Bearer ${this.token}`;
    }
    const res = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      const err = new Error(`GitHub API ${method} ${endpoint} failed (${res.status}): ${text.slice(0, 200)}`);
      err.status = res.status;
      throw err;
    }
    return raw ? res.text() : res.status === 204 ? null : res.json();
  }

  async graphql(query, variables) {
    const payload = await this.request('graphql', { method: 'POST', body: { query, variables } });
    if (payload?.errors?.length) {
      throw new Error(`GraphQL error: ${payload.errors.map((e) => e.message).join('; ')}`);
    }
    return payload.data;
  }

  pull(number) {
    return this.request(`repos/${this.repo}/pulls/${number}`);
  }

  async files(number) {
    const out = [];
    for (let page = 1; page <= 3; page += 1) {
      const chunk = await this.request(`repos/${this.repo}/pulls/${number}/files?per_page=100&page=${page}`);
      if (!Array.isArray(chunk) || chunk.length === 0) break;
      out.push(...chunk);
      if (chunk.length < 100) break;
    }
    return out;
  }

  async fileText(filePath, ref) {
    const encoded = filePath.split('/').map(encodeURIComponent).join('/');
    return this.request(`repos/${this.repo}/contents/${encoded}?ref=${encodeURIComponent(ref)}`, { raw: true });
  }

  async comments(number) {
    const out = [];
    for (let page = 1; page <= 5; page += 1) {
      const chunk = await this.request(`repos/${this.repo}/issues/${number}/comments?per_page=100&page=${page}`);
      if (!Array.isArray(chunk) || chunk.length === 0) break;
      out.push(...chunk);
      if (chunk.length < 100) break;
    }
    return out;
  }

  async createComment(number, body) {
    if (!this.apply) return;
    await this.request(`repos/${this.repo}/issues/${number}/comments`, { method: 'POST', body: { body } });
  }

  async editComment(commentId, body) {
    if (!this.apply) return;
    await this.request(`repos/${this.repo}/issues/comments/${commentId}`, { method: 'PATCH', body: { body } });
  }

  async ensureScreenshotsLabel() {
    if (!this.apply) return;
    try {
      await this.request(`repos/${this.repo}/labels/${encodeURIComponent(SCREENSHOTS_LABEL)}`);
    } catch (err) {
      if (err.status !== 404) throw err;
      await this.request(`repos/${this.repo}/labels`, {
        method: 'POST',
        body: {
          name: SCREENSHOTS_LABEL,
          color: 'fbca04',
          description: 'Visible UI or translation changes need Before/After screenshots',
        },
      });
    }
  }

  async addLabel(number) {
    if (!this.apply) return;
    await this.request(`repos/${this.repo}/issues/${number}/labels`, {
      method: 'POST',
      body: { labels: [SCREENSHOTS_LABEL] },
    });
  }

  async removeLabel(number) {
    if (!this.apply) return;
    try {
      await this.request(`repos/${this.repo}/issues/${number}/labels/${encodeURIComponent(SCREENSHOTS_LABEL)}`, {
        method: 'DELETE',
      });
    } catch (err) {
      if (err.status !== 404) throw err;
    }
  }

  async convertToDraft(nodeId) {
    if (!this.apply) return;
    await this.graphql(
      'mutation($id: ID!) { convertPullRequestToDraft(input: { pullRequestId: $id }) { pullRequest { isDraft } } }',
      { id: nodeId },
    );
  }
}

export async function applyGate(gh, pr, files, results, outside) {
  if (!outside || pr?.state !== 'open') return;
  const number = pr.number;
  const failing = new Set(results.filter((r) => r.level === 'error').map((r) => r.rule));
  const labels = new Set((pr.labels ?? []).map((l) => l?.name));
  const allComments = await gh.comments(number);
  const existing = allComments.find(
    (c) => String(c?.user?.login ?? '').toLowerCase() === 'github-actions[bot]' && String(c?.body ?? '').includes(MARKER),
  );

  const attempt = async (label, fn) => {
    try {
      await fn();
      console.log(`${gh.apply ? 'done' : 'dry-run'}: ${label}`);
    } catch (err) {
      console.log(`::warning title=PR gate (${label})::${err.message}`);
    }
  };

  if (failing.has('pr-screenshots')) {
    const body = formatGateComment(getVisibleFiles(files));
    if (!existing) {
      await attempt('post screenshot comment', () => gh.createComment(number, body));
    } else if (existing.body !== body) {
      await attempt('update screenshot comment', () => gh.editComment(existing.id, body));
    }
    if (!labels.has(SCREENSHOTS_LABEL)) {
      await attempt(`add label ${SCREENSHOTS_LABEL}`, async () => {
        await gh.ensureScreenshotsLabel();
        await gh.addLabel(number);
      });
    }
    if (!pr.draft) {
      await attempt('convert PR to draft', () => gh.convertToDraft(pr.node_id));
    }
    return;
  }

  if (labels.has(SCREENSHOTS_LABEL)) {
    await attempt(`remove label ${SCREENSHOTS_LABEL}`, () => gh.removeLabel(number));
  }
  const passed = formatPassedComment();
  if (existing && existing.body !== passed) {
    await attempt('update screenshot comment (passed)', () => gh.editComment(existing.id, passed));
  }
}

function parseArgs(argv) {
  const args = { event: process.env.GITHUB_EVENT_PATH || '', pr: null, repo: '', apply: false, treatAsOutside: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--apply') args.apply = true;
    else if (arg === '--treat-as-outside') args.treatAsOutside = true;
    else if (arg === '--event') args.event = argv[++i] ?? '';
    else if (arg === '--repo') args.repo = argv[++i] ?? '';
    else if (arg === '--pr') args.pr = Number(argv[++i]);
  }
  return args;
}

async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  if (args.treatAsOutside && args.apply) {
    console.error('--treat-as-outside is only allowed in dry-run mode.');
    return 1;
  }

  let number = args.pr;
  let repo = args.repo;
  if (!number) {
    if (!args.event) {
      console.error('Provide --event <path> or --pr <number>.');
      return 1;
    }
    const event = JSON.parse(fs.readFileSync(args.event, 'utf8'));
    number = event?.pull_request?.number;
    repo = repo || event?.repository?.full_name || '';
  }
  repo = repo || DEFAULT_REPO;
  if (!number || !Number.isInteger(number)) {
    console.error('Could not determine pull request number.');
    return 1;
  }

  const gh = new GitHubApi(repo, process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '', args.apply);
  const pr = await gh.pull(number);
  const listed = await gh.files(number);
  if (listed.length >= FILES_LIMIT) {
    console.log(`::warning title=PR description::GitHub lists at most ${FILES_LIMIT} changed files.`);
  }
  const files = listed.flatMap((entry) =>
    entry.previous_filename ? [entry.filename, entry.previous_filename] : [entry.filename],
  );
  const uniqueFiles = [...new Set(files)];

  const fragmentMap = new Map();
  const headSha = pr?.head?.sha || '';
  for (const entry of listed) {
    if (isFragmentPath(entry.filename) && entry.status !== 'removed' && headSha) {
      try {
        fragmentMap.set(entry.filename, await gh.fileText(entry.filename, headSha));
      } catch (err) {
        console.log(`::warning title=PR description::Could not read ${entry.filename}: ${err.message}`);
      }
    }
  }

  const results = evaluatePr(pr, uniqueFiles, (file) => fragmentMap.get(file) ?? '');
  const outside = args.treatAsOutside || isOutsideAuthor(pr);
  await applyGate(gh, pr, uniqueFiles, results, outside);

  let hasErrors = false;
  for (const item of results) {
    if (item.level === 'error') {
      hasErrors = true;
      console.log(`::error title=${item.rule}::${item.message}`);
    } else if (item.level === 'warning') {
      console.log(`::warning title=${item.rule}::${item.message}`);
    } else {
      console.log(item.message);
    }
  }
  if (!hasErrors) {
    console.log(`PR #${number} description checks passed.`);
    return 0;
  }
  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    });
}
