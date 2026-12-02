use std::{error::Error, fs::File, io::Write, path::Path};

use tempfile::tempdir;

use crate::runtime_utils::background_command;

pub(crate) mod analysis;

#[derive(Clone, Copy)]
pub(crate) enum PcmFormat {
    Mp3,
    Wav,
}

#[derive(Debug, Clone)]
pub(crate) struct AudioQualityMetrics {
    pub duration: f32,
    pub peak_db: Option<f32>,
    pub mean_db: Option<f32>,
    pub silence_ratio: Option<f32>,
    pub integrated_lufs: Option<f32>,
    pub true_peak_db: Option<f32>,
    pub quality: String,
    pub issues: Vec<String>,
}

pub(crate) fn probe_duration(path: &Path) -> Result<f32, Box<dyn Error>> {
    let output = background_command("ffprobe")
        .arg("-v")
        .arg("error")
        .arg("-show_entries")
        .arg("format=duration")
        .arg("-of")
        .arg("default=noprint_wrappers=1:nokey=1")
        .arg(path)
        .output()?;

    if !output.status.success() {
        return Err(format!(
            "FFprobe failed: {}",
            String::from_utf8_lossy(&output.stderr)
        )
        .into());
    }

    String::from_utf8_lossy(&output.stdout)
        .trim()
        .parse::<f32>()
        .map_err(|error| error.into())
}

pub(crate) fn convert_pcm_at_sample_rate(
    audio_bytes: Vec<u8>,
    sample_rate: u32,
    output_path: &Path,
    format: PcmFormat,
) -> Result<(), Box<dyn Error>> {
    let temp = tempdir()?;
    let pcm_path = temp.path().join("input.pcm");
    std::fs::write(&pcm_path, audio_bytes)?;

    let mut command = background_command("ffmpeg");
    command
        .arg("-y")
        .arg("-f")
        .arg("s16le")
        .arg("-ar")
        .arg(sample_rate.to_string())
        .arg("-ac")
        .arg("1")
        .arg("-i")
        .arg(&pcm_path);

    let failure_prefix = match format {
        PcmFormat::Mp3 => {
            command
                .arg("-codec:a")
                .arg("libmp3lame")
                .arg("-b:a")
                .arg("128k");
            "FFmpeg error"
        }
        PcmFormat::Wav => "FFmpeg WAV conversion failed",
    };

    let output = command.arg(output_path).output()?;
    if !output.status.success() {
        if matches!(format, PcmFormat::Mp3) {
            log::error!("FFmpeg conversion failed");
        }
        return Err(format!(
            "{failure_prefix}: {}",
            String::from_utf8_lossy(&output.stderr)
        )
        .into());
    }

    Ok(())
}

pub(crate) fn write_pcm_s16le_wav(
    audio_bytes: &[u8],
    sample_rate: u32,
    output_path: &Path,
) -> Result<(), Box<dyn Error>> {
    let wav = encode_pcm_s16le_wav_bytes(audio_bytes, sample_rate)?;
    let mut file = File::create(output_path)?;
    file.write_all(&wav)?;
    file.flush()?;
    Ok(())
}

