"""Long-lived local model backend for SubtitlesToDubbing."""

from __future__ import annotations

import json
import os
import sys
import threading
import traceback
from typing import Any

from model_backend.adapter_loading import discover_external_adapters
from model_backend.audio_io import audio_to_pcm as _audio_to_pcm
from model_backend.jobs import BackendJob
from model_backend.model_catalog import *
from model_backend.model_cache import *
from model_backend.model_manager import *
from model_backend.paths import *
from model_backend.protocol import handle
from model_backend.protocol_helpers import *
from model_backend.protocol_helpers import _fish_synthesis_inputs
from model_backend.runtime_context import LOGGER, PROJECT_ROOT, PROTOCOL_VERSION
from model_backend.runtime_diagnostics import *
from model_backend.synthesis_adapters import *

try:
    from windows_compat.hf_compat import apply_windows_hf_patches
    apply_windows_hf_patches()
except Exception:
    pass

def main() -> None:
    # The Rust bridge writes UTF-8 JSON Lines. On Windows a Python process
    # started with piped stdio may otherwise decode stdin using the active
    # code page (for example cp1250), changing text such as "Cześć" before it
    # reaches a TTS model. Keep this explicit in addition to the environment
    # set by the Rust launcher so direct backend launches are safe too.
    for stream in (sys.stdin, sys.stdout):
        reconfigure = getattr(stream, "reconfigure", None)
        if callable(reconfigure):
            reconfigure(encoding="utf-8", errors="strict")

    # Third-party model libraries sometimes use print() while inference runs.
    # Keep stdout exclusively for JSON Lines, including when those prints come
    # from a worker thread, and send accidental diagnostics to stderr instead.
    protocol_stdout = sys.stdout
    protocol_lock = threading.Lock()
    sys.stdout = sys.stderr
    try:
        manager = ModelManager()
        for raw_line in sys.stdin:
            if not raw_line.strip():
                continue
            request_id: Any = None
            request: dict[str, Any] = {}
            try:
                request = json.loads(raw_line)
                if not isinstance(request, dict):
                    raise RuntimeError("Request must be a JSON object")
                request_id = request.get("id")
                def emit_progress(progress: dict[str, Any]) -> None:
                    with protocol_lock:
                        protocol_stdout.write(
                            json.dumps(
                                {
                                    "id": request_id,
                                    "event": "model_download_progress",
                                    "payload": progress,
                                },
                                # The Rust bridge reads stdout as UTF-8. Escaping
                                # non-ASCII keeps the JSON Lines protocol safe on
                                # Windows where the inherited pipe encoding may
                                # otherwise be a legacy code page.
                                ensure_ascii=True,
                            )
                            + "\n"
                        )
                        protocol_stdout.flush()

                if request.get("command") == "download_model":
                    result = handle(
                        manager,
                        request["command"],
                        request.get("payload", {}),
                        progress_callback=emit_progress,
                    )
                else:
                    result = handle(manager, request["command"], request.get("payload", {}))
                response = {"id": request_id, "ok": True, "result": result}
            except Exception as error:  # Keep the process alive after a bad model request.
                LOGGER.error("Request failed: %s", error)
                LOGGER.debug(traceback.format_exc())
                response = {"id": request_id, "ok": False, "error": str(error)}
            with protocol_lock:
                # Keep protocol stdout ASCII-only; JSON decoding restores the
                # original Unicode transcript on the Rust side.
                protocol_stdout.write(json.dumps(response, ensure_ascii=True) + "\n")
                protocol_stdout.flush()
            if request.get("command") == "shutdown":
                break
    finally:
        sys.stdout = protocol_stdout



if __name__ == "__main__":
    main()
