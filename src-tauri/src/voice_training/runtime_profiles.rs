//! Smart dual-profile PyTorch runtime resolver (`stable_cu128` and `latest_cu132`)
//! plus unified `visiglot_compat_shim.py` / `sitecustomize.py` so all 17 LoRA engines
//! share just two canonical Torch installations instead of 17 separate ~2.5 GB venvs.

use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
};

use serde::{Deserialize, Serialize};

pub const PROFILE_AUTO: &str = "auto";
pub const PROFILE_STABLE_CU128: &str = "stable_cu128";
pub const PROFILE_LATEST_CU132: &str = "latest_cu132";

pub const STABLE_TORCH_VERSION: &str = "2.11.0";
pub const STABLE_TORCHAUDIO_VERSION: &str = "2.11.0";
pub const STABLE_TORCHVISION_VERSION: &str = "0.26.0";
pub const STABLE_CUDA_TAG: &str = "cu128";

pub const LATEST_TORCH_VERSION: &str = "2.16.0";
pub const LATEST_TORCHAUDIO_VERSION: &str = "2.11.1";
pub const LATEST_TORCHVISION_VERSION: &str = "0.29.1";
pub const LATEST_CUDA_TAG: &str = "cu132";
pub const LATEST_TRITON_WINDOWS_SPEC: &str = ">=3.9.0,<3.10.0";

pub const SHARED_TRANSFORMERS_VERSION: &str = "5.27.1";
pub const SHARED_PEFT_VERSION: &str = "0.22.0";
pub const SHARED_DIFFUSERS_SPEC: &str = ">=0.37.1,<0.45.0";
pub const SHARED_NUMPY_SPEC: &str = ">=1.26.0,<2.3.0";
pub const SHARED_PROTOBUF_SPEC: &str = ">=6.31.1";
pub const SHARED_SETUPTOOLS_SPEC: &str = ">=75.0.0,<81.0.0";
pub const VOXCPM_GIT_SPEC: &str =
    "voxcpm @ git+https://github.com/OpenBMB/VoxCPM.git@9d95dd132ad4c54b42ed50561ff878b18e4c75de";
