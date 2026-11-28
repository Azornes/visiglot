use std::{
    error::Error,
    fs,
    path::{Path, PathBuf},
};

use crate::{
    audio::{extract_mp3_segment, probe_duration},
    runtime_utils::background_command,
    subtitles::models::SubtitleEntry,
};

pub(crate) struct AudioSegmentSpec {
    pub(crate) start: f32,
    pub(crate) duration: f32,
    pub(crate) output_index: Option<usize>,
    pub(crate) failure_context: String,
}

fn file_stem(path: &Path) -> String {
    path.file_stem()
        .and_then(|s| s.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("batch")
        .to_string()
}

pub(crate) fn create_segment_dir_in(
    output_dir: &Path,
    audio_path: &Path,
    suffix: &str,
) -> Result<PathBuf, Box<dyn Error>> {
    fs::create_dir_all(output_dir)?;
    let segment_dir = output_dir.join(format!("{}{}", file_stem(audio_path), suffix));
    fs::create_dir_all(&segment_dir)?;
    Ok(segment_dir)
}

pub(crate) fn extract_audio_segments(
    audio_path: &Path,
    segment_dir: &Path,
    specs: impl IntoIterator<Item = AudioSegmentSpec>,
) -> Result<Vec<(PathBuf, f32)>, Box<dyn Error>> {
    let mut segments = Vec::new();
    for spec in specs {
        let output_index = spec.output_index.unwrap_or(segments.len());
        let segment_path = segment_dir.join(format!("segment_{output_index:03}.mp3"));
        match extract_mp3_segment(audio_path, &segment_path, spec.start, spec.duration)? {
            None => segments.push((segment_path, spec.duration)),
            Some(stderr) => {
                log::warn!(
                    "Failed to extract batch segment {}: {stderr}",
                    spec.failure_context
                )
            }
        }
    }
    Ok(segments)
}

pub(crate) fn split_audio_by_silence(
    output_dir: &Path,
    audio_path: &Path,
    min_silence_duration: f32,
) -> Result<Vec<(PathBuf, f32)>, Box<dyn Error>> {
    let segment_dir = create_segment_dir_in(output_dir, audio_path, "_segments")?;

    let detect = background_command("ffmpeg")
        .arg("-i")
        .arg(audio_path)
        .arg("-af")
        .arg(format!(
            "silencedetect=noise=-30dB:d={}",
            min_silence_duration.max(0.1)
        ))
        .arg("-f")
        .arg("null")
        .arg("-")
        .output()?;

    let stderr = String::from_utf8_lossy(&detect.stderr);
    let mut silence_starts = Vec::new();
    let mut silence_ends = Vec::new();
    for line in stderr.lines() {
        if let Some(value) = line.split("silence_start:").nth(1) {
            if let Ok(seconds) = value.trim().parse::<f32>() {
                silence_starts.push(seconds);
            }
        } else if let Some(value) = line.split("silence_end:").nth(1) {
            let seconds_text = value.split('|').next().unwrap_or_default().trim();
            if let Ok(seconds) = seconds_text.parse::<f32>() {
                silence_ends.push(seconds);
            }
        }
    }

    let total_duration = probe_duration(audio_path)?;
    let mut starts = Vec::new();
    let mut ends = Vec::new();

    if let Some(first_silence) = silence_starts.first() {
        starts.push(0.0);
        ends.push(*first_silence);
    }

    for (idx, silence_end) in silence_ends.iter().enumerate() {
        if let Some(next_silence_start) = silence_starts.get(idx + 1) {
            starts.push(*silence_end);
            ends.push(*next_silence_start);
        }
    }

    if let Some(last_silence_end) = silence_ends.last() {
        if *last_silence_end < total_duration {
            starts.push(*last_silence_end);
            ends.push(total_duration);
        }
    } else if silence_starts.is_empty() {
        starts.push(0.0);
        ends.push(total_duration);
    }

    let specs = starts.into_iter().zip(ends).filter_map(|(start, end)| {
        let duration = end - start;
        if duration < 0.1 {
            return None;
        }

        Some(AudioSegmentSpec {
            start,
            duration,
            output_index: None,
            failure_context: format!("{start:.3}-{end:.3}"),
        })
    });
    extract_audio_segments(audio_path, &segment_dir, specs)
}

pub(crate) fn split_audio_by_text_weights(
    output_dir: &Path,
    audio_path: &Path,
    entries: &[SubtitleEntry],
    use_translated: bool,
) -> Result<Vec<(PathBuf, f32)>, Box<dyn Error>> {
    let segment_dir = create_segment_dir_in(output_dir, audio_path, "_weighted_segments")?;

    let total_duration = probe_duration(audio_path)?;
    let weights = entries
        .iter()
        .map(|entry| {
            super::prompt::entry_dub_text(entry, use_translated)
                .chars()
                .filter(|ch| !ch.is_whitespace())
                .count()
                .max(1) as f32
        })
        .collect::<Vec<_>>();
    let total_weight = weights.iter().sum::<f32>().max(1.0);

    let mut cursor = 0.0_f32;
    let mut specs = Vec::with_capacity(entries.len());
    for (idx, weight) in weights.iter().enumerate() {
        let mut duration = total_duration * (*weight / total_weight);
        if idx == weights.len() - 1 {
            duration = total_duration - cursor;
        }
        if duration <= 0.05 {
            continue;
        }

        specs.push(AudioSegmentSpec {
            start: cursor,
            duration,
            output_index: Some(idx),
            failure_context: idx.to_string(),
        });
        cursor += duration;
    }

    extract_audio_segments(audio_path, &segment_dir, specs)
}

pub(crate) fn split_audio_segments_ranges(
    output_dir: &Path,
    audio_path: &Path,
    ranges: &[(f32, f32)],
) -> Result<Vec<(PathBuf, f32)>, Box<dyn Error>> {
    let segment_dir = create_segment_dir_in(output_dir, audio_path, "_timestamp_segments")?;
    let specs = ranges.iter().enumerate().filter_map(|(idx, (start, end))| {
        let start_val = start.max(0.0);
        let duration = (end - start_val).max(0.0);
        if !duration.is_finite() || duration <= 0.05 {
            return None;
        }
        Some(AudioSegmentSpec {
            start: start_val,
            duration,
            output_index: Some(idx),
            failure_context: format!("{idx}:{start_val:.3}-{end:.3}"),
        })
    });
    extract_audio_segments(audio_path, &segment_dir, specs)
}
