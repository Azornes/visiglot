from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

from .registry import BackendSpec


PROJECT_ROOT = Path(__file__).resolve().parents[2]


def _resolve_shared_catalog_path() -> Path:
    env_path = os.environ.get("VISIGLOT_CATALOG_PATH", "").strip()
    if env_path:
        candidate = Path(env_path).expanduser()
        if candidate.is_file():
            return candidate
    for candidate in (
        PROJECT_ROOT / "catalog.json",
        PROJECT_ROOT.parent / "catalog.json",
        PROJECT_ROOT.parent / "_up_" / "catalog.json",
    ):
        if candidate.is_file():
            return candidate
    return PROJECT_ROOT / "catalog.json"


SHARED_CATALOG_PATH = _resolve_shared_catalog_path()

BACKEND_SPECS = {
    "qwen3-asr": BackendSpec("qwen_asr", ("transcribe",)),
    "qwen3-forced-aligner": BackendSpec("qwen_asr", ("align",)),
    "whisper": BackendSpec("faster_whisper", ("transcribe",)),
    "crisperwhisper": BackendSpec("crisperwhisper", ("transcribe", "align")),
    "dots-tts": BackendSpec("dots_tts", ("synthesize",)),
    "fish-speech": BackendSpec("fish_speech", ("synthesize",)),
    "voxcpm": BackendSpec("voxcpm", ("synthesize",)),
}


def _load_shared_catalog() -> dict[str, Any]:
    try:
        with SHARED_CATALOG_PATH.open("r", encoding="utf-8") as catalog_file:
            catalog = json.load(catalog_file)
    except (OSError, json.JSONDecodeError) as error:
        raise RuntimeError(
            f"Shared model and voice catalog could not be loaded: {SHARED_CATALOG_PATH}"
        ) from error
    if not isinstance(catalog, dict) or not isinstance(catalog.get("models"), dict):
        raise RuntimeError(f"Shared model and voice catalog has an invalid format: {SHARED_CATALOG_PATH}")
    if "backends" in catalog and not isinstance(catalog.get("backends"), dict):
        raise RuntimeError(f"Shared backend manifest has an invalid format: {SHARED_CATALOG_PATH}")
    languages = catalog.get("languages")
    if not isinstance(languages, dict) or not isinstance(languages.get("names"), dict):
        raise RuntimeError(f"Shared language catalog has an invalid format: {SHARED_CATALOG_PATH}")
    if not all(isinstance(code, str) and isinstance(label, str) for code, label in languages["names"].items()):
        raise RuntimeError(f"Shared language catalog has an invalid format: {SHARED_CATALOG_PATH}")
    return catalog


SHARED_CATALOG = _load_shared_catalog()
ASR_LANGUAGE_NAMES = {
    str(code): str(label)
    for code, label in SHARED_CATALOG["languages"]["names"].items()
}
QWEN_ASR_LANGUAGE_CODES = frozenset(
    str(code) for code in SHARED_CATALOG["languages"]["qwen3-asr"]["codes"]
)
FORCED_ALIGNER_LANGUAGE_ENTRIES = tuple(
    dict(entry)
    for entry in SHARED_CATALOG["backends"]["qwen3-forced-aligner"]["supportedLanguages"]
)
FORCED_ALIGNER_LANGUAGE_LOOKUP = {
    lookup.casefold(): str(entry["label"])
    for entry in FORCED_ALIGNER_LANGUAGE_ENTRIES
    for lookup in (
        entry["value"],
        entry["label"],
        *entry.get("aliases", []),
    )
}
FORCED_ALIGNER_LANGUAGE_SUPPORTED_TEXT = ", ".join(
    sorted(str(entry["label"]) for entry in FORCED_ALIGNER_LANGUAGE_ENTRIES)
)
MODEL_CATALOG = {
    backend: tuple(dict(entry) for entry in entries)
    for backend, entries in SHARED_CATALOG["models"].items()
}
MODEL_ALIASES = {
    backend: {
        str(entry["value"]): str(entry["modelId"])
        for entry in entries
        if entry.get("value") != entry.get("modelId")
    }
    for backend, entries in MODEL_CATALOG.items()
    if backend in {"whisper", "crisperwhisper"}
}


def language_name(value: str | None) -> str | None:
    value = (value or "").strip()
    if not value or value.casefold() in {"auto", "auto-detect", "automatic"}:
        return None
    normalized = value.lower()
    if normalized != "cn" and normalized not in QWEN_ASR_LANGUAGE_CODES:
        return value
    return ASR_LANGUAGE_NAMES.get(normalized, value)


def optional_language(value: Any) -> str | None:
    """Return a user-supplied language or None for the automatic mode."""
    normalized = str(value or "").strip()
    if not normalized or normalized.casefold() in {"auto", "auto-detect", "automatic"}:
        return None
    return normalized

def forced_aligner_language(value: str | None) -> str:
    """Normalize and validate the explicit language required by Qwen ForcedAligner."""
    raw_value = (value or "").strip()
    normalized = language_name(value)
    if normalized is None:
        raise RuntimeError(
            "Qwen3-ForcedAligner requires an explicit language. "
            f"Supported languages: {FORCED_ALIGNER_LANGUAGE_SUPPORTED_TEXT}."
        )
    canonical_name = FORCED_ALIGNER_LANGUAGE_LOOKUP.get(raw_value.casefold())
    if canonical_name is None:
        canonical_name = FORCED_ALIGNER_LANGUAGE_LOOKUP.get(normalized.casefold())
    if canonical_name is None:
        raise RuntimeError(
            f"Qwen3-ForcedAligner does not support language {normalized!r}. "
            f"Supported languages: {FORCED_ALIGNER_LANGUAGE_SUPPORTED_TEXT}."
        )
    return canonical_name
