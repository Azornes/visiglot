use std::process::Command;

pub struct FfmpegExtractor;

impl FfmpegExtractor {
    pub fn is_available() -> bool {
        Command::new("ffmpeg")
            .arg("-version")
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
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

        let output = Command::new("ffmpeg")
            .args(["-y", "-i", video_path, "-map", &map_arg, output_sub_path])
            .output()
            .map_err(|e| format!("Błąd uruchomienia FFmpeg: {}", e))?;

        if !output.status.success() {
            let err = String::from_utf8_lossy(&output.stderr);
            return Err(format!("FFmpeg zwrócił błąd: {}", err));
        }

        Ok(())
    }
}
