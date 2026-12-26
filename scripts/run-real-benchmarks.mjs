import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

const ROOT_DIR = process.cwd();
const TRANSLATORS_DIR = path.join(ROOT_DIR, 'extensions', 'translators');

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

globalThis.rot13 = function (s) {
  return String(s).replace(/[a-zA-Z]/g, function (c) {
    let code = c.charCodeAt(0) + 13;
    const max = c <= 'Z' ? 90 : 122;
    return String.fromCharCode(max >= code ? code : code - 26);
  });
};

globalThis.md5 = function (str) {
  return crypto.createHash('md5').update(String(str), 'utf8').digest('hex');
};

const HTML_ENTITY_MAP = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&#x2f;': '/',
};

globalThis.decodeHtml = function (html) {
  if (!html || typeof html !== 'string') return '';
  return html.replace(/&(?:amp|lt|gt|quot|#39|apos|#x2f|#(\d+));/gi, (entity, dec) => {
    if (dec !== undefined) return String.fromCharCode(Number(dec));
    return HTML_ENTITY_MAP[entity.toLowerCase()] ?? entity;
  });
};

function findClosingTagEnd(lowerHtml, startIdx, tagName) {
  const closePrefix = `</${tagName}`;
  let searchFrom = startIdx;
  while (searchFrom < lowerHtml.length) {
    const idx = lowerHtml.indexOf(closePrefix, searchFrom);
    if (idx === -1) return lowerHtml.length;
    let cursor = idx + closePrefix.length;
    while (cursor < lowerHtml.length && /\s/.test(lowerHtml[cursor])) cursor += 1;
    if (lowerHtml[cursor] === '>') return cursor + 1;
    searchFrom = cursor;
  }
  return lowerHtml.length;
}

function isTagStart(lowerHtml, idx, tagName) {
  if (!lowerHtml.startsWith(`<${tagName}`, idx)) return false;
  const next = lowerHtml[idx + 1 + tagName.length];
  return next === undefined || next === '>' || next === '/' || /\s/.test(next);
}

globalThis.stripTags = function (html) {
  if (!html || typeof html !== 'string') return '';
  const lower = html.toLowerCase();
  let out = '';
  let i = 0;
  while (i < html.length) {
    if (html[i] === '<') {
      if (isTagStart(lower, i, 'script')) {
        const openEnd = html.indexOf('>', i + 7);
        i = openEnd === -1 ? html.length : findClosingTagEnd(lower, openEnd + 1, 'script');
        continue;
      }
      if (isTagStart(lower, i, 'style')) {
        const openEnd = html.indexOf('>', i + 6);
        i = openEnd === -1 ? html.length : findClosingTagEnd(lower, openEnd + 1, 'style');
        continue;
      }
      const close = html.indexOf('>', i + 1);
      if (close === -1) break;
      out += ' ';
      i = close + 1;
      continue;
    }
    out += html[i];
    i += 1;
  }
  return out.replace(/\s+/g, ' ').trim();
};

globalThis.parseJsonSafe = function (str, fallback = null) {
  if (!str || typeof str !== 'string') return fallback;
  try {
    let clean = str.trim();
    if (clean.charCodeAt(0) === 0xfeff) clean = clean.slice(1);
    if (clean.startsWith('```')) {
      clean = clean.replace(/^```[a-z]*\s*/i, '').replace(/```\s*$/, '').trim();
    }
    return JSON.parse(clean);
  } catch {
    return fallback;
  }
};

globalThis.extractBetween = function (str, startToken, endToken) {
  if (!str || typeof str !== 'string') return '';
  const sIdx = str.indexOf(startToken);
  if (sIdx === -1) return '';
  const afterStart = sIdx + startToken.length;
  const eIdx = str.indexOf(endToken, afterStart);
  if (eIdx === -1) return str.slice(afterStart);
  return str.slice(afterStart, eIdx);
};

