use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde::Serialize;

use super::export_pipeline::{ensure_export_parent_dir, validate_audio_export_path};
use crate::{
    audio,
    audiocpp::AudioCppState,
    config::SettingsManager,
    runtime_utils::background_command,
    subtitles::{FfmpegExtractor, models::SubtitleEntry},
    time_utils::export_time_to_seconds,
};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MossFormerEnhanceResult {
    pub output_path: String,
    pub model_id: String,
    pub sample_rate: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MossFormerStemOutput {
    pub name: String,
    pub path: String,
}

fn wrap_pcm16_as_wav(pcm: &[u8], sample_rate: u32, channels: u32) -> Result<Vec<u8>, String> {
    if channels == 0 {
        return Err("Audio channel count must be at least 1".to_string());
    }
    let ch = u16::try_from(channels)
        .map_err(|_| format!("Unsupported audio channel count: {channels}"))?;
    let frame_bytes = (ch as usize).saturating_mul(2);
    let aligned_len = pcm.len() - (pcm.len() % frame_bytes);
    let data_len = u32::try_from(aligned_len)
        .map_err(|_| "Transcoded PCM WAV exceeds 4 GiB RIFF limit".to_string())?;
    let byte_rate = sample_rate.saturating_mul(frame_bytes as u32);
    let block_align = ch.saturating_mul(2);

    let mut out = Vec::with_capacity(44 + aligned_len);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&(36_u32.saturating_add(data_len)).to_le_bytes());
    out.extend_from_slice(b"WAVE");
    out.extend_from_slice(b"fmt ");
    out.extend_from_slice(&16_u32.to_le_bytes());
    out.extend_from_slice(&1_u16.to_le_bytes()); // PCM
    out.extend_from_slice(&ch.to_le_bytes());
    out.extend_from_slice(&sample_rate.to_le_bytes());
    out.extend_from_slice(&byte_rate.to_le_bytes());
    out.extend_from_slice(&block_align.to_le_bytes());
    out.extend_from_slice(&16_u16.to_le_bytes()); // bits per sample
    out.extend_from_slice(b"data");
    out.extend_from_slice(&data_len.to_le_bytes());
    out.extend_from_slice(&pcm[..aligned_len]);
    Ok(out)
}

fn transcode_file_to_pcm16_wav_bytes(
    path: &Path,
    sample_rate: u32,
    channels: u32,
) -> Result<Vec<u8>, String> {
    if !path.is_file() {
        return Err(format!("Audio file does not exist: {}", path.display()));
    }
    let output = background_command("ffmpeg")
        .args(["-y", "-v", "error", "-i"])
        .arg(path)
        .args([
            "-ac",
            &channels.to_string(),
            "-ar",
            &sample_rate.to_string(),
            "-c:a",
            "pcm_s16le",
            "-f",
            "s16le",
            "pipe:1",
        ])
        .output()
        .map_err(|e| format!("Failed invoking ffmpeg to prepare audio: {e}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!(
            "FFmpeg failed preparing WAV input: {}",
            stderr.trim()
        ));
    }
    wrap_pcm16_as_wav(&output.stdout, sample_rate, channels)
}

fn transcode_file_to_mono_pcm16_wav_bytes(
    path: &Path,
    sample_rate: u32,
) -> Result<Vec<u8>, String> {
    transcode_file_to_pcm16_wav_bytes(path, sample_rate, 1)
}

