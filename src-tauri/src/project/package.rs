use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::commands::model_commands::integrity::sha256_bytes;
use crate::project::persistence::{
    PROJECT_ASSET_SETTING_KEYS, redact_secret_fields, validate_dubbing_project,
};
use crate::runtime_utils::unix_timestamp;
use crate::subtitles::models::{
    DubbingPackageFile, DubbingPackageImport, DubbingProjectDocument, DubbingProjectPackage,
    normalize_subtitle_ids,
};

const PROJECT_PACKAGE_SCHEMA_VERSION: u32 = 1;
const PROJECT_PACKAGE_MAX_BYTES: u64 = 512 * 1024 * 1024;
const PROJECT_PACKAGE_MAX_MANIFEST_BYTES: u64 = 50 * 1024 * 1024;
const PROJECT_PACKAGE_MAX_EMBEDDED_BYTES: u64 = 384 * 1024 * 1024;

fn read_zip_entry_bounded<R: Read>(
    reader: R,
    max_bytes: u64,
    label: &str,
) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    let limit = max_bytes
        .checked_add(1)
        .ok_or_else(|| format!("{label} limit overflowed"))?;
    reader
        .take(limit)
        .read_to_end(&mut bytes)
        .map_err(|error| error.to_string())?;
    if bytes.len() as u64 > max_bytes {
        return Err(format!("{label} exceeds the safety size limit"));
    }
    Ok(bytes)
}

struct EmbeddedPackageFile {
    manifest: DubbingPackageFile,
    bytes: Vec<u8>,
}

fn is_safe_package_component(value: &str) -> bool {
    !value.is_empty()
        && value != "."
        && value != ".."
        && value.chars().all(|character| {
            character.is_ascii_alphanumeric() || matches!(character, '.' | '_' | '-')
        })
}

fn package_extension(source_path: &str, fallback: &str) -> String {
    Path::new(source_path.trim())
        .extension()
        .and_then(|extension| extension.to_str())
        .filter(|extension| is_safe_package_component(extension))
        .unwrap_or(fallback)
        .to_string()
}

fn sanitize_package_reference(reference: &str) -> String {
    let sanitized: String = reference
        .chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() || matches!(character, '.' | '_' | '-') {
                character
            } else {
                '_'
            }
        })
        .collect();
    if sanitized.is_empty() {
        "reference".to_string()
    } else {
        sanitized
    }
}

fn read_embedded_package_file(
    source_path: &str,
    item_index: Option<usize>,
    kind: &str,
    reference: Option<String>,
    relative_path: String,
    total_bytes: &mut u64,
) -> Result<EmbeddedPackageFile, String> {
    let source_path = source_path.trim();
    if source_path.is_empty() {
        return Err(format!("Cannot package empty path for {kind}"));
    }
    let metadata = std::fs::metadata(source_path)
        .map_err(|error| format!("Cannot package {kind} file '{source_path}': {error}"))?;
    if !metadata.is_file() {
        return Err(format!(
            "Cannot package {kind} path because it is not a file: {source_path}"
        ));
    }
    if metadata.len() > PROJECT_PACKAGE_MAX_EMBEDDED_BYTES {
        return Err(format!(
            "The {kind} file is too large to add to a project package"
        ));
    }
    let bytes = std::fs::read(source_path).map_err(|error| {
        format!("Cannot read {kind} file '{source_path}' for packaging: {error}")
    })?;
    *total_bytes = total_bytes
        .checked_add(bytes.len() as u64)
        .ok_or_else(|| "Project package embedded size overflowed".to_string())?;
    if *total_bytes > PROJECT_PACKAGE_MAX_EMBEDDED_BYTES {
        return Err(
            "The embedded project package files exceed the 384 MB safety limit".to_string(),
        );
    }
    Ok(EmbeddedPackageFile {
        manifest: DubbingPackageFile {
            item_index,
            kind: kind.to_string(),
            path: relative_path,
            reference,
            size_bytes: bytes.len() as u64,
            sha256: sha256_bytes(&bytes),
        },
        bytes,
    })
}

fn package_audio_path(item_index: usize, kind: &str, source_path: &str) -> String {
    format!(
        "audio/{item_index:04}_{kind}.{}",
        package_extension(source_path, "bin")
    )
}

