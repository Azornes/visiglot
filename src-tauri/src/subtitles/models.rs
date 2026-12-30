use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubtitleAlignment {
    pub text: String,
    pub start_time: f32,
    pub end_time: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DubbingGenerationJob {
    #[serde(default)]
    pub job_id: Option<String>,
    #[serde(default)]
    pub queue_fingerprint: Option<String>,
    #[serde(default)]
    pub attempts: u32,
    #[serde(default)]
    pub last_completed_row: Option<usize>,
    pub status: String,
    pub rows: Vec<usize>,
    pub next_offset: usize,
    pub processed: usize,
    pub total: usize,
    pub started_at: String,
    #[serde(default)]
    pub updated_at: String,
    #[serde(default)]
    pub last_error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioTakeEntry {
    pub audio_file: String,
    #[serde(default)]
    pub audio_duration: Option<f32>,
    #[serde(default)]
    pub timing_quality: Option<String>,
    #[serde(default)]
    pub verification_score: Option<f32>,
    #[serde(default)]
    pub transcribed_text: Option<String>,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SubtitleEntry {
    #[serde(default)]
    pub id: String,
    pub index: usize,
    pub start_time: String,
    pub end_time: String,
    pub start_ms: u64,
    pub end_ms: u64,
    pub original_text: String,
    pub translated_text: String,
    pub is_edited: bool,
    pub is_translated: bool,
    pub open_style: String,
    pub close_style: String,
    pub style_name: String,
    #[serde(default)]
    pub speaker: Option<String>,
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
    #[serde(default)]
    pub audio_file: Option<String>,
    #[serde(default)]
    pub batch_audio_file: Option<String>,
    #[serde(default)]
    pub audio_duration: Option<f32>,
    #[serde(default)]
    pub timing_quality: Option<String>,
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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub audio_acoustic_score: Option<f32>,
    #[serde(default)]
    pub dub_status: Option<String>,
    #[serde(default)]
    pub dub_error: Option<String>,
    #[serde(default)]
    pub verification_score: Option<f32>,
    #[serde(default)]
    pub speaker_similarity: Option<f32>,
    #[serde(default)]
    pub transcribed_text: Option<String>,
    #[serde(default)]
    pub alignment: Option<Vec<SubtitleAlignment>>,
    #[serde(default)]
    pub generation_fingerprint: Option<String>,
    #[serde(default)]
    pub generation_manifest: Option<Value>,
}

pub fn subtitle_id_for_index(index: usize) -> String {
    format!("subtitle-{}", index + 1)
}

pub fn normalize_subtitle_ids(entries: &mut [SubtitleEntry]) {
    let mut used = HashSet::with_capacity(entries.len());

    for (position, entry) in entries.iter_mut().enumerate() {
        let original = entry.id.trim().to_string();
        let base = if original.is_empty() {
            subtitle_id_for_index(position)
        } else {
            original
        };
        let mut candidate = base;
        if used.contains(&candidate) {
            let positional_id = subtitle_id_for_index(position);
            candidate = positional_id.clone();
            let mut suffix = 2;
            while used.contains(&candidate) {
                candidate = format!("{positional_id}-{suffix}");
                suffix += 1;
            }
        }
        entry.id = candidate.clone();
        used.insert(candidate);
    }
}

impl SubtitleEntry {
    pub fn new(
        index: usize,
        start_time: String,
        end_time: String,
        start_ms: u64,
        end_ms: u64,
        original_text: String,
    ) -> Self {
        Self {
            id: format!("subtitle-{index}"),
            index,
            start_time,
            end_time,
            start_ms,
            end_ms,
            original_text,
            translated_text: String::new(),
            is_edited: false,
            is_translated: false,
            open_style: String::new(),
            close_style: String::new(),
            style_name: "Default".to_string(),
            speaker: None,
            voice_name: None,
            reference_audio_path: None,
            reference_text: None,
            style_prompt: None,
            lora_path: None,
            lora_scale: None,
            audio_file: None,
            batch_audio_file: None,
            audio_duration: None,
            timing_quality: None,
            audio_quality: None,
            audio_quality_issues: Vec::new(),
            audio_peak_db: None,
            audio_mean_db: None,
            audio_silence_ratio: None,
            audio_lufs: None,
            audio_true_peak_db: None,
            audio_snr_db: None,
            audio_crest_db: None,
            audio_clipping_ratio: None,
            audio_hf_rolloff_ratio: None,
            audio_acoustic_score: None,
            dub_status: None,
            dub_error: None,
            verification_score: None,
            speaker_similarity: None,
            transcribed_text: None,
            alignment: None,
            generation_fingerprint: None,
            generation_manifest: None,
        }
    }

    pub fn display_text(&self, use_translated: bool) -> &str {
        if use_translated && self.is_translated && !self.translated_text.trim().is_empty() {
            &self.translated_text
        } else {
            &self.original_text
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SubtitleProject {
    pub source_file: String,
    pub target_language: String,
    pub chunk_size: usize,
    pub format: String, // "srt", "ass", "ssa", "vtt"
    pub headers: Vec<String>,
    pub entries: Vec<SubtitleEntry>,
    #[serde(default)]
    pub origin_video_file: Option<String>,
    #[serde(default)]
    pub generation_job: Option<DubbingGenerationJob>,
}

impl SubtitleProject {
    pub fn new(source_file: String, format: String, entries: Vec<SubtitleEntry>) -> Self {
        Self {
            source_file,
            target_language: "Polish".to_string(),
            chunk_size: 50,
            format,
            headers: Vec::new(),
            entries,
            origin_video_file: None,
            generation_job: None,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TtsSpeakerSettings {
    pub director_note: Option<String>,
    pub style: Option<String>,
    pub pace: Option<String>,
    pub accent: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DubbingTtsOptions {
    #[serde(default)]
    pub backend: Option<String>,
    #[serde(default)]
    pub target_language: Option<String>,
    #[serde(default)]
    pub model_revision: Option<String>,
    #[serde(default)]
    pub use_translated_text: Option<bool>,
    #[serde(default)]
    pub force_regenerate: Option<bool>,
    #[serde(default)]
    pub seed: Option<i64>,
    #[serde(default)]
    pub temperature: Option<f32>,
    #[serde(default)]
    pub top_p: Option<f32>,
    #[serde(default)]
    pub top_k: Option<usize>,
    #[serde(default)]
    pub num_steps: Option<u32>,
    #[serde(default)]
    pub guidance_scale: Option<f32>,
    #[serde(default)]
    pub speaker_scale: Option<f32>,
    #[serde(default)]
    pub cfg_value: Option<f32>,
    #[serde(default)]
    pub inference_timesteps: Option<u32>,
    #[serde(default)]
    pub reference_audio_path: Option<String>,
    #[serde(default)]
    pub prompt_text: Option<String>,
    #[serde(default)]
    pub style_prompt: Option<String>,
    #[serde(default)]
    pub use_gpu: Option<bool>,
    #[serde(default)]
    pub gpu_device: Option<i32>,
    #[serde(default)]
    pub cpu_expert_layers: Option<u32>,
    #[serde(default)]
    pub audiocpp_backend: Option<String>,
    #[serde(default)]
    pub max_new_tokens: Option<u32>,
    #[serde(default)]
    pub chunk_length: Option<u32>,
    #[serde(default)]
    pub repetition_penalty: Option<f32>,
    #[serde(default)]
    pub denoise: Option<bool>,
    #[serde(default)]
    pub retry_badcase: Option<bool>,
    #[serde(default)]
    pub normalize_text: Option<bool>,
    #[serde(default)]
    pub ode_method: Option<String>,
    #[serde(default)]
    pub template_name: Option<String>,
    #[serde(default)]
    pub reference_id: Option<String>,
    #[serde(default)]
    pub latency: Option<String>,
    #[serde(default)]
    pub use_memory_cache: Option<bool>,
    #[serde(default)]
    pub use_local: Option<bool>,
    #[serde(default)]
    pub prefer_audiocpp: Option<bool>,
    #[serde(default)]
    pub torch_compile: Option<bool>,
    #[serde(default)]
    pub language_code: Option<String>,
    #[serde(default)]
    pub extra_references: Option<Vec<crate::runtime_models::FishReferenceInput>>,
    #[serde(default)]
    pub lora_path: Option<String>,
    #[serde(default)]
    pub lora_scale: Option<f32>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DubbingRequestSettings {
    #[serde(default)]
    pub voice: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub speaker_settings: Option<TtsSpeakerSettings>,
    #[serde(default)]
    pub api_url: Option<String>,
    #[serde(default)]
    pub api_key: Option<String>,
    #[serde(default)]
    pub tts_options: Option<DubbingTtsOptions>,
    #[serde(default)]
    pub clean_text_for_speech: bool,
    #[serde(default)]
    pub normalize_polish_text: bool,
    #[serde(default)]
    pub trim_audio_silence: bool,
    #[serde(default)]
    pub defer_postprocess: bool,
    #[serde(default)]
    pub auto_release_models: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GenerateDubbingRequest {
    pub entry: SubtitleEntry,
    #[serde(flatten)]
    pub settings: DubbingRequestSettings,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchDubbingRequest {
    pub entries: Vec<SubtitleEntry>,
    #[serde(flatten)]
    pub settings: DubbingRequestSettings,
    #[serde(default)]
    pub silence_seconds: Option<f32>,
    #[serde(default)]
    pub min_silence_duration: Option<f32>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DubbingAudioSegmentRange {
    pub start_time: f32,
    pub end_time: f32,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DubExportFilterConfig {
    #[serde(default)]
    pub smart_placement: bool,
    #[serde(default)]
    pub normalize_loudness: bool,
    #[serde(default = "default_export_target_lufs")]
    pub target_lufs: f32,
    #[serde(default)]
    pub max_speedup: Option<f32>,
    #[serde(default)]
    pub normalize_per_clip: bool,
    #[serde(default)]
    pub clip_fade_ms: u32,
    #[serde(default)]
    pub allow_tail_overlap: bool,
}

impl Default for DubExportFilterConfig {
    fn default() -> Self {
        Self {
            smart_placement: false,
            normalize_loudness: false,
            target_lufs: default_export_target_lufs(),
            max_speedup: None,
            normalize_per_clip: false,
            clip_fade_ms: 0,
            allow_tail_overlap: false,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportDubbedAudioRequest {
    pub path: String,
    pub entries: Vec<SubtitleEntry>,
    #[serde(flatten)]
    pub filter: DubExportFilterConfig,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaStreamInfo {
    pub stream_index: usize,
    pub type_index: usize,
    pub codec_type: String,
    pub codec_name: String,
    pub language: String,
    pub title: String,
    pub sample_rate: Option<u32>,
    pub channels: Option<u32>,
    pub channel_layout: Option<String>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub is_default: bool,
    pub is_forced: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaFileProbeResult {
    pub file_path: String,
    pub file_name: String,
    pub container: String,
    pub size_bytes: u64,
    pub duration_seconds: Option<f32>,
    pub streams: Vec<MediaStreamInfo>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportDubbedVideoRequest {
    pub video_path: String,
    pub output_path: String,
    #[serde(default)]
    pub entries: Vec<SubtitleEntry>,
    #[serde(flatten)]
    pub filter: DubExportFilterConfig,
    #[serde(default = "default_audio_mix_mode")]
    pub audio_mix_mode: String,
    #[serde(default = "default_original_audio_volume")]
    pub original_audio_volume: f32,
    #[serde(default)]
    pub dub_audio_path: Option<String>,
    #[serde(default)]
    pub background_audio_path: Option<String>,
    #[serde(default)]
    pub target_original_audio_stream_index: Option<usize>,
    #[serde(default)]
    pub duck_attenuation_percent: Option<f32>,
    #[serde(default)]
    pub kept_stream_indices: Option<Vec<usize>>,
    #[serde(default)]
    pub dub_track_language: Option<String>,
    #[serde(default)]
    pub dub_track_title: Option<String>,
    #[serde(default)]
    pub dub_track_default: Option<bool>,
    #[serde(default)]
    pub default_audio_stream_index: Option<usize>,
    #[serde(default)]
    pub default_subtitle_stream_index: Option<usize>,
    #[serde(default)]
    pub preserve_surround_channels: bool,
}

fn default_export_target_lufs() -> f32 {
    -16.0
}

fn default_audio_mix_mode() -> String {
    "duck".to_string()
}

fn default_original_audio_volume() -> f32 {
    0.85
}

impl Default for ExportDubbedVideoRequest {
    fn default() -> Self {
        Self {
            video_path: String::new(),
            output_path: String::new(),
            entries: Vec::new(),
            filter: DubExportFilterConfig::default(),
            audio_mix_mode: default_audio_mix_mode(),
            original_audio_volume: default_original_audio_volume(),
            dub_audio_path: None,
            background_audio_path: None,
            target_original_audio_stream_index: None,
            duck_attenuation_percent: None,
            kept_stream_indices: None,
            dub_track_language: None,
            dub_track_title: None,
            dub_track_default: None,
            default_audio_stream_index: None,
            default_subtitle_stream_index: None,
            preserve_surround_channels: false,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TtsGenerationPhaseEvent {
    pub phase: String,
    pub model: String,
    pub voice: Option<String>,
    pub backend: String,
    pub row: Option<usize>,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub progress: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub vram_info: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model_loaded: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DubbingProjectDocument {
    pub schema_version: u32,
    pub app: String,
    pub saved_at: String,
    pub project: SubtitleProject,
    #[serde(default)]
    pub settings: Value,
    #[serde(default)]
    pub model_profiles: Value,
    #[serde(default)]
    pub voice_profiles: Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub audio_take_history: Option<HashMap<String, Vec<AudioTakeEntry>>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recast_snapshots: Option<Vec<Value>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DubbingProjectAsset {
    pub kind: String,
    pub label: String,
    pub path: String,
    pub exists: bool,
    pub required: bool,
    pub row: Option<usize>,
    pub profile_id: Option<String>,
    pub setting_key: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DubbingProjectAssetReport {
    pub assets: Vec<DubbingProjectAsset>,
    pub present_count: usize,
    pub missing_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DubbingPackageFile {
    #[serde(default)]
    pub item_index: Option<usize>,
    pub kind: String,
    pub path: String,
    #[serde(default)]
    pub reference: Option<String>,
    #[serde(default)]
    pub size_bytes: u64,
    #[serde(default)]
    pub sha256: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DubbingProjectPackage {
    pub schema_version: u32,
    pub app: String,
    pub created_at: String,
    pub document: DubbingProjectDocument,
    pub files: Vec<DubbingPackageFile>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DubbingPackageImport {
    pub document: DubbingProjectDocument,
    pub extracted_files: Vec<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn subtitle_entry_deserializes_legacy_json_without_dubbing_fields() {
        let legacy = serde_json::json!({
            "index": 1,
            "start_time": "00:00:01,000",
            "end_time": "00:00:03,000",
            "start_ms": 1000,
            "end_ms": 3000,
            "original_text": "Hello",
            "translated_text": "Cześć",
            "is_edited": false,
            "is_translated": true,
            "open_style": "",
            "close_style": "",
            "style_name": "Default"
        });
        let mut entry: SubtitleEntry =
            serde_json::from_value(legacy).expect("legacy deserialization");
        assert!(entry.id.is_empty());
        assert!(entry.audio_quality_issues.is_empty());
        assert!(entry.audio_file.is_none());
        let mut slice = [entry.clone()];
        normalize_subtitle_ids(&mut slice);
        entry = slice.into_iter().next().unwrap();
        assert_eq!(entry.id, "subtitle-1");
    }

    #[test]
    fn normalize_subtitle_ids_deduplicates_collisions() {
        let mut entries = vec![
            SubtitleEntry::new(
                0,
                "00:00:01,000".into(),
                "00:00:02,000".into(),
                1000,
                2000,
                "A".into(),
            ),
            SubtitleEntry::new(
                1,
                "00:00:02,000".into(),
                "00:00:03,000".into(),
                2000,
                3000,
                "B".into(),
            ),
            SubtitleEntry::new(
                2,
                "00:00:03,000".into(),
                "00:00:04,000".into(),
                3000,
                4000,
                "C".into(),
            ),
        ];
        entries[0].id = "subtitle-2".into();
        entries[1].id = "subtitle-2".into();
        entries[2].id = "".into();
        normalize_subtitle_ids(&mut entries);
        assert_eq!(entries[0].id, "subtitle-2");
        assert_eq!(entries[1].id, "subtitle-2-2");
        assert_eq!(entries[2].id, "subtitle-3");
    }

    #[test]
    fn export_dubbed_requests_deserialize_camel_case_and_defaults() {
        let minimal_audio: ExportDubbedAudioRequest = serde_json::from_value(serde_json::json!({
            "path": "out.mp3",
            "entries": []
        }))
        .expect("minimal audio export request");
        assert_eq!(minimal_audio.path, "out.mp3");
        assert!(!minimal_audio.filter.smart_placement);
        assert!(!minimal_audio.filter.normalize_loudness);
        assert!((minimal_audio.filter.target_lufs - (-16.0)).abs() < f32::EPSILON);
        assert_eq!(minimal_audio.filter.max_speedup, None);
        assert!(!minimal_audio.filter.normalize_per_clip);
        assert_eq!(minimal_audio.filter.clip_fade_ms, 0);

        let full_video: ExportDubbedVideoRequest = serde_json::from_value(serde_json::json!({
            "videoPath": "in.mp4",
            "outputPath": "out.mp4",
            "entries": [],
            "smartPlacement": true,
            "normalizeLoudness": true,
            "targetLufs": -14.0,
            "maxSpeedup": 1.35,
            "normalizePerClip": true,
            "clipFadeMs": 25,
            "audioMixMode": "mix",
            "originalAudioVolume": 0.4
        }))
        .expect("full video export request");
        assert_eq!(full_video.video_path, "in.mp4");
        assert_eq!(full_video.output_path, "out.mp4");
        assert!(full_video.filter.smart_placement);
        assert!(full_video.filter.normalize_loudness);
        assert!((full_video.filter.target_lufs - (-14.0)).abs() < f32::EPSILON);
        assert_eq!(full_video.filter.max_speedup, Some(1.35));
        assert!(full_video.filter.normalize_per_clip);
        assert_eq!(full_video.filter.clip_fade_ms, 25);
        assert_eq!(full_video.audio_mix_mode, "mix");
        assert!((full_video.original_audio_volume - 0.4).abs() < f32::EPSILON);
    }
}