#[tauri::command]
pub(crate) async fn enhance_audio_with_mossformer2(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
    audiocpp_state: tauri::State<'_, AudioCppState>,
    audio_path: String,
    mode: String,
) -> Result<MossFormerEnhanceResult, String> {
    let trimmed = audio_path.trim().to_string();
    let src_path = PathBuf::from(&trimmed);
    let mode_norm = mode.trim().to_ascii_lowercase();
    let (model_id, sample_rate, suffix) = if mode_norm == "superres" || mode_norm == "sr" {
        ("mossformer2-sr-48k", 48_000_u32, "sr48k")
    } else {
        ("mossformer2-se-48k", 48_000_u32, "se48k")
    };
    let out_dir = settings_manager.app_data_dir().join("enhanced_audio");
    let stem_slug: String = src_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("sample")
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .take(32)
        .collect();
    let out_path = out_dir.join(format!(
        "{}_{}_{}.wav",
        if stem_slug.is_empty() {
            "sample"
        } else {
            &stem_slug
        },
        suffix,
        uuid::Uuid::new_v4().simple()
    ));

    let ac = audiocpp_state.inner().clone();
    let settings = settings_manager.inner().clone();
    let out_path_clone = out_path.clone();

    tokio::task::spawn_blocking(move || {
        std::fs::create_dir_all(&out_dir)
            .map_err(|e| format!("Failed creating enhanced_audio directory: {e}"))?;
        let wav_bytes = transcode_file_to_mono_pcm16_wav_bytes(&src_path, sample_rate)?;
        let speech_cfg = settings.get().speech;
        let backend_override = if speech_cfg.use_gpu {
            None
        } else {
            Some("cpu")
        };
        let enhanced = ac
            .lock()
            .map_err(|_| "audio.cpp mutex poisoned".to_string())?
            .enhance_audio(
                model_id,
                &wav_bytes,
                backend_override,
                speech_cfg.gpu_device,
            )?;
        std::fs::write(&out_path_clone, &enhanced)
            .map_err(|e| format!("Failed writing enhanced audio: {e}"))?;
        Ok::<(), String>(())
    })
    .await
    .map_err(|e| e.to_string())??;

    Ok(MossFormerEnhanceResult {
        output_path: out_path.to_string_lossy().to_string(),
        model_id: model_id.to_string(),
        sample_rate,
    })
}

