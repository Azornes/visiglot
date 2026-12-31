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

/// Returns the catalog of supported isolated training engines.
/// Each engine receives its own `<sidecar>/engines/<id>/.venv` to prevent
/// `torch` / `transformers` dependency conflicts while sharing `bin/uv` and `cache/`.
pub fn list_training_engines() -> Vec<TrainingEngineDescriptor> {
    vec![
        TrainingEngineDescriptor {
            id: "voxcpm2".to_string(),
            label: "VoxCPM 2 (LoRA, 48 kHz out)".to_string(),
            license: "Apache-2.0".to_string(),
            sample_rate: 16_000,
            script_filename: "train_voxcpm_finetune.py".to_string(),
            runtime_lora_supported: true,
            commercial_safe: true,
            status: "ready".to_string(),
            min_vram_gb: 12,
            repo_url: "https://github.com/OpenBMB/VoxCPM".to_string(),
            pinned_commit: Some(VOXCPM_TRAIN_SCRIPT_COMMIT.to_string()),
        },
        TrainingEngineDescriptor {
            id: "chatterbox".to_string(),
            label: "Chatterbox (Low-VRAM LoRA)".to_string(),
            license: "MIT / Apache-2.0".to_string(),
            sample_rate: 16_000,
            script_filename: "train.py".to_string(),
            runtime_lora_supported: false,
            commercial_safe: true,
            status: "experimental".to_string(),
            min_vram_gb: 8,
            repo_url: "https://github.com/gokhaneraslan/chatterbox-finetuning".to_string(),
            pinned_commit: None,
        },
        TrainingEngineDescriptor {
            id: "zonos3-mini".to_string(),
            label: "ZONOS3-Mini (LoRA, 44.1 kHz)".to_string(),
            license: "Apache-2.0".to_string(),
            sample_rate: 44_100,
            script_filename: "train.py".to_string(),
            runtime_lora_supported: false,
            commercial_safe: true,
            status: "experimental".to_string(),
            min_vram_gb: 12,
            repo_url: "https://github.com/Zyphra/ZONOS3_finetuning".to_string(),
            pinned_commit: None,
        },
    ]
}

