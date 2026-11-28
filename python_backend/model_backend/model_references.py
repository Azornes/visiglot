"""Stable identities and result shapes for managed local models."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any


@dataclass(frozen=True)
class ManagedModelReference:
    """Resolved model reference and its local/cache availability metadata."""

    backend: str
    configured_reference: str
    resolved_reference: str
    repo_id: str | None
    local_path: Path | None
    cache_path: Path | None
    cache_entry: dict[str, Any] | None
    downloaded: bool
    location: str | None
    size_bytes: int | None


def model_operation_result(
    *,
    backend: str,
    configured_reference: str,
    resolved_reference: str | None,
    downloaded: bool,
    already_present: bool,
    deleted: bool,
    location: str | None,
    size_bytes: int | None,
    message: str,
) -> dict[str, Any]:
    return {
        "backend": backend,
        "configuredReference": configured_reference,
        "resolvedReference": resolved_reference,
        "downloaded": downloaded,
        "alreadyPresent": already_present,
        "deleted": deleted,
        "location": location,
        "sizeBytes": size_bytes,
        "message": message,
    }


def loaded_model_key(
    backend: str,
    model_path: str,
    use_gpu: bool,
    gpu_device: int | None,
) -> str:
    return f"{backend}|{model_path}|{use_gpu}|{gpu_device or 0}"


def parse_loaded_model_key(value: str) -> tuple[str, str, bool, int] | None:
    parts = value.split("|", 3)
    if len(parts) != 4:
        return None
    backend, model_path, use_gpu, gpu_device = parts
    try:
        device = int(gpu_device or 0)
    except ValueError:
        return None
    return backend, model_path, use_gpu.lower() == "true", device
