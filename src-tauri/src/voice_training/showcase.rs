use std::{
    fs,
    path::{Component, Path, PathBuf},
};

use serde::{Deserialize, Serialize};

const MAX_MANIFEST_BYTES: u64 = 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceShowcaseSampleEntry {
    pub id: String,
    pub model_key: String,
    pub mode: String,
    pub label: String,
    pub file: String,
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub language: Option<String>,
    #[serde(default)]
    pub duration_sec: Option<f32>,
    #[serde(default)]
    pub wer_pct: Option<f32>,
    #[serde(default)]
    pub spk_sim_pct: Option<f32>,
    #[serde(default)]
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceShowcaseManifestFile {
    #[serde(default = "default_schema_version")]
    pub schema_version: u32,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub samples: Vec<VoiceShowcaseSampleEntry>,
}

fn default_schema_version() -> u32 {
    1
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedVoiceShowcaseSample {
    pub id: String,
    pub model_key: String,
    pub mode: String,
    pub label: String,
    pub audio_path: String,
    pub text: String,
    pub language: Option<String>,
    pub duration_sec: Option<f32>,
    pub wer_pct: Option<f32>,
    pub spk_sim_pct: Option<f32>,
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceShowcaseManifest {
    pub dir: String,
    pub schema_version: u32,
    pub title: Option<String>,
    pub samples: Vec<ResolvedVoiceShowcaseSample>,
    pub missing_count: usize,
}

fn resolve_safe_relative_file(root: &Path, rel: &str) -> Result<PathBuf, String> {
    let trimmed = rel.trim();
    if trimmed.is_empty() {
        return Err("Empty sample file path".to_string());
    }
    let rel_path = Path::new(trimmed);
    if rel_path.is_absolute() {
        return Err(format!("Sample path must be relative: {trimmed}"));
    }
    for comp in rel_path.components() {
        if matches!(
            comp,
            Component::ParentDir | Component::RootDir | Component::Prefix(_)
        ) {
            return Err(format!("Path traversal rejected: {trimmed}"));
        }
    }
    Ok(root.join(rel_path))
}

pub fn load_voice_showcase_manifest(dir: &str) -> Result<VoiceShowcaseManifest, String> {
    let trimmed = dir.trim();
    if trimmed.is_empty() {
        return Err("Showcase directory path cannot be empty.".to_string());
    }
    let root = PathBuf::from(trimmed);
    if !root.is_dir() {
        return Err(format!("Showcase directory does not exist: {trimmed}"));
    }
    let manifest_path = root.join("manifest.json");
    if !manifest_path.is_file() {
        return Err(format!(
            "manifest.json not found inside showcase directory: {trimmed}"
        ));
    }
    let meta = fs::metadata(&manifest_path)
        .map_err(|e| format!("Failed to read manifest metadata: {e}"))?;
    if meta.len() > MAX_MANIFEST_BYTES {
        return Err("manifest.json exceeds maximum size (1 MiB).".to_string());
    }
    let raw = fs::read_to_string(&manifest_path)
        .map_err(|e| format!("Failed to read manifest.json: {e}"))?;
    let parsed: VoiceShowcaseManifestFile =
        serde_json::from_str(&raw).map_err(|e| format!("Invalid manifest.json: {e}"))?;

    let canonical_root = fs::canonicalize(&root).unwrap_or_else(|_| root.clone());
    let mut samples = Vec::with_capacity(parsed.samples.len());
    let mut missing_count = 0usize;

    for entry in parsed.samples {
        let candidate = resolve_safe_relative_file(&root, &entry.file)?;
        if !candidate.is_file() {
            missing_count += 1;
            continue;
        }
        let canonical_file = fs::canonicalize(&candidate).unwrap_or_else(|_| candidate.clone());
        if !canonical_file.starts_with(&canonical_root) {
            return Err(format!("Sample escapes showcase directory: {}", entry.file));
        }
        samples.push(ResolvedVoiceShowcaseSample {
            id: entry.id,
            model_key: entry.model_key,
            mode: entry.mode,
            label: entry.label,
            audio_path: canonical_file.to_string_lossy().into_owned(),
            text: entry.text,
            language: entry.language,
            duration_sec: entry.duration_sec,
            wer_pct: entry.wer_pct,
            spk_sim_pct: entry.spk_sim_pct,
            note: entry.note,
        });
    }

    Ok(VoiceShowcaseManifest {
        dir: root.to_string_lossy().into_owned(),
        schema_version: parsed.schema_version,
        title: parsed.title,
        samples,
        missing_count,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loads_valid_manifest_and_counts_missing_files() {
        let dir = tempfile::tempdir().unwrap();
        let sub = dir.path().join("voxcpm2");
        fs::create_dir_all(&sub).unwrap();
        fs::write(sub.join("native.wav"), b"RIFF").unwrap();
        let manifest = serde_json::json!({
            "schemaVersion": 1,
            "title": "Test Showcase",
            "samples": [
                {
                    "id": "vox-native",
                    "modelKey": "openbmb/VoxCPM2",
                    "mode": "native",
                    "label": "Native PL",
                    "file": "voxcpm2/native.wav",
                    "text": "Test",
                    "durationSec": 2.4,
                    "werPct": 12.5,
                    "spkSimPct": 77.2
                },
                {
                    "id": "missing",
                    "modelKey": "drama-3",
                    "mode": "lora",
                    "label": "Missing",
                    "file": "drama3/missing.wav"
                }
            ]
        });
        fs::write(dir.path().join("manifest.json"), manifest.to_string()).unwrap();

        let loaded = load_voice_showcase_manifest(dir.path().to_str().unwrap()).unwrap();
        assert_eq!(loaded.schema_version, 1);
        assert_eq!(loaded.samples.len(), 1);
        assert_eq!(loaded.missing_count, 1);
        assert_eq!(loaded.samples[0].model_key, "openbmb/VoxCPM2");
        assert!(Path::new(&loaded.samples[0].audio_path).is_file());
    }

    #[test]
    fn rejects_path_traversal_and_absolute_paths() {
        let dir = tempfile::tempdir().unwrap();
        let bad_traversal = serde_json::json!({
            "samples": [{
                "id": "bad",
                "modelKey": "drama-3",
                "mode": "native",
                "label": "Bad",
                "file": "../secret.wav"
            }]
        });
        fs::write(dir.path().join("manifest.json"), bad_traversal.to_string()).unwrap();
        assert!(load_voice_showcase_manifest(dir.path().to_str().unwrap()).is_err());

        let abs = dir.path().join("other.wav").to_string_lossy().into_owned();
        let bad_abs = serde_json::json!({
            "samples": [{
                "id": "abs",
                "modelKey": "drama-3",
                "mode": "native",
                "label": "Abs",
                "file": abs
            }]
        });
        fs::write(dir.path().join("manifest.json"), bad_abs.to_string()).unwrap();
        assert!(load_voice_showcase_manifest(dir.path().to_str().unwrap()).is_err());
    }
}
