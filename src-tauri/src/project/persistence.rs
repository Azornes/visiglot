use std::io::Write;
use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::Value;
use tempfile::NamedTempFile;

use crate::subtitles::models::{
    DubbingProjectAsset, DubbingProjectAssetReport, DubbingProjectDocument, normalize_subtitle_ids,
};

pub(crate) const DUB_PROJECT_SCHEMA_VERSION: u32 = 2;
pub(crate) const DUB_PROJECT_MAX_BYTES: u64 = 50 * 1024 * 1024;

pub(crate) const PROJECT_ASSET_SETTING_KEYS: &[&str] = &[
    "dotsPromptAudioPath",
    "fishPromptAudioPath",
    "voxcpmReferenceAudioPath",
    "voxcpmPromptAudioPath",
    "audiocppReferenceAudioPath",
    "referenceAudioPath",
    "reference_audio_path",
];

const FORBIDDEN_SECRET_KEYS: &[&str] = &[
    "apiKey",
    "api_key",
    "geminiApiKey",
    "gemini_api_key",
    "openaiApiKey",
    "openai_api_key",
    "deeplApiKey",
    "deepl_api_key",
    "groqApiKey",
    "groq_api_key",
    "elevenlabsApiKey",
    "elevenlabs_api_key",
    "baiduApiKey",
    "baidu_api_key",
    "baiduSecretKey",
    "baidu_secret_key",
    "naverClientSecret",
    "naver_client_secret",
    "secretKey",
    "secret_key",
    "clientSecret",
    "client_secret",
    "anthropicApiKey",
    "anthropic_api_key",
    "openrouterApiKey",
    "openrouter_api_key",
    "mistralApiKey",
    "mistral_api_key",
    "xaiApiKey",
    "xai_api_key",
    "nvidiaApiKey",
    "nvidia_api_key",
    "hfToken",
    "hf_token",
    "accessToken",
    "access_token",
    "bearerToken",
    "bearer_token",
];

fn map_optional_path<F>(value: &mut Option<String>, transform: F)
where
    F: Fn(&str) -> String + Copy,
{
    if let Some(path) = value.as_deref()
        && !path.trim().is_empty()
    {
        *value = Some(transform(path));
    }
}

fn map_json_path<F>(value: &mut Value, transform: F)
where
    F: Fn(&str) -> String + Copy,
{
    if let Value::String(path) = value
        && !path.trim().is_empty()
    {
        *value = Value::String(transform(path));
    }
}

fn transform_project_asset_paths<F>(document: &mut DubbingProjectDocument, transform: F)
where
    F: Fn(&str) -> String + Copy,
{
    if !document.project.source_file.trim().is_empty() {
        document.project.source_file = transform(&document.project.source_file);
    }
    map_optional_path(&mut document.project.origin_video_file, transform);
    for entry in &mut document.project.entries {
        map_optional_path(&mut entry.audio_file, transform);
        map_optional_path(&mut entry.batch_audio_file, transform);
        map_optional_path(&mut entry.reference_audio_path, transform);
    }

    if let Some(history) = document.audio_take_history.as_mut() {
        for takes in history.values_mut() {
            for take in takes {
                if !take.audio_file.trim().is_empty() {
                    take.audio_file = transform(&take.audio_file);
                }
            }
        }
    }

    if let Some(settings) = document.settings.as_object_mut() {
        for key in PROJECT_ASSET_SETTING_KEYS {
            if let Some(value) = settings.get_mut(*key) {
                map_json_path(value, transform);
            }
        }
    }

    if let Some(profiles) = document.voice_profiles.as_array_mut() {
        for profile in profiles {
            for key in ["samplePath", "sample_path"] {
                if let Some(sample_path) = profile.get_mut(key) {
                    map_json_path(sample_path, transform);
                }
            }
        }
    }

    if let Some(profiles) = document.model_profiles.as_array_mut() {
        for profile in profiles {
            if let Some(settings) = profile.get_mut("settings").and_then(Value::as_object_mut) {
                for key in PROJECT_ASSET_SETTING_KEYS {
                    if let Some(prompt_path) = settings.get_mut(*key) {
                        map_json_path(prompt_path, transform);
                    }
                }
            }
        }
    }
}

