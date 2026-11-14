use serde::{Deserialize, Serialize};
use std::collections::HashMap;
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
    #[serde(default)]
    pub mirage_ocr: bool,
    #[serde(default = "default_true")]
    pub pp_ocrv6: bool,
    #[serde(default = "default_true")]
    pub pp_doclayout: bool,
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
    pub text_clean: TextCleanSettings,
}

fn default_device() -> String {
    "cpu".to_string()
}

fn default_ppocr_tier() -> String {
    "small".to_string()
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
            hook_thread_mode: default_auto(),
            hook_delay_ms: default_hook_delay(),
            hook_selected_thread: "".to_string(),
        }
    }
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

fn default_whisper_tier() -> String {
    "base".to_string()
}

fn default_push_to_talk() -> String {
    "push_to_talk".to_string()
}

fn default_llm_api_url() -> String {
    "https://api.openai.com/v1".to_string()
}

fn default_llm_model() -> String {
    "gpt-4o-mini".to_string()
}

fn default_llm_translation_model() -> String {
    "gpt-4o-mini".to_string()
}

fn default_llm_vision_model() -> String {
    "gpt-4o".to_string()
}

fn default_llm_audio_model() -> String {
    "whisper-1".to_string()
}

fn default_llm_tts_model() -> String {
    "tts-1".to_string()
}

fn default_llm_chat_model() -> String {
    "gpt-4o-mini".to_string()
}

fn default_llm_temperature() -> f32 {
    0.3
}

fn default_llm_max_tokens() -> u32 {
    2048
}

fn default_llm_provider_preset() -> String {
    "openai".to_string()
}

