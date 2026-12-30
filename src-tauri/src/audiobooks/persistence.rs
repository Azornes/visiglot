use std::collections::HashSet;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use base64::{Engine as _, engine::general_purpose};
use chrono::Utc;
use tempfile::NamedTempFile;

use crate::config::SettingsManager;

use super::models::{
    AudiobookCacheCleanupResult, AudiobookProject, AudiobookProjectSummary, AudiobookSeriesRoster,
};

const MAX_PROJECT_BYTES: u64 = 100 * 1024 * 1024;
const MAX_COVER_BYTES: u64 = 20 * 1024 * 1024;

pub(crate) fn audiobooks_root_dir(settings: &SettingsManager) -> Result<PathBuf, String> {
    let dir = settings.app_data_dir().join("audiobooks");
    fs::create_dir_all(&dir).map_err(|e| format!("Cannot create audiobooks dir: {e}"))?;
    Ok(dir)
}

pub(crate) fn audiobooks_projects_dir(settings: &SettingsManager) -> Result<PathBuf, String> {
    let dir = audiobooks_root_dir(settings)?.join("projects");
    fs::create_dir_all(&dir).map_err(|e| format!("Cannot create audiobooks projects dir: {e}"))?;
    Ok(dir)
}

pub(crate) fn audiobooks_series_dir(settings: &SettingsManager) -> Result<PathBuf, String> {
    let dir = audiobooks_root_dir(settings)?.join("series");
    fs::create_dir_all(&dir).map_err(|e| format!("Cannot create audiobooks series dir: {e}"))?;
    Ok(dir)
}

fn series_file_path(settings: &SettingsManager, series_id: &str) -> Result<PathBuf, String> {
    Ok(audiobooks_series_dir(settings)?.join(format!("{}.series.json", sanitize_id(series_id))))
}

pub(crate) fn list_series_rosters(
    settings: &SettingsManager,
) -> Result<Vec<AudiobookSeriesRoster>, String> {
    let dir = audiobooks_series_dir(settings)?;
    let mut items = Vec::new();
    let Ok(entries) = fs::read_dir(&dir) else {
        return Ok(items);
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if !name.ends_with(".series.json") {
            continue;
        }
        let Ok(bytes) = fs::read(&path) else {
            continue;
        };
        if let Ok(roster) = serde_json::from_slice::<AudiobookSeriesRoster>(&bytes) {
            items.push(roster);
        }
    }
    items.sort_by(|a, b| b.updated_at.cmp(&a.updated_at).then_with(|| a.name.cmp(&b.name)));
    Ok(items)
}

pub(crate) fn save_series_roster(
    settings: &SettingsManager,
    mut roster: AudiobookSeriesRoster,
) -> Result<AudiobookSeriesRoster, String> {
    let clean_name = roster.name.trim().to_string();
    if clean_name.is_empty() {
        return Err("Series name cannot be empty.".to_string());
    }
    let clean_id = if roster.id.trim().is_empty() {
        sanitize_id(&clean_name.to_ascii_lowercase().replace(' ', "_"))
    } else {
        sanitize_id(&roster.id)
    };
    roster.name = clean_name;
    roster.id = clean_id;
    roster.updated_at = Utc::now().to_rfc3339();
    let path = series_file_path(settings, &roster.id)?;
    write_json_atomic(&path, &roster)?;
    Ok(roster)
}

pub(crate) fn delete_series_roster(
    settings: &SettingsManager,
    series_id: &str,
) -> Result<(), String> {
    let path = series_file_path(settings, series_id)?;
    if path.is_file() {
        fs::remove_file(&path).map_err(|e| format!("Failed deleting series roster: {e}"))?;
    }
    Ok(())
}

pub(crate) fn audiobooks_covers_dir(settings: &SettingsManager) -> Result<PathBuf, String> {
    let dir = audiobooks_root_dir(settings)?.join("covers");
    fs::create_dir_all(&dir).map_err(|e| format!("Cannot create audiobooks covers dir: {e}"))?;
    Ok(dir)
}

pub(crate) fn audiobooks_audio_dir(
    settings: &SettingsManager,
    project_id: &str,
) -> Result<PathBuf, String> {
    let safe_id = sanitize_id(project_id);
    let dir = audiobooks_root_dir(settings)?
        .join("audio_cache")
        .join(safe_id);
    fs::create_dir_all(&dir).map_err(|e| format!("Cannot create audiobook audio cache: {e}"))?;
    Ok(dir)
}

