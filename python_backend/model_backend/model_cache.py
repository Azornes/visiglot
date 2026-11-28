"""Hugging Face cache inspection and cancellable model downloads."""

from __future__ import annotations

import hashlib
import json
import logging
import os
import re
import shutil
import subprocess
import sys
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable

from .model_catalog import BACKEND_SPECS
from .registry import BackendSpec
from .paths import canonical_model_reference, huggingface_repo_id
from .runtime_context import CUSTOM_MODELS_DIR, EXTRA_MODELS_DIRS, HF_CACHE_DIR, LOGGER, PROJECT_ROOT


def _normalize_hf_cache_dir(path: Path) -> Path:
    if any(
        child.is_dir() and child.name.startswith("models--")
        for child in (path.iterdir() if path.is_dir() else ())
    ):
        return path
    hub = path / "hub"
    if hub.is_dir() or path.name.lower() == "huggingface":
        return hub
    return path


def huggingface_cache_root() -> Path | None:
    if HF_CACHE_DIR is not None:
        return _normalize_hf_cache_dir(HF_CACHE_DIR)
    try:
        from huggingface_hub.constants import HUGGINGFACE_HUB_CACHE

        return Path(HUGGINGFACE_HUB_CACHE).expanduser()
    except Exception:
        return None



@dataclass(frozen=True)
class ModelDownloadSpaceCheck:
    estimated_size_bytes: int | None
    free_disk_bytes: int | None
    insufficient: bool
    warning: str | None



def model_download_space_check(
    estimated_size_bytes: int | None,
    free_disk_bytes: int | None,
) -> ModelDownloadSpaceCheck:
    required_disk_bytes = (
        int(estimated_size_bytes * 1.1) if estimated_size_bytes else None
    )
    insufficient = bool(
        required_disk_bytes is not None
        and free_disk_bytes is not None
        and free_disk_bytes < required_disk_bytes
    )
    warning = None
    if insufficient:
        warning = (
            f"Approximately {estimated_size_bytes / (1024**3):.1f} GiB is required, "
            f"but only {free_disk_bytes / (1024**3):.1f} GiB is available"
        )
    return ModelDownloadSpaceCheck(
        estimated_size_bytes=estimated_size_bytes,
        free_disk_bytes=free_disk_bytes,
        insufficient=insufficient,
        warning=warning,
    )



def available_disk_bytes(path: Path | None = None) -> int | None:
    target = path or PROJECT_ROOT
    try:
        target = target if target.exists() else target.parent
        return int(shutil.disk_usage(target).free)
    except OSError:
        return None



def huggingface_cache_path(repo_id: str) -> Path | None:
    cache_root = huggingface_cache_root()
    if cache_root is None:
        return None
    root = cache_root.expanduser().resolve()
    target = (root / f"models--{repo_id.replace('/', '--')}").resolve()
    if target.parent != root:
        raise RuntimeError("Refusing to access a Hugging Face cache path outside the cache root")
    return target



def directory_size(path: Path) -> int:
    total = 0
    for root, _, files in os.walk(path):
        for name in files:
            try:
                total += (Path(root) / name).stat().st_size
            except OSError:
                continue
    return total



def inspect_huggingface_cache_path(
    repo_path: Path, *, include_revision: bool
) -> dict[str, Any]:
    snapshots = repo_path / "snapshots"
    downloaded = snapshots.is_dir() and any(snapshot.is_dir() for snapshot in snapshots.iterdir())
    metadata: dict[str, Any] = {
        "downloaded": downloaded,
        "location": str(repo_path),
        "sizeBytes": directory_size(repo_path),
    }
    if not include_revision:
        return metadata

    revision = None
    refs_main = repo_path / "refs" / "main"
    if refs_main.is_file():
        try:
            revision = refs_main.read_text(encoding="utf-8").strip() or None
        except OSError:
            revision = None
    if revision is None and snapshots.is_dir():
        revisions = sorted(
            (snapshot.name for snapshot in snapshots.iterdir() if snapshot.is_dir()),
            reverse=True,
        )
        revision = revisions[0] if revisions else None
    metadata["revision"] = revision
    return metadata



