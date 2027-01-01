use std::{
    collections::VecDeque,
    fs,
    io::{BufRead, BufReader},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};

use tauri::{AppHandle, Emitter};

use crate::audiocpp::AudioCppState;

use super::{
    CloudBundleRequest, CloudBundleResult, CudaProbeResult, MergedGgufExportRequest,
    MergedGgufExportResult, SetupProgressEvent, TrainingConfig, TrainingEngineDescriptor,
    TrainingEnvStatus, TrainingProgressEvent, TrainingStatus, VoxCpmPreset,
    runtime_profiles::{
        build_unified_runtime_pyproject_toml, detect_host_runtime, list_runtime_profile_statuses,
        normalize_requested_profile, resolve_runtime_dir, resolve_torch_runtime_profile,
        write_runtime_compat_shim,
    },
};

const MAX_LOG_TAIL: usize = 80;
const VOXCPM_TRAIN_SCRIPT_COMMIT: &str = "9d95dd132ad4c54b42ed50561ff878b18e4c75de";
const VOXCPM_TRAIN_SCRIPT_URL: &str =
    "https://raw.githubusercontent.com/OpenBMB/VoxCPM/9d95dd132ad4c54b42ed50561ff878b18e4c75de/scripts/train_voxcpm_finetune.py";
const VOXCPM_TRAIN_SCRIPT_SHA256: &str =
    "e14751108d231afa2b2c59705e1aee2c677cdd816d9af1dd4023142bf82987a4";
const UV_PINNED_VERSION: &str = "0.14.0";
const UV_WINDOWS_ZIP_URL: &str =
    "https://github.com/astral-sh/uv/releases/download/0.14.0/uv-x86_64-pc-windows-msvc.zip";
const UV_WINDOWS_ZIP_SHA256: &str =
    "4599e5fcab7f4eb1c1524c2ead0a95f825971b5d32015cdc22477193b4b7e27f";

const ISOLATED_CLEARED_ENV_VARS: &[&str] = &[
    "VIRTUAL_ENV",
    "CONDA_PREFIX",
    "CONDA_DEFAULT_ENV",
    "PYTHONPATH",
    "PYTHONHOME",
    "PYTHONSTARTUP",
    "PYTHONUSERBASE",
    "PIP_CONFIG_FILE",
    "UV_CONFIG_FILE",
    "UV_PROJECT_ENVIRONMENT",
    "UV_SYSTEM_PYTHON",
    "UV_PYTHON",
];

/// Builds a hermetically isolated `uv` `Command` that never reads system `uv.toml`, active
/// virtualenv/Conda environments, user site-packages, or global HF/PyTorch caches.
pub(crate) fn build_isolated_uv_command(
    uv_bin: &Path,
    sidecar_root: &Path,
    engine_dir: &Path,
) -> Command {
    let mut cmd = Command::new(uv_bin);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    for var in ISOLATED_CLEARED_ENV_VARS {
        cmd.env_remove(var);
    }
    let hf_home = sidecar_root.join("models_cache").join("huggingface");
    let torch_home = sidecar_root.join("models_cache").join("torch");
    cmd.current_dir(engine_dir)
        .env("UV_PYTHON_INSTALL_DIR", sidecar_root.join("python"))
        .env("UV_CACHE_DIR", sidecar_root.join("cache"))
        .env("UV_TOOL_DIR", sidecar_root.join("tools"))
        .env("UV_TOOL_BIN_DIR", sidecar_root.join("tools-bin"))
        .env("UV_NO_CONFIG", "1")
        .env("UV_PYTHON_PREFERENCE", "only-managed")
        .env("PYTHONNOUSERSITE", "1")
        .env("HF_HOME", &hf_home)
        .env("HUGGINGFACE_HUB_CACHE", hf_home.join("hub"))
        .env("TORCH_HOME", torch_home)
        .env("PYTORCH_CUDA_ALLOC_CONF", "expandable_segments:True");
    cmd
}

const ALLOWED_QUANT_TYPES: &[&str] = &[
    "orig", "f32", "f16", "bf16", "q8_0", "q4_0", "q2_k", "q3_k", "q4_k", "q5_k", "q6_k",
];

const ALLOWED_MERGE_FAMILIES: &[&str] = &[
    "qwen3_tts",
    "qwen3_asr",
    "voxcpm2",
    "voxcpm1",
    "fish_audio",
    "cosyvoice3",
    "f5_tts",
    "outetts",
    "yue2",
    "ace_step",
    "vibevoice",
    "audio_flamingo",
];

fn verify_sha256_hex(bytes: &[u8], expected_hex: &str) -> Result<(), String> {
    use sha2::{Digest, Sha256};
    let digest = Sha256::digest(bytes);
    let actual_hex: String = digest.iter().map(|b| format!("{b:02x}")).collect();
    if actual_hex.eq_ignore_ascii_case(expected_hex.trim()) {
        Ok(())
    } else {
        Err(format!(
            "SHA-256 verification failed (expected {expected_hex}, got {actual_hex}). Refusing to save untrusted trainer script."
        ))
    }
}

/// Counts non-empty lines in a JSONL manifest file. Returns `None` if the file cannot be read.
pub fn count_jsonl_nonempty_lines(path: &Path) -> Option<usize> {
    let raw = fs::read_to_string(path).ok()?;
    let count = raw.lines().filter(|l| !l.trim().is_empty()).count();
    (count > 0).then_some(count)
}

/// Computes `(steps_per_epoch, total_iters)` from real dataset clip count and effective batch size.
pub fn compute_num_iters(
    train_clips: usize,
    batch_size: u32,
    grad_accum_steps: u32,
    epochs: u32,
) -> (usize, u32) {
    let eff_batch = (batch_size.max(1) as usize).saturating_mul(grad_accum_steps.max(1) as usize);
    let steps_per_epoch = train_clips.div_ceil(eff_batch.max(1)).max(1);
    let total = steps_per_epoch
        .saturating_mul(epochs.max(1) as usize)
        .clamp(1, u32::MAX as usize) as u32;
    (steps_per_epoch, total)
}

const CHATTERBOX_PINNED_COMMIT: &str = "2a6aba38365782fce8258a6f51708ac19c8093ce";
const COSYVOICE3_LORA_COMMIT: &str = "0428c3b3c94f151f29d4325e396a07c0201e13a9";
const QWEN3_TTS_PINNED_COMMIT: &str = "022e286b98fbec7e1e916cb940cdf532cd9f488e";

