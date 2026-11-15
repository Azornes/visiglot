use serde::{Deserialize, Serialize};
use std::process::Command;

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
        Command::new("ffmpeg")
            .arg("-version")
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
    }

    pub fn list_subtitle_tracks(video_path: &str) -> Result<Vec<SubtitleTrackInfo>, String> {
        if !Self::is_available() {
            return Err("FFmpeg nie jest zainstalowany lub nie znajduje się w zmiennej środowiskowej PATH".to_string());
        }

        let output = Command::new("ffprobe")
            .args([
                "-v", "quiet",
                "-print_format", "json",
                "-show_streams",
                "-select_streams", "s",
                video_path,
            ])
            .output();

        let mut tracks = Vec::new();

        if let Ok(out) = output {
            if out.status.success() {
                let json_str = String::from_utf8_lossy(&out.stdout);
                if let Ok(val) = serde_json::from_str::<serde_json::Value>(&json_str) {
                    if let Some(streams) = val.get("streams").and_then(|s| s.as_array()) {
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
                                format!("#{} [{}] {} ({})", idx + 1, lang.to_uppercase(), title, codec)
                            } else {
                                format!("#{} [{}] Ścieżka napisów ({})", idx + 1, lang.to_uppercase(), codec)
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
            }
        }

        // Fallback: parse ffmpeg -i stderr if ffprobe returned no tracks or failed
        if tracks.is_empty() {
            let ffmpeg_out = Command::new("ffmpeg")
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
                        codec_name: if line.contains("ass") { "ass".to_string() } else { "subrip".to_string() },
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
            return Err("FFmpeg nie jest zainstalowany lub nie znajduje się w zmiennej PATH".to_string());
        }

        let map_arg = format!("0:s:{}", track_index);

        // 1. Fast path: Direct stream copy with video & audio decoding skipped (-vn -an -c:s copy).
        // For matching formats (e.g. ASS stream into .ass file, SRT into .srt), this extracts
        // raw packets in ~50ms instead of transcoding through the multi-gigabyte video container.
        let copy_result = Command::new("ffmpeg")
            .args([
                "-y",
                "-i", video_path,
                "-map", &map_arg,
                "-vn",
                "-an",
                "-c:s", "copy",
                output_sub_path,
            ])
            .output();

        if let Ok(out) = copy_result {
            if out.status.success() {
                if let Ok(meta) = std::fs::metadata(output_sub_path) {
                    if meta.len() > 0 {
                        return Ok(());
                    }
                }
            }
        }

        // 2. Fallback path: Standard subtitle extraction with -vn -an (skipping video & audio decode).
        // Used when transcoding between subtitle codecs is required.
        let output = Command::new("ffmpeg")
            .args([
                "-y",
                "-i", video_path,
                "-map", &map_arg,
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
}
