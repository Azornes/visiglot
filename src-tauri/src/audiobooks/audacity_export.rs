use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};

use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

use super::models::AudiobookExportResult;

pub(crate) struct AudacityClipSpec {
    pub speaker: String,
    pub wav_path: PathBuf,
    pub start_ms: u64,
    pub duration_ms: u64,
    pub label_text: String,
}

pub(crate) struct AudacityChapterLabel {
    pub title: String,
    pub start_ms: u64,
    pub end_ms: u64,
}

pub(crate) struct AudacityExportParams<'a> {
    pub title: &'a str,
    pub clips: Vec<AudacityClipSpec>,
    pub chapters: Vec<AudacityChapterLabel>,
    pub sample_rate: u32,
    pub channels: u16,
    pub total_duration_ms: u64,
    pub output_path: &'a Path,
    pub total_segments: usize,
}

fn sanitize_track_slug(raw: &str) -> String {
    let cleaned: String = raw
        .trim()
        .chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' {
                ch
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches('_');
    if trimmed.is_empty() {
        "Narrator".to_string()
    } else {
        trimmed.chars().take(40).collect()
    }
}

pub(crate) fn format_audacity_lof(track_filenames: &[String]) -> String {
    track_filenames
        .iter()
        .map(|name| format!("file \"{}\" offset 0.0\n", name.replace('"', "\\\"")))
        .collect()
}

pub(crate) fn format_audacity_labels(items: &[(u64, u64, String)]) -> String {
    let mut out = String::new();
    for (start_ms, end_ms, text) in items {
        let s = (*start_ms as f64) / 1000.0;
        let e = ((*end_ms).max(*start_ms) as f64) / 1000.0;
        let clean = text.replace(['\t', '\r', '\n'], " ").trim().to_string();
        out.push_str(&format!("{s:.3}\t{e:.3}\t{clean}\n"));
    }
    out
}

