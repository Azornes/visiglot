use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FishReferenceInput {
    pub audio_path: String,
    pub prompt_text: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TtsSynthesisOptions {
    pub prompt_audio_path: Option<String>,
    pub prompt_text: Option<String>,
    pub language: Option<String>,
    pub num_steps: Option<u32>,
    pub guidance_scale: Option<f32>,
    pub speaker_scale: Option<f32>,
    pub use_gpu: Option<bool>,
    pub gpu_device: Option<i32>,
    pub max_new_tokens: Option<u32>,
    pub chunk_length: Option<u32>,
    pub top_p: Option<f32>,
    pub repetition_penalty: Option<f32>,
    pub temperature: Option<f32>,
    pub reference_audio_path: Option<String>,
    pub style_prompt: Option<String>,
    pub cfg_value: Option<f32>,
    pub inference_timesteps: Option<u32>,
    pub normalize_text: Option<bool>,
    pub use_local: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub prefer_audiocpp: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub audiocpp_backend: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub denoise: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub torch_compile: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub use_memory_cache: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub latency: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub extra_references: Option<Vec<FishReferenceInput>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub top_k: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub seed: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ode_method: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub template_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reference_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub retry_badcase: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cpu_expert_layers: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub language_code: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lora_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lora_scale: Option<f32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CudaGpuInfo {
    pub cuda_index: Option<usize>,
    pub name: String,
    pub adapter: Option<String>,
    pub selectable: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WhisperVerifyRequest {
    pub audio_path: String,
    pub expected_text: String,
    #[serde(default)]
    pub neighbor_texts: Vec<WhisperNeighborText>,
    #[serde(default = "default_asr_backend")]
    pub asr_backend: AsrBackend,
    pub model_path: String,
    #[serde(default)]
    pub qwen_model_path: Option<String>,
    pub language: Option<String>,
    pub use_gpu: bool,
    pub gpu_device: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub transcription_mode: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub whisper_compute_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub whisper_vad_filter: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub whisper_initial_prompt: Option<String>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub auto_release_models: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preferred_stt_provider: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WhisperNeighborText {
    pub offset: i32,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ModelQuantOption {
    pub quant: String,
    pub filename: String,
    pub size_bytes: u64,
    #[serde(default)]
    pub sha256: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum AsrBackend {
    Whisper,
    Qwen3Asr,
    #[serde(rename = "crisperwhisper")]
    CrisperWhisper,
    #[serde(rename = "moss-transcribe-diarize")]
    MossTranscribeDiarize,
    CohereTranscribe,
    Parakeet,
    Canary,
    NemotronAsr,
    Voxtral,
    SenseVoice,
    GigaAm,
    GraniteSpeech,
    Moonshine,
    FunAsrNano,
    MedAsr,
}

impl AsrBackend {
    pub(crate) fn model_name(self) -> &'static str {
        match self {
            Self::Whisper => "whisper",
            Self::Qwen3Asr => "qwen3-asr",
            Self::CrisperWhisper => "crisperwhisper",
            Self::MossTranscribeDiarize => "moss-transcribe-diarize",
            Self::CohereTranscribe => "cohere-transcribe",
            Self::Parakeet => "parakeet",
            Self::Canary => "canary",
            Self::NemotronAsr => "nemotron-asr",
            Self::Voxtral => "voxtral",
            Self::SenseVoice => "sensevoice",
            Self::GigaAm => "gigaam",
            Self::GraniteSpeech => "granite-speech",
            Self::Moonshine => "moonshine",
            Self::FunAsrNano => "funasr-nano",
            Self::MedAsr => "medasr",
        }
    }

    pub(crate) fn is_transcribe_cpp(self) -> bool {
        matches!(
            self,
            Self::Whisper
                | Self::CohereTranscribe
                | Self::Parakeet
                | Self::Canary
                | Self::NemotronAsr
                | Self::Voxtral
                | Self::SenseVoice
                | Self::GigaAm
                | Self::GraniteSpeech
                | Self::Moonshine
                | Self::FunAsrNano
                | Self::MedAsr
        )
    }

    pub(crate) fn default_model_ref(self) -> &'static str {
        match self {
            Self::Whisper => "base",
            Self::Qwen3Asr => "Qwen/Qwen3-ASR-0.6B",
            Self::CrisperWhisper => "crisperwhisper",
            Self::MossTranscribeDiarize => "OpenMOSS-Team/MOSS-Transcribe-Diarize",
            Self::CohereTranscribe => "cohere-transcribe-2.0",
            Self::Parakeet => "parakeet-ultra",
            Self::Canary => "canary-1b-v2",
            Self::NemotronAsr => "nemotron-3.5-asr-streaming-0.6b",
            Self::Voxtral => "Voxtral-Mini-4B-Realtime-2602",
            Self::SenseVoice => "SenseVoiceSmall",
            Self::GigaAm => "gigaam-v3-e2e-ctc",
            Self::GraniteSpeech => "granite-speech-5.0-470m-turboctc",
            Self::Moonshine => "moonshine-base",
            Self::FunAsrNano => "Fun-ASR-MLT-Nano-2512",
            Self::MedAsr => "medasr",
        }
    }
}

fn default_asr_backend() -> AsrBackend {
    AsrBackend::Whisper
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WhisperVerifyResult {
    pub available: bool,
    pub transcribed_text: String,
    pub similarity: f32,
    pub confidence: f32,
    pub best_match_start_offset: Option<i32>,
    pub best_match_end_offset: Option<i32>,
    pub best_match_similarity: Option<f32>,
    pub best_match_text: Option<String>,
    pub backend: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ForcedAlignRequest {
    #[serde(default = "default_forced_align_backend")]
    pub backend: String,
    pub audio_path: String,
    pub text: String,
    pub model_path: String,
    pub language: Option<String>,
    pub use_gpu: bool,
    pub gpu_device: Option<i32>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub auto_release_models: bool,
}

fn default_forced_align_backend() -> String {
    "qwen3-forced-aligner".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ForcedAlignItem {
    pub text: String,
    pub start_time: f32,
    pub end_time: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ForcedAlignResult {
    pub items: Vec<ForcedAlignItem>,
    pub backend: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PythonBackendJobStart {
    pub job_id: String,
    pub operation: String,
    pub status: String,
    pub progress: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PythonBackendJobStatus {
    pub job_id: String,
    pub operation: String,
    pub status: String,
    pub progress: f32,
    #[serde(default)]
    pub progress_payload: Option<PythonModelDownloadProgress>,
    #[serde(default)]
    pub result: Option<Value>,
    #[serde(default)]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelLoadRequest {
    pub backend: String,
    pub model_path: String,
    pub use_gpu: bool,
    pub gpu_device: Option<i32>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub auto_release_models: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PythonBackendStatus {
    pub available: bool,
    pub backend: String,
    pub loaded_models: usize,
    #[serde(default)]
    pub pid: Option<u32>,
    #[serde(default)]
    pub protocol_version: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PythonBackendRuntimeStatus {
    pub running: bool,
    pub pid: Option<u32>,
    pub loaded_models: usize,
    pub protocol_version: u32,
    pub adapters: Vec<PythonModelBackendInfo>,
    #[serde(default)]
    pub auto_start: bool,
    #[serde(default)]
    pub restart_count: u32,
    #[serde(default)]
    pub last_error: Option<String>,
    #[serde(default)]
    pub last_started_at: Option<String>,
    #[serde(default)]
    pub cuda_memory: Option<PythonCudaMemoryStatus>,
    #[serde(default)]
    pub loaded_model_details: Vec<PythonLoadedModelInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PythonSetupStatus {
    pub running: bool,
    pub exit_code: Option<i32>,
    pub log: String,
    pub log_path: Option<String>,
    pub command: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PythonLoadedModelInfo {
    pub backend: String,
    pub model_path: String,
    pub label: String,
    pub use_gpu: bool,
    pub gpu_device: i32,
    #[serde(default)]
    pub estimated_vram_gb: Option<f32>,
    #[serde(default)]
    pub last_used: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PythonCudaMemoryStatus {
    pub available: bool,
    pub device: Option<usize>,
    pub allocated_bytes: u64,
    pub reserved_bytes: u64,
    pub free_bytes: Option<u64>,
    pub total_bytes: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PythonModelBackendInfo {
    pub backend: String,
    pub package: String,
    pub capabilities: Vec<String>,
    pub available: bool,
    pub cuda: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelInventoryRequest {
    pub backend: String,
    pub display_name: String,
    pub model_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelManagementRequest {
    pub backend: String,
    pub model_path: String,
    #[serde(default)]
    pub quant: Option<String>,
    /// Optional explicit artifact format: `"hf"` targets the raw Hugging Face safetensors /
    /// PyTorch cache snapshot (used for LoRA training) instead of the default GGUF runtime file.
    #[serde(default)]
    pub format: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PythonModelDownloadProgress {
    pub backend: String,
    pub configured_reference: String,
    pub repo_id: Option<String>,
    pub status: String,
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub progress: Option<f64>,
    pub speed_bytes_per_second: Option<f64>,
    pub eta_seconds: Option<f64>,
    pub current_file: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PythonModelInventoryItem {
    pub backend: String,
    pub display_name: String,
    pub package: String,
    pub capabilities: Vec<String>,
    pub runtime_available: bool,
    pub cuda: bool,
    #[serde(default)]
    pub estimated_size_bytes: Option<u64>,
    #[serde(default)]
    pub estimated_vram_gb: Option<f32>,
    #[serde(default)]
    pub cuda_recommended: bool,
    pub configured_reference: String,
    pub resolved_reference: Option<String>,
    #[serde(default)]
    pub model_revision: Option<String>,
    #[serde(default)]
    pub installed_quant: Option<String>,
    #[serde(default)]
    pub available_quants: Vec<ModelQuantOption>,
    pub downloaded: bool,
    pub location: Option<String>,
    pub size_bytes: Option<u64>,
    #[serde(default)]
    pub hf_cache_downloaded: bool,
    #[serde(default)]
    pub hf_cache_repo_id: Option<String>,
    #[serde(default)]
    pub hf_cache_location: Option<String>,
    #[serde(default)]
    pub hf_cache_size_bytes: Option<u64>,
    pub loaded: bool,
    pub loaded_count: usize,
    pub can_download: bool,
    pub can_delete: bool,
    #[serde(default)]
    pub free_disk_bytes: Option<u64>,
    #[serde(default)]
    pub download_warning: Option<String>,
    pub status: String,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PythonModelCacheEntry {
    pub repo_id: String,
    pub folder_name: String,
    pub location: String,
    pub size_bytes: u64,
    pub downloaded: bool,
    pub loaded: bool,
    pub protected: bool,
    pub can_delete: bool,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PythonModelCacheSummary {
    pub cache_root: Option<String>,
    pub total_bytes: u64,
    pub reclaimable_bytes: u64,
    pub entries: Vec<PythonModelCacheEntry>,
    #[serde(default)]
    pub deleted_count: usize,
    #[serde(default)]
    pub deleted_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PythonModelOperationResult {
    pub backend: String,
    pub configured_reference: String,
    pub resolved_reference: Option<String>,
    pub downloaded: bool,
    pub already_present: bool,
    pub deleted: bool,
    pub location: Option<String>,
    pub size_bytes: Option<u64>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PythonModelCatalogItem {
    pub backend: String,
    pub value: String,
    pub model_id: String,
    pub label: String,
    pub group: String,
    pub description: String,
    pub recommended: bool,
    pub license: Option<String>,
    pub package: String,
    pub capabilities: Vec<String>,
    pub runtime_available: bool,
    pub cuda: bool,
    #[serde(default)]
    pub estimated_size_bytes: Option<u64>,
    #[serde(default)]
    pub estimated_vram_gb: Option<f32>,
    #[serde(default)]
    pub cuda_recommended: bool,
    #[serde(default)]
    pub parameters: Option<String>,
    #[serde(default)]
    pub languages: Vec<String>,
    #[serde(default)]
    pub streaming: bool,
    #[serde(default)]
    pub perf_accel: Option<f32>,
    #[serde(default)]
    pub perf_cpu: Option<f32>,
    #[serde(default)]
    pub accuracy: std::collections::HashMap<String, f32>,
    #[serde(default)]
    pub default_quant: Option<String>,
    #[serde(default)]
    pub quants: Vec<ModelQuantOption>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model_capabilities: Option<Value>,
}
