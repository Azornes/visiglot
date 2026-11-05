import { useState } from 'react';
import {
  Save,
  Sliders,
  Camera,
  Languages,
  Subtitles,
  Monitor,
  Check,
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

  const handleSave = async () => {
    try {
      await api.saveSettings(formData);
      onUpdateSettings(formData);
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 2000);
    } catch (e) {
      alert(`Błąd zapisu ustawień: ${e}`);
    }
  };

  return (
    <div className="flex flex-col h-full p-5 gap-4 overflow-hidden">
      {/* Top Banner */}
      <div className="bg-slate-800/80 rounded-xl p-4 border border-slate-700 flex items-center justify-between shadow-sm">
        <div className="flex items-center gap-3">
          <Sliders className="w-5 h-5 text-orange-400" />
          <div>
            <h3 className="font-semibold text-slate-100 text-sm">Ustawienia Systemu i Dostawców</h3>
            <p className="text-xs text-slate-400">
              Wspólna konfiguracja dla OCR Translator i Subtitle Translator
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {savedSuccess && (
            <span className="text-emerald-400 text-xs font-semibold flex items-center gap-1 animate-in fade-in">
              <Check className="w-4 h-4" /> Zapisano!
            </span>
          )}
          <button
            onClick={handleSave}
            className="px-4 py-2 bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-white rounded-xl text-xs font-bold flex items-center gap-2 shadow-lg shadow-orange-500/20 transition"
          >
            <Save className="w-4 h-4" />
            Zapisz Ustawienia
          </button>
        </div>
      </div>

      {/* Tabs Header */}
      <div className="flex items-center gap-2 bg-slate-900 p-1 rounded-xl border border-slate-800 text-xs font-medium">
        <button
          onClick={() => setActiveTab('ocr')}
          className={`flex-1 py-2 rounded-lg flex items-center justify-center gap-2 transition ${
            activeTab === 'ocr' ? 'bg-slate-800 text-orange-400 shadow' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Camera className="w-4 h-4" />
          Silniki OCR
        </button>

        <button
          onClick={() => setActiveTab('translation')}
          className={`flex-1 py-2 rounded-lg flex items-center justify-center gap-2 transition ${
            activeTab === 'translation' ? 'bg-slate-800 text-blue-400 shadow' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Languages className="w-4 h-4" />
          Dostawcy Tłumaczeń
        </button>

        <button
          onClick={() => setActiveTab('subtitles')}
          className={`flex-1 py-2 rounded-lg flex items-center justify-center gap-2 transition ${
            activeTab === 'subtitles' ? 'bg-slate-800 text-emerald-400 shadow' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Subtitles className="w-4 h-4" />
          Subtitle Translator
        </button>

        <button
          onClick={() => setActiveTab('ui')}
          className={`flex-1 py-2 rounded-lg flex items-center justify-center gap-2 transition ${
            activeTab === 'ui' ? 'bg-slate-800 text-purple-400 shadow' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Monitor className="w-4 h-4" />
          Interfejs i Skróty
        </button>
      </div>

      {/* Settings Form Body */}
      <div className="flex-1 bg-slate-900/80 border border-slate-800 rounded-xl p-6 overflow-y-auto space-y-6 text-xs text-slate-300">
        {/* OCR Settings */}
        {activeTab === 'ocr' && (
          <div className="space-y-5 max-w-3xl">
            <div>
              <h4 className="text-sm font-bold text-white mb-1">Tesseract OCR</h4>
              <label className="block text-slate-400 mb-1">Ścieżka do tesseract.exe:</label>
              <input
                type="text"
                value={formData.ocr.tesseract_exe_path}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    ocr: { ...formData.ocr, tesseract_exe_path: e.target.value },
                  })
                }
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 font-mono focus:outline-none focus:border-orange-500"
                placeholder="C:\Program Files\Tesseract-OCR\tesseract.exe"
              />
            </div>

            <div className="pt-4 border-t border-slate-800">
              <h4 className="text-sm font-bold text-white mb-1">Capture2Text</h4>
              <label className="block text-slate-400 mb-1">Ścieżka do Capture2Text_CLI.exe:</label>
              <input
                type="text"
                value={formData.ocr.capture2text_exe_path}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    ocr: { ...formData.ocr, capture2text_exe_path: e.target.value },
                  })
                }
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 font-mono focus:outline-none focus:border-orange-500"
                placeholder="C:\Capture2Text\Capture2Text_CLI.exe"
              />
            </div>

            <div className="pt-4 border-t border-slate-800">
              <h4 className="text-sm font-bold text-white mb-2">Baidu AIP OCR</h4>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">App ID:</label>
                  <input
                    type="text"
                    value={formData.ocr.baidu_app_id}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        ocr: { ...formData.ocr, baidu_app_id: e.target.value },
                      })
                    }
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">API Key:</label>
                  <input
                    type="text"
                    value={formData.ocr.baidu_api_key}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        ocr: { ...formData.ocr, baidu_api_key: e.target.value },
                      })
                    }
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Secret Key:</label>
                  <input
                    type="password"
                    value={formData.ocr.baidu_secret_key}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        ocr: { ...formData.ocr, baidu_secret_key: e.target.value },
                      })
                    }
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 font-mono"
                  />
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-800">
              <h4 className="text-sm font-bold text-white mb-1">Google Cloud Vision API</h4>
              <label className="block text-slate-400 mb-1">Ścieżka do pliku service_account_creds.json lub Klucz API:</label>
              <input
                type="text"
                value={formData.ocr.google_vision_creds_path}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    ocr: { ...formData.ocr, google_vision_creds_path: e.target.value },
                  })
                }
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 font-mono focus:outline-none focus:border-orange-500"
              />
            </div>
          </div>
        )}

        {/* Translation Settings */}
        {activeTab === 'translation' && (
          <div className="space-y-5 max-w-3xl">
            <div>
              <h4 className="text-sm font-bold text-white mb-1">DeepL API</h4>
              <label className="block text-slate-400 mb-1">Klucz DeepL Auth Key (Free lub Pro):</label>
              <input
                type="password"
                value={formData.translation.deepl_api_key}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    translation: { ...formData.translation, deepl_api_key: e.target.value },
                  })
                }
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 font-mono focus:outline-none focus:border-blue-500"
                placeholder="np. xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx:fx"
              />
            </div>

            <div className="pt-4 border-t border-slate-800">
              <h4 className="text-sm font-bold text-white mb-2">OpenAI / Dowolny Custom LLM (Ollama, LM Studio, vLLM)</h4>
              <div className="space-y-3">
                <div>
                  <label className="block text-slate-400 mb-1">API Base URL:</label>
                  <input
                    type="text"
                    value={formData.translation.openai_api_url}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        translation: { ...formData.translation, openai_api_url: e.target.value },
                      })
                    }
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 font-mono"
                    placeholder="https://api.openai.com/v1 lub http://localhost:11434/v1"
                  />
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-400 mb-1">API Key:</label>
                    <input
                      type="password"
                      value={formData.translation.openai_api_key}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          translation: { ...formData.translation, openai_api_key: e.target.value },
                        })
                      }
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 font-mono"
                      placeholder="sk-..."
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Model Name:</label>
                    <input
                      type="text"
                      value={formData.translation.openai_model}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          translation: { ...formData.translation, openai_model: e.target.value },
                        })
                      }
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 font-mono"
                      placeholder="gpt-4o-mini lub llama3"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-800">
              <h4 className="text-sm font-bold text-white mb-2">Grok Free (Chrome Automation)</h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">Chrome Executable Path:</label>
                  <input
                    type="text"
                    value={formData.translation.grok_chrome_path}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        translation: { ...formData.translation, grok_chrome_path: e.target.value },
                      })
                    }
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">ChromeDriver Path:</label>
                  <input
                    type="text"
                    value={formData.translation.grok_chromedriver_path}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        translation: { ...formData.translation, grok_chromedriver_path: e.target.value },
                      })
                    }
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 font-mono"
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Subtitle Settings */}
        {activeTab === 'subtitles' && (
          <div className="space-y-5 max-w-3xl">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-slate-400 mb-1">Domyślny rozmiar paczki (chunk size):</label>
                <input
                  type="number"
                  min="10"
                  max="300"
                  value={formData.subtitles.default_chunk_size}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      subtitles: { ...formData.subtitles, default_chunk_size: Number(e.target.value) },
                    })
                  }
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Interwał auto-zapisu (.progress.json):</label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="1"
                    max="60"
                    value={formData.subtitles.auto_save_interval_mins}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        subtitles: { ...formData.subtitles, auto_save_interval_mins: Number(e.target.value) },
                      })
                    }
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200"
                  />
                  <span className="text-slate-400">minut</span>
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-800">
              <label className="block text-slate-400 mb-1">Domyślny Profil Promptu:</label>
              <select
                value={formData.subtitles.prompt_profile}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    subtitles: { ...formData.subtitles, prompt_profile: e.target.value },
                  })
                }
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200"
              >
                <option value="general">Standardowy (General)</option>
                <option value="english_polish">Angielski → Polski</option>
                <option value="chinese_cultivation">Chiński (Donghua / Kultywacja / Mitologia)</option>
                <option value="custom">Własny niestandardowy prompt</option>
              </select>
            </div>

            {formData.subtitles.prompt_profile === 'custom' && (
              <div>
                <label className="block text-slate-400 mb-1">Własna treść promptu systemowego:</label>
                <textarea
                  value={formData.subtitles.custom_prompt}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      subtitles: { ...formData.subtitles, custom_prompt: e.target.value },
                    })
                  }
                  rows={4}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 font-mono text-xs"
                />
              </div>
            )}
          </div>
        )}

        {/* UI Settings */}
        {activeTab === 'ui' && (
          <div className="space-y-5 max-w-3xl">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-slate-400 mb-1">Motyw Aplikacji:</label>
                <select
                  value={formData.ui.theme}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      ui: { ...formData.ui, theme: e.target.value as any },
                    })
                  }
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200"
                >
                  <option value="dark">Ciemny (Dark)</option>
                  <option value="light">Jasny (Light)</option>
                  <option value="system">Zgodny z systemem Windows</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Skalowanie UI:</label>
                <select
                  value={formData.ui.scaling}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      ui: { ...formData.ui, scaling: e.target.value },
                    })
                  }
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200"
                >
                  <option value="80%">80%</option>
                  <option value="90%">90%</option>
                  <option value="100%">100% (Domyślne)</option>
                  <option value="110%">110%</option>
                  <option value="120%">120%</option>
                </select>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-800">
              <label className="block text-slate-400 mb-1">Globalny Skrót Klawiszowy (OCR Capture):</label>
              <input
                type="text"
                value={formData.ui.global_hotkey}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    ui: { ...formData.ui, global_hotkey: e.target.value },
                  })
                }
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 font-mono"
                placeholder="Control+Alt+x"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Kombinacja klawiszy wywołująca OCR z dowolnego miejsca w systemie (np. Control+Alt+x lub Alt+Win+t).
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
