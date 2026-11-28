"""Synthesis adapters for Fish Speech, VoxCPM and dots.tts."""

from __future__ import annotations

import io
import json
import logging
import struct
import wave
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .audio_io import audio_to_pcm as _audio_to_pcm
from .audio_io import pcm_audio_result as _pcm_audio_result
from .paths import resolve_existing_local_path
from .protocol_helpers import (
    FishSynthesisInputs,
    _fish_synthesis_inputs,
    _fish_synthesis_parameters,
    _result_text,
    apply_optional_seed,
)
from .runtime_context import LOGGER, payload_value
from .runtime_diagnostics import import_dots_tts_runtime

@dataclass
class FishSpeechRuntime:
    """Direct local Fish Speech runtime kept in the model manager cache."""

    inference_engine: Any
    llama_queue: Any
    device: str

    def close(self) -> None:
        """Stop the worker created by Fish Speech's thread-safe queue."""
        try:
            self.llama_queue.put(None)
        except Exception:
            LOGGER.debug("Fish Speech worker queue could not be stopped", exc_info=True)



def fish_speech_server_synthesize(request: dict[str, Any], label: str) -> dict[str, Any]:
    """Call an optional external Fish Speech HTTP server.

    This remains available for machines that already run the upstream server,
    but it is no longer the default path. The normal Fish Speech backend loads
    the checkpoint directly in this Python process.
    """
    try:
        import ormsgpack
        import requests
    except ImportError as error:
        raise RuntimeError(
            "Fish Speech client dependencies are not installed. Run scripts\\setup-python-backend-fish.bat"
        ) from error

    endpoint = str(payload_value(request, "api_url", "")).strip().rstrip("/")
    if not endpoint:
        raise RuntimeError("Fish Speech API URL is not configured")

    inputs = _fish_synthesis_inputs(request)
    references = [
        {"audio": reference_audio, "text": reference_text}
        for reference_audio, reference_text in inputs.references
    ]

    request_data = {
        **_fish_synthesis_parameters(inputs),
        "references": references,
    }
    api_key = str(payload_value(request, "api_key", "") or "").strip()
    headers = {"content-type": "application/msgpack"}
    if api_key:
        headers["authorization"] = f"Bearer {api_key}"

    LOGGER.info("Sending Fish Speech synthesis request to %s", endpoint)
    response = requests.post(
        endpoint,
        params={"format": "msgpack"},
        data=ormsgpack.packb(request_data),
        stream=False,
        headers=headers,
        timeout=300,
    )
    if not response.ok:
        body = str(getattr(response, "text", "") or "").strip()
        raise RuntimeError(
            f"Fish Speech server returned HTTP {response.status_code}: {body[:1000]}"
        )

    try:
        with wave.open(io.BytesIO(response.content), "rb") as wav_file:
            channels = wav_file.getnchannels()
            sample_width = wav_file.getsampwidth()
            sample_rate = wav_file.getframerate()
            pcm = wav_file.readframes(wav_file.getnframes())
    except (wave.Error, EOFError) as error:
        raise RuntimeError("Fish Speech server did not return a valid WAV response") from error

    if channels < 1 or sample_rate < 1 or sample_width != 2:
        raise RuntimeError(
            "Fish Speech returned unsupported audio; expected 16-bit PCM WAV audio"
        )
    if channels > 1:
        sample_count = len(pcm) // 2
        samples = struct.unpack(f"<{sample_count}h", pcm)
        mono = [
            int(sum(samples[index : index + channels]) / channels)
            for index in range(0, sample_count, channels)
        ]
        pcm = struct.pack(f"<{len(mono)}h", *mono)

    return _pcm_audio_result(pcm, sample_rate, label)



def fish_speech_synthesize(model: Any, request: dict[str, Any], label: str) -> dict[str, Any]:
    """Run Fish Speech locally through its official inference engine.

    Fish Speech exposes a Python inference engine used by its own web UI. The
    loaded runtime contains both the Llama semantic model worker and the DAC
    decoder, so no HTTP server is required for the default app path.
    """

    use_local = payload_value(request, "use_local", True)
    if use_local is False:
        return fish_speech_server_synthesize(request, label)

    try:
        from fish_speech.utils.schema import ServeReferenceAudio, ServeTTSRequest
    except ImportError as error:
        raise RuntimeError(
            "Fish Speech local runtime is not installed. Run scripts\\setup-python-backend-fish.bat"
        ) from error

    inputs = _fish_synthesis_inputs(request)
    references = [
        ServeReferenceAudio(audio=reference_audio, text=reference_text)
        for reference_audio, reference_text in inputs.references
    ]

    try:
        fish_request = ServeTTSRequest(
            **_fish_synthesis_parameters(inputs),
            references=references,
        )
    except Exception as error:
        raise RuntimeError(f"Fish Speech request settings are invalid: {error}") from error

    engine = getattr(model, "inference_engine", model)
    inference = getattr(engine, "inference", None)
    if not callable(inference):
        raise RuntimeError("Fish Speech local runtime is missing its inference engine")

    final_audio = None
    for result in inference(fish_request):
        code = str(getattr(result, "code", ""))
        if code == "error":
            error = getattr(result, "error", None)
            raise RuntimeError(f"Fish Speech inference failed: {error or 'unknown error'}")
        if code == "final":
            final_audio = getattr(result, "audio", None)

    if not final_audio or len(final_audio) != 2:
        raise RuntimeError("Fish Speech local inference returned no audio")

    sample_rate, audio = final_audio
    if int(sample_rate) < 1:
        raise RuntimeError("Fish Speech returned an invalid sample rate")

    pcm = _audio_to_pcm(audio, missing_numpy_message="Fish Speech local runtime requires numpy")

    if not pcm:
        raise RuntimeError("Fish Speech local inference returned empty audio")

    return _pcm_audio_result(pcm, sample_rate, label)



