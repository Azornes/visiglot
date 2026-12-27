(function () {
  const start = performance.now();
  window.__visiglot_perf_log = [];
  let debugPerfConsole = false;
  try {
    debugPerfConsole = localStorage.getItem('visiglot_debug_perf') === '1';
  } catch {}
  const isSecondaryWindow = /(?:^|[?&])window=/.test(window.location.search);
  function shouldForwardPerfToBackend(stage) {
    if (debugPerfConsole) return true;
    if (stage.includes('ERROR') || stage.includes('RETRY')) return true;
    return !isSecondaryWindow && stage === 'APP_COMPONENT_MOUNTED';
  }
  function logStage(stage, detail) {
    const ms = Math.round(performance.now() - start);
    const msg = `[UI-Perf +${ms}ms] [${stage}] ${detail || ''}`;
    window.__visiglot_perf_log.push(msg);
    if (debugPerfConsole) {
      console.log(msg);
    }
    if (!shouldForwardPerfToBackend(stage)) {
      return;
    }
    try {
      if (window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.invoke) {
        window.__TAURI_INTERNALS__.invoke('log_client_message', {
          level: stage.includes('ERROR') ? 'error' : 'info',
          source: 'Perf',
          message: `+${ms}ms [${stage}] ${detail || ''}`,
        }).catch(() => {});
      }
    } catch {}
  }
  window.__logStage = logStage;
  logStage('HEAD_START', 'boot.js executed');

  document.addEventListener('readystatechange', () => {
    logStage('READYSTATE', document.readyState);
  });

  window.addEventListener('DOMContentLoaded', () => {
    logStage('DOM_CONTENT_LOADED', 'DOM tree parsed');
  });

  window.addEventListener('load', () => {
    logStage('WINDOW_LOAD', 'window.load fired');
    if (!debugPerfConsole) {
      return;
    }
    try {
      const resources = performance.getEntriesByType('resource');
      for (const r of resources) {
        const dur = Math.round(r.duration);
        if (dur > 25) {
          logStage('SLOW_RESOURCE', `${r.name} (${dur}ms, ${r.transferSize || 0}B)`);
        }
      }
    } catch {}
  });

  const isBrowserExtensionError = (filename, err) => {
    const src = String(filename || '');
    const stack = String((err && err.stack) || '');
    return (
      src.startsWith('chrome-extension://') ||
      src.startsWith('moz-extension://') ||
      src.startsWith('safari-extension://') ||
      stack.includes('chrome-extension://') ||
      stack.includes('moz-extension://') ||
      stack.includes('safari-extension://')
    );
  };

  window.addEventListener('error', (e) => {
    if (isBrowserExtensionError(e.filename, e.error)) {
      e.preventDefault();
      return;
    }
    logStage('WINDOW_ERROR', `${e.message} at ${e.filename}:${e.lineno}`);
  }, true);

  window.addEventListener('unhandledrejection', (e) => {
    if (isBrowserExtensionError('', e.reason)) {
      e.preventDefault();
      return;
    }
    const reason = e.reason instanceof Error ? e.reason.message : String(e.reason);
    logStage('UNHANDLED_REJECTION', reason);
  });
})();