def huggingface_cache_entry(repo_id: str) -> dict[str, Any] | None:
    """Inspect one Hugging Face repo cache directory without scanning all repos."""
    if not huggingface_repo_id(repo_id):
        return None
    repo_path = huggingface_cache_path(repo_id)
    if repo_path is None or not repo_path.is_dir():
        return None
    return inspect_huggingface_cache_path(repo_path, include_revision=True)



def find_cached_snapshot(repo_id: str) -> Path | None:
    """Find the best existing local snapshot directory for a Hugging Face repo, if available."""
    if not huggingface_repo_id(repo_id):
        return None
    cache_path = huggingface_cache_path(repo_id)
    if cache_path is None or not cache_path.is_dir():
        return None

    snapshots_dir = cache_path / "snapshots"
    if not snapshots_dir.is_dir():
        return None

    # Check refs/main or refs/master first if present
    for ref_name in ("main", "master", "HEAD"):
        ref_file = cache_path / "refs" / ref_name
        if ref_file.is_file():
            try:
                rev = ref_file.read_text(encoding="utf-8").strip()
                rev_path = snapshots_dir / rev
                if rev_path.is_dir() and any(rev_path.iterdir()):
                    return rev_path
            except OSError:
                pass

    # Fallback: find the snapshot with the largest size
    candidates: list[tuple[int, Path]] = []
    for snapshot in snapshots_dir.iterdir():
        if snapshot.is_dir():
            try:
                files = list(snapshot.iterdir())
                if files:
                    total_size = sum(f.stat().st_size for f in files if f.is_file())
                    candidates.append((total_size, snapshot))
            except OSError:
                continue

    if candidates:
        candidates.sort(key=lambda item: item[0], reverse=True)
        best_size, best_path = candidates[0]
        if best_size > 0:
            return best_path

    return None




def local_model_revision(path: Path) -> str | None:
    """Create a cheap revision marker without hashing multi-gigabyte weights."""
    if not path.exists():
        return None
    if path.is_file():
        try:
            metadata = path.stat()
            return f"file:{metadata.st_size}:{metadata.st_mtime_ns}"
        except OSError:
            return None

    digest = hashlib.sha256()
    markers = (
        "config.json",
        "generation_config.json",
        "model_index.json",
        "tokenizer_config.json",
        "preprocessor_config.json",
    )
    found_marker = False
    for name in markers:
        marker = path / name
        if not marker.is_file():
            continue
        found_marker = True
        try:
            digest.update(name.encode("utf-8"))
            digest.update(marker.read_bytes())
        except OSError:
            continue

    if not found_marker:
        try:
            for child in sorted(path.iterdir(), key=lambda candidate: candidate.name.lower()):
                metadata = child.stat()
                digest.update(child.name.encode("utf-8"))
                digest.update(str(metadata.st_size).encode("ascii"))
                digest.update(str(metadata.st_mtime_ns).encode("ascii"))
        except OSError:
            return None
    return f"local:{digest.hexdigest()[:20]}"



def model_revision(backend: str, reference: str, resolved_reference: str) -> str | None:
    repo_id = huggingface_repo_id(resolved_reference)
    if repo_id:
        entry = huggingface_cache_entry(repo_id)
        revision = entry.get("revision") if entry else None
        return f"hf:{repo_id}@{revision or 'not-downloaded'}"

    local_path = Path(resolved_reference)
    revision = local_model_revision(local_path)
    if revision:
        return revision
    if reference:
        return f"reference:{canonical_model_reference(backend, reference)}"
    return None



def huggingface_cache_folder(repo_id: str) -> str:
    return f"models--{repo_id.replace('/', '--')}"



