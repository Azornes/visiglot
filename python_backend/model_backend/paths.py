"""Model and audio path resolution shared by backend operations."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any, Callable

from .model_catalog import MODEL_ALIASES, MODEL_CATALOG
from .runtime_context import (
    APP_DATA_DIR,
    CUSTOM_MODELS_DIR,
    EXTRA_MODELS_DIRS,
    PROJECT_ROOT,
    payload_value,
)


def _search_roots() -> list[Path]:
    roots: list[Path] = []
    if CUSTOM_MODELS_DIR is not None:
        roots.append(CUSTOM_MODELS_DIR)
    for extra in EXTRA_MODELS_DIRS:
        roots.append(extra)
        nested = extra / "models"
        if nested.is_dir():
            roots.append(nested)
    return roots


def resolve_local_path(value: str | None) -> Path:
    """Resolve a local path against configured models dirs, extra dirs, app data dir, or project root."""
    raw = (value or "").strip()
    path = Path(raw).expanduser()
    if path.is_absolute():
        return path
    if path.exists():
        return path.resolve()

    normalized = raw.replace("\\", "/")
    models_subpath = normalized[len("models/"):] if normalized.startswith("models/") else None

    for root in _search_roots():
        candidate = root / (models_subpath if models_subpath is not None else path)
        if candidate.exists():
            return candidate.resolve()

    if APP_DATA_DIR is not None:
        candidate = APP_DATA_DIR / path
        if candidate.exists():
            return candidate.resolve()

    project_candidate = (PROJECT_ROOT / path).resolve()
    if project_candidate.exists():
        return project_candidate

    if APP_DATA_DIR is not None:
        return (APP_DATA_DIR / path).resolve()
    return project_candidate



def resolve_existing_local_path(
    value: str | None,
    *,
    missing_message: Callable[[Path], str],
) -> Path | None:
    """Resolve an optional local path and validate that it exists."""
    if not value:
        return None
    path = resolve_local_path(str(value))
    if not path.exists():
        raise RuntimeError(missing_message(path))
    return path



def required_audio_path(request: dict[str, Any], missing_message: str) -> Path:
    audio_path_value = payload_value(request, "audio_path")
    if not audio_path_value:
        raise RuntimeError(missing_message)
    audio_path = resolve_existing_local_path(
        str(audio_path_value),
        missing_message=lambda path: f"Audio file does not exist: {path}",
    )
    if audio_path is None:
        raise RuntimeError(missing_message)
    return audio_path



def _model_reference_with_local_path(
    value: str | None,
) -> tuple[str, Path | None]:
    reference = (value or "").strip()
    if not reference:
        return "", None

    resolved = resolve_local_path(reference)
    if resolved.exists():
        return str(resolved), resolved
    return reference, None



def resolve_model_reference(value: str | None) -> str:
    """Resolve existing local models while preserving Hugging Face repo IDs."""
    reference, _ = _model_reference_with_local_path(value)
    return reference
def canonical_model_reference(backend: str, value: str | None) -> str:
    """Return the local path or Hugging Face repo represented by a model value."""
    reference, local_path = _model_reference_with_local_path(value)
    if local_path is not None:
        return reference
    return MODEL_ALIASES.get(backend, {}).get(reference.lower(), reference)



def _model_reference_tokens(value: Any) -> set[str]:
    normalized = str(value or "").lower().replace("\\", "/")
    if not normalized:
        return set()

    basename = normalized.rsplit("/", 1)[-1]
    parts = [part for part in re.split(r"[/_-]+", basename) if part]
    tokens = {normalized, basename}
    tokens.update("-".join(parts[index:]) for index in range(len(parts)))
    return tokens



def model_requirements(backend: str, reference: str | None) -> dict[str, Any]:
    """Return approximate requirements declared by the shared model catalog."""
    normalized = str(reference or "").lower().replace("\\", "/")
    matches: list[tuple[int, int, dict[str, Any]]] = []
    for entry_index, entry in enumerate(MODEL_CATALOG.get(backend.lower(), ())):
        requirements = {
            "estimatedSizeBytes": entry.get("estimatedSizeBytes"),
            "estimatedVramGb": entry.get("estimatedVramGb"),
            "cudaRecommended": entry.get("cudaRecommended", False),
        }
        if requirements["estimatedVramGb"] is None:
            continue
        for candidate in (entry.get("value"), entry.get("modelId")):
            for token in _model_reference_tokens(candidate):
                if token and token in normalized:
                    matches.append((len(token), -entry_index, requirements))

    if matches:
        return max(matches, key=lambda match: (match[0], match[1]))[2]
    return {
        "estimatedSizeBytes": None,
        "estimatedVramGb": None,
        "cudaRecommended": False,
    }



def huggingface_repo_id(value: str | None) -> str | None:
    """Return a safe Hugging Face model id, or None for a local reference."""
    reference = (value or "").strip()
    normalized = reference.replace("\\", "/")
    if normalized.startswith(("./", "../", "models/")):
        return None
    if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", reference):
        return None
    return reference