pub(crate) fn encode_pcm_s16le_wav_bytes(
    audio_bytes: &[u8],
    sample_rate: u32,
) -> Result<Vec<u8>, String> {
    if sample_rate == 0 {
        return Err("WAV sample rate must be positive".to_string());
    }
    if !audio_bytes.len().is_multiple_of(2) {
        return Err("S16LE PCM data must contain complete samples".to_string());
    }
    let data_len = u32::try_from(audio_bytes.len())
        .map_err(|_| "WAV audio data is too large for a RIFF file".to_string())?;
    let riff_len = 36_u32
        .checked_add(data_len)
        .ok_or_else(|| "WAV file is too large for a RIFF header".to_string())?;
    let byte_rate = sample_rate
        .checked_mul(2)
        .ok_or_else(|| "WAV sample rate is too large".to_string())?;

    let mut out = Vec::with_capacity(44 + audio_bytes.len());
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&riff_len.to_le_bytes());
    out.extend_from_slice(b"WAVE");
    out.extend_from_slice(b"fmt ");
    out.extend_from_slice(&16_u32.to_le_bytes());
    out.extend_from_slice(&1_u16.to_le_bytes());
    out.extend_from_slice(&1_u16.to_le_bytes());
    out.extend_from_slice(&sample_rate.to_le_bytes());
    out.extend_from_slice(&byte_rate.to_le_bytes());
    out.extend_from_slice(&2_u16.to_le_bytes());
    out.extend_from_slice(&16_u16.to_le_bytes());
    out.extend_from_slice(b"data");
    out.extend_from_slice(&data_len.to_le_bytes());
    out.extend_from_slice(audio_bytes);
    Ok(out)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct WavInfo {
    pub sample_rate: u32,
    pub byte_rate: u32,
    pub data_offset: usize,
    pub data_len: usize,
}

impl WavInfo {
    pub(crate) fn duration_ms(&self) -> u64 {
        if self.byte_rate > 0 {
            (self.data_len as u64 * 1000) / self.byte_rate as u64
        } else {
            0
        }
    }
}

pub(crate) fn inspect_wav_info(wav_bytes: &[u8]) -> Result<WavInfo, Box<dyn Error>> {
    if wav_bytes.len() < 44 {
        return Err("WAV data is too short".into());
    }
    if &wav_bytes[0..4] != b"RIFF" || &wav_bytes[8..12] != b"WAVE" {
        return Err("Invalid WAV header".into());
    }

    let mut cursor = 12;
    let mut sample_rate = 24_000;
    let mut byte_rate = 0;
    let mut data_bounds: Option<(usize, usize)> = None;

    while cursor + 8 <= wav_bytes.len() {
        let chunk_id = &wav_bytes[cursor..cursor + 4];
        let chunk_len = u32::from_le_bytes(
            wav_bytes[cursor + 4..cursor + 8]
                .try_into()
                .map_err(|_| "Invalid chunk length")?,
        ) as usize;
        cursor += 8;

        if chunk_id == b"fmt " && chunk_len >= 16 && cursor + 16 <= wav_bytes.len() {
            sample_rate = u32::from_le_bytes(
                wav_bytes[cursor + 4..cursor + 8]
                    .try_into()
                    .map_err(|_| "Invalid sample rate")?,
            );
            byte_rate = u32::from_le_bytes(
                wav_bytes[cursor + 8..cursor + 12]
                    .try_into()
                    .map_err(|_| "Invalid byte rate")?,
            );
        } else if chunk_id == b"data" {
            let end = cursor.saturating_add(chunk_len).min(wav_bytes.len());
            data_bounds = Some((cursor, end - cursor));
            break;
        }

        let pad = usize::from(chunk_len % 2 == 1 && cursor.saturating_add(chunk_len) < wav_bytes.len());
        cursor = cursor.saturating_add(chunk_len).saturating_add(pad);
    }

    let (data_offset, data_len) = data_bounds.ok_or("Missing WAV data chunk")?;
    Ok(WavInfo {
        sample_rate,
        byte_rate,
        data_offset,
        data_len,
    })
}

pub(crate) fn read_pcm_s16le_wav(wav_bytes: &[u8]) -> Result<(Vec<u8>, u32), Box<dyn Error>> {
    let info = inspect_wav_info(wav_bytes)?;
    let pcm = wav_bytes[info.data_offset..info.data_offset + info.data_len].to_vec();
    Ok((pcm, info.sample_rate))
}

pub(crate) fn wav_duration_ms(wav_bytes: &[u8]) -> u64 {
    inspect_wav_info(wav_bytes)
        .map(|info| info.duration_ms())
        .unwrap_or(0)
}