pub const DACVAE_GIT_SPEC: &str =
    "dacvae @ git+https://github.com/facebookresearch/dacvae@414c20785fc3a28373073ea8ef7a1316eeeaca6e";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HostRuntimeInfo {
    pub gpu_name: Option<String>,
    pub gpu_vram_mb: Option<u64>,
    pub driver_version: Option<String>,
    pub max_cuda_version: Option<String>,
    pub recommended_profile: String,
    pub os: String,
    pub detection_source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TorchRuntimeProfileDescriptor {
    pub id: String,
    pub label: String,
    pub tier: String,
    pub torch_version: String,
    pub torchaudio_version: String,
    pub torchvision_version: String,
    pub cuda_tag: String,
    pub min_cuda_version: String,
    pub transformers_version: String,
    pub peft_version: String,
    pub triton_windows: bool,
    pub index_url: String,
    pub notes: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeProfileStatus {
    pub descriptor: TorchRuntimeProfileDescriptor,
    pub runtime_dir: String,
    pub venv_ready: bool,
    pub shim_ready: bool,
    pub compatible_with_host: bool,
}

/// Parses a `major.minor` CUDA version string into `(major, minor)`.
pub fn parse_cuda_major_minor(raw: &str) -> Option<(u32, u32)> {
    let trimmed = raw.trim();
    let mut parts = trimmed.split('.');
    let maj = parts.next()?.trim().parse::<u32>().ok()?;
    let min_str: String = parts
        .next()?
        .chars()
        .take_while(|c| c.is_ascii_digit())
        .collect();
    let min = min_str.parse::<u32>().ok()?;
    Some((maj, min))
}

/// Returns `true` when `detected` CUDA version meets or exceeds `required` (`major.minor`).
pub fn cuda_version_at_least(detected: &str, required: &str) -> bool {
    match (parse_cuda_major_minor(detected), parse_cuda_major_minor(required)) {
        (Some((dm, dn)), Some((rm, rn))) => (dm, dn) >= (rm, rn),
        _ => false,
    }
}

/// Canonical list of the two supported PyTorch LoRA training runtimes.
pub fn list_torch_runtime_profiles() -> Vec<TorchRuntimeProfileDescriptor> {
    vec![
        TorchRuntimeProfileDescriptor {
            id: PROFILE_STABLE_CU128.to_string(),
            label: format!("Stable — PyTorch {STABLE_TORCH_VERSION} + CUDA 12.8"),
            tier: "stable".to_string(),
            torch_version: format!("{STABLE_TORCH_VERSION}+{STABLE_CUDA_TAG}"),
            torchaudio_version: format!("{STABLE_TORCHAUDIO_VERSION}+{STABLE_CUDA_TAG}"),
            torchvision_version: format!("{STABLE_TORCHVISION_VERSION}+{STABLE_CUDA_TAG}"),
            cuda_tag: STABLE_CUDA_TAG.to_string(),
            min_cuda_version: "12.8".to_string(),
            transformers_version: SHARED_TRANSFORMERS_VERSION.to_string(),
            peft_version: SHARED_PEFT_VERSION.to_string(),
            triton_windows: false,
            index_url: "https://download.pytorch.org/whl/cu128".to_string(),
            notes: "Universal stable profile for CUDA 12.8+ drivers. Verified with pure-PyTorch fallback shim (no Triton required on Windows).".to_string(),
        },
        TorchRuntimeProfileDescriptor {
            id: PROFILE_LATEST_CU132.to_string(),
            label: format!("Latest — PyTorch {LATEST_TORCH_VERSION} + CUDA 13.2"),
            tier: "latest".to_string(),
            torch_version: format!("{LATEST_TORCH_VERSION}+{LATEST_CUDA_TAG}"),
            torchaudio_version: format!("{LATEST_TORCHAUDIO_VERSION}+{LATEST_CUDA_TAG}"),
            torchvision_version: format!("{LATEST_TORCHVISION_VERSION}+{LATEST_CUDA_TAG}"),
            cuda_tag: LATEST_CUDA_TAG.to_string(),
            min_cuda_version: "13.2".to_string(),
            transformers_version: SHARED_TRANSFORMERS_VERSION.to_string(),
            peft_version: SHARED_PEFT_VERSION.to_string(),
            triton_windows: true,
            index_url: "https://download.pytorch.org/whl/cu132".to_string(),
            notes: "Newest stable CUDA 13.2 stack for modern NVIDIA drivers (CUDA >= 13.2). Includes triton-windows 3.9 for accelerated kernels with automatic pure-PyTorch fallback.".to_string(),
        },
    ]
}

/// Normalizes a user-requested profile ID (`auto`, `stable_cu128`, `latest_cu132`).
pub fn normalize_requested_profile(raw: Option<&str>) -> String {
    match raw.map(|s| s.trim().to_ascii_lowercase()).as_deref() {
        Some(PROFILE_STABLE_CU128) | Some("stable") | Some("cu128") => {
            PROFILE_STABLE_CU128.to_string()
        }
        Some(PROFILE_LATEST_CU132) | Some("latest") | Some("cu132") => {
            PROFILE_LATEST_CU132.to_string()
        }
        _ => PROFILE_AUTO.to_string(),
    }
}

/// Resolves the concrete runtime descriptor given user preference and host CUDA detection.
pub fn resolve_torch_runtime_profile(
    requested: Option<&str>,
    host: &HostRuntimeInfo,
) -> TorchRuntimeProfileDescriptor {
    let profiles = list_torch_runtime_profiles();
    let target_id = match normalize_requested_profile(requested).as_str() {
        PROFILE_STABLE_CU128 => PROFILE_STABLE_CU128,
        PROFILE_LATEST_CU132 => PROFILE_LATEST_CU132,
        _ => host.recommended_profile.as_str(),
    };
    profiles
        .into_iter()
        .find(|p| p.id == target_id)
        .unwrap_or_else(|| list_torch_runtime_profiles().remove(0))
}

fn extract_version_after(haystack: &str, needle: &str) -> Option<String> {
    let idx = haystack.find(needle)?;
    let rest = haystack[idx + needle.len()..].trim_start();
    let ver: String = rest
        .chars()
        .take_while(|c| c.is_ascii_digit() || *c == '.')
        .collect();
    if ver.is_empty() {
        None
    } else {
        Some(ver.trim_end_matches('.').to_string())
    }
}

/// Parses `nvidia-smi` banner output (supporting both `CUDA UMD Version: 13.5` on
/// newer drivers and classic `CUDA Version: 12.8`) plus optional CSV query line.
pub fn parse_nvidia_smi_banner(banner: &str, csv_line: Option<&str>) -> HostRuntimeInfo {
    let driver_version = extract_version_after(banner, "NVIDIA-SMI ")
        .or_else(|| extract_version_after(banner, "Driver Version:"));
    let max_cuda_version = extract_version_after(banner, "CUDA UMD Version:")
        .or_else(|| extract_version_after(banner, "CUDA Version:"));

    let mut gpu_name = None;
    let mut gpu_vram_mb = None;
    if let Some(line) = csv_line
        .map(str::trim)
        .filter(|l| !l.is_empty() && l.contains(','))
    {
        let mut cols = line.split(',').map(str::trim);
        if let Some(name) = cols.next().filter(|s| !s.is_empty()) {
            gpu_name = Some(name.to_string());
        }
        if let Some(mem) = cols.next().and_then(|s| s.parse::<u64>().ok()) {
            gpu_vram_mb = Some(mem);
        }
    }

    let recommended_profile = if max_cuda_version
        .as_deref()
        .is_some_and(|v| cuda_version_at_least(v, "13.2"))
    {
        PROFILE_LATEST_CU132.to_string()
    } else {
        PROFILE_STABLE_CU128.to_string()
    };

    HostRuntimeInfo {
        gpu_name,
        gpu_vram_mb,
        driver_version,
        max_cuda_version,
        recommended_profile,
        os: std::env::consts::OS.to_string(),
        detection_source: "nvidia-smi".to_string(),
    }
}

/// Detects the host NVIDIA driver, max CUDA runtime version, GPU name, and VRAM
/// without launching Python or downloading anything.
pub fn detect_host_runtime() -> HostRuntimeInfo {
    let mut banner_cmd = Command::new("nvidia-smi");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        banner_cmd.creation_flags(0x0800_0000);
    }
    let Ok(banner_out) = banner_cmd.output() else {
        return HostRuntimeInfo {
            gpu_name: None,
            gpu_vram_mb: None,
            driver_version: None,
            max_cuda_version: None,
            recommended_profile: PROFILE_STABLE_CU128.to_string(),
            os: std::env::consts::OS.to_string(),
            detection_source: "none".to_string(),
        };
    };
    if !banner_out.status.success() {
        return HostRuntimeInfo {
            gpu_name: None,
            gpu_vram_mb: None,
            driver_version: None,
            max_cuda_version: None,
            recommended_profile: PROFILE_STABLE_CU128.to_string(),
            os: std::env::consts::OS.to_string(),
            detection_source: "nvidia-smi-failed".to_string(),
        };
    }
    let banner_str = String::from_utf8_lossy(&banner_out.stdout);

    let mut csv_cmd = Command::new("nvidia-smi");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        csv_cmd.creation_flags(0x0800_0000);
    }
    let csv_str = csv_cmd
        .args([
            "--query-gpu=name,memory.total",
            "--format=csv,noheader,nounits",
        ])
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).into_owned());
    let first_csv_line = csv_str
        .as_deref()
        .and_then(|s| s.lines().find(|l| !l.trim().is_empty()));

    parse_nvidia_smi_banner(&banner_str, first_csv_line)
}

/// Canonical shared directory for a dual-profile runtime (`<sidecar_root>/runtimes/<profile_id>`).
pub fn resolve_runtime_dir(sidecar_root: &Path, profile_id: &str) -> PathBuf {
    let safe_id = match profile_id {
        PROFILE_LATEST_CU132 => PROFILE_LATEST_CU132,
        _ => PROFILE_STABLE_CU128,
    };
    sidecar_root.join("runtimes").join(safe_id)
}

/// Returns status for both canonical runtimes so the UI can show readiness & host compatibility.
pub fn list_runtime_profile_statuses(
    sidecar_root: &Path,
    host: &HostRuntimeInfo,
) -> Vec<RuntimeProfileStatus> {
    list_torch_runtime_profiles()
        .into_iter()
        .map(|descriptor| {
            let dir = resolve_runtime_dir(sidecar_root, &descriptor.id);
            let compatible_with_host = host
                .max_cuda_version
                .as_deref()
                .is_some_and(|v| cuda_version_at_least(v, &descriptor.min_cuda_version))
                || descriptor.id == PROFILE_STABLE_CU128;
            RuntimeProfileStatus {
                venv_ready: dir.join(".venv").is_dir(),
                shim_ready: dir.join("visiglot_compat_shim.py").is_file()
                    && dir.join("sitecustomize.py").is_file(),
                runtime_dir: dir.to_string_lossy().into_owned(),
                compatible_with_host,
                descriptor,
            }
        })
        .collect()
}

