# Python model backend

This is a long-lived local process used by the Tauri application. It reads one
JSON request per line from stdin and writes one JSON response per line to
stdout. Logs are written to stderr so they cannot corrupt the protocol.

The backend loads models lazily and keeps them in memory until the Rust app
sends `unload` or exits. The first supported adapters are:

- `qwen3-asr` from the official `qwen-asr` package;
- `qwen3-forced-aligner` from the same package;
- `whisper` through `faster-whisper`;
- `crisperwhisper` through the official CrisperWhisper Transformers runtime for transcription and forced alignment.
- `dots-tts` through the official `dots.tts` Python runtime.
- `fish-speech` through the official Fish Speech S2 Pro Python inference engine.
- `voxcpm` through the official VoxCPM 2 Python runtime.

The `list_backends` protocol command reports the Python-side adapter registry
and its capabilities (`transcribe`, `align`, or `synthesize`). New model families should be
added to that registry and implemented in Python; the Rust bridge accepts the
backend name as data and does not load model libraries itself.

For local TTS, install `python_backend/requirements-dots.txt`. The model value
can be a local checkpoint directory or a Hugging Face model id such as
`dots-studio/dots.tts-mf`. Voice cloning uses a reference audio path and its
transcript; a preset Gemini voice name is not required.

The setup scripts use `uv` to create and populate `.venv`. Install it on
Windows with `winget install --id astral-sh.uv -e`.

Install only the runtime needed on a machine. For Qwen, install a CUDA build
of PyTorch first if GPU execution is desired, then run:

```text
uv venv --python 3.12 .venv
uv pip install --python .venv\Scripts\python.exe -r python_backend\requirements-qwen.txt
```

On Windows with an NVIDIA GPU, use the CUDA 13.0 setup:

```text
scripts\setup-python-backend-cuda.bat
```

It installs the pinned `torch==2.13.0+cu130` and matching `torchvision` wheels,
the available Windows `torchaudio==2.11.0+cu130` wheel, and the compatible
Triton/SageAttention stack. The installer follows the same Windows matrix as
the project's Torch-Pack scripts: `triton-windows<3.8` and SageAttention 2.2.0
for Torch 2.10-2.13. SageAttention 3 is intentionally skipped for Torch 2.13.
The CUDA 13 index does not currently publish a Windows TorchAudio 2.13 wheel,
so it supplies `torchaudio==2.11.0+cu130`; the app verifies that native
TorchAudio imports correctly and uses a narrow compatibility bridge for
dots.tts 0.3.0's metadata-only minor-version check.

For local dots.tts TTS, use `scripts\setup-python-backend-dots.bat` on Windows.
The script installs the Windows dependency list, detects the installed
PyTorch CPU/CUDA build, installs a matching `torchaudio`, and adds the local
WeTextProcessing compatibility stub. On Linux or macOS, install the upstream
requirements manually:

```text
uv pip install --python .venv\Scripts\python.exe -r python_backend\requirements-dots.txt
```

The Windows setup omits the upstream WeTextProcessing/pynini dependency because
it has no CPython Windows wheel. It installs a local compatibility stub with
no-op text normalization; reference voice cloning and explicit language
selection remain available.

For Fish Speech, run `scripts\setup-python-backend-fish.bat`. It installs the
official `fish-speech` package and its CPU or CUDA extra into the same uv
environment as the app. In the default local mode, the long-lived backend
loads the S2 Pro Llama checkpoint, the DAC decoder, and the official
`TTSInferenceEngine` itself; no Fish Speech server or remote URL is required.
Download `fishaudio/s2-pro` from the app's Model Center first. Fish Speech's
upstream deployment is primarily documented for Linux/WSL or Docker; native
Windows may therefore require WSL for the local runtime if one of its
third-party dependencies has no Windows build.

If an existing Fish Speech server is preferred, disable “Run locally in this
app” in the Fish Speech settings and provide its `/v1/tts` URL. The same
official sampling parameters and reference audio/transcript are forwarded to
that optional fallback.

For VoxCPM 2, run `scripts\setup-python-backend-voxcpm.bat`. The app uses the
official `openbmb/VoxCPM2` checkpoint through the local Python API and selects
CUDA or CPU according to the engine setting. VoxCPM infers the language from
the input text rather than accepting a separate language code. A reference
audio file enables consistent timbre cloning without a transcript; an
additional prompt audio plus its exact transcript enables the Hi-Fi cloning
mode. A style instruction is forwarded as a parenthesized prefix in the text.
The model produces native 48 kHz output. On CUDA, the app enables the
official VoxCPM `torch.compile` optimization and selects the configured GPU
before loading the model; the first load can therefore take longer while the
compiled graph is warmed up. VoxCPM uses Triton for this path. Installing
SageAttention keeps the environment compatible with the tested acceleration
stack, but VoxCPM does not automatically replace its attention implementation
with SageAttention.

Example server command from the Fish Speech project:

```text
python tools/api_server.py --llama-checkpoint-path checkpoints/s2-pro --decoder-checkpoint-path checkpoints/s2-pro/codec.pth --listen 0.0.0.0:8080
```

The app then uses `http://127.0.0.1:8080/v1/tts`. The Fish Audio S2 Pro model
and its research license are listed in the shared model catalog; review the
upstream license before commercial use.

The setup scripts create a local `.venv` and install the selected runtime there.
The Rust process prefers `.venv\Scripts\python.exe` near the project or bundled
application, then falls back to `python` and `py -3`. Override the interpreter
with `SUBTITLES_TO_DUBBING_PYTHON`; override the backend script with
`SUBTITLES_TO_DUBBING_PYTHON_BACKEND`.

The Hugging Face requirements include `hf-xet`, which enables the Xet transfer
client for faster large-model downloads. Existing environments can add it with
`uv pip install --python .venv\Scripts\python.exe hf-xet`.

For a complete Windows installation of all supported adapters, run
`scripts\setup-python-backend-full.bat`. It selects the CUDA Qwen setup when
`nvidia-smi` is available, installs the Windows-compatible dots.tts runtime,
CrisperWhisper, faster-whisper, the local Fish Speech runtime, and the local
VoxCPM runtime, and then runs `python_backend\doctor.py`. The optional Fish
Speech server fallback is not required in local mode.
Use `scripts\check-python-backend.bat` later for a no-download health check and
the Python protocol tests.

For CrisperWhisper ASR on Windows, CPU, or CUDA, run:

```text
scripts\setup-python-backend-crisperwhisper.bat
```

The setup uses `crisperwhisper[transformers]`; the upstream CTranslate2
(`ct2`) wheels are Linux x86_64 only. Set the ASR model to `large`, `turbo`, a
Hugging Face model id such as `nyralabs/CrisperWhisper2.0_large`, or a local
model directory. Standard CrisperWhisper model weights use Nyra Health's
non-commercial research license; review the model license before commercial
use. See the [official repository](https://github.com/nyrahealth/CrisperWhisper)
and [model card](https://huggingface.co/nyralabs/CrisperWhisper2.0_large).

The Tauri bundle includes this backend directory as an application resource.
Model weights are intentionally not bundled: download the model selected in the
UI to a local `models\...` directory or provide an absolute model path.