fn default_llm_providers() -> HashMap<String, LlmProviderProfile> {
    HashMap::new()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct LlmProviderProfile {
    #[serde(default)]
    pub api_url: String,
    #[serde(default)]
    pub api_key: String,
    #[serde(default)]
    pub model: String,
    #[serde(default)]
    pub translation_model: String,
    #[serde(default)]
    pub vision_model: String,
    #[serde(default)]
    pub audio_model: String,
    #[serde(default)]
    pub tts_model: String,
    #[serde(default)]
    pub chat_model: String,
    #[serde(default = "default_llm_temperature")]
    pub temperature: f32,
    #[serde(default = "default_llm_max_tokens")]
    pub max_tokens: u32,
    #[serde(default)]
    pub system_prompt: String,
}

impl Default for LlmProviderProfile {
    fn default() -> Self {
        Self {
            api_url: String::new(),
            api_key: String::new(),
            model: String::new(),
            translation_model: String::new(),
            vision_model: String::new(),
            audio_model: String::new(),
            tts_model: String::new(),
            chat_model: String::new(),
            temperature: default_llm_temperature(),
            max_tokens: default_llm_max_tokens(),
            system_prompt: String::new(),
        }
    }
}

fn create_active_llm_profile(llm: &LlmSettings) -> LlmProviderProfile {
    LlmProviderProfile {
        api_url: llm.api_url.clone(),
        api_key: llm.api_key.clone(),
        model: llm.model.clone(),
        translation_model: llm.translation_model.clone(),
        vision_model: llm.vision_model.clone(),
        audio_model: llm.audio_model.clone(),
        tts_model: llm.tts_model.clone(),
        chat_model: llm.chat_model.clone(),
        temperature: llm.temperature,
        max_tokens: llm.max_tokens,
        system_prompt: llm.system_prompt.clone(),
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LlmSettings {
    #[serde(default = "default_llm_api_url")]
    pub api_url: String,
    #[serde(default)]
    pub api_key: String,
    #[serde(default = "default_llm_model")]
    pub model: String,
    #[serde(default = "default_llm_translation_model")]
    pub translation_model: String,
    #[serde(default = "default_llm_vision_model")]
    pub vision_model: String,
    #[serde(default = "default_llm_audio_model")]
    pub audio_model: String,
    #[serde(default = "default_llm_tts_model")]
    pub tts_model: String,
    #[serde(default = "default_llm_chat_model")]
    pub chat_model: String,
    #[serde(default = "default_llm_temperature")]
    pub temperature: f32,
    #[serde(default = "default_llm_max_tokens")]
    pub max_tokens: u32,
    #[serde(default)]
    pub system_prompt: String,
    #[serde(default = "default_llm_provider_preset")]
    pub provider_preset: String,
    #[serde(default = "default_llm_providers")]
    pub providers: HashMap<String, LlmProviderProfile>,
}

impl Default for LlmSettings {
    fn default() -> Self {
        Self {
            api_url: default_llm_api_url(),
            api_key: "".to_string(),
            model: default_llm_model(),
            translation_model: default_llm_translation_model(),
            vision_model: default_llm_vision_model(),
            audio_model: default_llm_audio_model(),
            tts_model: default_llm_tts_model(),
            chat_model: default_llm_chat_model(),
            temperature: default_llm_temperature(),
            max_tokens: default_llm_max_tokens(),
            system_prompt: "".to_string(),
            provider_preset: default_llm_provider_preset(),
            providers: default_llm_providers(),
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
    #[serde(default)]
    pub whistle_models_dir: String,
    #[serde(default)]
    pub whistle_model_path: String,
    #[serde(default)]
    pub whistle_dll_path: String,
    #[serde(default = "default_whisper_tier")]
    pub whisper_model_tier: String,
    #[serde(default = "default_device")]
    pub whisper_device: String,
    #[serde(default = "default_push_to_talk")]
    pub speech_trigger_mode: String,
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
            whistle_models_dir: "".to_string(),
            whistle_model_path: "".to_string(),
            whistle_dll_path: "".to_string(),
            whisper_model_tier: default_whisper_tier(),
            whisper_device: "gpu".to_string(),
            speech_trigger_mode: default_push_to_talk(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TtsSettings {
    #[serde(default = "default_tts_provider")]
    pub active_provider: String, // "web_speech", "piper_tts", "pocket_tts", "openai", "custom_http"
    #[serde(default = "default_tts_voice")]
    pub voice: String,
    #[serde(default = "default_tts_speed")]
    pub speed: f32, // 1.0 (zakres 0.5 - 2.0)
    #[serde(default = "default_tts_pitch")]
    pub pitch: f32, // 1.0 (zakres 0.5 - 1.5)
    #[serde(default = "default_tts_volume")]
    pub volume: f32, // 1.0 (zakres 0.0 - 1.0)
    #[serde(default = "default_false")]
    pub auto_read_ocr: bool,
    #[serde(default = "default_false")]
    pub auto_read_translation: bool,
    #[serde(default = "default_false")]
    pub auto_read_clipboard: bool,
    #[serde(default)]
    pub openai_api_key: String,
    #[serde(default = "default_openai_tts_model")]
    pub openai_model: String, // "tts-1", "tts-1-hd"
    #[serde(default = "default_openai_tts_voice")]
    pub openai_voice: String, // "alloy", "echo", "fable", "onyx", "nova", "shimmer"
    #[serde(default)]
    pub custom_endpoint: String,
    #[serde(default)]
    pub custom_model: String,
    #[serde(default = "default_piper_voice")]
    pub piper_voice: String,
    #[serde(default)]
    pub piper_models_dir: String,
    #[serde(default = "default_pocket_tier")]
    pub pocket_tier: String,
    #[serde(default)]
    pub pocket_models_dir: String,
}

fn default_tts_provider() -> String {
    "web_speech".to_string()
}

fn default_tts_voice() -> String {
    "default".to_string()
}

fn default_tts_speed() -> f32 {
    1.0
}

fn default_tts_pitch() -> f32 {
    1.0
}

fn default_tts_volume() -> f32 {
    1.0
}

fn default_openai_tts_model() -> String {
    "tts-1".to_string()
}

fn default_openai_tts_voice() -> String {
    "alloy".to_string()
}

fn default_piper_voice() -> String {
    "pl_PL-gosia-medium".to_string()
}

fn default_pocket_tier() -> String {
    "18.2m".to_string()
}

impl Default for TtsSettings {
    fn default() -> Self {
        Self {
            active_provider: default_tts_provider(),
            voice: default_tts_voice(),
            speed: default_tts_speed(),
            pitch: default_tts_pitch(),
            volume: default_tts_volume(),
            auto_read_ocr: false,
            auto_read_translation: false,
            auto_read_clipboard: false,
            openai_api_key: String::new(),
            openai_model: default_openai_tts_model(),
            openai_voice: default_openai_tts_voice(),
            custom_endpoint: String::new(),
            custom_model: String::new(),
            piper_voice: default_piper_voice(),
            piper_models_dir: String::new(),
            pocket_tier: default_pocket_tier(),
            pocket_models_dir: String::new(),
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
    #[serde(default = "default_theme_preset")]
    pub theme_preset: String,
    #[serde(default)]
    pub light_theme_preset: Option<String>,
    #[serde(default)]
    pub dark_theme_preset: Option<String>,
    #[serde(default)]
    pub light_accent_color: Option<String>,
    #[serde(default)]
    pub dark_accent_color: Option<String>,
    #[serde(default)]
    pub light_bg_color: Option<String>,
    #[serde(default)]
    pub dark_bg_color: Option<String>,
    #[serde(default)]
    pub light_fg_color: Option<String>,
    #[serde(default)]
    pub dark_fg_color: Option<String>,
    #[serde(default)]
    pub light_font_family: Option<String>,
    #[serde(default)]
    pub dark_font_family: Option<String>,
    #[serde(default = "default_accent_color")]
    pub accent_color: String,
    #[serde(default = "default_bg_color")]
    pub bg_color: String,
    #[serde(default = "default_fg_color")]
    pub fg_color: String,
    #[serde(default = "default_font_family")]
    pub font_family: String,
    #[serde(default = "default_ui_font_size")]
    pub ui_font_size: u32,
    #[serde(default = "default_code_font_size")]
    pub code_font_size: u32,
    #[serde(default = "default_reduce_motion")]
    pub reduce_motion: String,
    #[serde(default = "default_false")]
    pub separate_light_dark: bool,
    #[serde(default = "default_font_style")]
    pub ui_font_style: String,
    #[serde(default = "default_content_font")]
    pub content_font: String,
    #[serde(default = "default_font_style")]
    pub content_font_style: String,
    #[serde(default = "default_code_font")]
    pub code_font: String,
    #[serde(default = "default_font_style")]
    pub code_font_style: String,
    #[serde(default = "default_true")]
    pub translucent_sidebar: bool,
    #[serde(default = "default_contrast")]
    pub contrast: u32,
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

fn default_theme_preset() -> String {
    "visiglot".to_string()
}

fn default_accent_color() -> String {
    "#d97757".to_string()
}

fn default_bg_color() -> String {
    "#191918".to_string()
}

fn default_fg_color() -> String {
    "#faf9f5".to_string()
}

fn default_font_family() -> String {
    "system".to_string()
}

fn default_ui_font_size() -> u32 {
    14
}

fn default_code_font_size() -> u32 {
    12
}

fn default_reduce_motion() -> String {
    "system".to_string()
}

fn default_font_style() -> String {
    "normal".to_string()
}

fn default_content_font() -> String {
    "same_as_ui".to_string()
}

fn default_code_font() -> String {
    "system".to_string()
}

fn default_contrast() -> u32 {
    60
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
            theme_preset: "visiglot".to_string(),
            light_theme_preset: None,
            dark_theme_preset: None,
            light_accent_color: None,
            dark_accent_color: None,
            light_bg_color: None,
            dark_bg_color: None,
            light_fg_color: None,
            dark_fg_color: None,
            light_font_family: None,
            dark_font_family: None,
            accent_color: "#d97757".to_string(),
            bg_color: "#191918".to_string(),
            fg_color: "#faf9f5".to_string(),
            font_family: "system".to_string(),
            ui_font_size: 14,
            code_font_size: 12,
            reduce_motion: "system".to_string(),
            separate_light_dark: false,
            ui_font_style: "normal".to_string(),
            content_font: "same_as_ui".to_string(),
            content_font_style: "normal".to_string(),
            code_font: "system".to_string(),
            code_font_style: "normal".to_string(),
            translucent_sidebar: false,
            contrast: 60,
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
    pub llm: LlmSettings,
    #[serde(default)]
    pub subtitles: SubtitleSettings,
    #[serde(default)]
    pub speech: SpeechSettings,
    #[serde(default)]
    pub tts: TtsSettings,
    #[serde(default)]
    pub ui: UiSettings,
    #[serde(default)]
    pub global_models_dir: String,
    #[serde(default)]
    pub disabled_plugins: Vec<String>,
    #[serde(default)]
    pub plugin_configs: std::collections::HashMap<String, serde_json::Value>,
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

        // Automatic sync between legacy translation OpenAI config and new centralized LLM config
        if settings.llm.api_key.is_empty() && !settings.translation.openai_api_key.is_empty() {
            settings.llm.api_key = settings.translation.openai_api_key.clone();
            migrated = true;
        }
        if settings.llm.api_url == "https://api.openai.com/v1"
            && !settings.translation.openai_api_url.is_empty()
            && settings.translation.openai_api_url != "https://api.openai.com/v1"
        {
            settings.llm.api_url = settings.translation.openai_api_url.clone();
            migrated = true;
        }
        if settings.llm.translation_model == "gpt-4o-mini"
            && !settings.translation.openai_model.is_empty()
            && settings.translation.openai_model != "gpt-4o-mini"
        {
            settings.llm.translation_model = settings.translation.openai_model.clone();
            settings.llm.model = settings.translation.openai_model.clone();
            migrated = true;
        }

        // Ensure active provider profile is seeded in providers map
        let active_preset = if settings.llm.provider_preset.is_empty() {
            "openai".to_string()
        } else {
            settings.llm.provider_preset.clone()
        };
        if !settings.llm.providers.contains_key(&active_preset) {
            let profile = create_active_llm_profile(&settings.llm);
            settings.llm.providers.insert(active_preset, profile);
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

        // Keep legacy translation.openai_* fields synchronized with llm.*
        if !settings.llm.api_url.is_empty() {
            settings.translation.openai_api_url = settings.llm.api_url.clone();
        }
        settings.translation.openai_api_key = settings.llm.api_key.clone();
        if !settings.llm.translation_model.is_empty() {
            settings.translation.openai_model = settings.llm.translation_model.clone();
        } else if !settings.llm.model.is_empty() {
            settings.translation.openai_model = settings.llm.model.clone();
        }

        // Keep active provider profile synchronized in providers map
        let active_preset = if settings.llm.provider_preset.is_empty() {
            "openai".to_string()
        } else {
            settings.llm.provider_preset.clone()
        };
        let profile = create_active_llm_profile(&settings.llm);
        settings.llm.providers.insert(active_preset, profile);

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
        let mut new_settings = new_settings;

        // Keep legacy translation.openai_* fields synchronized with llm.*
        if !new_settings.llm.api_url.is_empty() {
            new_settings.translation.openai_api_url = new_settings.llm.api_url.clone();
        }
        new_settings.translation.openai_api_key = new_settings.llm.api_key.clone();
        if !new_settings.llm.translation_model.is_empty() {
            new_settings.translation.openai_model = new_settings.llm.translation_model.clone();
        } else if !new_settings.llm.model.is_empty() {
            new_settings.translation.openai_model = new_settings.llm.model.clone();
        }

        // Keep active provider profile synchronized in providers map
        let active_preset = if new_settings.llm.provider_preset.is_empty() {
            "openai".to_string()
        } else {
            new_settings.llm.provider_preset.clone()
        };
        let profile = create_active_llm_profile(&new_settings.llm);
        new_settings.llm.providers.insert(active_preset, profile);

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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_llm_settings_defaults() {
        let llm = LlmSettings::default();
        assert_eq!(llm.api_url, "https://api.openai.com/v1");
        assert_eq!(llm.model, "gpt-4o-mini");
        assert_eq!(llm.translation_model, "gpt-4o-mini");
        assert_eq!(llm.vision_model, "gpt-4o");
        assert_eq!(llm.audio_model, "whisper-1");
        assert_eq!(llm.tts_model, "tts-1");
        assert_eq!(llm.chat_model, "gpt-4o-mini");
        assert_eq!(llm.provider_preset, "openai");
    }

    #[test]
    fn test_app_settings_deserialization_with_missing_llm() {
        // Simulates an older configuration JSON that lacked the "llm" key
        let mut default_settings = AppSettings::default();
        default_settings.translation.openai_api_url = "http://localhost:11434/v1".to_string();
        default_settings.translation.openai_api_key = "test-key-123".to_string();

        let mut json_val = serde_json::to_value(&default_settings).unwrap();
        json_val.as_object_mut().unwrap().remove("llm");
        let json_str = serde_json::to_string(&json_val).unwrap();

        let parsed: AppSettings = serde_json::from_str(&json_str).expect("Should deserialize legacy json with default llm");
        assert_eq!(parsed.llm.api_url, "https://api.openai.com/v1");
        assert_eq!(parsed.translation.openai_api_url, "http://localhost:11434/v1");
        assert_eq!(parsed.translation.openai_api_key, "test-key-123");
    }

    #[test]
    fn test_tts_settings_defaults() {
        let tts = TtsSettings::default();
        assert_eq!(tts.active_provider, "web_speech");
        assert_eq!(tts.voice, "default");
        assert_eq!(tts.speed, 1.0);
        assert_eq!(tts.pitch, 1.0);
        assert_eq!(tts.volume, 1.0);
        assert_eq!(tts.auto_read_ocr, false);
        assert_eq!(tts.auto_read_translation, false);
        assert_eq!(tts.auto_read_clipboard, false);
        assert_eq!(tts.openai_model, "tts-1");
        assert_eq!(tts.openai_voice, "alloy");
        assert_eq!(tts.piper_voice, "pl_PL-gosia-medium");
        assert_eq!(tts.pocket_tier, "18.2m");
    }

    #[test]
    fn test_app_settings_deserialization_with_missing_tts() {
        let default_settings = AppSettings::default();
        let mut json_val = serde_json::to_value(&default_settings).unwrap();
        json_val.as_object_mut().unwrap().remove("tts");
        let json_str = serde_json::to_string(&json_val).unwrap();

        let parsed: AppSettings = serde_json::from_str(&json_str).expect("Should deserialize legacy json with default tts");
        assert_eq!(parsed.tts.active_provider, "web_speech");
        assert_eq!(parsed.tts.speed, 1.0);
        assert_eq!(parsed.tts.volume, 1.0);
    }

    #[test]
    fn test_settings_manager_syncs_llm_and_translation() {
        let temp_dir = std::env::temp_dir().join(format!("visiglot_test_cfg_{}", uuid::Uuid::new_v4()));
        let manager = SettingsManager::new(temp_dir.clone());

        let mut cfg = manager.get();
        cfg.llm.api_url = "http://127.0.0.1:1234/v1".to_string();
        cfg.llm.api_key = "lm-studio-key".to_string();
        cfg.llm.translation_model = "qwen2.5".to_string();

        manager.save(cfg).unwrap();

        let loaded = manager.get();
        assert_eq!(loaded.llm.api_url, "http://127.0.0.1:1234/v1");
        assert_eq!(loaded.translation.openai_api_url, "http://127.0.0.1:1234/v1");
        assert_eq!(loaded.translation.openai_api_key, "lm-studio-key");
        assert_eq!(loaded.translation.openai_model, "qwen2.5");

        let _ = fs::remove_dir_all(temp_dir);
    }

    #[test]
    fn test_settings_manager_persists_llm_provider_profiles() {
        let temp_dir = std::env::temp_dir().join(format!("visiglot_test_cfg_profiles_{}", uuid::Uuid::new_v4()));
        let manager = SettingsManager::new(temp_dir.clone());

        let mut cfg = manager.get();
        // Configure custom key on openai preset
        cfg.llm.provider_preset = "openai".to_string();
        cfg.llm.api_key = "sk-custom-openai-key".to_string();
        cfg.llm.model = "gpt-4o".to_string();
        manager.save(cfg).unwrap();

        // Switch preset to ollama with its own settings
        let mut cfg = manager.get();
        assert_eq!(cfg.llm.providers.get("openai").unwrap().api_key, "sk-custom-openai-key");
        assert_eq!(cfg.llm.providers.get("openai").unwrap().model, "gpt-4o");

        cfg.llm.provider_preset = "ollama".to_string();
        cfg.llm.api_url = "http://localhost:11434/v1".to_string();
        cfg.llm.api_key = "".to_string();
        cfg.llm.model = "llama3.2".to_string();
        cfg.llm.temperature = 0.8;
        manager.save(cfg).unwrap();

        let loaded = manager.get();
        assert_eq!(loaded.llm.provider_preset, "ollama");
        assert_eq!(loaded.llm.model, "llama3.2");
        assert_eq!(loaded.llm.temperature, 0.8);

        // Verify both provider profiles were independently preserved
        let openai_profile = loaded.llm.providers.get("openai").expect("openai profile exists");
        assert_eq!(openai_profile.api_key, "sk-custom-openai-key");
        assert_eq!(openai_profile.model, "gpt-4o");

        let ollama_profile = loaded.llm.providers.get("ollama").expect("ollama profile exists");
        assert_eq!(ollama_profile.api_url, "http://localhost:11434/v1");
        assert_eq!(ollama_profile.model, "llama3.2");
        assert_eq!(ollama_profile.temperature, 0.8);

        let _ = fs::remove_dir_all(temp_dir);
    }
}