fn package_source_path(source_path: &str) -> String {
    format!("source/subtitles.{}", package_extension(source_path, "txt"))
}

fn package_reference_path(kind: &str, reference: &str, source_path: &str) -> String {
    format!(
        "references/{}_{}.{}",
        sanitize_package_reference(reference),
        kind,
        package_extension(source_path, "bin")
    )
}

fn package_take_audio_path(row_id: &str, take_index: usize, source_path: &str) -> String {
    format!(
        "audio/take_{}_{take_index}.{}",
        sanitize_package_reference(row_id),
        package_extension(source_path, "bin")
    )
}

fn package_extraction_directory(package_path: &Path) -> PathBuf {
    let stem = package_path
        .file_stem()
        .and_then(|value| value.to_str())
        .filter(|value| is_safe_package_component(value))
        .unwrap_or("project");
    package_path
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."))
        .join(format!("{stem}_audio"))
}

fn validate_package_relative_path(path: &str, expected_folder: &str) -> Result<String, String> {
    let mut components = path.split('/');
    let folder = components.next().unwrap_or_default();
    let file_name = components.next().unwrap_or_default();
    if folder != expected_folder
        || components.next().is_some()
        || !is_safe_package_component(file_name)
    {
        return Err(format!("Invalid project package path: {path}"));
    }
    Ok(file_name.to_string())
}

fn package_folder_for_kind(kind: &str) -> Option<&'static str> {
    match kind {
        "audio" | "batchAudio" | "takeAudio" => Some("audio"),
        "source" => Some("source"),
        "rowReferenceAudio"
        | "voiceSample"
        | "promptAudio"
        | "settingAudio"
        | "modelProfilePromptAudio"
        | "modelProfileSettingAudio" => Some("references"),
        _ => None,
    }
}

fn package_reference_path_value(value: &serde_json::Value, key: &str) -> Option<String> {
    value
        .get(key)
        .and_then(serde_json::Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToOwned::to_owned)
}

fn package_profile_reference(profile: &serde_json::Value) -> Result<String, String> {
    profile
        .get("id")
        .and_then(serde_json::Value::as_str)
        .filter(|value| !value.trim().is_empty())
        .map(ToOwned::to_owned)
        .ok_or_else(|| "Project profile is missing an id".to_string())
}

fn find_project_package_profile_mut<'a>(
    profiles_value: &'a mut serde_json::Value,
    profile_label: &str,
    reference: &str,
) -> Result<&'a mut serde_json::Value, String> {
    let profiles = profiles_value
        .as_array_mut()
        .ok_or_else(|| format!("{profile_label} profiles must be a JSON array"))?;
    let profile = profiles
        .iter_mut()
        .find(|profile| profile.get("id").and_then(serde_json::Value::as_str) == Some(reference));
    profile.ok_or_else(|| format!("{profile_label} profile reference not found: {reference}"))
}

fn push_package_file(
    files: &mut Vec<EmbeddedPackageFile>,
    total_bytes: &mut u64,
    source_path: &str,
    item_index: Option<usize>,
    kind: &str,
    reference: Option<String>,
    relative_path: String,
) -> Result<(), String> {
    files.push(read_embedded_package_file(
        source_path,
        item_index,
        kind,
        reference,
        relative_path,
        total_bytes,
    )?);
    Ok(())
}

