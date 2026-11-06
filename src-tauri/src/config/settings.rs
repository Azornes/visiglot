use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

fn default_active_ocr_engine() -> String {
    "windows_ocr".to_string()
}

fn default_multi_ocr_engines() -> Vec<String> {
    vec![
        "windows_ocr".to_string(),
        "google_free".to_string(),
        "rapid_ocr".to_string(),
    ]
}

fn default_max_duplicate_chars() -> u32 {
    2
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct RegexRule {
    pub id: String,
    pub name: String,
    pub pattern: String,
    pub replacement: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TextCleanSettings {
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_true")]
    pub remove_duplicate_chars: bool,
    #[serde(default = "default_max_duplicate_chars")]
    pub max_duplicate_chars: u32,
    #[serde(default = "default_true")]
    pub trim_symbols_noise: bool,
    #[serde(default = "default_true")]
    pub remove_empty_lines: bool,
    #[serde(default = "default_false")]
    pub remove_dialogue_brackets: bool,
    #[serde(default)]
    pub custom_rules: Vec<RegexRule>,
}

impl Default for TextCleanSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            remove_duplicate_chars: true,
            max_duplicate_chars: 2,
            trim_symbols_noise: true,
            remove_empty_lines: true,
            remove_dialogue_brackets: false,
            custom_rules: vec![
                RegexRule {
                    id: "repeat_punct".to_string(),
                    name: "Wielokrotna interpunkcja (np. ...... -> ...)".to_string(),
                    pattern: r"([.?!~-]{4,})".to_string(),
                    replacement: "...".to_string(),
                    enabled: false,
                },
                RegexRule {
                    id: "ocr_pipe_noise".to_string(),
                    name: "Pionowe kreski i szum obramowań (| / l)".to_string(),
                    pattern: r"^[\s|丨¦!lI]+|[\s|丨¦!lI]+$".to_string(),
                    replacement: "".to_string(),
                    enabled: true,
                },
            ],
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OcrSettings {
    #[serde(default = "default_active_ocr_engine")]
    pub active_engine: String,
    #[serde(default)]
    pub is_multi_engine: bool,
    #[serde(default = "default_multi_ocr_engines")]
    pub selected_multi_engines: Vec<String>,
    pub google_free: bool,
    pub windows_local: bool,
    pub tesseract: bool,
    pub rapid_ocr: bool,
    pub baidu: bool,
    pub capture2text: bool,
    pub google_api: bool,
    pub last_ocr_area_mode: String, // "off", "on", "saved"
    pub last_ocr_x: i32,
    pub last_ocr_y: i32,
    pub last_ocr_x2: i32,
    pub last_ocr_y2: i32,
    pub tesseract_exe_path: String,
    pub capture2text_exe_path: String,
    pub baidu_app_id: String,
    pub baidu_api_key: String,
    pub baidu_secret_key: String,
    pub google_vision_creds_path: String,
    #[serde(default)]
    pub text_clean: TextCleanSettings,
}

impl Default for OcrSettings {
    fn default() -> Self {
        Self {
            active_engine: default_active_ocr_engine(),
            is_multi_engine: false,
            selected_multi_engines: default_multi_ocr_engines(),
            google_free: true,
            windows_local: true,
            tesseract: false,
            rapid_ocr: false,
            baidu: false,
            capture2text: false,
            google_api: false,
            last_ocr_area_mode: "off".to_string(),
            last_ocr_x: 0,
            last_ocr_y: 0,
            last_ocr_x2: 0,
            last_ocr_y2: 0,
            tesseract_exe_path: r"C:\Program Files\Tesseract-OCR\tesseract.exe".to_string(),
            capture2text_exe_path: "".to_string(),
            baidu_app_id: "".to_string(),
            baidu_api_key: "".to_string(),
            baidu_secret_key: "".to_string(),
            google_vision_creds_path: "".to_string(),
            text_clean: TextCleanSettings::default(),
        }
    }
}

fn default_hud_mode() -> String {
    "inplace".to_string()
}

fn default_grok_browser_type() -> String {
    "auto".to_string()
}

fn default_grok_port() -> u16 {
    9222
}

fn default_grok_web_url() -> String {
    "https://grok.com".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranslationSettings {
    pub active_provider: String, // "GoogleFree", "DeepL", "OpenAI", "EdgeGPT", "Grok", "GrokWeb", "Bing", "MyMemory", "Reverso", "Disabled"
    pub source_language: String,
    pub target_language: String,
    pub results_to_clipboard: bool,
    pub window_mode: bool,
    pub game_mode: bool,
    #[serde(default = "default_hud_mode")]
    pub game_hud_mode: String,
    #[serde(default)]
    pub clipboard_watcher_enabled: bool,
    #[serde(default)]
    pub clipboard_watcher_auto_translate: bool,
    pub deepl_api_key: String,
    pub openai_api_key: String,
    pub openai_api_url: String,
    pub openai_model: String,
    pub grok_chrome_path: String,
    pub grok_chromedriver_path: String,
    #[serde(default = "default_grok_browser_type")]
    pub grok_browser_type: String,
    #[serde(default = "default_grok_port")]
    pub grok_port: u16,
    #[serde(default = "default_grok_web_url")]
    pub grok_web_url: String,
    pub edge_gpt_cookies_path: String,
}

impl Default for TranslationSettings {
    fn default() -> Self {
        Self {
            active_provider: "GoogleFree".to_string(),
            source_language: "auto".to_string(),
            target_language: "Polish".to_string(),
            results_to_clipboard: true,
            window_mode: false,
            game_mode: false,
            game_hud_mode: default_hud_mode(),
            clipboard_watcher_enabled: false,
            clipboard_watcher_auto_translate: false,
            deepl_api_key: "".to_string(),
            openai_api_key: "".to_string(),
            openai_api_url: "https://api.openai.com/v1".to_string(),
            openai_model: "gpt-4o-mini".to_string(),
            grok_chrome_path: r"C:\Program Files\Google\Chrome\Application\chrome.exe".to_string(),
            grok_chromedriver_path: r"D:\Programowanie\chromedriver.exe".to_string(),
            grok_browser_type: default_grok_browser_type(),
            grok_port: default_grok_port(),
            grok_web_url: default_grok_web_url(),
            edge_gpt_cookies_path: "".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SubtitleSettings {
    pub default_chunk_size: usize,
    pub auto_save_interval_mins: u32,
    pub prompt_profile: String, // "general", "english_polish", "chinese_cultivation", "custom"
    pub custom_prompt: String,
    pub merge_dual_subs: bool,
    pub secondary_on_top: bool,
    pub secondary_scale: u32,
    pub secondary_alpha: u32,
    pub line_char_limit: u32,
}

impl Default for SubtitleSettings {
    fn default() -> Self {
        Self {
            default_chunk_size: 50,
            auto_save_interval_mins: 5,
            prompt_profile: "general".to_string(),
            custom_prompt: "".to_string(),
            merge_dual_subs: false,
            secondary_on_top: false,
            secondary_scale: 80,
            secondary_alpha: 50,
            line_char_limit: 35,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpeechSettings {
    pub active_provider: String, // "ChromeWebSpeech", "GroqWhisper", "EdgeSpeech", "OpenAIWhisper", "CustomWhisper", "WebSpeech"
    pub language: String,        // "auto", "pl", "en", "zh", etc.
    pub groq_api_key: String,
    pub openai_api_key: String,
    pub custom_endpoint: String,
    pub custom_model: String,
    pub auto_translate: bool,
    #[serde(default = "default_mic_id")]
    pub microphone_device_id: String,
    #[serde(default = "default_true")]
    pub edge_process_locally: bool,
    #[serde(default = "default_edge_quality")]
    pub edge_quality: String,
    #[serde(default = "default_chrome_process_mode")]
    pub chrome_process_mode: String, // "close_on_stop", "keep_alive", "timeout_30s"
    #[serde(default = "default_true")]
    pub vad_enabled: bool,
    #[serde(default = "default_vad_threshold")]
    pub vad_threshold: f32,
    #[serde(default = "default_false")]
    pub auto_paste_active_window: bool,
}

fn default_mic_id() -> String {
    "default".to_string()
}

fn default_true() -> bool {
    true
}

fn default_false() -> bool {
    false
}

fn default_vad_threshold() -> f32 {
    0.015
}

fn default_edge_quality() -> String {
    "dictation".to_string()
}

fn default_chrome_process_mode() -> String {
    "close_on_stop".to_string()
}

impl Default for SpeechSettings {
    fn default() -> Self {
        Self {
            active_provider: "GroqWhisper".to_string(),
            language: "auto".to_string(),
            groq_api_key: "".to_string(),
            openai_api_key: "".to_string(),
            custom_endpoint: "https://api.groq.com/openai/v1/audio/transcriptions".to_string(),
            custom_model: "whisper-large-v3-turbo".to_string(),
            auto_translate: true,
            microphone_device_id: "default".to_string(),
            edge_process_locally: true,
            edge_quality: "dictation".to_string(),
            chrome_process_mode: "close_on_stop".to_string(),
            vad_enabled: true,
            vad_threshold: 0.015,
            auto_paste_active_window: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UiSettings {
    pub theme: String, // "dark", "light", "system"
    pub scaling: String,
    #[serde(default = "default_global_hotkey")]
    pub global_hotkey: String,
    #[serde(default = "default_selection_hotkey")]
    pub selection_hotkey: String,
    #[serde(default = "default_replace_hotkey")]
    pub replace_hotkey: String,
    #[serde(default = "default_dictation_hotkey")]
    pub dictation_hotkey: String,
    #[serde(default = "default_true")]
    pub sound_cues_enabled: bool,
}

fn default_global_hotkey() -> String {
    "Control+Alt+Q".to_string()
}

fn default_selection_hotkey() -> String {
    "Control+Alt+T".to_string()
}

fn default_replace_hotkey() -> String {
    "Control+Alt+R".to_string()
}

fn default_dictation_hotkey() -> String {
    "Control+Alt+D".to_string()
}

impl Default for UiSettings {
    fn default() -> Self {
        Self {
            theme: "dark".to_string(),
            scaling: "100%".to_string(),
            global_hotkey: "Control+Alt+Q".to_string(),
            selection_hotkey: "Control+Alt+T".to_string(),
            replace_hotkey: "Control+Alt+R".to_string(),
            dictation_hotkey: "Control+Alt+D".to_string(),
            sound_cues_enabled: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct AppSettings {
    #[serde(default)]
    pub ocr: OcrSettings,
    #[serde(default)]
    pub translation: TranslationSettings,
    #[serde(default)]
    pub subtitles: SubtitleSettings,
    #[serde(default)]
    pub speech: SpeechSettings,
    #[serde(default)]
    pub ui: UiSettings,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowState {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub is_maximized: bool,
}

pub fn load_window_state(app_data_dir: &std::path::Path) -> Option<WindowState> {
    let path = app_data_dir.join("window_state.json");
    if !path.exists() {
        return None;
    }
    let content = fs::read_to_string(path).ok()?;
    serde_json::from_str(&content).ok()
}

pub fn save_window_state(app_data_dir: &std::path::Path, state: &WindowState) -> Result<(), String> {
    let _ = fs::create_dir_all(app_data_dir);
    let tmp_path = app_data_dir.join("window_state.tmp");
    let path = app_data_dir.join("window_state.json");
    let json = serde_json::to_string_pretty(state).map_err(|e| e.to_string())?;
    fs::write(&tmp_path, json).map_err(|e| e.to_string())?;
    let _ = fs::rename(&tmp_path, &path);
    Ok(())
}

pub struct SettingsManager {
    config_path: PathBuf,
    settings: Arc<Mutex<AppSettings>>,
}

impl SettingsManager {
    pub fn new(app_data_dir: PathBuf) -> Self {
        let config_path = app_data_dir.join("visiglot_config.json");
        let legacy_config_path = app_data_dir.join("ocr_subtitle_config.json");
        let mut settings = if config_path.exists() {
            match fs::read_to_string(&config_path) {
                Ok(content) => serde_json::from_str::<AppSettings>(&content).unwrap_or_default(),
                Err(_) => AppSettings::default(),
            }
        } else if legacy_config_path.exists() {
            match fs::read_to_string(&legacy_config_path) {
                Ok(content) => serde_json::from_str::<AppSettings>(&content).unwrap_or_default(),
                Err(_) => AppSettings::default(),
            }
        } else {
            AppSettings::default()
        };

        // Automatic migration of legacy default hotkeys that conflict with Polish diacritics (AltGr)
        let mut migrated = false;
        let sel_lower = settings.ui.selection_hotkey.to_lowercase();
        if sel_lower == "control+alt+s" || sel_lower == "ctrl+alt+s" {
            log::info!("[Config] Migrating legacy selection_hotkey '{}' to 'Control+Alt+T' to avoid Polish 'ś' conflict", settings.ui.selection_hotkey);
            settings.ui.selection_hotkey = "Control+Alt+T".to_string();
            migrated = true;
        }

        let glob_lower = settings.ui.global_hotkey.to_lowercase();
        if glob_lower == "control+alt+x" || glob_lower == "ctrl+alt+x" {
            log::info!("[Config] Migrating legacy global_hotkey '{}' to 'Control+Alt+Q' to avoid Polish 'ź' conflict", settings.ui.global_hotkey);
            settings.ui.global_hotkey = "Control+Alt+Q".to_string();
            migrated = true;
        }

        if migrated {
            if let Ok(json) = serde_json::to_string_pretty(&settings) {
                let _ = fs::write(&config_path, json);
            }
        }

        Self {
            config_path,
            settings: Arc::new(Mutex::new(settings)),
        }
    }

    pub fn app_data_dir(&self) -> PathBuf {
        self.config_path
            .parent()
            .map(|p| p.to_path_buf())
            .unwrap_or_else(|| PathBuf::from("."))
    }

    pub fn get(&self) -> AppSettings {
        self.settings.lock().unwrap().clone()
    }

    pub fn update<F>(&self, update_fn: F) -> Result<AppSettings, String>
    where
        F: FnOnce(&mut AppSettings),
    {
        let mut settings = self.settings.lock().unwrap();
        update_fn(&mut settings);
        let updated = settings.clone();

        if let Some(parent) = self.config_path.parent() {
            let _ = fs::create_dir_all(parent);
        }

        match serde_json::to_string_pretty(&*settings) {
            Ok(json) => match fs::write(&self.config_path, json) {
                Ok(_) => Ok(updated),
                Err(e) => Err(format!("Failed to write config: {}", e)),
            },
            Err(e) => Err(format!("Failed to serialize config: {}", e)),
        }
    }

    pub fn save(&self, new_settings: AppSettings) -> Result<(), String> {
        let mut settings = self.settings.lock().unwrap();
        *settings = new_settings.clone();

        if let Some(parent) = self.config_path.parent() {
            let _ = fs::create_dir_all(parent);
        }

        match serde_json::to_string_pretty(&new_settings) {
            Ok(json) => match fs::write(&self.config_path, json) {
                Ok(_) => Ok(()),
                Err(e) => Err(format!("Failed to write config: {}", e)),
            },
            Err(e) => Err(format!("Failed to serialize config: {}", e)),
        }
    }
}
