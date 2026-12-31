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
# Prevent legacy upstream packages from silently downgrading the unified runtime core.
override-dependencies = [
    "torch=={torch_ver}",
    "torchaudio=={ta_ver}",
    "torchvision=={tv_ver}",
    "transformers=={tf_ver}",
    "peft=={peft_ver}",
    "numpy{np_spec}",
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
    if _triton_available():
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


def _patch_transformers_cross_version() -> None:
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
            orig_add = PreTrainedTokenizerBase.add_special_tokens

            def _compat_add(self, special_tokens_dict, replace_additional_special_tokens=True, **kwargs):
                if "extra_special_tokens" in special_tokens_dict and "additional_special_tokens" not in special_tokens_dict:
                    try:
                        return orig_add(
                            self,
                            special_tokens_dict,
                            replace_additional_special_tokens=replace_additional_special_tokens,
                            **kwargs,
                        )
                    except TypeError:
                        remapped = dict(special_tokens_dict)
                        remapped["additional_special_tokens"] = remapped.pop("extra_special_tokens")
                        kwargs.pop("replace_extra_special_tokens", None)
                        return orig_add(
                            self,
                            remapped,
                            replace_additional_special_tokens=replace_additional_special_tokens,
                            **kwargs,
                        )
                try:
                    return orig_add(
                        self,
                        special_tokens_dict,
                        replace_additional_special_tokens=replace_additional_special_tokens,
                        **kwargs,
                    )
                except TypeError:
                    kwargs.pop("replace_extra_special_tokens", None)
                    return orig_add(
                        self,
                        special_tokens_dict,
                        replace_additional_special_tokens=replace_additional_special_tokens,
                        **kwargs,
                    )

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
    _patch_hub_kernels_if_no_triton()
    _patch_torchaudio_load_fallback()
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
        assert!(!stable.contains("triton-windows"));

        let latest = build_unified_runtime_pyproject_toml(&profiles[1]);
        assert!(latest.contains("torch==2.16.0+cu132"));
        assert!(latest.contains("torchaudio==2.11.1+cu132"));
        assert!(latest.contains("torchvision==0.29.1+cu132"));
        assert!(latest.contains("triton-windows>=3.9.0,<3.10.0"));
        assert!(latest.contains("override-dependencies"));
        assert!(latest.contains("transformers==5.27.1"));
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
