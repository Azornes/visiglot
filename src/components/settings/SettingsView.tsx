import { useState } from 'react';
import {
  Save,
  Camera,
  Languages,
  Subtitles,
  Monitor,
  Check,
  RotateCcw,
  Sliders,
  Sparkles,
  Bot,
  KeyRound,
  FileCode,
} from 'lucide-react';
import type { AppSettings } from '../../types';
import { api } from '../../api/tauri';

interface SettingsViewProps {
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
}

export const SettingsView = ({
  settings,
  onUpdateSettings,
}: SettingsViewProps) => {
  const [formData, setFormData] = useState<AppSettings>(settings);
  const [activeTab, setActiveTab] = useState<'ocr' | 'translation' | 'subtitles' | 'ui'>('ocr');
  const [savedSuccess, setSavedSuccess] = useState(false);

  const hasUnsavedChanges = JSON.stringify(formData) !== JSON.stringify(settings);

  const handleSave = async () => {
    try {
      await api.saveSettings(formData);
      onUpdateSettings(formData);
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 2500);
    } catch (e) {
      alert(`Błąd zapisu ustawień: ${e}`);
    }
  };

  const handleReset = () => {
    setFormData(settings);
  };

  return (
    <div className="flex flex-col h-full p-6 gap-5 overflow-hidden">
      {/* Category Tabs Header (Agent Monitor Filter Chips) */}
      <div className="flex items-center gap-2 flex-wrap">
        <button
          type="button"
          onClick={() => setActiveTab('ocr')}
          className={`filter-chip ${activeTab === 'ocr' ? 'active' : ''}`}
        >
          <Camera size={14} />
          <span>Silniki OCR</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('translation')}
          className={`filter-chip ${activeTab === 'translation' ? 'active' : ''}`}
        >
          <Languages size={14} />
          <span>Dostawcy Tłumaczeń & LLM</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('subtitles')}
          className={`filter-chip ${activeTab === 'subtitles' ? 'active' : ''}`}
        >
          <Subtitles size={14} />
          <span>Napisy & Prompty</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('ui')}
          className={`filter-chip ${activeTab === 'ui' ? 'active' : ''}`}
        >
          <Monitor size={14} />
          <span>Interfejs & Skróty</span>
        </button>
      </div>

      {/* Main Settings Form Body */}
      <div className="flex-1 overflow-y-auto pr-1 flex flex-col gap-5">
        {/* TAB 1: OCR Settings */}
        {activeTab === 'ocr' && (
          <div className="settings-cards-grid">
            {/* Card: Tesseract & Capture2Text paths */}
            <div className="settings-card">
              <div className="settings-card-header">
                <div className="settings-card-title">
                  <FileCode size={17} color="var(--accent)" />
                  <h3>Lokalne Ścieżki Silników OCR</h3>
                </div>
                <span className="settings-badge">Lokalne pliki EXE</span>
              </div>
              <div className="settings-card-body">
                <div className="form-group">
                  <label className="form-label">Ścieżka tesseract.exe:</label>
                  <input
                    type="text"
                    value={formData.ocr.tesseract_exe_path}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        ocr: { ...formData.ocr, tesseract_exe_path: e.target.value },
                      })
                    }
                    className="form-input"
                    placeholder="C:\Program Files\Tesseract-OCR\tesseract.exe"
                  />
                  <span className="form-hint">Wymagane do działania silnika Tesseract OCR</span>
                </div>

                <div className="form-group">
                  <label className="form-label">Ścieżka Capture2Text_CLI.exe:</label>
                  <input
                    type="text"
                    value={formData.ocr.capture2text_exe_path}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        ocr: { ...formData.ocr, capture2text_exe_path: e.target.value },
                      })
                    }
                    className="form-input"
                    placeholder="D:\Capture2Text\Capture2Text_CLI.exe"
                  />
                  <span className="form-hint">Opcjonalna ścieżka do narzędzia Capture2Text</span>
                </div>
              </div>
            </div>

            {/* Card: Baidu AIP Cloud OCR */}
            <div className="settings-card">
              <div className="settings-card-header">
                <div className="settings-card-title">
                  <KeyRound size={17} color="var(--accent)" />
                  <h3>Baidu AIP OCR (Klucze API)</h3>
                </div>
                <span className="settings-badge">Chmura</span>
              </div>
              <div className="settings-card-body">
                <div className="form-group">
                  <label className="form-label">App ID:</label>
                  <input
                    type="text"
                    value={formData.ocr.baidu_app_id}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        ocr: { ...formData.ocr, baidu_app_id: e.target.value },
                      })
                    }
                    className="form-input"
                    placeholder="np. 12345678"
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">API Key:</label>
                  <input
                    type="password"
                    value={formData.ocr.baidu_api_key}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        ocr: { ...formData.ocr, baidu_api_key: e.target.value },
                      })
                    }
                    className="form-input"
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Secret Key:</label>
                  <input
                    type="password"
                    value={formData.ocr.baidu_secret_key}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        ocr: { ...formData.ocr, baidu_secret_key: e.target.value },
                      })
                    }
                    className="form-input"
                  />
                </div>
              </div>
            </div>

            {/* Card: Google Cloud Vision API */}
            <div className="settings-card full-width">
              <div className="settings-card-header">
                <div className="settings-card-title">
                  <KeyRound size={17} color="var(--accent)" />
                  <h3>Google Cloud Vision API</h3>
                </div>
                <span className="settings-badge">Service Account</span>
              </div>
              <div className="settings-card-body">
                <div className="form-group">
                  <label className="form-label">Ścieżka do pliku poświadczeń JSON (service account):</label>
                  <input
                    type="text"
                    value={formData.ocr.google_vision_creds_path}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        ocr: { ...formData.ocr, google_vision_creds_path: e.target.value },
                      })
                    }
                    className="form-input"
                    placeholder="C:\Users\User\credentials.json"
                  />
                  <span className="form-hint">
                    Klucz konta usługi Google Cloud z uprawnieniami Cloud Vision API
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: Translation Settings */}
        {activeTab === 'translation' && (
          <div className="settings-cards-grid">
            {/* Card: DeepL API */}
            <div className="settings-card">
              <div className="settings-card-header">
                <div className="settings-card-title">
                  <KeyRound size={17} color="var(--accent)" />
                  <h3>DeepL Translator</h3>
                </div>
                <span className="settings-badge">Free / Pro</span>
              </div>
              <div className="settings-card-body">
                <div className="form-group">
                  <label className="form-label">DeepL API Key:</label>
                  <input
                    type="password"
                    value={formData.translation.deepl_api_key}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        translation: { ...formData.translation, deepl_api_key: e.target.value },
                      })
                    }
                    className="form-input"
                    placeholder="Klucz API DeepL (kończący się na :fx dla wersji darmowej)"
                  />
                  <span className="form-hint">Obsługuje zarówno konta darmowe jak i komercyjne</span>
                </div>
              </div>
            </div>

            {/* Card: Custom LLM / OpenAI */}
            <div className="settings-card">
              <div className="settings-card-header">
                <div className="settings-card-title">
                  <Bot size={17} color="var(--accent)" />
                  <h3>OpenAI & Custom LLM</h3>
                </div>
                <span className="settings-badge active">Ollama / LM Studio / OpenAI</span>
              </div>
              <div className="settings-card-body">
                <div className="form-group">
                  <label className="form-label">Adres URL punktu końcowego API:</label>
                  <input
                    type="text"
                    value={formData.translation.openai_api_url}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        translation: { ...formData.translation, openai_api_url: e.target.value },
                      })
                    }
                    className="form-input"
                    placeholder="https://api.openai.com/v1 lub http://localhost:11434/v1"
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Nazwa Modelu:</label>
                  <input
                    type="text"
                    value={formData.translation.openai_model}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        translation: { ...formData.translation, openai_model: e.target.value },
                      })
                    }
                    className="form-input"
                    placeholder="gpt-4o-mini lub llama3:latest"
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Klucz API:</label>
                  <input
                    type="password"
                    value={formData.translation.openai_api_key}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        translation: { ...formData.translation, openai_api_key: e.target.value },
                      })
                    }
                    className="form-input"
                    placeholder="sk-..."
                  />
                </div>
              </div>
            </div>

            {/* Card: Grok & EdgeGPT */}
            <div className="settings-card full-width">
              <div className="settings-card-header">
                <div className="settings-card-title">
                  <Sparkles size={17} color="var(--accent)" />
                  <h3>Grok & Pozostali Dostawcy</h3>
                </div>
                <span className="settings-badge">Automatyzacja</span>
              </div>
              <div className="settings-card-body grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="form-group">
                  <label className="form-label">Ścieżka do przeglądarki Chrome:</label>
                  <input
                    type="text"
                    value={formData.translation.grok_chrome_path}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        translation: { ...formData.translation, grok_chrome_path: e.target.value },
                      })
                    }
                    className="form-input"
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Ścieżka do chromedriver.exe:</label>
                  <input
                    type="text"
                    value={formData.translation.grok_chromedriver_path}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        translation: { ...formData.translation, grok_chromedriver_path: e.target.value },
                      })
                    }
                    className="form-input"
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: Subtitles Settings */}
        {activeTab === 'subtitles' && (
          <div className="settings-cards-grid">
            {/* Batch & Auto-Save Card */}
            <div className="settings-card">
              <div className="settings-card-header">
                <div className="settings-card-title">
                  <Sliders size={17} color="var(--accent)" />
                  <h3>Parametry Paczek (Chunking)</h3>
                </div>
                <span className="settings-badge">Tłumaczenie napisów</span>
              </div>
              <div className="settings-card-body">
                <div className="form-group">
                  <label className="form-label">Domyślny rozmiar paczki (liczba linii):</label>
                  <input
                    type="number"
                    value={formData.subtitles.default_chunk_size}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        subtitles: {
                          ...formData.subtitles,
                          default_chunk_size: parseInt(e.target.value) || 50,
                        },
                      })
                    }
                    min={5}
                    max={500}
                    className="form-input"
                  />
                  <span className="form-hint">Zalecane: 50–100 linii dla optymalnej stabilności LLM</span>
                </div>

                <div className="form-group">
                  <label className="form-label">Interwał automatycznego zapisu (minuty):</label>
                  <input
                    type="number"
                    value={formData.subtitles.auto_save_interval_mins}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        subtitles: {
                          ...formData.subtitles,
                          auto_save_interval_mins: parseInt(e.target.value) || 5,
                        },
                      })
                    }
                    min={1}
                    max={60}
                    className="form-input"
                  />
                  <span className="form-hint">Zapis do pliku .progress.json</span>
                </div>
              </div>
            </div>

            {/* Prompts Profile Card */}
            <div className="settings-card">
              <div className="settings-card-header">
                <div className="settings-card-title">
                  <Sparkles size={17} color="var(--accent)" />
                  <h3>Profile Promptów Tłumaczeniowych</h3>
                </div>
                <span className="settings-badge active">{formData.subtitles.prompt_profile}</span>
              </div>
              <div className="settings-card-body">
                <div className="form-group">
                  <label className="form-label">Domyślny profil tłumaczenia:</label>
                  <select
                    value={formData.subtitles.prompt_profile}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        subtitles: {
                          ...formData.subtitles,
                          prompt_profile: e.target.value,
                        },
                      })
                    }
                    className="sort-select w-full"
                  >
                    <option value="general">Ogólny (Dialogi filmowe)</option>
                    <option value="english_polish">Angielski &rarr; Polski</option>
                    <option value="chinese_cultivation">Chiński (Donghua / Kultywacja / Mitologia)</option>
                    <option value="custom">Własny niestandardowy prompt</option>
                  </select>
                </div>

                {formData.subtitles.prompt_profile === 'custom' && (
                  <div className="form-group">
                    <label className="form-label">Własna treść promptu systemowego:</label>
                    <textarea
                      value={formData.subtitles.custom_prompt}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          subtitles: { ...formData.subtitles, custom_prompt: e.target.value },
                        })
                      }
                      rows={4}
                      className="form-input font-mono text-xs"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: UI & Shortcuts */}
        {activeTab === 'ui' && (
          <div className="settings-cards-grid">
            <div className="settings-card">
              <div className="settings-card-header">
                <div className="settings-card-title">
                  <Monitor size={17} color="var(--accent)" />
                  <h3>Wygląd i Skalowanie</h3>
                </div>
                <span className="settings-badge">Interfejs</span>
              </div>
              <div className="settings-card-body">
                <div className="form-group">
                  <label className="form-label">Motyw Aplikacji:</label>
                  <select
                    value={formData.ui.theme}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        ui: { ...formData.ui, theme: e.target.value as 'dark' | 'light' | 'system' },
                      })
                    }
                    className="sort-select w-full"
                  >
                    <option value="dark">Ciemny (Dark / Claude Warm Charcoal)</option>
                    <option value="light">Jasny (Light / Paper Warm)</option>
                    <option value="system">Zgodny z systemem Windows</option>
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">Skalowanie interfejsu:</label>
                  <select
                    value={formData.ui.scaling}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        ui: { ...formData.ui, scaling: e.target.value },
                      })
                    }
                    className="sort-select w-full"
                  >
                    <option value="80%">80%</option>
                    <option value="90%">90%</option>
                    <option value="100%">100% (Domyślne)</option>
                    <option value="110%">110%</option>
                    <option value="120%">120%</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="settings-card">
              <div className="settings-card-header">
                <div className="settings-card-title">
                  <KeyRound size={17} color="var(--accent)" />
                  <h3>Globalny Skrót Klawiszowy</h3>
                </div>
                <span className="settings-badge active">Windows Hook</span>
              </div>
              <div className="settings-card-body">
                <div className="form-group">
                  <label className="form-label">Skrót natychmiastowego OCR:</label>
                  <input
                    type="text"
                    value={formData.ui.global_hotkey}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        ui: { ...formData.ui, global_hotkey: e.target.value },
                      })
                    }
                    className="form-input font-mono"
                    placeholder="Control+Alt+x"
                  />
                  <span className="form-hint">
                    Kombinacja klawiszy wywołująca OCR z dowolnego programu (np. Control+Alt+x lub Alt+Win+t).
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Sticky Action Bar (Exact Agent Monitor style) */}
      <div className="settings-action-bar">
        <div className="action-bar-status">
          {savedSuccess ? (
            <span className="saved-badge">
              <Check size={16} /> Ustawienia pomyślnie zapisane!
            </span>
          ) : hasUnsavedChanges ? (
            <span className="unsaved-badge">
              <span className="dot-indicator dot-needs" /> Masz niezapisane zmiany
            </span>
          ) : (
            <span className="text-xs text-[var(--fg-dim)]">Wszystkie ustawienia są zsynchronizowane</span>
          )}
        </div>

        <div className="flex items-center gap-3">
          {hasUnsavedChanges && (
            <button
              type="button"
              onClick={handleReset}
              className="btn-secondary"
            >
              <RotateCcw size={14} />
              <span>Cofnij zmiany</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleSave}
            className="btn-primary"
          >
            <Save size={14} />
            <span>Zapisz Ustawienia</span>
          </button>
        </div>
      </div>
    </div>
  );
};
