use serde::{Deserialize, Serialize};

use crate::config::settings::PronunciationRule;
use crate::subtitles::models::{DubbingTtsOptions, TtsSpeakerSettings};

pub(crate) const AUDIOBOOK_SCHEMA_VERSION: u32 = 1;
pub(crate) const DEFAULT_MAX_SEGMENT_CHARS: usize = 500;
pub(crate) const DEFAULT_SEGMENT_PAUSE_MS: u32 = 350;
pub(crate) const DEFAULT_CHAPTER_PAUSE_MS: u32 = 1200;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AudiobookMetadata {
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub narrator: String,
    #[serde(default)]
    pub language: String,
    #[serde(default)]
    pub year: String,
    #[serde(default)]
    pub genre: String,
    #[serde(default)]
    pub publisher: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub cover_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudiobookAudioTake {
    pub id: String,
    pub audio_file: String,
    #[serde(default)]
    pub audio_duration: Option<f32>,
    #[serde(default)]
    pub voice_name: Option<String>,
    #[serde(default)]
    pub backend: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub seed: Option<u64>,
    #[serde(default)]
    pub temperature: Option<f32>,
    #[serde(default)]
    pub style_prompt: Option<String>,
    #[serde(default)]
    pub asr_similarity: Option<f32>,
    #[serde(default)]
    pub asr_transcript: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AudiobookCharacterEntry {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub aliases: Vec<String>,
    #[serde(default)]
    pub voice_profile_id: Option<String>,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub default_style_prompt: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AudiobookSeriesRoster {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub updated_at: String,
    #[serde(default)]
    pub characters: Vec<AudiobookCharacterEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudiobookSegment {
    pub id: String,
    pub index: usize,
    pub text: String,
    #[serde(default)]
    pub spoken_text_override: Option<String>,
    #[serde(default)]
    pub speaker: Option<String>,
    #[serde(default)]
    pub voice_profile_id: Option<String>,
    #[serde(default)]
    pub voice_name: Option<String>,
    #[serde(default)]
    pub reference_audio_path: Option<String>,
    #[serde(default)]
    pub reference_text: Option<String>,
    #[serde(default)]
    pub style_prompt: Option<String>,
    #[serde(default)]
    pub lora_path: Option<String>,
    #[serde(default)]
    pub lora_scale: Option<f32>,
    #[serde(default = "default_segment_pause")]
    pub pause_after_ms: u32,
    #[serde(default)]
    pub audio_file: Option<String>,
    #[serde(default)]
    pub audio_duration: Option<f32>,
    #[serde(default)]
    pub audio_quality: Option<String>,
    #[serde(default)]
    pub audio_quality_issues: Vec<String>,
    #[serde(default)]
    pub audio_peak_db: Option<f32>,
    #[serde(default)]
    pub audio_mean_db: Option<f32>,
    #[serde(default)]
    pub audio_silence_ratio: Option<f32>,
    #[serde(default)]
    pub audio_lufs: Option<f32>,
    #[serde(default)]
    pub audio_true_peak_db: Option<f32>,
    #[serde(default)]
    pub audio_snr_db: Option<f32>,
    #[serde(default)]
    pub audio_crest_db: Option<f32>,
    #[serde(default)]
    pub audio_clipping_ratio: Option<f32>,
    #[serde(default)]
    pub audio_hf_rolloff_ratio: Option<f32>,
    #[serde(default)]
    pub audio_acoustic_score: Option<f32>,
    #[serde(default)]
    pub asr_verification_score: Option<f32>,
    #[serde(default)]
    pub speaker_similarity: Option<f32>,
    #[serde(default)]
    pub asr_transcribed_text: Option<String>,
    #[serde(default = "default_pending_status")]
    pub status: String,
    #[serde(default)]
    pub error: Option<String>,
    #[serde(default)]
    pub generation_fingerprint: Option<String>,
    #[serde(default)]
    pub takes: Vec<AudiobookAudioTake>,
}

fn default_segment_pause() -> u32 {
    DEFAULT_SEGMENT_PAUSE_MS
}

fn default_chapter_pause() -> u32 {
    DEFAULT_CHAPTER_PAUSE_MS
}

fn default_max_segment_chars() -> usize {
    DEFAULT_MAX_SEGMENT_CHARS
}

fn default_true() -> bool {
    true
}

fn default_schema_version() -> u32 {
    AUDIOBOOK_SCHEMA_VERSION
}

fn default_pending_status() -> String {
    "pending".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudiobookChapter {
    pub id: String,
    pub title: String,
    #[serde(default = "default_true")]
    pub included: bool,
    #[serde(default = "default_chapter_pause")]
    pub pause_after_ms: u32,
    #[serde(default)]
    pub voice_profile_id: Option<String>,
    #[serde(default)]
    pub segments: Vec<AudiobookSegment>,
}

fn default_one_u32() -> u32 {
    1
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudiobookProject {
    #[serde(default = "default_schema_version")]
    pub schema_version: u32,
    pub id: String,
    #[serde(default)]
    pub source_file: Option<String>,
    #[serde(default)]
    pub source_format: String,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default)]
    pub metadata: AudiobookMetadata,
    #[serde(default = "default_segment_pause")]
    pub default_pause_ms: u32,
    #[serde(default = "default_chapter_pause")]
    pub chapter_pause_ms: u32,
    #[serde(default = "default_max_segment_chars")]
    pub max_segment_chars: usize,
    #[serde(default = "default_true")]
    pub normalize_polish_text: bool,
    #[serde(default = "default_true")]
    pub clean_text_for_speech: bool,
    #[serde(default)]
    pub trim_audio_silence: bool,
    #[serde(default = "default_one_u32")]
    pub remote_concurrency: u32,
    #[serde(default)]
    pub default_voice_profile_id: Option<String>,
    #[serde(default)]
    pub series_id: Option<String>,
    #[serde(default)]
    pub character_roster: Vec<AudiobookCharacterEntry>,
    #[serde(default)]
    pub pronunciation_rules: Vec<PronunciationRule>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub export_prefs: Option<AudiobookExportPrefs>,
    #[serde(default)]
    pub chapters: Vec<AudiobookChapter>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudiobookExportPrefs {
    #[serde(default = "default_export_format")]
    pub format: String,
    #[serde(default)]
    pub bitrate_kbps: Option<u32>,
    #[serde(default)]
    pub sample_rate: Option<u32>,
    #[serde(default = "default_true")]
    pub mono: bool,
    #[serde(default = "default_true")]
    pub normalize_loudness: bool,
    #[serde(default = "default_target_lufs")]
    pub target_lufs: f32,
    #[serde(default = "default_true")]
    pub include_chapters: bool,
    #[serde(default = "default_true")]
    pub include_cover: bool,
    #[serde(default)]
    pub background_music_path: Option<String>,
    #[serde(default = "default_music_volume")]
    pub music_volume: f32,
    #[serde(default = "default_music_duck_pct")]
    pub music_duck_pct: f32,
    #[serde(default)]
    pub sfx_cues: Vec<AudiobookSfxCue>,
    #[serde(default)]
    pub include_ai_disclosure: bool,
    #[serde(default)]
    pub mastering_preset: String,
}

fn default_export_format() -> String {
    "m4b".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudiobookGenerateAssetRequest {
    pub project_id: String,
    pub kind: String,
    pub prompt: String,
    #[serde(default = "default_asset_duration")]
    pub duration_seconds: f32,
}

fn default_asset_duration() -> f32 {
    5.0
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudiobookGenerateAssetResult {
    pub path: String,
    pub duration_seconds: f32,
    pub model_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudiobookProjectSummary {
    pub id: String,
    pub title: String,
    pub author: String,
    pub source_format: String,
    pub chapter_count: usize,
    pub segment_count: usize,
    pub completed_segments: usize,
    pub total_duration_seconds: f32,
    pub cover_path: Option<String>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AudiobookImportOptions {
    #[serde(default)]
    pub max_segment_chars: Option<usize>,
    #[serde(default)]
    pub default_pause_ms: Option<u32>,
    #[serde(default)]
    pub chapter_pause_ms: Option<u32>,
    #[serde(default)]
    pub title_override: Option<String>,
    #[serde(default)]
    pub author_override: Option<String>,
    #[serde(default)]
    pub language_override: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudiobookGenerateSegmentRequest {
    pub project_id: String,
    pub chapter_id: String,
    pub segment: AudiobookSegment,
    #[serde(default)]
    pub language: Option<String>,
    #[serde(default)]
    pub voice: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub backend: Option<String>,
    #[serde(default = "default_true")]
    pub clean_text_for_speech: bool,
    #[serde(default = "default_true")]
    pub normalize_polish_text: bool,
    #[serde(default)]
    pub trim_audio_silence: bool,
    #[serde(default)]
    pub force_regenerate: bool,
    #[serde(default)]
    pub api_url: Option<String>,
    #[serde(default)]
    pub api_key: Option<String>,
    #[serde(default)]
    pub speaker_settings: Option<TtsSpeakerSettings>,
    #[serde(default)]
    pub tts_options: Option<DubbingTtsOptions>,
    #[serde(default)]
    pub pronunciation_rules: Vec<PronunciationRule>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudiobookGenerationPhaseEvent {
    pub project_id: String,
    pub chapter_id: String,
    pub segment_id: String,
    pub phase: String,
    pub model: String,
    pub voice: Option<String>,
    pub backend: String,
    pub message: String,
    pub progress: Option<f32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model_loaded: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chunk_index: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chunk_total: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudiobookSfxCue {
    pub path: String,
    #[serde(default)]
    pub segment_id: Option<String>,
    #[serde(default)]
    pub start_ms: Option<u64>,
    #[serde(default = "default_sfx_volume")]
    pub volume: f32,
}

fn default_sfx_volume() -> f32 {
    0.6
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudiobookExportRequest {
    pub project: AudiobookProject,
    pub output_path: String,
    pub format: String,
    #[serde(default)]
    pub bitrate_kbps: Option<u32>,
    #[serde(default)]
    pub sample_rate: Option<u32>,
    #[serde(default)]
    pub mono: Option<bool>,
    #[serde(default = "default_true")]
    pub normalize_loudness: bool,
    #[serde(default = "default_target_lufs")]
    pub target_lufs: f32,
    #[serde(default = "default_true")]
    pub include_chapters: bool,
    #[serde(default = "default_true")]
    pub include_cover: bool,
    #[serde(default)]
    pub background_music_path: Option<String>,
    #[serde(default = "default_music_volume")]
    pub music_volume: f32,
    #[serde(default = "default_music_duck_pct")]
    pub music_duck_pct: f32,
    #[serde(default)]
    pub sfx_cues: Vec<AudiobookSfxCue>,
    #[serde(default)]
    pub include_ai_disclosure: bool,
    #[serde(default)]
    pub mastering_preset: String,
}

fn default_music_volume() -> f32 {
    0.18
}

fn default_music_duck_pct() -> f32 {
    60.0
}

fn default_target_lufs() -> f32 {
    -16.0
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudiobookExportProgressEvent {
    pub stage: String,
    pub current: usize,
    pub total: usize,
    pub progress: f32,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudiobookExportResult {
    pub output_path: String,
    pub format: String,
    pub chapter_count: usize,
    pub segment_count: usize,
    pub total_duration_seconds: f32,
    pub file_size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudiobookCacheCleanupResult {
    pub deleted_count: usize,
    pub freed_bytes: u64,
    pub remaining_count: usize,
}
