"""Discovery for optional external model adapters."""

from __future__ import annotations

import importlib.util
import os
from pathlib import Path

from .registry import AdapterRegistry
from .runtime_context import APP_DATA_DIR, LOGGER, PROJECT_ROOT

def discover_external_adapters(registry: AdapterRegistry) -> None:
    """Load adapter modules from the bundled and optional user directories.

    A module must expose ``register(registry)``. The optional environment
    variable is useful for development and for installations that keep
    adapters outside the application bundle:
    ``VISIGLOT_ADAPTER_DIRS=path1;path2`` (or ``SUBTITLES_TO_DUBBING_ADAPTER_DIRS``).
    """

    directories = [PROJECT_ROOT / "python_backend" / "adapters"]
    if APP_DATA_DIR is not None:
        directories.append(APP_DATA_DIR / "adapters")
    for env_name in ("VISIGLOT_ADAPTER_DIRS", "SUBTITLES_TO_DUBBING_ADAPTER_DIRS"):
        configured = os.environ.get(env_name, "")
        directories.extend(Path(value).expanduser() for value in configured.split(os.pathsep) if value.strip())

    seen: set[Path] = set()
    for directory in directories:
        directory = directory.resolve()
        if not directory.is_dir():
            continue
        for path in sorted(directory.glob("*.py"), key=lambda candidate: candidate.name.lower()):
            if path.name.startswith("_") or path.resolve() in seen:
                continue
            seen.add(path.resolve())
            module_name = f"subtitles_to_dubbing_adapter_{abs(hash(path.resolve()))}"
            try:
                module_spec = importlib.util.spec_from_file_location(module_name, path)
                if module_spec is None or module_spec.loader is None:
                    raise RuntimeError("Python could not create a module loader")
                module = importlib.util.module_from_spec(module_spec)
                module_spec.loader.exec_module(module)
                register = getattr(module, "register", None)
                if not callable(register):
                    LOGGER.warning("Ignoring adapter module without register(registry): %s", path)
                    continue
                register(registry)
                LOGGER.info("Loaded external model adapter module: %s", path)
            except Exception:
                LOGGER.exception("Could not load external model adapter module: %s", path)
