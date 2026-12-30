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

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct SubtitleCleanupRule {
    pub id: String,
    pub kind: String,
    pub pattern: String,
    #[serde(default)]
    pub series_key: Option<String>,
    #[serde(default)]
    pub author_key: Option<String>,
    #[serde(default = "default_one_u32")]
    pub hits: u32,
    #[serde(default)]
    pub ignored: bool,
    #[serde(default)]
    pub updated_at: u64,
}

fn default_one_u32() -> u32 {
    1
}

fn default_dub_export_max_speedup() -> Option<f32> {
    Some(1.35)
}

fn default_dub_export_target_lufs() -> f32 {
    -16.0
}

fn default_dub_export_clip_fade_ms() -> u32 {
    15
}

fn default_dub_export_audio_mix_mode() -> String {
    "duck".to_string()
}

fn default_dub_export_original_volume() -> f32 {
    0.75
}

fn default_dub_export_duck_attenuation_pct() -> f32 {
    75.0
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
    #[serde(default = "default_true")]
    pub smart_cleanup_enabled: bool,
    #[serde(default)]
    pub learned_cleanup_rules: Vec<SubtitleCleanupRule>,
    #[serde(default = "default_true")]
    pub dub_export_smart_placement: bool,
    #[serde(default = "default_true")]
    pub dub_export_allow_tail_overlap: bool,
    #[serde(default = "default_dub_export_max_speedup")]
    pub dub_export_max_speedup: Option<f32>,
    #[serde(default = "default_true")]
    pub dub_export_normalize_loudness: bool,
    #[serde(default = "default_dub_export_target_lufs")]
    pub dub_export_target_lufs: f32,
    #[serde(default = "default_true")]
    pub dub_export_normalize_per_clip: bool,
    #[serde(default = "default_dub_export_clip_fade_ms")]
    pub dub_export_clip_fade_ms: u32,
    #[serde(default = "default_dub_export_audio_mix_mode")]
    pub dub_export_audio_mix_mode: String,
    #[serde(default = "default_dub_export_original_volume")]
    pub dub_export_original_volume: f32,
    #[serde(default = "default_dub_export_duck_attenuation_pct")]
    pub dub_export_duck_attenuation_pct: f32,
    #[serde(default = "default_true")]
    pub dub_export_preserve_surround: bool,
    #[serde(default = "default_false")]
    pub dubbing_three_stage_translation: bool,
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
            smart_cleanup_enabled: true,
            learned_cleanup_rules: Vec::new(),
            dub_export_smart_placement: true,
            dub_export_allow_tail_overlap: true,
            dub_export_max_speedup: default_dub_export_max_speedup(),
            dub_export_normalize_loudness: true,
            dub_export_target_lufs: default_dub_export_target_lufs(),
            dub_export_normalize_per_clip: true,
            dub_export_clip_fade_ms: default_dub_export_clip_fade_ms(),
            dub_export_audio_mix_mode: default_dub_export_audio_mix_mode(),
            dub_export_original_volume: default_dub_export_original_volume(),
            dub_export_duck_attenuation_pct: default_dub_export_duck_attenuation_pct(),
            dub_export_preserve_surround: true,
            dubbing_three_stage_translation: false,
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
    0.18
}

fn default_audio_feedback_volume() -> f32 {
    1.0
}

fn default_vad_backend() -> String {
    "auto".to_string()
}

fn default_local_asr_device() -> String {
    "auto".to_string()
}

fn default_hold_threshold_ms() -> u32 {
    350
}

fn default_aligner_backend() -> String {
    "qwen3-forced-aligner".to_string()
}

fn default_whisper_compute_type() -> String {
    "auto".to_string()
}