pub(crate) fn export_dubbing_package_to_path(
    path: &str,
    mut document: DubbingProjectDocument,
) -> Result<(), String> {
    normalize_subtitle_ids(&mut document.project.entries);
    redact_secret_fields(&mut document.settings);
    redact_secret_fields(&mut document.model_profiles);
    redact_secret_fields(&mut document.voice_profiles);
    validate_dubbing_project(&document)?;

    let mut embedded_files = Vec::new();
    let mut total_bytes: u64 = 0;

    for (item_index, entry) in document.project.entries.iter().enumerate() {
        if let Some(audio_path) = entry.audio_file.as_deref().filter(|p| !p.trim().is_empty()) {
            push_package_file(
                &mut embedded_files,
                &mut total_bytes,
                audio_path,
                Some(item_index),
                "audio",
                None,
                package_audio_path(item_index, "audio", audio_path),
            )?;
        }
        if let Some(batch_path) = entry
            .batch_audio_file
            .as_deref()
            .filter(|p| !p.trim().is_empty())
        {
            push_package_file(
                &mut embedded_files,
                &mut total_bytes,
                batch_path,
                Some(item_index),
                "batchAudio",
                None,
                package_audio_path(item_index, "batch", batch_path),
            )?;
        }
        if let Some(ref_path) = entry
            .reference_audio_path
            .as_deref()
            .filter(|p| !p.trim().is_empty() && Path::new(p.trim()).is_file())
        {
            push_package_file(
                &mut embedded_files,
                &mut total_bytes,
                ref_path,
                Some(item_index),
                "rowReferenceAudio",
                None,
                package_reference_path("row-ref", &entry.id, ref_path),
            )?;
        }
    }

    let source_path = document.project.source_file.trim();
    if !source_path.is_empty() && Path::new(source_path).is_file() {
        push_package_file(
            &mut embedded_files,
            &mut total_bytes,
            source_path,
            None,
            "source",
            None,
            package_source_path(source_path),
        )?;
    }

    for key in PROJECT_ASSET_SETTING_KEYS {
        if let Some(prompt_path) = package_reference_path_value(&document.settings, key) {
            if !Path::new(&prompt_path).is_file() {
                continue;
            }
            if *key == "dotsPromptAudioPath" {
                push_package_file(
                    &mut embedded_files,
                    &mut total_bytes,
                    &prompt_path,
                    None,
                    "promptAudio",
                    Some("active".to_string()),
                    package_reference_path("dots-prompt", "active", &prompt_path),
                )?;
            } else {
                push_package_file(
                    &mut embedded_files,
                    &mut total_bytes,
                    &prompt_path,
                    None,
                    "settingAudio",
                    Some((*key).to_string()),
                    package_reference_path(key, "active", &prompt_path),
                )?;
            }
        }
    }

    if let Some(profiles) = document.voice_profiles.as_array() {
        for profile in profiles {
            let sample = package_reference_path_value(profile, "samplePath")
                .or_else(|| package_reference_path_value(profile, "sample_path"));
            if let Some(sample_path) = sample {
                if !Path::new(&sample_path).is_file() {
                    continue;
                }
                let reference = package_profile_reference(profile)?;
                push_package_file(
                    &mut embedded_files,
                    &mut total_bytes,
                    &sample_path,
                    None,
                    "voiceSample",
                    Some(reference.clone()),
                    package_reference_path("voice-sample", &reference, &sample_path),
                )?;
            }
        }
    }

    if let Some(profiles) = document.model_profiles.as_array() {
        for profile in profiles {
            let Some(settings) = profile.get("settings") else {
                continue;
            };
            let mut profile_reference: Option<String> = None;
            for key in PROJECT_ASSET_SETTING_KEYS {
                if let Some(prompt_path) = package_reference_path_value(settings, key) {
                    if !Path::new(&prompt_path).is_file() {
                        continue;
                    }
                    let reference = match &profile_reference {
                        Some(existing) => existing.clone(),
                        None => {
                            let resolved = package_profile_reference(profile)?;
                            profile_reference = Some(resolved.clone());
                            resolved
                        }
                    };
                    if *key == "dotsPromptAudioPath" {
                        push_package_file(
                            &mut embedded_files,
                            &mut total_bytes,
                            &prompt_path,
                            None,
                            "modelProfilePromptAudio",
                            Some(reference.clone()),
                            package_reference_path("model-prompt", &reference, &prompt_path),
                        )?;
                    } else {
                        push_package_file(
                            &mut embedded_files,
                            &mut total_bytes,
                            &prompt_path,
                            None,
                            "modelProfileSettingAudio",
                            Some(format!("{reference}::{key}")),
                            package_reference_path(key, &reference, &prompt_path),
                        )?;
                    }
                }
            }
        }
    }

    if let Some(take_history) = document.audio_take_history.as_ref() {
        let mut row_ids: Vec<&String> = take_history.keys().collect();
        row_ids.sort();
        for row_id in row_ids {
            let Some(takes) = take_history.get(row_id) else {
                continue;
            };
            for (take_idx, take) in takes.iter().enumerate() {
                let take_path = take.audio_file.trim();
                if take_path.is_empty() || !Path::new(take_path).is_file() {
                    continue;
                }
                push_package_file(
                    &mut embedded_files,
                    &mut total_bytes,
                    take_path,
                    None,
                    "takeAudio",
                    Some(format!("{row_id}::{take_idx}")),
                    package_take_audio_path(row_id, take_idx, take_path),
                )?;
            }
        }
    }

    let package = DubbingProjectPackage {
        schema_version: PROJECT_PACKAGE_SCHEMA_VERSION,
        app: "Visiglot".to_string(),
        created_at: unix_timestamp(),
        document,
        files: embedded_files
            .iter()
            .map(|file| file.manifest.clone())
            .collect(),
    };
    let manifest = serde_json::to_vec_pretty(&package).map_err(|error| error.to_string())?;
    if manifest.len() as u64 > PROJECT_PACKAGE_MAX_BYTES {
        return Err("The project package manifest is too large to write safely".to_string());
    }

    let output = File::create(path).map_err(|error| error.to_string())?;
    let mut archive = ZipWriter::new(output);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    archive
        .start_file("manifest.json", options)
        .map_err(|error| error.to_string())?;
    archive
        .write_all(&manifest)
        .map_err(|error| error.to_string())?;
    for file in &embedded_files {
        archive
            .start_file(&file.manifest.path, options)
            .map_err(|error| error.to_string())?;
        archive
            .write_all(&file.bytes)
            .map_err(|error| error.to_string())?;
    }
    archive.finish().map_err(|error| error.to_string())?;

    let package_size = std::fs::metadata(path)
        .map_err(|error| error.to_string())?
        .len();
    if package_size > PROJECT_PACKAGE_MAX_BYTES {
        return Err("The compressed project package is too large to write safely".to_string());
    }
    log::info!("Exported compressed dubbing project package: {path}");
    Ok(())
}

