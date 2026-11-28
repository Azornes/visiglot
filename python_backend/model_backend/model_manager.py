"""Lifecycle and inference orchestration for loaded model backends."""

from __future__ import annotations

import collections
import importlib.util
import os
import shutil
import threading
import time
import traceback
import uuid
from collections.abc import Iterator
from pathlib import Path
from typing import Any, Callable

from . import model_cache
from .adapter_loading import discover_external_adapters
from .audio_io import audio_to_pcm as _audio_to_pcm
from .audio_io import pcm_audio_result as _pcm_audio_result
from .jobs import BackendJob
from .model_catalog import (
    BACKEND_SPECS,
    MODEL_CATALOG,
    SHARED_CATALOG,
    forced_aligner_language,
    language_name,
    optional_language,
)
from .model_cache import (
    ModelDownloadCancelled,
    available_disk_bytes,
    directory_size,
    download_huggingface_snapshot,
    find_cached_snapshot,
    huggingface_cache_folder,
    model_revision,
    model_download_space_check,
)
from .model_catalog import MODEL_ALIASES
from .model_references import (
    ManagedModelReference,
    loaded_model_key,
    model_operation_result as _model_operation_result,
    parse_loaded_model_key,
)
from .paths import (
    canonical_model_reference,
    huggingface_repo_id,
    model_requirements,
    required_audio_path,
    resolve_existing_local_path,
    resolve_local_path,
    resolve_model_reference,
)
from .protocol_helpers import _result_text, _serialize_alignment_result, apply_optional_seed, payload_value
from .registry import AdapterRegistry, BackendSpec, RegisteredAdapter
from .runtime_context import LOGGER, PROJECT_ROOT, PROTOCOL_VERSION
from .runtime_diagnostics import (
    cuda_available,
    cuda_memory_status,
    import_dots_tts_runtime,
    model_package_available,
    prepare_dots_tts_windows_compatibility,
    select_cuda_device,
)
from .synthesis_adapters import (
    FishSpeechRuntime,
    fish_speech_server_synthesize,
    fish_speech_synthesize,
    load_dots_tts_runtime,
    voxcpm_synthesize,
)
from .text_matching import Match, best_match, normalize_text, text_similarity


def _normalize_whisper_compute_type(value: Any, device: str) -> str:
    raw = str(value or "").strip().lower()
    allowed = {"float16", "int8_float16", "int8", "float32", "bfloat16"}
    if device == "cpu":
        if raw in {"int8", "float32"}:
            return raw
        return "int8"
    if raw in allowed:
        return raw
    return "float16"