fn portable_asset_path(path: &str, project_directory: &Path) -> String {
    let source = Path::new(path.trim());
    if !source.is_absolute() {
        return path.trim().replace('\\', "/");
    }
    pathdiff::diff_paths(source, project_directory)
        .map(|relative| relative.to_string_lossy().replace('\\', "/"))
        .unwrap_or_else(|| path.trim().replace('\\', "/"))
}

fn resolved_asset_path(path: &str, project_directory: &Path) -> String {
    let source = Path::new(path.trim());
    let resolved = if source.is_absolute() {
        source.to_path_buf()
    } else {
        project_directory.join(source)
    };
    let separator = std::path::MAIN_SEPARATOR.to_string();
    resolved.to_string_lossy().replace(['/', '\\'], &separator)
}

pub(crate) fn document_for_storage(
    document: &DubbingProjectDocument,
    path: &Path,
) -> DubbingProjectDocument {
    let mut document = document.clone();
    normalize_subtitle_ids(&mut document.project.entries);
    redact_secret_fields(&mut document.settings);
    redact_secret_fields(&mut document.model_profiles);
    redact_secret_fields(&mut document.voice_profiles);
    let project_directory = path
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    transform_project_asset_paths(&mut document, |value| {
        portable_asset_path(value, project_directory)
    });
    document
}

fn document_for_runtime(
    mut document: DubbingProjectDocument,
    path: &Path,
) -> DubbingProjectDocument {
    normalize_subtitle_ids(&mut document.project.entries);
    let project_directory = path
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    transform_project_asset_paths(&mut document, |value| {
        resolved_asset_path(value, project_directory)
    });
    document
}

pub(crate) fn redact_secret_fields(value: &mut Value) {
    match value {
        Value::Object(map) => {
            for key in FORBIDDEN_SECRET_KEYS {
                map.remove(*key);
            }
            for child in map.values_mut() {
                redact_secret_fields(child);
            }
        }
        Value::Array(items) => {
            for item in items {
                redact_secret_fields(item);
            }
        }
        _ => {}
    }
}

pub(crate) fn contains_non_empty_secret_key(value: &Value) -> Option<&'static str> {
    match value {
        Value::Object(map) => {
            for key in FORBIDDEN_SECRET_KEYS {
                if let Some(secret) = map.get(*key).and_then(Value::as_str)
                    && !secret.trim().is_empty()
                {
                    return Some(*key);
                }
            }
            for child in map.values() {
                if let Some(found) = contains_non_empty_secret_key(child) {
                    return Some(found);
                }
            }
            None
        }
        Value::Array(items) => items.iter().find_map(contains_non_empty_secret_key),
        _ => None,
    }
}

pub(crate) fn backup_path(path: &Path) -> PathBuf {
    let mut value = path.as_os_str().to_os_string();
    value.push(".bak");
    PathBuf::from(value)
}

pub(crate) fn write_json_atomically_with_backup<T: Serialize>(
    path: &Path,
    value: &T,
) -> Result<(), String> {
    let json = serde_json::to_string_pretty(value).map_err(|e| e.to_string())?;
    write_bytes_atomically_with_backup(path, json.as_bytes())
}

