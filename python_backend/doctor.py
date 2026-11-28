"""Lightweight environment diagnostic for the local Python model backend."""

from __future__ import annotations

import importlib.metadata
import importlib.util
import json
import shutil
import subprocess
from typing import Any, Callable

import server


def command_check(
    command: str,
    label: str,
    *,
    required: bool,
    version_args: tuple[str, ...] = ("--version",),
    fix: str | None = None,
) -> dict[str, Any]:
    executable = shutil.which(command)
    if not executable:
        result = {
            "ok": False,
            "required": required,
            "message": f"{label} was not found in PATH",
        }
        if fix:
            result["fix"] = fix
        return result

    version = None
    try:
        result = subprocess.run(
            [executable, *version_args],
            capture_output=True,
            text=True,
            timeout=3,
            check=False,
        )
        version = next((line.strip() for line in (result.stdout + "\n" + result.stderr).splitlines() if line.strip()), None)
    except (OSError, subprocess.SubprocessError):
        version = None

    result = {
        "ok": True,
        "required": required,
        "message": f"{label} is available" if version is None else version,
        "path": executable,
        "version": version,
    }
    if fix:
        result["fix"] = fix
    return result


def module_check(
    module_name: str,
    label: str,
    *,
    required: bool,
    distribution: str | None = None,
    fix: str | None = None,
) -> dict[str, Any]:
    try:
        available = importlib.util.find_spec(module_name) is not None
    except (ImportError, ModuleNotFoundError, ValueError):
        available = False

    version = None
    if available and distribution:
        try:
            version = importlib.metadata.version(distribution)
        except importlib.metadata.PackageNotFoundError:
            version = None

    if not available:
        result = {
            "ok": False,
            "required": required,
            "message": f"{label} is not installed",
        }
        if fix:
            result["fix"] = fix
        return result
    result = {
        "ok": True,
        "required": required,
        "message": f"{label} is installed" if version is None else f"{label} {version}",
        "version": version,
    }
    if fix:
        result["fix"] = fix
    return result


def runtime_import_check(
    importer: Callable[[], Any],
    label: str,
    *,
    required: bool,
    fix: str | None = None,
) -> dict[str, Any]:
    try:
        importer()
    except Exception as error:
        result = {
            "ok": False,
            "required": required,
            "message": f"{label} import failed: {error}",
        }
        if fix:
            result["fix"] = fix
        return result

    result = {
        "ok": True,
        "required": required,
        "message": f"{label} import succeeded",
    }
    if fix:
        result["fix"] = fix
    return result


def build_report() -> dict[str, Any]:
    manager = server.ModelManager()
    runtime = server.handle(manager, "runtime_status", {})
    cuda_memory = runtime.get("cudaMemory") or {}
    adapters = runtime.get("adapters") or []
    available_adapters = [adapter for adapter in adapters if adapter.get("available")]

    checks: dict[str, dict[str, Any]] = {
        "python": {
            "ok": True,
            "required": True,
            "message": "Python backend imported successfully",
        },
        "uv": command_check(
            "uv",
            "uv",
            required=False,
            fix="Install uv with: winget install --id astral-sh.uv -e",
        ),
        "ffmpeg": command_check(
            "ffmpeg",
            "FFmpeg",
            required=True,
            version_args=("-version",),
            fix="Install FFmpeg and add its bin directory to PATH.",
        ),
        "ffprobe": command_check(
            "ffprobe",
            "FFprobe",
            required=True,
            version_args=("-version",),
            fix="Install FFmpeg; ffprobe.exe must be available in PATH.",
        ),
        "torch": module_check(
            "torch",
            "PyTorch",
            required=False,
            distribution="torch",
            fix="Run scripts\\setup-python-backend-full.bat to install the model runtimes.",
        ),
        "torchaudio": module_check(
            "torchaudio",
            "TorchAudio",
            required=False,
            distribution="torchaudio",
            fix="Run scripts\\setup-python-backend-full.bat to install the matching audio runtime.",
        ),
        "triton": module_check(
            "triton",
            "Triton",
            required=False,
            distribution="triton-windows",
            fix="Run scripts\\setup-python-backend-cuda.bat to install the matching CUDA Torch runtime.",
        ),
        "sageAttention": module_check(
            "sageattention",
            "SageAttention",
            required=False,
            distribution="sageattention",
            fix="Run scripts\\setup-python-backend-cuda.bat to install the matching CUDA Torch runtime.",
        ),
        "dotsTtsRuntime": runtime_import_check(
            server.import_dots_tts_runtime,
            "dots.tts runtime",
            required=False,
            fix="Run scripts\\setup-python-backend-dots.bat and verify the Torch/TorchAudio compatibility bridge.",
        ),
        "huggingfaceHub": module_check(
            "huggingface_hub",
            "Hugging Face Hub",
            required=False,
            distribution="huggingface-hub",
            fix="Run scripts\\setup-python-backend-full.bat or install huggingface-hub with uv.",
        ),
        "hfXet": module_check(
            "hf_xet",
            "hf-xet",
            required=False,
            distribution="hf-xet",
            fix="Install Xet acceleration with: uv pip install --python .venv\\Scripts\\python.exe hf-xet",
        ),
        "cuda": {
            "ok": bool(cuda_memory.get("available")),
            "required": False,
            "message": "CUDA is available"
            if cuda_memory.get("available")
            else "CUDA is not available; CPU inference remains possible",
            "device": cuda_memory.get("device"),
            "freeBytes": cuda_memory.get("freeBytes"),
            "totalBytes": cuda_memory.get("totalBytes"),
            "fix": "Install an NVIDIA driver and a CUDA-enabled PyTorch build, or use CPU mode.",
        },
        "adapters": {
            "ok": bool(available_adapters),
            "required": False,
            "message": f"{len(available_adapters)}/{len(adapters)} model adapters available",
            "fix": "Run scripts\\setup-python-backend-full.bat to install or repair model adapters.",
        },
    }

    required_failures = [name for name, check in checks.items() if check["required"] and not check["ok"]]
    return {
        "checks": checks,
        "requiredFailures": required_failures,
        "adapters": adapters,
        "cudaMemory": cuda_memory,
        "loadedModels": runtime.get("loadedModels", 0),
        "summary": "Required environment checks passed"
        if not required_failures
        else f"Required checks failed: {', '.join(required_failures)}",
    }


def main() -> int:
    report = build_report()
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0 if not report["requiredFailures"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