def _voxcpm_audio_path(request: dict[str, Any], key: str, label: str) -> str | None:
    value = payload_value(request, key)
    path = resolve_existing_local_path(
        str(value) if value else None,
        missing_message=lambda resolved: f"VoxCPM {label} audio does not exist: {resolved}",
    )
    return str(path) if path is not None else None



def voxcpm_synthesize(model: Any, request: dict[str, Any], label: str) -> dict[str, Any]:
    """Generate audio with the official VoxCPM Python API.

    VoxCPM 2 infers the language from the input text.  A parenthesized style
    instruction is prepended here when configured, while reference and prompt
    audio are passed using the API's separate cloning modes.
    """
    text = str(payload_value(request, "text", "") or "").strip()
    if not text:
        raise RuntimeError("VoxCPM synthesis requires non-empty text")

    style_prompt = str(payload_value(request, "style_prompt", "") or "").strip()
    if style_prompt:
        instruction = style_prompt[1:-1].strip() if style_prompt.startswith("(") and style_prompt.endswith(")") else style_prompt
        if instruction:
            text = f"({instruction}){text}"

    reference_path = _voxcpm_audio_path(request, "reference_audio_path", "reference")
    prompt_path = _voxcpm_audio_path(request, "prompt_audio_path", "prompt")
    prompt_text = str(payload_value(request, "prompt_text", "") or "").strip()
    if prompt_path and not prompt_text:
        raise RuntimeError("VoxCPM prompt audio requires its exact transcript")
    if prompt_text and not prompt_path:
        raise RuntimeError("VoxCPM prompt transcript requires a prompt audio file")

    apply_optional_seed(payload_value(request, "seed"))
    result = model.generate(
        text=text,
        reference_wav_path=reference_path,
        prompt_wav_path=prompt_path,
        prompt_text=prompt_text or None,
        cfg_value=float(payload_value(request, "cfg_value", 2.0)),
        inference_timesteps=int(payload_value(request, "inference_timesteps", 10)),
        normalize=bool(payload_value(request, "normalize_text", False)),
        denoise=bool(payload_value(request, "denoise", False)),
        retry_badcase=bool(payload_value(request, "retry_badcase", True)),
    )

    if hasattr(result, "detach"):
        audio = result.detach().float().cpu().numpy()
    else:
        audio = result
    pcm = _audio_to_pcm(audio, dtype="float32")
    sample_rate = int(getattr(getattr(model, "tts_model", None), "sample_rate", 48000))
    return _pcm_audio_result(pcm, sample_rate, label)



def load_dots_tts_runtime(
    runtime_class: Any,
    model_path: str,
    *,
    tokenizer_class: Any | None = None,
    **kwargs: Any,
) -> Any:
    """Load dots.tts with the tokenizer compatibility flag enabled.

    dots.tts 0.3.0 calls ``AutoTokenizer.from_pretrained`` without
    ``fix_mistral_regex=True``. Transformers warns that this can produce
    incorrect tokenization for the bundled Mistral tokenizer. Patch only the
    duration of model loading so the installed third-party package remains
    untouched and the original class method is restored afterwards.
    """
    if tokenizer_class is None:
        from transformers import AutoTokenizer

        tokenizer_class = AutoTokenizer

    original_loader = tokenizer_class.__dict__["from_pretrained"]
    bound_loader = tokenizer_class.from_pretrained

    def fixed_loader(*args: Any, **options: Any) -> Any:
        options.setdefault("fix_mistral_regex", True)
        return bound_loader(*args, **options)

    LOGGER.debug("Loading dots.tts tokenizer with fix_mistral_regex=True")
    tokenizer_class.from_pretrained = staticmethod(fixed_loader)
    try:
        return runtime_class.from_pretrained(model_path, **kwargs)
    finally:
        tokenizer_class.from_pretrained = original_loader