fn package_payloads_from_file(
    package_path: &Path,
) -> Result<(DubbingProjectPackage, HashMap<String, Vec<u8>>), String> {
    let metadata = std::fs::metadata(package_path).map_err(|error| error.to_string())?;
    if metadata.len() > PROJECT_PACKAGE_MAX_BYTES {
        return Err("Project package is too large to open safely".to_string());
    }
    let mut header = [0u8; 4];
    File::open(package_path)
        .and_then(|mut file| file.read_exact(&mut header))
        .map_err(|error| error.to_string())?;
    let is_zip = header == *b"PK\x03\x04" || header == *b"PK\x05\x06" || header == *b"PK\x07\x08";
    if !is_zip {
        return Err("Project package must be a ZIP archive".to_string());
    }

    let file = File::open(package_path).map_err(|error| error.to_string())?;
    let mut archive = ZipArchive::new(file).map_err(|error| error.to_string())?;
    let manifest_raw = {
        let manifest = archive
            .by_name("manifest.json")
            .map_err(|error| format!("Project package has no manifest: {error}"))?;
        if manifest.size() > PROJECT_PACKAGE_MAX_MANIFEST_BYTES {
            return Err("Project package manifest is too large to open safely".to_string());
        }
        read_zip_entry_bounded(
            manifest,
            PROJECT_PACKAGE_MAX_MANIFEST_BYTES,
            "Project package manifest",
        )?
    };
    let package: DubbingProjectPackage = serde_json::from_slice(&manifest_raw)
        .map_err(|error| format!("Invalid project package manifest: {error}"))?;
    let mut payloads = HashMap::new();
    let mut total_read_bytes: u64 = 0;
    for file in &package.files {
        let expected_folder = package_folder_for_kind(&file.kind)
            .ok_or_else(|| format!("Unknown project package file kind: {}", file.kind))?;
        validate_package_relative_path(&file.path, expected_folder)?;
        if payloads.contains_key(&file.path) {
            return Err(format!(
                "Project package contains duplicate file path: {}",
                file.path
            ));
        }
        let remaining_bytes = PROJECT_PACKAGE_MAX_EMBEDDED_BYTES
            .checked_sub(total_read_bytes)
            .ok_or_else(|| {
                "The embedded project package files exceed the 384 MB safety limit".to_string()
            })?;
        let entry = archive
            .by_name(&file.path)
            .map_err(|error| format!("Project package is missing {}: {error}", file.path))?;
        if entry.size() > PROJECT_PACKAGE_MAX_EMBEDDED_BYTES || entry.size() > remaining_bytes {
            return Err(format!("Project package file is too large: {}", file.path));
        }
        let bytes = read_zip_entry_bounded(
            entry,
            remaining_bytes,
            &format!("Project package file '{}'", file.path),
        )?;
        total_read_bytes = total_read_bytes
            .checked_add(bytes.len() as u64)
            .ok_or_else(|| "Project package size overflowed".to_string())?;
        payloads.insert(file.path.clone(), bytes);
    }
    Ok((package, payloads))
}