fn write_bytes_atomically_with_backup(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = path
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;

    let mut temporary = NamedTempFile::new_in(parent).map_err(|error| {
        format!(
            "Could not create a temporary project file beside '{}': {error}",
            path.display()
        )
    })?;
    temporary
        .write_all(bytes)
        .and_then(|_| temporary.flush())
        .and_then(|_| temporary.as_file().sync_all())
        .map_err(|error| {
            format!(
                "Could not flush temporary project file beside '{}': {error}",
                path.display()
            )
        })?;

    let backup = backup_path(path);
    let had_existing_file = path.is_file();
    if had_existing_file {
        std::fs::copy(path, &backup).map_err(|error| {
            format!(
                "Could not create project backup '{}': {error}",
                backup.display()
            )
        })?;
    }

    let temporary_path = temporary.into_temp_path();
    if let Err(error) = crate::runtime_utils::replace_file_atomically(&temporary_path, path) {
        #[cfg(windows)]
        if had_existing_file {
            let _ = std::fs::copy(&backup, path);
        }
        return Err(format!(
            "Could not commit project file '{}': {error}",
            path.display()
        ));
    }

    Ok(())
}

fn read_file_with_limit(path: &Path, max_bytes: u64) -> Result<Vec<u8>, String> {
    let metadata = std::fs::metadata(path).map_err(|error| error.to_string())?;
    if metadata.len() > max_bytes {
        return Err(format!(
            "Project file is too large to open safely: {}",
            path.display()
        ));
    }
    std::fs::read(path).map_err(|error| error.to_string())
}

pub(crate) fn read_json_with_backup<T, F>(
    path: &Path,
    max_bytes: u64,
    parse: F,
) -> Result<T, String>
where
    F: Fn(&[u8], &Path) -> Result<T, String>,
{
    let backup = backup_path(path);
    let mut errors = Vec::new();
    for candidate in [path.to_path_buf(), backup.clone()] {
        match read_file_with_limit(&candidate, max_bytes)
            .and_then(|bytes| parse(&bytes, &candidate))
        {
            Ok(value) => {
                if candidate == backup {
                    log::warn!(
                        "Primary project file '{}' could not be loaded; restored its backup",
                        path.display()
                    );
                }
                return Ok(value);
            }
            Err(error) => errors.push(format!("{}: {error}", candidate.display())),
        }
    }

    Err(errors.join("; "))
}

pub(crate) fn load_dubbing_project_from_path(
    path: &Path,
) -> Result<DubbingProjectDocument, String> {
    read_json_with_backup(path, DUB_PROJECT_MAX_BYTES, |bytes, candidate| {
        serde_json::from_slice::<DubbingProjectDocument>(bytes)
            .map_err(|error| error.to_string())
            .map(|document| document_for_runtime(document, candidate))
            .and_then(|document| validate_dubbing_project(&document).map(|()| document))
    })
}

pub(crate) fn validate_dubbing_project(document: &DubbingProjectDocument) -> Result<(), String> {
    if document.schema_version != DUB_PROJECT_SCHEMA_VERSION {
        return Err(format!(
            "Unsupported project schema version: {}",
            document.schema_version
        ));
    }
    if document.app != "Visiglot" && document.app != "SubtitlesToDubbing" {
        return Err("This project file belongs to a different application".to_string());
    }
    if document.project.source_file.trim().is_empty() && document.project.entries.is_empty() {
        return Err("Project must have a source file or subtitle entries".to_string());
    }
    if !document.settings.is_null() && !document.settings.is_object() {
        return Err("Project settings must be a JSON object".to_string());
    }
    if let Some(secret_key) = contains_non_empty_secret_key(&document.settings)
        .or_else(|| contains_non_empty_secret_key(&document.model_profiles))
        .or_else(|| contains_non_empty_secret_key(&document.voice_profiles))
    {
        return Err(format!(
            "Project files must not contain an API key ({secret_key})"
        ));
    }
    if !document.model_profiles.is_null() && !document.model_profiles.is_array() {
        return Err("Model profiles must be a JSON array".to_string());
    }
    if !document.voice_profiles.is_null() && !document.voice_profiles.is_array() {
        return Err("Voice profiles must be a JSON array".to_string());
    }
    Ok(())
}

struct ProjectAssetSpec<'a> {
    kind: &'a str,
    label: String,
    path: Option<&'a str>,
    required: bool,
    row: Option<usize>,
    profile_id: Option<String>,
    setting_key: Option<String>,
}