/// Returns the catalog of all isolated LoRA training engines audited against
/// `audio.cpp v0.9.10-preview` (`15/15` runtime-LoRA families + `chatterbox` + `zonos3-mini`).
/// Each engine receives its own `<sidecar>/engines/<id>/.venv` to prevent
/// `torch` / `transformers` dependency conflicts while sharing `bin/uv` and `cache/`.
pub fn list_training_engines() -> Vec<TrainingEngineDescriptor> {
    vec![
        // --- TTS / Voice Cloning (12) ---
        TrainingEngineDescriptor {
            id: "voxcpm2".to_string(),
            label: "VoxCPM 2 (LoRA, 48 kHz out)".to_string(),
            category: "tts".to_string(),
            license: "Apache-2.0".to_string(),
            sample_rate: 16_000,
            script_filename: "train_voxcpm_finetune.py".to_string(),
            runtime_lora_supported: true,
            runtime_lora_prefix: Some("voxcpm2".to_string()),
            merge_lora_family: Some("voxcpm2".to_string()),
            commercial_safe: true,
            status: "ready".to_string(),
            min_vram_gb: 12,
            repo_url: "https://github.com/OpenBMB/VoxCPM".to_string(),
            pinned_commit: Some(VOXCPM_TRAIN_SCRIPT_COMMIT.to_string()),
            supports_polish_native: true,
            supports_in_app_install: true,
            recommended_lora_scale: Some(0.75),
            recommended_learning_rate: Some(1e-4),
            notes: Some(
                "Recommended end-to-end engine: native Polish, 16 kHz AudioVAE encoder -> 48 kHz output, zero-Python audio.cpp voxcpm2.lora runtime, SHA-256 verified auto-install."
                    .to_string(),
            ),
        },
        TrainingEngineDescriptor {
            id: "voxcpm1".to_string(),
            label: "VoxCPM 1 / 0.5B (LoRA, 16 kHz)".to_string(),
            category: "tts".to_string(),
            license: "Apache-2.0".to_string(),
            sample_rate: 16_000,
            script_filename: "train_voxcpm_finetune.py".to_string(),
            runtime_lora_supported: true,
            runtime_lora_prefix: Some("voxcpm1".to_string()),
            merge_lora_family: Some("voxcpm1".to_string()),
            commercial_safe: true,
            status: "ready".to_string(),
            min_vram_gb: 8,
            repo_url: "https://github.com/OpenBMB/VoxCPM".to_string(),
            pinned_commit: Some(VOXCPM_TRAIN_SCRIPT_COMMIT.to_string()),
            supports_polish_native: false,
            supports_in_app_install: true,
            recommended_lora_scale: Some(0.75),
            recommended_learning_rate: Some(1e-4),
            notes: Some(
                "Shares OpenBMB/VoxCPM native LoRA format (lora_weights + lora_config.json) and audio.cpp voxcpm1.lora runtime. Supports zh/en/ja/ko natively (VoxCPM 1.5 uses 44.1 kHz)."
                    .to_string(),
            ),
        },
        TrainingEngineDescriptor {
            id: "qwen3-tts-0.6b-base".to_string(),
            label: "Qwen3-TTS 0.6B Base (LoRA/SFT, 24 kHz)".to_string(),
            category: "tts".to_string(),
            license: "Apache-2.0".to_string(),
            sample_rate: 24_000,
            script_filename: "sft_12hz.py".to_string(),
            runtime_lora_supported: true,
            runtime_lora_prefix: Some("qwen3_tts".to_string()),
            merge_lora_family: Some("qwen3_tts".to_string()),
            commercial_safe: true,
            status: "experimental".to_string(),
            min_vram_gb: 8,
            repo_url: "https://github.com/QwenLM/Qwen3-TTS".to_string(),
            pinned_commit: Some(QWEN3_TTS_PINNED_COMMIT.to_string()),
            supports_polish_native: false,
            supports_in_app_install: false,
            recommended_lora_scale: Some(0.30),
            recommended_learning_rate: Some(2e-6),
            notes: Some(
                "Compact 0.6B Apache-2.0 Qwen3-TTS variant (~2.52 GB HF base + Qwen3-TTS-Tokenizer-12Hz). Requires strictly 24 kHz clips (+1 s trailing silence), lr=2e-6, and max_new_tokens=200 cap on inference to prevent EOS loops. Verified RTX 4090 PL full LoRA: SPK 58.9% -> 75.6% (+16.7 pp). No native Polish base support."
                    .to_string(),
            ),
        },
        TrainingEngineDescriptor {
            id: "qwen3-tts-1.7b-base".to_string(),
            label: "Qwen3-TTS 1.7B Base (LoRA/SFT, 24 kHz)".to_string(),
            category: "tts".to_string(),
            license: "Apache-2.0".to_string(),
            sample_rate: 24_000,
            script_filename: "sft_12hz.py".to_string(),
            runtime_lora_supported: true,
            runtime_lora_prefix: Some("qwen3_tts".to_string()),
            merge_lora_family: Some("qwen3_tts".to_string()),
            commercial_safe: true,
            status: "experimental".to_string(),
            min_vram_gb: 12,
            repo_url: "https://github.com/QwenLM/Qwen3-TTS".to_string(),
            pinned_commit: Some(QWEN3_TTS_PINNED_COMMIT.to_string()),
            supports_polish_native: false,
            supports_in_app_install: false,
            recommended_lora_scale: Some(0.30),
            recommended_learning_rate: Some(2e-6),
            notes: Some(
                "Requires strictly 24 kHz clips (+1 s trailing silence recommended), lr=2e-6, and lora_scale=0.25-0.35. WARNING: upstream sft_12hz.py@022e286b still has labels=codec_0_labels[:, 1:] (double label-shift risk) and missing text_projection call. No native Polish base support."
                    .to_string(),
            ),
        },
        TrainingEngineDescriptor {
            id: "cosyvoice3".to_string(),
            label: "Fun-CosyVoice3 (LoRA, Qwen2 LLM)".to_string(),
            category: "tts".to_string(),
            license: "Apache-2.0".to_string(),
            sample_rate: 16_000,
            script_filename: "train_cosyvoice3_lora.py".to_string(),
            runtime_lora_supported: true,
            runtime_lora_prefix: Some("cosyvoice3".to_string()),
            merge_lora_family: Some("cosyvoice3".to_string()),
            commercial_safe: true,
            status: "experimental".to_string(),
            min_vram_gb: 12,
            repo_url: "https://github.com/instavar/cosyvoice3-lora-finetuning".to_string(),
            pinned_commit: Some(COSYVOICE3_LORA_COMMIT.to_string()),
            supports_polish_native: false,
            supports_in_app_install: false,
            recommended_lora_scale: Some(0.75),
            recommended_learning_rate: Some(5e-5),
            notes: Some(
                "Verified Apache-2.0 (base Fun-CosyVoice3 & instavar/cosyvoice3-lora-finetuning wrapper). Native audio.cpp cosyvoice3.lora runtime supported. Training uses torchrun + DeepSpeed Stage 2 + parquet data.list (Linux/WSL2/cloud recommended). No native Polish base support."
                    .to_string(),
            ),
        },
        TrainingEngineDescriptor {
            id: "omnivoice".to_string(),
            label: "OmniVoice 0.6B (PEFT LoRA, PL, 24 kHz, NC)".to_string(),
            category: "tts".to_string(),
            license: "CC-BY-NC (weights); Apache-2.0 (code)".to_string(),
            sample_rate: 24_000,
            script_filename: "launch_ov_train.py".to_string(),
            runtime_lora_supported: false,
            runtime_lora_prefix: None,
            merge_lora_family: None,
            commercial_safe: false,
            status: "experimental".to_string(),
            min_vram_gb: 8,
            repo_url: "https://github.com/k2-fsa/OmniVoice".to_string(),
            pinned_commit: None,
            supports_polish_native: true,
            supports_in_app_install: false,
            recommended_lora_scale: Some(1.0),
            recommended_learning_rate: Some(1e-4),
            notes: Some(
                "646 languages incl. confirmed 911.68 h Polish! LICENSE TRAP: weights changed Apache-2.0 -> CC-BY-NC on 2026-07-03 (Emilia); Higgs v2 tokenizer has its own Community License. Requires transformers>=5.3.0, peft>=0.20.0, webdataset, and Windows launcher workarounds (disable PreTrainedModel.set_use_kernels, single-process tokenizer, prefetch_factor=None when num_workers=0, gopen drive-letter patch). Verified RTX 4090: PL S1 WER 0.0% / S2 SPK 76.0%."
                    .to_string(),
            ),
        },
        TrainingEngineDescriptor {
            id: "chatterbox".to_string(),
            label: "Chatterbox (Low-VRAM LoRA)".to_string(),
            category: "tts".to_string(),
            license: "Apache-2.0 / MIT".to_string(),
            sample_rate: 16_000,
            script_filename: "train.py".to_string(),
            runtime_lora_supported: false,
            runtime_lora_prefix: None,
            merge_lora_family: None,
            commercial_safe: true,
            status: "experimental".to_string(),
            min_vram_gb: 8,
            repo_url: "https://github.com/gokhaneraslan/chatterbox-finetuning".to_string(),
            pinned_commit: Some(CHATTERBOX_PINNED_COMMIT.to_string()),
            supports_polish_native: true,
            supports_in_app_install: false,
            recommended_lora_scale: Some(1.0),
            recommended_learning_rate: Some(1e-4),
            notes: Some(
                "Trains at 16 kHz -> outputs 24 kHz. Configured via Python src/config.py (TrainConfig, no CLI flags). audio.cpp v0.9.10-preview does not yet expose chatterbox.lora at runtime; merge via the repo's merge_lora.py."
                    .to_string(),
            ),
        },
        TrainingEngineDescriptor {
            id: "vibevoice".to_string(),
            label: "VibeVoice (LoRA, 24 kHz, MIT)".to_string(),
            category: "tts".to_string(),
            license: "MIT".to_string(),
            sample_rate: 24_000,
            script_filename: "finetune_vibevoice_lora.py".to_string(),
            runtime_lora_supported: true,
            runtime_lora_prefix: Some("vibevoice".to_string()),
            merge_lora_family: Some("vibevoice".to_string()),
            commercial_safe: true,
            status: "experimental".to_string(),
            min_vram_gb: 12,
            repo_url: "https://github.com/voicepowered-ai/VibeVoice-finetuning".to_string(),
            pinned_commit: None,
            supports_polish_native: false,
            supports_in_app_install: false,
            recommended_lora_scale: Some(1.0),
            recommended_learning_rate: Some(1e-4),
            notes: Some(
                "MIT license. Native audio.cpp vibevoice.lora + vibevoice.lora_scale runtime (requires 'Speaker 1: ' prompt prefix — auto-injected by Visiglot — plus Qwen2.5-1.5B tokenizer files when loading raw safetensors). Train LM-only LoRA by default (train_diffusion_head=false, train_connectors=false) to avoid early-EOS collapse."
                    .to_string(),
            ),
        },
        TrainingEngineDescriptor {
            id: "irodori-tts-v5".to_string(),
            label: "Irodori-TTS v5 (PEFT LoRA, JA, 48 kHz)".to_string(),
            category: "tts".to_string(),
            license: "MIT (consent ethics notice)".to_string(),
            sample_rate: 48_000,
            script_filename: "train.py".to_string(),
            runtime_lora_supported: true,
            runtime_lora_prefix: Some("irodori_tts_v5".to_string()),
            merge_lora_family: None,
            commercial_safe: true,
            status: "experimental".to_string(),
            min_vram_gb: 12,
            repo_url: "https://github.com/Aratako/Irodori-TTS".to_string(),
            pinned_commit: None,
            supports_polish_native: false,
            supports_in_app_install: false,
            recommended_lora_scale: Some(1.0),
            recommended_learning_rate: Some(1e-4),
            notes: Some(
                "MIT weights with ethical consent guidelines (Japanese primary). Native audio.cpp irodori_tts_v5.lora runtime (incl. Duration Predictor saved modules). Training expects precomputed Semantic-DACVAE-Japanese-32dim latents (48 kHz std / 24 kHz fast decoder)."
                    .to_string(),
            ),
        },
        TrainingEngineDescriptor {
            id: "f5-tts".to_string(),
            label: "F5-TTS (PEFT DiT LoRA, 24 kHz, NC)".to_string(),
            category: "tts".to_string(),
            license: "MIT code / CC-BY-NC-4.0 weights".to_string(),
            sample_rate: 24_000,
            script_filename: "train_f5_lora.py".to_string(),
            runtime_lora_supported: true,
            runtime_lora_prefix: Some("f5_tts".to_string()),
            merge_lora_family: Some("f5_tts".to_string()),
            commercial_safe: false,
            status: "experimental".to_string(),
            min_vram_gb: 10,
            repo_url: "https://github.com/instavar/f5-tts-lora-finetuning".to_string(),
            pinned_commit: None,
            supports_polish_native: false,
            supports_in_app_install: false,
            recommended_lora_scale: Some(1.0),
            recommended_learning_rate: Some(1e-4),
            notes: Some(
                "Non-commercial official base weights (CC-BY-NC-4.0). Native audio.cpp f5_tts.lora + merge_lora.py supported (24 kHz mono WAV, -1 dBFS, PEFT DiT Q/K/V LoRA). For raw safetensors in audio.cpp, point directly to model_*.safetensors with f5_tts.vocos_path (auto-configured by Visiglot); use float32 for Python inference to avoid torchdiffeq bf16 errors."
                    .to_string(),
            ),
        },
        TrainingEngineDescriptor {
            id: "outetts-1.0".to_string(),
            label: "Llama-OuteTTS 1.0 (PEFT LoRA, PL, 24 kHz)".to_string(),
            category: "tts".to_string(),
            license: "Apache-2.0 (0.6B) / CC-BY-NC-SA-4.0 (1B)".to_string(),
            sample_rate: 24_000,
            script_filename: "train_outetts_lora.py".to_string(),
            runtime_lora_supported: true,
            runtime_lora_prefix: Some("outetts".to_string()),
            merge_lora_family: Some("outetts".to_string()),
            commercial_safe: false,
            status: "experimental".to_string(),
            min_vram_gb: 8,
            repo_url: "https://github.com/edwko/OuteTTS".to_string(),
            pinned_commit: None,
            supports_polish_native: true,
            supports_in_app_install: false,
            recommended_lora_scale: Some(1.0),
            recommended_learning_rate: Some(1e-5),
            notes: Some(
                "Native Polish support! IMPORTANT for audio.cpp outetts.lora: audio.cpp requires OuteAI/Llama-OuteTTS-1.0-1B (LlamaForCausalLM, CC-BY-NC-SA-4.0) and rejects OuteTTS-1.0-0.6B (Qwen3ForCausalLM, Apache-2.0). Uses 24 kHz DAC.speech.v1.0 @ 150 tok/s, lr=1e-5, HF TRL/PEFT LLM LoRA."
                    .to_string(),
            ),
        },
        TrainingEngineDescriptor {
            id: "fish-s2-pro".to_string(),
            label: "Fish Audio S2 Pro (LoRA, PL, 44.1 kHz, NC)".to_string(),
            category: "tts".to_string(),
            license: "Fish Audio Research License (NC)".to_string(),
            sample_rate: 44_100,
            script_filename: "train.py".to_string(),
            runtime_lora_supported: true,
            runtime_lora_prefix: Some("fish_audio".to_string()),
            merge_lora_family: Some("fish_audio".to_string()),
            commercial_safe: false,
            status: "experimental".to_string(),
            min_vram_gb: 16,
            repo_url: "https://github.com/fishaudio/fish-speech".to_string(),
            pinned_commit: None,
            supports_polish_native: true,
            supports_in_app_install: false,
            recommended_lora_scale: Some(1.0),
            recommended_learning_rate: Some(1e-4),
            notes: Some(
                "Non-commercial research license. 80+ languages incl. Polish, 44.1 kHz. Native audio.cpp fish_audio.lora requires model_audio_cpp.safetensors.index.json + codec.safetensors (or GGUF) and fused wqkv adapter keys converted via scripts/convert_fish_audio_hf_lora.py (exact block-diagonal Q/K/V fusion, alpha*3). Upstream removed training scripts in v3."
                    .to_string(),
            ),
        },
        TrainingEngineDescriptor {
            id: "fish-drama3".to_string(),
            label: "Fish Audio Drama 3 (Tower LoRA, 44.1 kHz)".to_string(),
            category: "tts".to_string(),
            license: "Fish Audio Community v1.0 (<$500k/yr, no API)".to_string(),
            sample_rate: 44_100,
            script_filename: "train.py".to_string(),
            runtime_lora_supported: true,
            runtime_lora_prefix: Some("fish_drama3".to_string()),
            merge_lora_family: None,
            commercial_safe: false,
            status: "experimental".to_string(),
            min_vram_gb: 24,
            repo_url: "https://github.com/fishaudio/fish-speech".to_string(),
            pinned_commit: None,
            supports_polish_native: true,
            supports_in_app_install: false,
            recommended_lora_scale: Some(1.0),
            recommended_learning_rate: Some(1e-4),
            notes: Some(
                "Conditional community license (free under $500k/yr revenue, no managed TTS API). audio.cpp supports per-session fish_drama3.lora and per-request lora_root streaming tower adapters using drama3-tower-qkv-o-v1 (adapter.json + adapter.safetensors, 52 F32 tensors in MLX [in,r]/[r,out] layout, <=128 MB). Verified Option A training (40L CPU-offloaded FP8 bsgemm-moe experts in RAM + 13L GPU Drama3Tower LoRA): ~3.9 GB VRAM + ~30 GB compressed FP8 RAM (~66 GB peak RSS). Upstream removed training scripts in v3."
                    .to_string(),
            ),
        },
        TrainingEngineDescriptor {
            id: "zonos3-mini".to_string(),
            label: "ZONOS3-Mini (LoRA / Muon, 44.1 kHz)".to_string(),
            category: "tts".to_string(),
            license: "Apache-2.0".to_string(),
            sample_rate: 44_100,
            script_filename: "finetune.py".to_string(),
            runtime_lora_supported: false,
            runtime_lora_prefix: None,
            merge_lora_family: None,
            commercial_safe: true,
            status: "experimental".to_string(),
            min_vram_gb: 12,
            repo_url: "https://github.com/Zyphra/ZONOS3_finetuning".to_string(),
            pinned_commit: None,
            supports_polish_native: false,
            supports_in_app_install: false,
            recommended_lora_scale: Some(1.0),
            recommended_learning_rate: Some(1e-4),
            notes: Some(
                "Zyphra/ZONOS3_finetuning (Apache-2.0) is now live with finetune.py (configs/lora-adamw.toml, lora-muon.toml), preprocess.py, and merge_adapter.py (rank-32 LoRA, 44.1 kHz dual codec). Note: uses FSDP2 + FLA Triton kernels on Linux (fallback --gdn-backend torch available), and audio.cpp v0.9.10-preview has no zonos3.lora runtime option yet."
                    .to_string(),
            ),
        },
        // --- ASR / Audio Understanding (2) ---
        TrainingEngineDescriptor {
            id: "qwen3-asr".to_string(),
            label: "Qwen3-ASR (PEFT LoRA, PL, 16 kHz)".to_string(),
            category: "asr".to_string(),
            license: "Apache-2.0".to_string(),
            sample_rate: 16_000,
            script_filename: "train_qwen3_asr_lora.py".to_string(),
            runtime_lora_supported: true,
            runtime_lora_prefix: Some("qwen3_asr".to_string()),
            merge_lora_family: Some("qwen3_asr".to_string()),
            commercial_safe: true,
            status: "experimental".to_string(),
            min_vram_gb: 12,
            repo_url: "https://github.com/QwenLM/Qwen3-ASR".to_string(),
            pinned_commit: None,
            supports_polish_native: true,
            supports_in_app_install: false,
            recommended_lora_scale: Some(1.0),
            recommended_learning_rate: Some(1e-4),
            notes: Some(
                "Apache-2.0 ASR engine with native Polish support (16 kHz mono). Native audio.cpp qwen3_asr.lora + merge_lora.py supported for domain vocabulary / accent adaptation."
                    .to_string(),
            ),
        },
        TrainingEngineDescriptor {
            id: "audio-flamingo".to_string(),
            label: "Audio Flamingo 3 / Next (PEFT LoRA, NC)".to_string(),
            category: "asr".to_string(),
            license: "NVIDIA OneWay Noncommercial".to_string(),
            sample_rate: 16_000,
            script_filename: "train_flamingo_lora.py".to_string(),
            runtime_lora_supported: true,
            runtime_lora_prefix: Some("audio_flamingo".to_string()),
            merge_lora_family: Some("audio_flamingo".to_string()),
            commercial_safe: false,
            status: "experimental".to_string(),
            min_vram_gb: 16,
            repo_url: "https://github.com/NVIDIA/audio-flamingo".to_string(),
            pinned_commit: None,
            supports_polish_native: false,
            supports_in_app_install: false,
            recommended_lora_scale: Some(1.0),
            recommended_learning_rate: Some(1e-4),
            notes: Some(
                "Non-commercial research license (NVIDIA OneWay NC + Qwen Research). Native audio.cpp audio_flamingo.lora + merge_lora.py supported (keep adapter_config.json beside weights)."
                    .to_string(),
            ),
        },
        // --- Music Generation (3) ---
        TrainingEngineDescriptor {
            id: "ace-step-1.5".to_string(),
            label: "ACE-Step 1.5 (DiT/LM LoRA & LoKr, 48 kHz)".to_string(),
            category: "music".to_string(),
            license: "MIT (v1.5)".to_string(),
            sample_rate: 48_000,
            script_filename: "train.py".to_string(),
            runtime_lora_supported: true,
            runtime_lora_prefix: Some("ace_step".to_string()),
            merge_lora_family: Some("ace_step".to_string()),
            commercial_safe: true,
            status: "experimental".to_string(),
            min_vram_gb: 12,
            repo_url: "https://github.com/ACE-Music/ACE-Step-1.5".to_string(),
            pinned_commit: None,
            supports_polish_native: true,
            supports_in_app_install: false,
            recommended_lora_scale: Some(1.0),
            recommended_learning_rate: Some(1e-4),
            notes: Some(
                "MIT license (v1.5). 48 kHz output, 50+ languages. Native audio.cpp ace_step.lora + merge_lora.py (LoRA/LoKr, select --component dit_turbo_weights or lm_weights)."
                    .to_string(),
            ),
        },
        TrainingEngineDescriptor {
            id: "ace-music-v1-flash".to_string(),
            label: "ACE Music V1 Flash (LM LoRA, 48 kHz)".to_string(),
            category: "music".to_string(),
            license: "Community (<$500k/yr, no hosted API)".to_string(),
            sample_rate: 48_000,
            script_filename: "train.py".to_string(),
            runtime_lora_supported: true,
            runtime_lora_prefix: Some("ace_music".to_string()),
            merge_lora_family: None,
            commercial_safe: false,
            status: "experimental".to_string(),
            min_vram_gb: 12,
            repo_url: "https://huggingface.co/HoppouAI/ACE-Music-v1-Flash-LM-HoppouAI-LoRA".to_string(),
            pinned_commit: None,
            supports_polish_native: true,
            supports_in_app_install: false,
            recommended_lora_scale: Some(1.0),
            recommended_learning_rate: Some(1e-4),
            notes: Some(
                "Conditional community license (<$500k/yr, no hosted music API). Native audio.cpp ace_music.lora expects HoppouAI-format hoppouai-flash-lm-lora.safetensors. Public reference trainer (training/train.py, training/lora.py, merge.py) is published in HoppouAI/ACE-Music-v1-Flash-LM-HoppouAI-LoRA."
                    .to_string(),
            ),
        },
        TrainingEngineDescriptor {
            id: "yue2".to_string(),
            label: "YuE2 3B (AR + NAR LoRA, 44.1 kHz, NC)".to_string(),
            category: "music".to_string(),
            license: "Apache-2.0 code / CC-BY-NC-4.0 weights".to_string(),
            sample_rate: 44_100,
            script_filename: "train.py".to_string(),
            runtime_lora_supported: true,
            runtime_lora_prefix: Some("yue2".to_string()),
            merge_lora_family: Some("yue2".to_string()),
            commercial_safe: false,
            status: "experimental".to_string(),
            min_vram_gb: 24,
            repo_url: "https://github.com/multimodal-art-projection/YuE".to_string(),
            pinned_commit: None,
            supports_polish_native: false,
            supports_in_app_install: false,
            recommended_lora_scale: Some(1.0),
            recommended_learning_rate: Some(1e-4),
            notes: Some(
                "CC-BY-NC-4.0 weights (grants individual creators audio monetization rights; commercial services require separate license). Native audio.cpp yue2.ar_lora / nar_lora + rounded_bf16_delta merge_lora.py supported."
                    .to_string(),
            ),
        },
    ]
}

/// Sanitizes an engine identifier so it can never escape `engines/`.
/// Preserves single dots inside versioned IDs like `qwen3-tts-1.7b-base` while blocking `..`.
pub fn sanitize_engine_id(raw: &str) -> String {
    let cleaned: String = raw
        .trim()
        .to_ascii_lowercase()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_' || *c == '.')
        .collect();
    let no_traversal = cleaned.replace("..", "");
    let trimmed = no_traversal.trim_matches('.');
    if trimmed.is_empty() {
        "voxcpm2".to_string()
    } else {
        trimmed.to_string()
    }
}

pub fn resolve_engine_descriptor(engine_id: &str) -> TrainingEngineDescriptor {
    let id = sanitize_engine_id(engine_id);
    list_training_engines()
        .into_iter()
        .find(|e| e.id == id)
        .unwrap_or_else(|| list_training_engines().remove(0))
}

pub fn resolve_sidecar_dir(app_data_dir: Option<&Path>) -> PathBuf {
    if let Ok(custom) = std::env::var("VISIGLOT_VOICE_TRAINING_DIR") {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    let base = app_data_dir
        .map(Path::to_path_buf)
        .or_else(|| std::env::current_dir().ok())
        .unwrap_or_else(|| PathBuf::from("."));
    base.join("voice-training-sidecar")
}

/// Resolves the isolated directory for a single training engine:
/// `<sidecar_root>/engines/<engine_id>/` (with backwards-compatible fallback for
/// legacy flat `voxcpm2` installs).
pub fn resolve_engine_dir(app_data_dir: Option<&Path>, engine_id: &str) -> PathBuf {
    let root = resolve_sidecar_dir(app_data_dir);
    let safe_id = sanitize_engine_id(engine_id);
    let isolated = root.join("engines").join(&safe_id);
    if safe_id == "voxcpm2"
        && !isolated.join(".venv").is_dir()
        && root.join(".venv").is_dir()
    {
        return root;
    }
    isolated
}

fn find_uv_binary(sidecar_root: &Path) -> Option<PathBuf> {
    let local_bin = if cfg!(windows) {
        sidecar_root.join("bin").join("uv.exe")
    } else {
        sidecar_root.join("bin").join("uv")
    };
    if local_bin.is_file() {
        return Some(local_bin);
    }
    // On Windows, keep the sidecar strictly portable by downloading/using only our pinned
    // `bin/uv.exe` rather than silently coupling to a global system `uv.exe`.
    if cfg!(windows) {
        return None;
    }
    if let Ok(path_var) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let p = dir.join("uv");
            if p.is_file() {
                return Some(p);
            }
        }
    }
    None
}

pub fn recommend_preset_for_vram(vram_mb: u64) -> &'static str {
    if vram_mb >= 22_000 {
        "expressive"
    } else if vram_mb >= 14_000 {
        "balanced"
    } else {
        "low_vram"
    }
}

/// Parses the semver prefix from `audiocpp_server --version` (e.g. `"audio.cpp 0.9.10-preview"` -> `"0.9.10-preview"`).
pub fn parse_audiocpp_version(stdout: &str) -> Option<String> {
    let first_line = stdout.lines().next()?.trim();
    let token = first_line
        .strip_prefix("audio.cpp ")
        .or_else(|| first_line.strip_prefix("audio.cpp v"))?
        .split_whitespace()
        .next()?
        .trim_start_matches('v');
    (!token.is_empty()).then(|| token.to_string())
}