def huggingface_cache_entries() -> list[dict[str, Any]]:
    """Scan model cache directories below the Hugging Face cache root and configured extra roots."""
    roots: list[Path] = []
    cache_root = huggingface_cache_root()
    if cache_root is not None and cache_root.is_dir():
        roots.append(cache_root.expanduser().resolve())
    for candidate_dir in (CUSTOM_MODELS_DIR, *EXTRA_MODELS_DIRS):
        if candidate_dir is None or not candidate_dir.is_dir():
            continue
        roots.append(candidate_dir.expanduser().resolve())
        hub_sub = candidate_dir / "hub"
        if hub_sub.is_dir():
            roots.append(hub_sub.expanduser().resolve())

    entries = []
    seen_folders: set[str] = set()
    for root in roots:
        if not root.is_dir():
            continue
        for path in sorted(root.iterdir(), key=lambda candidate: candidate.name.lower()):
            if not path.is_dir() or path.is_symlink() or not path.name.startswith("models--"):
                continue
            folder_key = path.name.lower()
            if folder_key in seen_folders:
                continue
            encoded_repo = path.name.removeprefix("models--")
            if "--" not in encoded_repo:
                continue
            seen_folders.add(folder_key)
            metadata = inspect_huggingface_cache_path(path, include_revision=False)
            entries.append(
                {
                    "repoId": encoded_repo.replace("--", "/", 1),
                    "folderName": path.name,
                    **metadata,
                }
            )
    return entries



def _huggingface_snapshot_size(repo_id: str) -> int | None:
    """Return the repository's byte size when Hub metadata exposes file sizes."""
    try:
        from huggingface_hub import HfApi

        info = HfApi().model_info(repo_id, files_metadata=True)
        sizes = [
            int(sibling.size)
            for sibling in (info.siblings or [])
            if getattr(sibling, "size", None) is not None
        ]
        return sum(sizes) or None
    except Exception as error:
        LOGGER.debug("Could not inspect the Hugging Face model size for %s: %s", repo_id, error)
        return None



def _huggingface_downloaded_bytes(repo_id: str) -> int:
    """Count cached blob bytes, including resumable ``.incomplete`` files."""
    cache_path = huggingface_cache_path(repo_id)
    if cache_path is None:
        return 0
    blobs_path = cache_path / "blobs"
    if not blobs_path.is_dir():
        return 0
    total = 0
    try:
        for path in blobs_path.iterdir():
            if path.is_file() and not path.is_symlink():
                total += path.stat().st_size
    except OSError:
        return total
    return total



class ModelDownloadCancelled(RuntimeError):
    """Raised when an active Hugging Face download is intentionally cancelled."""



def _download_huggingface_snapshot_cancellable(
    repo_id: str,
    cancel_event: threading.Event,
    progress_callback: Callable[[int], None],
) -> Path:
    """Run the Hub downloader in a child process that can be terminated safely."""
    child_script = (
        "import contextlib, json, sys\n"
        "from huggingface_hub import snapshot_download\n"
        "with contextlib.redirect_stdout(sys.stderr):\n"
        "    snapshot_path = snapshot_download(repo_id=sys.argv[1])\n"
        "print(json.dumps({'path': str(snapshot_path)}))\n"
    )
    process = subprocess.Popen(
        [sys.executable, "-c", child_script, repo_id],
        cwd=str(PROJECT_ROOT),
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )
    output = ""
    try:
        while process.poll() is None:
            if cancel_event.wait(0.25):
                process.terminate()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()
                raise ModelDownloadCancelled(f"Download cancelled for {repo_id}")
            progress_callback(_huggingface_downloaded_bytes(repo_id))

        if process.stdout is not None:
            output = process.stdout.read()
        if process.returncode != 0:
            detail = output.strip()[-2000:]
            raise RuntimeError(
                f"Hugging Face download process failed for {repo_id}"
                + (f": {detail}" if detail else "")
            )

        for line in reversed(output.splitlines()):
            try:
                result = json.loads(line)
            except json.JSONDecodeError:
                continue
            path = result.get("path") if isinstance(result, dict) else None
            if path:
                return Path(str(path))
        raise RuntimeError(f"Hugging Face download process returned no snapshot path for {repo_id}")
    finally:
        if process.poll() is None:
            process.kill()
            process.wait()
        if process.stdout is not None:
            process.stdout.close()