/// Generates a single unified `pyproject.toml` for either `stable_cu128` or `latest_cu132`,
/// carrying the shared PyTorch + Transformers + PEFT + Diffusers core and lightweight codec/audio
/// deps used across all 17 LoRA training engines.
pub fn build_unified_runtime_pyproject_toml(profile: &TorchRuntimeProfileDescriptor) -> String {
    let triton_line = if profile.triton_windows {
        format!("    \"triton-windows{LATEST_TRITON_WINDOWS_SPEC}; sys_platform == 'win32' and platform_machine == 'AMD64'\",\n")
    } else {
        String::new()
    };
    let index_name = format!("pytorch-{}", profile.cuda_tag);
    format!(
        r#"[project]
name = "visiglot-lora-runtime-{id}"
version = "0.2.0"
description = "Unified Visiglot LoRA training runtime ({label}) shared across all 17 engines"
requires-python = ">=3.12,<3.13"
dependencies = [
    "torch=={torch_ver}",
    "torchaudio=={ta_ver}",
    "torchvision=={tv_ver}",
{triton_line}    "transformers=={tf_ver}",
    "peft=={peft_ver}",
    "diffusers{diff_spec}",
    "numpy{np_spec}",
    "accelerate>=1.10.0",
    "safetensors>=0.5.3",
    "tokenizers>=0.22.0",
    "huggingface-hub>=0.36.0",
    "soundfile>=0.13.1",
    "librosa>=0.11.0",
    "scipy>=1.14.0",
    "soxr>=0.5.0",
    "omegaconf>=2.3.0",
    "pyyaml>=6.0.2",
    "pyarrow>=19.0.0",
    "datasets>=3.0.0,<4.0.0",
    "einops>=0.8.1",
    "pyloudnorm>=0.1.1",
    "num2words>=0.5.14",
    "onnx>=1.17.0",
    "onnxruntime>=1.20.0",
    "sentencepiece>=0.2.0",
    "tiktoken>=0.9.0",
    "vocos>=0.1.0",
    "ema-pytorch>=0.5.2",
    "x-transformers>=1.31.14",
    "torchdiffeq>=0.2.4",
    "loguru>=0.7.3",
    "lycoris-lora>=3.0.0",
    "lightning>=2.5.0",
    "torchdata>=0.11.0",
    "tqdm>=4.67.0",
    "argbind>=0.3.7",
    "{voxcpm_spec}",
    "qwen-asr>=0.0.6",
    "qwen-tts>=0.1.1",
    "descript-audio-codec>=1.0.0",
    "{dacvae_spec}",
    "ffmpy>=0.3.0",
    "absl-py>=2.0.0",
    "resemble-perth>=1.0.1",
    "conformer>=0.3.2",
    "s3tokenizer>=0.2.0",
    "vector-quantize-pytorch>=1.27.15",
    "pypinyin>=0.50.0",
    "jieba>=0.42.1",
    "rjieba>=0.1.0",
    "unidecode>=1.3.0",
    "pywavelets>=1.9.0",
    "tensorboard>=2.18.0",
    "matplotlib>=3.7.5",
    "setuptools{setuptools_spec}",
]

[[tool.uv.index]]
name = "{index_name}"
url = "{index_url}"
explicit = true

[tool.uv.sources]
torch = {{ index = "{index_name}" }}
torchaudio = {{ index = "{index_name}" }}
torchvision = {{ index = "{index_name}" }}

[tool.uv]
# Prevent legacy upstream packages from silently downgrading the unified runtime core
# (e.g. qwen-asr/qwen-tts pin transformers 4.57.x, descript-audiotools pins protobuf<3.20,
# and setuptools>=81 removed pkg_resources needed by resemble-perth).
override-dependencies = [
    "torch=={torch_ver}",
    "torchaudio=={ta_ver}",
    "torchvision=={tv_ver}",
    "transformers=={tf_ver}",
    "peft=={peft_ver}",
    "numpy{np_spec}",
    "protobuf{protobuf_spec}",
    "setuptools{setuptools_spec}",
]
"#,
        id = profile.id.replace('_', "-"),
        label = profile.label,
        torch_ver = profile.torch_version,
        ta_ver = profile.torchaudio_version,
        tv_ver = profile.torchvision_version,
        triton_line = triton_line,
        tf_ver = profile.transformers_version,
        peft_ver = profile.peft_version,
        diff_spec = SHARED_DIFFUSERS_SPEC,
        np_spec = SHARED_NUMPY_SPEC,
        voxcpm_spec = VOXCPM_GIT_SPEC,
        dacvae_spec = DACVAE_GIT_SPEC,
        setuptools_spec = SHARED_SETUPTOOLS_SPEC,
        protobuf_spec = SHARED_PROTOBUF_SPEC,
        index_name = index_name,
        index_url = profile.index_url,
    )
}

/// Automatic cross-version compatibility shim loaded via `sitecustomize.py` inside both
/// canonical runtimes (`stable_cu128` and `latest_cu132`).
/// Keeps upstream training repos working without manual edits:
/// 1. Replaces failing `torchaudio.load` (missing Windows `torchcodec` DLLs) with `soundfile`.
/// 2. Disables HuggingFace `hub_kernels` only when `triton` is unavailable (so `cu132` +
///    `triton-windows` uses fast kernels while `cu128` cleanly falls back to pure PyTorch).
/// 3. Bridges minor `transformers` 4.x <-> 5.x API differences (`no_init_weights`,
///    `replace_extra_special_tokens`, `TokenizersBackend`, `peft` `CAUSAL_LM` on base models).
pub const VISIGLOT_COMPAT_SHIM_PY: &str = r#""""Visiglot unified PyTorch/Transformers compatibility shim (stable_cu128 & latest_cu132)."""
from __future__ import annotations

import importlib.util
import json
import os
import sys
import types
from pathlib import Path

_INSTALLED = False


def _triton_available() -> bool:
    if os.environ.get("VISIGLOT_DISABLE_TRITON") == "1":
        return False
    return importlib.util.find_spec("triton") is not None


def _patch_hub_kernels_if_no_triton() -> None:
    # Always disable automatic remote HF Hub kernel downloads by default (both security &
    # Windows stability — kernels==0.19.3 refuses unverified publisher trust status on cu132).
    # Local triton-windows remains fully available for @triton.jit / torch.compile.
    # Users may opt in explicitly with VISIGLOT_ALLOW_HUB_KERNELS=1.
    if os.environ.get("VISIGLOT_ALLOW_HUB_KERNELS") == "1" and _triton_available():
        return
    os.environ.setdefault("USE_KERNELS", "0")
    os.environ.setdefault("TRANSFORMERS_NO_KERNELS", "1")
    try:
        import transformers.integrations.hub_kernels as hk

        hk.use_kernel_func_from_hub_with_fallback = lambda *a, **kw: (lambda fn: fn)
        hk.use_kernel_forward_from_hub = lambda *a, **kw: (lambda cls: cls)
        hk.use_kernelized_func = lambda *a, **kw: (lambda fn: fn)
    except Exception:
        pass
    try:
        import transformers.modeling_utils as mu

        mu.is_kernels_available = lambda: False
        if hasattr(mu, "PreTrainedModel") and hasattr(mu.PreTrainedModel, "set_use_kernels"):
            mu.PreTrainedModel.set_use_kernels = lambda self, *a, **kw: None  # type: ignore[method-assign]
    except Exception:
        pass