function createExtensionContext(extra = {}) {
  return {
    userAgent: DEFAULT_USER_AGENT,
    decodeHtml: globalThis.decodeHtml,
    stripTags: globalThis.stripTags,
    parseJsonSafe: globalThis.parseJsonSafe,
    extractBetween: globalThis.extractBetween,
    config: {},
    ...extra,
    async fetch(fetchUrl, options = {}) {
      const method = (options.method || 'GET').toUpperCase();
      const headers = {
        'User-Agent': DEFAULT_USER_AGENT,
        ...(options.headers || {}),
      };
      const timeoutMs = (options.timeout || 12) * 1000;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), Math.min(timeoutMs, 15000));
      try {
        const resp = await fetch(fetchUrl, {
          method,
          headers,
          body: options.body,
          signal: controller.signal,
        });
        const setCookies =
          typeof resp.headers.getSetCookie === 'function'
            ? resp.headers.getSetCookie()
            : [resp.headers.get('set-cookie')].filter(Boolean);
        const cookies = setCookies
          .map((c) => String(c).split(';')[0].trim())
          .filter(Boolean)
          .join('; ');
        const headersObj = {
          get(name) {
            return resp.headers.get(name);
          },
          has(name) {
            return resp.headers.has(name);
          },
          entries() {
            return [...resp.headers.entries()];
          },
        };
        for (const [k, v] of resp.headers.entries()) {
          const lk = k.toLowerCase();
          if (lk !== 'get' && lk !== 'has' && lk !== 'entries') {
            headersObj[lk] = v;
          }
        }
        const body = await resp.text();
        return {
          status: resp.status,
          ok: resp.status >= 200 && resp.status < 300,
          url: resp.url || fetchUrl,
          body,
          headers: headersObj,
          cookies,
          text() {
            return this.body;
          },
          json() {
            return JSON.parse(this.body);
          },
        };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

// Exact protocol from ocr_translator_sdk/src/protocols.rs
async function translateGoogleFree(text, fromLang, toLang, context) {
  const sl = !fromLang || fromLang === 'auto' ? 'auto' : fromLang.toLowerCase();
  const tl = !toLang ? 'pl' : toLang.toLowerCase();
  const url =
    `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=${encodeURIComponent(sl)}` +
    `&tl=${encodeURIComponent(tl)}&q=${encodeURIComponent(text)}`;
  const res = await context.fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    },
    timeout: 10,
  });
  if (!res.ok) {
    throw new Error(`GoogleFree HTTP ${res.status}`);
  }
  const json = res.json();
  if (typeof json === 'string' && json.trim()) return json.trim();
  if (Array.isArray(json) && json.length > 0) {
    if (typeof json[0] === 'string' && json[0].trim()) return json[0].trim();
    if (Array.isArray(json[0]) && typeof json[0][0] === 'string' && json[0][0].trim()) {
      return json[0][0].trim();
    }
  }
  if (json && Array.isArray(json.sentences)) {
    return json.sentences.map((s) => s.trans || '').join('').trim();
  }
  throw new Error('Unexpected GoogleFree response');
}

const CORPUS_SAMPLES = [
  {
    id: 'sample_hud_button',
    useCaseId: 'game_hud_live',
    domainLabel: 'Gry HUD & Menu (Przycisk)',
    sourceLang: 'en',
    targetLang: 'pl',
    sourceText: 'WISHLIST ON STEAM',
    referenceTranslation: 'DODAJ DO LISTY ŻYCZEŃ STEAM',
    maxHudRatio: 1.5,
    expectedTerms: ['życzeń', 'steam'],
    requiredTags: [],
  },
  {
    id: 'sample_dark_ui_action',
    useCaseId: 'dark_ui_buttons',
    domainLabel: 'Ciemne UI & Przyciski',
    sourceLang: 'en',
    targetLang: 'pl',
    sourceText: 'Restore Default Keybindings',
    referenceTranslation: 'Przywróć domyślne skróty klawiszowe',
    maxHudRatio: 1.45,
    expectedTerms: ['przywróć', 'domyślne', 'klawisz'],
    requiredTags: [],
  },
  {
    id: 'sample_manga_ja',
    useCaseId: 'manga_japanese',
    domainLabel: 'Manga & Anime (JA)',
    sourceLang: 'ja',
    targetLang: 'pl',
    sourceText: '先輩、そんな無茶な戦い方をしたら命が持ちませんよ！',
    referenceTranslation: 'Senpai, jeśli będziesz walczyć tak lekkomyślnie, stracisz życie!',
    maxHudRatio: 3.2,
    expectedTerms: ['walcz', 'życie'],
    requiredTags: [],
  },
  {
    id: 'sample_manhua_zh',
    useCaseId: 'manhua_chinese',
    domainLabel: 'Manhua & Xianxia (ZH)',
    sourceLang: 'zh',
    targetLang: 'pl',
    sourceText: '他竟然在天劫之中凝聚了元婴，真气充盈整个丹田！',
    referenceTranslation:
      'On naprawdę uformował Boskie Dziecię pośród Niebiańskiego Ucisku, a prawdziwa energia wypełniła cały jego Dantian!',
    maxHudRatio: 4.5,
    expectedTerms: ['energ', 'dantian'],
    requiredTags: [],
  },
  {
    id: 'sample_manhwa_ko',
    useCaseId: 'manhwa_korean',
    domainLabel: 'Manhwa & Webtoon (KO)',
    sourceLang: 'ko',
    targetLang: 'pl',
    sourceText: '[시스템 알림: S급 던전 보스를 처치하여 그림자 군주의 스킬을 획득했습니다.]',
    referenceTranslation:
      '[Powiadomienie systemu: Pokonano bossa lochu rangi S i zdobyto umiejętność Władcy Cieni.]',
    maxHudRatio: 2.8,
    expectedTerms: ['system', 'boss', 'cieni', 'umiejętność'],
    requiredTags: ['[', ']'],
  },
  {
    id: 'sample_rpg_tooltip',
    useCaseId: 'rpg_tooltips_tech',
    domainLabel: 'Ekwipunek RPG & Statystyki',
    sourceLang: 'en',
    targetLang: 'pl',
    sourceText:
      'Equip: Critical strikes with Frost spells shatter frozen targets for 45% bonus damage.',
    referenceTranslation:
      'Wyposażenie: Trafienia krytyczne zaklęciami Mrozu roztrzaskują zamrożone cele, zadając 45% dodatkowych obrażeń.',
    maxHudRatio: 1.4,
    expectedTerms: ['krytyczn', 'mroz', '45%', 'obrażeń'],
    requiredTags: ['45%'],
  },
  {
    id: 'sample_subtitles_ass',
    useCaseId: 'subtitles_srt_ass',
    domainLabel: 'Napisy ASS/SRT & Tagi',
    sourceLang: 'en',
    targetLang: 'pl',
    sourceText: '1. {\\an8}Cut the crap, Miller! We are walking straight into an ambush!',
    referenceTranslation: '1. {\\an8}Przestań bredzić, Miller! Wchodzimy prosto w zasadzkę!',
    maxHudRatio: 1.35,
    expectedTerms: ['miller', 'zasadzk'],
    requiredTags: ['1.', '{\\an8}'],
  },
  {
    id: 'sample_regional_ru',
    useCaseId: 'regional_nordic_slavic',
    domainLabel: 'Cyrylica & Wschód (RU)',
    sourceLang: 'ru',
    targetLang: 'pl',
    sourceText: 'Внимание: выброс пси-энергии начнётся через две минуты. Ищите укрытие!',
    referenceTranslation:
      'Uwaga: emisja psi-energii rozpocznie się za dwie minuty. Szukajcie schronienia!',
    maxHudRatio: 1.35,
    expectedTerms: ['uwaga', 'minut', 'schronieni'],
    requiredTags: [],
  },
];