pub(crate) fn sanitize_id(raw: &str) -> String {
    let cleaned: String = raw
        .trim()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
        .take(80)
        .collect();
    if cleaned.is_empty() {
        "default".to_string()
    } else {
        cleaned
    }
}

fn project_file_path(settings: &SettingsManager, project_id: &str) -> Result<PathBuf, String> {
    Ok(audiobooks_projects_dir(settings)?
        .join(format!("{}.audiobook.json", sanitize_id(project_id))))
}

fn write_json_atomic<T: serde::Serialize>(path: &Path, value: &T) -> Result<(), String> {
    let parent = path.parent().unwrap_or_else(|| Path::new("."));
    fs::create_dir_all(parent).map_err(|e| format!("Cannot create directory: {e}"))?;
    let payload = serde_json::to_vec_pretty(value)
        .map_err(|e| format!("Failed to serialize project: {e}"))?;
    let mut temp = NamedTempFile::new_in(parent)
        .map_err(|e| format!("Cannot create temporary project file: {e}"))?;
    temp.write_all(&payload)
        .map_err(|e| format!("Failed to write temporary project file: {e}"))?;
    temp.flush()
        .map_err(|e| format!("Failed to flush temporary project file: {e}"))?;
    temp.persist(path)
        .map_err(|e| format!("Failed to finalize project file: {}", e.error))?;
    Ok(())
}

pub(crate) fn summarize_project(project: &AudiobookProject) -> AudiobookProjectSummary {
    let mut segment_count = 0usize;
    let mut completed_segments = 0usize;
    let mut total_duration = 0.0_f32;

    for ch in &project.chapters {
        let mut chapter_completed = false;
        for seg in &ch.segments {
            segment_count += 1;
            if seg.status == "completed"
                && seg
                    .audio_file
                    .as_deref()
                    .is_some_and(|p| !p.trim().is_empty())
            {
                completed_segments += 1;
                chapter_completed = true;
                if ch.included {
                    total_duration += seg.audio_duration.unwrap_or(0.0);
                    total_duration += seg.pause_after_ms as f32 / 1000.0;
                }
            }
        }
        if ch.included && chapter_completed {
            total_duration += ch.pause_after_ms as f32 / 1000.0;
        }
    }

    AudiobookProjectSummary {
        id: project.id.clone(),
        title: if project.metadata.title.trim().is_empty() {
            "Untitled Audiobook".to_string()
        } else {
            project.metadata.title.trim().to_string()
        },
        author: project.metadata.author.trim().to_string(),
        source_format: project.source_format.clone(),
        chapter_count: project.chapters.len(),
        segment_count,
        completed_segments,
        total_duration_seconds: total_duration,
        cover_path: project.metadata.cover_path.clone(),
        updated_at: project.updated_at.clone(),
    }
}

pub(crate) fn save_project_to_library(
    settings: &SettingsManager,
    project: &mut AudiobookProject,
) -> Result<AudiobookProjectSummary, String> {
    if project.id.trim().is_empty() {
        return Err("Audiobook project ID cannot be empty".to_string());
    }
    project.updated_at = Utc::now().to_rfc3339();
    let path = project_file_path(settings, &project.id)?;
    write_json_atomic(&path, project)?;
    Ok(summarize_project(project))
}

pub(crate) fn load_project_from_path(path: &Path) -> Result<AudiobookProject, String> {
    if !path.is_file() {
        return Err(format!(
            "Audiobook project file not found: {}",
            path.display()
        ));
    }
    let meta = fs::metadata(path).map_err(|e| format!("Cannot inspect project file: {e}"))?;
    if meta.len() > MAX_PROJECT_BYTES {
        return Err("Audiobook project file exceeds maximum allowed size".to_string());
    }
    let bytes = fs::read(path).map_err(|e| format!("Cannot read audiobook project: {e}"))?;
    serde_json::from_slice(&bytes).map_err(|e| format!("Invalid audiobook project JSON: {e}"))
}

pub(crate) fn save_project_to_path(path: &Path, project: &AudiobookProject) -> Result<(), String> {
    write_json_atomic(path, project)
}

pub(crate) fn load_project_from_library(
    settings: &SettingsManager,
    project_id: &str,
) -> Result<AudiobookProject, String> {
    let path = project_file_path(settings, project_id)?;
    load_project_from_path(&path)
}

