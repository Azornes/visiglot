use crate::runtime_utils::{background_command, command_succeeds};
use crate::subtitles::models::{MediaFileProbeResult, MediaStreamInfo};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SubtitleTrackInfo {
    pub track_index: usize,
    pub stream_index: usize,
    pub codec_name: String,
    pub language: String,
    pub title: String,
    pub display_name: String,
}

pub struct FfmpegExtractor;

impl FfmpegExtractor {
    pub fn is_available() -> bool {
        command_succeeds("ffmpeg", &["-version"])
    }

    pub fn list_subtitle_tracks(video_path: &str) -> Result<Vec<SubtitleTrackInfo>, String> {
        if !Self::is_available() {
            return Err(
                "FFmpeg nie jest zainstalowany lub nie znajduje się w zmiennej środowiskowej PATH"
                    .to_string(),
            );
        }

        let output = background_command("ffprobe")
            .args([
                "-v",
                "quiet",
                "-print_format",
                "json",
                "-show_streams",
                "-select_streams",
                "s",
                video_path,
            ])
            .output();

        let mut tracks = Vec::new();

        if let Ok(out) = output
            && out.status.success()
        {
            let json_str = String::from_utf8_lossy(&out.stdout);
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(&json_str)
                && let Some(streams) = val.get("streams").and_then(|s| s.as_array())
            {
                for (idx, stream) in streams.iter().enumerate() {
                    let stream_idx = stream
                        .get("index")
                        .and_then(|i| i.as_u64())
                        .unwrap_or(idx as u64) as usize;
                    let codec = stream
                        .get("codec_name")
                        .and_then(|c| c.as_str())
                        .unwrap_or("subrip")
                        .to_string();
                    let lang = stream
                        .get("tags")
                        .and_then(|t| t.get("language"))
                        .and_then(|l| l.as_str())
                        .unwrap_or("und")
                        .to_string();
                    let title = stream
                        .get("tags")
                        .and_then(|t| t.get("title"))
                        .and_then(|ti| ti.as_str())
                        .unwrap_or("")
                        .to_string();

                    let display_name = if !title.is_empty() {
                        format!(
                            "#{} [{}] {} ({})",
                            idx + 1,
                            lang.to_uppercase(),
                            title,
                            codec
                        )
                    } else {
                        format!(
                            "#{} [{}] Ścieżka napisów ({})",
                            idx + 1,
                            lang.to_uppercase(),
                            codec
                        )
                    };

                    tracks.push(SubtitleTrackInfo {
                        track_index: idx,
                        stream_index: stream_idx,
                        codec_name: codec,
                        language: lang,
                        title,
                        display_name,
                    });
                }
            }
        }

        // Fallback: parse ffmpeg -i stderr if ffprobe returned no tracks or failed
        if tracks.is_empty() {
            let ffmpeg_out = background_command("ffmpeg")
                .args(["-i", video_path])
                .output()
                .map_err(|e| format!("Błąd uruchomienia ffmpeg: {}", e))?;

            let stderr = String::from_utf8_lossy(&ffmpeg_out.stderr);
            for line in stderr.lines() {
                if line.contains("Subtitle:") {
                    let idx = tracks.len();
                    tracks.push(SubtitleTrackInfo {
                        track_index: idx,
                        stream_index: idx,
                        codec_name: if line.contains("ass") {
                            "ass".to_string()
                        } else {
                            "subrip".to_string()
                        },
                        language: "und".to_string(),
                        title: line.trim().to_string(),
                        display_name: format!("#{} {}", idx + 1, line.trim()),
                    });
                }
            }
        }

        Ok(tracks)
    }

    pub fn extract_subtitles(
        video_path: &str,
        track_index: usize,
        output_sub_path: &str,
    ) -> Result<(), String> {
        if !Self::is_available() {
            return Err(
                "FFmpeg nie jest zainstalowany lub nie znajduje się w zmiennej PATH".to_string(),
            );
        }

        let map_arg = format!("0:s:{}", track_index);

        // 1. Fast path: Direct stream copy with video & audio decoding skipped (-vn -an -c:s copy).
        // For matching formats (e.g. ASS stream into .ass file, SRT into .srt), this extracts
        // raw packets in ~50ms instead of transcoding through the multi-gigabyte video container.
        let copy_result = background_command("ffmpeg")
            .args([
                "-y",
                "-i",
                video_path,
                "-map",
                &map_arg,
                "-vn",
                "-an",
                "-c:s",
                "copy",
                output_sub_path,
            ])
            .output();

        if let Ok(out) = copy_result
            && out.status.success()
            && let Ok(meta) = std::fs::metadata(output_sub_path)
            && meta.len() > 0
        {
            return Ok(());
        }

        // 2. Fallback path: Standard subtitle extraction with -vn -an (skipping video & audio decode).
        // Used when transcoding between subtitle codecs is required.
        let output = background_command("ffmpeg")
            .args([
                "-y",
                "-i",
                video_path,
                "-map",
                &map_arg,
                "-vn",
                "-an",
                output_sub_path,
            ])
            .output()
            .map_err(|e| format!("Błąd uruchomienia FFmpeg: {}", e))?;

        if !output.status.success() {
            let err = String::from_utf8_lossy(&output.stderr);
            return Err(format!("FFmpeg zwrócił błąd: {}", err));
        }

        Ok(())
    }

