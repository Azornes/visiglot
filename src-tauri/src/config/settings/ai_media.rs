use serde::{Deserialize, Serialize};
use std::collections::HashMap;

use super::{default_device, default_false, default_true};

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

pub(super) fn create_active_llm_profile(llm: &LlmSettings) -> LlmProviderProfile {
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

fn default_mic_id() -> String {
    "default".to_string()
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

fn default_word_correction_threshold() -> f32 {
    0.45
}

fn default_vad_backend() -> String {
    "auto".to_string()
}

fn default_local_asr_model() -> String {
    "cohere-transcribe-03-2026".to_string()
}

fn default_local_asr_device() -> String {
    "auto".to_string()
}

fn default_hold_threshold_ms() -> u32 {
    350
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpeechSettings {
    pub active_provider: String, // "ChromeWebSpeech", "GroqWhisper", "EdgeSpeech", "OpenAIWhisper", "CustomWhisper", "WebSpeech", "local_gguf"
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
    pub speech_trigger_mode: String, // "push_to_talk", "toggle", "hold_or_toggle", "vad"
    #[serde(default = "default_true")]
    pub native_capture_enabled: bool,
    #[serde(default = "default_vad_backend")]
    pub vad_backend: String, // "auto", "silero", "earshot"
    #[serde(default = "default_true")]
    pub restore_clipboard_after_paste: bool,
    #[serde(default)]
    pub mute_while_recording: bool,
    #[serde(default)]
    pub custom_words: Vec<String>,
    #[serde(default = "default_word_correction_threshold")]
    pub word_correction_threshold: f32,
    #[serde(default = "default_true")]
    pub filler_word_removal_enabled: bool,
    #[serde(default = "default_true")]
    pub collapse_stutters_enabled: bool,
    #[serde(default = "default_local_asr_model")]
    pub local_asr_model: String,
    #[serde(default = "default_local_asr_device")]
    pub local_asr_device: String, // "auto", "gpu", "cpu"
    #[serde(default)]
    pub local_asr_models_dir: String,
    #[serde(default = "default_hold_threshold_ms")]
    pub hold_threshold_ms: u32,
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
            native_capture_enabled: true,
            vad_backend: default_vad_backend(),
            restore_clipboard_after_paste: true,
            mute_while_recording: false,
            custom_words: Vec::new(),
            word_correction_threshold: default_word_correction_threshold(),
            filler_word_removal_enabled: true,
            collapse_stutters_enabled: true,
            local_asr_model: default_local_asr_model(),
            local_asr_device: default_local_asr_device(),
            local_asr_models_dir: String::new(),
            hold_threshold_ms: default_hold_threshold_ms(),
        }
    }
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

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TtsSettings {
    #[serde(default = "default_tts_provider")]
    pub active_provider: String, // "web_speech", "piper_tts", "pocket_tts", "openai", "custom_http"
    #[serde(default = "default_tts_voice")]
    pub voice: String,
    #[serde(default = "default_tts_speed")]
    pub speed: f32, // 1.0 (range 0.5 - 2.0)
    #[serde(default = "default_tts_pitch")]
    pub pitch: f32, // 1.0 (range 0.5 - 1.5)
    #[serde(default = "default_tts_volume")]
    pub volume: f32, // 1.0 (range 0.0 - 1.0)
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