#[tauri::command]
pub(crate) async fn separate_speakers_with_mossformer2(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
    audiocpp_state: tauri::State<'_, AudioCppState>,
    audio_path: String,
) -> Result<Vec<MossFormerStemOutput>, String> {
    let trimmed = audio_path.trim().to_string();
    let src_path = PathBuf::from(&trimmed);
    let out_dir = settings_manager
        .app_data_dir()
        .join("separated_audio")
        .join(uuid::Uuid::new_v4().simple().to_string());

    let ac = audiocpp_state.inner().clone();
    let settings = settings_manager.inner().clone();

    tokio::task::spawn_blocking(move || {
        std::fs::create_dir_all(&out_dir)
            .map_err(|e| format!("Failed creating separated_audio directory: {e}"))?;
        let wav_bytes = transcode_file_to_mono_pcm16_wav_bytes(&src_path, 16_000)?;
        let speech_cfg = settings.get().speech;
        let backend_override = if speech_cfg.use_gpu {
            None
        } else {
            Some("cpu")
        };
        let stems = ac
            .lock()
            .map_err(|_| "audio.cpp mutex poisoned".to_string())?
            .separate_audio(
                "mossformer2-ss-16k",
                &wav_bytes,
                backend_override,
                speech_cfg.gpu_device,
            )?;
        let mut results = Vec::with_capacity(stems.len());
        for (idx, stem) in stems.into_iter().enumerate() {
            let safe_name: String = stem
                .name
                .chars()
                .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
                .take(32)
                .collect();
            let base = if safe_name.is_empty() {
                format!("speaker_{}", idx + 1)
            } else {
                safe_name
            };
            let target = out_dir.join(format!("{base}.wav"));
            std::fs::write(&target, &stem.wav_bytes).map_err(|e| {
                format!("Failed writing separated stem '{}': {e}", target.display())
            })?;
            results.push(MossFormerStemOutput {
                name: base,
                path: target.to_string_lossy().to_string(),
            });
        }
        Ok::<Vec<MossFormerStemOutput>, String>(results)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Resolves sample rate & channel count expected by `audio.cpp` M&E separation models.
pub(crate) fn resolve_media_separator_spec(
    model_id: &str,
) -> Result<(&'static str, u32, u32), String> {
    match model_id.trim().to_ascii_lowercase().as_str() {
        "dbs-tiger-dnr" | "tiger" => Ok(("dbs-tiger-dnr", 44_100, 1)),
        "dbs-bsrnn-dnr" | "bsrnn" => Ok(("dbs-bsrnn-dnr", 44_100, 1)),
        "bs-roformer-ep368" | "bs-roformer" | "bs_roformer" => Ok(("bs-roformer-ep368", 44_100, 2)),
        "mel-band-roformer" | "mel_band_roformer" | "mel-roformer" => {
            Ok(("mel-band-roformer", 44_100, 2))
        }
        "dialogue-sidon2" | "sidon2" => Ok(("dialogue-sidon2", 24_000, 1)),
        other => Err(format!(
            "Unsupported M&E separation model '{other}'. Expected dbs-tiger-dnr, dbs-bsrnn-dnr, bs-roformer-ep368, mel-band-roformer, or dialogue-sidon2."
        )),
    }
}

const SEP_CHUNK_DURATION_SEC: f32 = 600.0;
const SEP_CHUNK_OVERLAP_SEC: f32 = 4.0;

fn split_pcm16_wav_into_chunks(
    src_path: &Path,
    sample_rate: u32,
    channels: u32,
    work_dir: &Path,
) -> Result<(Vec<PathBuf>, bool), String> {
    let duration = audio::probe_duration(src_path).unwrap_or(0.0);
    if duration <= SEP_CHUNK_DURATION_SEC + 5.0 {
        return Ok((Vec::new(), false));
    }
    let mut chunks = Vec::new();
    let step = (SEP_CHUNK_DURATION_SEC - SEP_CHUNK_OVERLAP_SEC).max(60.0);
    let mut start = 0.0_f32;
    let mut idx = 0usize;
    while start < duration {
        let len = (SEP_CHUNK_DURATION_SEC).min((duration - start).max(1.0));
        let out_wav = work_dir.join(format!("chunk_{idx:04}.wav"));
        let status = background_command("ffmpeg")
            .args([
                "-y",
                "-v",
                "error",
                "-ss",
                &format!("{start:.3}"),
                "-t",
                &format!("{len:.3}"),
                "-i",
            ])
            .arg(src_path)
            .args([
                "-ac",
                &channels.to_string(),
                "-ar",
                &sample_rate.to_string(),
                "-c:a",
                "pcm_s16le",
            ])
            .arg(&out_wav)
            .status()
            .map_err(|e| format!("FFmpeg chunk split error: {e}"))?;
        if !status.success() {
            return Err(format!("FFmpeg failed splitting chunk #{idx}"));
        }
        chunks.push(out_wav);
        start += step;
        idx += 1;
        if start + 1.0 >= duration {
            break;
        }
    }
    Ok((chunks, true))
}

fn concat_stem_wavs_with_crossfade(
    parts: &[PathBuf],
    output: &Path,
    overlap_sec: f32,
) -> Result<(), String> {
    if parts.len() == 1 {
        std::fs::copy(&parts[0], output).map_err(|e| e.to_string())?;
        return Ok(());
    }
    let mut cmd = background_command("ffmpeg");
    cmd.args(["-y", "-v", "error"]);
    for p in parts {
        cmd.arg("-i").arg(p);
    }
    let mut filter = String::new();
    let mut prev = "[0:a]".to_string();
    for i in 1..parts.len() {
        let next_lbl = if i + 1 == parts.len() {
            "[out]".to_string()
        } else {
            format!("[m{i}]")
        };
        if !filter.is_empty() {
            filter.push(';');
        }
        filter.push_str(&format!(
            "{prev}[{i}:a]acrossfade=d={overlap_sec:.2}:c1=tri:c2=tri{next_lbl}"
        ));
        prev = next_lbl;
    }
    cmd.args([
        "-filter_complex",
        &filter,
        "-map",
        "[out]",
        "-c:a",
        "pcm_s16le",
    ])
    .arg(output);
    let out = cmd
        .output()
        .map_err(|e| format!("FFmpeg stem stitch error: {e}"))?;
    if !out.status.success() {
        return Err(format!(
            "FFmpeg failed stitching separated stems: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        ));
    }
    Ok(())
}

/// Shared blocking helper for M&E stem separation (automatically chunks >10 min media).
pub(crate) fn run_separate_media_stems_blocking(
    settings_manager: &SettingsManager,
    audiocpp_state: &AudioCppState,
    audio_path: &str,
    model_id: &str,
) -> Result<Vec<MossFormerStemOutput>, String> {
    let (resolved_id, sample_rate, channels) = resolve_media_separator_spec(model_id)?;
    let src_path = PathBuf::from(audio_path.trim());
    if !src_path.is_file() {
        return Err(format!("Audio file does not exist: {}", src_path.display()));
    }
    let out_dir = settings_manager
        .app_data_dir()
        .join("separated_audio")
        .join(format!("{}_{}", resolved_id, uuid::Uuid::new_v4().simple()));
    std::fs::create_dir_all(&out_dir)
        .map_err(|e| format!("Failed creating separated_audio directory: {e}"))?;

    let speech_cfg = settings_manager.get().speech;
    let backend_override = if speech_cfg.use_gpu {
        None
    } else {
        Some("cpu")
    };
    let work_dir = tempfile::tempdir().map_err(|e| format!("Temp dir error: {e}"))?;
    let (chunk_paths, is_chunked) =
        split_pcm16_wav_into_chunks(&src_path, sample_rate, channels, work_dir.path())?;

    if !is_chunked {
        let wav_bytes = transcode_file_to_pcm16_wav_bytes(&src_path, sample_rate, channels)?;
        let stems = audiocpp_state
            .lock()
            .map_err(|_| "audio.cpp mutex poisoned".to_string())?
            .separate_audio(
                resolved_id,
                &wav_bytes,
                backend_override,
                speech_cfg.gpu_device,
            )?;
        let mut results = Vec::with_capacity(stems.len());
        for (idx, stem) in stems.into_iter().enumerate() {
            let safe_name: String = stem
                .name
                .chars()
                .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
                .take(32)
                .collect();
            let base = if safe_name.is_empty() {
                format!("stem_{}", idx + 1)
            } else {
                safe_name
            };
            let target = out_dir.join(format!("{base}.wav"));
            std::fs::write(&target, &stem.wav_bytes).map_err(|e| {
                format!("Failed writing separated stem '{}': {e}", target.display())
            })?;
            results.push(MossFormerStemOutput {
                name: base,
                path: target.to_string_lossy().to_string(),
            });
        }
        return Ok(results);
    }

    let mut by_stem: std::collections::BTreeMap<String, Vec<PathBuf>> =
        std::collections::BTreeMap::new();
    for (c_idx, chunk_path) in chunk_paths.iter().enumerate() {
        let wav_bytes = std::fs::read(chunk_path).map_err(|e| e.to_string())?;
        let stems = audiocpp_state
            .lock()
            .map_err(|_| "audio.cpp mutex poisoned".to_string())?
            .separate_audio(
                resolved_id,
                &wav_bytes,
                backend_override,
                speech_cfg.gpu_device,
            )?;
        for (s_idx, stem) in stems.into_iter().enumerate() {
            let safe_name: String = stem
                .name
                .chars()
                .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
                .take(32)
                .collect();
            let base = if safe_name.is_empty() {
                format!("stem_{}", s_idx + 1)
            } else {
                safe_name
            };
            let part_path = work_dir.path().join(format!("{base}_part_{c_idx:04}.wav"));
            std::fs::write(&part_path, &stem.wav_bytes).map_err(|e| e.to_string())?;
            by_stem.entry(base).or_default().push(part_path);
        }
    }

    let mut results = Vec::with_capacity(by_stem.len());
    for (base, parts) in by_stem {
        let target = out_dir.join(format!("{base}.wav"));
        concat_stem_wavs_with_crossfade(&parts, &target, SEP_CHUNK_OVERLAP_SEC)?;
        results.push(MossFormerStemOutput {
            name: base,
            path: target.to_string_lossy().to_string(),
        });
    }
    Ok(results)
}

/// Separates video/audio soundtrack into Music/SFX/Speech or Vocals/Accompaniment stems via `audio.cpp`.
#[tauri::command]
pub(crate) async fn separate_media_stems_audiocpp(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
    audiocpp_state: tauri::State<'_, AudioCppState>,
    audio_path: String,
    model_id: String,
) -> Result<Vec<MossFormerStemOutput>, String> {
    let ac = audiocpp_state.inner().clone();
    let settings = settings_manager.inner().clone();
    tokio::task::spawn_blocking(move || {
        run_separate_media_stems_blocking(&settings, &ac, &audio_path, &model_id)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Restores compressed or band-limited stereo audio to 48 kHz using `Overtone` via `audio.cpp`.
#[tauri::command]
pub(crate) async fn enhance_audio_with_overtone(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
    audiocpp_state: tauri::State<'_, AudioCppState>,
    audio_path: String,
    variant: Option<String>,
) -> Result<MossFormerEnhanceResult, String> {
    let src_path = PathBuf::from(audio_path.trim());
    let model_id = match variant
        .as_deref()
        .unwrap_or("base")
        .trim()
        .to_ascii_lowercase()
        .as_str()
    {
        "small" | "overtone-small" => "overtone-small",
        _ => "overtone-base",
    };
    let out_dir = settings_manager.app_data_dir().join("enhanced_audio");
    let out_path = out_dir.join(format!(
        "{}_{}.wav",
        model_id,
        uuid::Uuid::new_v4().simple()
    ));
    let ac = audiocpp_state.inner().clone();
    let settings = settings_manager.inner().clone();
    let out_path_clone = out_path.clone();
    tokio::task::spawn_blocking(move || {
        std::fs::create_dir_all(&out_dir).map_err(|e| e.to_string())?;
        let wav_bytes = transcode_file_to_pcm16_wav_bytes(&src_path, 48_000, 2)?;
        let speech_cfg = settings.get().speech;
        let backend_override = if speech_cfg.use_gpu {
            None
        } else {
            Some("cpu")
        };
        let enhanced = ac
            .lock()
            .map_err(|_| "audio.cpp mutex poisoned".to_string())?
            .enhance_audio(
                model_id,
                &wav_bytes,
                backend_override,
                speech_cfg.gpu_device,
            )?;
        std::fs::write(&out_path_clone, &enhanced).map_err(|e| e.to_string())?;
        Ok::<(), String>(())
    })
    .await
    .map_err(|e| e.to_string())??;

    Ok(MossFormerEnhanceResult {
        output_path: out_path.to_string_lossy().to_string(),
        model_id: model_id.to_string(),
        sample_rate: 48_000,
    })
}

pub const RECOMMENDED_AUDIOCPP_VERSION: &str = "0.9.9";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioCppVersionInfo {
    pub installed: bool,
    pub binary_path: Option<String>,
    pub version: Option<String>,
    pub recommended_version: String,
    pub outdated: bool,
}

#[tauri::command]
pub(crate) async fn get_audiocpp_version(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
) -> Result<AudioCppVersionInfo, String> {
    let app_data = settings_manager.app_data_dir().to_path_buf();
    tokio::task::spawn_blocking(move || {
        let Ok(bin) = crate::audiocpp::process::find_audiocpp_binary_with_app_data(Some(&app_data))
        else {
            return Ok(AudioCppVersionInfo {
                installed: false,
                binary_path: None,
                version: None,
                recommended_version: RECOMMENDED_AUDIOCPP_VERSION.to_string(),
                outdated: false,
            });
        };
        let output = background_command(bin.to_string_lossy().as_ref())
            .arg("--version")
            .output();
        let version = output.ok().and_then(|o| {
            let text = String::from_utf8_lossy(&o.stdout);
            text.split_whitespace()
                .find(|tok| {
                    tok.trim_start_matches('v')
                        .chars()
                        .next()
                        .is_some_and(|c| c.is_ascii_digit())
                })
                .map(|tok| tok.trim_start_matches('v').to_string())
        });
        let outdated = version
            .as_deref()
            .is_some_and(|v| v != RECOMMENDED_AUDIOCPP_VERSION);
        Ok(AudioCppVersionInfo {
            installed: true,
            binary_path: Some(bin.to_string_lossy().to_string()),
            version,
            recommended_version: RECOMMENDED_AUDIOCPP_VERSION.to_string(),
            outdated,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioSpectrumResult {
    pub path: String,
    pub frames: usize,
    pub bins: usize,
    pub data: Vec<u8>,
}

/// Computes quantized `0..=255` spectrogram frames (`frames * bins`) using pure-Rust `rustfft`.
#[tauri::command]
pub(crate) async fn get_audio_spectrum_frames(
    path: String,
    frames: Option<usize>,
    bins: Option<usize>,
) -> Result<AudioSpectrumResult, String> {
    let target_frames = frames.unwrap_or(64).clamp(16, 160);
    let target_bins = bins.unwrap_or(32).clamp(16, 64);
    let p_clone = path.clone();
    tokio::task::spawn_blocking(move || {
        use rustfft::{FftPlanner, num_complex::Complex};
        let src = PathBuf::from(p_clone.trim());
        let bytes = std::fs::read(&src).map_err(|e| format!("Failed reading audio: {e}"))?;
        let ext = src.extension().and_then(|e| e.to_str()).unwrap_or("");
        let mut cache = crate::speech::transcribe_worker::ResamplerCache::default();
        let samples = crate::speech::audio_decode::decode_audio_owned_bytes_to_mono_pcm_cached(
            bytes, ext, 16_000, &mut cache,
        )?;
        let fft_len = 512usize;
        let half = fft_len / 2;
        if samples.len() < fft_len {
            return Ok(AudioSpectrumResult {
                path: p_clone,
                frames: target_frames,
                bins: target_bins,
                data: vec![0; target_frames * target_bins],
            });
        }
        let mut planner = FftPlanner::<f32>::new();
        let fft = planner.plan_fft_forward(fft_len);
        let mut raw = vec![0.0_f32; target_frames * target_bins];
        let mut global_max = 1e-6_f32;
        let max_start = samples.len() - fft_len;

        for f in 0..target_frames {
            let start = if target_frames > 1 {
                (f * max_start) / (target_frames - 1)
            } else {
                0
            };
            let mut buf: Vec<Complex<f32>> = (0..fft_len)
                .map(|i| {
                    let t = i as f32 / (fft_len - 1) as f32;
                    let w = 0.5 - 0.5 * (2.0 * std::f32::consts::PI * t).cos();
                    Complex {
                        re: samples[start + i] * w,
                        im: 0.0,
                    }
                })
                .collect();
            fft.process(&mut buf);
            for b in 0..target_bins {
                let lo = (b * half) / target_bins;
                let hi = (((b + 1) * half) / target_bins).max(lo + 1).min(half);
                let mut mag = 0.0_f32;
                for c in &buf[lo..hi] {
                    mag += (c.re * c.re + c.im * c.im).sqrt();
                }
                let db = (1.0 + mag / ((hi - lo) as f32)).ln();
                if db > global_max {
                    global_max = db;
                }
                raw[f * target_bins + b] = db;
            }
        }

        let data: Vec<u8> = raw
            .into_iter()
            .map(|v| ((v / global_max) * 255.0).round().clamp(0.0, 255.0) as u8)
            .collect();
        Ok(AudioSpectrumResult {
            path: p_clone,
            frames: target_frames,
            bins: target_bins,
            data,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpeakerSimilarityResult {
    pub model_id: String,
    pub cosine_similarity: f32,
    pub similarity_pct: u32,
    pub embedding_dim: usize,
}

/// Computes safe cosine similarity in `[-1.0, 1.0]` between two speaker embeddings.
pub(crate) fn cosine_similarity_f32(a: &[f32], b: &[f32]) -> Result<f32, String> {
    if a.is_empty() || a.len() != b.len() {
        return Err(format!(
            "Speaker embedding dimension mismatch: {} vs {}",
            a.len(),
            b.len()
        ));
    }
    let mut dot = 0.0_f64;
    let mut na = 0.0_f64;
    let mut nb = 0.0_f64;
    for (&x, &y) in a.iter().zip(b.iter()) {
        if !x.is_finite() || !y.is_finite() {
            continue;
        }
        dot += (x as f64) * (y as f64);
        na += (x as f64) * (x as f64);
        nb += (y as f64) * (y as f64);
    }
    let denom = na.sqrt() * nb.sqrt();
    if denom <= 1e-12 {
        return Ok(0.0);
    }
    Ok((dot / denom).clamp(-1.0, 1.0) as f32)
}

/// Computes timbre similarity between a reference voice clip and a synthesized clip
/// using `WeSpeaker ResNet34-LM` or `ReDimNet2+ LMFT` via `audio.cpp` (`/v1/tasks/run`).
#[tauri::command]
pub(crate) async fn compute_speaker_similarity_audiocpp(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
    audiocpp_state: tauri::State<'_, AudioCppState>,
    reference_path: String,
    candidate_path: String,
    model_id: Option<String>,
) -> Result<SpeakerSimilarityResult, String> {
    let resolved_model = match model_id
        .as_deref()
        .unwrap_or("wespeaker-resnet34-lm")
        .trim()
        .to_ascii_lowercase()
        .as_str()
    {
        "redimnet2-plus-lmft" | "redimnet" => "redimnet2-plus-lmft",
        _ => "wespeaker-resnet34-lm",
    };
    let ref_path = PathBuf::from(reference_path.trim());
    let cand_path = PathBuf::from(candidate_path.trim());
    let ac = audiocpp_state.inner().clone();
    let settings = settings_manager.inner().clone();

    tokio::task::spawn_blocking(move || {
        // Trim to 30 s mono 16 kHz PCM16 as required by audio.cpp speaker encoders.
        let ref_wav = transcode_file_to_mono_pcm16_wav_bytes(&ref_path, 16_000)?;
        let cand_wav = transcode_file_to_mono_pcm16_wav_bytes(&cand_path, 16_000)?;
        let speech_cfg = settings.get().speech;
        let backend_override = if speech_cfg.use_gpu {
            None
        } else {
            Some("cpu")
        };
        let mut guard = ac
            .lock()
            .map_err(|_| "audio.cpp mutex poisoned".to_string())?;
        let emb_a = guard.speaker_embedding(
            resolved_model,
            &ref_wav,
            backend_override,
            speech_cfg.gpu_device,
        )?;
        let emb_b = guard.speaker_embedding(
            resolved_model,
            &cand_wav,
            backend_override,
            speech_cfg.gpu_device,
        )?;
        let cos = cosine_similarity_f32(&emb_a, &emb_b)?;
        let pct = (cos.clamp(0.0, 1.0) * 100.0).round() as u32;
        Ok(SpeakerSimilarityResult {
            model_id: resolved_model.to_string(),
            cosine_similarity: cos,
            similarity_pct: pct,
            embedding_dim: emb_a.len(),
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Gracefully stops the active `audio.cpp` worker process so the next request spawns a fresh
/// process with clean VRAM (used for cyclic restarts during long audiobook/dubbing batches).
#[tauri::command]
pub(crate) async fn restart_audiocpp_server(
    audiocpp_state: tauri::State<'_, AudioCppState>,
) -> Result<bool, String> {
    let ac = audiocpp_state.inner().clone();
    tokio::task::spawn_blocking(move || {
        let mut guard = ac
            .lock()
            .map_err(|_| "audio.cpp mutex poisoned".to_string())?;
        Ok::<bool, String>(guard.stop())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CenterChannelExtractResult {
    pub output_path: String,
    pub channels: u32,
    pub layout: String,
}

#[tauri::command]
pub(crate) async fn extract_surround_center_channel(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
    media_path: String,
    audio_stream_index: Option<usize>,
) -> Result<CenterChannelExtractResult, String> {
    let trimmed = media_path.trim().to_string();
    let src_path = PathBuf::from(&trimmed);
    let out_dir = settings_manager.app_data_dir().join("extracted_dialogue");

    tokio::task::spawn_blocking(move || {
        if !src_path.is_file() {
            return Err(format!("Media file does not exist: {}", src_path.display()));
        }
        let probe = FfmpegExtractor::probe_media_streams(&trimmed)?;
        let audio_streams: Vec<_> = probe
            .streams
            .iter()
            .filter(|s| s.codec_type.eq_ignore_ascii_case("audio") && s.channels.unwrap_or(0) >= 3)
            .collect();
        let chosen = if let Some(idx) = audio_stream_index {
            probe
                .streams
                .iter()
                .find(|s| {
                    s.stream_index == idx
                        && s.codec_type.eq_ignore_ascii_case("audio")
                        && s.channels.unwrap_or(0) >= 3
                })
                .ok_or_else(|| {
                    "Selected audio stream does not have a surround center (FC) channel".to_string()
                })?
        } else {
            audio_streams.first().copied().ok_or_else(|| {
                "No surround (3+ channel) audio stream found in media file".to_string()
            })?
        };
        let channels = chosen.channels.unwrap_or(6);
        let layout = chosen
            .channel_layout
            .clone()
            .unwrap_or_else(|| format!("{channels}ch"));

        std::fs::create_dir_all(&out_dir)
            .map_err(|e| format!("Failed creating extracted_dialogue directory: {e}"))?;
        let slug: String = src_path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("media")
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
            .take(32)
            .collect();
        let out_path = out_dir.join(format!(
            "{}_fc_{}.wav",
            if slug.is_empty() { "media" } else { &slug },
            uuid::Uuid::new_v4().simple()
        ));
        let map_arg = format!("0:{}", chosen.stream_index);
        let output = background_command("ffmpeg")
            .args(["-y", "-v", "error", "-i"])
            .arg(&src_path)
            .args([
                "-map",
                &map_arg,
                "-af",
                "pan=mono|c0=FC",
                "-ac",
                "1",
                "-c:a",
                "pcm_s16le",
            ])
            .arg(&out_path)
            .output()
            .map_err(|e| format!("Failed invoking ffmpeg for center-channel extraction: {e}"))?;
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(format!(
                "FFmpeg center-channel extraction failed: {}",
                stderr.trim()
            ));
        }
        Ok(CenterChannelExtractResult {
            output_path: out_path.to_string_lossy().to_string(),
            channels,
            layout,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) async fn export_dubbing_audacity_zip(
    path: String,
    entries: Vec<SubtitleEntry>,
    title: Option<String>,
    sample_rate: Option<u32>,
) -> Result<crate::audiobooks::models::AudiobookExportResult, String> {
    tokio::task::spawn_blocking(move || {
        validate_audio_export_path(&path)?;
        ensure_export_parent_dir(&path)?;
        let sr = sample_rate.unwrap_or(24_000).clamp(16_000, 48_000);
        let temp_dir = tempfile::tempdir()
            .map_err(|e| format!("Failed creating temp dir for Audacity export: {e}"))?;
        let mut clips = Vec::new();
        let mut total_duration_ms = 0_u64;

        for (idx, entry) in entries.iter().enumerate() {
            let Some(audio_file) = entry
                .audio_file
                .as_deref()
                .map(str::trim)
                .filter(|p| !p.is_empty())
            else {
                continue;
            };
            let src = Path::new(audio_file);
            if !src.is_file() {
                continue;
            }
            let wav_bytes = transcode_file_to_mono_pcm16_wav_bytes(src, sr)?;
            let wav_path = temp_dir.path().join(format!("clip_{idx:05}.wav"));
            std::fs::write(&wav_path, &wav_bytes)
                .map_err(|e| format!("Failed writing temp clip WAV: {e}"))?;
            let start_ms = (export_time_to_seconds(&entry.start_time) * 1000.0)
                .max(0.0)
                .round() as u64;
            let duration_ms = audio::wav_duration_ms(&wav_bytes).max(
                ((export_time_to_seconds(&entry.end_time)
                    - export_time_to_seconds(&entry.start_time))
                    * 1000.0)
                    .max(0.0)
                    .round() as u64,
            );
            total_duration_ms = total_duration_ms.max(start_ms + duration_ms);
            let speaker = entry
                .speaker
                .as_deref()
                .or(entry.voice_name.as_deref())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("Speaker")
                .to_string();
            let label_text = if !entry.translated_text.trim().is_empty() {
                entry.translated_text.trim().to_string()
            } else {
                entry.original_text.trim().to_string()
            };
            clips.push(crate::audiobooks::audacity_export::AudacityClipSpec {
                speaker,
                wav_path,
                start_ms,
                duration_ms,
                label_text,
            });
        }

        if clips.is_empty() {
            return Err("No dubbed audio clips available to export to Audacity ZIP".to_string());
        }
        let seg_count = clips.len();
        let project_title = title
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("Visiglot Dubbing");
        let chapter = crate::audiobooks::audacity_export::AudacityChapterLabel {
            title: project_title.to_string(),
            start_ms: 0,
            end_ms: total_duration_ms,
        };
        crate::audiobooks::audacity_export::export_audacity_multitrack_zip(
            crate::audiobooks::audacity_export::AudacityExportParams {
                title: project_title,
                clips,
                chapters: vec![chapter],
                sample_rate: sr,
                channels: 1,
                total_duration_ms,
                output_path: Path::new(&path),
                total_segments: seg_count,
            },
            |_, _, _, _, _| {},
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) async fn get_audio_waveform_peaks(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
    path: String,
    buckets: Option<usize>,
) -> Result<crate::audio::peaks::WaveformPeaksResult, String> {
    let target = PathBuf::from(path.trim());
    let cache_dir = settings_manager.app_data_dir().join("waveform_peaks");
    let count = buckets.unwrap_or(96);
    tokio::task::spawn_blocking(move || {
        crate::audio::peaks::compute_or_load_waveform_peaks(&target, count, Some(&cache_dir))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn wrap_pcm16_as_wav_writes_exact_riff_header_readable_by_hound() {
        let pcm = vec![0_u8; 4800]; // 1200 stereo frames = 2400 i16 samples
        let wav = wrap_pcm16_as_wav(&pcm, 24_000, 2).expect("valid wav");
        assert_eq!(&wav[0..4], b"RIFF");
        assert_eq!(u32::from_le_bytes(wav[4..8].try_into().unwrap()), 36 + 4800);
        assert_eq!(&wav[40..44], &(4800_u32).to_le_bytes());

        let reader = hound::WavReader::new(Cursor::new(wav)).expect("hound should parse WAV");
        let spec = reader.spec();
        assert_eq!(spec.channels, 2);
        assert_eq!(spec.sample_rate, 24_000);
        assert_eq!(spec.bits_per_sample, 16);
        assert_eq!(reader.len(), 2400);
    }

    #[test]
    fn wrap_pcm16_as_wav_trims_partial_frame_and_rejects_zero_channels() {
        assert!(wrap_pcm16_as_wav(&[0, 1, 2, 3], 24_000, 0).is_err());
        let wav = wrap_pcm16_as_wav(&[1, 2, 3, 4, 5], 24_000, 2).expect("aligned wav");
        assert_eq!(u32::from_le_bytes(wav[40..44].try_into().unwrap()), 4);
        assert_eq!(wav.len(), 48);
    }
}
