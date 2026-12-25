use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::speech::audio_decode::decode_audio_owned_bytes_to_mono_pcm_cached;
use crate::speech::transcribe_worker::ResamplerCache;

const PEAKS_SAMPLE_RATE: u32 = 16_000;
const PEAKS_MAGIC: &[u8; 4] = b"VGW1";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WaveformPeaksResult {
    pub path: String,
    pub duration_sec: f32,
    pub sample_rate: u32,
    pub peaks: Vec<u8>,
}

/// Computes quantized `0..=255` mono peak buckets from normalized float samples.
pub(crate) fn quantize_waveform_peaks(samples: &[f32], buckets: usize) -> Vec<u8> {
    let target = buckets.clamp(16, 512);
    if samples.is_empty() {
        return vec![0; target];
    }

    let mut raw_peaks = Vec::with_capacity(target);
    let mut global_max = 0.0_f32;
    let total = samples.len();

    for i in 0..target {
        let start = (i * total) / target;
        let end = (((i + 1) * total) / target).max(start + 1).min(total);
        let mut bucket_max = 0.0_f32;
        for &s in &samples[start..end] {
            let a = s.abs();
            if a.is_finite() && a > bucket_max {
                bucket_max = a;
            }
        }
        if bucket_max > global_max {
            global_max = bucket_max;
        }
        raw_peaks.push(bucket_max);
    }

    let scale = if global_max > 1e-4 {
        255.0 / global_max
    } else {
        0.0
    };
    raw_peaks
        .into_iter()
        .map(|v| (v * scale).round().clamp(0.0, 255.0) as u8)
        .collect()
}

fn encode_peaks_dat(duration_sec: f32, sample_rate: u32, peaks: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(16 + peaks.len());
    out.extend_from_slice(PEAKS_MAGIC);
    out.extend_from_slice(&duration_sec.to_le_bytes());
    out.extend_from_slice(&sample_rate.to_le_bytes());
    out.extend_from_slice(&(peaks.len() as u32).to_le_bytes());
    out.extend_from_slice(peaks);
    out
}

fn decode_peaks_dat(bytes: &[u8], path: String) -> Option<WaveformPeaksResult> {
    if bytes.len() < 16 || &bytes[0..4] != PEAKS_MAGIC {
        return None;
    }
    let duration_sec = f32::from_le_bytes(bytes[4..8].try_into().ok()?);
    let sample_rate = u32::from_le_bytes(bytes[8..12].try_into().ok()?);
    let count = u32::from_le_bytes(bytes[12..16].try_into().ok()?) as usize;
    if bytes.len() != 16 + count || !duration_sec.is_finite() || duration_sec < 0.0 {
        return None;
    }
    Some(WaveformPeaksResult {
        path,
        duration_sec,
        sample_rate,
        peaks: bytes[16..].to_vec(),
    })
}

fn peaks_cache_path(cache_dir: &Path, audio_path: &Path, buckets: usize) -> Option<PathBuf> {
    let meta = fs::metadata(audio_path).ok()?;
    let canonical = fs::canonicalize(audio_path).unwrap_or_else(|_| audio_path.to_path_buf());
    let mtime_nanos = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_nanos())
        .unwrap_or(0);

    let mut hasher = Sha256::new();
    hasher.update(canonical.to_string_lossy().as_bytes());
    hasher.update(b"|");
    hasher.update(meta.len().to_le_bytes());
    hasher.update(b"|");
    hasher.update(mtime_nanos.to_le_bytes());
    hasher.update(b"|");
    hasher.update((buckets as u32).to_le_bytes());
    let hex: String = hasher
        .finalize()
        .iter()
        .take(12)
        .map(|b| format!("{b:02x}"))
        .collect();
    Some(cache_dir.join(format!("{hex}.dat")))
}

/// Loads cached `.dat` waveform peaks or decodes audio natively in Rust and persists them.
pub(crate) fn compute_or_load_waveform_peaks(
    audio_path: &Path,
    buckets: usize,
    cache_dir: Option<&Path>,
) -> Result<WaveformPeaksResult, String> {
    if !audio_path.is_file() {
        return Err(format!("Audio file not found: {}", audio_path.display()));
    }
    let clamped_buckets = buckets.clamp(16, 512);
    let path_str = audio_path.to_string_lossy().to_string();

    let cache_file = cache_dir.and_then(|dir| peaks_cache_path(dir, audio_path, clamped_buckets));
    if let Some(ref cf) = cache_file
        && let Ok(cached_bytes) = fs::read(cf)
        && let Some(decoded) = decode_peaks_dat(&cached_bytes, path_str.clone())
    {
        return Ok(decoded);
    }

    let raw_bytes = fs::read(audio_path)
        .map_err(|e| format!("Failed reading audio file '{}': {e}", audio_path.display()))?;
    let ext = audio_path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("mp3");
    let mut cache = ResamplerCache::new();
    let samples =
        decode_audio_owned_bytes_to_mono_pcm_cached(raw_bytes, ext, PEAKS_SAMPLE_RATE, &mut cache)?;
    let duration_sec = samples.len() as f32 / PEAKS_SAMPLE_RATE as f32;
    let peaks = quantize_waveform_peaks(&samples, clamped_buckets);

    if let Some(ref cf) = cache_file
        && let Some(parent) = cf.parent()
    {
        let _ = fs::create_dir_all(parent);
        let payload = encode_peaks_dat(duration_sec, PEAKS_SAMPLE_RATE, &peaks);
        let _ = fs::write(cf, payload);
    }

    Ok(WaveformPeaksResult {
        path: path_str,
        duration_sec,
        sample_rate: PEAKS_SAMPLE_RATE,
        peaks,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f32::consts::TAU;

    #[test]
    fn quantizes_and_roundtrips_binary_dat_cache() {
        let dir = tempfile::tempdir().unwrap();
        let wav_path = dir.path().join("tone.wav");
        let cache_dir = dir.path().join("peaks");

        let sr = 16_000u32;
        let mut samples = vec![0.0_f32; sr as usize / 2];
        for i in 0..(sr as usize / 2) {
            samples.push(0.5 * (TAU * 440.0 * (i as f32 / sr as f32)).sin());
        }
        let wav = crate::audio::encode_mono_s16le_wav_from_f32(&samples, sr).unwrap();
        fs::write(&wav_path, wav).unwrap();

        let first = compute_or_load_waveform_peaks(&wav_path, 32, Some(&cache_dir)).unwrap();
        assert_eq!(first.peaks.len(), 32);
        assert!(first.duration_sec > 0.9 && first.duration_sec < 1.1);
        assert!(first.peaks[0] <= 2, "First half should be silent");
        assert!(first.peaks[24] >= 240, "Second half should peak near 255");

        let cached_files: Vec<_> = fs::read_dir(&cache_dir).unwrap().flatten().collect();
        assert_eq!(cached_files.len(), 1);
        assert!(cached_files[0].path().extension().and_then(|e| e.to_str()) == Some("dat"));

        let second = compute_or_load_waveform_peaks(&wav_path, 32, Some(&cache_dir)).unwrap();
        assert_eq!(first, second);
    }
}