pub(crate) fn list_library_projects(
    settings: &SettingsManager,
) -> Result<Vec<AudiobookProjectSummary>, String> {
    let dir = audiobooks_projects_dir(settings)?;
    let mut summaries = Vec::new();
    let Ok(entries) = fs::read_dir(&dir) else {
        return Ok(summaries);
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
        if !name.ends_with(".audiobook.json") {
            continue;
        }
        match load_project_from_path(&path) {
            Ok(proj) => summaries.push(summarize_project(&proj)),
            Err(err) => {
                log::warn!(
                    "[Audiobooks] Skipping unreadable project {}: {err}",
                    path.display()
                );
            }
        }
    }
    summaries.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    Ok(summaries)
}

pub(crate) fn delete_library_project(
    settings: &SettingsManager,
    project_id: &str,
    delete_audio_cache: bool,
) -> Result<(), String> {
    let path = project_file_path(settings, project_id)?;
    if path.is_file() {
        fs::remove_file(&path).map_err(|e| format!("Cannot delete project file: {e}"))?;
    }
    if delete_audio_cache {
        let cache_dir = audiobooks_root_dir(settings)?
            .join("audio_cache")
            .join(sanitize_id(project_id));
        if cache_dir.is_dir() {
            let _ = fs::remove_dir_all(&cache_dir);
        }
    }
    Ok(())
}

fn detect_cover_image_format(bytes: &[u8]) -> Option<(&'static str, &'static str)> {
    if bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) {
        Some(("png", "image/png"))
    } else if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some(("jpg", "image/jpeg"))
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some(("webp", "image/webp"))
    } else {
        None
    }
}

pub(crate) fn save_cover_bytes(
    settings: &SettingsManager,
    project_id: &str,
    bytes: &[u8],
    ext: &str,
) -> Result<String, String> {
    if bytes.is_empty() || bytes.len() as u64 > MAX_COVER_BYTES {
        return Err("Cover image is empty or exceeds 20 MB limit".to_string());
    }
    let _declared_ext = match ext.to_ascii_lowercase().as_str() {
        "png" => "png",
        "webp" => "webp",
        "jpg" | "jpeg" => "jpg",
        _ => return Err("Unsupported cover image format. Use PNG, JPG, or WEBP.".to_string()),
    };
    let (detected_ext, _) = detect_cover_image_format(bytes).ok_or_else(|| {
        "Invalid or corrupted cover image data. Expected PNG, JPG, or WEBP.".to_string()
    })?;
    let dir = audiobooks_covers_dir(settings)?;
    let target = dir.join(format!("{}.{}", sanitize_id(project_id), detected_ext));
    fs::write(&target, bytes).map_err(|e| format!("Cannot save cover image: {e}"))?;
    Ok(target.to_string_lossy().to_string())
}

pub(crate) fn import_cover_file(
    settings: &SettingsManager,
    project_id: &str,
    source_path: &Path,
) -> Result<String, String> {
    if !source_path.is_file() {
        return Err(format!("Cover file not found: {}", source_path.display()));
    }
    let ext = source_path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("jpg");
    let bytes = fs::read(source_path).map_err(|e| format!("Cannot read cover image: {e}"))?;
    save_cover_bytes(settings, project_id, &bytes, ext)
}

pub(crate) fn read_cover_data_url(path: &Path) -> Result<String, String> {
    if !path.is_file() {
        return Err(format!("Cover image not found: {}", path.display()));
    }
    let meta = fs::metadata(path).map_err(|e| format!("Cannot inspect cover image: {e}"))?;
    if meta.len() > MAX_COVER_BYTES {
        return Err("Cover image exceeds 20 MB limit".to_string());
    }
    let bytes = fs::read(path).map_err(|e| format!("Cannot read cover image: {e}"))?;
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if !matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "webp") {
        return Err("Unsupported cover image format. Use PNG, JPG, or WEBP.".to_string());
    }
    let (_, mime) = detect_cover_image_format(&bytes).ok_or_else(|| {
        "Invalid or corrupted cover image data. Expected PNG, JPG, or WEBP.".to_string()
    })?;
    Ok(format!(
        "data:{mime};base64,{}",
        general_purpose::STANDARD.encode(&bytes)
    ))
}