pub(crate) fn convert_audio_to_mp3(
    input_path: &Path,
    output_path: &Path,
) -> Result<(), Box<dyn Error>> {
    let output = background_command("ffmpeg")
        .arg("-y")
        .arg("-i")
        .arg(input_path)
        .arg("-codec:a")
        .arg("libmp3lame")
        .arg("-b:a")
        .arg("128k")
        .arg(output_path)
        .output()?;

    if !output.status.success() {
        return Err(format!(
            "FFmpeg MP3 conversion failed: {}",
            String::from_utf8_lossy(&output.stderr)
        )
        .into());
    }

    Ok(())
}

pub(crate) fn extract_mp3_segment(
    input_path: &Path,
    output_path: &Path,
    start: f32,
    duration: f32,
) -> Result<Option<String>, Box<dyn Error>> {
    let output = background_command("ffmpeg")
        .arg("-y")
        .arg("-i")
        .arg(input_path)
        .arg("-ss")
        .arg(format!("{start:.3}"))
        .arg("-t")
        .arg(format!("{duration:.3}"))
        .arg("-codec:a")
        .arg("libmp3lame")
        .arg("-b:a")
        .arg("128k")
        .arg(output_path)
        .output()?;

    if output.status.success() {
        Ok(None)
    } else {
        Ok(Some(String::from_utf8_lossy(&output.stderr).to_string()))
    }
}

/// Trims leading and trailing low-energy silence with a small safety pad (~40ms).
/// Preserves the original file untouched if trimming would make the clip too short.
pub(crate) fn trim_leading_trailing_silence(path: &Path) -> Result<(), Box<dyn Error>> {
    let original_duration = probe_duration(path)?;
    if original_duration < 0.25 {
        return Ok(());
    }
    let ext = path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("wav");
    let temp = tempdir()?;
    let trimmed_path = temp.path().join(format!("trimmed.{ext}"));
    let filter = "silenceremove=start_periods=1:start_duration=0.05:start_silence=0.04:start_threshold=-42dB:detection=peak,areverse,silenceremove=start_periods=1:start_duration=0.05:start_silence=0.04:start_threshold=-42dB:detection=peak,areverse";

    let mut command = background_command("ffmpeg");
    command.arg("-y").arg("-i").arg(path).arg("-af").arg(filter);
    if ext.eq_ignore_ascii_case("mp3") {
        command
            .arg("-codec:a")
            .arg("libmp3lame")
            .arg("-b:a")
            .arg("128k");
    }
    let output = command.arg(&trimmed_path).output()?;
    if !output.status.success() {
        return Err(format!(
            "FFmpeg silence trim failed: {}",
            String::from_utf8_lossy(&output.stderr)
        )
        .into());
    }

    let trimmed_duration = probe_duration(&trimmed_path)?;
    if trimmed_duration >= 0.15 && trimmed_duration < original_duration - 0.02 {
        std::fs::copy(&trimmed_path, path)?;
    }
    Ok(())
}