fn default_transcription_mode() -> String {
    "verbatim".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpeechSettings {
    pub active_provider: String, // "ChromeWebSpeech", "GroqWhisper", "EdgeSpeech", "OpenAIWhisper", "CustomWhisper", "WebSpeech", "whisper", "parakeet", "cohere-transcribe", "canary", "nemotron-asr", "voxtral", "qwen3-asr", "crisperwhisper"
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
    #[serde(default = "default_false")]
    pub airpods_mode: bool,
    #[serde(default = "default_false")]
    pub translate_to_english: bool,
    #[serde(default)]
    pub custom_words: Vec<String>,
    #[serde(default = "default_word_correction_threshold")]
    pub word_correction_threshold: f32,
    #[serde(default = "default_true")]
    pub filler_word_removal_enabled: bool,
    #[serde(default)]
    pub custom_filler_words: Option<Vec<String>>,
    #[serde(default = "default_true")]
    pub collapse_stutters_enabled: bool,
    #[serde(default = "default_local_asr_device")]
    pub local_asr_device: String, // "auto", "gpu", "cpu"
    #[serde(default)]
    pub local_asr_models_dir: String,
    #[serde(default = "default_hold_threshold_ms")]
    pub hold_threshold_ms: u32,
    #[serde(default)]
    pub extra_recording_buffer_ms: u64,
    #[serde(default)]
    pub runtime_model: String,
    #[serde(default = "default_aligner_backend")]
    pub aligner_backend: String,
    #[serde(default = "default_true")]
    pub use_gpu: bool,
    #[serde(default)]
    pub gpu_device: Option<i32>,
    #[serde(default = "default_true")]
    pub auto_release_models: bool,
    #[serde(default = "default_whisper_compute_type")]
    pub whisper_compute_type: String,
    #[serde(default = "default_true")]
    pub whisper_vad_filter: bool,
    #[serde(default = "default_transcription_mode")]
    pub transcription_mode: String,
    #[serde(default)]
    pub forced_aligner_language: String,
    #[serde(default = "default_crisper_whisper_mode")]
    pub crisper_whisper_mode: String,
    #[serde(default)]
    pub whisper_initial_prompt: String,
    #[serde(default = "default_true")]
    pub whisper_neighbor_matching: bool,
    #[serde(default = "default_false")]
    pub always_on_microphone: bool,
    #[serde(default = "default_true")]
    pub lazy_stream_close: bool,
    #[serde(default)]
    pub microphone_channel: Option<u16>,
    #[serde(default)]
    pub local_asr_device_index: Option<usize>,
    #[serde(default)]
    pub preferred_languages: Vec<String>,
    #[serde(default = "default_false")]
    pub llm_post_process_enabled: bool,
    #[serde(default)]
    pub llm_post_process_prompt: String,
    #[serde(default = "default_paste_method")]
    pub paste_method: String,
    #[serde(default = "default_false")]
    pub auto_submit_after_paste: bool,
    #[serde(default = "default_auto_submit_key")]
    pub auto_submit_key: String, // "enter", "ctrl_enter", "cmd_enter"
    #[serde(default = "default_false")]
    pub append_trailing_space: bool,
    #[serde(default = "default_paste_delay_ms")]
    pub paste_delay_ms: u64,
    #[serde(default)]
    pub paste_delay_after_ms: u64,
    #[serde(default = "default_true")]
    pub long_form_chunking: bool,
    #[serde(default)]
    pub external_paste_script: String,
    #[serde(default = "default_true")]
    pub show_tray_icon: bool,
    #[serde(default = "default_true")]
    pub dictation_overlay_enabled: bool,
    #[serde(default = "default_overlay_position")]
    pub dictation_overlay_position: String,
    #[serde(default = "default_true")]
    pub cancel_dictation_on_escape: bool,
    #[serde(default = "default_model_unload_timeout_secs")]
    pub model_unload_timeout_secs: u64,
    #[serde(default = "default_true")]
    pub save_recordings_history: bool,
    #[serde(default = "default_recording_retention")]
    pub recording_retention: String,
    #[serde(default = "default_chinese_script_mode")]
    pub chinese_script_mode: String,
    #[serde(default = "default_sound_theme")]
    pub sound_theme: String,
    #[serde(default = "default_audio_feedback_volume")]
    pub audio_feedback_volume: f32,
    #[serde(default)]
    pub sound_custom_start_path: String,
    #[serde(default)]
    pub sound_custom_stop_path: String,
}

fn default_crisper_whisper_mode() -> String {
    "verbatim".to_string()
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
            airpods_mode: false,
            translate_to_english: false,
            custom_words: Vec::new(),
            word_correction_threshold: default_word_correction_threshold(),
            filler_word_removal_enabled: true,
            custom_filler_words: None,
            collapse_stutters_enabled: true,
            local_asr_device: default_local_asr_device(),
            local_asr_models_dir: String::new(),
            hold_threshold_ms: default_hold_threshold_ms(),
            extra_recording_buffer_ms: 0,
            runtime_model: String::new(),
            aligner_backend: default_aligner_backend(),
            use_gpu: true,
            gpu_device: None,
            auto_release_models: true,
            whisper_compute_type: default_whisper_compute_type(),
            whisper_vad_filter: true,
            transcription_mode: default_transcription_mode(),
            forced_aligner_language: String::new(),
            crisper_whisper_mode: default_crisper_whisper_mode(),
            whisper_initial_prompt: String::new(),
            whisper_neighbor_matching: true,
            always_on_microphone: false,
            lazy_stream_close: true,
            microphone_channel: None,
            local_asr_device_index: None,
            preferred_languages: Vec::new(),
            llm_post_process_enabled: false,
            llm_post_process_prompt: String::new(),
            paste_method: default_paste_method(),
            auto_submit_after_paste: false,
            auto_submit_key: default_auto_submit_key(),
            append_trailing_space: false,
            paste_delay_ms: default_paste_delay_ms(),
            paste_delay_after_ms: 0,
            long_form_chunking: true,
            external_paste_script: String::new(),
            show_tray_icon: true,
            dictation_overlay_enabled: true,
            dictation_overlay_position: default_overlay_position(),
            cancel_dictation_on_escape: true,
            model_unload_timeout_secs: default_model_unload_timeout_secs(),
            save_recordings_history: true,
            recording_retention: default_recording_retention(),
            chinese_script_mode: default_chinese_script_mode(),
            sound_theme: default_sound_theme(),
            audio_feedback_volume: default_audio_feedback_volume(),
            sound_custom_start_path: String::new(),
            sound_custom_stop_path: String::new(),
        }
    }
}

