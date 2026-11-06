use crate::config::SettingsManager;
use crate::subtitles::{
    ChunkManager, SubtitleEntry, SubtitleProject, SubtitlePrompts, SubtitleService,
};
use crate::translation::custom_llm::CustomLlmTranslator;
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

#[derive(Deserialize)]
pub struct ExportSubtitlesParams {
    pub output_path: String,
    pub project: SubtitleProject,
    pub use_translated: bool,
    pub merge_dual: bool,
    pub secondary_on_top: bool,
    pub secondary_scale: u32,
    pub secondary_alpha: u32,
    pub line_char_limit: u32,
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
    SubtitleService::export_subtitles(
        &params.output_path,
        &params.project,
        params.use_translated,
        params.merge_dual,
        params.secondary_on_top,
        params.secondary_scale,
        params.secondary_alpha,
        params.line_char_limit,
    )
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

    // If using OpenAI / Custom LLM, pass the specialized subtitle prompt
    let raw_response = if settings.translation.active_provider == "OpenAI"
        || settings.translation.active_provider == "ChatGPT"
        || settings.translation.active_provider == "CustomLLM"
    {
        let llm = CustomLlmTranslator::new(
            settings.translation.openai_api_url.clone(),
            settings.translation.openai_api_key.clone(),
            settings.translation.openai_model.clone(),
            Some(sys_prompt),
        );
        use crate::translation::TranslationProvider;
        llm.translate(&numbered_input, &from_lang, &to_lang).await?
    } else if settings.translation.active_provider == "GrokWeb" {
        let custom_numbered_prompt = format!(
            "{}\n\nTranslate the following numbered lines into {}. Keep the exact same numbering format (1., 2., 3., etc.). Return ONLY the numbered translations, nothing else:\n\n{}",
            sys_prompt, to_lang, numbered_input
        );
        let port = if settings.translation.grok_port == 0 {
            9222
        } else {
            settings.translation.grok_port
        };
        let target_url = if settings.translation.grok_web_url.trim().is_empty() {
            "https://grok.com"
        } else {
            &settings.translation.grok_web_url
        };
        crate::translation::cdp_browser::CdpBrowserManager::send_prompt_and_wait(
            &settings.translation.grok_browser_type,
            &settings.translation.grok_chrome_path,
            port,
            target_url,
            &custom_numbered_prompt,
            180,
        )
        .await?
    } else {
        // Fallback or other providers
        TranslationManager::translate(
            &settings.translation,
            &numbered_input,
            &from_lang,
            &to_lang,
        )
        .await?
    };

    let (success, translations, error_message) =
        chunk_manager.parse_translation_response(&raw_response, expected_count);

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
) -> Result<String, String> {
    let out_file = if let Some(p) = output_path {
        p
    } else {
        let temp_dir = std::env::temp_dir();
        // Check codec if possible, default to srt
        let ext = if let Ok(tracks) = crate::subtitles::FfmpegExtractor::list_subtitle_tracks(&video_path) {
            tracks
                .iter()
                .find(|t| t.track_index == track_index)
                .map(|t| if t.codec_name.contains("ass") { "ass" } else { "srt" })
                .unwrap_or("srt")
        } else {
            "srt"
        };
        let file_name = format!("extracted_sub_{}_{}.{}", track_index, uuid::Uuid::new_v4(), ext);
        temp_dir.join(file_name).to_string_lossy().to_string()
    };

    crate::subtitles::FfmpegExtractor::extract_subtitles(&video_path, track_index, &out_file)?;
    Ok(out_file)
}