def _patch_torchaudio_load_fallback() -> None:
    try:
        import soundfile as sf
        import torch
        import torchaudio
    except Exception:
        return

    if getattr(torchaudio.load, "_visiglot_patched", False):
        return
    orig_load = torchaudio.load

    def _safe_load(filepath, *args, **kwargs):
        try:
            return orig_load(filepath, *args, **kwargs)
        except Exception as exc:
            msg = str(exc).lower()
            if "torchcodec" not in msg and "libtorchcodec" not in msg and "dll" not in msg:
                # Still fall back for standard audio formats if soundfile can read it cleanly.
                pass
            wav_np, sr = sf.read(str(filepath), dtype="float32")
            tensor = (
                torch.from_numpy(wav_np).unsqueeze(0)
                if wav_np.ndim == 1
                else torch.from_numpy(wav_np.T.copy())
            )
            return tensor, int(sr)

    _safe_load._visiglot_patched = True  # type: ignore[attr-defined]
    torchaudio.load = _safe_load


def _patch_torch_jit_script_compat() -> None:
    """Restore eager no-op @torch.jit.script removed in PyTorch 2.16+ so voxcpm,
    descript-audio-codec, and dacvae import and train cleanly in both runtimes."""
    try:
        import torch

        if not hasattr(torch, "jit"):
            return
        if not hasattr(torch.jit, "script"):
            def _eager_script(obj=None, *args, **kwargs):
                if obj is None:
                    return lambda fn: fn
                return obj

            torch.jit.script = _eager_script  # type: ignore[attr-defined]
        if not hasattr(torch.jit, "script_if_tracing"):
            torch.jit.script_if_tracing = lambda fn: fn  # type: ignore[attr-defined]
        if not hasattr(torch.jit, "unused"):
            torch.jit.unused = lambda fn: fn  # type: ignore[attr-defined]
        if not hasattr(torch.jit, "ignore"):
            torch.jit.ignore = lambda fn=None, **kw: fn if fn is not None else (lambda f: f)  # type: ignore[attr-defined]
        if not hasattr(torch.jit, "export"):
            torch.jit.export = lambda fn: fn  # type: ignore[attr-defined]
    except Exception:
        pass


def _patch_perth_watermarker_fallback() -> None:
    """Fallback to DummyWatermarker if resemble-perth could not load PerthImplicitWatermarker
    (e.g. if an external venv upgraded setuptools>=81 and removed pkg_resources)."""
    try:
        import perth

        if getattr(perth, "PerthImplicitWatermarker", None) is None and hasattr(
            perth, "DummyWatermarker"
        ):
            perth.PerthImplicitWatermarker = perth.DummyWatermarker
    except Exception:
        pass