// Existing raw results from first pass so we only re-run GoogleFree and fallback + keep the already measured ones
const existingRawPath = path.join(ROOT_DIR, 'src', 'data', 'measuredTranslatorRaw.json');
const existingRaw = fs.existsSync(existingRawPath)
  ? JSON.parse(fs.readFileSync(existingRawPath, 'utf8'))
  : {};

async function testSpecificTranslator(id, name, translateFn) {
  const context = createExtensionContext();
  const sampleResults = {};
  let successCount = 0;
  let errorReason = null;
  const latencies = [];

  for (const sample of CORPUS_SAMPLES) {
    const t0 = performance.now();
    try {
      const out = await translateFn(
        sample.sourceText,
        sample.sourceLang,
        sample.targetLang,
        context
      );
      const dt = Math.round(performance.now() - t0);
      const cleaned = typeof out === 'string' ? out.trim() : String(out || '').trim();
      if (!cleaned || cleaned === sample.sourceText) {
        throw new Error(cleaned ? 'Zwrócono nieprzetłumaczony tekst oryginalny' : 'Pusta odpowiedź');
      }
      sampleResults[sample.id] = {
        success: true,
        translatedText: cleaned,
        durationMs: dt,
      };
      latencies.push(dt);
      successCount++;
    } catch (err) {
      const dt = Math.round(performance.now() - t0);
      const msg = err instanceof Error ? err.message : String(err);
      sampleResults[sample.id] = {
        success: false,
        translatedText: '',
        durationMs: dt,
        error: msg.slice(0, 160),
      };
      if (!errorReason) errorReason = msg.slice(0, 160);
    }
  }

  const sortedLat = [...latencies].sort((a, b) => a - b);
  const avgLatencyMs =
    sortedLat.length > 0
      ? Math.round(sortedLat.reduce((a, b) => a + b, 0) / sortedLat.length)
      : null;
  const p95LatencyMs =
    sortedLat.length > 0
      ? sortedLat[Math.min(sortedLat.length - 1, Math.floor(sortedLat.length * 0.95))]
      : null;

  return {
    id,
    name,
    tested: successCount >= 2,
    testedInEnvironment: 'linux_node_live',
    testedAt: new Date().toISOString(),
    successCount,
    totalSamples: CORPUS_SAMPLES.length,
    avgLatencyMs,
    p95LatencyMs,
    errorReason: successCount >= 2 ? null : errorReason,
    samples: sampleResults,
  };
}

console.log('Re-testing GoogleFree (clients5 dict-chrome-ex) and Fallback...');
existingRaw['GoogleFree'] = await testSpecificTranslator(
  'GoogleFree',
  'Google Translate (Free .DLL)',
  translateGoogleFree
);
console.log(
  `  [GoogleFree] tested=${existingRaw['GoogleFree'].tested} (${existingRaw['GoogleFree'].successCount}/8) avg=${existingRaw['GoogleFree'].avgLatencyMs}ms`
);

const fallbackMod = await import(
  pathToFileURL(path.join(TRANSLATORS_DIR, 'fallback', 'provider.js')).href
);
existingRaw['fallback'] = await testSpecificTranslator(
  'fallback',
  'Fallback Multi-Engine',
  fallbackMod.default.translate.bind(fallbackMod.default)
);
console.log(
  `  [fallback] tested=${existingRaw['fallback'].tested} (${existingRaw['fallback'].successCount}/8) avg=${existingRaw['fallback'].avgLatencyMs}ms`
);

fs.writeFileSync(existingRawPath, JSON.stringify(existingRaw, null, 2), 'utf8');
console.log('Updated src/data/measuredTranslatorRaw.json');