fn push_project_asset(assets: &mut Vec<DubbingProjectAsset>, spec: ProjectAssetSpec<'_>) {
    let Some(path) = spec.path.map(str::trim).filter(|path| !path.is_empty()) else {
        return;
    };
    assets.push(DubbingProjectAsset {
        kind: spec.kind.to_string(),
        label: spec.label,
        path: path.to_string(),
        exists: Path::new(path).is_file(),
        required: spec.required,
        row: spec.row,
        profile_id: spec.profile_id,
        setting_key: spec.setting_key,
    });
}

pub(crate) fn build_dubbing_asset_report(
    document: &DubbingProjectDocument,
) -> Result<DubbingProjectAssetReport, String> {
    validate_dubbing_project(document)?;
    let mut assets = Vec::new();
    push_project_asset(
        &mut assets,
        ProjectAssetSpec {
            kind: "subtitle-source",
            label: "Subtitle source".to_string(),
            path: Some(document.project.source_file.as_str()),
            required: false,
            row: None,
            profile_id: None,
            setting_key: None,
        },
    );
    push_project_asset(
        &mut assets,
        ProjectAssetSpec {
            kind: "origin-video",
            label: "Source video".to_string(),
            path: document.project.origin_video_file.as_deref(),
            required: false,
            row: None,
            profile_id: None,
            setting_key: None,
        },
    );

    for (row, entry) in document.project.entries.iter().enumerate() {
        push_project_asset(
            &mut assets,
            ProjectAssetSpec {
                kind: "audio",
                label: format!("Subtitle row {} audio", row + 1),
                path: entry.audio_file.as_deref(),
                required: true,
                row: Some(row),
                profile_id: None,
                setting_key: None,
            },
        );
        push_project_asset(
            &mut assets,
            ProjectAssetSpec {
                kind: "batch-audio",
                label: format!("Subtitle row {} batch source", row + 1),
                path: entry.batch_audio_file.as_deref(),
                required: false,
                row: Some(row),
                profile_id: None,
                setting_key: None,
            },
        );
        push_project_asset(
            &mut assets,
            ProjectAssetSpec {
                kind: "row-reference-audio",
                label: format!("Subtitle row {} reference audio", row + 1),
                path: entry.reference_audio_path.as_deref(),
                required: false,
                row: Some(row),
                profile_id: None,
                setting_key: None,
            },
        );
    }

    if let Some(settings) = document.settings.as_object() {
        for key in PROJECT_ASSET_SETTING_KEYS {
            push_project_asset(
                &mut assets,
                ProjectAssetSpec {
                    kind: "setting-audio",
                    label: format!("Setting {key}"),
                    path: settings.get(*key).and_then(Value::as_str),
                    required: false,
                    row: None,
                    profile_id: None,
                    setting_key: Some((*key).to_string()),
                },
            );
        }
    }

    if let Some(profiles) = document.voice_profiles.as_array() {
        for profile in profiles {
            let profile_id = profile
                .get("id")
                .and_then(Value::as_str)
                .map(ToOwned::to_owned);
            let sample = profile
                .get("samplePath")
                .or_else(|| profile.get("sample_path"))
                .and_then(Value::as_str);
            push_project_asset(
                &mut assets,
                ProjectAssetSpec {
                    kind: "voice-sample",
                    label: format!(
                        "Voice profile {} sample",
                        profile
                            .get("name")
                            .and_then(Value::as_str)
                            .unwrap_or("unnamed")
                    ),
                    path: sample,
                    required: false,
                    row: None,
                    profile_id,
                    setting_key: None,
                },
            );
        }
    }

    let missing_count = assets.iter().filter(|asset| !asset.exists).count();
    let present_count = assets.len() - missing_count;
    Ok(DubbingProjectAssetReport {
        assets,
        present_count,
        missing_count,
    })
}