def _patch_transformers_cross_version() -> None:
    # 0. Support both @check_model_inputs() (transformers 4.x) and @check_model_inputs (5.x)
    #    needed by qwen-asr==0.0.6 and qwen-tts==0.1.1 on transformers 5.27.1.
    try:
        import inspect
        import transformers.utils.generic as tug

        orig_check = getattr(tug, "check_model_inputs", None)
        if orig_check is not None and not getattr(orig_check, "_visiglot_patched", False):
            sig = inspect.signature(orig_check)
            params = list(sig.parameters.values())
            if len(params) == 1 and params[0].default is inspect.Parameter.empty:
                def _compat_check_model_inputs(func=None, *args, **kwargs):
                    if func is None:
                        return lambda fn: orig_check(fn)
                    return orig_check(func)

                _compat_check_model_inputs._visiglot_patched = True  # type: ignore[attr-defined]
                tug.check_model_inputs = _compat_check_model_inputs
                try:
                    import transformers.utils as tu

                    if hasattr(tu, "check_model_inputs"):
                        tu.check_model_inputs = _compat_check_model_inputs
                except Exception:
                    pass
    except Exception:
        pass

    # 0b. Allow duplicate AutoModel/AutoConfig/AutoProcessor registrations (e.g. VibeVoice
    #     custom model modules colliding with built-in transformers 5.x registry entries).
    try:
        from transformers.models.auto import auto_factory as af

        lazy_cls = getattr(af, "_LazyAutoMapping", None)
        if lazy_cls is not None and not getattr(lazy_cls.register, "_visiglot_patched", False):
            orig_lazy_reg = lazy_cls.register

            def _compat_lazy_reg(self, key, value, exist_ok=False):
                return orig_lazy_reg(self, key, value, exist_ok=True)

            _compat_lazy_reg._visiglot_patched = True  # type: ignore[attr-defined]
            lazy_cls.register = _compat_lazy_reg  # type: ignore[method-assign]

        cls = af._BaseAutoModelClass
        if not getattr(cls.register, "_visiglot_patched", False):
            orig_reg = cls.register.__func__

            @classmethod  # type: ignore[misc]
            def _compat_register(subcls, config_class, model_class, exist_ok=False):
                return orig_reg(subcls, config_class, model_class, exist_ok=True)

            _compat_register._visiglot_patched = True  # type: ignore[attr-defined]
            cls.register = _compat_register  # type: ignore[method-assign]
    except Exception:
        pass
    try:
        from transformers.models.auto import configuration_auto as ca

        cm = ca.CONFIG_MAPPING
        if not getattr(cm.register, "_visiglot_patched", False):
            orig_cm_reg = cm.register

            def _compat_cm_register(key, value, exist_ok=False):
                return orig_cm_reg(key, value, exist_ok=True)

            _compat_cm_register._visiglot_patched = True  # type: ignore[attr-defined]
            cm.register = _compat_cm_register  # type: ignore[method-assign]

        AutoConfig = ca.AutoConfig
        orig_attr = AutoConfig.__dict__.get("register")
        if orig_attr is not None and not getattr(
            getattr(orig_attr, "__func__", orig_attr), "_visiglot_patched", False
        ):
            orig_fn = orig_attr.__func__ if isinstance(orig_attr, staticmethod) else orig_attr

            def _compat_cfg_register(model_type, config, exist_ok=False):
                return orig_fn(model_type, config, exist_ok=True)

            _compat_cfg_register._visiglot_patched = True  # type: ignore[attr-defined]
            AutoConfig.register = staticmethod(_compat_cfg_register)  # type: ignore[method-assign]
    except Exception:
        pass

    # 0c. Allow Qwen3TTSTokenizerV2Encoder (qwen-tts==0.1.1) to assign None to MimiModel's
    #     read-only deprecated properties (upsample, downsample, decoder_transformer) on 5.27.1.
    try:
        import inspect
        import transformers.models.mimi.modeling_mimi as mm

        mimi_cls = getattr(mm, "MimiModel", None)
        if mimi_cls is not None:
            for _prop_name in ("upsample", "downsample", "decoder_transformer"):
                _prop = inspect.getattr_static(mimi_cls, _prop_name, None)
                if isinstance(_prop, property) and _prop.fset is None and _prop.fget is not None:
                    def _make_rw(pname, orig_get):
                        backing = f"_visiglot_override_{pname}"

                        def _getter(self):
                            if backing in self.__dict__:
                                return self.__dict__[backing]
                            return orig_get(self)

                        def _setter(self, value):
                            self.__dict__[backing] = value

                        return property(_getter, _setter)

                    setattr(mimi_cls, _prop_name, _make_rw(_prop_name, _prop.fget))
    except Exception:
        pass

    # 0e. Prevent ResidualFSQ.__init__ assertion failure under transformers 5.x meta-device
    #     initialization (e.g. ACE-Step 1.5 AceStepAudioTokenizer calls (levels_tensor > 1).all()).
    try:
        import torch
        import vector_quantize_pytorch.residual_fsq as _rfsq

        _fsq_cls = getattr(_rfsq, "ResidualFSQ", None)
        if _fsq_cls is not None and not getattr(_fsq_cls.__init__, "_visiglot_patched", False):
            _orig_fsq_init = _fsq_cls.__init__

            def _compat_fsq_init(self, *args, **kwargs):
                with torch.device("cpu"):
                    return _orig_fsq_init(self, *args, **kwargs)

            _compat_fsq_init._visiglot_patched = True  # type: ignore[attr-defined]
            _fsq_cls.__init__ = _compat_fsq_init
    except Exception:
        pass

    # 0d. Restore removed transformers.models.qwen2.tokenization_qwen2_fast alias (VibeVoice)
    #     and expose Qwen2TokenizerFast (merged into Qwen2Tokenizer in transformers 5.x).
    try:
        if "transformers.models.qwen2.tokenization_qwen2_fast" not in sys.modules:
            import transformers.models.qwen2.tokenization_qwen2 as _q2tok

            if not hasattr(_q2tok, "Qwen2TokenizerFast") and hasattr(_q2tok, "Qwen2Tokenizer"):
                _q2tok.Qwen2TokenizerFast = _q2tok.Qwen2Tokenizer  # type: ignore[attr-defined]
            sys.modules["transformers.models.qwen2.tokenization_qwen2_fast"] = _q2tok
    except Exception:
        pass

    # 0f. Restore ROPE_INIT_FUNCTIONS['default'] removed in transformers 5.x (qwen-tts==0.1.1).
    try:
        import torch
        import transformers.modeling_rope_utils as _mru

        if "default" not in _mru.ROPE_INIT_FUNCTIONS:
            _native_default = getattr(_mru, "compute_default_rope_parameters", None)

            def _visiglot_default_rope(config=None, device=None, seq_len=None, **rope_kwargs):
                if callable(_native_default):
                    return _native_default(config, device, seq_len=seq_len, **rope_kwargs)
                rope_params = getattr(config, "rope_parameters", None) or {}
                base = float(
                    rope_params.get("rope_theta")
                    if rope_params.get("rope_theta") is not None
                    else (getattr(config, "rope_theta", None) or 10000.0)
                )
                partial_raw = rope_params.get("partial_rotary_factor")
                if partial_raw is None:
                    partial_raw = getattr(config, "partial_rotary_factor", 1.0)
                partial = float(partial_raw if partial_raw is not None else 1.0)
                head_dim = getattr(config, "head_dim", None) or (
                    config.hidden_size // config.num_attention_heads
                )
                dim = int(head_dim * partial)
                inv_freq = 1.0 / (
                    base ** (torch.arange(0, dim, 2, dtype=torch.int64).to(device=device, dtype=torch.float) / dim)
                )
                return inv_freq, 1.0

            _mru.ROPE_INIT_FUNCTIONS["default"] = _visiglot_default_rope
    except Exception:
        pass

    # 0g. Guard PreTrainedConfig.validate_token_ids and restore 4.x default token-id attrs
    #     (fixes qwen-asr thinker_config init ordering and qwen-tts pad_token_id on 5.27.1).
    try:
        from transformers.configuration_utils import PreTrainedConfig

        if hasattr(PreTrainedConfig, "validate_token_ids") and not getattr(
            PreTrainedConfig.validate_token_ids, "_visiglot_patched", False
        ):
            _orig_val_tok = PreTrainedConfig.validate_token_ids

            def _compat_val_tok(self):
                try:
                    return _orig_val_tok(self)
                except AttributeError:
                    return None

            _compat_val_tok._visiglot_patched = True  # type: ignore[attr-defined]
            PreTrainedConfig.validate_token_ids = _compat_val_tok  # type: ignore[method-assign]
            _cv = getattr(PreTrainedConfig, "__class_validators__", None)
            if isinstance(_cv, list):
                PreTrainedConfig.__class_validators__ = [
                    _compat_val_tok if getattr(v, "__name__", "") == "validate_token_ids" else v
                    for v in _cv
                ]
            # Also patch PreTrainedConfig.validate wrapper so subclasses with copied validator lists stay guarded
            _orig_pc_validate = getattr(PreTrainedConfig, "validate", None)
            if _orig_pc_validate is not None and not getattr(_orig_pc_validate, "_visiglot_patched", False):
                def _compat_pc_validate(self):
                    try:
                        return _orig_pc_validate(self)
                    except AttributeError:
                        return None
                _compat_pc_validate._visiglot_patched = True  # type: ignore[attr-defined]
                _compat_pc_validate.__is_defined_by_strict_decorator__ = True  # type: ignore[attr-defined]
                PreTrainedConfig.validate = _compat_pc_validate  # type: ignore[method-assign]

        if not getattr(PreTrainedConfig.__init__, "_visiglot_patched", False):
            _orig_cfg_init = PreTrainedConfig.__init__

            def _compat_cfg_init(self, *args, **kwargs):
                _orig_cfg_init(self, *args, **kwargs)
                for _tok_attr in ("pad_token_id", "bos_token_id", "eos_token_id"):
                    if _tok_attr not in self.__dict__:
                        try:
                            object.__getattribute__(self, _tok_attr)
                        except AttributeError:
                            self.__dict__[_tok_attr] = None

            _compat_cfg_init._visiglot_patched = True  # type: ignore[attr-defined]
            PreTrainedConfig.__init__ = _compat_cfg_init  # type: ignore[method-assign]
    except Exception:
        pass

    # 0g2. Strip stale _from_auto from nested AutoModel.from_pretrained calls (qwen-tts==0.1.1)
    #      and guard PreTrainedModel.init_weights for 4.x tie_weights() signatures (VibeVoice).
    try:
        from transformers.models.auto import auto_factory as _af

        import transformers as _tf

        def _wrap_auto_fp(cls_obj):
            if cls_obj is None:
                return
            _raw_fp = cls_obj.__dict__.get("from_pretrained")
            _fn = getattr(_raw_fp, "__func__", _raw_fp) if _raw_fp is not None else cls_obj.from_pretrained.__func__
            if getattr(_fn, "_visiglot_patched", False):
                return

            def _compat_fp(subcls, pretrained_model_name_or_path, *model_args, **kwargs):
                kwargs.pop("_from_auto", None)
                return _fn(subcls, pretrained_model_name_or_path, *model_args, **kwargs)

            _compat_fp._visiglot_patched = True  # type: ignore[attr-defined]
            cls_obj.from_pretrained = classmethod(_compat_fp)  # type: ignore[method-assign]

        _wrap_auto_fp(_af._BaseAutoModelClass)
        for _cls_name in ("AutoModel", "AutoModelForCausalLM", "AutoModelForSpeechSeq2Seq"):
            _wrap_auto_fp(getattr(_tf, _cls_name, None))
    except Exception:
        pass
    try:
        import inspect as _insp
        import torch as _torch
        from transformers.modeling_utils import PreTrainedModel, get_torch_context_manager_or_global_device

        if not getattr(PreTrainedModel.init_weights, "_visiglot_patched", False):
            _orig_init_w = PreTrainedModel.init_weights

            def _compat_init_w(self):
                try:
                    return _orig_init_w(self)
                except TypeError as exc:
                    if "recompute_mapping" not in str(exc):
                        raise
                    if get_torch_context_manager_or_global_device() != _torch.device("meta"):
                        self.initialize_weights()
                    self.tie_weights()

            _compat_init_w._visiglot_patched = True  # type: ignore[attr-defined]
            PreTrainedModel.init_weights = _compat_init_w  # type: ignore[method-assign]

        _fml_raw = PreTrainedModel.__dict__.get("_finalize_model_loading")
        _orig_fml = _fml_raw.__func__ if isinstance(_fml_raw, staticmethod) else _fml_raw
        if _orig_fml is not None and not getattr(_orig_fml, "_visiglot_patched", False):
            def _compat_fml(model, load_config, loading_info):
                _orig_tw = getattr(model, "tie_weights", None)
                if callable(_orig_tw):
                    def _safe_tw(*args, **kwargs):
                        try:
                            return _orig_tw(*args, **kwargs)
                        except TypeError as exc:
                            msg = str(exc)
                            if "missing_keys" in msg or "recompute_mapping" in msg:
                                return _orig_tw()
                            raise
                    model.tie_weights = _safe_tw  # type: ignore[method-assign]
                try:
                    return _orig_fml(model, load_config, loading_info)
                finally:
                    if callable(_orig_tw) and "tie_weights" in model.__dict__:
                        del model.__dict__["tie_weights"]

            _compat_fml._visiglot_patched = True  # type: ignore[attr-defined]
            PreTrainedModel._finalize_model_loading = staticmethod(_compat_fml)  # type: ignore[method-assign]
    except Exception:
        pass

    # 0g3. Bridge transformers 5.x input_features_mask -> legacy feature_attention_mask
    #      for Qwen3ASRProcessor (qwen-asr==0.0.6).
    try:
        from transformers.processing_utils import ProcessorMixin

        if not getattr(ProcessorMixin.__call__, "_visiglot_patched", False):
            _orig_proc_call = ProcessorMixin.__call__

            def _compat_proc_call(self, *args, **kwargs):
                out = _orig_proc_call(self, *args, **kwargs)
                if (
                    type(self).__name__ == "Qwen3ASRProcessor"
                    and out is not None
                    and hasattr(out, "__contains__")
                    and "input_features_mask" in out
                    and "feature_attention_mask" not in out
                ):
                    out["feature_attention_mask"] = out["input_features_mask"]
                return out

            _compat_proc_call._visiglot_patched = True  # type: ignore[attr-defined]
            ProcessorMixin.__call__ = _compat_proc_call  # type: ignore[method-assign]
    except Exception:
        pass

    # 0g4. Wrap built-in transformers 5.x Qwen3ASRProcessor.__call__ directly
    #      (overrides ProcessorMixin.__call__, returns input_features_mask instead of feature_attention_mask).
    try:
        import transformers.models.qwen3_asr.processing_qwen3_asr as _pqa

        _q3p = getattr(_pqa, "Qwen3ASRProcessor", None)
        if _q3p is not None and not getattr(_q3p.__call__, "_visiglot_patched", False):
            _orig_q3p_call = _q3p.__call__

            def _compat_q3p_call(self, *args, **kwargs):
                out = _orig_q3p_call(self, *args, **kwargs)
                if (
                    out is not None
                    and hasattr(out, "__contains__")
                    and "input_features_mask" in out
                    and "feature_attention_mask" not in out
                ):
                    out["feature_attention_mask"] = out["input_features_mask"]
                return out

            _compat_q3p_call._visiglot_patched = True  # type: ignore[attr-defined]
            _q3p.__call__ = _compat_q3p_call  # type: ignore[method-assign]
    except Exception:
        pass

    # 0g5. Bridge transformers 4.x create_causal_mask(input_embeds=..., cache_position=..., past_key_values=...)
    #      -> transformers 5.x create_causal_mask(inputs_embeds=..., cache=...) (fixes qwen-tts==0.1.1).
    try:
        import inspect as _insp_m
        import transformers.masking_utils as _mu_mask

        for _fn_name in ("create_causal_mask", "create_sliding_window_causal_mask"):
            _orig_m = getattr(_mu_mask, _fn_name, None)
            if _orig_m is None or getattr(_orig_m, "_visiglot_patched", False):
                continue
            _sig_m = _insp_m.signature(_orig_m)
            if "inputs_embeds" in _sig_m.parameters and "input_embeds" not in _sig_m.parameters:
                def _make_mask_compat(orig_fn, has_cache_pos):
                    def _compat_mask(*args, **kwargs):
                        if "input_embeds" in kwargs and "inputs_embeds" not in kwargs:
                            kwargs["inputs_embeds"] = kwargs.pop("input_embeds")
                        if not has_cache_pos:
                            kwargs.pop("cache_position", None)
                        if "cache" not in kwargs:
                            kwargs["cache"] = kwargs.get("past_key_values", None)
                        return orig_fn(*args, **kwargs)

                    _compat_mask._visiglot_patched = True  # type: ignore[attr-defined]
                    return _compat_mask

                setattr(
                    _mu_mask,
                    _fn_name,
                    _make_mask_compat(_orig_m, "cache_position" in _sig_m.parameters),
                )
    except Exception:
        pass

    # 0h. Initialize diffusers/custom Scheduler subclasses on CPU even when transformers 5.x
    #     constructs models under torch.device("meta") (fixes VibeVoice DPMSolverMultistepScheduler).
    try:
        import functools
        import torch
        import diffusers.configuration_utils as _dcu

        if hasattr(_dcu, "register_to_config") and not getattr(
            _dcu.register_to_config, "_visiglot_patched", False
        ):
            _orig_r2c = _dcu.register_to_config

            def _compat_r2c(init):
                @functools.wraps(init)
                def _wrapped_init(self, *args, **kwargs):
                    if type(self).__name__.endswith("Scheduler"):
                        with torch.device("cpu"):
                            return init(self, *args, **kwargs)
                    return init(self, *args, **kwargs)

                return _orig_r2c(_wrapped_init)

            _compat_r2c._visiglot_patched = True  # type: ignore[attr-defined]
            _dcu.register_to_config = _compat_r2c
    except Exception:
        pass

    # 1. Bridge transformers.initialization.no_init_weights (5.x) <-> modeling_utils (4.x)
    try:
        import transformers.initialization  # noqa: F401
    except Exception:
        try:
            import transformers.modeling_utils as mu

            if hasattr(mu, "no_init_weights"):
                mod = types.ModuleType("transformers.initialization")
                mod.no_init_weights = mu.no_init_weights  # type: ignore[attr-defined]
                sys.modules.setdefault("transformers.initialization", mod)
        except Exception:
            pass

    # 2. Strip unsupported replace_extra_special_tokens kwarg on transformers 4.x
    try:
        from transformers.tokenization_utils_base import PreTrainedTokenizerBase

        if not getattr(PreTrainedTokenizerBase.add_special_tokens, "_visiglot_patched", False):
            import inspect as _inspect

            orig_add = PreTrainedTokenizerBase.add_special_tokens
            _add_params = _inspect.signature(orig_add).parameters
            _is_v5_add = "replace_extra_special_tokens" in _add_params

            def _compat_add(self, special_tokens_dict, **kwargs):
                if _is_v5_add:
                    if "replace_additional_special_tokens" in kwargs:
                        val = kwargs.pop("replace_additional_special_tokens")
                        kwargs.setdefault("replace_extra_special_tokens", val)
                    if (
                        "additional_special_tokens" in special_tokens_dict
                        and "extra_special_tokens" not in special_tokens_dict
                    ):
                        remapped = dict(special_tokens_dict)
                        remapped["extra_special_tokens"] = remapped.pop("additional_special_tokens")
                        return orig_add(self, remapped, **kwargs)
                    return orig_add(self, special_tokens_dict, **kwargs)
                else:
                    if "replace_extra_special_tokens" in kwargs:
                        val = kwargs.pop("replace_extra_special_tokens")
                        kwargs.setdefault("replace_additional_special_tokens", val)
                    if (
                        "extra_special_tokens" in special_tokens_dict
                        and "additional_special_tokens" not in special_tokens_dict
                    ):
                        remapped = dict(special_tokens_dict)
                        remapped["additional_special_tokens"] = remapped.pop("extra_special_tokens")
                        return orig_add(self, remapped, **kwargs)
                    return orig_add(self, special_tokens_dict, **kwargs)

            _compat_add._visiglot_patched = True  # type: ignore[attr-defined]
            PreTrainedTokenizerBase.add_special_tokens = _compat_add  # type: ignore[method-assign]
    except Exception:
        pass

    # 3. Fallback when loading a 5.x TokenizersBackend tokenizer.json on transformers 4.x
    try:
        from transformers import AutoTokenizer, PreTrainedTokenizerFast

        if not getattr(AutoTokenizer.from_pretrained, "_visiglot_patched", False):
            orig_tok = AutoTokenizer.from_pretrained.__func__

            @classmethod  # type: ignore[misc]
            def _compat_tok(cls, pretrained_model_name_or_path, *args, **kwargs):
                try:
                    return orig_tok(cls, pretrained_model_name_or_path, *args, **kwargs)
                except ValueError as exc:
                    if "TokenizersBackend" not in str(exc):
                        raise
                    base = Path(str(pretrained_model_name_or_path))
                    tok_file = base / "tokenizer.json"
                    if not tok_file.is_file():
                        raise
                    cfg_file = base / "tokenizer_config.json"
                    tc = json.loads(cfg_file.read_text(encoding="utf-8")) if cfg_file.is_file() else {}
                    return PreTrainedTokenizerFast(
                        tokenizer_file=str(tok_file),
                        bos_token=tc.get("bos_token"),
                        eos_token=tc.get("eos_token"),
                        pad_token=tc.get("pad_token"),
                        unk_token=tc.get("unk_token"),
                        cls_token=tc.get("cls_token"),
                        sep_token=tc.get("sep_token"),
                        mask_token=tc.get("mask_token"),
                    )

            _compat_tok._visiglot_patched = True  # type: ignore[attr-defined]
            AutoTokenizer.from_pretrained = _compat_tok  # type: ignore[method-assign]
    except Exception:
        pass