fn update_project_package_reference(
    document: &mut DubbingProjectDocument,
    file: &DubbingPackageFile,
    target: String,
) -> Result<(), String> {
    let reference = file
        .reference
        .as_deref()
        .filter(|value| !value.trim().is_empty())
        .ok_or_else(|| format!("Project package reference is missing: {}", file.path))?;
    match file.kind.as_str() {
        "promptAudio" => {
            if reference != "active" {
                return Err(format!("Unknown active audio reference: {reference}"));
            }
            document
                .settings
                .as_object_mut()
                .ok_or_else(|| "Project settings must be a JSON object".to_string())?
                .insert(
                    "dotsPromptAudioPath".to_string(),
                    serde_json::Value::String(target),
                );
        }
        "settingAudio" => {
            if !PROJECT_ASSET_SETTING_KEYS.contains(&reference) {
                return Err(format!("Unknown project setting audio key: {reference}"));
            }
            document
                .settings
                .as_object_mut()
                .ok_or_else(|| "Project settings must be a JSON object".to_string())?
                .insert(reference.to_string(), serde_json::Value::String(target));
        }
        "voiceSample" => {
            let profile =
                find_project_package_profile_mut(&mut document.voice_profiles, "Voice", reference)?;
            let obj = profile
                .as_object_mut()
                .ok_or_else(|| "Voice profile must be a JSON object".to_string())?;
            if obj.contains_key("sample_path") {
                obj.insert("sample_path".to_string(), serde_json::Value::String(target));
            } else {
                obj.insert("samplePath".to_string(), serde_json::Value::String(target));
            }
        }
        "modelProfilePromptAudio" => {
            let profile =
                find_project_package_profile_mut(&mut document.model_profiles, "Model", reference)?;
            profile
                .get_mut("settings")
                .and_then(serde_json::Value::as_object_mut)
                .ok_or_else(|| "Model profile settings must be a JSON object".to_string())?
                .insert(
                    "dotsPromptAudioPath".to_string(),
                    serde_json::Value::String(target),
                );
        }
        "modelProfileSettingAudio" => {
            let (profile_ref, setting_key) = reference
                .split_once("::")
                .ok_or_else(|| format!("Invalid model profile setting reference: {reference}"))?;
            if !PROJECT_ASSET_SETTING_KEYS.contains(&setting_key) {
                return Err(format!(
                    "Unknown model profile setting audio key: {setting_key}"
                ));
            }
            let profile = find_project_package_profile_mut(
                &mut document.model_profiles,
                "Model",
                profile_ref,
            )?;
            profile
                .get_mut("settings")
                .and_then(serde_json::Value::as_object_mut)
                .ok_or_else(|| "Model profile settings must be a JSON object".to_string())?
                .insert(setting_key.to_string(), serde_json::Value::String(target));
        }
        "takeAudio" => {
            let (row_id, take_idx_str) = reference
                .rsplit_once("::")
                .ok_or_else(|| format!("Invalid take audio reference: {reference}"))?;
            let take_idx: usize = take_idx_str
                .parse()
                .map_err(|_| format!("Invalid take index in reference: {reference}"))?;
            let take = document
                .audio_take_history
                .as_mut()
                .and_then(|history| history.get_mut(row_id))
                .and_then(|takes| takes.get_mut(take_idx))
                .ok_or_else(|| format!("Take audio reference not found: {reference}"))?;
            take.audio_file = target;
        }
        _ => {
            return Err(format!(
                "Unsupported project package reference: {}",
                file.kind
            ));
        }
    }
    Ok(())
}