/// Maps an audio file extension (case-insensitive) to a browser-playable MIME type,
/// falling back to `default_mime` when the extension is missing or unrecognized.
pub(crate) fn audio_mime_for_ext(ext: &str, default_mime: &'static str) -> &'static str {
    match ext
        .trim()
        .trim_start_matches('.')
        .to_ascii_lowercase()
        .as_str()
    {
        "wav" => "audio/wav",
        "mp3" => "audio/mpeg",
        "ogg" | "oga" => "audio/ogg",
        "opus" => "audio/opus",
        "flac" => "audio/flac",
        "m4a" | "aac" => "audio/mp4",
        "webm" => "audio/webm",
        _ => default_mime,
    }
}

/// Encodes raw audio bytes into a `data:<mime>;base64,...` URL using the resolved MIME type.
pub(crate) fn encode_audio_data_url(bytes: &[u8], ext: &str, default_mime: &'static str) -> String {
    use base64::Engine;
    let mime = audio_mime_for_ext(ext, default_mime);
    let encoded = base64::engine::general_purpose::STANDARD.encode(bytes);
    format!("data:{mime};base64,{encoded}")
}

/// Validates and reads a local audio file up to `max_bytes`, returning its Base64 data URL.
pub(crate) fn read_audio_file_data_url(
    raw_path: &str,
    max_bytes: u64,
    default_mime: &'static str,
    empty_err: &str,
) -> Result<String, String> {
    let trimmed = raw_path.trim();
    if trimmed.is_empty() {
        return Err(empty_err.to_string());
    }
    let file_path = Path::new(trimmed);
    let meta = std::fs::metadata(file_path)
        .map_err(|e| format!("Audio file unavailable ({}): {e}", file_path.display()))?;
    if !meta.is_file() {
        return Err(format!("Path is not a file: {}", file_path.display()));
    }
    if meta.len() > max_bytes {
        return Err(format!(
            "Audio file exceeds {} MB playback limit",
            max_bytes / (1024 * 1024)
        ));
    }
    let bytes = std::fs::read(file_path)
        .map_err(|e| format!("Failed reading audio file ({}): {e}", file_path.display()))?;
    let ext = file_path.extension().and_then(|e| e.to_str()).unwrap_or("");
    Ok(encode_audio_data_url(&bytes, ext, default_mime))
}

#[cfg(test)]
mod tests {
    use super::{
        audio_mime_for_ext, encode_audio_data_url, encode_pcm_s16le_wav_bytes,
        read_audio_file_data_url, read_pcm_s16le_wav, write_pcm_s16le_wav,
    };

    #[test]
    fn parses_and_roundtrips_pcm_s16le_wav() {
        let sample_rate: u32 = 24_000;
        let test_pcm: Vec<u8> = (0..1600_i16).flat_map(|v| v.to_le_bytes()).collect();
        let bytes = encode_pcm_s16le_wav_bytes(&test_pcm, sample_rate).unwrap();
        let (pcm, sr) = read_pcm_s16le_wav(&bytes).unwrap();
        assert_eq!(sr, sample_rate);
        assert_eq!(pcm, test_pcm);

        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("roundtrip.wav");
        write_pcm_s16le_wav(&test_pcm, sample_rate, &path).unwrap();
        let (pcm2, sr2) = read_pcm_s16le_wav(&std::fs::read(&path).unwrap()).unwrap();
        assert_eq!(sr2, sample_rate);
        assert_eq!(pcm2, test_pcm);

        // Verify chunk walker skips non-data LIST chunk before reading PCM & duration
        let mut with_list = bytes[..36].to_vec();
        with_list.extend_from_slice(b"LIST");
        with_list.extend_from_slice(&4u32.to_le_bytes());
        with_list.extend_from_slice(b"INFO");
        with_list.extend_from_slice(&bytes[36..]);
        let info = super::inspect_wav_info(&with_list).unwrap();
        assert_eq!(info.sample_rate, sample_rate);
        assert_eq!(info.data_len, test_pcm.len());
        assert!(info.duration_ms() > 0);
    }

    #[test]
    fn encodes_audio_data_urls_and_enforces_size_limit() {
        assert_eq!(audio_mime_for_ext(".OGA", "audio/wav"), "audio/ogg");
        assert_eq!(audio_mime_for_ext("opus", "audio/mpeg"), "audio/opus");
        assert_eq!(audio_mime_for_ext("bin", "audio/mpeg"), "audio/mpeg");
        assert_eq!(audio_mime_for_ext("bin", "audio/wav"), "audio/wav");

        assert_eq!(
            encode_audio_data_url(b"AB", "aac", "audio/wav"),
            "data:audio/mp4;base64,QUI="
        );

        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("big.wav");
        std::fs::write(&file, [1u8; 32]).unwrap();
        let err = read_audio_file_data_url(
            &file.to_string_lossy(),
            16,
            "audio/wav",
            "empty",
        )
        .unwrap_err();
        assert!(err.contains("playback limit"));
    }
}