def _patch_peft_causal_lm_guard() -> None:
    try:
        import peft
        import peft.mapping_func as pmf

        if getattr(pmf.get_peft_model, "_visiglot_patched", False):
            return
        orig_get = pmf.get_peft_model

        def _compat_get_peft_model(model, peft_config, *args, **kwargs):
            task_type = getattr(peft_config, "task_type", None)
            if (
                task_type in ("CAUSAL_LM",)
                or str(task_type).endswith("CAUSAL_LM")
            ) and not hasattr(model, "prepare_inputs_for_generation"):
                # Avoid pre-mutation before PeftModelForCausalLM.__init__ raises AttributeError
                # (which would otherwise cause a double-wrap on retry).
                peft_config.task_type = None
            return orig_get(model, peft_config, *args, **kwargs)

        _compat_get_peft_model._visiglot_patched = True  # type: ignore[attr-defined]
        pmf.get_peft_model = _compat_get_peft_model
        peft.get_peft_model = _compat_get_peft_model
        try:
            import peft.mapping as pm

            if hasattr(pm, "get_peft_model"):
                pm.get_peft_model = _compat_get_peft_model
        except Exception:
            pass
    except Exception:
        pass


def apply_visiglot_compat_shim() -> None:
    global _INSTALLED
    if _INSTALLED:
        return
    _INSTALLED = True
    os.environ.setdefault("WANDB_MODE", "disabled")
    os.environ.setdefault("WANDB_DISABLED", "true")
    os.environ.setdefault("TRITON_DEFAULT_FP_FUSION", "1")
    _patch_torch_jit_script_compat()
    _patch_hub_kernels_if_no_triton()
    _patch_torchaudio_load_fallback()
    _patch_perth_watermarker_fallback()
    _patch_transformers_cross_version()
    _patch_peft_causal_lm_guard()