/// Returns `true` when `version` is `>= 0.9.9` (the first release exposing `dbs`, `wespeaker`, and `redimnet`).
pub fn audiocpp_version_supports_curation(version: &str) -> bool {
    let core = version.trim().trim_start_matches('v').split(['-', '+']).next().unwrap_or("");
    let mut parts = core.split('.');
    let major: u32 = parts.next().and_then(|p| p.parse().ok()).unwrap_or(0);
    let minor: u32 = parts.next().and_then(|p| p.parse().ok()).unwrap_or(0);
    let patch: u32 = parts.next().and_then(|p| p.parse().ok()).unwrap_or(0);
    (major, minor, patch) >= (0, 9, 9)
}

fn probe_installed_audiocpp_version(app_data_dir: Option<&Path>) -> (Option<String>, bool) {
    let Ok(bin) = crate::audiocpp::process::find_audiocpp_binary_with_app_data(app_data_dir) else {
        return (None, false);
    };
    let mut cmd = Command::new(&bin);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let Ok(out) = cmd.arg("--version").output() else {
        return (None, false);
    };
    if !out.status.success() {
        return (None, false);
    }
    let ver = parse_audiocpp_version(&String::from_utf8_lossy(&out.stdout));
    let ok = ver.as_deref().is_some_and(audiocpp_version_supports_curation);
    (ver, ok)
}

/// Resolves the active Python environment directory: prefers the unified dual-profile
/// runtime (`runtimes/<stable_cu128|latest_cu132>`) when installed, falling back to a legacy
/// per-engine venv (`engines/<engine_id>/.venv`) if present.
fn resolve_active_runtime_dir(
    sidecar_root: &Path,
    engine_dir: &Path,
    profile_id: &str,
) -> (PathBuf, bool) {
    let canonical = resolve_runtime_dir(sidecar_root, profile_id);
    if canonical.join(".venv").is_dir() {
        return (canonical, true);
    }
    if engine_dir.join(".venv").is_dir() {
        return (engine_dir.to_path_buf(), false);
    }
    (canonical, false)
}

pub fn get_env_status(
    app_data_dir: Option<&Path>,
    audiocpp: &AudioCppState,
    engine_id: Option<&str>,
    torch_profile: Option<&str>,
) -> TrainingEnvStatus {
    let desc = resolve_engine_descriptor(engine_id.unwrap_or("voxcpm2"));
    let sidecar_root = resolve_sidecar_dir(app_data_dir);
    let engine_dir = resolve_engine_dir(app_data_dir, &desc.id);
    let shared_cache_dir = sidecar_root.join("cache");
    let uv_path = find_uv_binary(&sidecar_root);
    let script_path = engine_dir.join(&desc.script_filename);

    let host_runtime = detect_host_runtime();
    let requested_profile = normalize_requested_profile(torch_profile);
    let resolved_profile = resolve_torch_runtime_profile(torch_profile, &host_runtime);
    let available_runtime_profiles = list_runtime_profile_statuses(&sidecar_root, &host_runtime);
    let runtime_dir = resolve_runtime_dir(&sidecar_root, &resolved_profile.id);
    let torch_runtime_ready = runtime_dir.join(".venv").is_dir();
    let compat_shim_ready = runtime_dir.join("visiglot_compat_shim.py").is_file()
        && runtime_dir.join("sitecustomize.py").is_file();
    let pyproject_exists =
        runtime_dir.join("pyproject.toml").is_file() || engine_dir.join("pyproject.toml").is_file();
    let venv_ready = torch_runtime_ready || engine_dir.join(".venv").is_dir();
    let audiocpp_installed = audiocpp
        .lock()
        .map(|s| s.is_installed())
        .unwrap_or(false);
    let (audiocpp_version, audiocpp_supports_curation) = if audiocpp_installed {
        probe_installed_audiocpp_version(app_data_dir)
    } else {
        (None, false)
    };

    TrainingEnvStatus {
        engine_id: desc.id,
        uv_available: uv_path.is_some(),
        uv_path: uv_path.map(|p| p.to_string_lossy().into_owned()),
        sidecar_dir: sidecar_root.to_string_lossy().into_owned(),
        engine_dir: engine_dir.to_string_lossy().into_owned(),
        shared_cache_dir: shared_cache_dir.to_string_lossy().into_owned(),
        pyproject_exists,
        script_exists: script_path.is_file(),
        script_path: script_path.to_string_lossy().into_owned(),
        venv_ready,
        audiocpp_installed,
        audiocpp_version,
        audiocpp_supports_curation,
        target_sample_rate: desc.sample_rate,
        cuda_available: None,
        gpu_name: host_runtime.gpu_name.clone(),
        gpu_vram_mb: host_runtime.gpu_vram_mb,
        recommended_preset: host_runtime
            .gpu_vram_mb
            .map(|v| recommend_preset_for_vram(v).to_string()),
        torch_profile: Some(requested_profile),
        resolved_torch_profile: Some(resolved_profile.id),
        torch_runtime_dir: Some(runtime_dir.to_string_lossy().into_owned()),
        torch_runtime_ready,
        compat_shim_ready,
        host_runtime: Some(host_runtime),
        available_runtime_profiles,
    }
}

pub fn apply_preset_defaults(cfg: &TrainingConfig) -> (u32, u32, u32, u32, f64, u32) {
    match cfg.preset {
        VoxCpmPreset::Balanced => (
            cfg.lora_rank.max(8),
            cfg.lora_alpha.max(8),
            cfg.batch_size.max(1),
            cfg.grad_accum_steps.max(1),
            cfg.learning_rate,
            cfg.epochs.max(1),
        ),
        VoxCpmPreset::Expressive => (
            64,
            64,
            1,
            16,
            1e-4,
            cfg.epochs.clamp(1, 3),
        ),
        VoxCpmPreset::LowVram => (32, 32, 1, 16, 1e-4, cfg.epochs.clamp(1, 3)),
    }
}

fn yaml_quote(val: &str) -> String {
    let escaped = val.replace('\\', "\\\\").replace('"', "\\\"");
    format!("\"{escaped}\"")
}

/// Engine-specific launch configuration produced before spawning the isolated `uv` trainer.
pub struct EngineLaunchSpec {
    pub config_filename: String,
    pub config_content: String,
    pub cli_flag: &'static str,
}

fn build_voxcpm_lora_yaml_with_paths(
    cfg: &TrainingConfig,
    train_manifest_str: &str,
    val_manifest_str: &str,
    save_path_str: &str,
    train_clip_count_override: Option<usize>,
) -> String {
    let (rank, alpha, batch_size, grad_accum, lr, epochs) = apply_preset_defaults(cfg);
    let is_voxcpm1 = sanitize_engine_id(&cfg.engine_id) == "voxcpm1";
    let default_base = if is_voxcpm1 {
        "openbmb/VoxCPM-0.5B"
    } else {
        "openbmb/VoxCPM2"
    };
    let out_sample_rate = if is_voxcpm1 { 16_000 } else { 48_000 };
    let header_name = if is_voxcpm1 { "VoxCPM 1 / 0.5B" } else { "VoxCPM 2" };
    let base_model = cfg
        .base_model_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(default_base);

    let (num_iters, iters_comment) = if let Some(clip_count) = train_clip_count_override {
        let (steps_per_epoch, total) = compute_num_iters(clip_count, batch_size, grad_accum, epochs);
        (
            total,
            format!("# Auto-computed from {clip_count} train clips ({steps_per_epoch} steps/epoch * {epochs} epochs)"),
        )
    } else {
        (
            epochs.saturating_mul(500),
            "# Note: train.jsonl not found yet; using fallback estimate (500 steps/epoch)".to_string(),
        )
    };
    let warmup_steps = (num_iters / 10).clamp(5, 100);
    let effective_log = (num_iters / 10).clamp(1, 25);
    let effective_valid = cfg.valid_interval.max(25).min(num_iters.max(25));
    let effective_save = cfg.save_interval.max(25).min(num_iters.max(25));
    let num_workers = if cfg!(windows) { 0 } else { 2 };

    format!(
        r#"# Generated by Visiglot Voice Training Wizard ({header_name} LoRA)
# AudioVAE encoder contract: MUST remain 16000 Hz (decoder outputs {out_sample_rate} Hz)
{iters_comment}
pretrained_path: {pretrained}
train_manifest: {train}
val_manifest: {val}
save_path: {save_path}
sample_rate: 16000
out_sample_rate: {out_sample_rate}
batch_size: {batch_size}
grad_accum_steps: {grad_accum}
num_workers: {num_workers}
num_iters: {num_iters}
max_steps: {num_iters}
max_batch_tokens: 8192
max_grad_norm: 1.0
learning_rate: {lr:.8}
weight_decay: 0.01
warmup_steps: {warmup_steps}
log_interval: {log_interval}
valid_interval: {valid_interval}
save_interval: {save_interval}
lambdas:
  loss/diff: 1.0
  loss/stop: 1.0
lora:
  enable_lm: true
  enable_dit: true
  enable_proj: false
  r: {rank}
  alpha: {alpha}
  dropout: 0.0
"#,
        header_name = header_name,
        out_sample_rate = out_sample_rate,
        iters_comment = iters_comment,
        pretrained = yaml_quote(base_model),
        train = yaml_quote(train_manifest_str),
        val = yaml_quote(val_manifest_str),
        save_path = yaml_quote(save_path_str),
        batch_size = batch_size,
        grad_accum = grad_accum,
        num_workers = num_workers,
        num_iters = num_iters,
        lr = lr,
        warmup_steps = warmup_steps,
        log_interval = effective_log,
        valid_interval = effective_valid,
        save_interval = effective_save,
        rank = rank,
        alpha = alpha,
    )
}

/// Generates a locked VoxCPM 2 LoRA YAML configuration compatible with
/// `OpenBMB/VoxCPM/scripts/train_voxcpm_finetune.py` (`argbind`).
/// CRITICAL: `sample_rate` is hardcoded to `16000` (AudioVAE encoder contract).
pub fn build_voxcpm_lora_yaml(cfg: &TrainingConfig) -> String {
    let dataset_dir = Path::new(cfg.dataset_dir.trim());
    let train_manifest = dataset_dir.join("train.jsonl");
    let val_manifest = dataset_dir.join("val.jsonl");
    let clip_count = count_jsonl_nonempty_lines(&train_manifest);
    build_voxcpm_lora_yaml_with_paths(
        cfg,
        &train_manifest.to_string_lossy(),
        &val_manifest.to_string_lossy(),
        cfg.output_dir.trim(),
        clip_count,
    )
}

