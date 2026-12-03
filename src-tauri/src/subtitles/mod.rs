pub mod ass_parser;
pub mod chunk_manager;
pub mod common;
pub mod csv_parser;
pub mod ffmpeg;
pub mod merger;
pub mod models;
pub mod prompts;
pub mod srt_parser;
pub mod vtt_parser;

pub use ass_parser::AssParser;
pub use chunk_manager::ChunkManager;
pub use common::*;
pub use csv_parser::CsvParser;
pub use ffmpeg::{FfmpegExtractor, SubtitleTrackInfo};
pub use merger::DualSubMerger;
pub use models::{normalize_subtitle_ids, SubtitleEntry, SubtitleProject};
pub use prompts::SubtitlePrompts;
pub use srt_parser::SrtParser;
pub use vtt_parser::VttParser;

use std::fs;
use std::path::{Path, PathBuf};

pub struct SubtitleService;

impl SubtitleService {
    pub fn load_file(file_path: &str) -> Result<SubtitleProject, String> {
        let path = Path::new(file_path);
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_lowercase();

        match ext.as_str() {
            "ass" | "ssa" => {
                let (headers, mut entries) = AssParser::parse_file(path)?;
                normalize_subtitle_ids(&mut entries);
                let mut project = SubtitleProject::new(file_path.to_string(), ext, entries);
                project.headers = headers;
                Ok(project)
            }
            "srt" => {
                let mut entries = SrtParser::parse_file(path)?;
                normalize_subtitle_ids(&mut entries);
                Ok(SubtitleProject::new(file_path.to_string(), "srt".to_string(), entries))
            }
            "vtt" => {
                let mut entries = VttParser::parse_file(path)?;
                normalize_subtitle_ids(&mut entries);
                Ok(SubtitleProject::new(file_path.to_string(), "vtt".to_string(), entries))
            }
            "mkv" | "mp4" => {
                // If video file, extract track 0 to temp srt and load
                let temp_dir = std::env::temp_dir();
                let temp_srt = temp_dir.join(format!("extracted_{}.srt", uuid::Uuid::new_v4()));
                FfmpegExtractor::extract_subtitles(file_path, 0, &temp_srt.to_string_lossy())?;
                let mut entries = SrtParser::parse_file(&temp_srt)?;
                normalize_subtitle_ids(&mut entries);
                let _ = fs::remove_file(temp_srt);
                let mut project = SubtitleProject::new(file_path.to_string(), "srt".to_string(), entries);
                project.origin_video_file = Some(file_path.to_string());
                Ok(project)
            }
            _ => Err("Nieobsługiwany format pliku. Obsługiwane: .srt, .vtt, .ass, .ssa, .mkv, .mp4".to_string()),
        }
    }

    pub fn get_progress_path(sub_path: &str) -> PathBuf {
        let path = Path::new(sub_path);
        path.with_extension("progress.json")
    }

    pub fn has_progress_file(sub_path: &str) -> bool {
        Self::get_progress_path(sub_path).exists()
    }

    pub fn save_progress(project: &SubtitleProject) -> Result<(), String> {
        let progress_path = Self::get_progress_path(&project.source_file);
        let json = serde_json::to_string_pretty(project)
            .map_err(|e| format!("Serialization error: {}", e))?;
        fs::write(progress_path, json).map_err(|e| format!("Cannot save progress: {}", e))
    }

    pub fn load_progress(sub_path: &str) -> Result<SubtitleProject, String> {
        let progress_path = Self::get_progress_path(sub_path);
        if !progress_path.exists() {
            return Err("Plik postępu nie istnieje".to_string());
        }
        let content = fs::read_to_string(progress_path)
            .map_err(|e| format!("Cannot read progress file: {}", e))?;
        serde_json::from_str(&content).map_err(|e| format!("Parse progress error: {}", e))
    }

    #[allow(clippy::too_many_arguments)]
    pub fn export_subtitles(
        output_path: &str,
        project: &SubtitleProject,
        use_translated: bool,
        merge_dual: bool,
        secondary_on_top: bool,
        secondary_scale: u32,
        secondary_alpha: u32,
        line_char_limit: u32,
    ) -> Result<(), String> {
        let entries_to_save = if merge_dual {
            DualSubMerger::merge_entries(
                &project.entries,
                secondary_on_top,
                secondary_scale,
                secondary_alpha,
                line_char_limit,
            )
        } else {
            project.entries.clone()
        };

        let path = Path::new(output_path);
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_lowercase();

        if ext == "ass" || ext == "ssa" || merge_dual {
            AssParser::write_ass(path, &project.headers, &entries_to_save, use_translated)
        } else if ext == "vtt" {
            VttParser::write_vtt(path, &entries_to_save, use_translated)
        } else if ext == "csv" {
            CsvParser::write_csv(path, &entries_to_save, use_translated)
        } else {
            SrtParser::write_srt(path, &entries_to_save, use_translated)
        }
    }
}
