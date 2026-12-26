use crate::config::SettingsManager;
use crate::subtitles::{
    ChunkManager, ExportSubtitlesParams, SubtitleEntry, SubtitleProject, SubtitlePrompts,
    SubtitleService,
};
use crate::translation::TranslationManager;
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use tauri::State;

#[derive(Serialize, Deserialize)]
pub struct ChunkTranslationResponse {
    pub success: bool,
    pub translations: Vec<String>,
    pub error_message: String,
    pub raw_response: String,
    pub chunk_indices: Vec<usize>,
}

#[tauri::command]
pub async fn load_subtitles(file_path: String) -> Result<SubtitleProject, String> {
    SubtitleService::load_file(&file_path)
}

#[tauri::command]
pub fn check_progress(file_path: String) -> bool {
    SubtitleService::has_progress_file(&file_path)
}

#[tauri::command]
pub fn load_progress(file_path: String) -> Result<SubtitleProject, String> {
    SubtitleService::load_progress(&file_path)
}

#[tauri::command]
pub fn save_progress(project: SubtitleProject) -> Result<(), String> {
    SubtitleService::save_progress(&project)
}

#[tauri::command]
pub fn export_subtitles(params: ExportSubtitlesParams) -> Result<(), String> {
    SubtitleService::export_subtitles(&params)
}

#[tauri::command]
pub async fn translate_subtitle_chunk(
    entries: Vec<SubtitleEntry>,
    from_lang: String,
    to_lang: String,
    prompt_profile: String,
    custom_prompt: Option<String>,
    settings_state: State<'_, Arc<SettingsManager>>,
) -> Result<ChunkTranslationResponse, String> {
    if entries.is_empty() {
        return Ok(ChunkTranslationResponse {
            success: true,
            translations: Vec::new(),
            error_message: String::new(),
            raw_response: String::new(),
            chunk_indices: Vec::new(),
        });
    }

    let chunk_indices: Vec<usize> = entries.iter().map(|e| e.index).collect();
    let expected_count = entries.len();

    let chunk_manager = ChunkManager::new();
    let numbered_input = chunk_manager.prepare_numbered(&entries);

    let settings = settings_state.get();

    // Determine prompt
    let sys_prompt = if let Some(custom) = custom_prompt {
        if !custom.trim().is_empty() {
            custom
        } else {
            SubtitlePrompts::get_prompt(&prompt_profile, &to_lang)
        }
    } else {
        SubtitlePrompts::get_prompt(&prompt_profile, &to_lang)
    };

    // Delegate to unified TranslationManager with specialized subtitle prompt
    let raw_response = TranslationManager::translate_for_app(
        &settings,
        &settings.translation,
        &numbered_input,
        &from_lang,
        &to_lang,
        Some(sys_prompt),
    )
    .await?;

    let (mut success, mut translations, mut error_message) =
        chunk_manager.parse_translation_response(&raw_response, expected_count);

    // Optional VideoLingo-style Stage 2/3 (Reflect + Timing-Budget Adaptation) pass for dubbing.
    // Falls back gracefully to the valid Stage 1 translation if the refinement call fails or mismatches line count.
    if success
        && settings.subtitles.dubbing_three_stage_translation
        && translations.len() == expected_count
    {
        let refine_prompt =
            SubtitlePrompts::build_reflection_adaptation_prompt(&entries, &translations, &to_lang);
        let refine_input = chunk_manager.prepare_numbered(&entries);
        match TranslationManager::translate_for_app(
            &settings,
            &settings.translation,
            &refine_input,
            &from_lang,
            &to_lang,
            Some(refine_prompt),
        )
        .await
        {
            Ok(refined_raw) => {
                let (ref_ok, ref_lines, _) =
                    chunk_manager.parse_translation_response(&refined_raw, expected_count);
                if ref_ok && ref_lines.len() == expected_count {
                    translations = ref_lines;
                    success = true;
                    error_message.clear();
                    return Ok(ChunkTranslationResponse {
                        success,
                        translations,
                        error_message,
                        raw_response: refined_raw,
                        chunk_indices,
                    });
                }
                log::warn!(
                    "[Subtitles] Three-stage adaptation returned mismatched line count ({}/{}); keeping Stage 1 translation.",
                    ref_lines.len(),
                    expected_count
                );
            }
            Err(err) => {
                log::warn!(
                    "[Subtitles] Three-stage adaptation pass failed ({err}); keeping Stage 1 translation."
                );
            }
        }
    }

    Ok(ChunkTranslationResponse {
        success,
        translations,
        error_message,
        raw_response,
        chunk_indices,
    })
}

#[tauri::command]
pub fn list_video_subtitle_tracks(
    video_path: String,
) -> Result<Vec<crate::subtitles::SubtitleTrackInfo>, String> {
    crate::subtitles::FfmpegExtractor::list_subtitle_tracks(&video_path)
}

#[tauri::command]
pub fn extract_video_subtitles(
    video_path: String,
    track_index: usize,
    output_path: Option<String>,
    codec_name: Option<String>,
) -> Result<String, String> {
    let out_file = if let Some(p) = output_path {
        p
    } else {
        let temp_dir = std::env::temp_dir();
        // Determine extension directly from codec_name if provided, avoiding redundant ffprobe scans
        let ext = if let Some(codec) = codec_name.as_deref() {
            let lower = codec.to_lowercase();
            if lower.contains("ass") || lower.contains("ssa") {
                "ass"
            } else {
                "srt"
            }
        } else if let Ok(tracks) =
            crate::subtitles::FfmpegExtractor::list_subtitle_tracks(&video_path)
        {
            tracks
                .iter()
                .find(|t| t.track_index == track_index)
                .map(|t| {
                    if t.codec_name.contains("ass") {
                        "ass"
                    } else {
                        "srt"
                    }
                })
                .unwrap_or("srt")
        } else {
            "srt"
        };
        let file_name = format!(
            "extracted_sub_{}_{}.{}",
            track_index,
            uuid::Uuid::new_v4(),
            ext
        );
        temp_dir.join(file_name).to_string_lossy().to_string()
    };

    crate::subtitles::FfmpegExtractor::extract_subtitles(&video_path, track_index, &out_file)?;
    Ok(out_file)
}
