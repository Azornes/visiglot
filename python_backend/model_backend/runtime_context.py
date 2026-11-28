"""Runtime constants shared by the local model backend modules."""

from __future__ import annotations

import logging
import os
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent
PROTOCOL_VERSION = 1
LOGGER = logging.getLogger("visiglot.models")


def _optional_env_dir(name: str) -> Path | None:
    raw = os.environ.get(name, "").strip()
    if not raw:
        return None
    return Path(raw).expanduser()


def _optional_env_dirs(name: str) -> tuple[Path, ...]:
    raw = os.environ.get(name, "").strip()
    if not raw:
        return ()
    dirs: list[Path] = []
    seen: set[str] = set()
    for part in raw.split(os.pathsep):
        trimmed = part.strip()
        if not trimmed:
            continue
        candidate = Path(trimmed).expanduser()
        key = str(candidate).lower()
        if key in seen:
            continue
        seen.add(key)
        dirs.append(candidate)
    return tuple(dirs)


APP_DATA_DIR: Path | None = _optional_env_dir("VISIGLOT_APP_DATA_DIR")
CUSTOM_MODELS_DIR: Path | None = _optional_env_dir("VISIGLOT_MODELS_DIR")
EXTRA_MODELS_DIRS: tuple[Path, ...] = _optional_env_dirs("VISIGLOT_EXTRA_MODELS_DIRS")
HF_CACHE_DIR: Path | None = _optional_env_dir("VISIGLOT_HF_CACHE_DIR")


def payload_value(payload: dict[str, Any], key: str, default: Any = None) -> Any:
    """Read both the Rust serde camelCase form and Python snake_case form."""
    camel_key = key.split("_")[0] + "".join(part.title() for part in key.split("_")[1:])
    return payload.get(key, payload.get(camel_key, default))
