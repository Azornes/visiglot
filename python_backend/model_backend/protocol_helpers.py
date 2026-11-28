"""Payload and synthesis-shape helpers shared by model adapters."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from .paths import resolve_existing_local_path
from .runtime_context import payload_value

@dataclass(frozen=True)
class FishSynthesisInputs:
    text: str
    references: tuple[tuple[bytes, str], ...]
    reference_id: str | None
    use_memory_cache: bool
    latency: str
    max_new_tokens: int
    chunk_length: int
    top_p: float
    repetition_penalty: float
    temperature: float
    seed: int | None

    @property
    def reference_audio(self) -> bytes | None:
        return self.references[0][0] if self.references else None

    @property
    def reference_text(self) -> str:
        return self.references[0][1] if self.references else ""


def _read_fish_reference(audio_path: Any, prompt_text: Any) -> tuple[bytes, str] | None:
    resolved = resolve_existing_local_path(
        str(audio_path) if audio_path else None,
        missing_message=lambda path: f"Fish Speech reference audio does not exist: {path}",
    )
    transcript = str(prompt_text or "").strip()
    if resolved is None:
        if transcript:
            raise RuntimeError("Fish Speech reference transcript requires a reference audio file")
        return None
    if not transcript:
        raise RuntimeError("Fish Speech reference audio requires its transcript")
    return resolved.read_bytes(), transcript


def _fish_synthesis_inputs(request: dict[str, Any]) -> FishSynthesisInputs:
    text = str(payload_value(request, "text", "")).strip()
    if not text:
        raise RuntimeError("Fish Speech synthesis requires non-empty text")

    references: list[tuple[bytes, str]] = []
    primary = _read_fish_reference(
        payload_value(request, "prompt_audio_path"),
        payload_value(request, "prompt_text", ""),
    )
    if primary is not None:
        references.append(primary)

    extra_references = payload_value(request, "extra_references")
    if isinstance(extra_references, list):
        for entry in extra_references:
            if not isinstance(entry, dict):
                continue
            item = _read_fish_reference(
                payload_value(entry, "audio_path"),
                payload_value(entry, "prompt_text", ""),
            )
            if item is not None:
                references.append(item)

    raw_reference_id = payload_value(request, "reference_id")
    reference_id = str(raw_reference_id).strip() if raw_reference_id is not None else ""
    raw_seed = payload_value(request, "seed")
    seed = int(raw_seed) if raw_seed is not None else None
    use_memory_cache = bool(payload_value(request, "use_memory_cache", False))
    raw_latency = str(payload_value(request, "latency") or "normal").strip().lower()
    latency = "balanced" if raw_latency == "balanced" else "normal"

    return FishSynthesisInputs(
        text=text,
        references=tuple(references),
        reference_id=reference_id or None,
        use_memory_cache=use_memory_cache,
        latency=latency,
        max_new_tokens=int(payload_value(request, "max_new_tokens", 1024)),
        chunk_length=int(payload_value(request, "chunk_length", 300)),
        top_p=float(payload_value(request, "top_p", 0.8)),
        repetition_penalty=float(payload_value(request, "repetition_penalty", 1.1)),
        temperature=float(payload_value(request, "temperature", 0.8)),
        seed=seed,
    )


def _fish_synthesis_parameters(inputs: FishSynthesisInputs) -> dict[str, Any]:
    return {
        "text": inputs.text,
        "reference_id": inputs.reference_id,
        "format": "wav",
        "latency": inputs.latency,
        "max_new_tokens": inputs.max_new_tokens,
        "chunk_length": inputs.chunk_length,
        "top_p": inputs.top_p,
        "repetition_penalty": inputs.repetition_penalty,
        "temperature": inputs.temperature,
        "streaming": False,
        "use_memory_cache": "on" if inputs.use_memory_cache else "off",
        "seed": inputs.seed,
    }



def _result_text(result: Any) -> str:
    if isinstance(result, dict):
        return str(result.get("text", ""))
    return str(getattr(result, "text", ""))


def apply_optional_seed(seed: Any) -> int | None:
    """Seed torch/CUDA RNGs when a numeric seed is provided."""
    if seed is None or str(seed).strip() == "":
        return None
    try:
        parsed = int(seed)
    except (TypeError, ValueError) as error:
        raise RuntimeError(f"Invalid seed value: {seed}") from error
    try:
        import torch

        torch.manual_seed(parsed)
        if torch.cuda.is_available():
            torch.cuda.manual_seed_all(parsed)
    except ImportError:
        pass
    return parsed



def _serialize_alignment_result(result: Any, label: str) -> dict[str, Any]:
    """Normalize Qwen and CrisperWhisper alignment result shapes."""
    if isinstance(result, list):
        result = result[0] if result else None

    if isinstance(result, dict):
        raw_items = result.get("items")
        if raw_items is None:
            raw_items = result.get("words", [])
    else:
        raw_items = getattr(result, "items", None)
        if raw_items is None:
            raw_items = getattr(result, "words", [])

    serialized = []
    for item in raw_items or []:
        if isinstance(item, dict):
            text = item.get("text", item.get("word", ""))
            start = item.get("start_time", item.get("start", 0))
            end = item.get("end_time", item.get("end", 0))
        else:
            text = getattr(item, "text", getattr(item, "word", ""))
            start = getattr(item, "start_time", getattr(item, "start", 0))
            end = getattr(item, "end_time", getattr(item, "end", 0))
        serialized.append(
            {
                "text": str(text or ""),
                "startTime": float(start or 0),
                "endTime": float(end or 0),
            }
        )
    return {"items": serialized, "backend": label}