try {
  const savedTheme = localStorage.getItem('ocr_theme');
  if (savedTheme === 'light' || savedTheme === 'dark') {
    document.documentElement.setAttribute('data-theme', savedTheme);
  }
  const savedAccent = localStorage.getItem('ocr_accent');
  if (savedAccent) {
    document.documentElement.style.setProperty('--accent', savedAccent);
    document.documentElement.style.setProperty('--accent-hover', savedAccent);
  }
  const savedBg = localStorage.getItem('ocr_bg');
  if (savedBg) {
    document.documentElement.style.setProperty('--bg', savedBg);
  }
  const savedPreset = localStorage.getItem('ocr_theme_preset') || 'visiglot';
  if (savedPreset === 'visiglot') {
    document.documentElement.style.setProperty('--topbar-bg', '#2c2c2a');
    document.documentElement.style.setProperty('--settings-sidebar-bg', '#222220');
    document.documentElement.style.setProperty('--bg-card', '#2c2c2a');
    document.documentElement.style.setProperty('--control-bg', '#3a3935');
    document.documentElement.style.setProperty('--panel', '#30302e');
  } else if (savedPreset === 'chatgpt') {
    document.documentElement.style.setProperty('--topbar-bg', '#171717');
    document.documentElement.style.setProperty('--settings-sidebar-bg', '#171717');
    document.documentElement.style.setProperty('--bg-card', '#262626');
    document.documentElement.style.setProperty('--control-bg', '#2f2f2f');
    document.documentElement.style.setProperty('--panel', '#2f2f2f');
  } else if (savedPreset === 'oled') {
    document.documentElement.style.setProperty('--topbar-bg', '#0e0e0e');
    document.documentElement.style.setProperty('--settings-sidebar-bg', '#090909');
    document.documentElement.style.setProperty('--bg-card', '#0e0e0e');
    document.documentElement.style.setProperty('--control-bg', '#181818');
    document.documentElement.style.setProperty('--panel', '#141414');
  } else if (savedPreset === 'paper') {
    document.documentElement.style.setProperty('--topbar-bg', '#f6f4ed');
    document.documentElement.style.setProperty('--settings-sidebar-bg', '#eae7dd');
    document.documentElement.style.setProperty('--bg-card', '#ffffff');
    document.documentElement.style.setProperty('--control-bg', '#f0eee6');
    document.documentElement.style.setProperty('--panel', '#ffffff');
  }
  const savedFg = localStorage.getItem('ocr_fg');
  if (savedFg) {
    document.documentElement.style.setProperty('--fg-heading', savedFg);
  }
  const savedScale = parseFloat(localStorage.getItem('ocr_ui_scale') || '100');
  if (!isNaN(savedScale) && savedScale >= 50 && savedScale <= 250) {
    document.documentElement.style.zoom = String(savedScale / 100);
  }
  const savedUiSize = localStorage.getItem('ocr_ui_font_size');
  if (savedUiSize) {
    const numUiSize = parseFloat(savedUiSize) || 14;
    document.documentElement.style.setProperty('--ui-font-size', numUiSize + 'px');
    document.documentElement.style.setProperty('--ui-font-scale', (numUiSize / 14).toString());
    document.documentElement.style.setProperty('font-size', ((numUiSize / 14) * 16) + 'px');
  }
  const savedCodeSize = localStorage.getItem('ocr_code_font_size');
  if (savedCodeSize) {
    document.documentElement.style.setProperty('--code-font-size', savedCodeSize + 'px');
  }
  const savedMotion = localStorage.getItem('ocr_reduce_motion');
  if (savedMotion === 'enabled' || (savedMotion === 'system' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
    document.documentElement.setAttribute('data-reduce-motion', 'true');
  }
  if (localStorage.getItem('ocr_translucent_sidebar') === 'true') {
    document.documentElement.setAttribute('data-translucent-sidebar', 'true');
  }
  if (localStorage.getItem('ocr_use_pointer_cursors') === 'true') {
    document.documentElement.setAttribute('data-pointer-cursors', 'true');
  }
  const savedMarkers = localStorage.getItem('ocr_diff_markers');
  if (savedMarkers) {
    document.documentElement.setAttribute('data-diff-markers', savedMarkers);
  }

  const effectiveTopbar = document.documentElement.style.getPropertyValue('--topbar-bg') || (savedTheme === 'light' ? '#f2efe9' : '#2c2c2a');
  if (window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.invoke) {
    window.__TAURI_INTERNALS__.invoke('set_window_theme_color', {
      bgColor: effectiveTopbar,
      textColor: savedFg || (savedTheme === 'light' ? '#1f1e1b' : '#faf9f5'),
      isDark: savedTheme !== 'light',
    }).catch(() => {});
  }
} catch {}
if (window.location.search.includes('window=game-hud') || window.location.search.includes('window=quick-popup')) {
  document.documentElement.style.background = 'transparent';
  document.documentElement.classList.add('bg-transparent-hud');
}