fn default_paste_method() -> String {
    "ctrl_v".to_string()
}

fn default_auto_submit_key() -> String {
    "enter".to_string()
}

fn default_paste_delay_ms() -> u64 {
    50
}

fn default_overlay_position() -> String {
    "bottom".to_string()
}

fn default_model_unload_timeout_secs() -> u64 {
    300
}

fn default_recording_retention() -> String {
    "30d".to_string()
}

fn default_chinese_script_mode() -> String {
    "auto".to_string()
}

fn default_sound_theme() -> String {
    "builtin".to_string()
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

fn default_gemini_api_url() -> String {
    "https://generativelanguage.googleapis.com".to_string()
}

fn default_gemini_tts_model() -> String {
    "gemini-2.5-flash-preview-tts".to_string()
}

fn default_gemini_tts_voice() -> String {
    "Kore".to_string()
}

fn default_audiocpp_backend() -> String {
    "cuda".to_string()
}

fn default_speaker_similarity_threshold() -> f32 {
    0.55
}

fn default_tts_temperature() -> f32 {
    0.8
}

fn default_tts_top_p() -> f32 {
    0.8
}

fn default_quality_preset() -> String {
    "balanced".to_string()
}

fn default_remote_generation_concurrency() -> u32 {
    3
}

fn default_dots_num_steps() -> u32 {
    4
}

fn default_dots_guidance_scale() -> f32 {
    1.2
}

fn default_dots_speaker_scale() -> f32 {
    1.0
}

fn default_dots_ode_method() -> String {
    "euler".to_string()
}

fn default_dots_template_name() -> String {
    "tts".to_string()
}

fn default_fish_api_url() -> String {
    "http://127.0.0.1:8080".to_string()
}

fn default_fish_latency() -> String {
    "normal".to_string()
}

fn default_fish_chunk_length() -> u32 {
    300
}

fn default_fish_max_new_tokens() -> u32 {
    1024
}

fn default_fish_repetition_penalty() -> f32 {
    1.1
}

fn default_voxcpm_cfg_value() -> f32 {
    2.0
}

fn default_voxcpm_inference_timesteps() -> u32 {
    10
}

fn default_voxcpm_cloning_mode() -> String {
    "continuation".to_string()
}

fn default_audiocpp_top_k() -> u32 {
    30
}

fn default_audiocpp_max_loaded_models() -> u32 {
    2
}

fn default_audiocpp_idle_unload_sec() -> u32 {
    300
}

fn default_audiocpp_restart_every_n() -> u32 {
    75
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
pub struct FishReferenceSample {
    #[serde(default)]
    pub audio_path: String,
    #[serde(default)]
    pub prompt_text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
pub struct ModelProfile {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub backend: String,
    #[serde(default)]
    pub model: String,
    #[serde(default)]
    pub voice: String,
    #[serde(default)]
    pub quality_preset: String,
    #[serde(default)]
    pub reference_audio_path: String,
    #[serde(default)]
    pub reference_text: String,
    #[serde(default)]
    pub style_prompt: String,
    #[serde(default)]
    pub temperature: Option<f32>,
    #[serde(default)]
    pub top_p: Option<f32>,
    #[serde(default)]
    pub top_k: Option<u32>,
    #[serde(default)]
    pub seed: Option<u64>,
    #[serde(default)]
    pub extra_settings: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
pub struct PronunciationRule {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub term: String,
    #[serde(default)]
    pub spoken: String,
    #[serde(default, alias = "isRegex")]
    pub is_regex: bool,
    #[serde(default, alias = "caseSensitive")]
    pub case_sensitive: bool,
    #[serde(default = "default_true")]
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct VoiceProfile {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub provider: String,
    #[serde(default)]
    pub voice_name: String,
    #[serde(default)]
    pub model: String,
    #[serde(default)]
    pub reference_audio_path: String,
    #[serde(default)]
    pub reference_text: String,
    #[serde(default)]
    pub style_prompt: String,
    #[serde(default)]
    pub accent: String,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub speed: Option<f32>,
    #[serde(default)]
    pub temperature: Option<f32>,
    #[serde(default)]
    pub seed: Option<u64>,
    #[serde(default)]
    pub consent_holder: String,
    #[serde(default)]
    pub consent_granted_at: String,
    #[serde(default)]
    pub consent_notes: String,
    #[serde(default)]
    pub is_ai_generated: bool,
    #[serde(default)]
    pub lora_path: String,
    #[serde(default)]
    pub lora_scale: Option<f32>,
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
    #[serde(default)]
    pub model: String,
    #[serde(default = "default_gemini_api_url")]
    pub gemini_api_url: String,
    #[serde(default)]
    pub gemini_api_key: String,
    #[serde(default = "default_gemini_tts_model")]
    pub gemini_model: String,
    #[serde(default = "default_gemini_tts_voice")]
    pub gemini_voice: String,
    #[serde(default = "default_true")]
    pub use_gpu: bool,
    #[serde(default)]
    pub gpu_device: Option<i32>,
    #[serde(default = "default_audiocpp_backend")]
    pub audiocpp_backend: String,
    #[serde(default = "default_audiocpp_max_loaded_models")]
    pub audiocpp_max_loaded_models: u32,
    #[serde(default = "default_audiocpp_idle_unload_sec")]
    pub audiocpp_idle_unload_sec: u32,
    #[serde(default = "default_audiocpp_restart_every_n")]
    pub audiocpp_restart_every_n: u32,
    #[serde(default = "default_true")]
    pub prefer_audiocpp: bool,
    #[serde(default)]
    pub cpu_expert_layers: u32,
    #[serde(default = "default_true")]
    pub auto_release_models: bool,
    #[serde(default)]
    pub reference_audio_path: String,
    #[serde(default)]
    pub reference_text: String,
    #[serde(default)]
    pub style_prompt: String,
    #[serde(default)]
    pub style: String,
    #[serde(default)]
    pub pace: String,
    #[serde(default)]
    pub accent: String,
    #[serde(default = "default_false")]
    pub verify_with_whisper: bool,
    #[serde(default = "default_false")]
    pub verify_speaker_similarity: bool,
    #[serde(default = "default_speaker_similarity_threshold")]
    pub speaker_similarity_threshold: f32,
    #[serde(default)]
    pub seed: Option<u64>,
    #[serde(default = "default_tts_temperature")]
    pub temperature: f32,
    #[serde(default = "default_tts_top_p")]
    pub top_p: f32,
    #[serde(default)]
    pub voice_profiles: Vec<VoiceProfile>,
    #[serde(default)]
    pub model_profiles: Vec<ModelProfile>,
    #[serde(default)]
    pub pronunciation_rules: Vec<PronunciationRule>,
    #[serde(default = "default_quality_preset")]
    pub quality_preset: String,
    #[serde(default)]
    pub gemini_language_code: String,
    #[serde(default = "default_audiocpp_top_k")]
    pub top_k: u32,
    #[serde(default = "default_dots_num_steps")]
    pub dots_num_steps: u32,
    #[serde(default = "default_dots_guidance_scale")]
    pub dots_guidance_scale: f32,
    #[serde(default = "default_dots_speaker_scale")]
    pub dots_speaker_scale: f32,
    #[serde(default = "default_dots_ode_method")]
    pub dots_ode_method: String,
    #[serde(default = "default_dots_template_name")]
    pub dots_template_name: String,
    #[serde(default)]
    pub dots_language: String,
    #[serde(default = "default_true")]
    pub dots_normalize_text: bool,
    #[serde(default = "default_true")]
    pub fish_use_local: bool,
    #[serde(default = "default_fish_api_url")]
    pub fish_api_url: String,
    #[serde(default)]
    pub fish_reference_id: String,
    #[serde(default = "default_fish_latency")]
    pub fish_latency: String,
    #[serde(default = "default_fish_chunk_length")]
    pub fish_chunk_length: u32,
    #[serde(default = "default_fish_max_new_tokens")]
    pub fish_max_new_tokens: u32,
    #[serde(default = "default_fish_repetition_penalty")]
    pub fish_repetition_penalty: f32,
    #[serde(default)]
    pub fish_use_memory_cache: bool,
    #[serde(default)]
    pub fish_extra_references: Vec<FishReferenceSample>,
    #[serde(default = "default_voxcpm_cfg_value")]
    pub voxcpm_cfg_value: f32,
    #[serde(default = "default_voxcpm_inference_timesteps")]
    pub voxcpm_inference_timesteps: u32,
    #[serde(default)]
    pub voxcpm_denoise: bool,
    #[serde(default = "default_true")]
    pub voxcpm_retry_badcase: bool,
    #[serde(default = "default_true")]
    pub voxcpm_normalize_text: bool,
    #[serde(default = "default_voxcpm_cloning_mode")]
    pub voxcpm_cloning_mode: String,
    #[serde(default = "default_false")]
    pub use_torch_compile: bool,
    #[serde(default = "default_true")]
    pub auto_repair_audio: bool,
    #[serde(default = "default_false")]
    pub trim_audio_silence: bool,
    #[serde(default = "default_true")]
    pub defer_postprocess: bool,
    #[serde(default = "default_remote_generation_concurrency")]
    pub remote_generation_concurrency: u32,
    #[serde(default)]
    pub lora_path: String,
    #[serde(default)]
    pub lora_scale: Option<f32>,
    /// Per-agent MCP voice bindings (`agentId` -> `VoiceProfile.id`).
    #[serde(default)]
    pub agent_voice_bindings: std::collections::BTreeMap<String, String>,
    /// Optional strictly isolated external VC post-conversion CLI (e.g. RVC/Applio/Seed-VC).
    /// Runs in a separate process without linking copyleft code into Visiglot.
    #[serde(default)]
    pub vc_post_enabled: bool,
    #[serde(default)]
    pub vc_post_command: String,
    #[serde(default)]
    pub vc_post_license_ack: bool,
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
            model: String::new(),
            gemini_api_url: default_gemini_api_url(),
            gemini_api_key: String::new(),
            gemini_model: default_gemini_tts_model(),
            gemini_voice: default_gemini_tts_voice(),
            use_gpu: true,
            gpu_device: None,
            audiocpp_backend: default_audiocpp_backend(),
            audiocpp_max_loaded_models: default_audiocpp_max_loaded_models(),
            audiocpp_idle_unload_sec: default_audiocpp_idle_unload_sec(),
            audiocpp_restart_every_n: default_audiocpp_restart_every_n(),
            prefer_audiocpp: true,
            cpu_expert_layers: 0,
            auto_release_models: true,
            reference_audio_path: String::new(),
            reference_text: String::new(),
            style_prompt: String::new(),
            style: String::new(),
            pace: String::new(),
            accent: String::new(),
            verify_with_whisper: false,
            verify_speaker_similarity: false,
            speaker_similarity_threshold: default_speaker_similarity_threshold(),
            seed: None,
            temperature: default_tts_temperature(),
            top_p: default_tts_top_p(),
            voice_profiles: Vec::new(),
            model_profiles: Vec::new(),
            pronunciation_rules: Vec::new(),
            quality_preset: default_quality_preset(),
            gemini_language_code: String::new(),
            top_k: default_audiocpp_top_k(),
            dots_num_steps: default_dots_num_steps(),
            dots_guidance_scale: default_dots_guidance_scale(),
            dots_speaker_scale: default_dots_speaker_scale(),
            dots_ode_method: default_dots_ode_method(),
            dots_template_name: default_dots_template_name(),
            dots_language: String::new(),
            dots_normalize_text: true,
            fish_use_local: true,
            fish_api_url: default_fish_api_url(),
            fish_reference_id: String::new(),
            fish_latency: default_fish_latency(),
            fish_chunk_length: default_fish_chunk_length(),
            fish_max_new_tokens: default_fish_max_new_tokens(),
            fish_repetition_penalty: default_fish_repetition_penalty(),
            fish_use_memory_cache: false,
            fish_extra_references: Vec::new(),
            voxcpm_cfg_value: default_voxcpm_cfg_value(),
            voxcpm_inference_timesteps: default_voxcpm_inference_timesteps(),
            voxcpm_denoise: false,
            voxcpm_retry_badcase: true,
            voxcpm_normalize_text: true,
            voxcpm_cloning_mode: default_voxcpm_cloning_mode(),
            use_torch_compile: false,
            auto_repair_audio: true,
            trim_audio_silence: false,
            defer_postprocess: true,
            remote_generation_concurrency: default_remote_generation_concurrency(),
            lora_path: String::new(),
            lora_scale: None,
            agent_voice_bindings: std::collections::BTreeMap::new(),
            vc_post_enabled: false,
            vc_post_command: String::new(),
            vc_post_license_ack: false,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::SubtitleSettings;

    #[test]
    fn subtitle_settings_deserializes_dub_export_defaults_and_null_speedup() {
        let legacy_json = r#"{
            "default_chunk_size": 50,
            "auto_save_interval_mins": 5,
            "prompt_profile": "general",
            "custom_prompt": "",
            "merge_dual_subs": false,
            "secondary_on_top": false,
            "secondary_scale": 80,
            "secondary_alpha": 50,
            "line_char_limit": 35
        }"#;
        let legacy: SubtitleSettings = serde_json::from_str(legacy_json).unwrap();
        assert!(legacy.dub_export_smart_placement);
        assert!(legacy.dub_export_allow_tail_overlap);
        assert_eq!(legacy.dub_export_max_speedup, Some(1.35));
        assert_eq!(legacy.dub_export_audio_mix_mode, "duck");

        let unlimited_json = r#"{
            "default_chunk_size": 50,
            "auto_save_interval_mins": 5,
            "prompt_profile": "general",
            "custom_prompt": "",
            "merge_dual_subs": false,
            "secondary_on_top": false,
            "secondary_scale": 80,
            "secondary_alpha": 50,
            "line_char_limit": 35,
            "dub_export_max_speedup": null,
            "dub_export_duck_attenuation_pct": 90.0
        }"#;
        let unlimited: SubtitleSettings = serde_json::from_str(unlimited_json).unwrap();
        assert_eq!(unlimited.dub_export_max_speedup, None);
        assert!((unlimited.dub_export_duck_attenuation_pct - 90.0).abs() < f32::EPSILON);
    }
}