    pub fn probe_media_streams(media_path: &str) -> Result<MediaFileProbeResult, String> {
        let trimmed = media_path.trim();
        if trimmed.is_empty() {
            return Err("Media path cannot be empty".to_string());
        }
        let path = Path::new(trimmed);
        if !path.is_file() {
            return Err(format!("Media file does not exist: {}", path.display()));
        }
        if !Self::is_available() {
            return Err(
                "FFmpeg/FFprobe nie jest zainstalowany lub nie znajduje się w zmiennej PATH"
                    .to_string(),
            );
        }

        let output = background_command("ffprobe")
            .args([
                "-v",
                "quiet",
                "-print_format",
                "json",
                "-show_format",
                "-show_streams",
            ])
            .arg(path)
            .output()
            .map_err(|e| format!("Failed to run ffprobe: {e}"))?;

        if !output.status.success() {
            return Err(format!(
                "FFprobe failed to inspect file: {}",
                path.display()
            ));
        }

        let json_str = String::from_utf8_lossy(&output.stdout);
        let size_bytes = std::fs::metadata(path).map(|m| m.len()).unwrap_or(0);
        parse_ffprobe_media_json(trimmed, size_bytes, &json_str)
    }
}

fn read_tag_ci(tags: Option<&serde_json::Value>, key: &str) -> String {
    let Some(obj) = tags.and_then(|v| v.as_object()) else {
        return String::new();
    };
    for (k, v) in obj {
        if k.eq_ignore_ascii_case(key)
            && let Some(s) = v.as_str()
        {
            return s.trim().to_string();
        }
    }
    String::new()
}

