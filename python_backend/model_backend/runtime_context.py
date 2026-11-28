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


APP_DATA_DIR: Path | None = _optional_env_dir("VISIGLOT_APP_DATA_DIR")
CUSTOM_MODELS_DIR: Path | None = _optional_env_dir("VISIGLOT_MODELS_DIR")


def payload_value(payload: dict[str, Any], key: str, default: Any = None) -> Any:
    """Read both the Rust serde camelCase form and Python snake_case form."""
    camel_key = key.split("_")[0] + "".join(part.title() for part in key.split("_")[1:])
    return payload.get(key, payload.get(camel_key, default))