pub(crate) fn cleanup_project_cache(
    settings: &SettingsManager,
    project: &AudiobookProject,
) -> Result<AudiobookCacheCleanupResult, String> {
    let dir = audiobooks_audio_dir(settings, &project.id)?;
    let mut keep: HashSet<PathBuf> = HashSet::new();
    for ch in &project.chapters {
        for seg in &ch.segments {
            if let Some(p) = seg.audio_file.as_deref()
                && !p.trim().is_empty()
            {
                keep.insert(fs::canonicalize(p).unwrap_or_else(|_| PathBuf::from(p)));
            }
            for take in &seg.takes {
                if !take.audio_file.trim().is_empty() {
                    keep.insert(
                        fs::canonicalize(&take.audio_file)
                            .unwrap_or_else(|_| PathBuf::from(&take.audio_file)),
                    );
                }
            }
        }
    }

    let mut deleted_count = 0usize;
    let mut freed_bytes = 0u64;
    let mut remaining_count = 0usize;

    let Ok(entries) = fs::read_dir(&dir) else {
        return Ok(AudiobookCacheCleanupResult {
            deleted_count,
            freed_bytes,
            remaining_count,
        });
    };

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let canon = fs::canonicalize(&path).unwrap_or_else(|_| path.clone());
        if keep.contains(&canon) {
            remaining_count += 1;
            continue;
        }
        let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
        if fs::remove_file(&path).is_ok() {
            deleted_count += 1;
            freed_bytes += size;
        } else {
            remaining_count += 1;
        }
    }

    Ok(AudiobookCacheCleanupResult {
        deleted_count,
        freed_bytes,
        remaining_count,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::audiobooks::models::{AudiobookChapter, AudiobookMetadata, AudiobookSegment};

    #[test]
    fn sanitize_id_strips_unsafe_characters() {
        assert_eq!(sanitize_id("../../etc/passwd"), "etcpasswd");
        assert_eq!(sanitize_id("book_123-abc"), "book_123-abc");
        assert_eq!(sanitize_id("   "), "default");
    }

    #[test]
    fn project_json_roundtrips_atomically() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("sample.audiobook.json");
        let project = AudiobookProject {
            schema_version: 1,
            id: "book-1".to_string(),
            source_file: None,
            source_format: "paste".to_string(),
            created_at: "2026-12-24T20:00:00Z".to_string(),
            updated_at: "2026-12-24T20:00:00Z".to_string(),
            metadata: AudiobookMetadata {
                title: "Test Book".to_string(),
                author: "Author".to_string(),
                ..Default::default()
            },
            default_pause_ms: 350,
            chapter_pause_ms: 1200,
            max_segment_chars: 500,
            normalize_polish_text: true,
            clean_text_for_speech: true,
            trim_audio_silence: false,
            remote_concurrency: 1,
            default_voice_profile_id: None,
            series_id: None,
            character_roster: Vec::new(),
            pronunciation_rules: Vec::new(),
            export_prefs: None,
            chapters: vec![AudiobookChapter {
                id: "ch-1".to_string(),
                title: "Chapter 1".to_string(),
                included: true,
                pause_after_ms: 1200,
                voice_profile_id: None,
                segments: vec![AudiobookSegment {
                    id: "seg-1".to_string(),
                    index: 0,
                    text: "Hello world.".to_string(),
                    spoken_text_override: None,
                    speaker: None,
                    voice_profile_id: None,
                    voice_name: None,
                    reference_audio_path: None,
                    reference_text: None,
                    style_prompt: None,
                    lora_path: None,
                    lora_scale: None,
                    pause_after_ms: 350,
                    audio_file: None,
                    audio_duration: None,
                    audio_quality: None,
                    audio_quality_issues: Vec::new(),
                    audio_peak_db: None,
                    audio_mean_db: None,
                    audio_silence_ratio: None,
                    audio_lufs: None,
                    audio_true_peak_db: None,
                    audio_snr_db: None,
                    audio_crest_db: None,
                    audio_clipping_ratio: None,
                    audio_hf_rolloff_ratio: None,
                audio_acoustic_score: None,
                    asr_verification_score: None,
                    speaker_similarity: None,
                    asr_transcribed_text: None,
                    status: "pending".to_string(),
                    error: None,
                    generation_fingerprint: None,
                    takes: Vec::new(),
                }],
            }],
        };

        save_project_to_path(&file, &project).unwrap();
        let loaded = load_project_from_path(&file).unwrap();
        assert_eq!(loaded.id, "book-1");
        assert_eq!(loaded.metadata.title, "Test Book");
        assert_eq!(loaded.chapters[0].segments[0].text, "Hello world.");
    }

    #[test]
    fn summarize_project_adds_chapter_pause_only_for_chapters_with_completed_audio() {
        let make_seg =
            |id: &str, status: &str, audio: Option<&str>, dur: Option<f32>| AudiobookSegment {
                id: id.to_string(),
                index: 0,
                text: "Line".to_string(),
                spoken_text_override: None,
                speaker: None,
                voice_profile_id: None,
                voice_name: None,
                reference_audio_path: None,
                reference_text: None,
                style_prompt: None,
                lora_path: None,
                lora_scale: None,
                pause_after_ms: 500,
                audio_file: audio.map(ToString::to_string),
                audio_duration: dur,
                audio_quality: None,
                audio_quality_issues: Vec::new(),
                audio_peak_db: None,
                audio_mean_db: None,
                audio_silence_ratio: None,
                audio_lufs: None,
                audio_true_peak_db: None,
                audio_snr_db: None,
                audio_crest_db: None,
                audio_clipping_ratio: None,
                audio_hf_rolloff_ratio: None,
                audio_acoustic_score: None,
                asr_verification_score: None,
                speaker_similarity: None,
                asr_transcribed_text: None,
                status: status.to_string(),
                error: None,
                generation_fingerprint: None,
                takes: Vec::new(),
            };
        let project = AudiobookProject {
            schema_version: 1,
            id: "book-dur".to_string(),
            source_file: None,
            source_format: "paste".to_string(),
            created_at: "2026-12-30T00:00:00Z".to_string(),
            updated_at: "2026-12-30T00:00:00Z".to_string(),
            metadata: AudiobookMetadata::default(),
            default_pause_ms: 500,
            chapter_pause_ms: 1000,
            max_segment_chars: 500,
            normalize_polish_text: true,
            clean_text_for_speech: true,
            trim_audio_silence: false,
            remote_concurrency: 1,
            default_voice_profile_id: None,
            series_id: None,
            character_roster: Vec::new(),
            pronunciation_rules: Vec::new(),
            export_prefs: None,
            chapters: vec![
                AudiobookChapter {
                    id: "ch-1".to_string(),
                    title: "Ch 1".to_string(),
                    included: true,
                    pause_after_ms: 1000,
                    voice_profile_id: None,
                    segments: vec![make_seg("s1", "completed", Some("a.wav"), Some(2.0))],
                },
                AudiobookChapter {
                    id: "ch-2".to_string(),
                    title: "Ch 2".to_string(),
                    included: true,
                    pause_after_ms: 5000,
                    voice_profile_id: None,
                    segments: vec![make_seg("s2", "pending", None, None)],
                },
            ],
        };

        let summary = summarize_project(&project);
        assert_eq!(summary.completed_segments, 1);
        assert!(
            (summary.total_duration_seconds - 3.5).abs() < 0.001,
            "Expected 3.5s (excluding unstarted ch-2 pause), got {}",
            summary.total_duration_seconds
        );
    }

    #[test]
    fn detect_and_read_cover_rejects_corrupt_or_non_image_files() {
        assert_eq!(
            detect_cover_image_format(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 0]),
            Some(("png", "image/png"))
        );
        assert_eq!(
            detect_cover_image_format(&[0xFF, 0xD8, 0xFF, 0xE0]),
            Some(("jpg", "image/jpeg"))
        );
        assert_eq!(
            detect_cover_image_format(b"RIFF\x10\x00\x00\x00WEBP"),
            Some(("webp", "image/webp"))
        );
        assert_eq!(detect_cover_image_format(b"not an image"), None);

        let dir = tempfile::tempdir().expect("temp dir");
        let fake_png = dir.path().join("fake.png");
        std::fs::write(&fake_png, b"secret-not-png").unwrap();
        assert!(read_cover_data_url(&fake_png).is_err());

        let txt_file = dir.path().join("secret.txt");
        std::fs::write(&txt_file, b"secret-text").unwrap();
        assert!(read_cover_data_url(&txt_file).is_err());
    }

    #[test]
    fn series_roster_persists_lists_and_deletes_cleanly() {
        let dir = tempfile::tempdir().expect("temp dir");
        let sm = SettingsManager::new(dir.path().to_path_buf());
        let saved = save_series_roster(
            &sm,
            AudiobookSeriesRoster {
                id: String::new(),
                name: "Chronicles Vol".to_string(),
                description: "Shared cast".to_string(),
                updated_at: String::new(),
                characters: vec![crate::audiobooks::models::AudiobookCharacterEntry {
                    id: "c1".to_string(),
                    name: "Jan".to_string(),
                    aliases: vec!["Kapitan".to_string()],
                    voice_profile_id: Some("vp-jan".to_string()),
                    description: "Protagonist".to_string(),
                    default_style_prompt: Some("calm".to_string()),
                }],
            },
        )
        .expect("save series");
        assert_eq!(saved.id, "chronicles_vol");
        let list = list_series_rosters(&sm).expect("list series");
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].characters[0].name, "Jan");
        delete_series_roster(&sm, &saved.id).expect("delete series");
        assert!(list_series_rosters(&sm).expect("list after delete").is_empty());
    }
}