pub(crate) fn import_dubbing_package_from_path(path: &str) -> Result<DubbingPackageImport, String> {
    let package_path = Path::new(path);
    let (mut package, mut payloads) = package_payloads_from_file(package_path)?;
    if package.schema_version != PROJECT_PACKAGE_SCHEMA_VERSION {
        return Err(format!(
            "Unsupported project package schema version: {}",
            package.schema_version
        ));
    }
    if package.app != "Visiglot" && package.app != "SubtitlesToDubbing" {
        return Err("This project package belongs to a different application".to_string());
    }
    normalize_subtitle_ids(&mut package.document.project.entries);
    validate_dubbing_project(&package.document)?;

    let mut decoded_files = Vec::with_capacity(package.files.len());
    let mut seen_paths = HashSet::new();
    let mut seen_item_files = HashSet::new();
    let mut seen_references = HashSet::new();
    let mut source_file_count = 0;
    let mut total_bytes: u64 = 0;

    for file in &package.files {
        let expected_folder = package_folder_for_kind(&file.kind)
            .ok_or_else(|| format!("Unknown project package file kind: {}", file.kind))?;
        let file_name = validate_package_relative_path(&file.path, expected_folder)?;
        if !seen_paths.insert(file.path.clone()) {
            return Err(format!(
                "Project package contains duplicate file path: {}",
                file.path
            ));
        }
        match (file.kind.as_str(), file.item_index) {
            ("source", None) => source_file_count += 1,
            ("audio" | "batchAudio" | "rowReferenceAudio", Some(item_index)) => {
                if item_index >= package.document.project.entries.len() {
                    return Err(format!(
                        "Project package references missing subtitle row: {item_index}"
                    ));
                }
                if !seen_item_files.insert((item_index, file.kind.clone())) {
                    return Err(format!(
                        "Project package contains duplicate {} audio for row {}",
                        file.kind,
                        item_index + 1
                    ));
                }
            }
            (
                "voiceSample"
                | "promptAudio"
                | "settingAudio"
                | "modelProfilePromptAudio"
                | "modelProfileSettingAudio"
                | "takeAudio",
                None,
            ) => {
                let reference = file
                    .reference
                    .as_deref()
                    .filter(|value| !value.trim().is_empty())
                    .ok_or_else(|| {
                        format!("Project package reference is missing: {}", file.path)
                    })?;
                if !seen_references.insert((file.kind.clone(), reference.to_string())) {
                    return Err(format!(
                        "Project package contains duplicate reference: {reference}"
                    ));
                }
            }
            _ => return Err(format!("Invalid project package file entry: {}", file.path)),
        }
        if source_file_count > 1 {
            return Err("Project package contains more than one subtitle source file".to_string());
        }
        let bytes = payloads
            .remove(&file.path)
            .ok_or_else(|| format!("Project package is missing embedded data: {}", file.path))?;
        if bytes.len() as u64 > PROJECT_PACKAGE_MAX_EMBEDDED_BYTES {
            return Err(format!("Project package file is too large: {}", file.path));
        }
        if file.size_bytes != 0 && file.size_bytes != bytes.len() as u64 {
            return Err(format!("Project package size mismatch: {}", file.path));
        }
        if !file.sha256.is_empty() && file.sha256 != sha256_bytes(&bytes) {
            return Err(format!("Project package checksum mismatch: {}", file.path));
        }
        total_bytes = total_bytes
            .checked_add(bytes.len() as u64)
            .ok_or_else(|| "Project package size overflowed".to_string())?;
        if total_bytes > PROJECT_PACKAGE_MAX_EMBEDDED_BYTES {
            return Err(
                "The embedded project package files exceed the 384 MB safety limit".to_string(),
            );
        }
        decoded_files.push((file.clone(), file_name, bytes));
    }

    let extraction_directory = package_extraction_directory(package_path);
    let mut document = package.document;
    let mut extracted_files = Vec::with_capacity(decoded_files.len());
    let mut source_file_path = None;
    for (file, file_name, bytes) in decoded_files {
        let folder = package_folder_for_kind(&file.kind).expect("package entry was validated");
        let directory = extraction_directory.join(folder);
        std::fs::create_dir_all(&directory).map_err(|error| error.to_string())?;
        let target = directory.join(&file_name);
        std::fs::write(&target, bytes).map_err(|error| error.to_string())?;
        let target_string = target.to_string_lossy().to_string();
        extracted_files.push(target_string.clone());
        match (file.kind.as_str(), file.item_index) {
            ("source", None) => source_file_path = Some(target_string),
            ("audio", Some(item_index)) => {
                document.project.entries[item_index].audio_file = Some(target_string)
            }
            ("batchAudio", Some(item_index)) => {
                document.project.entries[item_index].batch_audio_file = Some(target_string)
            }
            ("rowReferenceAudio", Some(item_index)) => {
                document.project.entries[item_index].reference_audio_path = Some(target_string)
            }
            (
                "voiceSample"
                | "promptAudio"
                | "settingAudio"
                | "modelProfilePromptAudio"
                | "modelProfileSettingAudio"
                | "takeAudio",
                None,
            ) => {
                update_project_package_reference(&mut document, &file, target_string)?;
            }
            _ => unreachable!("package entries were validated above"),
        }
    }
    if let Some(source_file_path) = source_file_path {
        document.project.source_file = source_file_path;
    }
    log::info!("Imported dubbing project package: {path}");
    Ok(DubbingPackageImport {
        document,
        extracted_files,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::subtitles::models::{AudioTakeEntry, SubtitleEntry, SubtitleProject};

    #[test]
    fn exports_and_imports_package_with_take_audio_and_redacts_secrets() {
        let dir = tempfile::tempdir().unwrap();
        let row_audio = dir.path().join("row1.mp3");
        let take_audio = dir.path().join("take1.mp3");
        let sample_audio = dir.path().join("sample.wav");
        std::fs::write(&row_audio, b"FAKE_MP3").unwrap();
        std::fs::write(&take_audio, b"FAKE_TAKE").unwrap();
        std::fs::write(&sample_audio, b"FAKE_WAV").unwrap();

        let mut entry = SubtitleEntry::new(
            0,
            "00:00:01,000".into(),
            "00:00:02,000".into(),
            1000,
            2000,
            "Hello".into(),
        );
        entry.id = "subtitle-1".into();
        entry.audio_file = Some(row_audio.to_string_lossy().to_string());
        entry.reference_audio_path = Some(sample_audio.to_string_lossy().to_string());

        let mut history = HashMap::new();
        history.insert(
            "subtitle-1".to_string(),
            vec![AudioTakeEntry {
                audio_file: take_audio.to_string_lossy().to_string(),
                audio_duration: Some(1.0),
                timing_quality: Some("fits".into()),
                verification_score: None,
                transcribed_text: None,
                label: "Take 1".into(),
            }],
        );

        let doc = DubbingProjectDocument {
            schema_version: 2,
            app: "Visiglot".into(),
            saved_at: "2026-11-28T00:00:00Z".into(),
            project: SubtitleProject::new("sub.srt".into(), "srt".into(), vec![entry]),
            settings: serde_json::json!({ "apiKey": "must-be-stripped", "voice": "Kore" }),
            model_profiles: serde_json::json!([]),
            voice_profiles: serde_json::json!([
                { "id": "vp-1", "name": "Hero", "sample_path": sample_audio.to_string_lossy() }
            ]),
            audio_take_history: Some(history),
            recast_snapshots: None,
        };

        let pack_path = dir.path().join("bundle.stdpack");
        export_dubbing_package_to_path(&pack_path.to_string_lossy(), doc).unwrap();
        assert!(pack_path.is_file());

        let imported = import_dubbing_package_from_path(&pack_path.to_string_lossy()).unwrap();
        assert_eq!(imported.document.project.entries.len(), 1);
        assert!(imported.document.settings.get("apiKey").is_none());
        let extracted_take =
            &imported.document.audio_take_history.unwrap()["subtitle-1"][0].audio_file;
        assert!(Path::new(extracted_take).is_file());
        assert_eq!(std::fs::read(extracted_take).unwrap(), b"FAKE_TAKE");
        assert!(!imported.extracted_files.is_empty());
    }

    #[test]
    fn read_zip_entry_bounded_rejects_oversized_stream() {
        let payload = vec![b'A'; 1024];
        assert!(read_zip_entry_bounded(payload.as_slice(), 1024, "test").is_ok());
        let err = read_zip_entry_bounded(payload.as_slice(), 1023, "test").unwrap_err();
        assert!(err.contains("safety size limit"));
    }

    #[test]
    fn import_dubbing_package_rejects_invalid_archives_and_traversal() {
        let dir = tempfile::tempdir().unwrap();
        let non_zip = dir.path().join("fake.stdpack");
        std::fs::write(&non_zip, b"not a zip file").unwrap();
        assert!(import_dubbing_package_from_path(&non_zip.to_string_lossy()).is_err());

        let write_zip = |name: &str, entries: &[(&str, &[u8])]| {
            let p = dir.path().join(name);
            let f = File::create(&p).unwrap();
            let mut z = ZipWriter::new(f);
            let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
            for (entry_name, data) in entries {
                z.start_file(*entry_name, opts).unwrap();
                z.write_all(data).unwrap();
            }
            z.finish().unwrap();
            p
        };

        let no_manifest = write_zip("no_manifest.stdpack", &[("other.txt", b"hi")]);
        let err = import_dubbing_package_from_path(&no_manifest.to_string_lossy()).unwrap_err();
        assert!(err.contains("no manifest"), "unexpected err: {err}");

        let make_doc = || r#"{"schemaVersion":2,"app":"Visiglot","savedAt":"2026-01-01","project":{"source_file":"a.srt","target_language":"Polish","chunk_size":50,"format":"srt","headers":[],"entries":[{"id":"s1","index":1,"start_time":"00:00:01,000","end_time":"00:00:02,000","start_ms":1000,"end_ms":2000,"original_text":"Hi","translated_text":"","is_edited":false,"is_translated":false,"open_style":"","close_style":"","style_name":"Default"}]},"settings":{},"modelProfiles":[],"voiceProfiles":[]}"#;

        let bad_schema_manifest = format!(
            r#"{{"schemaVersion":99,"app":"Visiglot","createdAt":"2026-01-01","document":{},"files":[]}}"#,
            make_doc()
        );
        let bad_schema = write_zip(
            "bad_schema.stdpack",
            &[("manifest.json", bad_schema_manifest.as_bytes())],
        );
        let err = import_dubbing_package_from_path(&bad_schema.to_string_lossy()).unwrap_err();
        assert!(
            err.contains("Unsupported project package schema version"),
            "unexpected err: {err}"
        );

        let wrong_app_manifest = format!(
            r#"{{"schemaVersion":1,"app":"OtherApp","createdAt":"2026-01-01","document":{},"files":[]}}"#,
            make_doc()
        );
        let wrong_app = write_zip(
            "wrong_app.stdpack",
            &[("manifest.json", wrong_app_manifest.as_bytes())],
        );
        let err = import_dubbing_package_from_path(&wrong_app.to_string_lossy()).unwrap_err();
        assert!(
            err.contains("different application"),
            "unexpected err: {err}"
        );

        let traversal_manifest = format!(
            r#"{{"schemaVersion":1,"app":"Visiglot","createdAt":"2026-01-01","document":{},"files":[{{"itemIndex":0,"kind":"audio","path":"audio/../evil.wav","reference":null,"sizeBytes":4,"sha256":""}}]}}"#,
            make_doc()
        );
        let traversal = write_zip(
            "traversal.stdpack",
            &[
                ("manifest.json", traversal_manifest.as_bytes()),
                ("audio/../evil.wav", b"EVIL"),
            ],
        );
        let err = import_dubbing_package_from_path(&traversal.to_string_lossy()).unwrap_err();
        assert!(
            err.contains("Invalid project package path"),
            "unexpected err: {err}"
        );
    }
}
