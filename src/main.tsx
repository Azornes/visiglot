import React, { StrictMode, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './i18n'

const logStage = (stage: string, detail?: string) => {
  if (typeof window !== 'undefined' && (window as unknown as { __logStage?: (s: string, d?: string) => void }).__logStage) {
    (window as unknown as { __logStage: (s: string, d?: string) => void }).__logStage(stage, detail);
  }
};

logStage('MAIN_TSX_EVALUATED', 'Module imported and evaluating');

const App = lazy(() => {
  logStage('LAZY_APP_IMPORT_START', 'App.tsx dynamic import requested');
  return import('./App.tsx').then((m) => {
    logStage('LAZY_APP_IMPORT_DONE', 'App.tsx dynamic import resolved');
    return m;
  });
})
const QuickPopupWindow = lazy(() => import('./windows/QuickPopupWindow.tsx').then(m => ({ default: m.QuickPopupWindow })))
const GameHudWindow = lazy(() => import('./windows/GameHudWindow.tsx').then(m => ({ default: m.GameHudWindow })))

const RootRouter: React.FC = () => {
  const urlParams = new URLSearchParams(window.location.search);
  const windowParam = urlParams.get('window');

  if (windowParam === 'quick-popup') {
    return (
      <Suspense fallback={<div className="w-full h-screen bg-transparent" />}>
        <QuickPopupWindow />
      </Suspense>
    );
  }
  if (windowParam === 'game-hud') {
    return (
      <Suspense fallback={<div className="w-full h-screen bg-transparent" />}>
        <GameHudWindow />
      </Suspense>
    );
  }
  return (
    <Suspense fallback={<div className="w-full h-screen bg-[#191918]" />}>
      <App />
    </Suspense>
  );
};

logStage('CREATE_ROOT_START', 'Calling createRoot and render');
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RootRouter />
  </StrictMode>,
)
logStage('CREATE_ROOT_DONE', 'React render scheduled');