/// Builds the engine-specific config file and CLI flag for `voxcpm2`, `chatterbox`, or `zonos3-mini`.
pub fn build_engine_launch_spec(cfg: &TrainingConfig) -> EngineLaunchSpec {
    let desc = resolve_engine_descriptor(&cfg.engine_id);
    let dataset_dir = Path::new(cfg.dataset_dir.trim());
    let train_manifest = dataset_dir.join("train.jsonl");
    let val_manifest = dataset_dir.join("val.jsonl");
    let (rank, alpha, batch_size, grad_accum, lr, epochs) = apply_preset_defaults(cfg);
    let clip_count = count_jsonl_nonempty_lines(&train_manifest);

    match desc.id.as_str() {
        "chatterbox" => {
            // Upstream gokhaneraslan/chatterbox-finetuning takes NO CLI flags — it reads src/config.py.
            let py_cfg = format!(
                r#"# Generated by Visiglot Voice Training (compatible with gokhaneraslan/chatterbox-finetuning@{commit})
# Copy into <repo>/src/config.py after running `python setup.py` and converting train.jsonl -> metadata_final.json.
from dataclasses import dataclass, field
from typing import List

@dataclass
class TrainConfig:
    is_turbo: bool = False
    is_nano: bool = False
    extend_vocab: bool = False
    is_lora: bool = True
    model_dir: str = "./pretrained_models"
    metadata_path: str = {train_json}
    wav_dir: str = {clips_dir}
    preprocessed_dir: str = "./preprocess"
    output_dir: str = {out_dir}
    ljspeech: bool = False
    json_format: bool = True
    preprocess: bool = True
    lora_r: int = {rank}
    lora_alpha: int = {alpha}
    lora_target_modules: List[str] = field(default_factory=lambda: ["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj", "spkr_enc"])
    lora_modules_to_save: List[str] = field(default_factory=lambda: ["text_emb", "text_head"])
    batch_size: int = {batch_size}
    grad_accum: int = {grad_accum}
    learning_rate: float = {lr:.8}
    num_epochs: int = {epochs}
    save_steps: int = 500
    logging_steps: int = 25
    save_total_limit: int = 3
    dataloader_num_workers: int = {workers}
"#,
                commit = &CHATTERBOX_PINNED_COMMIT[..8],
                train_json = yaml_quote(&dataset_dir.join("metadata_final.json").to_string_lossy()),
                clips_dir = yaml_quote(&dataset_dir.join("clips").to_string_lossy()),
                out_dir = yaml_quote(cfg.output_dir.trim()),
                rank = rank,
                alpha = alpha,
                batch_size = batch_size,
                grad_accum = grad_accum,
                lr = lr,
                epochs = epochs,
                workers = if cfg!(windows) { 0 } else { 4 },
            );
            EngineLaunchSpec {
                config_filename: "chatterbox_train_config.py".to_string(),
                config_content: py_cfg,
                cli_flag: "",
            }
        }
        "cosyvoice3" => {
            let lr_safe = lr.min(5e-5);
            let content = serde_json::json!({
                "engine": "cosyvoice3",
                "pinnedCommit": COSYVOICE3_LORA_COMMIT,
                "runtimeLoraPrefix": "cosyvoice3",
                "train_manifest_jsonl": train_manifest.to_string_lossy(),
                "val_manifest_jsonl": val_manifest.to_string_lossy(),
                "output_dir": cfg.output_dir.trim(),
                "sample_rate": 16_000,
                "train_clips": clip_count,
                "lora": {
                    "r": rank.min(32),
                    "alpha": alpha.max(64),
                    "dropout": 0.05
                },
                "learning_rate": lr_safe,
                "epochs": epochs,
                "commandTemplate": format!(
                    "torchrun --nnodes=1 --nproc_per_node=1 tools/train_cosyvoice3_lora.py --train_engine deepspeed --model llm --config examples/libritts/cosyvoice3/conf/cosyvoice3.yaml --train_data <train_parquet_data.list> --cv_data <val_parquet_data.list> --lora-r {} --lora-alpha {} --lora-dropout 0.05",
                    rank.min(32),
                    alpha.max(64)
                ),
                "notes": [
                    "Fun-CosyVoice3 LoRA uses DeepSpeed Stage 2 + parquet data.list; Linux/WSL2 or RunPod bundle recommended.",
                    "audio.cpp supports cosyvoice3.lora and cosyvoice3.lora_scale natively at session init."
                ]
            });
            EngineLaunchSpec {
                config_filename: "cosyvoice3_lora.json".to_string(),
                config_content: serde_json::to_string_pretty(&content).unwrap_or_default(),
                cli_flag: "--config",
            }
        }
        "qwen3-tts-0.6b-base" => {
            let safe_lr = 2e-6_f64;
            let content = serde_json::json!({
                "engine": "qwen3-tts-0.6b-base",
                "pinnedCommit": QWEN3_TTS_PINNED_COMMIT,
                "runtimeLoraPrefix": "qwen3_tts",
                "init_model_path": cfg.base_model_path.as_deref().filter(|s| !s.trim().is_empty()).unwrap_or("Qwen/Qwen3-TTS-12Hz-0.6B-Base"),
                "train_jsonl": train_manifest.to_string_lossy(),
                "output_model_path": cfg.output_dir.trim(),
                "sample_rate": 24_000,
                "trailing_silence_sec": 1.0,
                "max_new_tokens": 200,
                "batch_size": batch_size,
                "lr": safe_lr,
                "num_epochs": epochs,
                "recommended_lora_scale": 0.30,
                "polish_native": false,
                "companion_repos": ["Qwen/Qwen3-TTS-Tokenizer-12Hz"],
                "upstream_warnings": [
                    "Cap generate_voice_clone(..., max_new_tokens=200) on Polish lines to prevent EOS loops.",
                    "Call talker.text_projection() before training 0.6B/1.7B checkpoints.",
                    "Base Qwen3-TTS has no native Polish language support."
                ],
                "commandTemplate": format!(
                    "python sft_12hz.py --init_model_path Qwen/Qwen3-TTS-12Hz-0.6B-Base --output_model_path {} --train_jsonl <train_with_codes.jsonl> --batch_size {} --lr 2e-6 --num_epochs {} --speaker_name {}",
                    yaml_quote(cfg.output_dir.trim()),
                    batch_size,
                    epochs,
                    yaml_quote(cfg.run_name.trim())
                )
            });
            EngineLaunchSpec {
                config_filename: "qwen3_tts_06b_lora.json".to_string(),
                config_content: serde_json::to_string_pretty(&content).unwrap_or_default(),
                cli_flag: "",
            }
        }
        "omnivoice" => {
            let content = serde_json::json!({
                "engine": "omnivoice",
                "init_from_checkpoint": cfg.base_model_path.as_deref().filter(|s| !s.trim().is_empty()).unwrap_or("k2-fsa/OmniVoice"),
                "use_lora": true,
                "lora_r": rank,
                "lora_alpha": alpha,
                "lora_dropout": 0.05,
                "lora_target_modules": ["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
                "lora_modules_to_save": ["audio_embeddings", "audio_heads"],
                "learning_rate": lr,
                "sample_rate": 24_000,
                "num_workers": 0,
                "prefetch_factor": null,
                "disable_hf_kernels": true,
                "windows_webdataset_gopen_patch": true,
                "single_process_tokenizer": true,
                "train_jsonl": train_manifest.to_string_lossy(),
                "output_dir": cfg.output_dir.trim(),
                "polish_native": true,
                "commercial_safe": false,
                "license": "CC-BY-NC (weights since 2026-07-03); Apache-2.0 (code)",
                "commandTemplate": format!(
                    "python launch_ov_train.py --train_config omnivoice_lora.json --data_config data.json --output_dir {}",
                    yaml_quote(cfg.output_dir.trim())
                )
            });
            EngineLaunchSpec {
                config_filename: "omnivoice_lora.json".to_string(),
                config_content: serde_json::to_string_pretty(&content).unwrap_or_default(),
                cli_flag: "",
            }
        }
        "qwen3-tts-1.7b-base" => {
            let safe_lr = 2e-6_f64;
            let content = serde_json::json!({
                "engine": "qwen3-tts-1.7b-base",
                "pinnedCommit": QWEN3_TTS_PINNED_COMMIT,
                "runtimeLoraPrefix": "qwen3_tts",
                "init_model_path": cfg.base_model_path.as_deref().filter(|s| !s.trim().is_empty()).unwrap_or("Qwen/Qwen3-TTS-12Hz-1.7B-Base"),
                "train_jsonl": train_manifest.to_string_lossy(),
                "output_model_path": cfg.output_dir.trim(),
                "sample_rate": 24_000,
                "trailing_silence_sec": 1.0,
                "batch_size": batch_size,
                "lr": safe_lr,
                "num_epochs": epochs,
                "recommended_lora_scale": 0.30,
                "polish_native": false,
                "upstream_warnings": [
                    "Upstream finetuning/sft_12hz.py@022e286b still passes labels=codec_0_labels[:, 1:] (double label-shift risk).",
                    "Verify talker.text_projection() is invoked before training 0.6B/1.7B checkpoints.",
                    "Base Qwen3-TTS has no native Polish language support."
                ],
                "commandTemplate": format!(
                    "python sft_12hz.py --init_model_path Qwen/Qwen3-TTS-12Hz-1.7B-Base --output_model_path {} --train_jsonl <train_with_codes.jsonl> --batch_size {} --lr 2e-6 --num_epochs {} --speaker_name {}",
                    yaml_quote(cfg.output_dir.trim()),
                    batch_size,
                    epochs,
                    yaml_quote(cfg.run_name.trim())
                )
            });
            EngineLaunchSpec {
                config_filename: "qwen3_tts_sft.json".to_string(),
                config_content: serde_json::to_string_pretty(&content).unwrap_or_default(),
                cli_flag: "",
            }
        }
        "voxcpm1" => EngineLaunchSpec {
            config_filename: "voxcpm1_lora.yaml".to_string(),
            config_content: build_voxcpm_lora_yaml(cfg),
            cli_flag: "--config_path",
        },
        "vibevoice" => {
            let content = serde_json::json!({
                "engine": "vibevoice",
                "license": "MIT",
                "runtimeLoraPrefix": "vibevoice",
                "train_manifest": train_manifest.to_string_lossy(),
                "val_manifest": val_manifest.to_string_lossy(),
                "output_dir": cfg.output_dir.trim(),
                "sample_rate": 24_000,
                "train_clips": clip_count,
                "lora_r": rank,
                "lora_alpha": alpha,
                "train_diffusion_head": false,
                "train_connectors": false,
                "learning_rate": lr,
                "epochs": epochs,
                "notes": [
                    "LM-only LoRA is default to avoid early-EOS collapse observed when jointly training diffusion_head + connectors.",
                    "audio.cpp VibeVoice requires prompts prefixed with 'Speaker 1: ' (auto-injected by Visiglot) and Qwen2.5-1.5B tokenizer files alongside raw safetensors."
                ],
                "commandTemplate": format!(
                    "python -m src.finetune_vibevoice_lora --model_name_or_path {} --lora_r {} --lora_alpha {} --lora_dropout 0.05 --train_diffusion_head False --train_connectors False --output_dir {} --bf16 True",
                    yaml_quote(cfg.base_model_path.as_deref().filter(|s| !s.trim().is_empty()).unwrap_or("microsoft/VibeVoice-1.5B")),
                    rank,
                    alpha,
                    yaml_quote(cfg.output_dir.trim())
                )
            });
            EngineLaunchSpec {
                config_filename: "vibevoice_lora.json".to_string(),
                config_content: serde_json::to_string_pretty(&content).unwrap_or_default(),
                cli_flag: "",
            }
        }
        "irodori-tts-v5" => {
            let content = format!(
                r#"# Generated by Visiglot (compatible with Aratako/Irodori-TTS v5 LoRA)
# Note: Precompute Semantic-DACVAE-Japanese-32dim latents before launching train.py.
train_manifest: {train}
val_manifest: {val}
save_dir: {out}
sample_rate: 48000
batch_size: {batch_size}
grad_accum_steps: {grad_accum}
learning_rate: {lr:.8}
epochs: {epochs}
lora:
  r: {rank}
  alpha: {alpha}
  dropout: 0.05
  save_duration_predictor: true
"#,
                train = yaml_quote(&train_manifest.to_string_lossy()),
                val = yaml_quote(&val_manifest.to_string_lossy()),
                out = yaml_quote(cfg.output_dir.trim()),
                batch_size = batch_size,
                grad_accum = grad_accum,
                lr = lr,
                epochs = epochs,
                rank = rank,
                alpha = alpha,
            );
            EngineLaunchSpec {
                config_filename: "irodori_v5_lora.yaml".to_string(),
                config_content: content,
                cli_flag: "--config",
            }
        }
        "f5-tts" => {
            let content = serde_json::json!({
                "engine": "f5-tts",
                "commercialSafe": false,
                "license": "MIT code / CC-BY-NC-4.0 weights",
                "runtimeLoraPrefix": "f5_tts",
                "train_manifest": train_manifest.to_string_lossy(),
                "val_manifest": val_manifest.to_string_lossy(),
                "output_dir": cfg.output_dir.trim(),
                "sample_rate": 24_000,
                "peak_dbfs": -1.0,
                "train_clips": clip_count,
                "lora": { "r": rank, "alpha": alpha, "target_modules": ["to_q", "to_k", "to_v"] },
                "learning_rate": lr,
                "epochs": epochs,
                "notes": [
                    "For raw safetensors in audio.cpp, point directly to model_*.safetensors and set f5_tts.vocos_path (auto-configured by Visiglot).",
                    "Use float32 for Python inference to avoid torchdiffeq.odeint bf16 timestep assertion errors."
                ],
                "commandTemplate": format!(
                    "python train_f5_lora.py --config f5_tts_lora.json --output_dir {}",
                    yaml_quote(cfg.output_dir.trim())
                )
            });
            EngineLaunchSpec {
                config_filename: "f5_tts_lora.json".to_string(),
                config_content: serde_json::to_string_pretty(&content).unwrap_or_default(),
                cli_flag: "--config",
            }
        }
        "outetts-1.0" => {
            let base_model = cfg
                .base_model_path
                .as_deref()
                .filter(|s| !s.trim().is_empty())
                .unwrap_or("OuteAI/Llama-OuteTTS-1.0-1B");
            let content = serde_json::json!({
                "engine": "outetts-1.0",
                "base_model": base_model,
                "architecture": "LlamaForCausalLM",
                "commercialSafe": false,
                "license": "CC-BY-NC-SA-4.0 (Llama-1B, audio.cpp-compatible) / Apache-2.0 (0.6B Qwen, Python-only)",
                "runtimeLoraPrefix": "outetts",
                "codec": "ibm-research/DAC.speech.v1.0 (150 tok/s)",
                "polish_native": true,
                "train_manifest": train_manifest.to_string_lossy(),
                "val_manifest": val_manifest.to_string_lossy(),
                "output_dir": cfg.output_dir.trim(),
                "sample_rate": 24_000,
                "batch_size": batch_size,
                "grad_accum": grad_accum,
                "learning_rate": lr.min(1e-5),
                "epochs": epochs,
                "lora": { "r": rank, "alpha": alpha, "dropout": 0.05 },
                "commandTemplate": format!(
                    "python train_outetts_lora.py --model {} --output_dir {} --lora_r {} --lora_alpha {}",
                    yaml_quote(base_model),
                    yaml_quote(cfg.output_dir.trim()),
                    rank,
                    alpha
                ),
                "notes": [
                    "Default base is OuteAI/Llama-OuteTTS-1.0-1B (LlamaForCausalLM) for full audio.cpp outetts.lora compatibility; OuteTTS-1.0-0.6B (Qwen3ForCausalLM) is rejected by audio.cpp.",
                    "OuteTTS 1.0 requires a 64-token recent repetition-penalty window at inference.",
                    "1B Llama variant is CC-BY-NC-SA-4.0; 0.6B Qwen variant is Apache-2.0."
                ]
            });
            EngineLaunchSpec {
                config_filename: "outetts_lora.json".to_string(),
                config_content: serde_json::to_string_pretty(&content).unwrap_or_default(),
                cli_flag: "--config",
            }
        }
        "fish-s2-pro" | "fish-drama3" => {
            let is_drama = desc.id == "fish-drama3";
            let content = serde_json::json!({
                "engine": desc.id,
                "commercialSafe": false,
                "license": desc.license,
                "runtimeLoraPrefix": desc.runtime_lora_prefix,
                "train_manifest": train_manifest.to_string_lossy(),
                "val_manifest": val_manifest.to_string_lossy(),
                "output_dir": cfg.output_dir.trim(),
                "sample_rate": 44_100,
                "epochs": epochs,
                "lora": { "r": rank, "alpha": alpha },
                "postProcess": if is_drama {
                    "Export drama3-tower-qkv-o-v1 folder (adapter.json + F32 MLX [in,r]/[r,out] adapter.safetensors, 52 tensors, <=128 MB; lora_id = SHA-256 of adapter.json bytes) for fish_drama3.lora or lora_root (streaming)."
                } else {
                    "Convert HF Qwen3 PEFT adapters (q_proj/k_proj/v_proj -> fused wqkv with exact block-diagonal fusion & alpha*3) via `python scripts/convert_fish_audio_hf_lora.py --input <adapter_dir> --output <adapter.safetensors>`, or Lightning checkpoints via tools/lora/prepare_fish_audio_adapter.py. Base weights need model_audio_cpp.safetensors.index.json + codec.safetensors (or GGUF)."
                },
                "upstreamNote": if is_drama {
                    "fishaudio/fish-speech removed training scripts in v3; Option A CPU-offloaded FP8 bsgemm-moe backbone + GPU 13L Drama3Tower LoRA fits in ~3.9 GB VRAM with ~30 GB compressed FP8 experts in host RAM (~66 GB peak RSS)."
                } else {
                    "fishaudio/fish-speech removed training scripts in v3; use a legacy fork/commit to train."
                }
            });
            EngineLaunchSpec {
                config_filename: format!("{}_lora.json", desc.id.replace('-', "_")),
                config_content: serde_json::to_string_pretty(&content).unwrap_or_default(),
                cli_flag: "--config",
            }
        }
        "qwen3-asr" => {
            let content = serde_json::json!({
                "engine": "qwen3-asr",
                "category": "asr",
                "license": "Apache-2.0",
                "runtimeLoraPrefix": "qwen3_asr",
                "polish_native": true,
                "train_manifest": train_manifest.to_string_lossy(),
                "val_manifest": val_manifest.to_string_lossy(),
                "output_dir": cfg.output_dir.trim(),
                "sample_rate": 16_000,
                "batch_size": batch_size,
                "grad_accum": grad_accum,
                "learning_rate": lr,
                "epochs": epochs,
                "lora": { "r": rank, "alpha": alpha, "dropout": 0.05 }
            });
            EngineLaunchSpec {
                config_filename: "qwen3_asr_lora.json".to_string(),
                config_content: serde_json::to_string_pretty(&content).unwrap_or_default(),
                cli_flag: "--config",
            }
        }
        "audio-flamingo" => {
            let content = serde_json::json!({
                "engine": "audio-flamingo",
                "category": "asr",
                "commercialSafe": false,
                "license": "NVIDIA OneWay Noncommercial",
                "runtimeLoraPrefix": "audio_flamingo",
                "train_manifest": train_manifest.to_string_lossy(),
                "val_manifest": val_manifest.to_string_lossy(),
                "output_dir": cfg.output_dir.trim(),
                "sample_rate": 16_000,
                "learning_rate": lr,
                "epochs": epochs,
                "lora": { "r": rank, "alpha": alpha },
                "notes": ["Keep adapter_config.json beside adapter weights for audio.cpp."]
            });
            EngineLaunchSpec {
                config_filename: "audio_flamingo_lora.json".to_string(),
                config_content: serde_json::to_string_pretty(&content).unwrap_or_default(),
                cli_flag: "--config",
            }
        }
        "ace-step-1.5" => {
            let content = serde_json::json!({
                "engine": "ace-step-1.5",
                "category": "music",
                "license": "MIT (v1.5)",
                "runtimeLoraPrefix": "ace_step",
                "train_manifest": train_manifest.to_string_lossy(),
                "output_dir": cfg.output_dir.trim(),
                "sample_rate": 48_000,
                "learning_rate": lr,
                "epochs": epochs,
                "lora": { "r": rank, "alpha": alpha, "mode": "lora_or_lokr" },
                "mergeComponentHint": "dit_turbo_weights or lm_weights"
            });
            EngineLaunchSpec {
                config_filename: "ace_step_lora.json".to_string(),
                config_content: serde_json::to_string_pretty(&content).unwrap_or_default(),
                cli_flag: "--config",
            }
        }
        "ace-music-v1-flash" => {
            let content = serde_json::json!({
                "engine": "ace-music-v1-flash",
                "category": "music",
                "commercialSafe": false,
                "license": "ACE Music v1 Flash Community (<$500k/yr, no hosted API)",
                "runtimeLoraPrefix": "ace_music",
                "expectedAdapterFilename": "hoppouai-flash-lm-lora.safetensors",
                "train_manifest": train_manifest.to_string_lossy(),
                "output_dir": cfg.output_dir.trim(),
                "sample_rate": 48_000,
                "epochs": epochs,
                "lora": { "r": rank, "alpha": alpha }
            });
            EngineLaunchSpec {
                config_filename: "ace_music_lora.json".to_string(),
                config_content: serde_json::to_string_pretty(&content).unwrap_or_default(),
                cli_flag: "--config",
            }
        }
        "yue2" => {
            let content = serde_json::json!({
                "engine": "yue2",
                "category": "music",
                "commercialSafe": false,
                "license": "Apache-2.0 code / CC-BY-NC-4.0 weights",
                "runtimeLoraOptions": ["yue2.ar_lora", "yue2.ar_lora_scale", "yue2.nar_lora", "yue2.nar_lora_scale"],
                "train_manifest": train_manifest.to_string_lossy(),
                "output_dir": cfg.output_dir.trim(),
                "sample_rate": 44_100,
                "learning_rate": lr,
                "epochs": epochs,
                "lora": { "r": rank, "alpha": alpha }
            });
            EngineLaunchSpec {
                config_filename: "yue2_lora.json".to_string(),
                config_content: serde_json::to_string_pretty(&content).unwrap_or_default(),
                cli_flag: "--config",
            }
        }
        "zonos3-mini" => {
            let content = serde_json::json!({
                "engine": "zonos3-mini",
                "status": "experimental_upstream_gap",
                "train_manifest": train_manifest.to_string_lossy(),
                "val_manifest": val_manifest.to_string_lossy(),
                "output_dir": cfg.output_dir.trim(),
                "sample_rate": 44_100,
                "epochs": epochs,
                "train_clips": clip_count,
                "gap": "Zyphra/ZONOS3_finetuning has no public CLI trainer, and audio.cpp v0.9.10-preview does not expose zonos3.lora at runtime."
            });
            EngineLaunchSpec {
                config_filename: "zonos3_lora.json".to_string(),
                config_content: serde_json::to_string_pretty(&content).unwrap_or_default(),
                cli_flag: "--config",
            }
        }
        _ => EngineLaunchSpec {
            config_filename: "voxcpm2_lora.yaml".to_string(),
            config_content: build_voxcpm_lora_yaml(cfg),
            cli_flag: "--config_path",
        },
    }
}

/// Generates an isolated `pyproject.toml` tailored to a specific training engine
/// so each engine keeps its own compatible `torch` / `transformers` dependency graph.
pub fn build_engine_pyproject_toml(engine_id: &str) -> &'static str {
    match sanitize_engine_id(engine_id).as_str() {
        "chatterbox" => {
            r#"[project]
name = "visiglot-trainer-chatterbox"
version = "0.1.0"
description = "Isolated on-demand Chatterbox LoRA training sidecar for Visiglot"
requires-python = ">=3.10,<3.13"
dependencies = [
    "torch>=2.10.0",
    "torchaudio>=2.10.0",
    "numpy>=1.26.0,<2.3.0",
    "peft>=0.17.1",
    "chatterbox-tts>=0.1.2",
    "silero-vad>=6.2.0",
    "librosa>=0.11.0",
    "soundfile>=0.13.1",
    "safetensors>=0.4.5",
    "omegaconf>=2.3.0",
    "pyloudnorm>=0.1.1",
    "accelerate>=1.0.0",
]

[[tool.uv.index]]
name = "pytorch-cu128"
url = "https://download.pytorch.org/whl/cu128"
explicit = true

[tool.uv.sources]
torch = { index = "pytorch-cu128" }
torchaudio = { index = "pytorch-cu128" }
"#
        }
        "cosyvoice3" => {
            r#"[project]
name = "visiglot-trainer-cosyvoice3"
version = "0.1.0"
description = "Isolated on-demand Fun-CosyVoice3 LoRA training sidecar (Linux/WSL2/cloud recommended)"
requires-python = ">=3.10,<3.13"
dependencies = [
    "torch>=2.10.0",
    "torchaudio>=2.10.0",
    "numpy>=1.26.0,<2.3.0",
    "peft>=0.14.0",
    "safetensors>=0.4.5",
    "pyyaml>=6.0.2",
    "pyarrow>=17.0.0",
    "accelerate>=1.0.0",
]

[[tool.uv.index]]
name = "pytorch-cu128"
url = "https://download.pytorch.org/whl/cu128"
explicit = true

[tool.uv.sources]
torch = { index = "pytorch-cu128" }
torchaudio = { index = "pytorch-cu128" }
"#
        }
        "qwen3-tts-0.6b-base" | "qwen3-tts-1.7b-base" => {
            r#"[project]
name = "visiglot-trainer-qwen3-tts"
version = "0.1.0"
description = "Isolated on-demand Qwen3-TTS 1.7B Base fine-tuning sidecar for Visiglot"
requires-python = ">=3.10,<3.13"
dependencies = [
    "torch>=2.10.0",
    "torchaudio>=2.10.0",
    "numpy>=1.26.0,<2.3.0",
    "qwen-tts>=0.1.0",
    "peft>=0.14.0",
    "safetensors>=0.4.5",
    "soundfile>=0.13.1",
    "accelerate>=1.0.0",
]

[[tool.uv.index]]
name = "pytorch-cu128"
url = "https://download.pytorch.org/whl/cu128"
explicit = true

[tool.uv.sources]
torch = { index = "pytorch-cu128" }
torchaudio = { index = "pytorch-cu128" }
"#
        }
        "omnivoice" => {
            r#"[project]
name = "visiglot-trainer-omnivoice"
version = "0.1.0"
description = "Isolated OmniVoice PEFT LoRA training sidecar for Visiglot (non-commercial weights)"
requires-python = ">=3.10,<3.13"
dependencies = [
    "torch>=2.10.0",
    "torchaudio>=2.10.0",
    "numpy>=1.26.0,<2.3.0",
    "transformers>=5.3.0",
    "accelerate>=1.0.0",
    "peft>=0.20.0",
    "webdataset>=1.0.0",
    "soundfile>=0.13.1",
    "librosa>=0.10.0",
    "safetensors>=0.4.5",
    "tensorboardx>=2.6.0",
    "pydub>=0.25.1",
]

[[tool.uv.index]]
name = "pytorch-cu128"
url = "https://download.pytorch.org/whl/cu128"
explicit = true

[tool.uv.sources]
torch = { index = "pytorch-cu128" }
torchaudio = { index = "pytorch-cu128" }
"#
        }
        "zonos3-mini" => {
            r#"[project]
name = "visiglot-trainer-zonos3-mini"
version = "0.1.0"
description = "Isolated on-demand ZONOS3-Mini LoRA training sidecar for Visiglot"
requires-python = ">=3.10,<3.13"
dependencies = [
    "torch>=2.10.0",
    "torchaudio>=2.10.0",
    "numpy>=1.26.0,<2.3.0",
    "safetensors>=0.4.5",
    "pyyaml>=6.0.2",
    "accelerate>=1.0.0",
]

[[tool.uv.index]]
name = "pytorch-cu128"
url = "https://download.pytorch.org/whl/cu128"
explicit = true

[tool.uv.sources]
torch = { index = "pytorch-cu128" }
torchaudio = { index = "pytorch-cu128" }
"#
        }
        "vibevoice" => {
            r#"[project]
name = "visiglot-trainer-vibevoice"
version = "0.1.0"
description = "Isolated on-demand Microsoft VibeVoice LoRA training sidecar for Visiglot"
requires-python = ">=3.10,<3.13"
dependencies = [
    "torch>=2.10.0",
    "torchaudio>=2.10.0",
    "numpy>=1.26.0,<2.3.0",
    "peft>=0.14.0",
    "transformers>=4.51.0",
    "safetensors>=0.4.5",
    "soundfile>=0.13.1",
    "accelerate>=1.0.0",
]

[[tool.uv.index]]
name = "pytorch-cu128"
url = "https://download.pytorch.org/whl/cu128"
explicit = true

[tool.uv.sources]
torch = { index = "pytorch-cu128" }
torchaudio = { index = "pytorch-cu128" }
"#
        }
        "irodori-tts-v5" => {
            r#"[project]
name = "visiglot-trainer-irodori-v5"
version = "0.1.0"
description = "Isolated on-demand Irodori-TTS v5 LoRA training sidecar for Visiglot"
requires-python = ">=3.10,<3.13"
dependencies = [
    "torch>=2.10.0",
    "torchaudio>=2.10.0",
    "numpy>=1.26.0,<2.3.0",
    "peft>=0.14.0",
    "safetensors>=0.4.5",
    "pyyaml>=6.0.2",
    "soundfile>=0.13.1",
    "accelerate>=1.0.0",
]

[[tool.uv.index]]
name = "pytorch-cu128"
url = "https://download.pytorch.org/whl/cu128"
explicit = true

[tool.uv.sources]
torch = { index = "pytorch-cu128" }
torchaudio = { index = "pytorch-cu128" }
"#
        }
        "f5-tts" => {
            r#"[project]
name = "visiglot-trainer-f5-tts"
version = "0.1.0"
description = "Isolated on-demand F5-TTS PEFT LoRA training sidecar (CC-BY-NC-4.0 weights)"
requires-python = ">=3.10,<3.13"
dependencies = [
    "torch>=2.10.0",
    "torchaudio>=2.10.0",
    "numpy>=1.26.0,<2.3.0",
    "peft>=0.14.0",
    "safetensors>=0.4.5",
    "soundfile>=0.13.1",
    "librosa>=0.11.0",
    "accelerate>=1.0.0",
]

[[tool.uv.index]]
name = "pytorch-cu128"
url = "https://download.pytorch.org/whl/cu128"
explicit = true

[tool.uv.sources]
torch = { index = "pytorch-cu128" }
torchaudio = { index = "pytorch-cu128" }
"#
        }
        "outetts-1.0" => {
            r#"[project]
name = "visiglot-trainer-outetts"
version = "0.1.0"
description = "Isolated on-demand OuteTTS 1.0 PEFT LoRA training sidecar for Visiglot"
requires-python = ">=3.10,<3.13"
dependencies = [
    "torch>=2.10.0",
    "torchaudio>=2.10.0",
    "numpy>=1.26.0,<2.3.0",
    "peft>=0.14.0",
    "trl>=0.15.0",
    "transformers>=4.51.0",
    "safetensors>=0.4.5",
    "soundfile>=0.13.1",
    "accelerate>=1.0.0",
]

[[tool.uv.index]]
name = "pytorch-cu128"
url = "https://download.pytorch.org/whl/cu128"
explicit = true

[tool.uv.sources]
torch = { index = "pytorch-cu128" }
torchaudio = { index = "pytorch-cu128" }
"#
        }
        "fish-s2-pro" | "fish-drama3" => {
            r#"[project]
name = "visiglot-trainer-fish-audio"
version = "0.1.0"
description = "Isolated on-demand Fish Audio LoRA training sidecar (Research/Community license)"
requires-python = ">=3.10,<3.13"
dependencies = [
    "torch>=2.10.0",
    "torchaudio>=2.10.0",
    "numpy>=1.26.0,<2.3.0",
    "peft>=0.14.0",
    "omegaconf>=2.3.0",
    "safetensors>=0.4.5",
    "soundfile>=0.13.1",
    "accelerate>=1.0.0",
]

[[tool.uv.index]]
name = "pytorch-cu128"
url = "https://download.pytorch.org/whl/cu128"
explicit = true

[tool.uv.sources]
torch = { index = "pytorch-cu128" }
torchaudio = { index = "pytorch-cu128" }
"#
        }
        "qwen3-asr" => {
            r#"[project]
name = "visiglot-trainer-qwen3-asr"
version = "0.1.0"
description = "Isolated on-demand Qwen3-ASR PEFT LoRA training sidecar for Visiglot"
requires-python = ">=3.10,<3.13"
dependencies = [
    "torch>=2.10.0",
    "torchaudio>=2.10.0",
    "numpy>=1.26.0,<2.3.0",
    "peft>=0.14.0",
    "transformers>=4.51.0",
    "safetensors>=0.4.5",
    "soundfile>=0.13.1",
    "accelerate>=1.0.0",
]

[[tool.uv.index]]
name = "pytorch-cu128"
url = "https://download.pytorch.org/whl/cu128"
explicit = true

[tool.uv.sources]
torch = { index = "pytorch-cu128" }
torchaudio = { index = "pytorch-cu128" }
"#
        }
        "audio-flamingo" => {
            r#"[project]
name = "visiglot-trainer-audio-flamingo"
version = "0.1.0"
description = "Isolated on-demand Audio Flamingo PEFT LoRA training sidecar (Non-Commercial)"
requires-python = ">=3.10,<3.13"
dependencies = [
    "torch>=2.10.0",
    "torchaudio>=2.10.0",
    "numpy>=1.26.0,<2.3.0",
    "peft>=0.14.0",
    "transformers>=4.51.0",
    "safetensors>=0.4.5",
    "soundfile>=0.13.1",
    "accelerate>=1.0.0",
]

[[tool.uv.index]]
name = "pytorch-cu128"
url = "https://download.pytorch.org/whl/cu128"
explicit = true

[tool.uv.sources]
torch = { index = "pytorch-cu128" }
torchaudio = { index = "pytorch-cu128" }
"#
        }
        "ace-step-1.5" | "ace-music-v1-flash" => {
            r#"[project]
name = "visiglot-trainer-ace-music"
version = "0.1.0"
description = "Isolated on-demand ACE-Step / ACE Music LoRA & LoKr training sidecar for Visiglot"
requires-python = ">=3.10,<3.13"
dependencies = [
    "torch>=2.10.0",
    "torchaudio>=2.10.0",
    "numpy>=1.26.0,<2.3.0",
    "peft>=0.14.0",
    "safetensors>=0.4.5",
    "pyyaml>=6.0.2",
    "soundfile>=0.13.1",
    "accelerate>=1.0.0",
]

[[tool.uv.index]]
name = "pytorch-cu128"
url = "https://download.pytorch.org/whl/cu128"
explicit = true

[tool.uv.sources]
torch = { index = "pytorch-cu128" }
torchaudio = { index = "pytorch-cu128" }
"#
        }
        "yue2" => {
            r#"[project]
name = "visiglot-trainer-yue2"
version = "0.1.0"
description = "Isolated on-demand YuE2 AR/NAR LoRA training sidecar (CC-BY-NC-4.0 weights)"
requires-python = ">=3.10,<3.13"
dependencies = [
    "torch>=2.10.0",
    "torchaudio>=2.10.0",
    "numpy>=1.26.0,<2.3.0",
    "peft>=0.14.0",
    "safetensors>=0.4.5",
    "pyyaml>=6.0.2",
    "accelerate>=1.0.0",
]

[[tool.uv.index]]
name = "pytorch-cu128"
url = "https://download.pytorch.org/whl/cu128"
explicit = true

[tool.uv.sources]
torch = { index = "pytorch-cu128" }
torchaudio = { index = "pytorch-cu128" }
"#
        }
        _ => {
            r#"[project]
name = "visiglot-trainer-voxcpm2"
version = "0.1.0"
description = "Isolated on-demand VoxCPM LoRA training sidecar for Visiglot"
requires-python = ">=3.10,<3.13"
dependencies = [
    "torch>=2.10.0",
    "torchaudio>=2.10.0",
    "numpy>=1.26.0,<2.3.0",
    "safetensors>=0.4.5",
    "pyyaml>=6.0.2",
    "accelerate>=1.0.0",
    "argbind>=0.3.7",
    "voxcpm @ git+https://github.com/OpenBMB/VoxCPM.git@9d95dd132ad4c54b42ed50561ff878b18e4c75de",
]

[[tool.uv.index]]
name = "pytorch-cu128"
url = "https://download.pytorch.org/whl/cu128"
explicit = true

[tool.uv.sources]
torch = { index = "pytorch-cu128" }
torchaudio = { index = "pytorch-cu128" }
"#
        }
    }
}

