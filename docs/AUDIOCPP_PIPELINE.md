# `audio.cpp` & Audio Pipeline

Visiglot drives local speech synthesis, audio enhancement, stem separation, speaker verification, ASR verification, and forced alignment through the zero-Python `audio.cpp` runtime paired with pure-Rust DSP and export modules.

## Pipeline Overview

```mermaid
flowchart TD
    UI["Subtitles / Dubbing Studio & Audiobooks"] --> Cmd["src-tauri/src/commands/audio_commands/ + audiobook_commands.rs"]
    Cmd --> Book["src-tauri/src/audiobooks/ (parser, synthesis, export, epub3)"]
    Cmd --> Server["src-tauri/src/audiocpp/ (AudioCppServer)"]
    Catalog["catalog.json (schemaVersion 2)"] --> Server
    Catalog --> UI
    Server --> Proc["audiocpp_server.exe (127.0.0.1 loopback)"]
    Proc --> Audio["src-tauri/src/audio/ (DSP, Peaks, Parallel Export)"]
    Audio --> Out["WAV / MP3 / M4B / EPUB3 SMIL / Audacity ZIP / Video Mux"]
```

## Runtime Modules (`src-tauri/src/audiocpp/`)

| File | Responsibility |
| --- | --- |
| `mod.rs` | `AudioCppServer` state wrapper, runtime overrides, `synthesize_with_options`, `generate_audio`, `enhance_audio`, `separate_audio`, `speaker_embedding`, `transcribe`, `verify`, `align` |
| `process.rs` | Binary discovery (`VISIGLOT_AUDIOCPP` / `SUBTITLES_TO_DUBBING_AUDIOCPP`, `app_data_dir/bin/audio-cpp/`, `bin/audio-cpp/`, beside executable), free loopback port selection, config JSON generation, health check, `Drop` cleanup |
| `client.rs` | HTTP client talking to `audiocpp_server.exe`; normalizes uploaded WAVs to 16 kHz mono PCM16 (`normalize_wav_to_16khz_mono_pcm16`) for ASR/alignment models such as CrisperWhisper |
| `pth_converter.rs` | Prepares required safetensors artifacts on demand (e.g., `audiovae.pth` for VoxCPM2 and `latent_stats.pt` for `dots.tts`) |
| `text_matching.rs` | Compares ASR verification output against expected text and neighbor segments |

Install the runtime binary via Model Center Setup or `scripts/setup-audiocpp.bat`.

## Shared Model Catalog (`catalog.json`)

The root `catalog.json` (`schemaVersion: 2`) is bundled as a Tauri resource (`src-tauri/tauri.conf.json`) and embedded via `include_str!` in `src-tauri/src/runtime_models/native_inventory.rs`, as well as imported directly by the frontend (`src/utils/modelCenter.ts`, `src/components/benchmarks/PolishTtsCatalogCard.tsx`).

`models.audiocpp` lists 25 GGUF/model entries across 4 capability groups:

- **TTS & Voice Cloning**: `drama-3`, `kokoro-82m-multilingual`, `qwen3-tts-0.6b-base`, `qwen3-tts-1.7b-base`, `qwen3-tts-1.7b-voicedesign`, `chatterbox`, `omnivoice`, `kugelaudio-0-open`, `moss-tts-local-v1.5`, `zonos3-mini`, `zonos3-mini-raw-ref`
- **SFX & Music Generation**: `stable-audio-3-small-sfx`, `stable-audio-3-small-music`
- **Enhancement & M&E Separation**: `mossformer2-se-48k`, `mossformer2-sr-48k`, `mossformer2-ss-16k`, `dbs-tiger-dnr`, `dbs-bsrnn-dnr`, `bs-roformer-ep368`, `mel-band-roformer`, `dialogue-sidon2`, `overtone-base`, `overtone-small`
- **Speaker Similarity / Verification**: `wespeaker-resnet34-lm`, `redimnet2-plus-lmft`

## Pure-Rust Audio DSP & Export (`src-tauri/src/audio/`)

- **`analysis.rs`**: `compute_signal_quality_from_samples` computes deterministic DSP proxy metrics complementing FFmpeg duration/loudness checks:
  - Estimated SNR (25 ms frame RMS 15th percentile noise floor vs. 90th percentile speech level)
  - Crest factor (dB) and DC offset
  - Clipping ratio (`|sample| >= 0.995`)
  - High-frequency energy rolloff ratio (4 kHz–Nyquist vs. 80 Hz–Nyquist via centered Hann-windowed FFT)
- **`peaks.rs`**: Generates and caches quantized `0..=255` mono waveform peaks (`16..=512` buckets at 16 kHz) in compact `VGW1` binary `.dat` files keyed by SHA-256 of canonical path and mtime.
- **`parallel_export.rs`**: Runs 48 kHz (`EXPORT_SAMPLE_RATE = 48_000`) parallel clip preparation, per-clip/global loudness normalization, micro-fades, and pitch-preserving WSOLA time-stretching (`time_stretch_wsola_mono`).

Audiobook parsing and packaging live under `src-tauri/src/audiobooks/` (`parser/`, `synthesis.rs`, `export.rs`, `epub3.rs`, `audacity_export.rs`, `ffmpeg_builder.rs`, `persistence.rs`).

## VRAM & Process Lifecycle

- **On-Demand Loading**: Server config sets `"lazy_load": true` and binds exclusively to `127.0.0.1` on an ephemeral free port.
- **Model Cap**: `max_loaded_models` defaults to `2` and is clamped to `1..=4` (`audiocpp_max_loaded_models` in `AppSettings`).
- **Idle Unload**: Passes `--idle-unload-ms` (default `300000` ms / 5 min; configurable `30..=1800` s via `audiocpp_idle_unload_sec`, or `0` to disable idle unload).
- **Clean Restart on Config Change**: Changing `max_loaded_models`, `idle_unload_ms`, backend (`cuda`/`cpu`), device ID, CPU expert layers, or active Drama model triggers a clean restart so updated limits take effect immediately.
- **Crash / Exit Cleanup**: `ActiveAudioCppProcess::drop` terminates the child process and deletes the temporary `audiocpp-server-<port>.json` config file.
- **Search Paths**: Resolves models across `custom_models_dir`, `app_data_dir/models`, `extra_models_dirs`, project `models/`, and the resolved Hugging Face Hub cache root.

## Testing

```bash
cargo test --manifest-path src-tauri/Cargo.toml --lib audiocpp
cargo test --manifest-path src-tauri/Cargo.toml --lib audio::
```