def download_huggingface_snapshot(
    repo_id: str,
    progress_callback: Callable[[dict[str, Any]], None] | None = None,
    cancel_event: threading.Event | None = None,
) -> Path:
    """Download a snapshot and optionally report byte-level cache progress."""
    try:
        from huggingface_hub import snapshot_download
    except ImportError as error:
        raise RuntimeError(
            "Hugging Face downloads require the huggingface-hub package. Install the selected Python backend requirements."
        ) from error

    if progress_callback is None:
        return Path(snapshot_download(repo_id=repo_id))

    total_bytes = _huggingface_snapshot_size(repo_id)
    stop_monitor = threading.Event()
    started_at = time.monotonic()

    def emit(status: str, downloaded_bytes: int, *, error: str | None = None) -> None:
        bounded_bytes = min(downloaded_bytes, total_bytes) if total_bytes else downloaded_bytes
        elapsed = max(time.monotonic() - started_at, 0.001)
        speed = bounded_bytes / elapsed
        progress = (
            min(1.0, bounded_bytes / total_bytes)
            if total_bytes and total_bytes > 0
            else None
        )
        eta = (
            max(0.0, (total_bytes - bounded_bytes) / speed)
            if total_bytes and speed > 0
            else None
        )
        payload = {
            "repoId": repo_id,
            "status": status,
            "downloadedBytes": bounded_bytes,
            "totalBytes": total_bytes,
            "progress": progress,
            "speedBytesPerSecond": speed if speed > 0 else None,
            "etaSeconds": eta,
        }
        if error:
            payload["error"] = error
        try:
            progress_callback(payload)
        except Exception:
            LOGGER.debug("Model download progress callback failed", exc_info=True)

    if cancel_event is not None:
        emit("starting", _huggingface_downloaded_bytes(repo_id))
        try:
            snapshot_path = _download_huggingface_snapshot_cancellable(
                repo_id,
                cancel_event,
                lambda downloaded_bytes: emit("downloading", downloaded_bytes),
            )
        except ModelDownloadCancelled:
            emit("cancelled", _huggingface_downloaded_bytes(repo_id))
            raise
        except Exception as error:
            emit("failed", _huggingface_downloaded_bytes(repo_id), error=str(error))
            raise
        emit("completed", _huggingface_downloaded_bytes(repo_id))
        return snapshot_path

    def monitor() -> None:
        last_bytes = -1
        while not stop_monitor.wait(0.25):
            downloaded_bytes = _huggingface_downloaded_bytes(repo_id)
            if downloaded_bytes == last_bytes:
                continue
            last_bytes = downloaded_bytes
            emit("downloading", downloaded_bytes)

    emit("starting", _huggingface_downloaded_bytes(repo_id))
    monitor_thread = threading.Thread(
        target=monitor,
        name=f"model-download-progress-{repo_id.replace('/', '-')}",
        daemon=True,
    )
    monitor_thread.start()
    try:
        snapshot_path = Path(snapshot_download(repo_id=repo_id))
    except Exception as error:
        stop_monitor.set()
        monitor_thread.join(timeout=1.0)
        emit("failed", _huggingface_downloaded_bytes(repo_id), error=str(error))
        raise
    finally:
        stop_monitor.set()
        monitor_thread.join(timeout=1.0)

    downloaded_bytes = _huggingface_downloaded_bytes(repo_id)
    emit("completed", downloaded_bytes)
    return snapshot_path