/// Probes CUDA availability, Torch/CUDA/Triton versions, and GPU VRAM using the resolved
/// dual-profile runtime (`stable_cu128` or `latest_cu132`, with legacy per-engine fallback).
pub fn probe_cuda(
    app_data_dir: Option<&Path>,
    engine_id: Option<&str>,
    torch_profile: Option<&str>,
) -> CudaProbeResult {
    let sidecar_root = resolve_sidecar_dir(app_data_dir);
    let engine_dir = resolve_engine_dir(app_data_dir, engine_id.unwrap_or("voxcpm2"));
    let host_runtime = detect_host_runtime();
    let resolved_profile = resolve_torch_runtime_profile(torch_profile, &host_runtime);
    let (runtime_dir, _) =
        resolve_active_runtime_dir(&sidecar_root, &engine_dir, &resolved_profile.id);
    let Some(uv_bin) = find_uv_binary(&sidecar_root) else {
        return CudaProbeResult {
            recommended_preset: "balanced".to_string(),
            torch_profile: Some(resolved_profile.id),
            error: Some("uv binary not found".to_string()),
            ..Default::default()
        };
    };

    let py_code = "import importlib.util, json, torch; ok=torch.cuda.is_available(); props=torch.cuda.get_device_properties(0) if ok else None; print(json.dumps({'cudaAvailable': ok, 'gpuName': props.name if props else None, 'gpuVramMb': int(props.total_memory // (1024*1024)) if props else None, 'torchVersion': torch.__version__, 'cudaVersion': torch.version.cuda, 'tritonAvailable': importlib.util.find_spec('triton') is not None}))";
    let mut cmd = build_isolated_uv_command(&uv_bin, &sidecar_root, &runtime_dir);
    let output = cmd
        .env("PYTHONPATH", &runtime_dir)
        .args([
            "run",
            "--no-config",
            "--python-preference",
            "only-managed",
            "--python",
            "3.12",
            "python",
            "-c",
            py_code,
        ])
        .output();

    match output {
        Ok(out) if out.status.success() => {
            let stdout = String::from_utf8_lossy(&out.stdout);
            if let Some(last_line) = stdout.lines().rev().find(|l| l.trim().starts_with('{'))
                && let Ok(val) = serde_json::from_str::<serde_json::Value>(last_line.trim())
            {
                let cuda_available = val["cudaAvailable"].as_bool().unwrap_or(false);
                let gpu_name = val["gpuName"].as_str().map(ToOwned::to_owned);
                let gpu_vram_mb = val["gpuVramMb"].as_u64();
                let torch_version = val["torchVersion"].as_str().map(ToOwned::to_owned);
                let cuda_version = val["cudaVersion"].as_str().map(ToOwned::to_owned);
                let triton_available = val["tritonAvailable"].as_bool();
                let preset = gpu_vram_mb
                    .map(recommend_preset_for_vram)
                    .unwrap_or("low_vram")
                    .to_string();
                return CudaProbeResult {
                    cuda_available,
                    gpu_name,
                    gpu_vram_mb,
                    recommended_preset: preset,
                    torch_profile: Some(resolved_profile.id),
                    torch_version,
                    cuda_version,
                    triton_available,
                    error: None,
                };
            }
            CudaProbeResult {
                recommended_preset: "balanced".to_string(),
                torch_profile: Some(resolved_profile.id),
                error: Some(format!("Unexpected CUDA probe output: {}", stdout.trim())),
                ..Default::default()
            }
        }
        Ok(out) => CudaProbeResult {
            recommended_preset: "balanced".to_string(),
            torch_profile: Some(resolved_profile.id),
            error: Some(String::from_utf8_lossy(&out.stderr).trim().to_string()),
            ..Default::default()
        },
        Err(err) => CudaProbeResult {
            recommended_preset: "balanced".to_string(),
            torch_profile: Some(resolved_profile.id),
            error: Some(format!("Failed running CUDA probe: {err}")),
            ..Default::default()
        },
    }
}

fn emit_setup(app: Option<&AppHandle>, stage: &str, percent: f32, message: impl Into<String>) {
    if let Some(handle) = app {
        let _ = handle.emit(
            "voice-training://setup-progress",
            SetupProgressEvent {
                stage: stage.to_string(),
                percent,
                message: message.into(),
            },
        );
    }
}