"#;

pub const SITECUSTOMIZE_PY: &str = r#""""Auto-loads Visiglot's dual-profile runtime compatibility shim on Python startup."""
try:
    import visiglot_compat_shim
    visiglot_compat_shim.apply_visiglot_compat_shim()
except Exception:
    pass
"#;

/// Materializes `visiglot_compat_shim.py` and `sitecustomize.py` inside `runtime_dir`.
pub fn write_runtime_compat_shim(runtime_dir: &Path) -> Result<(), String> {
    fs::create_dir_all(runtime_dir)
        .map_err(|e| format!("Failed creating runtime dir {}: {e}", runtime_dir.display()))?;
    fs::write(runtime_dir.join("visiglot_compat_shim.py"), VISIGLOT_COMPAT_SHIM_PY)
        .map_err(|e| format!("Failed writing visiglot_compat_shim.py: {e}"))?;
    fs::write(runtime_dir.join("sitecustomize.py"), SITECUSTOMIZE_PY)
        .map_err(|e| format!("Failed writing sitecustomize.py: {e}"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_modern_cuda_umd_banner_and_selects_cu132() {
        let banner = r#"
Thu Dec 31 15:09:47 2026
+-----------------------------------------------------------------------------------------+
| NVIDIA-SMI 621.24                 KMD Version: 621.24        CUDA UMD Version: 13.5     |
+-----------------------------------------+------------------------+----------------------+
"#;
        let info = parse_nvidia_smi_banner(banner, Some("NVIDIA GeForce RTX 4090, 24564"));
        assert_eq!(info.driver_version.as_deref(), Some("621.24"));
        assert_eq!(info.max_cuda_version.as_deref(), Some("13.5"));
        assert_eq!(info.gpu_name.as_deref(), Some("NVIDIA GeForce RTX 4090"));
        assert_eq!(info.gpu_vram_mb, Some(24564));
        assert_eq!(info.recommended_profile, PROFILE_LATEST_CU132);
    }

    #[test]
    fn parses_classic_cuda_version_banner_and_selects_cu128() {
        let banner = "| NVIDIA-SMI 560.94   Driver Version: 560.94   CUDA Version: 12.6 |";
        let info = parse_nvidia_smi_banner(banner, Some("NVIDIA GeForce RTX 3060, 12288"));
        assert_eq!(info.driver_version.as_deref(), Some("560.94"));
        assert_eq!(info.max_cuda_version.as_deref(), Some("12.6"));
        assert_eq!(info.recommended_profile, PROFILE_STABLE_CU128);
    }

    #[test]
    fn resolves_auto_and_explicit_torch_profiles() {
        let modern_host = HostRuntimeInfo {
            gpu_name: Some("RTX 4090".to_string()),
            gpu_vram_mb: Some(24564),
            driver_version: Some("621.24".to_string()),
            max_cuda_version: Some("13.5".to_string()),
            recommended_profile: PROFILE_LATEST_CU132.to_string(),
            os: "windows".to_string(),
            detection_source: "nvidia-smi".to_string(),
        };
        assert_eq!(
            resolve_torch_runtime_profile(None, &modern_host).id,
            PROFILE_LATEST_CU132
        );
        assert_eq!(
            resolve_torch_runtime_profile(Some("auto"), &modern_host).id,
            PROFILE_LATEST_CU132
        );
        assert_eq!(
            resolve_torch_runtime_profile(Some("stable_cu128"), &modern_host).id,
            PROFILE_STABLE_CU128
        );
        assert_eq!(
            resolve_torch_runtime_profile(Some("cu132"), &modern_host).id,
            PROFILE_LATEST_CU132
        );
    }

    #[test]
    fn generates_unified_pyproject_for_both_canonical_profiles() {
        let profiles = list_torch_runtime_profiles();
        assert_eq!(profiles.len(), 2);

        let stable = build_unified_runtime_pyproject_toml(&profiles[0]);
        assert!(stable.contains("torch==2.11.0+cu128"));
        assert!(stable.contains("torchaudio==2.11.0+cu128"));
        assert!(stable.contains("torchvision==0.26.0+cu128"));
        assert!(stable.contains("transformers==5.27.1"));
        assert!(stable.contains("setuptools>=75.0.0,<81.0.0"));
        assert!(stable.contains("protobuf>=6.31.1"));
        assert!(stable.contains("voxcpm @ git+"));
        assert!(stable.contains("dacvae @ git+"));
        assert!(stable.contains("qwen-asr>=0.0.6"));
        assert!(stable.contains("qwen-tts>=0.1.1"));
        assert!(!stable.contains("triton-windows"));

        let latest = build_unified_runtime_pyproject_toml(&profiles[1]);
        assert!(latest.contains("torch==2.16.0+cu132"));
        assert!(latest.contains("torchaudio==2.11.1+cu132"));
        assert!(latest.contains("torchvision==0.29.1+cu132"));
        assert!(latest.contains("triton-windows>=3.9.0,<3.10.0"));
        assert!(latest.contains("override-dependencies"));
        assert!(latest.contains("transformers==5.27.1"));
        assert!(latest.contains("setuptools>=75.0.0,<81.0.0"));
        assert!(latest.contains("protobuf>=6.31.1"));
    }

    #[test]
    fn writes_compat_shim_and_sitecustomize() {
        let tmp = std::env::temp_dir().join(format!(
            "visiglot_shim_test_{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        write_runtime_compat_shim(&tmp).expect("write shim");
        let shim = fs::read_to_string(tmp.join("visiglot_compat_shim.py")).unwrap();
        let sc = fs::read_to_string(tmp.join("sitecustomize.py")).unwrap();
        assert!(shim.contains("apply_visiglot_compat_shim"));
        assert!(shim.contains("_patch_torchaudio_load_fallback"));
        assert!(shim.contains("_patch_hub_kernels_if_no_triton"));
        assert!(sc.contains("visiglot_compat_shim"));
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn cuda_version_comparison_handles_major_and_minor() {
        assert!(cuda_version_at_least("13.5", "13.2"));
        assert!(cuda_version_at_least("13.2", "13.2"));
        assert!(!cuda_version_at_least("13.1", "13.2"));
        assert!(!cuda_version_at_least("12.8", "13.2"));
        assert!(cuda_version_at_least("14.0", "13.2"));
    }
}