class ModelManager:
    EXCLUSIVE_GPU_MODEL_VRAM_GB = 16.0

    def __init__(self) -> None:
        self.models: dict[str, tuple[str, Any]] = {}
        self.model_last_used: dict[str, float] = {}
        self._voxcpm_denoiser_loaded: dict[str, bool] = {}
        self._whisper_compute_types: dict[str, str] = {}
        self._torch_compile_loaded: dict[str, bool] = {}
        self.jobs: dict[str, BackendJob] = {}
        self.jobs_lock = threading.Lock()
        self.registry = AdapterRegistry()
        builtin_loaders: dict[str, AdapterLoader] = {
            "qwen3-asr": self._load_qwen_asr,
            "qwen3-forced-aligner": self._load_forced_aligner,
            "whisper": self._load_whisper,
            "crisperwhisper": self._load_crisperwhisper,
            "dots-tts": self._load_dots_tts,
            "fish-speech": self._load_fish_speech,
            "voxcpm": self._load_voxcpm,
        }
        for backend, spec in BACKEND_SPECS.items():
            self.registry.register_builtin(
                backend,
                spec,
                MODEL_CATALOG.get(backend, ()),
                loader=builtin_loaders[backend],
            )
        discover_external_adapters(self.registry)

    def _job_snapshot(self, job: BackendJob) -> dict[str, Any]:
        return {
            "jobId": job.job_id,
            "operation": job.operation,
            "status": job.status,
            "progress": max(0.0, min(1.0, float(job.progress))),
            "progressPayload": job.progress_payload,
            "result": job.result,
            "error": job.error,
        }

    def start_job(self, operation: str, request: dict[str, Any]) -> dict[str, Any]:
        operation = str(operation or "").strip()
        if operation not in {"synthesize", "transcribe", "align", "download_model"}:
            raise RuntimeError(f"Unsupported backend job operation: {operation}")
        if not isinstance(request, dict):
            raise RuntimeError("Backend job request must be an object")

        job = BackendJob(job_id=uuid.uuid4().hex, operation=operation)
        with self.jobs_lock:
            self.jobs[job.job_id] = job

        worker = threading.Thread(
            target=self._run_job,
            args=(job, dict(request)),
            name=f"model-backend-job-{job.job_id[:8]}",
            daemon=True,
        )
        worker.start()
        LOGGER.info("Started backend job %s (%s)", job.job_id, operation)
        return self._job_snapshot(job)

    def _run_job(self, job: BackendJob, request: dict[str, Any]) -> None:
        def report_download_progress(progress: dict[str, Any]) -> None:
            with self.jobs_lock:
                job.progress_payload = dict(progress)
                fraction = progress.get("progress")
                if isinstance(fraction, (int, float)):
                    job.progress = max(0.0, min(1.0, float(fraction)))

        try:
            if job.cancel_event.is_set():
                job.status = "cancelled"
                return
            if job.operation == "synthesize":
                result = self.synthesize(request)
            elif job.operation == "transcribe":
                result = self.transcribe(request)
            elif job.operation == "align":
                result = self.align(request)
            else:
                result = self.download_model(
                    payload_value(request, "backend", ""),
                    payload_value(request, "model_path", ""),
                    progress_callback=report_download_progress,
                    cancel_event=job.cancel_event,
                )
            with self.jobs_lock:
                if job.cancel_event.is_set():
                    job.status = "cancelled"
                    job.result = None
                else:
                    job.status = "completed"
                    job.progress = 1.0
                    job.result = result
        except Exception as error:
            cancelled = job.cancel_event.is_set()
            with self.jobs_lock:
                if cancelled:
                    job.status = "cancelled"
                    job.error = None
                else:
                    job.status = "failed"
                    job.error = str(error)
            if cancelled:
                LOGGER.info("Backend job %s cancelled", job.job_id)
            else:
                LOGGER.exception("Backend job %s failed", job.job_id)

    def job_status(self, job_id: str) -> dict[str, Any]:
        job_id = str(job_id or "").strip()
        with self.jobs_lock:
            job = self.jobs.get(job_id)
            if job is None:
                raise RuntimeError(f"Unknown backend job: {job_id}")
            return self._job_snapshot(job)

    def _cancel_job_locked(self, job: BackendJob) -> bool:
        if job.status in {"completed", "failed", "cancelled"}:
            return False
        job.cancel_event.set()
        job.status = "cancelling" if job.operation == "download_model" else "cancelled"
        job.error = None
        job.result = None
        return True

    def cancel_job(self, job_id: str) -> bool:
        job_id = str(job_id or "").strip()
        with self.jobs_lock:
            job = self.jobs.get(job_id)
            if job is None:
                return False
            cancelled = self._cancel_job_locked(job)
        if cancelled:
            LOGGER.info("Cancelled backend job %s", job_id)
        return cancelled

    def cancel_jobs(self) -> int:
        with self.jobs_lock:
            active = [job for job in self.jobs.values() if self._cancel_job_locked(job)]
        if active:
            LOGGER.info("Cancelled %d backend job(s)", len(active))
        return len(active)

    def _adapter(self, backend: str) -> RegisteredAdapter:
        adapter = self.registry.get(backend)
        if adapter is None:
            raise RuntimeError(f"Unsupported model backend: {backend}")
        return adapter

    def _remove_model(self, key: str) -> None:
        loaded = self.models.pop(key, None)
        self.model_last_used.pop(key, None)
        self._voxcpm_denoiser_loaded.pop(key, None)
        self._whisper_compute_types.pop(key, None)
        self._torch_compile_loaded.pop(key, None)
        if loaded is not None and isinstance(loaded[1], FishSpeechRuntime):
            try:
                loaded[1].close()
            except Exception:
                LOGGER.debug("Could not close Fish Speech runtime %s", key, exc_info=True)

    def _touch_model(self, key: str) -> None:
        self.model_last_used[key] = time.monotonic()

    def _gpu_reserve_bytes(self) -> int:
        try:
            raw_reserve = os.environ.get(
                "VISIGLOT_GPU_RESERVE_GB",
                os.environ.get("SUBTITLES_TO_DUBBING_GPU_RESERVE_GB", "1.0"),
            )
            reserve_gb = max(0.0, float(raw_reserve))
        except ValueError:
            reserve_gb = 1.0
        return int(reserve_gb * (1024**3))

    def _reclaim_gpu_memory(
        self,
        backend: str,
        model_path: str,
        use_gpu: bool,
        gpu_device: int | None,
    ) -> None:
        if not use_gpu or not cuda_available():
            return
        requirements = model_requirements(backend, model_path)
        estimated_vram_gb = requirements.get("estimatedVramGb")
        if not estimated_vram_gb:
            return

        required_bytes = int(float(estimated_vram_gb) * (1024**3))
        reserve_bytes = self._gpu_reserve_bytes()
        exclusive_gpu_model = float(estimated_vram_gb) >= self.EXCLUSIVE_GPU_MODEL_VRAM_GB
        requested_key = loaded_model_key(backend, model_path, use_gpu, gpu_device)
        candidates = []
        for key in self.models:
            parsed = parse_loaded_model_key(key)
            if parsed is None or not parsed[2] or key == requested_key:
                continue
            candidates.append((self.model_last_used.get(key, 0.0), key))
        candidates.sort()
        while candidates:
            memory = cuda_memory_status()
            free_bytes = memory.get("freeBytes")
            if (
                not exclusive_gpu_model
                and (free_bytes is None or int(free_bytes) >= required_bytes + reserve_bytes)
            ):
                return
            _, victim = candidates.pop(0)
            if exclusive_gpu_model:
                LOGGER.warning(
                    "Releasing cached GPU model %s before loading exclusive GPU model %s "
                    "(estimated VRAM %.1f GB)",
                    victim,
                    backend,
                    float(estimated_vram_gb),
                )
            else:
                LOGGER.warning(
                    "Releasing least-recently-used model %s before loading %s (free=%s, required=%s)",
                    victim,
                    backend,
                    free_bytes,
                    required_bytes,
                )
            self._remove_model(victim)
            try:
                import gc
                import torch

                gc.collect()
                if torch.cuda.is_available():
                    torch.cuda.empty_cache()
            except Exception:
                pass

    def loaded_model_details(self) -> list[dict[str, Any]]:
        details = []
        for key, (label, _) in self.models.items():
            parsed = parse_loaded_model_key(key)
            if parsed is None:
                continue
            backend, model_path, use_gpu, gpu_device = parsed
            requirements = model_requirements(backend, model_path)
            details.append(
                {
                    "backend": backend,
                    "modelPath": model_path,
                    "label": label,
                    "useGpu": use_gpu,
                    "gpuDevice": int(gpu_device or 0),
                    "estimatedVramGb": requirements.get("estimatedVramGb"),
                    "lastUsed": self.model_last_used.get(key),
                }
            )
        return sorted(details, key=lambda item: (item["backend"], item["modelPath"]))

    def _device(self, use_gpu: bool, gpu_device: int | None) -> str:
        if use_gpu and cuda_available():
            return f"cuda:{int(gpu_device or 0)}"
        return "cpu"

    def _load_qwen_component(
        self,
        model_path: str,
        use_gpu: bool,
        gpu_device: int | None,
        *,
        display_name: str,
        backend_install_message: str,
        missing_path_message: str,
        factory: Callable[..., Any],
        extra_options: dict[str, Any] | None = None,
    ) -> Any:
        try:
            import torch
        except ImportError as error:
            raise RuntimeError(backend_install_message) from error

        if not model_path:
            raise RuntimeError(missing_path_message)
        repo_id = huggingface_repo_id(model_path)
        if repo_id:
            cached_snapshot = find_cached_snapshot(repo_id)
            if cached_snapshot is not None:
                LOGGER.info("Using cached %s snapshot from %s", display_name, cached_snapshot)
                model_path = str(cached_snapshot)
        device = self._device(use_gpu, gpu_device)
        LOGGER.info("Loading %s model %s on %s", display_name, model_path, device)
        options: dict[str, Any] = {
            "dtype": torch.bfloat16 if device != "cpu" else torch.float32,
            "device_map": device,
        }
        options.update(extra_options or {})
        return factory(model_path, **options)

    def _load_qwen_asr(self, model_path: str, use_gpu: bool, gpu_device: int | None) -> Any:
        try:
            from qwen_asr import Qwen3ASRModel
        except ImportError as error:
            raise RuntimeError(
                "Qwen3-ASR backend is not installed. Install python_backend/requirements-qwen.txt"
            ) from error

        return self._load_qwen_component(
            model_path,
            use_gpu,
            gpu_device,
            display_name="Qwen3-ASR",
            backend_install_message=(
                "Qwen3-ASR backend is not installed. Install python_backend/requirements-qwen.txt"
            ),
            missing_path_message="Qwen3-ASR requires a local model path or Hugging Face model id",
            factory=Qwen3ASRModel.from_pretrained,
            extra_options={"max_inference_batch_size": 1, "max_new_tokens": 256},
        )

    def _load_forced_aligner(self, model_path: str, use_gpu: bool, gpu_device: int | None) -> Any:
        try:
            from qwen_asr import Qwen3ForcedAligner
        except ImportError as error:
            raise RuntimeError(
                "Qwen3 ForcedAligner backend is not installed. Install python_backend/requirements-qwen.txt"
            ) from error

        return self._load_qwen_component(
            model_path,
            use_gpu,
            gpu_device,
            display_name="Qwen3-ForcedAligner",
            backend_install_message=(
                "Qwen3 ForcedAligner backend is not installed. Install python_backend/requirements-qwen.txt"
            ),
            missing_path_message="Qwen3-ForcedAligner requires a local model path or Hugging Face model id",
            factory=Qwen3ForcedAligner.from_pretrained,
        )

    def _load_whisper(
        self,
        model_path: str,
        use_gpu: bool,
        gpu_device: int | None,
        *,
        compute_type: str | None = None,
    ) -> Any:
        try:
            from faster_whisper import WhisperModel
        except ImportError as error:
            raise RuntimeError(
                "Whisper Python backend is not installed. Install python_backend/requirements-whisper.txt"
            ) from error

        if not model_path:
            raise RuntimeError("Whisper requires a model name or a CTranslate2 model directory")
        repo_id = huggingface_repo_id(model_path)
        if repo_id:
            cached_snapshot = find_cached_snapshot(repo_id)
            if cached_snapshot is not None:
                LOGGER.info("Using cached Whisper snapshot from %s", cached_snapshot)
                model_path = str(cached_snapshot)
        device = self._device(use_gpu, gpu_device)
        effective_compute_type = _normalize_whisper_compute_type(compute_type, device)
        LOGGER.info(
            "Loading Whisper model %s on %s (compute_type=%s)",
            model_path,
            device,
            effective_compute_type,
        )
        loaded = WhisperModel(
            model_path,
            device="cuda" if device != "cpu" else "cpu",
            device_index=int(gpu_device or 0),
            compute_type=effective_compute_type,
        )
        key = loaded_model_key("whisper", resolve_model_reference(model_path), use_gpu, gpu_device)
        self._whisper_compute_types[key] = effective_compute_type
        return loaded

    def _load_crisperwhisper(self, model_path: str, use_gpu: bool, gpu_device: int | None) -> Any:
        try:
            from crisperwhisper import CrisperWhisperModel
        except ImportError as error:
            raise RuntimeError(
                "CrisperWhisper backend is not installed. Run scripts\\setup-python-backend-crisperwhisper.bat"
            ) from error

        if not model_path:
            raise RuntimeError("CrisperWhisper requires a model name, Hugging Face model id, or local path")
        repo_id = huggingface_repo_id(model_path)
        if repo_id:
            cached_snapshot = find_cached_snapshot(repo_id)
            if cached_snapshot is not None:
                LOGGER.info("Using cached CrisperWhisper snapshot from %s", cached_snapshot)
                model_path = str(cached_snapshot)
        device = self._device(use_gpu, gpu_device)
        use_cuda = device != "cpu"
        LOGGER.info("Loading CrisperWhisper model %s on %s", model_path, device)
        return CrisperWhisperModel(
            model_path,
            backend="transformers",
            compute_type="float16" if use_cuda else "float32",
            device="cuda" if use_cuda else "cpu",
            device_index=int(gpu_device or 0),
        )

    def _load_dots_tts(
        self,
        model_path: str,
        use_gpu: bool,
        gpu_device: int | None,
        *,
        optimize: bool = False,
    ) -> Any:
        prepare_dots_tts_windows_compatibility()
        try:
            import torch
            dots_tts_runtime = import_dots_tts_runtime()
        except (ImportError, OSError, RuntimeError) as error:
            raise RuntimeError(
                "dots.tts backend is not installed. Run scripts\\setup-python-backend-dots.bat"
            ) from error

        if not model_path:
            raise RuntimeError("dots.tts requires a local model path or Hugging Face model id")
        repo_id = huggingface_repo_id(model_path)
        if repo_id:
            cached_snapshot = find_cached_snapshot(repo_id)
            if cached_snapshot is not None:
                LOGGER.info("Using cached dots.tts snapshot from %s", cached_snapshot)
                model_path = str(cached_snapshot)
        if use_gpu and torch.cuda.is_available() and gpu_device is not None:
            torch.cuda.set_device(int(gpu_device))
        cuda = bool(use_gpu and torch.cuda.is_available())
        precision = "bfloat16" if cuda else "float32"
        effective_optimize = bool(cuda and optimize)
        LOGGER.info(
            "Loading dots.tts model %s on %s (optimize=%s)",
            model_path,
            "cuda" if cuda else "cpu",
            effective_optimize,
        )
        loaded = load_dots_tts_runtime(
            dots_tts_runtime,
            model_path,
            precision=precision,
            optimize=effective_optimize,
            warmup_on_optimize=effective_optimize,
        )
        key = loaded_model_key("dots-tts", resolve_model_reference(model_path), use_gpu, gpu_device)
        self._torch_compile_loaded[key] = effective_optimize
        return loaded

    def _load_fish_speech(
        self,
        model_path: str,
        use_gpu: bool,
        gpu_device: int | None,
        *,
        compile_model: bool = False,
    ) -> Any:
        try:
            import torch
            from fish_speech.inference_engine import TTSInferenceEngine
            from fish_speech.models.dac.inference import load_model as load_decoder_model
            from fish_speech.models.text2semantic.inference import launch_thread_safe_queue
        except ImportError as error:
            raise RuntimeError(
                "Fish Speech local runtime is not installed. Run scripts\\setup-python-backend-fish.bat"
            ) from error
        if not model_path:
            raise RuntimeError("Fish Speech requires a local checkpoint path or Hugging Face model id")

        checkpoint_path = resolve_local_path(model_path)
        if not checkpoint_path.is_dir():
            repo_id = huggingface_repo_id(model_path)
            if repo_id is None:
                raise RuntimeError(f"Fish Speech checkpoint does not exist: {checkpoint_path}")
            cached_snapshot = find_cached_snapshot(repo_id)
            if cached_snapshot is not None:
                LOGGER.info("Using cached Fish Speech snapshot from %s", cached_snapshot)
                checkpoint_path = cached_snapshot
            else:
                try:
                    LOGGER.info("Resolving Fish Speech checkpoint %s from the Hugging Face cache", repo_id)
                    checkpoint_path = download_huggingface_snapshot(repo_id)
                except Exception as error:
                    raise RuntimeError(
                        f"Fish Speech checkpoint {repo_id} is not available locally. "
                        "Download it from the Model Center first."
                    ) from error

        decoder_checkpoint = checkpoint_path / "codec.pth"
        if not decoder_checkpoint.is_file():
            raise RuntimeError(
                f"Fish Speech checkpoint is incomplete: missing {decoder_checkpoint}"
            )

        device = self._device(use_gpu, gpu_device)
        if device != "cpu" and torch.cuda.is_available() and gpu_device is not None:
            torch.cuda.set_device(int(gpu_device))
        precision = torch.bfloat16
        effective_compile = bool(device != "cpu" and compile_model)
        LOGGER.info(
            "Loading local Fish Speech S2 model %s on %s (compile=%s)",
            checkpoint_path,
            device,
            effective_compile,
        )
        llama_queue = launch_thread_safe_queue(
            checkpoint_path=checkpoint_path,
            device=device,
            precision=precision,
            compile=effective_compile,
        )
        decoder_model = load_decoder_model(
            config_name="modded_dac_vq",
            checkpoint_path=decoder_checkpoint,
            device=device,
        )
        inference_engine = TTSInferenceEngine(
            llama_queue=llama_queue,
            decoder_model=decoder_model,
            compile=effective_compile,
            precision=precision,
        )
        key = loaded_model_key("fish-speech", resolve_model_reference(model_path), use_gpu, gpu_device)
        self._torch_compile_loaded[key] = effective_compile
        return FishSpeechRuntime(
            inference_engine=inference_engine,
            llama_queue=llama_queue,
            device=device,
        )

    def _load_voxcpm(
        self,
        model_path: str,
        use_gpu: bool,
        gpu_device: int | None,
        *,
        load_denoiser: bool = False,
        optimize: bool | None = None,
    ) -> Any:
        try:
            from voxcpm import VoxCPM
        except ImportError as error:
            raise RuntimeError(
                "VoxCPM backend is not installed. Run scripts\\setup-python-backend-voxcpm.bat"
            ) from error

        if not model_path:
            raise RuntimeError("VoxCPM requires a local checkpoint path or Hugging Face model id")
        repo_id = huggingface_repo_id(model_path)
        if repo_id:
            cached_snapshot = find_cached_snapshot(repo_id)
            if cached_snapshot is not None:
                LOGGER.info("Using cached VoxCPM snapshot from %s", cached_snapshot)
                model_path = str(cached_snapshot)
        cuda = bool(use_gpu and cuda_available())
        device = "cuda" if cuda else "cpu"
        # torch.compile has multi-minute Triton/MSVC JIT compile overhead on Windows during warm-up.
        # Keep optimize=False by default for fast, responsive loading; allow explicit UI option or VOXCPM_OPTIMIZE=1.
        effective_optimize = bool(
            cuda and (optimize if optimize is not None else os.getenv("VOXCPM_OPTIMIZE", "0") == "1")
        )
        if cuda:
            try:
                select_cuda_device(gpu_device)
            except Exception as error:
                raise RuntimeError(f"Could not select CUDA device {gpu_device or 0}: {error}") from error
        LOGGER.info(
            "Loading VoxCPM model %s on %s%s",
            model_path,
            device,
            " with torch.compile optimization" if effective_optimize else " without CUDA compile optimization",
        )
        try:
            from windows_compat.hf_compat import apply_windows_hf_patches
            apply_windows_hf_patches()
        except Exception:
            pass

        try:
            loaded = VoxCPM.from_pretrained(
                model_path,
                load_denoiser=load_denoiser,
                optimize=effective_optimize,
                device=device,
            )
            key = loaded_model_key("voxcpm", resolve_model_reference(model_path), use_gpu, gpu_device)
            self._voxcpm_denoiser_loaded[key] = bool(load_denoiser)
            self._torch_compile_loaded[key] = effective_optimize
            return loaded
        except Exception as error:
            raise RuntimeError(f"Could not load VoxCPM model {model_path}: {error}") from error

    @staticmethod
    def _default_model_label(backend: str, use_gpu: bool) -> str:
        runtime_backend = {
            "dots-tts": "dots.tts",
            "fish-speech": "Fish Speech local",
            "voxcpm": "VoxCPM local",
        }.get(backend, backend)
        device = "cuda" if use_gpu and cuda_available() else "cpu"
        return f"python {runtime_backend} {device}"

    def load(self, backend: str, model_path: str, use_gpu: bool, gpu_device: int | None) -> str:
        model_path = resolve_model_reference(model_path)
        key = loaded_model_key(backend, model_path, use_gpu, gpu_device)
        if key in self.models:
            self._reclaim_gpu_memory(backend, model_path, use_gpu, gpu_device)
            self._touch_model(key)
            return self.models[key][0]
        adapter = self._adapter(backend)
        self._reclaim_gpu_memory(backend, model_path, use_gpu, gpu_device)
        if adapter.loader is None:
            raise RuntimeError(
                f"Adapter {backend} does not provide a model loader. "
                "Add loader=... to its register(registry) call."
            )
        loaded = adapter.loader(model_path, use_gpu, gpu_device)
        if isinstance(loaded, tuple) and len(loaded) == 2 and isinstance(loaded[0], str):
            label, model = loaded
        else:
            label = self._default_model_label(backend, use_gpu)
            model = loaded
        self.models[key] = (label, model)
        self._touch_model(key)
        return label

    def _find(self, backend: str, model_path: str, use_gpu: bool, gpu_device: int | None) -> tuple[str, Any]:
        model_path = resolve_model_reference(model_path)
        label = self.load(backend, model_path, use_gpu, gpu_device)
        key = loaded_model_key(backend, model_path, use_gpu, gpu_device)
        return label, self.models[key][1]

    def _find_adapter(
        self,
        backend: str,
        model_path: str,
        use_gpu: bool,
        gpu_device: int | None,
    ) -> tuple[str, Any, RegisteredAdapter]:
        label, model = self._find(backend, model_path, use_gpu, gpu_device)
        return label, model, self._adapter(backend)

    def transcribe(self, request: dict[str, Any]) -> dict[str, Any]:
        backend = payload_value(request, "backend") or payload_value(request, "asr_backend", "whisper")
        model_path = payload_value(request, "model_path", "")
        if backend == "qwen3-asr":
            model_path = payload_value(request, "qwen_model_path") or model_path
        use_gpu = bool(payload_value(request, "use_gpu", False))
        gpu_device = payload_value(request, "gpu_device")
        if backend == "whisper":
            raw_compute = payload_value(request, "whisper_compute_type")
            if raw_compute is not None and str(raw_compute).strip().lower() not in {"", "auto", "default"}:
                resolved_ref = resolve_model_reference(model_path)
                device = self._device(use_gpu, gpu_device)
                want_compute = _normalize_whisper_compute_type(raw_compute, device)
                w_key = loaded_model_key(backend, resolved_ref, use_gpu, gpu_device)
                if w_key not in self.models or self._whisper_compute_types.get(w_key) != want_compute:
                    if w_key in self.models:
                        self._remove_model(w_key)
                    self._reclaim_gpu_memory(backend, resolved_ref, use_gpu, gpu_device)
                    loaded_model = self._load_whisper(
                        resolved_ref,
                        use_gpu,
                        gpu_device,
                        compute_type=want_compute,
                    )
                    self.models[w_key] = (
                        self._default_model_label(backend, use_gpu),
                        loaded_model,
                    )
                    self._touch_model(w_key)
        label, model, adapter = self._find_adapter(
            backend,
            model_path,
            use_gpu,
            gpu_device,
        )
        if adapter.transcribe is not None:
            return adapter.transcribe(model, request, label)
        audio_path = required_audio_path(request, "Transcription requires an audio path")

        if backend == "qwen3-asr":
            qwen_language = language_name(payload_value(request, "language"))
            result = model.transcribe(
                audio=[str(audio_path)],
                language=[qwen_language] if qwen_language else None,
                return_time_stamps=False,
            )[0]
            transcription = _result_text(result)
        elif backend == "whisper":
            whisper_kwargs: dict[str, Any] = {
                "language": (payload_value(request, "language") or None),
                "beam_size": 5,
            }
            if bool(payload_value(request, "whisper_vad_filter", False)):
                whisper_kwargs["vad_filter"] = True
            initial_prompt = str(payload_value(request, "whisper_initial_prompt") or "").strip()
            if initial_prompt:
                whisper_kwargs["initial_prompt"] = initial_prompt
            segments, _ = model.transcribe(audio_path, **whisper_kwargs)
            transcription = " ".join(segment.text for segment in segments).strip()
        elif backend == "crisperwhisper":
            raw_mode = str(payload_value(request, "transcription_mode") or "verbatim").strip().lower()
            if raw_mode not in {"verbatim", "intended", "verbatimize"}:
                raw_mode = "verbatim"
            crisper_options = {"mode": raw_mode, "word_timestamps": False}
            crisper_language = optional_language(payload_value(request, "language"))
            if crisper_language:
                crisper_options["language"] = crisper_language
            result = model.transcribe(str(audio_path), **crisper_options)
            transcription = _result_text(result)
        else:
            raise RuntimeError(f"Backend does not support transcription: {backend}")

        expected_similarity, match = best_match(
            payload_value(request, "expected_text", ""),
            transcription,
            payload_value(request, "neighbor_texts", []),
        )
        return {
            "available": True,
            "transcribedText": transcription.strip(),
            "similarity": expected_similarity,
            "confidence": match.similarity,
            "bestMatchStartOffset": match.start_offset,
            "bestMatchEndOffset": match.end_offset,
            "bestMatchSimilarity": match.similarity,
            "bestMatchText": match.text,
            "backend": label,
        }

    def align(self, request: dict[str, Any]) -> dict[str, Any]:
        backend = str(payload_value(request, "backend", "qwen3-forced-aligner") or "qwen3-forced-aligner").strip()
        if backend not in {"qwen3-forced-aligner", "crisperwhisper"}:
            raise RuntimeError(f"Backend does not support forced alignment: {backend}")

        label, model, adapter = self._find_adapter(
            backend,
            payload_value(request, "model_path", ""),
            bool(payload_value(request, "use_gpu", False)),
            payload_value(request, "gpu_device"),
        )
        if adapter.align is not None:
            return adapter.align(model, request, label)
        audio_path = required_audio_path(request, "Forced alignment requires an audio path")
        text = str(payload_value(request, "text", "") or "").strip()
        if not text:
            raise RuntimeError("Forced alignment requires non-empty text")

        if backend == "crisperwhisper":
            options: dict[str, Any] = {}
            language = optional_language(payload_value(request, "language"))
            if language:
                options["language"] = language
            result = model.forced_align(str(audio_path), text, **options)
            return _serialize_alignment_result(result, label)

        result = model.align(
            audio=str(audio_path),
            text=text,
            language=forced_aligner_language(payload_value(request, "language")),
        )
        return _serialize_alignment_result(result, label)

    def synthesize(self, request: dict[str, Any]) -> dict[str, Any]:
        backend = str(payload_value(request, "backend", "dots-tts") or "dots-tts").strip()
        model_path = payload_value(request, "model_path", "")
        if backend == "fish-speech" and payload_value(request, "use_local", True) is False:
            return fish_speech_synthesize(
                None,
                request,
                self._default_model_label(backend, False).replace("local", "server"),
            )
        use_gpu = bool(payload_value(request, "use_gpu", True))
        gpu_device = payload_value(request, "gpu_device")
        want_compile = bool(payload_value(request, "torch_compile", False))
        resolved_ref = resolve_model_reference(model_path) if model_path else ""
        if backend == "voxcpm":
            want_denoise = bool(payload_value(request, "denoise", False))
            vox_key = loaded_model_key(backend, resolved_ref, use_gpu, gpu_device)
            if (want_denoise or want_compile) and (
                vox_key not in self.models
                or (want_denoise and not self._voxcpm_denoiser_loaded.get(vox_key, False))
                or (want_compile and not self._torch_compile_loaded.get(vox_key, False))
            ):
                if vox_key in self.models:
                    self._remove_model(vox_key)
                self._reclaim_gpu_memory(backend, resolved_ref, use_gpu, gpu_device)
                load_kwargs: dict[str, Any] = {
                    "load_denoiser": want_denoise or self._voxcpm_denoiser_loaded.get(vox_key, False),
                }
                if want_compile:
                    load_kwargs["optimize"] = True
                loaded_model = self._load_voxcpm(
                    resolved_ref,
                    use_gpu,
                    gpu_device,
                    **load_kwargs,
                )
                self.models[vox_key] = (
                    self._default_model_label(backend, use_gpu),
                    loaded_model,
                )
                self._touch_model(vox_key)
        elif backend in {"dots-tts", "fish-speech"} and want_compile:
            compile_key = loaded_model_key(backend, resolved_ref, use_gpu, gpu_device)
            if compile_key not in self.models or not self._torch_compile_loaded.get(compile_key, False):
                if compile_key in self.models:
                    self._remove_model(compile_key)
                self._reclaim_gpu_memory(backend, resolved_ref, use_gpu, gpu_device)
                if backend == "dots-tts":
                    loaded_model = self._load_dots_tts(resolved_ref, use_gpu, gpu_device, optimize=True)
                else:
                    loaded_model = self._load_fish_speech(resolved_ref, use_gpu, gpu_device, compile_model=True)
                self.models[compile_key] = (
                    self._default_model_label(backend, use_gpu),
                    loaded_model,
                )
                self._touch_model(compile_key)
        label, model, adapter = self._find_adapter(
            backend,
            model_path,
            use_gpu,
            gpu_device,
        )
        if adapter.synthesize is not None:
            return adapter.synthesize(model, request, label)
        text = str(payload_value(request, "text", "")).strip()
        if not text:
            raise RuntimeError(f"{backend} synthesis requires non-empty text")

        if backend == "fish-speech":
            return fish_speech_synthesize(model, request, label)
        if backend == "voxcpm":
            return voxcpm_synthesize(model, request, label)
        if backend != "dots-tts":
            raise RuntimeError(f"Backend does not support synthesis: {backend}")

        dots_kwargs: dict[str, Any] = {
            "text": text,
            "prompt_audio_path": payload_value(request, "prompt_audio_path"),
            "prompt_text": payload_value(request, "prompt_text"),
            "language": payload_value(request, "language"),
            "num_steps": payload_value(request, "num_steps"),
            "guidance_scale": payload_value(request, "guidance_scale"),
            "speaker_scale": float(payload_value(request, "speaker_scale", 1.5)),
        }
        ode_method = payload_value(request, "ode_method")
        if ode_method:
            dots_kwargs["ode_method"] = str(ode_method)
        template_name = payload_value(request, "template_name")
        if template_name:
            dots_kwargs["template_name"] = str(template_name)
        normalize_text = payload_value(request, "normalize_text")
        if normalize_text is not None:
            dots_kwargs["normalize_text"] = bool(normalize_text)

        apply_optional_seed(payload_value(request, "seed"))
        result = model.generate(**dots_kwargs)
        audio = result["audio"].detach().float().cpu().numpy().reshape(-1)
        pcm = _audio_to_pcm(audio, dtype="float32")
        return _pcm_audio_result(pcm, result["sample_rate"], label)

    def unload(self, backend: str | None = None) -> int:
        keys = []
        for key in self.models:
            parsed = parse_loaded_model_key(key)
            if backend is None or (parsed is not None and parsed[0] == backend):
                keys.append(key)
        for key in keys:
            self._remove_model(key)
        if keys:
            try:
                import torch

                if torch.cuda.is_available():
                    torch.cuda.empty_cache()
            except Exception:
                pass
        LOGGER.info("Unloaded %d model(s)", len(keys))
        return len(keys)

    def _loaded_model_count(self, backend: str, reference: str, resolved_reference: str) -> int:
        loaded_references = {
            candidate
            for candidate in {reference, resolved_reference, resolve_model_reference(reference)}
            if candidate
        }
        return sum(
            1
            for key in self.models
            if (parsed := parse_loaded_model_key(key)) is not None
            and parsed[0] == backend
            and parsed[1] in loaded_references
        )

    def _inspect_managed_model_reference(
        self,
        backend: str,
        model_path: str,
        *,
        operation: str | None = None,
        inspect_cache: bool = True,
    ) -> ManagedModelReference:
        backend = str(backend or "").strip()
        reference = str(model_path or "").strip()
        if operation is not None and self.registry.get(backend) is None:
            raise RuntimeError(f"Unsupported model backend: {backend}")
        if operation is not None and not reference:
            raise RuntimeError(f"Model {operation} requires a model reference")

        resolved_reference = canonical_model_reference(backend, reference)
        repo_id = huggingface_repo_id(resolved_reference)
        local_path = None
        cache_path = (
            model_cache.huggingface_cache_path(repo_id)
            if repo_id and (inspect_cache or operation == "removal")
            else None
        )
        cache_entry = None
        downloaded = False
        location = None
        size_bytes = None

        if inspect_cache and reference and Path(resolved_reference).exists():
            local_path = Path(resolved_reference)
            downloaded = True
            location = str(local_path)
            size_bytes = directory_size(local_path) if local_path.is_dir() else local_path.stat().st_size
        elif repo_id and inspect_cache:
            cache_entry = model_cache.huggingface_cache_entry(repo_id)
            if cache_entry:
                downloaded = bool(cache_entry["downloaded"])
                location = cache_entry["location"]
                size_bytes = cache_entry["sizeBytes"]

        return ManagedModelReference(
            backend=backend,
            configured_reference=reference,
            resolved_reference=resolved_reference,
            repo_id=repo_id,
            local_path=local_path,
            cache_path=cache_path,
            cache_entry=cache_entry,
            downloaded=downloaded,
            location=location,
            size_bytes=size_bytes,
        )

    def download_model(
        self,
        backend: str,
        model_path: str,
        progress_callback: Callable[[dict[str, Any]], None] | None = None,
        cancel_event: threading.Event | None = None,
    ) -> dict[str, Any]:
        model_reference = self._inspect_managed_model_reference(
            backend,
            model_path,
            operation="download",
        )
        backend = model_reference.backend
        reference = model_reference.configured_reference
        repo_id = model_reference.repo_id
        if repo_id is None:
            if model_reference.local_path is not None:
                return _model_operation_result(
                    backend=backend,
                    configured_reference=reference,
                    resolved_reference=model_reference.resolved_reference,
                    downloaded=True,
                    already_present=True,
                    deleted=False,
                    location=model_reference.location,
                    size_bytes=model_reference.size_bytes,
                    message="Model is already available at the configured local path",
                )
            raise RuntimeError(
                "Only Hugging Face repository IDs can be downloaded automatically; choose a local model that exists or enter org/model."
            )

        if model_reference.cache_entry and model_reference.downloaded:
            return _model_operation_result(
                backend=backend,
                configured_reference=reference,
                resolved_reference=repo_id,
                downloaded=True,
                already_present=True,
                deleted=False,
                location=model_reference.location,
                size_bytes=model_reference.size_bytes,
                message="Model is already present in the Hugging Face cache",
            )

        requirements = model_requirements(backend, reference)
        disk_space = model_download_space_check(
            requirements["estimatedSizeBytes"],
            available_disk_bytes(model_cache.huggingface_cache_root() or PROJECT_ROOT),
        )
        if disk_space.insufficient:
            raise RuntimeError(
                "Not enough free disk space for this model: "
                f"approximately {disk_space.estimated_size_bytes / (1024**3):.1f} GiB required, "
                f"{disk_space.free_disk_bytes / (1024**3):.1f} GiB available"
            )

        LOGGER.info("Downloading model %s for backend %s", repo_id, backend)
        if progress_callback is None:
            snapshot_path = download_huggingface_snapshot(repo_id)
        else:
            def report(progress: dict[str, Any]) -> None:
                progress_callback(
                    {
                        **progress,
                        "backend": backend,
                        "configuredReference": reference,
                    }
                )

            download_options: dict[str, Any] = {"progress_callback": report}
            if cancel_event is not None:
                download_options["cancel_event"] = cancel_event
            snapshot_path = download_huggingface_snapshot(repo_id, **download_options)
        model_reference = self._inspect_managed_model_reference(backend, reference)
        location = model_reference.location if model_reference.cache_entry else str(snapshot_path)
        size_bytes = model_reference.size_bytes if model_reference.cache_entry else directory_size(snapshot_path)
        return _model_operation_result(
            backend=backend,
            configured_reference=reference,
            resolved_reference=repo_id,
            downloaded=True,
            already_present=False,
            deleted=False,
            location=location,
            size_bytes=size_bytes,
            message="Model downloaded to the Hugging Face cache",
        )

    def delete_model(self, backend: str, model_path: str) -> dict[str, Any]:
        model_reference = self._inspect_managed_model_reference(
            backend,
            model_path,
            operation="removal",
            inspect_cache=False,
        )
        backend = model_reference.backend
        reference = model_reference.configured_reference
        repo_id = model_reference.repo_id
        if repo_id is None:
            raise RuntimeError("Only Hugging Face cache entries can be removed automatically; local model paths are kept intact")

        loaded_count = self._loaded_model_count(backend, reference, model_reference.resolved_reference)
        if loaded_count:
            raise RuntimeError(f"Unload the model before removing it from the cache ({loaded_count} instance(s) loaded)")

        cache_path = model_reference.cache_path
        if cache_path is None or not cache_path.exists():
            return _model_operation_result(
                backend=backend,
                configured_reference=reference,
                resolved_reference=repo_id,
                downloaded=False,
                already_present=False,
                deleted=False,
                location=None,
                size_bytes=None,
                message="Model was not present in the Hugging Face cache",
            )
        if cache_path.is_symlink() or not cache_path.is_dir():
            raise RuntimeError("Refusing to remove a non-directory Hugging Face cache entry")

        LOGGER.info("Removing Hugging Face cache entry %s", cache_path)
        shutil.rmtree(cache_path)
        return _model_operation_result(
            backend=backend,
            configured_reference=reference,
            resolved_reference=repo_id,
            downloaded=False,
            already_present=False,
            deleted=True,
            location=None,
            size_bytes=None,
            message="Model cache entry removed",
        )

    def status(self, backend: str) -> dict[str, Any]:
        installed = model_package_available(backend, self.registry.specs)
        if backend == "qwen3-forced-aligner":
            label = "python qwen3-forced-aligner"
        else:
            label = f"python {backend}"
        return {
            "available": installed,
            "backend": f"{label} {'cuda' if cuda_available() else 'cpu'}" if installed else f"{label} unavailable",
            "loadedModels": len(self.models),
            "pid": os.getpid(),
            "protocolVersion": PROTOCOL_VERSION,
        }

    def _backend_runtime_facts(self, backend: str, adapter: Any | None, has_cuda: bool) -> dict[str, Any]:
        return {
            "package": adapter.package if adapter else "",
            "capabilities": list(adapter.capabilities) if adapter else [],
            "available": model_package_available(backend, self.registry.specs),
            "cuda": has_cuda,
        }

    def _backend_runtime_entries(self) -> Iterator[tuple[str, RegisteredAdapter, dict[str, Any]]]:
        has_cuda = cuda_available()
        for backend, adapter in self.registry.adapters.items():
            yield backend, adapter, self._backend_runtime_facts(backend, adapter, has_cuda)

    def list_backends(self) -> list[dict[str, Any]]:
        backends = []
        for backend, _adapter, facts in self._backend_runtime_entries():
            backends.append(
                {
                    "backend": backend,
                    "package": facts["package"],
                    "capabilities": facts["capabilities"],
                    "available": facts["available"],
                    "cuda": facts["cuda"],
                }
            )
        return backends

    def backend_manifest(self) -> list[dict[str, Any]]:
        """Return the capability manifest, including externally registered adapters."""
        declared_backends = SHARED_CATALOG.get("backends", {})
        manifest = []
        for backend, adapter, facts in self._backend_runtime_entries():
            declared = declared_backends.get(backend, {})
            manifest.append(
                {
                    "backend": backend,
                    "displayName": str(declared.get("displayName", backend)),
                    "runtime": str(declared.get("runtime", "python")),
                    "capabilities": facts["capabilities"],
                    "package": facts["package"],
                    "available": facts["available"],
                    "cuda": facts["cuda"],
                    "modelCount": len(adapter.catalog),
                    "external": backend not in BACKEND_SPECS,
                }
            )
        return manifest

    def runtime_status(self) -> dict[str, Any]:
        return {
            "running": True,
            "pid": os.getpid(),
            "loadedModels": len(self.models),
            "loadedModelDetails": self.loaded_model_details(),
            "protocolVersion": PROTOCOL_VERSION,
            "adapters": self.list_backends(),
            "cudaMemory": cuda_memory_status(),
        }

    def _model_metadata(self, backend: str, reference: str | None, has_cuda: bool) -> dict[str, Any]:
        adapter = self.registry.get(backend)
        facts = self._backend_runtime_facts(backend, adapter, has_cuda)
        return {
            "package": facts["package"],
            "capabilities": facts["capabilities"],
            "runtimeAvailable": facts["available"],
            "cuda": facts["cuda"],
            **model_requirements(backend, reference),
        }

    def model_catalog(self) -> list[dict[str, Any]]:
        """Return model choices and runtime metadata without loading weights."""
        has_cuda = cuda_available()
        catalog = []
        for backend, adapter in self.registry.adapters.items():
            entries = adapter.catalog
            for entry in entries:
                catalog.append(
                    {
                        "backend": backend,
                        **entry,
                        **self._model_metadata(backend, entry["value"], has_cuda),
                    }
                )
        return catalog

    def _model_reference_from_request(
        self,
        request: dict[str, Any],
        *,
        inspect_cache: bool = True,
    ) -> tuple[str, str, ManagedModelReference]:
        backend = str(payload_value(request, "backend", "")).strip()
        reference = str(payload_value(request, "model_path", "") or "").strip()
        model_reference = self._inspect_managed_model_reference(
            backend,
            reference,
            inspect_cache=inspect_cache,
        )
        return backend, reference, model_reference

    def model_inventory(self, requests: list[dict[str, Any]]) -> list[dict[str, Any]]:
        """Describe configured model references without loading any model weights."""
        has_cuda = cuda_available()
        inventory = []
        for request in requests:
            backend, reference, model_reference = self._model_reference_from_request(request)
            spec = self.registry.get(backend)
            display_name = str(payload_value(request, "display_name", backend) or backend).strip()
            resolved_reference = model_reference.resolved_reference
            revision = model_revision(backend, reference, resolved_reference)
            metadata = self._model_metadata(backend, resolved_reference or reference, has_cuda)
            free_disk = available_disk_bytes(model_cache.huggingface_cache_root() or PROJECT_ROOT)
            runtime_available = metadata["runtimeAvailable"]
            downloaded = model_reference.downloaded
            location = model_reference.location
            size_bytes = model_reference.size_bytes
            cache_entry = model_reference.cache_entry
            status = "not-configured" if not reference else "not-downloaded"
            message = None

            loaded_count = self._loaded_model_count(backend, reference, resolved_reference)
            can_download = bool(reference and model_reference.repo_id and not downloaded)
            disk_space = model_download_space_check(
                metadata["estimatedSizeBytes"],
                free_disk,
            )
            insufficient_disk = bool(can_download and disk_space.insufficient)
            download_warning = disk_space.warning if insufficient_disk else None
            if insufficient_disk:
                can_download = False
            can_delete = bool(cache_entry and downloaded and not loaded_count)

            if spec is None:
                status = "unsupported"
                message = "No Python adapter is registered for this backend"
            elif not runtime_available:
                status = "runtime-missing"
                message = f"Install the Python package {spec.package}"
            elif loaded_count:
                status = "loaded"
            elif downloaded:
                status = "downloaded"
            elif reference:
                message = "Model is not present in the local path or Hugging Face cache"
            if insufficient_disk:
                status = "insufficient-disk"
                message = download_warning

            inventory.append(
                {
                    "backend": backend,
                    "displayName": display_name,
                    **metadata,
                    "configuredReference": reference,
                    "resolvedReference": resolved_reference or None,
                    "modelRevision": revision,
                    "downloaded": downloaded,
                    "location": location,
                    "sizeBytes": size_bytes,
                    "loaded": loaded_count > 0,
                    "loadedCount": loaded_count,
                    "canDownload": can_download,
                    "canDelete": can_delete,
                    "freeDiskBytes": free_disk,
                    "downloadWarning": download_warning,
                    "status": status,
                    "message": message,
                }
            )
        return inventory

    def _cache_protection_sets(self, requests: list[dict[str, Any]]) -> tuple[set[str], set[str]]:
        protected = set()
        for request in requests:
            _, _, model_reference = self._model_reference_from_request(
                request,
                inspect_cache=False,
            )
            if model_reference.repo_id:
                protected.add(huggingface_cache_folder(model_reference.repo_id))

        loaded = set()
        for key in self.models:
            parsed = parse_loaded_model_key(key)
            if parsed is None:
                continue
            repo_id = huggingface_repo_id(parsed[1])
            if repo_id:
                loaded.add(huggingface_cache_folder(repo_id))
        return protected, loaded

    def model_cache_summary(self, requests: list[dict[str, Any]]) -> dict[str, Any]:
        """Report cache entries and mark configured/loaded entries as protected."""
        cache_root = model_cache.huggingface_cache_root()
        protected, loaded = self._cache_protection_sets(requests)
        entries = []
        for entry in model_cache.huggingface_cache_entries():
            folder_name = entry["folderName"]
            is_loaded = folder_name in loaded
            is_protected = folder_name in protected
            can_delete = not is_loaded and not is_protected
            reason = "Loaded in memory" if is_loaded else "Configured model" if is_protected else "Unused cache"
            entries.append(
                {
                    **entry,
                    "loaded": is_loaded,
                    "protected": is_protected,
                    "canDelete": can_delete,
                    "reason": reason,
                }
            )

        total_bytes = sum(int(entry["sizeBytes"]) for entry in entries)
        reclaimable_bytes = sum(int(entry["sizeBytes"]) for entry in entries if entry["canDelete"])
        return {
            "cacheRoot": str(cache_root.expanduser().resolve()) if cache_root else None,
            "totalBytes": total_bytes,
            "reclaimableBytes": reclaimable_bytes,
            "entries": entries,
        }

    def prune_model_cache(self, requests: list[dict[str, Any]]) -> dict[str, Any]:
        summary = self.model_cache_summary(requests)
        cache_root = summary["cacheRoot"]
        deleted_count = 0
        deleted_bytes = 0
        if cache_root:
            root = Path(cache_root).expanduser().resolve()
            for entry in summary["entries"]:
                if not entry["canDelete"]:
                    continue
                target = Path(entry["location"])
                if target.is_symlink() or not target.is_dir():
                    continue
                resolved_target = target.resolve()
                if resolved_target.parent != root:
                    raise RuntimeError("Refusing to remove a cache entry outside the Hugging Face cache root")
                size_bytes = int(entry["sizeBytes"])
                LOGGER.info("Removing unused Hugging Face cache entry %s", resolved_target)
                shutil.rmtree(resolved_target)
                deleted_count += 1
                deleted_bytes += size_bytes

        updated = self.model_cache_summary(requests)
        updated["deletedCount"] = deleted_count
        updated["deletedBytes"] = deleted_bytes
        return updated