pub(crate) fn save_dubbing_project_to_path(
    path: &Path,
    document: &DubbingProjectDocument,
) -> Result<(), String> {
    let mut sanitized = document.clone();
    redact_secret_fields(&mut sanitized.settings);
    redact_secret_fields(&mut sanitized.model_profiles);
    redact_secret_fields(&mut sanitized.voice_profiles);
    validate_dubbing_project(&sanitized)?;
    let portable = document_for_storage(&sanitized, path);
    write_json_atomically_with_backup(path, &portable)?;
    log::info!("Saved dubbing project file: {}", path.display());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::subtitles::models::{SubtitleEntry, SubtitleProject};

    #[test]
    fn rejects_non_empty_api_keys_and_redacts_on_save() {
        let mut doc = DubbingProjectDocument {
            schema_version: DUB_PROJECT_SCHEMA_VERSION,
            app: "Visiglot".to_string(),
            saved_at: "2026-11-28T00:00:00Z".to_string(),
            project: SubtitleProject::new(
                "demo.srt".to_string(),
                "srt".to_string(),
                vec![SubtitleEntry::new(
                    1,
                    "00:00:01,000".into(),
                    "00:00:02,000".into(),
                    1000,
                    2000,
                    "Hi".into(),
                )],
            ),
            settings: serde_json::json!({ "geminiApiKey": "secret-key-123" }),
            model_profiles: serde_json::json!([]),
            voice_profiles: serde_json::json!([]),
            audio_take_history: None,
            recast_snapshots: None,
        };
        assert!(validate_dubbing_project(&doc).is_err());

        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("project.stdproj");
        save_dubbing_project_to_path(&file, &doc).expect("save should redact key");
        let loaded = load_dubbing_project_from_path(&file).expect("load sanitized project");
        assert!(loaded.settings.get("geminiApiKey").is_none());

        doc.model_profiles = serde_json::json!([
            { "id": "mp-1", "name": "Profile", "settings": { "baiduSecretKey": "bsec", "xaiApiKey": "xsec", "voice": "Puck" } }
        ]);
        doc.settings = serde_json::json!({
            "baidu_secret_key": "bs",
            "naverClientSecret": "ns",
            "hfToken": "hf_abc",
            "access_token": "tok",
            "voice": "Kore"
        });
        assert!(validate_dubbing_project(&doc).is_err());
        let file2 = dir.path().join("project_profiles.stdproj");
        save_dubbing_project_to_path(&file2, &doc).expect("save should redact nested secrets");
        let loaded2 = load_dubbing_project_from_path(&file2).expect("load sanitized nested");
        assert!(loaded2.settings.get("baidu_secret_key").is_none());
        assert!(loaded2.settings.get("naverClientSecret").is_none());
        assert!(loaded2.settings.get("hfToken").is_none());
        assert!(loaded2.settings.get("access_token").is_none());
        assert_eq!(loaded2.settings["voice"], "Kore");
        assert!(
            loaded2.model_profiles[0]["settings"]
                .get("baiduSecretKey")
                .is_none()
        );
        assert!(
            loaded2.model_profiles[0]["settings"]
                .get("xaiApiKey")
                .is_none()
        );
        assert_eq!(loaded2.model_profiles[0]["settings"]["voice"], "Puck");

        doc.model_profiles = serde_json::json!([]);
        doc.settings = serde_json::json!({ "voice": "Kore" });
        assert!(validate_dubbing_project(&doc).is_ok());
    }

    #[test]
    fn writes_atomically_and_recovers_from_backup() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("recover.json");
        write_json_atomically_with_backup(&path, &serde_json::json!({"v": 1})).unwrap();
        write_json_atomically_with_backup(&path, &serde_json::json!({"v": 2})).unwrap();
        std::fs::write(&path, b"{corrupt").unwrap();
        let val: Value = read_json_with_backup(&path, 1024, |bytes, _| {
            serde_json::from_slice(bytes).map_err(|e| e.to_string())
        })
        .unwrap();
        assert_eq!(val["v"], 1);
    }
}