/// Sanitizes an engine identifier so it can never escape `engines/`.
pub fn sanitize_engine_id(raw: &str) -> String {
    let cleaned: String = raw
        .trim()
        .to_ascii_lowercase()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    if cleaned.is_empty() {
        "voxcpm2".to_string()
    } else {
        cleaned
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

pub fn get_env_status(
    app_data_dir: Option<&Path>,
    audiocpp: &AudioCppState,
    engine_id: Option<&str>,
) -> TrainingEnvStatus {
    let desc = resolve_engine_descriptor(engine_id.unwrap_or("voxcpm2"));
    let sidecar_root = resolve_sidecar_dir(app_data_dir);
    let engine_dir = resolve_engine_dir(app_data_dir, &desc.id);
    let shared_cache_dir = sidecar_root.join("cache");
    let uv_path = find_uv_binary(&sidecar_root);
    let script_path = engine_dir.join(&desc.script_filename);
    let pyproject_exists = engine_dir.join("pyproject.toml").is_file();
    let venv_ready = engine_dir.join(".venv").is_dir();
    let audiocpp_installed = audiocpp
        .lock()
        .map(|s| s.is_installed())
        .unwrap_or(false);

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
        target_sample_rate: desc.sample_rate,
        cuda_available: None,
        gpu_name: None,
        gpu_vram_mb: None,
        recommended_preset: None,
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
            cfg.batch_size.max(1),
            cfg.grad_accum_steps.max(1),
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
    let base_model = cfg
        .base_model_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("openbmb/VoxCPM2");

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
    let effective_valid = cfg.valid_interval.max(25).min(num_iters.max(25));
    let effective_save = cfg.save_interval.max(25).min(num_iters.max(25));

    format!(
        r#"# Generated by Visiglot Voice Training Wizard (VoxCPM 2 LoRA)
# AudioVAE encoder contract: MUST remain 16000 Hz (decoder outputs 48 kHz)
{iters_comment}
pretrained_path: {pretrained}
train_manifest: {train}
val_manifest: {val}
save_path: {save_path}
sample_rate: 16000
out_sample_rate: 48000
batch_size: {batch_size}
grad_accum_steps: {grad_accum}
num_workers: 2
num_iters: {num_iters}
max_batch_tokens: 8192
max_grad_norm: 1.0
learning_rate: {lr:.8}
weight_decay: 0.01
warmup_steps: {warmup_steps}
log_interval: 25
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
        iters_comment = iters_comment,
        pretrained = yaml_quote(base_model),
        train = yaml_quote(train_manifest_str),
        val = yaml_quote(val_manifest_str),
        save_path = yaml_quote(save_path_str),
        batch_size = batch_size,
        grad_accum = grad_accum,
        num_iters = num_iters,
        lr = lr,
        warmup_steps = warmup_steps,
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
            let content = serde_json::json!({
                "engine": "chatterbox",
                "train_manifest": train_manifest.to_string_lossy(),
                "val_manifest": val_manifest.to_string_lossy(),
                "output_dir": cfg.output_dir.trim(),
                "sample_rate": 16_000,
                "max_duration_sec": 15.0,
                "epochs": epochs,
                "train_clips": clip_count,
                "batch_size": batch_size,
                "grad_accum_steps": grad_accum,
                "learning_rate": lr,
                "bf16": true,
                "gradient_checkpointing": true,
                "lora": {
                    "r": rank,
                    "alpha": alpha,
                    "dropout": 0.05
                }
            });
            EngineLaunchSpec {
                config_filename: "chatterbox_lora.json".to_string(),
                config_content: serde_json::to_string_pretty(&content).unwrap_or_default(),
                cli_flag: "--config",
            }
        }
        "zonos3-mini" => {
            let content = serde_json::json!({
                "engine": "zonos3-mini",
                "train_manifest": train_manifest.to_string_lossy(),
                "val_manifest": val_manifest.to_string_lossy(),
                "output_dir": cfg.output_dir.trim(),
                "sample_rate": 44_100,
                "epochs": epochs,
                "train_clips": clip_count,
                "batch_size": batch_size,
                "grad_accum_steps": grad_accum,
                "learning_rate": lr,
                "lora": {
                    "r": rank.max(64),
                    "alpha": alpha.max(64),
                    "dropout": 0.0
                }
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
    "peft>=0.12.0",
    "safetensors>=0.4.5",
    "transformers>=4.46.0,<4.52.0",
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
        "zonos3-mini" => {
            r#"[project]
name = "visiglot-trainer-zonos3-mini"
version = "0.1.0"
description = "Isolated on-demand ZONOS3-Mini LoRA training sidecar for Visiglot"
requires-python = ">=3.10,<3.13"
dependencies = [
    "torch>=2.10.0",
    "torchaudio>=2.10.0",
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
description = "Isolated on-demand VoxCPM 2 LoRA training sidecar for Visiglot"
requires-python = ">=3.10,<3.13"
dependencies = [
    "torch>=2.10.0",
    "torchaudio>=2.10.0",
    "safetensors>=0.4.5",
    "pyyaml>=6.0.2",
    "accelerate>=1.0.0",
    "argbind>=0.3.7",
    "voxcpm",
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

/// Probes CUDA availability and GPU VRAM using the isolated engine's `uv` environment.
pub fn probe_cuda(app_data_dir: Option<&Path>, engine_id: Option<&str>) -> CudaProbeResult {
    let sidecar_root = resolve_sidecar_dir(app_data_dir);
    let engine_dir = resolve_engine_dir(app_data_dir, engine_id.unwrap_or("voxcpm2"));
    let Some(uv_bin) = find_uv_binary(&sidecar_root) else {
        return CudaProbeResult {
            recommended_preset: "balanced".to_string(),
            error: Some("uv binary not found".to_string()),
            ..Default::default()
        };
    };

    let py_code = "import json, torch; ok=torch.cuda.is_available(); props=torch.cuda.get_device_properties(0) if ok else None; print(json.dumps({'cudaAvailable': ok, 'gpuName': props.name if props else None, 'gpuVramMb': int(props.total_memory // (1024*1024)) if props else None}))";
    let mut cmd = build_isolated_uv_command(&uv_bin, &sidecar_root, &engine_dir);
    let output = cmd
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
                let preset = gpu_vram_mb
                    .map(recommend_preset_for_vram)
                    .unwrap_or("low_vram")
                    .to_string();
                return CudaProbeResult {
                    cuda_available,
                    gpu_name,
                    gpu_vram_mb,
                    recommended_preset: preset,
                    error: None,
                };
            }
            CudaProbeResult {
                recommended_preset: "balanced".to_string(),
                error: Some(format!("Unexpected CUDA probe output: {}", stdout.trim())),
                ..Default::default()
            }
        }
        Ok(out) => CudaProbeResult {
            recommended_preset: "balanced".to_string(),
            error: Some(String::from_utf8_lossy(&out.stderr).trim().to_string()),
            ..Default::default()
        },
        Err(err) => CudaProbeResult {
            recommended_preset: "balanced".to_string(),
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

/// Downloads/bootstraps an isolated per-engine `uv` environment under
/// `<sidecar_root>/engines/<engine_id>/` while sharing `bin/uv`, Python installs, and wheel cache.
pub async fn install_sidecar_env(
    app_data_dir: Option<PathBuf>,
    engine_id: Option<String>,
    app_handle: Option<AppHandle>,
) -> Result<CudaProbeResult, String> {
    let desc = resolve_engine_descriptor(engine_id.as_deref().unwrap_or("voxcpm2"));
    let sidecar_root = resolve_sidecar_dir(app_data_dir.as_deref());
    let engine_dir = resolve_engine_dir(app_data_dir.as_deref(), &desc.id);
    fs::create_dir_all(&engine_dir)
        .map_err(|e| format!("Failed creating engine sidecar dir: {e}"))?;

    emit_setup(
        app_handle.as_ref(),
        "pyproject",
        10.0,
        format!("Writing isolated pyproject.toml for {}...", desc.id),
    );
    fs::write(
        engine_dir.join("pyproject.toml"),
        build_engine_pyproject_toml(&desc.id),
    )
    .map_err(|e| format!("Failed writing pyproject.toml: {e}"))?;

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

    if desc.id == "voxcpm2" {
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
        format!("Running isolated uv sync for {} (Python 3.12)...", desc.id),
    );
    let root_sync = sidecar_root;
    let eng_sync = engine_dir;
    let sync_res = tokio::task::spawn_blocking(move || {
        let mut cmd = build_isolated_uv_command(&uv_bin, &root_sync, &eng_sync);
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
        "Probing CUDA and GPU VRAM...",
    );
    let engine_id_for_probe = desc.id.clone();
    let probe = tokio::task::spawn_blocking(move || {
        probe_cuda(app_data_dir.as_deref(), Some(&engine_id_for_probe))
    })
    .await
    .map_err(|e| format!("CUDA probe task failed: {e}"))?;

    emit_setup(
        app_handle.as_ref(),
        "completed",
        100.0,
        if probe.cuda_available {
            format!(
                "[{}] Ready — {} ({} MB VRAM), preset: {}",
                desc.id,
                probe.gpu_name.as_deref().unwrap_or("CUDA GPU"),
                probe.gpu_vram_mb.unwrap_or(0),
                probe.recommended_preset
            )
        } else {
            format!(
                "[{}] Environment installed (CUDA unavailable — consider cloud GPU).",
                desc.id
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

    if step.is_none()
        && let Some(pos) = trimmed.find("iter ")
    {
        let after = trimmed[pos + 5..].trim_start();
        let tok = after.split_whitespace().next().unwrap_or_default();
        if let Some((a, b)) = tok.split_once('/') {
            step = a.parse::<u64>().ok();
            total_steps = b.trim_end_matches([',', ':']).parse::<u64>().ok();
        }
    }
    if diff_loss.is_none() {
        diff_loss = parse_key_num_after(trimmed, "loss/diff");
    }
    if val_loss.is_none() {
        val_loss = parse_key_num_after(trimmed, "val_loss");
    }
    if loss.is_none() {
        loss = parse_key_num_after(trimmed, "total_loss").or(diff_loss);
    }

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
        message: trimmed.to_string(),
    })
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

        // Hard Memory Boundary: release any loaded audio.cpp GPU models before training!
        if let Ok(mut server) = audiocpp.lock() {
            server.stop();
        }

        let mut cmd = build_isolated_uv_command(&uv_bin, &sidecar_root, &engine_dir);
        cmd.args([
            "run",
            "--no-config",
            "--python-preference",
            "only-managed",
            "--python",
            "3.12",
            "python",
            &script_path.to_string_lossy(),
            launch.cli_flag,
            &config_path.to_string_lossy(),
        ])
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

        let initial_status = TrainingStatus {
            state: "running".to_string(),
            run_name: Some(cfg.run_name.clone()),
            output_dir: Some(output_dir.to_string_lossy().into_owned()),
            yaml_path: Some(config_path.to_string_lossy().into_owned()),
            log_tail: vec![format!(
                "Started isolated uv training [{}]: {}",
                desc.id,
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
                pump_log_stream(out, &status_out, handle_out.as_ref());
            });
        }

        let handle_err = app_handle.clone();
        let status_err = status_arc.clone();
        if let Some(err) = stderr {
            std::thread::spawn(move || {
                pump_log_stream(err, &status_err, handle_err.as_ref());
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
) {
    let reader = BufReader::new(stream);
    for line in reader.lines().map_while(Result::ok) {
        let parsed = parse_training_progress_line(&line);
        if let Ok(mut st) = status_arc.lock() {
            let mut tail: VecDeque<String> = st.log_tail.drain(..).collect();
            tail.push_back(line.clone());
            while tail.len() > MAX_LOG_TAIL {
                tail.pop_front();
            }
            st.log_tail = tail.into_iter().collect();
            if let Some(ref ev) = parsed {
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
        assert_eq!(sanitize_engine_id("   "), "voxcpm2");
    }

    #[test]
    fn builds_distinct_pyproject_per_engine() {
        let vox = build_engine_pyproject_toml("voxcpm2");
        let chat = build_engine_pyproject_toml("chatterbox");
        let zonos = build_engine_pyproject_toml("zonos3-mini");
        assert!(vox.contains("visiglot-trainer-voxcpm2") && vox.contains("\"voxcpm\""));
        assert!(chat.contains("visiglot-trainer-chatterbox") && chat.contains("\"peft>=0.12.0\""));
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

        assert!(parse_training_progress_line("Loading weights...").is_none());
    }

    #[test]
    fn recommends_preset_by_vram() {
        assert_eq!(recommend_preset_for_vram(8_192), "low_vram");
        assert_eq!(recommend_preset_for_vram(16_384), "balanced");
        assert_eq!(recommend_preset_for_vram(24_576), "expressive");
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
        };
        let yaml = build_voxcpm_lora_yaml(&cfg);
        assert!(yaml.contains("num_iters: 4"), "got:\n{yaml}");
        assert!(yaml.contains("Auto-computed from 32 train clips"));

        let chat_cfg = TrainingConfig { engine_id: "chatterbox".to_string(), ..cfg.clone() };
        let spec = build_engine_launch_spec(&chat_cfg);
        assert_eq!(spec.config_filename, "chatterbox_lora.json");
        assert_eq!(spec.cli_flag, "--config");
        assert!(spec.config_content.contains("\"gradient_checkpointing\": true"));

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

/// Merges a trained VoxCPM 2 LoRA adapter into a standalone GGUF file using `0xShug0/audio.cpp`'s
/// `tools/lora/merge_lora.py` CLI (`--family voxcpm2 --base ... --adapter ... --type ... --output ...`).
pub fn export_merged_gguf(
    req: &MergedGgufExportRequest,
    app_data_dir: Option<&Path>,
) -> Result<MergedGgufExportResult, String> {
    let lora_path = Path::new(req.lora_path.trim());
    let base_path = Path::new(req.base_model_path.trim());
    let merge_script = Path::new(req.merge_script_path.trim());
    let converter = Path::new(req.audiocpp_gguf_bin.trim());
    let output_path = Path::new(req.output_gguf_path.trim());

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
    let engine_dir = resolve_engine_dir(app_data_dir, "voxcpm2");
    let uv_bin = find_uv_binary(&sidecar_root).ok_or_else(|| {
        "uv binary not found. Install the VoxCPM 2 training env first.".to_string()
    })?;

    if let Some(parent) = output_path.parent()
        && !parent.as_os_str().is_empty()
    {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed creating output folder: {e}"))?;
    }

    let mut cmd = build_isolated_uv_command(&uv_bin, &sidecar_root, &engine_dir);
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
            "voxcpm2",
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
    let (config_filename, config_content, cli_flag) = if desc.id == "voxcpm2" {
        (
            "voxcpm2_lora.yaml".to_string(),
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

    let script_fetch = if desc.id == "voxcpm2" {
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
