import { useState, useEffect } from 'react';
import {
  Camera,
  Subtitles,
  Bot,
  History as HistoryIcon,
  Settings as SettingsIcon,
} from 'lucide-react';
import type { AppSettings, HistoryItem } from './types';
import { api } from './api/tauri';
import { OcrView, type OcrItemHistory } from './components/ocr/OcrView';
import { SubtitleView } from './components/subtitles/SubtitleView';
import { ChatView } from './components/chat/ChatView';
import { HistoryView } from './components/history/HistoryView';
import { SettingsView } from './components/settings/SettingsView';

export function App() {
  const [activeTab, setActiveTab] = useState<'ocr' | 'subtitles' | 'chat' | 'history' | 'settings'>('ocr');

  const [settings, setSettings] = useState<AppSettings>({
    ocr: {
      google_free: true,
      windows_local: true,
      tesseract: false,
      rapid_ocr: false,
      baidu: false,
      capture2text: false,
      google_api: false,
      last_ocr_area_mode: 'off',
      last_ocr_x: 0,
      last_ocr_y: 0,
      last_ocr_x2: 0,
      last_ocr_y2: 0,
      tesseract_exe_path: 'C:\\Program Files\\Tesseract-OCR\\tesseract.exe',
      capture2text_exe_path: '',
      baidu_app_id: '',
      baidu_api_key: '',
      baidu_secret_key: '',
      google_vision_creds_path: '',
    },
    translation: {
      active_provider: 'GoogleFree',
      source_language: 'auto',
      target_language: 'Polish',
      results_to_clipboard: true,
      window_mode: false,
      game_mode: false,
      deepl_api_key: '',
      openai_api_key: '',
      openai_api_url: 'https://api.openai.com/v1',
      openai_model: 'gpt-4o-mini',
      grok_chrome_path: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      grok_chromedriver_path: 'D:\\Programowanie\\chromedriver.exe',
      edge_gpt_cookies_path: '',
    },
    subtitles: {
      default_chunk_size: 50,
      auto_save_interval_mins: 5,
      prompt_profile: 'general',
      custom_prompt: '',
      merge_dual_subs: false,
      secondary_on_top: false,
      secondary_scale: 80,
      secondary_alpha: 50,
      line_char_limit: 35,
    },
    ui: {
      theme: 'dark',
      scaling: '100%',
      global_hotkey: 'Control+Alt+x',
    },
  });

  const [history, setHistory] = useState<HistoryItem[]>(() => {
    try {
      const saved = localStorage.getItem('ocr_translator_history');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Load backend settings on mount
  useEffect(() => {
    api
      .getSettings()
      .then((s) => setSettings(s))
      .catch((err) => console.error('Failed to load settings:', err));
  }, []);

  const handleAddHistory = (item: OcrItemHistory) => {
    const newItem: HistoryItem = {
      id: Math.random().toString(),
      timestamp: new Date().toLocaleString(),
      type: item.type,
      source_text: item.source_text,
      translated_text: item.translated_text,
      provider: item.provider,
      source_lang: item.source_lang,
      target_lang: item.target_lang,
    };

    setHistory((prev) => {
      const updated = [newItem, ...prev].slice(0, 500); // keep max 500 items
      localStorage.setItem('ocr_translator_history', JSON.stringify(updated));
      return updated;
    });
  };

  const handleClearHistory = () => {
    setHistory([]);
    localStorage.removeItem('ocr_translator_history');
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-slate-950 text-slate-100 font-sans">
      {/* Sidebar Navigation */}
      <aside className="w-64 bg-slate-900 border-r border-slate-800 flex flex-col justify-between p-4 shrink-0 select-none">
        <div>
          {/* Logo */}
          <div className="flex items-center gap-3 px-2 py-3 mb-6 border-b border-slate-800/80">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-orange-500 to-amber-400 flex items-center justify-center text-white shadow-lg shadow-orange-500/20 font-black text-lg">
              Ω
            </div>
            <div>
              <h1 className="font-bold text-sm tracking-tight text-white flex items-center gap-1.5">
                OCR Translator <span className="text-orange-400 text-xs">v3</span>
              </h1>
              <p className="text-[11px] text-slate-400 font-medium">& Subtitle Studio</p>
            </div>
          </div>

          {/* Navigation Buttons */}
          <nav className="space-y-1.5">
            <button
              onClick={() => setActiveTab('ocr')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition ${
                activeTab === 'ocr'
                  ? 'bg-gradient-to-r from-orange-500/20 to-amber-500/10 text-orange-400 border border-orange-500/30 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <Camera className="w-4 h-4" />
              OCR Translator
            </button>

            <button
              onClick={() => setActiveTab('subtitles')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition ${
                activeTab === 'subtitles'
                  ? 'bg-gradient-to-r from-emerald-500/20 to-teal-500/10 text-emerald-400 border border-emerald-500/30 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <Subtitles className="w-4 h-4" />
              Subtitle Translator
            </button>

            <button
              onClick={() => setActiveTab('chat')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition ${
                activeTab === 'chat'
                  ? 'bg-gradient-to-r from-purple-500/20 to-indigo-500/10 text-purple-400 border border-purple-500/30 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <Bot className="w-4 h-4" />
              Chat AI
            </button>

            <button
              onClick={() => setActiveTab('history')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition ${
                activeTab === 'history'
                  ? 'bg-gradient-to-r from-blue-500/20 to-cyan-500/10 text-blue-400 border border-blue-500/30 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <HistoryIcon className="w-4 h-4" />
              Historia ({history.length})
            </button>

            <button
              onClick={() => setActiveTab('settings')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition ${
                activeTab === 'settings'
                  ? 'bg-gradient-to-r from-slate-700/50 to-slate-800 text-slate-100 border border-slate-600 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <SettingsIcon className="w-4 h-4" />
              Ustawienia
            </button>
          </nav>
        </div>

        {/* Bottom Badge / System Info */}
        <div className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-3 text-[11px] text-slate-400 space-y-1">
          <div className="flex items-center justify-between">
            <span>Dostawca tłumaczeń:</span>
            <span className="font-semibold text-slate-200">{settings.translation.active_provider}</span>
          </div>
          <div className="flex items-center justify-between text-slate-500">
            <span>Skrót globalny:</span>
            <span className="font-mono text-slate-400">{settings.ui.global_hotkey}</span>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 overflow-hidden bg-slate-950 flex flex-col">
        {activeTab === 'ocr' && (
          <OcrView
            settings={settings}
            onUpdateSettings={setSettings}
            onAddHistory={handleAddHistory}
          />
        )}

        {activeTab === 'subtitles' && (
          <SubtitleView
            settings={settings}
            onUpdateSettings={setSettings}
          />
        )}

        {activeTab === 'chat' && (
          <ChatView settings={settings} />
        )}

        {activeTab === 'history' && (
          <HistoryView
            history={history}
            onClearHistory={handleClearHistory}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            settings={settings}
            onUpdateSettings={setSettings}
          />
        )}
      </main>
    </div>
  );
}

export default App;
