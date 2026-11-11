import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT_DIR = process.cwd();
const OCR_SPACE_PATH = path.join(ROOT_DIR, 'extensions', 'ocr', 'ocr_space', 'provider.js');
const FALLBACK_PATH = path.join(ROOT_DIR, 'extensions', 'translators', 'fallback', 'provider.js');

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

function createExtensionContext() {
  return {
    userAgent: DEFAULT_USER_AGENT,
    config: {},
    async fetch(fetchUrl, options = {}) {
      const method = (options.method || 'GET').toUpperCase();
      const headers = {
        'User-Agent': DEFAULT_USER_AGENT,
        ...(options.headers || {}),
      };
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20000);
      try {
        const resp = await fetch(fetchUrl, {
          method,
          headers,
          body: options.body,
          signal: controller.signal,
        });
        const body = await resp.text();
        return {
          status: resp.status,
          ok: resp.status >= 200 && resp.status < 300,
          url: resp.url || fetchUrl,
          body,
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

// 1. Re-test fallback translator after fixing clients5 URL
const rawTransPath = path.join(ROOT_DIR, 'src', 'data', 'measuredTranslatorRaw.json');
if (fs.existsSync(rawTransPath)) {
  const rawTrans = JSON.parse(fs.readFileSync(rawTransPath, 'utf8'));
  const fallbackMod = await import(pathToFileURL(FALLBACK_PATH).href);
  const ctx = createExtensionContext();
  const googleSamples = rawTrans['GoogleFree']?.samples || {};
  const fbSamples = {};
  const lats = [];
  let okCount = 0;

  const sampleList = [
    { id: 'sample_hud_button', sl: 'en', tl: 'pl', text: 'WISHLIST ON STEAM' },
    { id: 'sample_dark_ui_action', sl: 'en', tl: 'pl', text: 'Restore Default Keybindings' },
    { id: 'sample_manga_ja', sl: 'ja', tl: 'pl', text: '先輩、そんな無茶な戦い方をしたら命が持ちませんよ！' },
    { id: 'sample_manhua_zh', sl: 'zh', tl: 'pl', text: '他竟然在天劫之中凝聚了元婴，真气充盈整个丹田！' },
    { id: 'sample_manhwa_ko', sl: 'ko', tl: 'pl', text: '[시스템 알림: S급 던전 보스를 처치하여 그림자 군주의 스킬을 획득했습니다.]' },
    { id: 'sample_rpg_tooltip', sl: 'en', tl: 'pl', text: 'Equip: Critical strikes with Frost spells shatter frozen targets for 45% bonus damage.' },
    { id: 'sample_subtitles_ass', sl: 'en', tl: 'pl', text: '1. {\\an8}Cut the crap, Miller! We are walking straight into an ambush!' },
    { id: 'sample_regional_ru', sl: 'ru', tl: 'pl', text: 'Внимание: выброс пси-energii начнётся через две минуты. Ищите укрытие!' },
  ];

  for (const s of sampleList) {
    const t0 = performance.now();
    try {
      const out = await fallbackMod.default.translate(s.text, s.sl, s.tl, ctx);
      const dt = Math.round(performance.now() - t0);
      const cleaned = String(out || '').trim();
      if (!cleaned) throw new Error('Pusta odpowiedź');
      fbSamples[s.id] = { success: true, translatedText: cleaned, durationMs: dt };
      lats.push(dt);
      okCount++;
    } catch (e) {
      const dt = Math.round(performance.now() - t0);
      fbSamples[s.id] = { success: false, translatedText: '', durationMs: dt, error: String(e) };
    }
  }
  const sorted = [...lats].sort((a, b) => a - b);
  rawTrans['fallback'] = {
    id: 'fallback',
    name: 'Fallback Multi-Engine',
    tested: okCount >= 2,
    testedInEnvironment: 'linux_node_live',
    testedAt: new Date().toISOString(),
    successCount: okCount,
    totalSamples: 8,
    avgLatencyMs: sorted.length ? Math.round(sorted.reduce((a, b) => a + b, 0) / sorted.length) : null,
    p95LatencyMs: sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : null,
    errorReason: okCount >= 2 ? null : 'Błąd kaskady Fallback',
    samples: fbSamples,
  };
  fs.writeFileSync(rawTransPath, JSON.stringify(rawTrans, null, 2), 'utf8');
  console.log(`Updated fallback translator: tested=${rawTrans['fallback'].tested} (${okCount}/8) avg=${rawTrans['fallback'].avgLatencyMs}ms`);
}

// 2. Render scenes via playwright-cli in headless browser and test ocr_space
const renderScript = `async page => {
  const scenes = await page.evaluate(async () => {
    const mod = await import("/src/services/benchmarkEngine.ts");
    const renderer = await import("/src/services/sceneCanvasRenderer.ts");
    const out = {};
    for (const scene of mod.VISUAL_BENCHMARK_SCENES) {
      out[scene.id] = {
        id: scene.id,
        name: scene.name,
        width: scene.width,
        height: scene.height,
        backgroundKind: scene.backgroundKind,
        blocks: scene.blocks,
        pngBase64: renderer.renderSceneSourceToBase64Png(scene),
      };
    }
    return out;
  });
  return JSON.stringify(scenes);
}`;

console.log('Rendering 8 ground-truth scenes to real PNG images via Chromium Canvas...');
try {
  execFileSync('playwright-cli', ['close'], { stdio: 'ignore' });
} catch {}
execFileSync('playwright-cli', ['open', 'http://localhost:3000'], { stdio: 'ignore' });
const rawOut = execFileSync('playwright-cli', ['run-code', renderScript], {
  encoding: 'utf8',
  maxBuffer: 25 * 1024 * 1024,
});
execFileSync('playwright-cli', ['close'], { stdio: 'ignore' });

const marker = '### Result';
const mIdx = rawOut.indexOf(marker);
if (mIdx === -1) {
  throw new Error('Could not find ### Result in playwright-cli output:\n' + rawOut.slice(0, 600));
}
const afterResult = rawOut.slice(mIdx + marker.length).trim();
const firstNewline = afterResult.indexOf('\n###');
const resultLine = (firstNewline >= 0 ? afterResult.slice(0, firstNewline) : afterResult).trim();
const jsonStr = resultLine.startsWith('"') ? JSON.parse(resultLine) : resultLine;
const renderedScenes = JSON.parse(jsonStr);
console.log(`Rendered ${Object.keys(renderedScenes).length} scenes to PNG.`);

const ocrSpaceMod = await import(pathToFileURL(OCR_SPACE_PATH).href);
const context = createExtensionContext();

const ocrSpaceScenes = {};
const latencies = [];
let successCount = 0;

for (const [sceneId, scene] of Object.entries(renderedScenes)) {
  const isJapanese = sceneId.includes('manga');
  const lang = isJapanese ? 'ja' : 'en';
  const t0 = performance.now();
  try {
    const res = await ocrSpaceMod.default.recognize(scene.pngBase64, lang, context);
    const dt = Math.round(performance.now() - t0);
    const text = typeof res === 'string' ? res : res?.text || '';
    const lines = Array.isArray(res?.lines) ? res.lines : [];
    if (!text.trim()) {
      throw new Error('Pusty wynik OCR.space');
    }
    ocrSpaceScenes[sceneId] = {
      success: true,
      durationMs: dt,
      recognizedText: text,
      lines,
    };
    latencies.push(dt);
    successCount++;
    console.log(
      `  [ocr_space] ${sceneId}: OK in ${dt}ms (${lines.length} lines, ${text.replace(/\s+/g, ' ').slice(0, 48)}...)`
    );
  } catch (err) {
    const dt = Math.round(performance.now() - t0);
    const msg = err instanceof Error ? err.message : String(err);
    ocrSpaceScenes[sceneId] = {
      success: false,
      durationMs: dt,
      recognizedText: '',
      lines: [],
      error: msg.slice(0, 160),
    };
    console.log(`  [ocr_space] ${sceneId}: ERR in ${dt}ms (${msg.slice(0, 100)})`);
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

const ocrResults = {
  ocr_space: {
    id: 'ocr_space',
    name: 'OCR.space Web (QuickJS)',
    tested: successCount > 0,
    testedInEnvironment: 'linux_chromium_canvas_live',
    testedAt: new Date().toISOString(),
    successCount,
    totalScenes: Object.keys(renderedScenes).length,
    avgLatencyMs,
    p95LatencyMs,
    errorReason: successCount > 0 ? null : 'Błąd połączenia z API OCR.space',
    scenes: ocrSpaceScenes,
  },
};

fs.writeFileSync(
  path.join(ROOT_DIR, 'src', 'data', 'measuredOcrRaw.json'),
  JSON.stringify(ocrResults, null, 2),
  'utf8'
);
console.log('Saved src/data/measuredOcrRaw.json');
