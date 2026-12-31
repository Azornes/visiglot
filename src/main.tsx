import './api/tauriBrowserPolyfill.ts'
import { StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './i18n'
import { AppErrorBoundary, lazyWithRetry } from './shared-ui'
import { applyThemeToDom } from './utils/themeEngine.ts'
import { loadCachedUiSettings } from './utils/settings.ts'
import { installWindowsDragRegionFix } from './utils/windowDrag.ts'
import { api } from './api/tauri.ts'

if (typeof window !== 'undefined') {
  installWindowsDragRegionFix(() => api.startWindowDragging());
  const params = new URLSearchParams(window.location.search);
  const win = params.get('window');
  if (win !== 'quick-popup' && win !== 'game-hud') {
    const cachedUi = loadCachedUiSettings();
    if (cachedUi) {
      applyThemeToDom(cachedUi);
    }
  }
}

const logStage = (stage: string, detail?: string) => {
  if (typeof window !== 'undefined' && (window as unknown as { __logStage?: (s: string, d?: string) => void }).__logStage) {
    (window as unknown as { __logStage: (s: string, d?: string) => void }).__logStage(stage, detail);
  }
};

logStage('MAIN_TSX_EVALUATED', 'Module imported and evaluating');

const App = lazyWithRetry(
  () => {
    logStage('LAZY_APP_IMPORT_START', 'App.tsx dynamic import requested');
    return import('./App.tsx').then((m) => {
      logStage('LAZY_APP_IMPORT_DONE', 'App.tsx dynamic import resolved');
      return m;
    });
  },
  {
    label: 'App',
    reloadPath: '/src/App.tsx',
    onRetry: (attempt, error) => {
      const msg = error instanceof Error ? error.message : String(error);
      logStage('LAZY_APP_IMPORT_RETRY', `Attempt ${attempt}: ${msg}`);
    },
  }
)
const QuickPopupWindow = lazyWithRetry(
  () => import('./windows/QuickPopupWindow.tsx').then(m => ({ default: m.QuickPopupWindow })),
  { label: 'QuickPopupWindow', reloadPath: '/src/windows/QuickPopupWindow.tsx' }
)
const GameHudWindow = lazyWithRetry(
  () => import('./windows/GameHudWindow.tsx').then(m => ({ default: m.GameHudWindow })),
  { label: 'GameHudWindow', reloadPath: '/src/windows/GameHudWindow.tsx' }
)
const DictationOverlayWindow = lazyWithRetry(
  () => import('./windows/DictationOverlayWindow.tsx').then(m => ({ default: m.DictationOverlayWindow })),
  { label: 'DictationOverlayWindow', reloadPath: '/src/windows/DictationOverlayWindow.tsx' }
)

export function RootRouter() {
  const urlParams = new URLSearchParams(window.location.search);
  const windowParam = urlParams.get('window');

  if (windowParam === 'quick-popup') {
    return (
      <AppErrorBoundary variant="silent" appTitle="Visiglot">
        <Suspense fallback={<div className="w-full h-screen bg-transparent" />}>
          <QuickPopupWindow />
        </Suspense>
      </AppErrorBoundary>
    );
  }
  if (windowParam === 'game-hud') {
    return (
      <AppErrorBoundary variant="silent" appTitle="Visiglot">
        <Suspense fallback={<div className="w-full h-screen bg-transparent" />}>
          <GameHudWindow />
        </Suspense>
      </AppErrorBoundary>
    );
  }
  if (windowParam === 'dictation-overlay') {
    return (
      <AppErrorBoundary variant="silent" appTitle="Visiglot">
        <Suspense fallback={<div className="w-full h-screen bg-transparent" />}>
          <DictationOverlayWindow />
        </Suspense>
      </AppErrorBoundary>
    );
  }
  return (
    <AppErrorBoundary variant="fullscreen" appTitle="Visiglot">
      <Suspense fallback={<div className="w-full h-screen bg-[var(--bg,#191918)]" />}>
        <App />
      </Suspense>
    </AppErrorBoundary>
  );
}

logStage('CREATE_ROOT_START', 'Calling createRoot and render');
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RootRouter />
  </StrictMode>,
)
logStage('CREATE_ROOT_DONE', 'React render scheduled');