/// Downloads/bootstraps the best canonical shared Torch runtime (`stable_cu128` or `latest_cu132`)
/// under `<sidecar_root>/runtimes/<profile_id>/` (with automatic `visiglot_compat_shim.py` and
/// `sitecustomize.py`), while ensuring the requested engine script is present under `engines/<id>/`.
pub async fn install_sidecar_env(
    app_data_dir: Option<PathBuf>,
    engine_id: Option<String>,
    torch_profile: Option<String>,
    app_handle: Option<AppHandle>,
) -> Result<CudaProbeResult, String> {
    let desc = resolve_engine_descriptor(engine_id.as_deref().unwrap_or("voxcpm2"));
    let sidecar_root = resolve_sidecar_dir(app_data_dir.as_deref());
    let engine_dir = resolve_engine_dir(app_data_dir.as_deref(), &desc.id);
    let host_runtime = detect_host_runtime();
    let resolved_profile = resolve_torch_runtime_profile(torch_profile.as_deref(), &host_runtime);
    let runtime_dir = resolve_runtime_dir(&sidecar_root, &resolved_profile.id);
    fs::create_dir_all(&engine_dir)
        .map_err(|e| format!("Failed creating engine sidecar dir: {e}"))?;
    fs::create_dir_all(&runtime_dir)
        .map_err(|e| format!("Failed creating runtime sidecar dir: {e}"))?;

    emit_setup(
        app_handle.as_ref(),
        "pyproject",
        10.0,
        format!(
            "Writing unified runtime {} ({}) and compatibility shim...",
            resolved_profile.id, resolved_profile.torch_version
        ),
    );
    fs::write(
        runtime_dir.join("pyproject.toml"),
        build_unified_runtime_pyproject_toml(&resolved_profile),
    )
    .map_err(|e| format!("Failed writing runtime pyproject.toml: {e}"))?;
    write_runtime_compat_shim(&runtime_dir)?;
    // Keep engine-level pyproject.toml for cloud bundle / inspection compatibility.
    fs::write(
        engine_dir.join("pyproject.toml"),
        build_engine_pyproject_toml(&desc.id),
    )
    .map_err(|e| format!("Failed writing engine pyproject.toml: {e}"))?;

    let uv_bin = if let Some(existing) = find_uv_binary(&sidecar_root) {
        existing
    } else if cfg!(windows) {
        emit_setup(
            app_handle.as_ref(),
            "download_uv",
            25.0,
            format!("Downloading pinned portable uv {UV_PINNED_VERSION} (SHA-256 verified)..."),
        );
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(120))
            .build()
            .map_err(|e| format!("Failed creating HTTP client: {e}"))?;
        let resp = client
            .get(UV_WINDOWS_ZIP_URL)
            .send()
            .await
            .map_err(|e| format!("Failed downloading uv release: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("Failed downloading uv (HTTP {})", resp.status()));
        }
        let zip_bytes = resp
            .bytes()
            .await
            .map_err(|e| format!("Failed reading uv zip bytes: {e}"))?;
        verify_sha256_hex(&zip_bytes, UV_WINDOWS_ZIP_SHA256)?;
        let bin_dir = sidecar_root.join("bin");
        fs::create_dir_all(&bin_dir)
            .map_err(|e| format!("Failed creating sidecar bin dir: {e}"))?;
        let uv_out = bin_dir.join("uv.exe");
        let cursor = std::io::Cursor::new(zip_bytes);
        let mut archive =
            zip::ZipArchive::new(cursor).map_err(|e| format!("Invalid uv zip archive: {e}"))?;
        let mut extracted = false;
        for i in 0..archive.len() {
            let mut file = archive
                .by_index(i)
                .map_err(|e| format!("Zip entry error: {e}"))?;
            if file.name().map(|n| n.ends_with("uv.exe")).unwrap_or(false) {
                let mut out_file = fs::File::create(&uv_out)
                    .map_err(|e| format!("Failed creating uv.exe: {e}"))?;
                std::io::copy(&mut file, &mut out_file)
                    .map_err(|e| format!("Failed extracting uv.exe: {e}"))?;
                extracted = true;
                break;
            }
        }
        if !extracted {
            return Err("uv.exe was not found inside the downloaded archive.".to_string());
        }
        uv_out
    } else {
        return Err(
            "uv not found on PATH. Install uv from https://docs.astral.sh/uv/ and retry."
                .to_string(),
        );
    };

    if desc.id == "voxcpm2" || desc.id == "voxcpm1" {
        let script_path = engine_dir.join(&desc.script_filename);
        if !script_path.is_file() {
            emit_setup(
                app_handle.as_ref(),
                "download_script",
                45.0,
                format!(
                    "Downloading pinned OpenBMB/VoxCPM train_voxcpm_finetune.py ({})...",
                    &VOXCPM_TRAIN_SCRIPT_COMMIT[..8]
                ),
            );
            let client = reqwest::Client::builder()
                .timeout(Duration::from_secs(60))
                .build()
                .map_err(|e| format!("Failed creating HTTP client: {e}"))?;
            let resp = client
                .get(VOXCPM_TRAIN_SCRIPT_URL)
                .send()
                .await
                .map_err(|e| format!("Failed downloading train_voxcpm_finetune.py: {e}"))?;
            if !resp.status().is_success() {
                return Err(format!(
                    "Failed downloading train_voxcpm_finetune.py (HTTP {})",
                    resp.status()
                ));
            }
            let body_bytes = resp
                .bytes()
                .await
                .map_err(|e| format!("Failed reading train_voxcpm_finetune.py: {e}"))?;
            verify_sha256_hex(&body_bytes, VOXCPM_TRAIN_SCRIPT_SHA256)?;
            fs::write(&script_path, &body_bytes)
                .map_err(|e| format!("Failed saving train_voxcpm_finetune.py: {e}"))?;
        }
    }

    emit_setup(
        app_handle.as_ref(),
        "uv_sync",
        65.0,
        format!(
            "Running uv sync for shared runtime {} (PyTorch {}, Python 3.12)...",
            resolved_profile.id, resolved_profile.torch_version
        ),
    );
    let root_sync = sidecar_root;
    let rt_sync = runtime_dir;
    let sync_res = tokio::task::spawn_blocking(move || {
        let mut cmd = build_isolated_uv_command(&uv_bin, &root_sync, &rt_sync);
        cmd.args([
            "sync",
            "--no-config",
            "--python-preference",
            "only-managed",
            "--python",
            "3.12",
        ])
        .output()
        .map_err(|e| format!("Failed running uv sync: {e}"))
    })
    .await
    .map_err(|e| format!("uv sync task failed: {e}"))??;

    if !sync_res.status.success() {
        let err_text = String::from_utf8_lossy(&sync_res.stderr);
        return Err(format!("uv sync failed: {}", err_text.trim()));
    }

    emit_setup(
        app_handle.as_ref(),
        "cuda_probe",
        90.0,
        "Probing CUDA, PyTorch, Triton, and GPU VRAM...",
    );
    let engine_id_for_probe = desc.id.clone();
    let profile_id_for_probe = resolved_profile.id.clone();
    let probe = tokio::task::spawn_blocking(move || {
        probe_cuda(
            app_data_dir.as_deref(),
            Some(&engine_id_for_probe),
            Some(&profile_id_for_probe),
        )
    })
    .await
    .map_err(|e| format!("CUDA probe task failed: {e}"))?;

    emit_setup(
        app_handle.as_ref(),
        "completed",
        100.0,
        if probe.cuda_available {
            format!(
                "[{} / {}] Ready — {} ({} MB VRAM), torch {}, triton={}, preset: {}",
                desc.id,
                resolved_profile.id,
                probe.gpu_name.as_deref().unwrap_or("CUDA GPU"),
                probe.gpu_vram_mb.unwrap_or(0),
                probe.torch_version.as_deref().unwrap_or(&resolved_profile.torch_version),
                probe.triton_available.unwrap_or(false),
                probe.recommended_preset
            )
        } else {
            format!(
                "[{} / {}] Environment installed (CUDA unavailable — consider cloud GPU).",
                desc.id, resolved_profile.id
            )
        },
    );
    Ok(probe)
}

fn parse_key_num_after(text: &str, key: &str) -> Option<f64> {
    let idx = text.find(key)?;
    let rest = text[idx + key.len()..]
        .trim_start_matches(|c: char| c == ' ' || c == '=' || c == ':');
    let num_str: String = rest
        .chars()
        .take_while(|c| c.is_ascii_digit() || *c == '.' || *c == '-' || *c == 'e' || *c == 'E')
        .collect();
    num_str.parse::<f64>().ok()
}

/// Parses stdout/stderr lines from `OpenBMB/VoxCPM/scripts/train_voxcpm_finetune.py`
/// (supports `step=120/1000`, `iter 120/1000`, `loss/diff: 0.51`, `val_loss=0.42`, etc.).
pub fn parse_training_progress_line(line: &str) -> Option<TrainingProgressEvent> {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return None;
    }

    let mut step = None;
    let mut total_steps = None;
    let mut epoch = None;
    let mut loss = None;
    let mut diff_loss = None;
    let mut val_loss = None;
    let is_val_line = trimmed.starts_with("[val]") || trimmed.contains("val_loss");

    for token in trimmed.split(|c: char| c.is_whitespace() || c == ',' || c == ';') {
        if let Some(rest) = token
            .strip_prefix("step=")
            .or_else(|| token.strip_prefix("iter="))
            .or_else(|| token.strip_prefix("step:"))
            .or_else(|| token.strip_prefix("iter:"))
        {
            if let Some((a, b)) = rest.split_once('/') {
                step = a.parse::<u64>().ok();
                total_steps = b.parse::<u64>().ok();
            } else {
                step = rest.parse::<u64>().ok();
            }
        } else if let Some(rest) = token
            .strip_prefix("epoch=")
            .or_else(|| token.strip_prefix("epoch:"))
        {
            epoch = rest.parse::<f32>().ok();
        } else if let Some(rest) = token.strip_prefix("val_loss=") {
            val_loss = rest.parse::<f64>().ok();
        } else if let Some(rest) = token.strip_prefix("loss/diff=") {
            diff_loss = rest.parse::<f64>().ok();
        } else if let Some(rest) = token.strip_prefix("loss=") {
            loss = rest.parse::<f64>().ok();
        }
    }

    // Handle real OpenBMB/VoxCPM TrainingTracker format:
    // "[train] step 25: loss/diff: 0.512345, loss/stop: 0.081234, lr: ..., epoch: 0.500000, log interval: 18.42s"
    // "[val] step 25: loss/total: 0.601234, loss/diff: 0.520000, loss/stop: 0.081234"
    // Also handles Qwen3-TTS sft_12hz.py: "Epoch 1 | Step 12 | Loss: 0.4321"
    if step.is_none()
        && let Some(pos) = trimmed
            .find("step ")
            .or_else(|| trimmed.find("Step "))
            .or_else(|| trimmed.find("iter "))
    {
        let after = trimmed[pos + 5..].trim_start();
        let tok = after.split_whitespace().next().unwrap_or_default();
        let tok_clean = tok.trim_end_matches([',', ':']);
        if let Some((a, b)) = tok_clean.split_once('/') {
            step = a.parse::<u64>().ok();
            total_steps = b.parse::<u64>().ok();
        } else {
            step = tok_clean.parse::<u64>().ok();
        }
    }
    if epoch.is_none() {
        epoch = parse_key_num_after(trimmed, "epoch")
            .or_else(|| parse_key_num_after(trimmed, "Epoch"))
            .map(|v| v as f32);
    }
    if diff_loss.is_none() {
        diff_loss = parse_key_num_after(trimmed, "loss/diff");
    }
    if val_loss.is_none() {
        val_loss = parse_key_num_after(trimmed, "val_loss")
            .or_else(|| is_val_line.then(|| parse_key_num_after(trimmed, "loss/total")).flatten());
    }
    if loss.is_none() {
        loss = parse_key_num_after(trimmed, "total_loss")
            .or_else(|| (!is_val_line).then(|| parse_key_num_after(trimmed, "loss/total")).flatten())
            .or_else(|| parse_key_num_after(trimmed, "Loss"))
            .or(diff_loss);
    }
    let log_interval_sec = parse_key_num_after(trimmed, "log interval").map(|v| v as f32);

    if step.is_none() && loss.is_none() && val_loss.is_none() && diff_loss.is_none() {
        return None;
    }

    Some(TrainingProgressEvent {
        state: "running".to_string(),
        step,
        total_steps,
        epoch,
        loss,
        diff_loss,
        val_loss,
        log_interval_sec,
        eta_sec: None,
        message: trimmed.to_string(),
    })
}

/// Keeps at most `max_keep` newest `step_*` checkpoint directories inside `output_dir`
/// (never deleting `latest/` or `qa_previews/`) so multi-hour runs do not exhaust disk space.
pub fn prune_old_checkpoints(output_dir: &Path, max_keep: usize) -> usize {
    let keep = max_keep.max(1);
    let Ok(entries) = fs::read_dir(output_dir) else {
        return 0;
    };
    let mut step_dirs: Vec<(u64, PathBuf)> = entries
        .flatten()
        .filter_map(|e| {
            let p = e.path();
            if !p.is_dir() {
                return None;
            }
            let name = p.file_name()?.to_str()?;
            let step_str = name.strip_prefix("step_")?;
            let step_num = step_str.parse::<u64>().ok()?;
            Some((step_num, p))
        })
        .collect();
    step_dirs.sort_by(|a, b| b.0.cmp(&a.0));
    let mut removed = 0usize;
    for (_, path) in step_dirs.into_iter().skip(keep) {
        if fs::remove_dir_all(&path).is_ok() {
            removed += 1;
        }
    }
    removed
}

pub struct VoiceTrainingManager {
    status: Arc<Mutex<TrainingStatus>>,
    child: Option<Arc<Mutex<Option<Child>>>>,
    stop_flag: Option<Arc<AtomicBool>>,
    dataset_cancel: Arc<AtomicBool>,
    output_dir: Option<PathBuf>,
}

impl Default for VoiceTrainingManager {
    fn default() -> Self {
        Self {
            status: Arc::new(Mutex::new(TrainingStatus::default())),
            child: None,
            stop_flag: None,
            dataset_cancel: Arc::new(AtomicBool::new(false)),
            output_dir: None,
        }
    }
}

impl VoiceTrainingManager {
    pub fn reset_dataset_cancel(&self) -> Arc<AtomicBool> {
        self.dataset_cancel.store(false, Ordering::SeqCst);
        self.dataset_cancel.clone()
    }

    pub fn cancel_dataset(&self) {
        self.dataset_cancel.store(true, Ordering::SeqCst);
    }

    pub fn status(&self) -> TrainingStatus {
        self.status
            .lock()
            .map(|s| s.clone())
            .unwrap_or_else(|_| TrainingStatus {
                state: "error".to_string(),
                last_error: Some("Training status lock poisoned".to_string()),
                ..Default::default()
            })
    }

    pub fn is_running(&self) -> bool {
        self.status
            .lock()
            .map(|s| s.state == "running" || s.state == "preparing")
            .unwrap_or(false)
    }

    pub fn stop(&mut self) -> Result<bool, String> {
        if let Some(flag) = self.stop_flag.as_ref() {
            flag.store(true, Ordering::SeqCst);
        }
        if let Some(ref out_dir) = self.output_dir {
            let _ = fs::write(out_dir.join(".stop_requested"), b"stop");
        }
        let killed = if let Some(child_arc) = self.child.take() {
            let mut guard = child_arc
                .lock()
                .map_err(|_| "Training child lock poisoned".to_string())?;
            if let Some(mut child) = guard.take() {
                let mut exited = false;
                for _ in 0..6 {
                    if let Ok(Some(_)) = child.try_wait() {
                        exited = true;
                        break;
                    }
                    std::thread::sleep(Duration::from_millis(250));
                }
                if !exited {
                    let _ = child.kill();
                    let _ = child.wait();
                }
                true
            } else {
                false
            }
        } else {
            false
        };
        if let Ok(mut st) = self.status.lock()
            && (st.state == "running" || st.state == "preparing")
        {
            st.state = "stopped".to_string();
        }
        Ok(killed)
    }

    pub fn start(
        &mut self,
        cfg: TrainingConfig,
        app_data_dir: Option<&Path>,
        shared_hf_hub_cache: Option<&Path>,
        audiocpp: &AudioCppState,
        app_handle: Option<AppHandle>,
    ) -> Result<TrainingStatus, String> {
        if self.is_running() {
            return Err("A voice training job is already running.".to_string());
        }
        if !cfg.voice_rights_confirmed {
            return Err(
                "Please confirm that you have the rights to train on this voice dataset."
                    .to_string(),
            );
        }
        let dataset_dir = PathBuf::from(cfg.dataset_dir.trim());
        let train_manifest = dataset_dir.join("train.jsonl");
        if !train_manifest.is_file() {
            return Err(format!(
                "train.jsonl not found in {}. Run Dataset Builder first.",
                dataset_dir.display()
            ));
        }
        if count_jsonl_nonempty_lines(&train_manifest).unwrap_or(0) == 0 {
            return Err(format!(
                "train.jsonl in {} is empty. Prepare at least 1 valid clip before training.",
                dataset_dir.display()
            ));
        }

        let desc = resolve_engine_descriptor(&cfg.engine_id);
        if cfg.commercial_safe_mode == Some(true) && !desc.commercial_safe {
            return Err(format!(
                "Engine '{}' ({}) is restricted or non-commercial and cannot be started while Commercial-Safe Mode is enabled.",
                desc.id, desc.license
            ));
        }
        let sidecar_root = resolve_sidecar_dir(app_data_dir);
        let engine_dir = resolve_engine_dir(app_data_dir, &desc.id);
        fs::create_dir_all(&engine_dir)
            .map_err(|e| format!("Failed creating engine sidecar dir: {e}"))?;
        let pyproject_path = engine_dir.join("pyproject.toml");
        if !pyproject_path.is_file() {
            fs::write(&pyproject_path, build_engine_pyproject_toml(&desc.id))
                .map_err(|e| format!("Failed writing engine pyproject.toml: {e}"))?;
        }

        let output_dir = PathBuf::from(cfg.output_dir.trim());
        fs::create_dir_all(&output_dir)
            .map_err(|e| format!("Failed creating training output dir: {e}"))?;
        let _ = fs::remove_file(output_dir.join(".stop_requested"));
        let launch = build_engine_launch_spec(&cfg);
        let config_path = output_dir.join(&launch.config_filename);
        fs::write(&config_path, &launch.config_content)
            .map_err(|e| format!("Failed writing training config: {e}"))?;

        let uv_bin = find_uv_binary(&sidecar_root).ok_or_else(|| {
            "uv binary not found. Click 'Install Training Env' or install uv from https://docs.astral.sh/uv/."
                .to_string()
        })?;

        let script_path = cfg
            .train_script_path
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| engine_dir.join(&desc.script_filename));
        if !script_path.is_file() {
            return Err(format!(
                "Engine '{}' ({}) training script not found at {}. Place {} from {} or provide trainScriptPath.",
                desc.id,
                desc.status,
                script_path.display(),
                desc.script_filename,
                desc.repo_url
            ));
        }