fn render_aligned_track_wav_bytes(
    clips: &[&AudacityClipSpec],
    sample_rate: u32,
    channels: u16,
    total_duration_ms: u64,
) -> Result<Vec<u8>, String> {
    let ch = channels.max(1) as usize;
    let total_frames = ((sample_rate as u64) * total_duration_ms / 1000) as usize;
    let mut mix = vec![0_i32; total_frames.saturating_mul(ch)];

    for clip in clips {
        let mut reader = hound::WavReader::open(&clip.wav_path).map_err(|e| {
            format!(
                "Failed opening normalized clip '{}': {e}",
                clip.wav_path.display()
            )
        })?;
        let start_frame = ((sample_rate as u64) * clip.start_ms / 1000) as usize;
        let start_idx = start_frame.saturating_mul(ch);
        if start_idx >= mix.len() {
            continue;
        }
        let samples = reader
            .samples::<i16>()
            .collect::<Result<Vec<i16>, _>>()
            .map_err(|e| {
                format!(
                    "Failed reading WAV samples '{}': {e}",
                    clip.wav_path.display()
                )
            })?;
        let copy_len = samples.len().min(mix.len() - start_idx);
        for (dst, src) in mix[start_idx..start_idx + copy_len]
            .iter_mut()
            .zip(samples[..copy_len].iter())
        {
            *dst = (*dst + i32::from(*src)).clamp(i32::from(i16::MIN), i32::from(i16::MAX));
        }
    }

    let spec = hound::WavSpec {
        channels: channels.max(1),
        sample_rate,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let mut cursor = std::io::Cursor::new(Vec::with_capacity(44 + mix.len() * 2));
    {
        let mut writer = hound::WavWriter::new(&mut cursor, spec)
            .map_err(|e| format!("Failed creating Audacity track WAV: {e}"))?;
        for sample in mix {
            writer
                .write_sample(sample as i16)
                .map_err(|e| format!("Failed writing Audacity track sample: {e}"))?;
        }
        writer
            .finalize()
            .map_err(|e| format!("Failed finalizing Audacity track WAV: {e}"))?;
    }
    Ok(cursor.into_inner())
}

/// Exports a multi-track Audacity bundle (`.zip`) containing time-aligned PCM16 WAV stems per speaker,
/// an official `.lof` List-of-Files manifest, and Audacity Label Track TSV files (`chapters.txt`, `segments.txt`).
pub(crate) fn export_audacity_multitrack_zip<F>(
    params: AudacityExportParams<'_>,
    mut on_progress: F,
) -> Result<AudiobookExportResult, String>
where
    F: FnMut(&str, usize, usize, f32, &str),
{
    let mut grouped: BTreeMap<String, Vec<&AudacityClipSpec>> = BTreeMap::new();
    for clip in &params.clips {
        let speaker = if clip.speaker.trim().is_empty() {
            "Narrator".to_string()
        } else {
            clip.speaker.trim().to_string()
        };
        grouped.entry(speaker).or_default().push(clip);
    }

    let file = File::create(params.output_path)
        .map_err(|e| format!("Cannot create Audacity ZIP output: {e}"))?;
    let mut zip = ZipWriter::new(file);
    let stored = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    let deflated = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    let mut track_names = Vec::with_capacity(grouped.len());
    let total_tracks = grouped.len().max(1);

    for (idx, (speaker, track_clips)) in grouped.into_iter().enumerate() {
        let pct = 0.65 + 0.28 * (idx as f32 / total_tracks as f32);
        on_progress(
            "encoding",
            idx + 1,
            total_tracks,
            pct,
            &format!(
                "Writing Audacity track {}/{total_tracks} ({speaker})...",
                idx + 1
            ),
        );
        let filename = format!("track_{:02}_{}.wav", idx + 1, sanitize_track_slug(&speaker));
        let wav_bytes = render_aligned_track_wav_bytes(
            &track_clips,
            params.sample_rate,
            params.channels,
            params.total_duration_ms,
        )?;
        zip.start_file(&filename, stored)
            .map_err(|e| format!("Audacity zip error ({filename}): {e}"))?;
        zip.write_all(&wav_bytes)
            .map_err(|e| format!("Audacity zip write error ({filename}): {e}"))?;
        track_names.push(filename);
    }

    let lof = format_audacity_lof(&track_names);
    zip.start_file("project.lof", deflated)
        .map_err(|e| format!("Audacity zip error (project.lof): {e}"))?;
    zip.write_all(lof.as_bytes())
        .map_err(|e| format!("Audacity zip write error (project.lof): {e}"))?;

    let chapter_rows: Vec<(u64, u64, String)> = params
        .chapters
        .iter()
        .map(|c| (c.start_ms, c.end_ms, c.title.clone()))
        .collect();
    zip.start_file("chapters.txt", deflated)
        .map_err(|e| format!("Audacity zip error (chapters.txt): {e}"))?;
    zip.write_all(format_audacity_labels(&chapter_rows).as_bytes())
        .map_err(|e| format!("Audacity zip write error (chapters.txt): {e}"))?;

    let segment_rows: Vec<(u64, u64, String)> = params
        .clips
        .iter()
        .map(|c| {
            let tag = if c.speaker.trim().is_empty() {
                "Narrator"
            } else {
                c.speaker.trim()
            };
            let snippet: String = c.label_text.chars().take(60).collect();
            (
                c.start_ms,
                c.start_ms + c.duration_ms,
                format!("[{tag}] {snippet}"),
            )
        })
        .collect();
    zip.start_file("segments.txt", deflated)
        .map_err(|e| format!("Audacity zip error (segments.txt): {e}"))?;
    zip.write_all(format_audacity_labels(&segment_rows).as_bytes())
        .map_err(|e| format!("Audacity zip write error (segments.txt): {e}"))?;

    let readme = format!(
        "Visiglot Audacity Multi-Track Project: {}\n\
         1. Extract this ZIP archive into a folder.\n\
         2. In Audacity 3/4, choose File -> Open -> project.lof to load all aligned speaker tracks.\n\
         3. Optional: choose File -> Import -> Labels -> chapters.txt or segments.txt.\n",
        params.title
    );
    zip.start_file("README.txt", deflated)
        .map_err(|e| format!("Audacity zip error (README.txt): {e}"))?;
    zip.write_all(readme.as_bytes())
        .map_err(|e| format!("Audacity zip write error (README.txt): {e}"))?;

    zip.finish()
        .map_err(|e| format!("Failed finalizing Audacity ZIP: {e}"))?;

    let file_size_bytes = fs::metadata(params.output_path)
        .map(|m| m.len())
        .unwrap_or(0);

    on_progress(
        "completed",
        params.total_segments,
        params.total_segments,
        1.0,
        "Audacity multi-track export completed",
    );

    Ok(AudiobookExportResult {
        output_path: params.output_path.to_string_lossy().to_string(),
        format: "audacity".to_string(),
        chapter_count: params.chapters.len(),
        segment_count: params.total_segments,
        total_duration_seconds: params.total_duration_ms as f32 / 1000.0,
        file_size_bytes,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    fn write_wav(dir: &Path, name: &str, sample_val: i16, frames: usize, sr: u32) -> PathBuf {
        let p = dir.join(name);
        let spec = hound::WavSpec {
            channels: 1,
            sample_rate: sr,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        };
        let mut w = hound::WavWriter::create(&p, spec).unwrap();
        for _ in 0..frames {
            w.write_sample(sample_val).unwrap();
        }
        w.finalize().unwrap();
        p
    }

    #[test]
    fn exports_aligned_speaker_tracks_lof_and_labels() {
        let dir = tempfile::tempdir().unwrap();
        let w1 = write_wav(dir.path(), "a.wav", 4000, 12_000, 24_000);
        let w2 = write_wav(dir.path(), "b.wav", 8000, 12_000, 24_000);
        let out_zip = dir.path().join("project.zip");

        let res = export_audacity_multitrack_zip(
            AudacityExportParams {
                title: "Drama Test",
                clips: vec![
                    AudacityClipSpec {
                        speaker: "Narrator".to_string(),
                        wav_path: w1,
                        start_ms: 0,
                        duration_ms: 500,
                        label_text: "Opening line".to_string(),
                    },
                    AudacityClipSpec {
                        speaker: "Jan Kowalski".to_string(),
                        wav_path: w2,
                        start_ms: 700,
                        duration_ms: 500,
                        label_text: "Dialogue line".to_string(),
                    },
                ],
                chapters: vec![AudacityChapterLabel {
                    title: "Chapter 1".to_string(),
                    start_ms: 0,
                    end_ms: 1200,
                }],
                sample_rate: 24_000,
                channels: 1,
                total_duration_ms: 1200,
                output_path: &out_zip,
                total_segments: 2,
            },
            |_, _, _, _, _| {},
        )
        .unwrap();

        assert_eq!(res.format, "audacity");
        assert!(out_zip.is_file());

        let mut zip = zip::ZipArchive::new(File::open(&out_zip).unwrap()).unwrap();
        let mut lof = String::new();
        zip.by_name("project.lof")
            .unwrap()
            .read_to_string(&mut lof)
            .unwrap();
        assert!(lof.contains("file \"track_01_Jan_Kowalski.wav\" offset 0.0"));
        assert!(lof.contains("file \"track_02_Narrator.wav\" offset 0.0"));

        let mut labels = String::new();
        zip.by_name("chapters.txt")
            .unwrap()
            .read_to_string(&mut labels)
            .unwrap();
        assert_eq!(labels.trim(), "0.000\t1.200\tChapter 1");
    }
}
