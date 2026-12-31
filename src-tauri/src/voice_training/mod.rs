pub mod dataset;
pub mod qa;
pub mod runtime_profiles;
pub mod showcase;
pub mod trainer;

pub use runtime_profiles::{
    HostRuntimeInfo, RuntimeProfileStatus, TorchRuntimeProfileDescriptor,
};
pub use showcase::{ResolvedVoiceShowcaseSample, VoiceShowcaseManifest};

use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};

pub type VoiceTrainingState = Arc<Mutex<trainer::VoiceTrainingManager>>;

pub fn new_state() -> VoiceTrainingState {
    Arc::new(Mutex::new(trainer::VoiceTrainingManager::default()))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DatasetPrepConfig {
    pub input_dir: String,
    #[serde(default)]
    pub input_paths: Vec<String>,
    pub output_dir: String,
    #[serde(default)]
    pub reference_audio_path: Option<String>,
    #[serde(default = "default_target_model")]
    pub target_model: String,
    #[serde(default = "default_true")]
    pub run_me_separation: bool,
    #[serde(default)]
    pub run_denoise_low_snr: bool,
    #[serde(default = "default_true")]
    pub run_speaker_filter: bool,
    #[serde(default = "default_true")]
    pub run_speaker_subwindow_check: bool,
    #[serde(default = "default_speaker_threshold")]
    pub speaker_similarity_threshold: f32,
    #[serde(default)]
    pub secondary_asr_model: Option<String>,
    #[serde(default = "default_dual_asr_max_wer")]
    pub dual_asr_max_wer: f32,
    #[serde(default = "default_min_clip_sec")]
    pub min_clip_sec: f32,
    #[serde(default = "default_max_clip_sec")]
    pub max_clip_sec: f32,
    #[serde(default = "default_padding_ms")]
    pub padding_ms: u32,
    #[serde(default = "default_val_ratio")]
    pub val_ratio: f32,
    #[serde(default)]
    pub language: Option<String>,
    #[serde(default = "default_asr_model")]
    pub asr_model: String,
    #[serde(default = "default_speaker_model")]
    pub speaker_model: String,
    #[serde(default = "default_strip_brackets")]
    pub strip_bracket_tags: bool,
    #[serde(default)]
    pub commercial_safe_mode: Option<bool>,
}

fn default_target_model() -> String {
    "voxcpm2".to_string()
}

fn default_true() -> bool {
    true
}

fn default_speaker_threshold() -> f32 {
    0.60
}

fn default_dual_asr_max_wer() -> f32 {
    0.15
}

fn default_min_clip_sec() -> f32 {
    3.0
}

fn default_max_clip_sec() -> f32 {
    15.0
}

fn default_padding_ms() -> u32 {
    250
}

fn default_val_ratio() -> f32 {
    0.05
}

fn default_asr_model() -> String {
    "auto".to_string()
}

/// Returns `true` if a language code/label denotes Polish.
pub fn is_polish_language(language: Option<&str>) -> bool {
    let Some(raw) = language.map(str::trim).filter(|s| !s.is_empty()) else {
        return false;
    };
    let lower = raw.to_ascii_lowercase();
    lower == "pl" || lower == "pol" || lower == "polish" || lower.starts_with("pl-") || lower.starts_with("pl_")
}

/// Resolves the best dataset/QA ASR backend. For Polish (`pl`), prefers `whisper` (lower WER on
/// Central/Eastern European languages than `qwen3-asr`) or `parakeet` when installed locally,
/// falling back cleanly to `qwen3-asr` when neither native GGUF model is present.
pub fn resolve_dataset_asr_model(
    requested: &str,
    language: Option<&str>,
    whisper_available: bool,
    parakeet_available: bool,
) -> String {
    let norm = requested.trim().to_ascii_lowercase();
    if !norm.is_empty() && norm != "auto" {
        return requested.trim().to_string();
    }
    if is_polish_language(language) {
        if whisper_available {
            return "whisper".to_string();
        }
        if parakeet_available {
            return "parakeet".to_string();
        }
    }
    "qwen3-asr".to_string()
}

pub(crate) fn resolve_effective_asr_model(
    requested: &str,
    language: Option<&str>,
    settings_manager: Option<&Arc<crate::config::SettingsManager>>,
) -> String {
    let (whisper_ok, parakeet_ok) = settings_manager
        .map(|sm| {
            let s = sm.get();
            let w_ref = s.speech.whisper_model_tier.as_str();
            let w = crate::speech::SpeechManager::resolve_runtime_gguf_for_asr(
                sm,
                crate::runtime_models::AsrBackend::Whisper,
                w_ref,
            )
            .is_ok();
            let p = crate::speech::SpeechManager::resolve_runtime_gguf_for_asr(
                sm,
                crate::runtime_models::AsrBackend::Parakeet,
                "",
            )
            .is_ok();
            (w, p)
        })
        .unwrap_or((false, false));
    resolve_dataset_asr_model(requested, language, whisper_ok, parakeet_ok)
}

pub(crate) fn transcribe_clip_with_asr(
    clip_path: &std::path::Path,
    asr_model: &str,
    language: Option<&str>,
    audiocpp: &crate::audiocpp::AudioCppState,
    settings_manager: Option<&Arc<crate::config::SettingsManager>>,
) -> Result<String, String> {
    let norm = asr_model.trim().to_ascii_lowercase();
    if matches!(norm.as_str(), "whisper" | "parakeet")
        && let Some(sm) = settings_manager
    {
        let backend = if norm == "parakeet" {
            crate::runtime_models::AsrBackend::Parakeet
        } else {
            crate::runtime_models::AsrBackend::Whisper
        };
        let settings = sm.get();
        let model_path = if norm == "whisper" {
            settings.speech.whisper_model_tier.clone()
        } else {
            String::new()
        };
        let req = crate::runtime_models::WhisperVerifyRequest {
            audio_path: clip_path.to_string_lossy().into_owned(),
            expected_text: String::new(),
            neighbor_texts: Vec::new(),
            asr_backend: backend,
            model_path,
            qwen_model_path: None,
            language: language.map(ToOwned::to_owned),
            use_gpu: settings.tts.use_gpu,
            gpu_device: settings.tts.gpu_device,
            transcription_mode: None,
            whisper_compute_type: None,
            whisper_vad_filter: Some(false),
            whisper_initial_prompt: None,
            auto_release_models: false,
            preferred_stt_provider: None,
        };
        let handle = tokio::runtime::Handle::current();
        let res = handle.block_on(crate::speech::SpeechManager::verify_with_runtime_asr(
            sm,
            Some(audiocpp),
            req,
        ))?;
        return Ok(res.transcribed_text);
    }
    let ac_model = if norm == "auto" || norm.is_empty() || norm == "qwen3-asr" {
        // Prefer local Qwen3-ASR 1.7B GGUF when present (substantially better Polish WER than 0.6B).
        let prefer_17b = audiocpp
            .lock()
            .ok()
            .map(|srv| {
                let dirs = srv.effective_search_dirs();
                dirs.iter().any(|d| {
                    let gguf_dir = d.join("Qwen3-ASR-1.7B-GGUF");
                    gguf_dir.is_dir()
                        && std::fs::read_dir(&gguf_dir).ok().is_some_and(|mut it| {
                            it.any(|e| {
                                e.ok().is_some_and(|ent| {
                                    ent.path()
                                        .extension()
                                        .and_then(|x| x.to_str())
                                        .is_some_and(|x| x.eq_ignore_ascii_case("gguf"))
                                })
                            })
                        })
                })
            })
            .unwrap_or(false);
        if prefer_17b {
            "qwen3-asr-1.7b"
        } else {
            "qwen3-asr"
        }
    } else {
        asr_model
    };
    audiocpp
        .lock()
        .map_err(|_| "audio.cpp mutex poisoned".to_string())?
        .transcribe(clip_path, ac_model, language, None, None, None)
}

#[cfg(test)]
mod asr_routing_tests {
    use super::*;

    #[test]
    fn resolves_polish_asr_preference_with_clean_fallback() {
        assert_eq!(
            resolve_dataset_asr_model("auto", Some("pl"), true, true),
            "whisper"
        );
        assert_eq!(
            resolve_dataset_asr_model("auto", Some("pl-PL"), false, true),
            "parakeet"
        );
        assert_eq!(
            resolve_dataset_asr_model("auto", Some("pl"), false, false),
            "qwen3-asr"
        );
        assert_eq!(
            resolve_dataset_asr_model("auto", Some("en"), true, true),
            "qwen3-asr"
        );
        assert_eq!(
            resolve_dataset_asr_model("crisperwhisper", Some("pl"), true, true),
            "crisperwhisper"
        );
    }
}

fn default_speaker_model() -> String {
    "wespeaker-resnet34-lm".to_string()
}

fn default_strip_brackets() -> bool {
    false
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DatasetClipMeta {
    pub path: String,
    pub text: String,
    pub duration_sec: f32,
    pub snr_db: f32,
    pub speaker_similarity: Option<f32>,
    pub split: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DatasetProgressEvent {
    pub stage: String,
    pub file_index: usize,
    pub total_files: usize,
    pub kept_clips: usize,
    pub candidate_segments: usize,
    pub percent: f32,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct DatasetPrepReport {
    pub output_dir: String,
    pub train_jsonl_path: String,
    pub val_jsonl_path: String,
    pub manifest_path: String,
    pub target_sample_rate: u32,
    pub source_files_scanned: usize,
    pub candidate_segments: usize,
    pub kept_clips: usize,
    pub train_clips: usize,
    pub val_clips: usize,
    pub total_duration_sec: f32,
    pub rejected_duration: usize,
    pub rejected_clipping: usize,
    pub rejected_speaker_sim: usize,
    pub rejected_speaker_overlap: usize,
    pub rejected_asr_rate: usize,
    pub rejected_dual_asr: usize,
    pub rejected_empty_text: usize,
    #[serde(default)]
    pub best_reference_path: Option<String>,
    #[serde(default)]
    pub best_reference_text: Option<String>,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum VoxCpmPreset {
    #[default]
    Balanced,
    Expressive,
    LowVram,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrainingConfig {
    #[serde(default = "default_engine_id")]
    pub engine_id: String,
    pub run_name: String,
    pub dataset_dir: String,
    pub output_dir: String,
    #[serde(default)]
    pub base_model_path: Option<String>,
    #[serde(default)]
    pub preset: VoxCpmPreset,
    #[serde(default = "default_epochs")]
    pub epochs: u32,
    #[serde(default = "default_learning_rate")]
    pub learning_rate: f64,
    #[serde(default = "default_lora_rank")]
    pub lora_rank: u32,
    #[serde(default = "default_lora_alpha")]
    pub lora_alpha: u32,
    #[serde(default = "default_batch_size")]
    pub batch_size: u32,
    #[serde(default = "default_grad_accum")]
    pub grad_accum_steps: u32,
    #[serde(default = "default_valid_interval")]
    pub valid_interval: u32,
    #[serde(default = "default_save_interval")]
    pub save_interval: u32,
    #[serde(default = "default_lora_scale")]
    pub default_lora_scale: f32,
    #[serde(default)]
    pub voice_rights_confirmed: bool,
    #[serde(default)]
    pub train_script_path: Option<String>,
    #[serde(default)]
    pub torch_profile: Option<String>,
    #[serde(default)]
    pub commercial_safe_mode: Option<bool>,
}

fn default_engine_id() -> String {
    "voxcpm2".to_string()
}

fn default_epochs() -> u32 {
    2
}

fn default_learning_rate() -> f64 {
    1e-4
}

fn default_lora_rank() -> u32 {
    32
}

fn default_lora_alpha() -> u32 {
    32
}

fn default_batch_size() -> u32 {
    2
}

fn default_grad_accum() -> u32 {
    8
}

fn default_valid_interval() -> u32 {
    250
}

fn default_save_interval() -> u32 {
    250
}

fn default_lora_scale() -> f32 {
    1.0
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrainingEngineDescriptor {
    pub id: String,
    pub label: String,
    #[serde(default = "default_engine_category")]
    pub category: String,
    pub license: String,
    pub sample_rate: u32,
    pub script_filename: String,
    pub runtime_lora_supported: bool,
    #[serde(default)]
    pub runtime_lora_prefix: Option<String>,
    #[serde(default)]
    pub merge_lora_family: Option<String>,
    pub commercial_safe: bool,
    pub status: String,
    pub min_vram_gb: u32,
    pub repo_url: String,
    #[serde(default)]
    pub pinned_commit: Option<String>,
    #[serde(default)]
    pub supports_polish_native: bool,
    #[serde(default)]
    pub supports_in_app_install: bool,
    #[serde(default)]
    pub recommended_lora_scale: Option<f32>,
    #[serde(default)]
    pub recommended_learning_rate: Option<f64>,
    #[serde(default)]
    pub notes: Option<String>,
}

fn default_engine_category() -> String {
    "tts".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct TrainingEnvStatus {
    pub engine_id: String,
    pub uv_available: bool,
    pub uv_path: Option<String>,
    pub sidecar_dir: String,
    pub engine_dir: String,
    pub shared_cache_dir: String,
    pub pyproject_exists: bool,
    pub script_exists: bool,
    pub script_path: String,
    pub venv_ready: bool,
    pub audiocpp_installed: bool,
    #[serde(default)]
    pub audiocpp_version: Option<String>,
    #[serde(default)]
    pub audiocpp_supports_curation: bool,
    pub target_sample_rate: u32,
    pub cuda_available: Option<bool>,
    pub gpu_name: Option<String>,
    pub gpu_vram_mb: Option<u64>,
    pub recommended_preset: Option<String>,
    #[serde(default)]
    pub torch_profile: Option<String>,
    #[serde(default)]
    pub resolved_torch_profile: Option<String>,
    #[serde(default)]
    pub torch_runtime_dir: Option<String>,
    #[serde(default)]
    pub torch_runtime_ready: bool,
    #[serde(default)]
    pub compat_shim_ready: bool,
    #[serde(default)]
    pub host_runtime: Option<HostRuntimeInfo>,
    #[serde(default)]
    pub available_runtime_profiles: Vec<RuntimeProfileStatus>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CudaProbeResult {
    pub cuda_available: bool,
    pub gpu_name: Option<String>,
    pub gpu_vram_mb: Option<u64>,
    pub recommended_preset: String,
    #[serde(default)]
    pub torch_profile: Option<String>,
    #[serde(default)]
    pub torch_version: Option<String>,
    #[serde(default)]
    pub cuda_version: Option<String>,
    #[serde(default)]
    pub triton_available: Option<bool>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetupProgressEvent {
    pub stage: String,
    pub percent: f32,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrainingProgressEvent {
    pub state: String,
    pub step: Option<u64>,
    pub total_steps: Option<u64>,
    pub epoch: Option<f32>,
    pub loss: Option<f64>,
    pub diff_loss: Option<f64>,
    pub val_loss: Option<f64>,
    #[serde(default)]
    pub log_interval_sec: Option<f32>,
    #[serde(default)]
    pub eta_sec: Option<u64>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct TrainingStatus {
    pub state: String,
    pub run_name: Option<String>,
    pub output_dir: Option<String>,
    pub yaml_path: Option<String>,
    pub step: Option<u64>,
    pub total_steps: Option<u64>,
    pub epoch: Option<f32>,
    pub loss: Option<f64>,
    pub diff_loss: Option<f64>,
    pub val_loss: Option<f64>,
    #[serde(default)]
    pub log_interval_sec: Option<f32>,
    #[serde(default)]
    pub eta_sec: Option<u64>,
    pub log_tail: Vec<String>,
    pub last_error: Option<String>,
    pub exit_code: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QaCandidateInput {
    pub id: String,
    pub lora_path: String,
    pub lora_scale: f32,
    pub samples: Vec<QaSampleObservation>,
    pub base_acoustic_score: Option<f32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QaSampleObservation {
    pub expected_text: String,
    pub transcribed_text: String,
    pub duration_sec: f32,
    pub speaker_similarity: f32,
    #[serde(default)]
    pub acoustic_score: Option<f32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QaCandidateScore {
    pub id: String,
    pub lora_path: String,
    pub lora_scale: f32,
    pub wer_clip: f32,
    pub wer_tail: f32,
    pub completion_rate: f32,
    pub avg_speaker_similarity: f32,
    pub avg_acoustic_score: Option<f32>,
    pub composite_score: f32,
    pub passed_hard_gate: bool,
    pub gate_reasons: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QaSweepRequest {
    pub output_dir: String,
    #[serde(default = "default_qa_model")]
    pub model_id: String,
    #[serde(default)]
    pub language: Option<String>,
    #[serde(default)]
    pub reference_audio_path: Option<String>,
    #[serde(default)]
    pub reference_text: Option<String>,
    #[serde(default = "default_qa_scales")]
    pub lora_scales: Vec<f32>,
    #[serde(default = "default_asr_model")]
    pub asr_model: String,
    #[serde(default = "default_speaker_model")]
    pub speaker_model: String,
    #[serde(default)]
    pub test_sentences: Vec<String>,
    #[serde(default)]
    pub max_adapters: Option<usize>,
    #[serde(default)]
    pub include_baseline: bool,
}

fn default_qa_model() -> String {
    "voxcpm".to_string()
}

fn default_qa_scales() -> Vec<f32> {
    vec![0.5, 0.75, 1.0]
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QaSweepCandidateResult {
    pub score: QaCandidateScore,
    pub preview_audio_path: Option<String>,
    pub preview_audio_base64: Option<String>,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivateLoraProfileRequest {
    pub name: String,
    pub lora_path: String,
    pub lora_scale: f32,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub reference_audio_path: Option<String>,
    #[serde(default)]
    pub reference_text: Option<String>,
    #[serde(default)]
    pub style_prompt: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MergedGgufExportRequest {
    pub lora_path: String,
    pub base_model_path: String,
    pub merge_script_path: String,
    pub audiocpp_gguf_bin: String,
    pub output_gguf_path: String,
    #[serde(default = "default_quant_type")]
    pub quant_type: String,
    #[serde(default)]
    pub family: Option<String>,
}

fn default_quant_type() -> String {
    "q8_0".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MergedGgufExportResult {
    pub output_gguf_path: String,
    pub log_tail: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudBundleRequest {
    pub config: TrainingConfig,
    #[serde(default = "default_cloud_provider")]
    pub provider: String,
    pub output_dir: String,
}

fn default_cloud_provider() -> String {
    "runpod".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudBundleResult {
    pub bundle_dir: String,
    pub config_path: String,
    pub script_path: String,
    pub pyproject_path: String,
    pub job_manifest_path: String,
}