        let host_runtime = detect_host_runtime();
        let resolved_profile =
            resolve_torch_runtime_profile(cfg.torch_profile.as_deref(), &host_runtime);
        let (runtime_dir, is_unified) =
            resolve_active_runtime_dir(&sidecar_root, &engine_dir, &resolved_profile.id);
        fs::create_dir_all(&runtime_dir)
            .map_err(|e| format!("Failed creating runtime dir: {e}"))?;
        let _ = write_runtime_compat_shim(&runtime_dir);

        // Hard Memory Boundary: release any loaded audio.cpp GPU models before training!
        if let Ok(mut server) = audiocpp.lock() {
            server.stop();
        }

        let mut cmd = build_isolated_uv_command(&uv_bin, &sidecar_root, &runtime_dir);
        if let Some(hub_root) = shared_hf_hub_cache
            && hub_root.is_dir()
        {
            cmd.env("HUGGINGFACE_HUB_CACHE", hub_root);
            if hub_root
                .file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.eq_ignore_ascii_case("hub"))
                && let Some(hf_home) = hub_root.parent()
            {
                cmd.env("HF_HOME", hf_home);
            }
        }
        let (planned_steps, log_interval_hint) = {
            let clip_cnt = count_jsonl_nonempty_lines(&train_manifest).unwrap_or(1);
            let (_, _, bs, ga, _, ep) = apply_preset_defaults(&cfg);
            let (_, total) = compute_num_iters(clip_cnt, bs, ga, ep);
            let li = (total / 10).clamp(1, 25);
            (u64::from(total), f32::from(li as u16))
        };

        let mut args = vec![
            "run".to_string(),
            "--no-config".to_string(),
            "--python-preference".to_string(),
            "only-managed".to_string(),
            "--python".to_string(),
            "3.12".to_string(),
            "python".to_string(),
            script_path.to_string_lossy().into_owned(),
        ];
        if !launch.cli_flag.is_empty() {
            args.push(launch.cli_flag.to_string());
            args.push(config_path.to_string_lossy().into_owned());
        }
        cmd.args(&args)
            .env("PYTHONUTF8", "1")
            .env("PYTHONPATH", &runtime_dir)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Failed launching uv training sidecar: {e}"))?;
        let stdout = child.stdout.take();
        let stderr = child.stderr.take();

        let status_arc = self.status.clone();
        let stop_flag = Arc::new(AtomicBool::new(false));
        let child_arc = Arc::new(Mutex::new(Some(child)));
        self.stop_flag = Some(stop_flag.clone());
        self.child = Some(child_arc.clone());
        self.output_dir = Some(output_dir.clone());

        let runtime_label = if is_unified {
            resolved_profile.id.as_str()
        } else {
            "legacy-engine-venv"
        };
        let initial_status = TrainingStatus {
            state: "running".to_string(),
            run_name: Some(cfg.run_name.clone()),
            output_dir: Some(output_dir.to_string_lossy().into_owned()),
            yaml_path: Some(config_path.to_string_lossy().into_owned()),
            total_steps: Some(planned_steps),
            log_tail: vec![format!(
                "Started isolated uv training [{} | {}]: {}",
                desc.id,
                runtime_label,
                config_path.display()
            )],
            ..Default::default()
        };
        if let Ok(mut st) = status_arc.lock() {
            *st = initial_status.clone();
        }

        let handle_out = app_handle.clone();
        let status_out = status_arc.clone();
        if let Some(out) = stdout {
            std::thread::spawn(move || {
                pump_log_stream(out, &status_out, handle_out.as_ref(), log_interval_hint);
            });
        }

        let handle_err = app_handle.clone();
        let status_err = status_arc.clone();
        if let Some(err) = stderr {
            std::thread::spawn(move || {
                pump_log_stream(err, &status_err, handle_err.as_ref(), log_interval_hint);
            });
        }

        let status_wait = status_arc;
        let stop_wait = stop_flag;
        let handle_wait = app_handle;
        std::thread::spawn(move || {
            let exit = loop {
                if stop_wait.load(Ordering::SeqCst) {
                    break None;
                }
                let status = {
                    let Ok(mut guard) = child_arc.lock() else {
                        break None;
                    };
                    match guard.as_mut() {
                        Some(proc) => match proc.try_wait() {
                            Ok(Some(st)) => {
                                let _ = guard.take();
                                Some(st)
                            }
                            Ok(None) => None,
                            Err(_) => {
                                let _ = guard.take();
                                break None;
                            }
                        },
                        None => break None,
                    }
                };
                if let Some(st) = status {
                    break Some(st);
                }
                std::thread::sleep(Duration::from_millis(400));
            };

            let (next_state, code, err_msg) = if stop_wait.load(Ordering::SeqCst) {
                ("stopped", None, None)
            } else if let Some(st) = exit {
                if st.success() {
                    ("completed", st.code(), None)
                } else {
                    (
                        "error",
                        st.code(),
                        Some(format!("Trainer exited with code {:?}", st.code())),
                    )
                }
            } else {
                (
                    "error",
                    None,
                    Some("Trainer terminated unexpectedly".to_string()),
                )
            };

            if let Ok(mut guard) = status_wait.lock() {
                guard.state = next_state.to_string();
                guard.exit_code = code;
                guard.last_error = err_msg.clone();
            }

            if let Some(app) = handle_wait {
                let _ = app.emit(
                    "voice-training://progress",
                    TrainingProgressEvent {
                        state: next_state.to_string(),
                        step: None,
                        total_steps: None,
                        epoch: None,
                        loss: None,
                        diff_loss: None,
                        val_loss: None,
                        log_interval_sec: None,
                        eta_sec: None,
                        message: err_msg.unwrap_or_else(|| format!("Training {next_state}")),
                    },
                );
            }
        });

        Ok(initial_status)
    }
}

