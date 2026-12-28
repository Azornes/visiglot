use serde::{Deserialize, Serialize};

use super::{default_device, default_false, default_true};

fn default_active_ocr_engine() -> String {
    if cfg!(windows) {
        "windows_ocr".to_string()
    } else {
        "rapid_ocr".to_string()
    }
}

fn default_multi_ocr_engines() -> Vec<String> {
    if cfg!(windows) {
        vec![
            "windows_ocr".to_string(),
            "google_free".to_string(),
            "rapid_ocr".to_string(),
        ]
    } else {
        vec![
            "rapid_ocr".to_string(),
            "google_free".to_string(),
            "tesseract".to_string(),
        ]
    }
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

fn default_ppocr_tier() -> String {
    "small".to_string()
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
    #[serde(default)]
    pub mirage_ocr: bool,
    #[serde(default = "default_true")]
    pub pp_ocrv6: bool,
    #[serde(default = "default_true")]
    pub pp_doclayout: bool,
    #[serde(default)]
    pub one_ocr: bool,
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
    pub mirage_model_path: String,
    #[serde(default)]
    pub mirage_dll_path: String,
    #[serde(default)]
    pub pp_ocrv6_models_dir: String,
    #[serde(default)]
    pub rapid_ocr_models_dir: String,
    #[serde(default = "default_ppocr_tier")]
    pub pp_ocrv6_tier: String,
    #[serde(default = "default_device")]
    pub pp_ocrv6_device: String,
    #[serde(default = "default_device")]
    pub rapid_ocr_device: String,
    #[serde(default = "default_device")]
    pub pp_doclayout_device: String,
    #[serde(default)]
    pub pp_doclayout_model_path: String,
    #[serde(default)]
    pub one_ocr_models_dir: String,
    #[serde(default)]
    pub one_ocr_dll_path: String,
    #[serde(default)]
    pub one_ocr_model_path: String,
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
            mirage_ocr: true,
            pp_ocrv6: true,
            pp_doclayout: true,
            one_ocr: false,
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
            mirage_model_path: "".to_string(),
            mirage_dll_path: "".to_string(),
            pp_ocrv6_models_dir: "".to_string(),
            rapid_ocr_models_dir: "".to_string(),
            pp_ocrv6_tier: "small".to_string(),
            pp_ocrv6_device: "cpu".to_string(),
            rapid_ocr_device: "cpu".to_string(),
            pp_doclayout_device: "cpu".to_string(),
            pp_doclayout_model_path: "".to_string(),
            one_ocr_models_dir: "".to_string(),
            one_ocr_dll_path: "".to_string(),
            one_ocr_model_path: "".to_string(),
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

fn default_clipboard_reaction_mode() -> String {
    "auto".to_string()
}

fn default_clipboard_clean_rule() -> String {
    "join_broken_lines".to_string()
}

fn default_manual() -> String {
    "manual".to_string()
}

fn default_glossary() -> String {
    "none".to_string()
}

fn default_auto() -> String {
    "auto".to_string()
}

fn default_hook_delay() -> u32 {
    100
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GlossaryEntry {
    pub id: String,
    pub source: String,
    pub target: String,
    #[serde(default)]
    pub source_lang: String,
    #[serde(default)]
    pub target_lang: String,
    #[serde(default)]
    pub case_sensitive: bool,
    #[serde(default)]
    pub is_regex: bool,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub notes: String,
}

fn default_cleanup_stage() -> String {
    "pre".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TextCleanupRule {
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default = "default_cleanup_stage")]
    pub stage: String,
    pub pattern: String,
    #[serde(default)]
    pub replacement: String,
    #[serde(default)]
    pub is_regex: bool,
    #[serde(default)]
    pub case_sensitive: bool,
    #[serde(default = "default_true")]
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranslationSettings {
    pub active_provider: String, // Active translation provider ID (e.g. "GoogleFree", "DeepL", or dynamic ID)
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
    #[serde(default)]
    pub grok_profile_dir: String,
    pub edge_gpt_cookies_path: String,
    #[serde(default)]
    pub opus_models_dir: String,
    #[serde(default = "default_device")]
    pub opus_device: String,
    #[serde(default = "default_clipboard_reaction_mode")]
    pub clipboard_reaction_mode: String,
    #[serde(default = "default_clipboard_clean_rule")]
    pub clipboard_clean_rule: String,
    #[serde(default = "default_false")]
    pub clipboard_ignore_code: bool,
    #[serde(default = "default_true")]
    pub clipboard_dedup: bool,
    #[serde(default = "default_manual")]
    pub text_translation_mode: String,
    #[serde(default = "default_glossary")]
    pub text_active_glossary: String,
    #[serde(default)]
    pub glossary_enabled: bool,
    #[serde(default)]
    pub glossary_entries: Vec<GlossaryEntry>,
    #[serde(default)]
    pub cleanup_rules_enabled: bool,
    #[serde(default)]
    pub cleanup_rules: Vec<TextCleanupRule>,
    #[serde(default = "default_auto")]
    pub hook_thread_mode: String,
    #[serde(default = "default_hook_delay")]
    pub hook_delay_ms: u32,
    #[serde(default)]
    pub hook_selected_thread: String,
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
            grok_chromedriver_path: "".to_string(),
            grok_browser_type: default_grok_browser_type(),
            grok_port: default_grok_port(),
            grok_web_url: default_grok_web_url(),
            grok_profile_dir: "".to_string(),
            edge_gpt_cookies_path: "".to_string(),
            opus_models_dir: "".to_string(),
            opus_device: "cpu".to_string(),
            clipboard_reaction_mode: default_clipboard_reaction_mode(),
            clipboard_clean_rule: default_clipboard_clean_rule(),
            clipboard_ignore_code: false,
            clipboard_dedup: true,
            text_translation_mode: default_manual(),
            text_active_glossary: default_glossary(),
            glossary_enabled: false,
            glossary_entries: Vec::new(),
            cleanup_rules_enabled: false,
            cleanup_rules: Vec::new(),
            hook_thread_mode: default_auto(),
            hook_delay_ms: default_hook_delay(),
            hook_selected_thread: "".to_string(),
        }
    }
}
