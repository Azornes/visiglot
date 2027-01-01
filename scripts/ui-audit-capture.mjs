#!/usr/bin/env node
/**
 * Automated full-height UI screenshot & DOM telemetry capture for Visiglot.
 *
 * Solves inner app-shell scrolling (`flex-1 h-full overflow-y-auto`) by temporarily
 * expanding the active scroll container & its ancestor chain to full content height,
 * capturing seamless PNGs (zero stitch seams, zero duplicated sticky bars) alongside
 * standard above-the-fold captures and a machine-readable `manifest.json` + `report.json`.
 *
 * Usage:
 *   npm run audit:shots -- --module=benchmarks --locales=pl,ar --themes=dark --mode=both
 *   npm run audit:shots -- --list
 *
 * Options:
 *   --module=<name[,name]|all>   Modules to capture (default: benchmarks)
 *   --locales=<en,pl,de,ar>      Locales to capture (default: pl)
 *   --themes=<dark,light>        Themes to capture (default: dark)
 *   --mode=<both|fold|full>      Capture mode (default: both)
 *   --only=<id[,id]>             Filter specific shot IDs
 *   --width=<px>                 Viewport width (default: 1440)
 *   --height=<px>                Viewport height for fold mode (default: 900)
 *   --max-height=<px>            Safety cap for expanded full-height shots (default: 5400)
 *   --url=<http://...>           Base URL (default: AUDIT_BASE_URL or http://127.0.0.1:5173)
 *   --out=<dir>                  Output root directory (default: .playwright-cli/ui-audit)
 *   --no-expand-inner            Do not expand nested scrollable lists (e.g. model catalog)
 *   --list                       List available modules and shots without opening a browser
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { closeAllActiveSessions, pw } from './e2e/runner.mjs';

const DEFAULT_URL = process.env.AUDIT_BASE_URL || 'http://127.0.0.1:5173';
const DEFAULT_OUT = '.playwright-cli/ui-audit';

const BENCHMARK_SHOTS = [
  {
    id: '01_advisor',
    label: 'Advisor — default (hero, top 3, hybrid, PL TTS, LLM, pending header)',
    tab: 'benchmarks',
    subTab: 'advisor',
    waitSelector: '[data-testid="tested-podium-grid"]',
    modes: ['fold', 'full'],
  },
  {
    id: '02_advisor_expanded',
    label: 'Advisor — expanded (all OCR/translator rows, hybrid details, pending list)',
    tab: 'benchmarks',
    subTab: 'advisor',
    waitSelector: '[data-testid="tested-podium-grid"]',
    modes: ['full'],
    setupJs: `
      for (const id of ['toggle-more-ocr-btn', 'toggle-more-translator-btn', 'toggle-hybrid-details-btn', 'toggle-pending-section-btn']) {
        const el = page.locator('[data-testid="' + id + '"]');
        if ((await el.count()) > 0 && (await el.first().isVisible())) {
          await el.first().click();
          await page.waitForTimeout(180);
        }
      }
    `,
  },
  {
    id: '03_charts_tr_simple',
    label: 'Charts & Matrix — Translators (Simple view)',
    tab: 'benchmarks',
    subTab: 'charts',
    waitSelector: '[data-testid="matrix-mode-translator"]',
    modes: ['fold', 'full'],
    setupJs: `
      await page.locator('[data-testid="matrix-mode-translator"]').click();
      await page.waitForTimeout(250);
      const simpleBtn = page.locator('[data-testid="matrix-view-simple"]');
      if ((await simpleBtn.count()) > 0) await simpleBtn.click();
    `,
  },
  {
    id: '04_charts_tr_expert',
    label: 'Charts & Matrix — Translators (Expert view)',
    tab: 'benchmarks',
    subTab: 'charts',
    waitSelector: '[data-testid="matrix-mode-translator"]',
    modes: ['full'],
    setupJs: `
      await page.locator('[data-testid="matrix-mode-translator"]').click();
      await page.waitForTimeout(250);
      const expertBtn = page.locator('[data-testid="matrix-view-expert"]');
      if ((await expertBtn.count()) > 0) await expertBtn.click();
    `,
  },
  {
    id: '05_charts_ocr_simple',
    label: 'Charts & Matrix — OCR Engines (Simple view)',
    tab: 'benchmarks',
    subTab: 'charts',
    waitSelector: '[data-testid="matrix-mode-ocr"]',
    modes: ['fold', 'full'],
    setupJs: `
      await page.locator('[data-testid="matrix-mode-ocr"]').click();
      await page.waitForTimeout(250);
      const simpleBtn = page.locator('[data-testid="matrix-view-simple"]');
      if ((await simpleBtn.count()) > 0) await simpleBtn.click();
    `,
  },
  {
    id: '06_charts_ocr_expert',
    label: 'Charts & Matrix — OCR Engines (Expert view)',
    tab: 'benchmarks',
    subTab: 'charts',
    waitSelector: '[data-testid="matrix-mode-ocr"]',
    modes: ['full'],
    setupJs: `
      await page.locator('[data-testid="matrix-mode-ocr"]').click();
      await page.waitForTimeout(250);
      const expertBtn = page.locator('[data-testid="matrix-view-expert"]');
      if ((await expertBtn.count()) > 0) await expertBtn.click();
    `,
  },
  {
    id: '07_inspector_overlay',
    label: 'Overlay Inspector — Final overlay result',
    tab: 'benchmarks',
    subTab: 'inspector',
    waitSelector: '[data-testid="layer-mode-final_overlay"]',
    modes: ['fold', 'full'],
    isolateAfter: true,
    setupJs: `
      await page.locator('[data-testid="layer-mode-final_overlay"]').click();
    `,
  },
  {
    id: '08_inspector_ghosting',
    label: 'Overlay Inspector — Ghosting heatmap layer',
    tab: 'benchmarks',
    subTab: 'inspector',
    waitSelector: '[data-testid="layer-mode-ghosting_heatmap"]',
    modes: ['fold'],
    isolateAfter: true,
    setupJs: `
      await page.locator('[data-testid="layer-mode-ghosting_heatmap"]').click();
    `,
  },
  {
    id: '09_inspector_geometry',
    label: 'Overlay Inspector — Box geometry layer',
    tab: 'benchmarks',
    subTab: 'inspector',
    waitSelector: '[data-testid="layer-mode-bounds_geometry"]',
    modes: ['fold'],
    isolateAfter: true,
    setupJs: `
      await page.locator('[data-testid="layer-mode-bounds_geometry"]').click();
    `,
  },
  {
    id: '10_runner_default',
    label: 'Live Runner — default (Mode 1/2, environment, KPIs, custom screenshot lab)',
    tab: 'benchmarks',
    subTab: 'runner',
    waitSelector: '[data-testid="toggle-advanced-labs-btn"]',
    modes: ['fold', 'full'],
  },
  {
    id: '11_runner_labs',
    label: 'Live Runner — expanded Advanced Research Labs',
    tab: 'benchmarks',
    subTab: 'runner',
    waitSelector: '[data-testid="toggle-advanced-labs-btn"]',
    modes: ['full'],
    setupJs: `
      await page.locator('[data-testid="toggle-advanced-labs-btn"]').click();
      await page.waitForTimeout(350);
    `,
  },
  {
    id: '12_voices_catalog',
    label: 'Voices & LoRA — generator and expanded catalog groups',
    tab: 'benchmarks',
    subTab: 'voices',
    waitSelector: '[data-testid="voice-arena-view-runner"]',
    modes: ['fold', 'full'],
    setupJs: `
      await page.locator('[data-testid="voice-arena-view-runner"]').click();
      await page.waitForTimeout(250);
      const notInstalledRows = await page.locator('[data-testid^="voice-arena-row-"]').count();
      if (notInstalledRows === 0) {
        const toggleNotInst = page.locator('[data-testid="voice-arena-toggle-not-installed"]');
        if ((await toggleNotInst.count()) > 0 && (await toggleNotInst.first().isVisible())) {
          await toggleNotInst.first().click();
          await page.waitForTimeout(150);
        }
      }
      const toggleIncompat = page.locator('[data-testid="voice-arena-toggle-incompatible"]');
      if ((await toggleIncompat.count()) > 0 && (await toggleIncompat.first().isVisible())) {
        await toggleIncompat.first().click();
        await page.waitForTimeout(180);
      }
      await page.evaluate(() => {
        for (const el of document.querySelectorAll('.overflow-y-auto')) {
          if (el.scrollTop > 0) el.scrollTop = 0;
        }
      });
    `,
  },
];

const MODULE_REGISTRY = {
  benchmarks: BENCHMARK_SHOTS,
  ocr: [
    {
      id: '01_ocr_main',
      label: 'OCR Translator — main view',
      tab: 'ocr',
      waitSelector: '[data-testid="ocr-view-root"]',
      modes: ['fold', 'full'],
    },
  ],
  subtitles: [
    {
      id: '01_subtitles_main',
      label: 'Subtitles — main view',
      tab: 'subtitles',
      waitSelector: 'main',
      modes: ['fold', 'full'],
    },
    {
      id: '02_subtitles_seeded',
      label: 'Subtitles — seeded project',
      tab: 'subtitles',
      waitSelector: '[data-testid="subtitles-open-file-btn"]',
      modes: ['fold', 'full'],
      setupJs: `
        const btn = page.locator('[data-testid="subtitles-open-file-btn"]').first();
        await btn.click();
        await page.locator('#sub-row-1').waitFor({ state: 'visible', timeout: 8000 });
        await page.waitForTimeout(250);
      `,
    },
  ],
  audiobooks: [
    {
      id: '01_audiobooks_main',
      label: 'Audiobooks — main view',
      tab: 'audiobooks',
      waitSelector: 'main',
      modes: ['fold', 'full'],
    },
    {
      id: '02_audiobooks_seeded',
      label: 'Audiobooks — seeded chapters',
      tab: 'audiobooks',
      waitSelector: '[data-testid="audiobook-paste-text-btn"]',
      modes: ['fold', 'full'],
      setupJs: `
        await page.locator('[data-testid="audiobook-paste-text-btn"]').click();
        const nl = String.fromCharCode(10);
        const sample = '# Rozdział 1: Brama Świtu' + nl + nl +
          'Wiatr niósł zapach mokrego kamienia i dymu znad odległych wzgórz. Strażnik poprawił płaszcz i spojrzał na mapę.' + nl + nl +
          'Nie ma sensu wracać przed zmrokiem — powiedział cicho.' + nl + nl +
          '# Rozdział 2: Księga Popiołów' + nl + nl +
          'W bibliotece panowała cisza, przerywana jedynie tykaniem starego zegara.';
        await page.locator('[data-testid="audiobook-paste-textarea"]').fill(sample);
        await page.locator('[data-testid="audiobook-paste-submit-btn"]').click();
        await page.locator('[data-testid="audiobook-segment-0"]').waitFor({ state: 'visible', timeout: 8000 });
        await page.waitForTimeout(250);
      `,
    },
  ],
  chat: [
    {
      id: '01_chat_main',
      label: 'AI Assistant Chat — main view',
      tab: 'chat',
      waitSelector: '[data-testid="chat-threads-sidebar"]',
      modes: ['fold', 'full'],
    },
  ],
  history: [
    {
      id: '01_history_main',
      label: 'History — main view',
      tab: 'history',
      waitSelector: 'main',
      modes: ['fold', 'full'],
    },
    {
      id: '02_history_seeded',
      label: 'History — seeded entries',
      tab: 'history',
      waitSelector: 'main',
      modes: ['fold', 'full'],
      setupJs: `
        const lang = ((await page.evaluate(() => document.documentElement.lang || 'en')) || 'en').slice(0, 2);
        const statsTag = lang === 'pl' ? 'Statystyki' : lang === 'de' ? 'Werte' : lang === 'ar' ? 'إحصائيات' : 'Stats';
        const nowIso = new Date().toISOString();
        const prevIso = new Date(Date.now() - 86400000 * 2).toISOString();
        const seeded = [
          {
            id: 'audit-hist-1',
            timestamp: nowIso,
            source_text: 'Ancient Dragon Shrine Gate — press E to unlock seal',
            translated_text: 'Brama Starożytnej Świątyni Smoka — naciśnij E, aby złamać pieczęć',
            provider: 'GoogleFree',
            source_lang: 'en',
            target_lang: 'pl',
            is_favorite: true,
            tags: ['RPG', 'HUD'],
          },
          {
            id: 'audit-hist-2',
            timestamp: nowIso,
            source_text: 'Critical Strike Damage +45% (Cooldown 12s)',
            translated_text: 'Obrażenia Krytyczne +45% (Czas odnowienia 12 s)',
            provider: 'DeepL',
            source_lang: 'en',
            target_lang: 'pl',
            is_favorite: false,
            tags: [statsTag],
          },
          {
            id: 'audit-hist-3',
            timestamp: prevIso,
            source_text: 'もう遅いから、今日はここで休もう。',
            translated_text: 'Jest już późno, odpocznijmy dziś tutaj.',
            provider: 'ModernMT',
            source_lang: 'ja',
            target_lang: 'pl',
            is_favorite: false,
            tags: ['VN'],
          },
          {
            id: 'audit-hist-4',
            timestamp: prevIso,
            source_text: 'Warning: Network latency spike detected in dungeon server.',
            translated_text: 'Uwaga: wykryto skok opóźnień sieci na serwerze lochu.',
            provider: 'BingFree',
            source_lang: 'en',
            target_lang: 'pl',
            is_favorite: false,
            tags: [],
          },
        ];
        await page.evaluate((items) => {
          localStorage.setItem('visiglot_history', JSON.stringify(items));
        }, seeded);
        await page.reload({ waitUntil: 'networkidle' });
        await page.locator('[data-testid="sidebar-nav-history"]').first().waitFor({ state: 'visible', timeout: 15000 });
        await page.locator('[data-testid="sidebar-nav-history"]').first().click();
        await page.locator('[data-testid^="history-entry-card-"]').first().waitFor({ state: 'visible', timeout: 10000 });
        await page.waitForTimeout(250);
      `,
    },
  ],
  settings: [
    {
      id: '01_settings_main',
      label: 'Settings — Appearance',
      tab: 'settings',
      waitSelector: '[data-testid="settings-quick-search-input"]',
      modes: ['fold', 'full'],
    },
    {
      id: '02_settings_ocr',
      label: 'Settings — OCR Recognition',
      tab: 'settings',
      waitSelector: '[data-testid="settings-quick-search-input"]',
      modes: ['fold', 'full'],
      setupJs: `
        await page.locator('button.chatgpt-nav-item:has(svg.lucide-camera)').first().click();
        await page.waitForTimeout(450);
      `,
    },
    {
      id: '03_settings_translation',
      label: 'Settings — Translation',
      tab: 'settings',
      waitSelector: '[data-testid="settings-quick-search-input"]',
      modes: ['fold', 'full'],
      setupJs: `
        await page.locator('button.chatgpt-nav-item:has(svg.lucide-languages)').first().click();
        await page.waitForTimeout(450);
      `,
    },
    {
      id: '04_settings_speech',
      label: 'Settings — Speech (STT)',
      tab: 'settings',
      waitSelector: '[data-testid="settings-quick-search-input"]',
      modes: ['fold', 'full'],
      setupJs: `
        await page.locator('button.chatgpt-nav-item:has(svg.lucide-mic)').first().click();
        await page.waitForTimeout(450);
      `,
    },
    {
      id: '05_settings_tts',
      label: 'Settings — TTS',
      tab: 'settings',
      waitSelector: '[data-testid="settings-quick-search-input"]',
      modes: ['fold', 'full'],
      setupJs: `
        await page.locator('button.chatgpt-nav-item:has(svg.lucide-volume-2)').first().click();
        await page.waitForTimeout(450);
      `,
    },
    {
      id: '06_settings_plugins',
      label: 'Settings — Plugins & Extensions',
      tab: 'settings',
      waitSelector: '[data-testid="settings-quick-search-input"]',
      modes: ['fold', 'full'],
      setupJs: `
        await page.locator('button.chatgpt-nav-item:has(svg.lucide-cpu)').first().click();
        await page.waitForTimeout(450);
      `,
    },
    {
      id: '07_settings_general',
      label: 'Settings — General',
      tab: 'settings',
      waitSelector: '[data-testid="settings-quick-search-input"]',
      modes: ['fold', 'full'],
      setupJs: `
        await page.locator('button.chatgpt-nav-item:has(svg.lucide-settings)').first().click();
        await page.waitForTimeout(450);
      `,
    },
    {
      id: '08_settings_hotkeys',
      label: 'Settings — Keyboard Shortcuts',
      tab: 'settings',
      waitSelector: '[data-testid="settings-quick-search-input"]',
      modes: ['fold', 'full'],
      setupJs: `
        await page.locator('button.chatgpt-nav-item:has(svg.lucide-keyboard)').first().click();
        await page.waitForTimeout(450);
      `,
    },
    {
      id: '09_settings_llm',
      label: 'Settings — LLM & AI Models',
      tab: 'settings',
      waitSelector: '[data-testid="settings-quick-search-input"]',
      modes: ['fold', 'full'],
      setupJs: `
        await page.locator('button.chatgpt-nav-item:has(svg.lucide-bot)').first().click();
        await page.waitForTimeout(450);
      `,
    },
    {
      id: '10_settings_models',
      label: 'Settings — Model Center',
      tab: 'settings',
      waitSelector: '[data-testid="settings-quick-search-input"]',
      modes: ['fold', 'full'],
      setupJs: `
        await page.locator('button.chatgpt-nav-item:has(svg.lucide-hard-drive)').first().click();
        await page.waitForTimeout(450);
      `,
    },
    {
      id: '11_settings_subtitles',
      label: 'Settings — Subtitles',
      tab: 'settings',
      waitSelector: '[data-testid="settings-quick-search-input"]',
      modes: ['fold', 'full'],
      setupJs: `
        await page.locator('button.chatgpt-nav-item:has(svg.lucide-subtitles)').first().click();
        await page.waitForTimeout(450);
      `,
    },
    {
      id: '12_settings_diagnostics',
      label: 'Settings — Diagnostics & Logs',
      tab: 'settings',
      waitSelector: '[data-testid="settings-quick-search-input"]',
      modes: ['fold', 'full'],
      setupJs: `
        await page.locator('button.chatgpt-nav-item:has(svg.lucide-activity)').first().click();
        await page.waitForTimeout(450);
      `,
    },
    {
      id: '13_settings_about',
      label: 'Settings — About',
      tab: 'settings',
      waitSelector: '[data-testid="settings-quick-search-input"]',
      modes: ['fold', 'full'],
      setupJs: `
        await page.locator('button.chatgpt-nav-item:has(svg.lucide-info)').first().click();
        await page.waitForTimeout(450);
      `,
    },
  ],
};

function parseArgs(argv) {
  const opts = {
    modules: ['benchmarks'],
    locales: ['pl'],
    themes: ['dark'],
    mode: 'both',
    only: null,
    width: 1440,
    height: 900,
    maxHeight: 5400,
    url: DEFAULT_URL,
    out: DEFAULT_OUT,
    expandInner: true,
    list: false,
    help: false,
  };

  for (const arg of argv) {
    if (arg === '--list') opts.list = true;
    else if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--no-expand-inner') opts.expandInner = false;
    else if (arg.startsWith('--module=')) {
      const val = arg.slice('--module='.length).trim();
      opts.modules = val === 'all' ? Object.keys(MODULE_REGISTRY) : val.split(',').map((s) => s.trim()).filter(Boolean);
    } else if (arg.startsWith('--locales=')) {
      opts.locales = arg.slice('--locales='.length).split(',').map((s) => s.trim()).filter(Boolean);
    } else if (arg.startsWith('--themes=')) {
      opts.themes = arg.slice('--themes='.length).split(',').map((s) => s.trim()).filter(Boolean);
    } else if (arg.startsWith('--mode=')) {
      const m = arg.slice('--mode='.length).trim();
      if (!['both', 'fold', 'full'].includes(m)) throw new Error(`Invalid --mode=${m} (expected both|fold|full)`);
      opts.mode = m;
    } else if (arg.startsWith('--only=')) {
      opts.only = new Set(arg.slice('--only='.length).split(',').map((s) => s.trim()).filter(Boolean));
    } else if (arg.startsWith('--width=')) opts.width = Math.max(360, Number.parseInt(arg.slice('--width='.length), 10) || 1440);
    else if (arg.startsWith('--height=')) opts.height = Math.max(400, Number.parseInt(arg.slice('--height='.length), 10) || 900);
    else if (arg.startsWith('--max-height=')) opts.maxHeight = Math.max(900, Number.parseInt(arg.slice('--max-height='.length), 10) || 5400);
    else if (arg.startsWith('--url=')) opts.url = arg.slice('--url='.length).trim();
    else if (arg.startsWith('--out=')) opts.out = arg.slice('--out='.length).trim();
    else throw new Error(`Unknown argument: ${arg} (use --help)`);
  }

  for (const mod of opts.modules) {
    if (!MODULE_REGISTRY[mod]) {
      throw new Error(`Unknown module "${mod}". Valid: ${Object.keys(MODULE_REGISTRY).join(', ')}, all`);
    }
  }
  return opts;
}

function buildCaptureScript({ url, moduleName, shots, locale, theme, opts, runDir }) {
  const safeOutDir = runDir.replace(/\\/g, '/');
  const requestedModes = opts.mode;
  const serializedShots = JSON.stringify(
    shots.map((s) => ({
      id: s.id,
      label: s.label,
      tab: s.tab,
      subTab: s.subTab || null,
      waitSelector: s.waitSelector || null,
      modes: s.modes,
      isolateAfter: Boolean(s.isolateAfter),
      setupJs: s.setupJs || '',
    }))
  );

  return `async (page) => {
    const baseUrl = ${JSON.stringify(url)};
    const outDir = ${JSON.stringify(safeOutDir)};
    const moduleName = ${JSON.stringify(moduleName)};
    const locale = ${JSON.stringify(locale)};
    const theme = ${JSON.stringify(theme)};
    const requestedMode = ${JSON.stringify(requestedModes)};
    const vpWidth = ${opts.width};
    const vpHeight = ${opts.height};
    const maxExpandedHeight = ${opts.maxHeight};
    const expandInner = ${opts.expandInner ? 'true' : 'false'};
    const shots = ${serializedShots};

    const consoleErrors = [];
    const pageErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        if (!text.includes('WebSocket')) consoleErrors.push(text);
      }
    });
    page.on('pageerror', (err) => pageErrors.push(String(err)));

    await page.setViewportSize({ width: vpWidth, height: vpHeight });

    const seedState = async () => {
      await page.goto(baseUrl, { waitUntil: 'networkidle' });
      await page.evaluate(async ({ loc, th }) => {
        localStorage.clear();
        const isLight = th === 'light';
        try {
          if (window.__TAURI_INTERNALS__?.invoke) {
            const settings = await window.__TAURI_INTERNALS__.invoke('get_settings');
            if (settings && settings.ui) {
              settings.ui.app_language = loc;
              settings.ui.theme = isLight ? 'light' : 'dark';
              if (isLight) {
                settings.ui.light_theme_preset = 'paper';
                settings.ui.accent_color = '';
                settings.ui.bg_color = '';
                settings.ui.fg_color = '';
              } else {
                settings.ui.dark_theme_preset = 'midnight';
              }
              await window.__TAURI_INTERNALS__.invoke('save_settings', { settings });
            }
          }
        } catch {}
        try {
          const raw = localStorage.getItem('visiglot_browser_settings_v1');
          const parsed = raw ? JSON.parse(raw) : {};
          parsed.ui = {
            ...(parsed.ui || {}),
            app_language: loc,
            theme: isLight ? 'light' : 'dark',
            ...(isLight
              ? { light_theme_preset: 'paper', accent_color: '', bg_color: '', fg_color: '' }
              : { dark_theme_preset: 'midnight' }),
          };
          localStorage.setItem('visiglot_browser_settings_v1', JSON.stringify(parsed));
        } catch {}
        localStorage.setItem('i18nextLng', loc);
        localStorage.setItem('visiglot_locale', loc);
        localStorage.setItem('ocr_translator_locale', loc);
      }, { loc: locale, th: theme });
      await page.reload({ waitUntil: 'networkidle' });
      await page.locator('aside').first().waitFor({ state: 'visible', timeout: 15000 });
      await page.waitForFunction(
        (loc) => {
          const expectedDir = loc === 'ar' ? 'rtl' : 'ltr';
          return (
            document.documentElement.getAttribute('dir') === expectedDir &&
            (document.documentElement.getAttribute('lang') || '').toLowerCase().startsWith(loc)
          );
        },
        locale,
        { timeout: 10000 }
      ).catch(() => {});
      await page.waitForTimeout(550);
    };

    const collectDomTelemetry = async () => {
      return await page.evaluate(({ loc, th }) => {
        const POLISH_CHROME_RX = /\\b(Otwórz|Zamknij|Anuluj|Zapisz|Ustawienia|Wtyczki|Wszystkie|Ostrzeżenia|Informacje|Dziennik zdarzeń|Kopiuj wszystkie|Skopiowano|Wysoka precyzja rozpoznawania|Przetestowany na żywo)\\b/;
        const RAW_KEY_RX = /\\b(?!history\\.json\\b)(subtitles|audiobooks|benchmarks|modelCenter|settings|plugin|quickPopup|onboarding|ocr|whatsNew|logViewer|diagnosticsSection|chat|history|bundledMeta)\\.[a-z][a-zA-Z0-9_]{3,}\\b/;

        const docOverflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
        const bodyText = document.body?.innerText || '';
        const rawMatch = bodyText.match(RAW_KEY_RX);
        const polishLeak = loc !== 'pl' ? (bodyText.match(POLISH_CHROME_RX)?.[0] || null) : null;

        let darkOnlyCount = 0;
        let darkOnlySample = null;
        if (th === 'light') {
          for (const el of document.querySelectorAll('main *, [role="dialog"] *')) {
            const cls = typeof el.className === 'string' ? el.className : '';
            if (/\\bbg-(?:red|amber|zinc|neutral|slate|gray|blue|emerald|indigo|purple)-950\\b/.test(cls)) {
              const r = el.getBoundingClientRect();
              if (r.width > 0 && r.height > 0) {
                darkOnlyCount++;
                if (!darkOnlySample) darkOnlySample = cls.slice(0, 60);
              }
            }
          }
        }

        const truncatedSamples = [];
        let truncatedCount = 0;
        for (const el of document.querySelectorAll('main h1, main h2, main h3, main button, main label, main p, main span')) {
          if (el.children.length > 0) continue;
          const st = getComputedStyle(el);
          if (st.visibility === 'hidden' || st.display === 'none') continue;
          if (el.clientWidth < 12 || el.clientHeight < 8) continue;
          if (el.scrollWidth > el.clientWidth + 3 && st.overflowX !== 'visible') {
            truncatedCount++;
            const txt = (el.textContent || '').trim();
            if (txt && truncatedSamples.length < 6) truncatedSamples.push(txt.slice(0, 64));
          }
        }

        const scrollers = [...document.querySelectorAll('div')].filter((el) => {
          const st = getComputedStyle(el);
          const isScrollY = st.overflowY === 'auto' || st.overflowY === 'scroll';
          return isScrollY && el.scrollHeight > el.clientHeight + 24 && el.clientWidth >= 320;
        });
        const maxScrollHeight = scrollers.reduce((mx, el) => Math.max(mx, el.scrollHeight), document.documentElement.scrollHeight);

        return {
          dir: document.documentElement.dir || 'ltr',
          horizontalOverflowPx: Math.max(0, Math.round(docOverflow)),
          maxScrollHeightPx: Math.round(maxScrollHeight),
          rawI18nKey: rawMatch ? rawMatch[0] : null,
          polishLeak,
          darkOnlyCount,
          darkOnlySample,
          truncatedCount,
          truncatedSamples,
        };
      }, { loc: locale, th: theme });
    };

    const expandForFullCapture = async () => {
      const targetHeight = await page.evaluate(({ doInner, maxH, baseH }) => {
        // Clear any prior marker
        for (const el of document.querySelectorAll('[data-audit-expand], [data-audit-expand-inner]')) {
          el.removeAttribute('data-audit-expand');
          el.removeAttribute('data-audit-expand-inner');
        }

        // Find the primary visible scrollable container inside main/app-shell (excluding sidebar)
        const candidates = [...document.querySelectorAll('div, main, section')].filter((el) => {
          if (el.closest('aside')) return false;
          const st = getComputedStyle(el);
          const scrollY = st.overflowY === 'auto' || st.overflowY === 'scroll';
          const rect = el.getBoundingClientRect();
          return scrollY && rect.width >= 480 && rect.height >= 200 && el.scrollHeight > el.clientHeight + 16;
        });
        candidates.sort((a, b) => (b.getBoundingClientRect().width * b.scrollHeight) - (a.getBoundingClientRect().width * a.scrollHeight));
        const primary = candidates[0] || null;

        let innerExtra = 0;
        if (doInner) {
          const innerScrollers = [...document.querySelectorAll('div, table')].filter((el) => {
            if (el === primary || el.closest('aside')) return false;
            const st = getComputedStyle(el);
            const scrollY = st.overflowY === 'auto' || st.overflowY === 'scroll';
            const rect = el.getBoundingClientRect();
            return scrollY && rect.width >= 260 && el.scrollHeight > el.clientHeight + 8;
          });
          for (const inner of innerScrollers) {
            inner.setAttribute('data-audit-expand-inner', '1');
            innerExtra += Math.max(0, inner.scrollHeight - inner.clientHeight);
            let p = inner.parentElement;
            while (p && p !== document.body && p !== document.documentElement) {
              p.setAttribute('data-audit-expand', '1');
              p = p.parentElement;
            }
          }
          if (innerScrollers.length > 0) {
            document.body.setAttribute('data-audit-expand', '1');
            document.documentElement.setAttribute('data-audit-expand', '1');
          }
        }

        if (primary) {
          primary.setAttribute('data-audit-expand', '1');
          let node = primary.parentElement;
          while (node && node !== document.body && node !== document.documentElement) {
            node.setAttribute('data-audit-expand', '1');
            node = node.parentElement;
          }
          document.body.setAttribute('data-audit-expand', '1');
          document.documentElement.setAttribute('data-audit-expand', '1');
        }

        if (!document.getElementById('__visiglot_audit_expand__')) {
          const style = document.createElement('style');
          style.id = '__visiglot_audit_expand__';
          style.textContent = \`
            [data-audit-expand="1"] {
              height: auto !important;
              min-height: 0 !important;
              max-height: none !important;
              overflow: visible !important;
            }
            [data-audit-expand-inner="1"] {
              height: auto !important;
              max-height: none !important;
              overflow-y: visible !important;
            }
          \`;
          document.head.appendChild(style);
        }

        const est = Math.max(
          baseH,
          document.documentElement.scrollHeight,
          document.body.scrollHeight,
          primary ? primary.scrollHeight + 120 : 0,
          baseH + innerExtra
        );
        return Math.min(maxH, Math.ceil(est));
      }, { doInner: expandInner, maxH: maxExpandedHeight, baseH: vpHeight });

      // Wait for reflow, then re-measure exact height once expanded
      await page.setViewportSize({ width: vpWidth, height: targetHeight });
      await page.waitForTimeout(160);
      const finalHeight = await page.evaluate(({ maxH, baseH }) => {
        const h = Math.max(baseH, Math.ceil(document.documentElement.scrollHeight), Math.ceil(document.body.scrollHeight));
        return Math.min(maxH, h);
      }, { maxH: maxExpandedHeight, baseH: vpHeight });

      if (Math.abs(finalHeight - targetHeight) > 8) {
        await page.setViewportSize({ width: vpWidth, height: finalHeight });
        await page.waitForTimeout(120);
      }
      return finalHeight;
    };

    const restoreViewport = async () => {
      await page.evaluate(() => {
        document.getElementById('__visiglot_audit_expand__')?.remove();
        for (const el of document.querySelectorAll('[data-audit-expand], [data-audit-expand-inner]')) {
          el.removeAttribute('data-audit-expand');
          el.removeAttribute('data-audit-expand-inner');
        }
      });
      await page.setViewportSize({ width: vpWidth, height: vpHeight });
      await page.waitForTimeout(100);
    };

    await seedState();

    const entries = [];
    for (const shot of shots) {
      // Navigate to top-level module tab
      const navSel = shot.tab === 'settings'
        ? '[data-testid="sidebar-nav-settings"], aside button:has(svg.lucide-settings)'
        : '[data-testid="sidebar-nav-' + shot.tab + '"]';
      await page.locator(navSel).first().waitFor({ state: 'visible', timeout: 15000 });
      await page.locator(navSel).first().click();

      if (shot.subTab) {
        const subBtn = page.locator('[data-testid="benchmark-tab-' + shot.subTab + '"]');
        await subBtn.waitFor({ state: 'visible', timeout: 15000 });
        await subBtn.click();
      }
      if (shot.waitSelector) {
        await page.locator(shot.waitSelector).first().waitFor({ state: 'visible', timeout: 15000 });
      }
      await page.waitForTimeout(450);

      // Run optional shot setup (expand drawers, toggle expert mode, switch layers)
      if (shot.setupJs) {
        const fn = new Function('page', 'return (async () => {' + shot.setupJs + '})();');
        await fn(page);
        await page.waitForTimeout(350);
      }

      const telemetry = await collectDomTelemetry();
      const shotModes = requestedMode === 'both' ? shot.modes : shot.modes.includes(requestedMode) ? [requestedMode] : [requestedMode];
      const files = {};
      let capturedFullHeightPx = null;
      let skippedFullReason = null;

      if (shotModes.includes('fold')) {
        const foldFile = shot.id + '_fold.png';
        await page.screenshot({ path: outDir + '/' + foldFile, fullPage: false });
        files.fold = foldFile;
      }

      if (shotModes.includes('full')) {
        const expandedH = await expandForFullCapture();
        if (shotModes.includes('fold') && expandedH <= vpHeight + 24) {
          skippedFullReason = 'fits-in-viewport';
        } else {
          const fullFile = shot.id + '_full.png';
          await page.screenshot({ path: outDir + '/' + fullFile, fullPage: false });
          files.full = fullFile;
          capturedFullHeightPx = expandedH;
        }
        await restoreViewport();
      }

      entries.push({
        module: moduleName,
        id: shot.id,
        label: shot.label,
        locale,
        theme,
        files,
        viewport: { width: vpWidth, height: vpHeight },
        capturedFullHeightPx,
        skippedFullReason,
        telemetry,
      });

      if (shot.isolateAfter) {
        await seedState();
      }
    }

    return {
      ok: true,
      module: moduleName,
      locale,
      theme,
      consoleErrors,
      pageErrors,
      entries,
    };
  }`;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').match(/\/\*\*([\s\S]*?)\*\//)?.[1]?.replace(/^ \* ?/gm, '') || '');
    return;
  }

  if (opts.list) {
    console.log('Available UI audit modules and shots:');
    for (const [mod, shots] of Object.entries(MODULE_REGISTRY)) {
      console.log(`\n[${mod}] (${shots.length} shots)`);
      for (const s of shots) {
        console.log(`  - ${s.id.padEnd(24)} [${s.modes.join('+')}]  ${s.label}`);
      }
    }
    return;
  }

  const outRoot = path.resolve(opts.out);
  fs.mkdirSync(outRoot, { recursive: true });

  const allEntries = [];
  const allErrors = [];
  const startedAt = Date.now();

  try {
    for (const moduleName of opts.modules) {
      const moduleShots = MODULE_REGISTRY[moduleName].filter((s) => !opts.only || opts.only.has(s.id));
      if (moduleShots.length === 0) continue;

      for (const locale of opts.locales) {
        for (const theme of opts.themes) {
          const runDir = path.join(outRoot, `${moduleName}_${locale}_${theme}`);
          if (!opts.only) {
            fs.rmSync(runDir, { recursive: true, force: true });
          }
          fs.mkdirSync(runDir, { recursive: true });

          const session = `visiglot-audit-${moduleName}-${locale}-${theme}-${process.pid}`;
          const tmpCodePath = path.join(os.tmpdir(), `${session}.js`);
          const script = buildCaptureScript({
            url: opts.url,
            moduleName,
            shots: moduleShots,
            locale,
            theme,
            opts,
            runDir,
          });

          console.log(`→ Capturing ${moduleName} [locale=${locale}, theme=${theme}, mode=${opts.mode}, shots=${moduleShots.length}]...`);
          try {
            pw(session, ['open', opts.url]);
            pw(session, ['resize', String(opts.width), String(opts.height)]);
            fs.writeFileSync(tmpCodePath, script, 'utf8');
            const rawOut = pw(session, ['run-code', `--filename=${tmpCodePath}`]);
            const jsonMatch = rawOut.match(/### Result\s*\r?\n([\s\S]*?)(?:\r?\n### |$)/);
            if (!jsonMatch) {
              throw new Error(`Could not parse playwright-cli result:\n${rawOut.slice(0, 600)}`);
            }
            const res = JSON.parse(jsonMatch[1].trim());
            const manifest = {
              generatedAt: new Date().toISOString(),
              baseUrl: opts.url,
              module: moduleName,
              locale,
              theme,
              viewport: { width: opts.width, height: opts.height },
              consoleErrors: res.consoleErrors,
              pageErrors: res.pageErrors,
              shots: res.entries,
            };
            fs.writeFileSync(path.join(runDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
            allEntries.push(...res.entries);
            if (res.consoleErrors.length > 0 || res.pageErrors.length > 0) {
              allErrors.push({ moduleName, locale, theme, consoleErrors: res.consoleErrors, pageErrors: res.pageErrors });
            }
            for (const e of res.entries) {
              const filesSummary = Object.entries(e.files)
                .map(([k, v]) => `${k}=${v}${k === 'full' && e.capturedFullHeightPx ? `(${e.capturedFullHeightPx}px)` : ''}`)
                .join(' ');
              const flags = [];
              if (e.telemetry.horizontalOverflowPx > 2) flags.push(`OVERFLOW:${e.telemetry.horizontalOverflowPx}px`);
              if (e.telemetry.rawI18nKey) flags.push(`RAW_KEY:${e.telemetry.rawI18nKey}`);
              if (e.telemetry.polishLeak) flags.push(`PL_LEAK:${e.telemetry.polishLeak}`);
              if (e.telemetry.darkOnlyCount > 0) flags.push(`DARK_ONLY:${e.telemetry.darkOnlyCount}`);
              console.log(`  ✓ ${e.id.padEnd(24)} ${filesSummary}${flags.length ? `  [${flags.join(', ')}]` : ''}`);
            }
          } finally {
            try {
              fs.unlinkSync(tmpCodePath);
            } catch {}
            pw(session, ['close'], { allowFail: true });
          }
        }
      }
    }

    const summaryPath = path.join(outRoot, 'report.json');
    const issueCount = allEntries.filter(
      (e) =>
        e.telemetry.horizontalOverflowPx > 2 ||
        Boolean(e.telemetry.rawI18nKey) ||
        Boolean(e.telemetry.polishLeak) ||
        e.telemetry.darkOnlyCount > 0
    ).length;

    fs.writeFileSync(
      summaryPath,
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          elapsedMs: Date.now() - startedAt,
          totalShots: allEntries.length,
          shotsWithTelemetryFlags: issueCount,
          runtimeErrorBatches: allErrors,
          entries: allEntries,
        },
        null,
        2
      ),
      'utf8'
    );
    console.log(`\nDone in ${((Date.now() - startedAt) / 1000).toFixed(1)}s — ${allEntries.length} shots, ${issueCount} flagged, report: ${summaryPath}`);
  } finally {
    closeAllActiveSessions();
  }
}

main().catch((err) => {
  console.error(err?.stack || String(err));
  closeAllActiveSessions();
  process.exit(1);
});