fn pump_log_stream<R: std::io::Read>(
    stream: R,
    status_arc: &Arc<Mutex<TrainingStatus>>,
    app_handle: Option<&AppHandle>,
    log_interval_steps: f32,
) {
    let reader = BufReader::new(stream);
    for line in reader.lines().map_while(Result::ok) {
        let mut parsed = parse_training_progress_line(&line);
        if let Ok(mut st) = status_arc.lock() {
            let mut tail: VecDeque<String> = st.log_tail.drain(..).collect();
            tail.push_back(line.clone());
            while tail.len() > MAX_LOG_TAIL {
                tail.pop_front();
            }
            st.log_tail = tail.into_iter().collect();
            if let Some(ref mut ev) = parsed {
                if ev.step.is_some() {
                    st.step = ev.step;
                }
                if ev.total_steps.is_some() {
                    st.total_steps = ev.total_steps;
                }
                if ev.epoch.is_some() {
                    st.epoch = ev.epoch;
                }
                if ev.loss.is_some() {
                    st.loss = ev.loss;
                }
                if ev.diff_loss.is_some() {
                    st.diff_loss = ev.diff_loss;
                }
                if ev.val_loss.is_some() {
                    st.val_loss = ev.val_loss;
                }
                if let Some(dt) = ev.log_interval_sec.filter(|v| *v > 0.0 && v.is_finite()) {
                    st.log_interval_sec = Some(dt);
                    let sec_per_step = dt / log_interval_steps.max(1.0);
                    if let (Some(cur), Some(tot)) = (st.step, st.total_steps)
                        && tot > cur
                    {
                        let eta = ((tot - cur) as f64 * f64::from(sec_per_step)).round() as u64;
                        st.eta_sec = Some(eta);
                        ev.eta_sec = Some(eta);
                    }
                }
            }
        }
        if let (Some(app), Some(ev)) = (app_handle, parsed) {
            let _ = app.emit("voice-training://progress", ev);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn isolates_engine_directories_and_sanitizes_ids() {
        let root = Path::new("C:\\AppData\\Visiglot");
        let vox = resolve_engine_dir(Some(root), "voxcpm2");
        let chat = resolve_engine_dir(Some(root), "chatterbox");
        let zonos = resolve_engine_dir(Some(root), "zonos3-mini");
        assert_ne!(vox, chat);
        assert_ne!(chat, zonos);
        assert!(vox.ends_with(Path::new("engines").join("voxcpm2")));
        assert!(chat.ends_with(Path::new("engines").join("chatterbox")));
        assert!(zonos.ends_with(Path::new("engines").join("zonos3-mini")));
        assert_eq!(sanitize_engine_id("../../evil!"), "evil");
        assert_eq!(sanitize_engine_id("qwen3-tts-1.7b-base"), "qwen3-tts-1.7b-base");
        assert_eq!(sanitize_engine_id("   "), "voxcpm2");
    }

    #[test]
    fn builds_distinct_pyproject_per_engine() {
        let vox = build_engine_pyproject_toml("voxcpm2");
        let chat = build_engine_pyproject_toml("chatterbox");
        let zonos = build_engine_pyproject_toml("zonos3-mini");
        assert!(
            vox.contains("visiglot-trainer-voxcpm2")
                && vox.contains("voxcpm @ git+https://github.com/OpenBMB/VoxCPM.git@9d95dd13")
                && vox.contains("numpy>=1.26.0,<2.3.0")
        );
        assert!(chat.contains("visiglot-trainer-chatterbox") && chat.contains("\"peft>=0.17.1\""));
        assert!(zonos.contains("visiglot-trainer-zonos3-mini"));
        // CVE-2026-24747 requires PyTorch >= 2.10.0 across all isolated venvs.
        for toml in [vox, chat, zonos] {
            assert!(toml.contains("\"torch>=2.10.0\""));
            assert!(toml.contains("\"torchaudio>=2.10.0\""));
        }
    }

    #[test]
    fn generated_yaml_locks_16khz_audiovae_contract() {
        let cfg = TrainingConfig {
            engine_id: "voxcpm2".to_string(),
            run_name: "hero".to_string(),
            dataset_dir: "C:\\data\\hero".to_string(),
            output_dir: "C:\\out\\hero".to_string(),
            base_model_path: None,
            preset: VoxCpmPreset::Balanced,
            epochs: 2,
            learning_rate: 1e-4,
            lora_rank: 32,
            lora_alpha: 32,
            batch_size: 2,
            grad_accum_steps: 8,
            valid_interval: 250,
            save_interval: 250,
            default_lora_scale: 1.0,
            voice_rights_confirmed: true,
            train_script_path: None,
            torch_profile: None,
            commercial_safe_mode: None,
        };
        let yaml = build_voxcpm_lora_yaml(&cfg);
        assert!(yaml.contains("sample_rate: 16000"));
        assert!(yaml.contains("out_sample_rate: 48000"));
        assert!(yaml.contains("enable_lm: true"));
        assert!(yaml.contains("enable_dit: true"));
        assert!(yaml.contains("enable_proj: false"));
        assert!(yaml.contains("r: 32"));
    }

    #[test]
    fn parses_training_progress_line_variants() {
        let ev = parse_training_progress_line(
            "step=120/1000, epoch=0.24, loss=0.842, loss/diff=0.511",
        )
        .expect("progress event");
        assert_eq!(ev.step, Some(120));
        assert_eq!(ev.total_steps, Some(1000));
        assert_eq!(ev.loss, Some(0.842));
        assert_eq!(ev.diff_loss, Some(0.511));

        let ev2 = parse_training_progress_line("iter 250/1000 | loss/diff: 0.412 | val_loss: 0.398")
            .expect("voxcpm format");
        assert_eq!(ev2.step, Some(250));
        assert_eq!(ev2.total_steps, Some(1000));
        assert_eq!(ev2.diff_loss, Some(0.412));
        assert_eq!(ev2.val_loss, Some(0.398));

        let ev3 = parse_training_progress_line(
            "[train] step 25: loss/diff: 0.512345, loss/stop: 0.081234, lr: 0.000100, epoch: 0.500000, grad_norm: 0.421000, log interval: 18.42s",
        )
        .expect("tracker train format");
        assert_eq!(ev3.step, Some(25));
        assert_eq!(ev3.epoch, Some(0.5));
        assert_eq!(ev3.diff_loss, Some(0.512345));
        assert_eq!(ev3.loss, Some(0.512345));
        assert_eq!(ev3.log_interval_sec, Some(18.42));

        let ev4 = parse_training_progress_line(
            "[val] step 25: loss/total: 0.601234, loss/diff: 0.520000, loss/stop: 0.081234",
        )
        .expect("tracker val format");
        assert_eq!(ev4.step, Some(25));
        assert_eq!(ev4.val_loss, Some(0.601234));
        assert_eq!(ev4.diff_loss, Some(0.52));

        let ev5 = parse_training_progress_line("Epoch 2 | Step 14 | Loss: 0.3412")
            .expect("qwen3-tts format");
        assert_eq!(ev5.epoch, Some(2.0));
        assert_eq!(ev5.step, Some(14));
        assert_eq!(ev5.loss, Some(0.3412));

        assert!(parse_training_progress_line("Loading weights...").is_none());
    }

    #[test]
    fn recommends_preset_by_vram() {
        assert_eq!(recommend_preset_for_vram(8_192), "low_vram");
        assert_eq!(recommend_preset_for_vram(16_384), "balanced");
        assert_eq!(recommend_preset_for_vram(24_576), "expressive");

        assert_eq!(
            parse_audiocpp_version("audio.cpp 0.9.10-preview\ngit: 0e4a6bba"),
            Some("0.9.10-preview".to_string())
        );
        assert_eq!(
            parse_audiocpp_version("audio.cpp 0.9.6\n"),
            Some("0.9.6".to_string())
        );
        assert!(!audiocpp_version_supports_curation("0.9.6"));
        assert!(audiocpp_version_supports_curation("0.9.9"));
        assert!(audiocpp_version_supports_curation("0.9.10-preview"));
        assert!(audiocpp_version_supports_curation("1.0.0"));
    }

    #[test]
    fn computes_real_num_iters_from_train_jsonl_and_verifies_sha256() {
        let (spe, total) = compute_num_iters(100, 2, 8, 3);
        // 100 / (2*8=16) => ceil=7 steps/epoch * 3 epochs = 21 iters
        assert_eq!(spe, 7);
        assert_eq!(total, 21);

        let tmp = tempfile::tempdir().expect("tempdir");
        let lines = (0..32)
            .map(|i| format!("{{\"audio\":\"c{i}.wav\",\"text\":\"ok\",\"duration\":4.0}}"))
            .collect::<Vec<_>>()
            .join("\n");
        fs::write(tmp.path().join("train.jsonl"), lines).expect("write jsonl");

        let cfg = TrainingConfig {
            engine_id: "voxcpm2".to_string(),
            run_name: "real_iters".to_string(),
            dataset_dir: tmp.path().to_string_lossy().into_owned(),
            output_dir: tmp.path().join("out").to_string_lossy().into_owned(),
            base_model_path: None,
            preset: VoxCpmPreset::Balanced,
            epochs: 2,
            learning_rate: 1e-4,
            lora_rank: 32,
            lora_alpha: 32,
            batch_size: 2,
            grad_accum_steps: 8,
            valid_interval: 250,
            save_interval: 250,
            default_lora_scale: 1.0,
            voice_rights_confirmed: true,
            train_script_path: None,
            torch_profile: None,
            commercial_safe_mode: None,
        };
        let yaml = build_voxcpm_lora_yaml(&cfg);
        assert!(yaml.contains("num_iters: 4"), "got:\n{yaml}");
        assert!(yaml.contains("max_steps: 4"), "got:\n{yaml}");
        assert!(yaml.contains("Auto-computed from 32 train clips"));

        let chat_cfg = TrainingConfig { engine_id: "chatterbox".to_string(), ..cfg.clone() };
        let spec = build_engine_launch_spec(&chat_cfg);
        assert_eq!(spec.config_filename, "chatterbox_train_config.py");
        assert_eq!(spec.cli_flag, "");
        assert!(spec.config_content.contains("class TrainConfig:"));
        assert!(spec.config_content.contains("is_lora: bool = True"));

        let cosy_cfg = TrainingConfig { engine_id: "cosyvoice3".to_string(), ..cfg.clone() };
        let cosy_spec = build_engine_launch_spec(&cosy_cfg);
        assert_eq!(cosy_spec.config_filename, "cosyvoice3_lora.json");
        assert!(cosy_spec.config_content.contains("train_cosyvoice3_lora.py"));
        assert!(cosy_spec.config_content.contains("cosyvoice3.lora"));

        let qwen_cfg = TrainingConfig { engine_id: "qwen3-tts-1.7b-base".to_string(), ..cfg.clone() };
        let qwen_spec = build_engine_launch_spec(&qwen_cfg);
        assert_eq!(qwen_spec.config_filename, "qwen3_tts_sft.json");
        assert_eq!(qwen_spec.cli_flag, "");
        assert!(qwen_spec.config_content.contains("\"sample_rate\": 24000"));
        assert!(qwen_spec.config_content.contains("\"lr\": 2e-6") || qwen_spec.config_content.contains("2e-6"));
        assert!(qwen_spec.config_content.contains("double label-shift"));
        assert!(qwen_spec.config_content.contains("text_projection"));

        let zonos_cfg = TrainingConfig { engine_id: "zonos3-mini".to_string(), ..cfg.clone() };
        let zonos_spec = build_engine_launch_spec(&zonos_cfg);
        assert_eq!(zonos_spec.config_filename, "zonos3_lora.json");
        assert!(zonos_spec.config_content.contains("experimental_upstream_gap"));

        // Verify checkpoint pruner keeps newest N step_* folders and preserves latest/
        let prune_dir = tmp.path().join("prune_test");
        for d in ["step_0000010", "step_0000020", "step_0000030", "latest"] {
            fs::create_dir_all(prune_dir.join(d)).expect("mkdir");
        }
        assert_eq!(prune_old_checkpoints(&prune_dir, 2), 1);
        assert!(!prune_dir.join("step_0000010").exists());
        assert!(prune_dir.join("step_0000020").exists());
        assert!(prune_dir.join("step_0000030").exists());
        assert!(prune_dir.join("latest").exists());

        // Verify all 19 engine pyproject manifests stay isolated with torch>=2.10.0 and numpy<2.3
        let all_engines = list_training_engines();
        assert_eq!(all_engines.len(), 19);
        for eng in &all_engines {
            let py = build_engine_pyproject_toml(&eng.id);
            assert!(py.contains("torch>=2.10.0"), "missing torch>=2.10.0 for {}", eng.id);
            assert!(py.contains("torchaudio>=2.10.0"), "missing torchaudio>=2.10.0 for {}", eng.id);
            assert!(py.contains("numpy>=1.26.0,<2.3.0"), "missing numpy pin for {}", eng.id);
            let spec = build_engine_launch_spec(&TrainingConfig { engine_id: eng.id.clone(), ..cfg.clone() });
            assert!(!spec.config_filename.is_empty() && !spec.config_content.is_empty(), "empty spec for {}", eng.id);
            if let Some(ref mf) = eng.merge_lora_family {
                assert!(ALLOWED_MERGE_FAMILIES.contains(&mf.as_str()), "invalid merge family {mf} for {}", eng.id);
            }
        }
        let vox1_spec = build_engine_launch_spec(&TrainingConfig { engine_id: "voxcpm1".to_string(), ..cfg.clone() });
        assert_eq!(vox1_spec.config_filename, "voxcpm1_lora.yaml");
        assert!(vox1_spec.config_content.contains("out_sample_rate: 16000"));
        assert!(build_engine_launch_spec(&TrainingConfig { engine_id: "outetts-1.0".to_string(), ..cfg.clone() }).config_content.contains("DAC.speech.v1.0"));
        assert!(build_engine_launch_spec(&TrainingConfig { engine_id: "outetts-1.0".to_string(), ..cfg.clone() }).config_content.contains("LlamaForCausalLM"));
        assert!(build_engine_launch_spec(&TrainingConfig { engine_id: "outetts-1.0".to_string(), ..cfg.clone() }).config_content.contains("OuteAI/Llama-OuteTTS-1.0-1B"));
        let vv_spec = build_engine_launch_spec(&TrainingConfig { engine_id: "vibevoice".to_string(), ..cfg.clone() });
        assert!(vv_spec.config_content.contains("\"train_diffusion_head\": false"));
        assert!(vv_spec.config_content.contains("\"train_connectors\": false"));
        assert!(vv_spec.config_content.contains("--train_diffusion_head False --train_connectors False"));
        assert!(build_engine_launch_spec(&TrainingConfig { engine_id: "f5-tts".to_string(), ..cfg.clone() }).config_content.contains("f5_tts.vocos_path"));
        assert!(build_engine_launch_spec(&TrainingConfig { engine_id: "fish-s2-pro".to_string(), ..cfg.clone() }).config_content.contains("convert_fish_audio_hf_lora.py"));
        assert!(build_engine_launch_spec(&TrainingConfig { engine_id: "yue2".to_string(), ..cfg.clone() }).config_content.contains("yue2.ar_lora"));
        assert!(build_engine_launch_spec(&TrainingConfig { engine_id: "ace-music-v1-flash".to_string(), ..cfg.clone() }).config_content.contains("hoppouai-flash-lm-lora.safetensors"));
        let q06_spec = build_engine_launch_spec(&TrainingConfig { engine_id: "qwen3-tts-0.6b-base".to_string(), ..cfg.clone() });
        assert_eq!(q06_spec.config_filename, "qwen3_tts_06b_lora.json");
        assert!(q06_spec.config_content.contains("\"max_new_tokens\": 200"));
        let ov_spec = build_engine_launch_spec(&TrainingConfig { engine_id: "omnivoice".to_string(), ..cfg.clone() });
        assert_eq!(ov_spec.config_filename, "omnivoice_lora.json");
        assert!(ov_spec.config_content.contains("\"disable_hf_kernels\": true"));
        assert!(ov_spec.config_content.contains("\"windows_webdataset_gopen_patch\": true"));

        let bundle = export_cloud_bundle(&CloudBundleRequest {
            config: cfg,
            provider: "runpod".to_string(),
            output_dir: tmp.path().join("cloud").to_string_lossy().into_owned(),
        })
        .expect("cloud bundle");
        assert!(Path::new(&bundle.script_path).is_file());
        assert!(Path::new(&bundle.pyproject_path).is_file());
        assert!(Path::new(&bundle.job_manifest_path).is_file());

        // SHA-256 verification catches tampering
        let sample = b"visiglot";
        let ok_hash = "95cf2d8f87f7c4f0a8e1d9e0f20c1a0e9a0a642f7e48f20e21b8008dc803c1b0";
        assert!(verify_sha256_hex(sample, ok_hash).is_err());
        let empty_sha256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
        assert!(verify_sha256_hex(b"", empty_sha256).is_ok());
    }

    #[test]
    fn isolated_uv_command_sets_portable_caches_and_strips_host_envs() {
        let root = Path::new("C:\\Portable\\voice-training-sidecar");
        let eng = root.join("engines").join("voxcpm2");
        let cmd = build_isolated_uv_command(&root.join("bin").join("uv.exe"), root, &eng);
        let envs: std::collections::HashMap<_, _> = cmd
            .get_envs()
            .map(|(k, v)| (k.to_string_lossy().into_owned(), v.map(|val| val.to_string_lossy().into_owned())))
            .collect();
        assert_eq!(envs.get("UV_NO_CONFIG").and_then(|v| v.as_deref()), Some("1"));
        assert_eq!(envs.get("UV_PYTHON_PREFERENCE").and_then(|v| v.as_deref()), Some("only-managed"));
        assert_eq!(envs.get("PYTHONNOUSERSITE").and_then(|v| v.as_deref()), Some("1"));
        assert!(envs.get("HF_HOME").and_then(|v| v.as_deref()).is_some_and(|p| p.contains("models_cache")));
        assert!(envs.get("TORCH_HOME").and_then(|v| v.as_deref()).is_some_and(|p| p.contains("models_cache")));
        assert_eq!(envs.get("VIRTUAL_ENV"), Some(&None));
        assert_eq!(envs.get("CONDA_PREFIX"), Some(&None));
        assert_eq!(envs.get("PYTHONPATH"), Some(&None));
    }
}

/// Merges a trained LoRA adapter into a standalone GGUF file using `0xShug0/audio.cpp`'s
/// `tools/lora/merge_lora.py` CLI (`--family <family> --base ... --adapter ... --type ... --output ...`).
pub fn export_merged_gguf(
    req: &MergedGgufExportRequest,
    app_data_dir: Option<&Path>,
) -> Result<MergedGgufExportResult, String> {
    let lora_path = Path::new(req.lora_path.trim());
    let base_path = Path::new(req.base_model_path.trim());
    let merge_script = Path::new(req.merge_script_path.trim());
    let converter = Path::new(req.audiocpp_gguf_bin.trim());
    let output_path = Path::new(req.output_gguf_path.trim());
    let family = req
        .family
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_ascii_lowercase)
        .unwrap_or_else(|| "voxcpm2".to_string());
    if !ALLOWED_MERGE_FAMILIES.contains(&family.as_str()) {
        return Err(format!(
            "Unsupported merge_lora.py family '{family}'. Allowed: {}",
            ALLOWED_MERGE_FAMILIES.join(", ")
        ));
    }

    if !lora_path.exists() {
        return Err(format!("LoRA adapter path not found: {}", lora_path.display()));
    }
    if !base_path.exists() {
        return Err(format!("Base BF16/F16 model not found: {}", base_path.display()));
    }
    if !merge_script.is_file() {
        return Err(format!("merge_lora.py not found: {}", merge_script.display()));
    }
    if !converter.is_file() {
        return Err(format!("audiocpp_gguf binary not found: {}", converter.display()));
    }
    if output_path
        .extension()
        .and_then(|e| e.to_str())
        .is_none_or(|e| !e.eq_ignore_ascii_case("gguf"))
    {
        return Err("Output path must end with .gguf".to_string());
    }
    let quant = req.quant_type.trim().to_ascii_lowercase();
    if !ALLOWED_QUANT_TYPES.contains(&quant.as_str()) {
        return Err(format!("Unsupported GGUF quantization type: {quant}"));
    }

    let sidecar_root = resolve_sidecar_dir(app_data_dir);
    let preferred_engine = list_training_engines()
        .into_iter()
        .find(|e| e.merge_lora_family.as_deref() == Some(family.as_str()))
        .map(|e| e.id)
        .unwrap_or_else(|| "voxcpm2".to_string());
    let preferred_dir = resolve_engine_dir(app_data_dir, &preferred_engine);
    let host_runtime = detect_host_runtime();
    let preferred_profile = resolve_torch_runtime_profile(None, &host_runtime);
    let (active_dir, is_unified) =
        resolve_active_runtime_dir(&sidecar_root, &preferred_dir, &preferred_profile.id);
    let engine_dir = if is_unified || active_dir.join(".venv").is_dir() {
        active_dir
    } else {
        let fallback_stable = resolve_runtime_dir(&sidecar_root, "stable_cu128");
        if fallback_stable.join(".venv").is_dir() {
            fallback_stable
        } else {
            resolve_engine_dir(app_data_dir, "voxcpm2")
        }
    };
    let uv_bin = find_uv_binary(&sidecar_root).ok_or_else(|| {
        "uv binary not found. Install a training env (e.g. VoxCPM 2) first.".to_string()
    })?;

    if let Some(parent) = output_path.parent()
        && !parent.as_os_str().is_empty()
    {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed creating output folder: {e}"))?;
    }

    let mut cmd = build_isolated_uv_command(&uv_bin, &sidecar_root, &engine_dir);
    if engine_dir.join("visiglot_compat_shim.py").is_file() {
        cmd.env("PYTHONPATH", &engine_dir);
    }
    let output = cmd
        .args([
            "run",
            "--no-config",
            "--python-preference",
            "only-managed",
            "--python",
            "3.12",
            "python",
            &merge_script.to_string_lossy(),
            "--family",
            &family,
            "--base",
            &base_path.to_string_lossy(),
            "--adapter",
            &lora_path.to_string_lossy(),
            "--type",
            &quant,
            "--converter",
            &converter.to_string_lossy(),
            "--output",
            &output_path.to_string_lossy(),
            "--overwrite",
        ])
        .output()
        .map_err(|e| format!("Failed executing merge_lora.py: {e}"))?;

    let mut tail: Vec<String> = String::from_utf8_lossy(&output.stdout)
        .lines()
        .chain(String::from_utf8_lossy(&output.stderr).lines())
        .map(ToOwned::to_owned)
        .collect();
    if tail.len() > MAX_LOG_TAIL {
        tail = tail.split_off(tail.len() - MAX_LOG_TAIL);
    }
    if !output.status.success() {
        return Err(format!(
            "merge_lora.py failed (exit {:?}): {}",
            output.status.code(),
            tail.join(" | ")
        ));
    }
    Ok(MergedGgufExportResult {
        output_gguf_path: output_path.to_string_lossy().into_owned(),
        log_tail: tail,
    })
}

/// Exports a self-contained RunPod/Modal training bundle referencing the pinned `pyproject.toml`,
/// Linux-path engine config, and `run_train.sh` launcher.
pub fn export_cloud_bundle(req: &CloudBundleRequest) -> Result<CloudBundleResult, String> {
    let provider = req.provider.trim().to_ascii_lowercase();
    let provider_clean = if provider == "modal" { "modal" } else { "runpod" };
    let desc = resolve_engine_descriptor(&req.config.engine_id);
    let bundle_dir = PathBuf::from(req.output_dir.trim()).join(format!("cloud_bundle_{provider_clean}"));
    fs::create_dir_all(&bundle_dir)
        .map_err(|e| format!("Failed creating cloud bundle dir: {e}"))?;

    let pyproject_path = bundle_dir.join("pyproject.toml");
    fs::write(&pyproject_path, build_engine_pyproject_toml(&desc.id))
        .map_err(|e| format!("Failed writing cloud pyproject.toml: {e}"))?;

    let train_clips = count_jsonl_nonempty_lines(&Path::new(req.config.dataset_dir.trim()).join("train.jsonl"));
    let (config_filename, config_content, cli_flag) = if desc.id == "voxcpm2" || desc.id == "voxcpm1" {
        (
            format!("{}_lora.yaml", desc.id),
            build_voxcpm_lora_yaml_with_paths(
                &req.config,
                "/workspace/dataset/train.jsonl",
                "/workspace/dataset/val.jsonl",
                "/workspace/output",
                train_clips,
            ),
            "--config_path",
        )
    } else {
        let mut cloud_cfg = req.config.clone();
        cloud_cfg.dataset_dir = "/workspace/dataset".to_string();
        cloud_cfg.output_dir = "/workspace/output".to_string();
        let spec = build_engine_launch_spec(&cloud_cfg);
        (spec.config_filename, spec.config_content, spec.cli_flag)
    };
    let config_path = bundle_dir.join(&config_filename);
    fs::write(&config_path, config_content)
        .map_err(|e| format!("Failed writing cloud config: {e}"))?;

    let script_fetch = if desc.id == "voxcpm2" || desc.id == "voxcpm1" {
        format!(
            "if [ ! -f \"{}\" ]; then curl -fsSL \"{}\" -o \"{}\"; echo \"{}  {}\" | sha256sum -c -; fi",
            desc.script_filename,
            VOXCPM_TRAIN_SCRIPT_URL,
            desc.script_filename,
            VOXCPM_TRAIN_SCRIPT_SHA256,
            desc.script_filename
        )
    } else {
        format!(
            "test -f \"{}\" || {{ echo \"Place {} from {} in this folder\"; exit 1; }}",
            desc.script_filename, desc.script_filename, desc.repo_url
        )
    };
    let run_sh = format!(
        r#"#!/usr/bin/env bash
set -euo pipefail
export PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True
mkdir -p /workspace/output
{script_fetch}
uv sync --python 3.12
uv run --python 3.12 python "{script}" {cli_flag} "{config}"
"#,
        script_fetch = script_fetch,
        script = desc.script_filename,
        cli_flag = cli_flag,
        config = config_filename,
    );
    let script_path = bundle_dir.join("run_train.sh");
    fs::write(&script_path, run_sh)
        .map_err(|e| format!("Failed writing run_train.sh: {e}"))?;

    let job_manifest = serde_json::json!({
        "provider": provider_clean,
        "engine": desc.id,
        "sampleRate": desc.sample_rate,
        "pinnedCommit": desc.pinned_commit,
        "recommendedExecutionTimeoutMs": 21_600_000_u64,
        "notes": if provider_clean == "runpod" {
            vec![
                "Mount a Network Volume to cache base weights across runs.",
                "Set execution_timeout_ms >= 21600000 (6h) instead of default 5m.",
                "Copy trained adapter artifacts out within 30 minutes after completion."
            ]
        } else {
            vec![
                "Mount a Modal Volume for /workspace/dataset and base model cache.",
                "Set function timeout >= 21600s (6h) for 5h dialogue datasets."
            ]
        }
    });
    let job_manifest_path = bundle_dir.join("cloud_job.json");
    fs::write(
        &job_manifest_path,
        serde_json::to_string_pretty(&job_manifest).map_err(|e| e.to_string())?,
    )
    .map_err(|e| format!("Failed writing cloud_job.json: {e}"))?;

    Ok(CloudBundleResult {
        bundle_dir: bundle_dir.to_string_lossy().into_owned(),
        config_path: config_path.to_string_lossy().into_owned(),
        script_path: script_path.to_string_lossy().into_owned(),
        pyproject_path: pyproject_path.to_string_lossy().into_owned(),
        job_manifest_path: job_manifest_path.to_string_lossy().into_owned(),
    })
}
