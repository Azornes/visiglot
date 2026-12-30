pub mod dataset;
pub mod qa;
pub mod trainer;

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
    #[serde(default = "default_speaker_threshold")]
    pub speaker_similarity_threshold: f32,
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
    "qwen3-asr".to_string()
}

fn default_speaker_model() -> String {
    "redimnet2-plus-lmft".to_string()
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
    pub rejected_asr_rate: usize,
    pub rejected_empty_text: usize,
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

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct TrainingEnvStatus {
    pub uv_available: bool,
    pub uv_path: Option<String>,
    pub sidecar_dir: String,
    pub pyproject_exists: bool,
    pub script_exists: bool,
    pub script_path: String,
    pub venv_ready: bool,
    pub audiocpp_installed: bool,
    pub target_sample_rate: u32,
    pub cuda_available: Option<bool>,
    pub gpu_name: Option<String>,
    pub gpu_vram_mb: Option<u64>,
    pub recommended_preset: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CudaProbeResult {
    pub cuda_available: bool,
    pub gpu_name: Option<String>,
    pub gpu_vram_mb: Option<u64>,
    pub recommended_preset: String,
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