pub(crate) fn parse_ffprobe_media_json(
    file_path: &str,
    fallback_size_bytes: u64,
    json_str: &str,
) -> Result<MediaFileProbeResult, String> {
    let val: serde_json::Value = serde_json::from_str(json_str)
        .map_err(|e| format!("Failed to parse ffprobe JSON output: {e}"))?;

    let path = Path::new(file_path);
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(file_path)
        .to_string();

    let format_obj = val.get("format");
    let container = format_obj
        .and_then(|f| f.get("format_long_name").or_else(|| f.get("format_name")))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let size_bytes = format_obj
        .and_then(|f| f.get("size"))
        .and_then(|v| {
            v.as_u64()
                .or_else(|| v.as_str().and_then(|s| s.parse::<u64>().ok()))
        })
        .unwrap_or(fallback_size_bytes);
    let duration_seconds = format_obj
        .and_then(|f| f.get("duration"))
        .and_then(|v| {
            v.as_f64()
                .map(|d| d as f32)
                .or_else(|| v.as_str().and_then(|s| s.parse::<f32>().ok()))
        })
        .filter(|d| d.is_finite() && *d > 0.0);

    let mut type_counters: HashMap<String, usize> = HashMap::new();
    let mut streams = Vec::new();

    if let Some(raw_streams) = val.get("streams").and_then(|s| s.as_array()) {
        for (fallback_idx, stream) in raw_streams.iter().enumerate() {
            let codec_type = stream
                .get("codec_type")
                .and_then(|v| v.as_str())
                .unwrap_or("data")
                .to_ascii_lowercase();
            let type_counter = type_counters.entry(codec_type.clone()).or_insert(0);
            let type_index = *type_counter;
            *type_counter += 1;

            let stream_index = stream
                .get("index")
                .and_then(|v| v.as_u64())
                .unwrap_or(fallback_idx as u64) as usize;
            let codec_name = stream
                .get("codec_name")
                .and_then(|v| v.as_str())
                .unwrap_or("unknown")
                .to_string();
            let tags = stream.get("tags");
            let mut language = read_tag_ci(tags, "language");
            if language.is_empty() {
                language = "und".to_string();
            }
            let title = read_tag_ci(tags, "title");
            let sample_rate = stream.get("sample_rate").and_then(|v| {
                v.as_u64()
                    .map(|n| n as u32)
                    .or_else(|| v.as_str().and_then(|s| s.parse::<u32>().ok()))
            });
            let channels = stream
                .get("channels")
                .and_then(|v| v.as_u64())
                .map(|n| n as u32);
            let channel_layout = stream
                .get("channel_layout")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let width = stream
                .get("width")
                .and_then(|v| v.as_u64())
                .map(|n| n as u32);
            let height = stream
                .get("height")
                .and_then(|v| v.as_u64())
                .map(|n| n as u32);

            let disposition = stream.get("disposition");
            let is_default = disposition
                .and_then(|d| d.get("default"))
                .and_then(|v| v.as_i64())
                .unwrap_or(0)
                == 1;
            let is_forced = disposition
                .and_then(|d| d.get("forced"))
                .and_then(|v| v.as_i64())
                .unwrap_or(0)
                == 1;

            streams.push(MediaStreamInfo {
                stream_index,
                type_index,
                codec_type,
                codec_name,
                language,
                title,
                sample_rate,
                channels,
                channel_layout,
                width,
                height,
                is_default,
                is_forced,
            });
        }
    }

    Ok(MediaFileProbeResult {
        file_path: file_path.to_string(),
        file_name,
        container,
        size_bytes,
        duration_seconds,
        streams,
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MediaBoundaryMarker {
    pub time_sec: f64,
    pub kind: String,
    pub duration_sec: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MediaBoundariesResult {
    pub file_path: String,
    pub silences: Vec<MediaBoundaryMarker>,
    pub scenes: Vec<MediaBoundaryMarker>,
}

pub fn parse_silencedetect_markers(stderr: &str) -> Vec<MediaBoundaryMarker> {
    let mut markers = Vec::new();
    let mut pending_start: Option<f64> = None;
    for line in stderr.lines() {
        if let Some(pos) = line.find("silence_start:") {
            let val = line[pos + "silence_start:".len()..]
                .split_whitespace()
                .next()
                .and_then(|s| s.parse::<f64>().ok());
            pending_start = val.filter(|v| v.is_finite() && *v >= 0.0);
        } else if let Some(pos) = line.find("silence_end:") {
            let rest = &line[pos + "silence_end:".len()..];
            let end_val = rest
                .split_whitespace()
                .next()
                .and_then(|s| s.parse::<f64>().ok());
            let dur_val = line.find("silence_duration:").and_then(|dpos| {
                line[dpos + "silence_duration:".len()..]
                    .split_whitespace()
                    .next()
                    .and_then(|s| s.parse::<f64>().ok())
            });
            let start_val = pending_start
                .take()
                .or_else(|| match (end_val, dur_val) {
                    (Some(e), Some(d)) => Some((e - d).max(0.0)),
                    _ => end_val,
                });
            if let Some(t) = start_val.filter(|v| v.is_finite() && *v >= 0.0) {
                markers.push(MediaBoundaryMarker {
                    time_sec: (t * 100.0).round() / 100.0,
                    kind: "silence".to_string(),
                    duration_sec: dur_val.map(|d| (d * 100.0).round() / 100.0),
                });
            }
        }
    }
    markers
}

pub fn parse_scene_change_markers(stderr: &str) -> Vec<MediaBoundaryMarker> {
    let mut markers = Vec::new();
    for line in stderr.lines() {
        if let Some(pos) = line.find("pts_time:") {
            let rest = &line[pos + "pts_time:".len()..];
            if let Some(t) = rest
                .split_whitespace()
                .next()
                .and_then(|s| s.parse::<f64>().ok())
                .filter(|v| v.is_finite() && *v >= 0.0)
            {
                markers.push(MediaBoundaryMarker {
                    time_sec: (t * 100.0).round() / 100.0,
                    kind: "scene".to_string(),
                    duration_sec: None,
                });
            }
        }
    }
    markers
}

impl FfmpegExtractor {
    pub fn detect_media_boundaries(
        video_path: &str,
        noise_db: f32,
        min_silence_sec: f32,
        scene_threshold: f32,
    ) -> Result<MediaBoundariesResult, String> {
        if !Self::is_available() {
            return Err("FFmpeg is not available in PATH".to_string());
        }
        let noise = noise_db.clamp(-70.0, -10.0);
        let min_sil = min_silence_sec.clamp(0.15, 10.0);
        let scene = scene_threshold.clamp(0.05, 0.95);

        let sil_out = background_command("ffmpeg")
            .args([
                "-hide_banner",
                "-i",
                video_path,
                "-vn",
                "-af",
                &format!("silencedetect=noise={noise}dB:d={min_sil}"),
                "-f",
                "null",
                "-",
            ])
            .output()
            .map_err(|e| format!("FFmpeg silencedetect failed: {e}"))?;
        let silences = parse_silencedetect_markers(&String::from_utf8_lossy(&sil_out.stderr));

        let scene_out = background_command("ffmpeg")
            .args([
                "-hide_banner",
                "-i",
                video_path,
                "-an",
                "-vf",
                &format!("select='gt(scene,{scene})',showinfo"),
                "-f",
                "null",
                "-",
            ])
            .output()
            .map_err(|e| format!("FFmpeg scene detection failed: {e}"))?;
        let scenes = parse_scene_change_markers(&String::from_utf8_lossy(&scene_out.stderr));

        Ok(MediaBoundariesResult {
            file_path: video_path.to_string(),
            silences,
            scenes,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::{
        parse_ffprobe_media_json, parse_scene_change_markers, parse_silencedetect_markers,
    };

    #[test]
    fn parses_silence_and_scene_boundary_logs() {
        let sil_log = "\
[silencedetect @ 00] silence_start: 1.245
[silencedetect @ 00] silence_end: 2.855 | silence_duration: 1.610
[silencedetect @ 00] silence_start: 14.2
[silencedetect @ 00] silence_end: 15.0 | silence_duration: 0.8
";
        let sil = parse_silencedetect_markers(sil_log);
        assert_eq!(sil.len(), 2);
        assert!((sil[0].time_sec - 1.25).abs() < 0.01);
        assert_eq!(sil[0].duration_sec, Some(1.61));

        let scene_log = "\
[Parsed_showinfo_1 @ 00] n:0 pts:120 pts_time:4.000 pos:1234
[Parsed_showinfo_1 @ 00] n:1 pts:450 pts_time:15.520 pos:5678
";
        let sc = parse_scene_change_markers(scene_log);
        assert_eq!(sc.len(), 2);
        assert!((sc[0].time_sec - 4.0).abs() < 0.01);
        assert!((sc[1].time_sec - 15.52).abs() < 0.01);
    }

    #[test]
    fn parses_ffprobe_video_audio_and_subtitle_streams() {
        let json = r#"{
            "format": {
                "format_long_name": "Matroska / WebM",
                "size": "6442450944",
                "duration": "5421.5"
            },
            "streams": [
                {
                    "index": 0,
                    "codec_type": "video",
                    "codec_name": "h264",
                    "width": 1920,
                    "height": 1080,
                    "disposition": { "default": 1, "forced": 0 },
                    "tags": { "language": "und" }
                },
                {
                    "index": 1,
                    "codec_type": "audio",
                    "codec_name": "eac3",
                    "sample_rate": "48000",
                    "channels": 6,
                    "channel_layout": "5.1(side)",
                    "disposition": { "default": 1, "forced": 0 },
                    "tags": { "language": "fr", "title": "French" }
                },
                {
                    "index": 2,
                    "codec_type": "audio",
                    "codec_name": "eac3",
                    "sample_rate": "48000",
                    "channels": 2,
                    "channel_layout": "stereo",
                    "disposition": { "default": 0, "forced": 0 },
                    "tags": { "language": "fr", "title": "French AD" }
                },
                {
                    "index": 3,
                    "codec_type": "subtitle",
                    "codec_name": "subrip",
                    "disposition": { "default": 0, "forced": 0 },
                    "tags": { "language": "pl", "title": "Polish" }
                }
            ]
        }"#;

        let probed = parse_ffprobe_media_json("C:/Movies/Compostelle.mkv", 0, json).unwrap();
        assert_eq!(probed.file_name, "Compostelle.mkv");
        assert_eq!(probed.container, "Matroska / WebM");
        assert_eq!(probed.size_bytes, 6442450944);
        assert_eq!(probed.streams.len(), 4);
        assert_eq!(probed.streams[1].type_index, 0);
        assert_eq!(probed.streams[1].title, "French");
        assert_eq!(probed.streams[1].channels, Some(6));
        assert!(probed.streams[1].is_default);
        assert_eq!(probed.streams[2].type_index, 1);
        assert_eq!(probed.streams[2].title, "French AD");
        assert!(!probed.streams[2].is_default);
        assert_eq!(probed.streams[3].codec_type, "subtitle");
        assert_eq!(probed.streams[3].type_index, 0);
    }
}
