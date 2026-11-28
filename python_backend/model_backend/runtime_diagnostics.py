"""Runtime, CUDA and optional package diagnostics for model adapters."""

from __future__ import annotations

import importlib
import importlib.util
import logging
import sys
import types
from typing import Any

from .model_catalog import BACKEND_SPECS
from .registry import BackendSpec
from .runtime_context import LOGGER

def model_package_available(backend: str, specs: dict[str, BackendSpec] | None = None) -> bool:
    spec = (specs or BACKEND_SPECS).get(backend)
    return bool(spec and importlib.util.find_spec(spec.package))



def cuda_available() -> bool:
    try:
        import torch

        return bool(torch.cuda.is_available())
    except Exception:
        return False



def select_cuda_device(gpu_device: int | None) -> None:
    import torch

    if gpu_device is not None:
        torch.cuda.set_device(int(gpu_device))
    torch.set_float32_matmul_precision("high")



def cuda_memory_status() -> dict[str, Any]:
    try:
        import torch

        if not torch.cuda.is_available():
            return {
                "available": False,
                "device": None,
                "allocatedBytes": 0,
                "reservedBytes": 0,
                "freeBytes": None,
                "totalBytes": None,
            }
        device = torch.cuda.current_device()
        free_bytes, total_bytes = torch.cuda.mem_get_info(device)
        return {
            "available": True,
            "device": int(device),
            "allocatedBytes": int(torch.cuda.memory_allocated(device)),
            "reservedBytes": int(torch.cuda.memory_reserved(device)),
            "freeBytes": int(free_bytes),
            "totalBytes": int(total_bytes),
        }
    except Exception:
        return {
            "available": False,
            "device": None,
            "allocatedBytes": 0,
            "reservedBytes": 0,
            "freeBytes": None,
            "totalBytes": None,
        }



def prepare_dots_tts_windows_compatibility() -> None:
    """Provide a no-op text normalizer when WeTextProcessing is unavailable.

    dots.tts imports the ``tn`` normalizer modules at runtime import time. Its
    upstream WeTextProcessing dependency currently has no CPython Windows
    wheel, so the Windows setup intentionally omits it. Raw text and explicit
    language tags remain usable without the optional normalization pass.
    """
    if sys.platform != "win32":
        return
    try:
        from tn.chinese.normalizer import Normalizer as _ChineseNormalizer
        from tn.english.normalizer import Normalizer as _EnglishNormalizer

        del _ChineseNormalizer, _EnglishNormalizer
        return
    except ImportError:
        pass

    import types

    class NoOpNormalizer:
        def normalize(self, text: str) -> str:
            return text

    tn_module = types.ModuleType("tn")
    tn_module.__path__ = []
    chinese_module = types.ModuleType("tn.chinese")
    chinese_module.__path__ = []
    chinese_normalizer_module = types.ModuleType("tn.chinese.normalizer")
    chinese_normalizer_module.Normalizer = NoOpNormalizer
    english_module = types.ModuleType("tn.english")
    english_module.__path__ = []
    english_normalizer_module = types.ModuleType("tn.english.normalizer")
    english_normalizer_module.Normalizer = NoOpNormalizer

    chinese_module.normalizer = chinese_normalizer_module
    english_module.normalizer = english_normalizer_module
    tn_module.chinese = chinese_module
    tn_module.english = english_module
    sys.modules.update(
        {
            "tn": tn_module,
            "tn.chinese": chinese_module,
            "tn.chinese.normalizer": chinese_normalizer_module,
            "tn.english": english_module,
            "tn.english.normalizer": english_normalizer_module,
        }
    )
    LOGGER.warning(
        "WeTextProcessing/pynini is unavailable on Windows; using no-op dots.tts text normalization"
    )



def import_dots_tts_runtime() -> Any:
    """Import dots.tts with the Torch 2.13/CUDA 13 compatibility bridge.

    dots.tts 0.3.0 rejects every TorchAudio minor release that differs from
    Torch, but the official CUDA 13 wheel index currently provides TorchAudio
    2.11 for Windows while the requested Torch 2.13 wheel is available. The
    native torchaudio import is still performed by dots.tts; this bridge only
    relaxes its metadata-only minor-version guard during package import.
    """
    import importlib.metadata as metadata

    try:
        torch_version = metadata.version("torch")
        torchaudio_version = metadata.version("torchaudio")
    except metadata.PackageNotFoundError:
        torch_version = None
        torchaudio_version = None

    torch_minor = tuple(torch_version.split("+")[0].split(".")[:2]) if torch_version else None
    torchaudio_minor = tuple(torchaudio_version.split("+")[0].split(".")[:2]) if torchaudio_version else None
    mismatched_versions = bool(torch_minor and torchaudio_minor and torch_minor != torchaudio_minor)
    if not mismatched_versions:
        from dots_tts.runtime import DotsTtsRuntime

        return DotsTtsRuntime

    original_version = metadata.version

    def compatible_version(distribution: str) -> str:
        if distribution == "torchaudio":
            return str(torch_version)
        return original_version(distribution)

    metadata.version = compatible_version
    try:
        from dots_tts.runtime import DotsTtsRuntime
    finally:
        metadata.version = original_version

    LOGGER.warning(
        "Using the dots.tts Torch 2.13 compatibility bridge for torch=%s and torchaudio=%s; native torchaudio import remains enforced",
        torch_version,
        torchaudio_version,
    )
    return DotsTtsRuntime
