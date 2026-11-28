"""JSON command dispatch for the local model backend."""

from __future__ import annotations

import os
from typing import Any, Callable

from .model_manager import ModelManager
from .runtime_context import PROTOCOL_VERSION, payload_value

def handle(
    manager: ModelManager,
    command: str,
    payload: dict[str, Any],
    progress_callback: Callable[[dict[str, Any]], None] | None = None,
) -> Any:
    if command == "list_backends":
        return manager.list_backends()
    if command == "backend_manifest":
        return manager.backend_manifest()
    if command == "model_catalog":
        return manager.model_catalog()
    if command == "runtime_status":
        return manager.runtime_status()
    if command == "start_job":
        return manager.start_job(
            payload_value(payload, "operation", ""),
            payload_value(payload, "request", {}),
        )
    if command == "job_status":
        return manager.job_status(payload_value(payload, "job_id", ""))
    if command == "cancel_job":
        return {"cancelled": manager.cancel_job(payload_value(payload, "job_id", ""))}
    if command == "cancel_jobs":
        return {"count": manager.cancel_jobs()}
    if command == "model_inventory":
        return manager.model_inventory(payload_value(payload, "models", []))
    if command == "model_cache_summary":
        return manager.model_cache_summary(payload_value(payload, "models", []))
    if command == "prune_model_cache":
        return manager.prune_model_cache(payload_value(payload, "models", []))
    if command == "download_model":
        return manager.download_model(
            payload_value(payload, "backend", ""),
            payload_value(payload, "model_path", ""),
            progress_callback=progress_callback,
        )
    if command == "delete_model":
        return manager.delete_model(
            payload_value(payload, "backend", ""),
            payload_value(payload, "model_path", ""),
        )
    if command == "status":
        return manager.status(payload.get("backend", "whisper"))
    if command == "load":
        label = manager.load(
            payload_value(payload, "backend"),
            payload_value(payload, "model_path", ""),
            bool(payload_value(payload, "use_gpu", False)),
            payload_value(payload, "gpu_device"),
        )
        return {
            "available": True,
            "loaded": True,
            "backend": label,
            "loadedModels": len(manager.models),
            "pid": os.getpid(),
            "protocolVersion": PROTOCOL_VERSION,
        }
    if command == "transcribe":
        return manager.transcribe(payload)
    if command == "align":
        return manager.align(payload)
    if command == "synthesize":
        return manager.synthesize(payload)
    if command == "unload":
        return {"count": manager.unload(payload_value(payload, "backend"))}
    if command == "shutdown":
        manager.unload()
        return {"shutdown": True, "pid": os.getpid(), "protocolVersion": PROTOCOL_VERSION}
    raise RuntimeError(f"Unknown command: {command}")
