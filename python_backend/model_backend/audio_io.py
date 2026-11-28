from __future__ import annotations

import base64
from typing import Any


def pcm_audio_result(pcm: bytes, sample_rate: int, backend: str) -> dict[str, Any]:
    return {
        "audioBase64": base64.b64encode(pcm).decode("ascii"),
        "sampleRate": int(sample_rate),
        "backend": backend,
    }


def audio_to_pcm(
    audio: Any,
    *,
    dtype: Any | None = None,
    missing_numpy_message: str | None = None,
) -> bytes:
    try:
        import numpy as np
    except ImportError as error:
        if missing_numpy_message:
            raise RuntimeError(missing_numpy_message) from error
        raise

    samples = np.asarray(audio) if dtype is None else np.asarray(audio, dtype=dtype)
    samples = samples.reshape(-1)
    return (np.clip(samples, -1.0, 1.0) * 32767.0).astype(np.int16).tobytes()
