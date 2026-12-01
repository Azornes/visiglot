use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use serde::Deserialize;

use crate::audiocpp::process::inspect_drama3_gguf_models_in_dirs;
use crate::speech::resolve_local_gguf_filename;
use super::{
    ModelInventoryRequest, PythonBackendManifestItem, PythonBackendRuntimeStatus,
    PythonLoadedModelInfo, PythonModelBackendInfo, PythonModelCacheEntry,
    PythonModelCacheSummary, PythonModelCatalogItem, PythonModelInventoryItem,
    PythonModelOperationResult,
};

const EMBEDDED_CATALOG_JSON: &str = include_str!("../../../catalog.json");

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CatalogFile {
    #[serde(default)]
    models: HashMap<String, Vec<CatalogModelEntry>>,
    #[serde(default)]
    backends: HashMap<String, CatalogBackendMeta>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CatalogModelEntry {
    value: String,
    #[serde(default)]
    model_id: Option<String>,
    #[serde(default)]
    gguf_repo: Option<String>,
    #[serde(default)]
    gguf_file: Option<String>,
    #[serde(default)]
    gguf_target_dir: Option<String>,
    #[serde(default)]
    label: Option<String>,
    #[serde(default)]
    group: Option<String>,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    recommended: Option<bool>,
    #[serde(default)]
    license: Option<String>,
    #[serde(default)]
    estimated_size_bytes: Option<u64>,
    #[serde(default)]
    estimated_vram_gb: Option<f32>,
    #[serde(default)]
    cuda_recommended: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GgufDownloadSpec {
    pub repo_id: String,
    pub repo_file_path: String,
    pub target_dir_name: String,
    pub local_filename: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CatalogBackendMeta {
    #[serde(default)]
    display_name: Option<String>,
    #[serde(default)]
    capabilities: Vec<String>,
    #[serde(default)]
    package: Option<String>,
    #[serde(default)]
    runtime: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ScannedHfCacheEntry {
    pub repo_id: String,
    pub folder_name: String,
    pub location: PathBuf,
    pub size_bytes: u64,
    pub downloaded: bool,
    pub revision: Option<String>,
}

pub fn clean_path_string(path: &Path) -> String {
    let raw = path.to_string_lossy();
    raw.strip_prefix(r"\\?\").unwrap_or(&raw).to_string()
}

fn dir_contains_hf_models(dir: &Path) -> bool {
    let Ok(entries) = fs::read_dir(dir) else {
        return false;
    };
    entries.flatten().any(|entry| {
        let path = entry.path();
        path.is_dir()
            && entry
                .file_name()
                .to_str()
                .map(|name| name.starts_with("models--") && name.contains("--"))
                .unwrap_or(false)
    })
}

fn normalize_hf_hub_candidate(path: &Path) -> PathBuf {
    let cleaned = PathBuf::from(clean_path_string(path));
    if dir_contains_hf_models(&cleaned) {
        return fs::canonicalize(&cleaned)
            .map(|p| PathBuf::from(clean_path_string(&p)))
            .unwrap_or(cleaned);
    }
    let hub = cleaned.join("hub");
    if hub.is_dir() || cleaned.file_name().and_then(|n| n.to_str()) == Some("huggingface") {
        return fs::canonicalize(&hub)
            .map(|p| PathBuf::from(clean_path_string(&p)))
            .unwrap_or(hub);
    }
    fs::canonicalize(&cleaned)
        .map(|p| PathBuf::from(clean_path_string(&p)))
        .unwrap_or(cleaned)
}

/// Resolve the Hugging Face hub cache root (`.../huggingface/hub`), checking user config first,
/// then standard Hugging Face environment variables, then default OS cache locations.
pub fn resolve_hf_hub_cache_root(configured: Option<&Path>) -> Option<PathBuf> {
    if let Some(cfg) = configured.filter(|p| !p.as_os_str().is_empty()) {
        return Some(normalize_hf_hub_candidate(cfg));
    }

    for env_key in ["VISIGLOT_HF_CACHE_DIR", "HUGGINGFACE_HUB_CACHE", "HF_HUB_CACHE"] {
        if let Ok(val) = std::env::var(env_key) {
            let trimmed = val.trim();
            if !trimmed.is_empty() {
                return Some(normalize_hf_hub_candidate(Path::new(trimmed)));
            }
        }
    }

    if let Ok(hf_home) = std::env::var("HF_HOME") {
        let trimmed = hf_home.trim();
        if !trimmed.is_empty() {
            return Some(normalize_hf_hub_candidate(Path::new(trimmed)));
        }
    }

    let mut home_candidates: Vec<PathBuf> = Vec::new();
    for env_key in ["USERPROFILE", "HOME"] {
        if let Ok(val) = std::env::var(env_key) {
            let trimmed = val.trim();
            if !trimmed.is_empty() {
                home_candidates.push(PathBuf::from(trimmed).join(".cache").join("huggingface"));
            }
        }
    }
    if let Some(home) = dirs::home_dir() {
        home_candidates.push(home.join(".cache").join("huggingface"));
    }
    if let Some(cache) = dirs::cache_dir() {
        home_candidates.push(cache.join("huggingface"));
    }

    for base in home_candidates {
        let hub = base.join("hub");
        if hub.is_dir() {
            return Some(
                fs::canonicalize(&hub)
                    .map(|p| PathBuf::from(clean_path_string(&p)))
                    .unwrap_or(hub),
            );
        }
        if base.is_dir() {
            return Some(normalize_hf_hub_candidate(&base));
        }
    }

    None
}

pub fn default_writable_hf_hub_cache_root(
    configured: Option<&Path>,
    app_data_dir: &Path,
) -> PathBuf {
    if let Some(existing) = resolve_hf_hub_cache_root(configured) {
        return existing;
    }
    if let Some(home) = dirs::home_dir() {
        return home.join(".cache").join("huggingface").join("hub");
    }
    app_data_dir.join("hf_cache").join("hub")
}

pub fn resolve_hf_repo_id(backend: &str, reference: &str) -> Option<String> {
    let catalog = load_catalog();
    let resolved = resolve_alias(&catalog, backend.trim(), reference.trim());
    is_valid_hf_repo_id(&resolved).then_some(resolved)
}

/// Resolves an official single-file GGUF download specification from `catalog.json`
/// (`audio-cpp/audio.cpp-gguf`, `handy-computer/*-gguf`, etc.) when defined for `(backend, reference)`.
pub fn resolve_gguf_download_spec(backend: &str, reference: &str) -> Option<GgufDownloadSpec> {
    let catalog = load_catalog();
    let backend_trimmed = backend.trim();
    let ref_trimmed = reference.trim();
    if backend_trimmed.is_empty() || ref_trimmed.is_empty() {
        return None;
    }
    let entries = catalog.models.get(backend_trimmed)?;
    let entry = entries
        .iter()
        .find(|item| item.value.eq_ignore_ascii_case(ref_trimmed))?;
    let repo_id = entry.gguf_repo.as_deref()?.trim();
    let repo_file_path = entry.gguf_file.as_deref()?.trim();
    let target_dir_name = entry.gguf_target_dir.as_deref()?.trim();
    if repo_id.is_empty() || repo_file_path.is_empty() || target_dir_name.is_empty() {
        return None;
    }
    let local_filename = repo_file_path
        .rsplit('/')
        .next()
        .map(str::trim)
        .filter(|s| !s.is_empty())?
        .to_string();
    Some(GgufDownloadSpec {
        repo_id: repo_id.to_string(),
        repo_file_path: repo_file_path.to_string(),
        target_dir_name: target_dir_name.to_string(),
        local_filename,
    })
}

fn find_gguf_spec_on_disk(
    spec: &GgufDownloadSpec,
    search_dirs: &[PathBuf],
    allow_any_gguf_in_target_dir: bool,
) -> Option<PathBuf> {
    for dir in search_dirs {
        let mut candidate_dirs = vec![dir.join(&spec.target_dir_name)];
        if dir
            .file_name()
            .and_then(|n| n.to_str())
            .is_some_and(|n| n.eq_ignore_ascii_case(&spec.target_dir_name))
        {
            candidate_dirs.push(dir.clone());
        }
        for folder in candidate_dirs {
            let exact = folder.join(&spec.local_filename);
            if exact.is_file() {
                return Some(PathBuf::from(clean_path_string(&exact)));
            }
            if allow_any_gguf_in_target_dir && folder.is_dir() {
                if let Ok(entries) = fs::read_dir(&folder) {
                    let mut matches: Vec<PathBuf> = entries
                        .flatten()
                        .map(|e| e.path())
                        .filter(|p| {
                            p.is_file()
                                && p.extension()
                                    .and_then(|e| e.to_str())
                                    .is_some_and(|e| e.eq_ignore_ascii_case("gguf"))
                        })
                        .collect();
                    matches.sort();
                    if let Some(first) = matches.into_iter().next() {
                        return Some(PathBuf::from(clean_path_string(&first)));
                    }
                }
            }
        }
    }
    None
}

fn dir_size_bytes(path: &Path) -> u64 {
    if path.is_file() {
        return path.metadata().map(|m| m.len()).unwrap_or(0);
    }
    if !path.is_dir() {
        return 0;
    }
    let mut total = 0u64;
    let Ok(entries) = fs::read_dir(path) else {
        return 0;
    };
    for entry in entries.flatten() {
        let child = entry.path();
        if child.is_file() {
            total = total.saturating_add(entry.metadata().map(|m| m.len()).unwrap_or(0));
        } else if child.is_dir() {
            total = total.saturating_add(dir_size_bytes(&child));
        }
    }
    total
}

fn snapshot_has_files(snapshot: &Path) -> bool {
    let Ok(entries) = fs::read_dir(snapshot) else {
        return false;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            if snapshot_has_files(&path) {
                return true;
            }
            continue;
        }
        if path.is_file() {
            let ext = path
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.to_ascii_lowercase());
            if !matches!(ext.as_deref(), Some("part" | "tmp")) {
                return true;
            }
        }
    }
    false
}

fn inspect_hf_repo_dir(repo_dir: &Path, folder_name: &str) -> Option<ScannedHfCacheEntry> {
    let encoded = folder_name.strip_prefix("models--")?;
    if !encoded.contains("--") {
        return None;
    }
    let repo_id = encoded.replacen("--", "/", 1);
    let snapshots = repo_dir.join("snapshots");
    let mut downloaded = false;
    let mut snapshot_names = Vec::new();
    if snapshots.is_dir() {
        if let Ok(entries) = fs::read_dir(&snapshots) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_dir() {
                    if let Some(name) = entry.file_name().to_str() {
                        snapshot_names.push(name.to_string());
                    }
                    if snapshot_has_files(&path) {
                        downloaded = true;
                    }
                }
            }
        }
    }
    let refs_main = repo_dir.join("refs").join("main");
    let mut revision = fs::read_to_string(&refs_main)
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    if revision.is_none() && !snapshot_names.is_empty() {
        snapshot_names.sort();
        revision = snapshot_names.pop();
    }

    Some(ScannedHfCacheEntry {
        repo_id,
        folder_name: folder_name.to_string(),
        location: PathBuf::from(clean_path_string(repo_dir)),
        size_bytes: dir_size_bytes(repo_dir),
        downloaded,
        revision,
    })
}

fn collect_hf_entries_from_root(
    root: &Path,
    seen_folders: &mut HashSet<String>,
    out: &mut Vec<ScannedHfCacheEntry>,
) {
    if !root.is_dir() {
        return;
    }
    let Ok(entries) = fs::read_dir(root) else {
        return;
    };
    let mut dirs: Vec<(String, PathBuf)> = entries
        .flatten()
        .filter_map(|entry| {
            let path = entry.path();
            if !path.is_dir() {
                return None;
            }
            let name = entry.file_name().to_str()?.to_string();
            if !name.starts_with("models--") {
                return None;
            }
            Some((name, path))
        })
        .collect();
    dirs.sort_by(|a, b| a.0.to_lowercase().cmp(&b.0.to_lowercase()));

    for (folder_name, path) in dirs {
        let key = folder_name.to_lowercase();
        if !seen_folders.insert(key) {
            continue;
        }
        if let Some(scanned) = inspect_hf_repo_dir(&path, &folder_name) {
            out.push(scanned);
        }
    }
}

/// Scan the Hugging Face hub cache root and any extra directories that directly contain `models--*`
/// (or a `hub/models--*` subdirectory).
pub fn scan_hf_cache_entries(
    hf_hub_root: Option<&Path>,
    extra_roots: &[PathBuf],
) -> Vec<ScannedHfCacheEntry> {
    let mut out = Vec::new();
    let mut seen_folders = HashSet::new();

    if let Some(root) = hf_hub_root {
        collect_hf_entries_from_root(root, &mut seen_folders, &mut out);
    }
    for extra in extra_roots {
        collect_hf_entries_from_root(extra, &mut seen_folders, &mut out);
        let hub_sub = extra.join("hub");
        if hub_sub.is_dir() {
            collect_hf_entries_from_root(&hub_sub, &mut seen_folders, &mut out);
        }
    }
    out
}

fn load_catalog() -> CatalogFile {
    if let Ok(path) = super::find_catalog_path() {
        if let Ok(content) = fs::read_to_string(&path) {
            if let Ok(parsed) = serde_json::from_str::<CatalogFile>(&content) {
                return parsed;
            }
        }
    }
    serde_json::from_str::<CatalogFile>(EMBEDDED_CATALOG_JSON).unwrap_or(CatalogFile {
        models: HashMap::new(),
        backends: HashMap::new(),
    })
}

fn is_valid_hf_repo_id(reference: &str) -> bool {
    let trimmed = reference.trim();
    let normalized = trimmed.replace('\\', "/");
    if normalized.starts_with("./")
        || normalized.starts_with("../")
        || normalized.starts_with("models/")
    {
        return false;
    }
    let Some((org, repo)) = trimmed.split_once('/') else {
        return false;
    };
    !org.is_empty()
        && !repo.is_empty()
        && !repo.contains('/')
        && org
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-'))
        && repo
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-'))
}

fn resolve_alias(catalog: &CatalogFile, backend: &str, reference: &str) -> String {
    if matches!(backend, "whisper" | "crisperwhisper") {
        if let Some(entries) = catalog.models.get(backend) {
            for entry in entries {
                if entry.value.eq_ignore_ascii_case(reference) {
                    if let Some(model_id) = &entry.model_id {
                        if model_id != &entry.value {
                            return model_id.clone();
                        }
                    }
                }
            }
        }
    }
    reference.to_string()
}

fn find_local_model_in_search_dirs(
    reference: &str,
    resolved_reference: &str,
    search_dirs: &[PathBuf],
) -> Option<PathBuf> {
    let trimmed = reference.trim();
    if trimmed.is_empty() {
        return None;
    }

    let direct = Path::new(trimmed);
    if direct.is_absolute() && direct.exists() {
        return Some(PathBuf::from(clean_path_string(direct)));
    }

    let normalized = trimmed.replace('\\', "/");
    let sub_after_models = normalized.strip_prefix("models/");

    for dir in search_dirs {
        if let Some(rel) = sub_after_models {
            let candidate = dir.join(rel);
            if candidate.exists() {
                return Some(PathBuf::from(clean_path_string(&candidate)));
            }
        } else if !is_valid_hf_repo_id(trimmed) {
            let candidate = dir.join(trimmed);
            if candidate.exists() {
                return Some(PathBuf::from(clean_path_string(&candidate)));
            }
        }
    }

    // Also match an explicit Hugging Face repo's final segment (e.g. `Qwen/Qwen3-ASR-1.7B` -> `<models_dir>/Qwen3-ASR-1.7B`)
    // when the user placed the cloned folder directly inside a configured models directory.
    if let Some((_, repo_name)) = resolved_reference.split_once('/') {
        for dir in search_dirs {
            let candidate = dir.join(repo_name);
            if candidate.is_dir() {
                return Some(PathBuf::from(clean_path_string(&candidate)));
            }
        }
    }

    None
}

fn find_catalog_requirements(
    catalog: &CatalogFile,
    backend: &str,
    reference: &str,
    resolved_reference: &str,
) -> (Option<u64>, Option<f32>, bool) {
    if let Some(entries) = catalog.models.get(backend) {
        for entry in entries {
            let matches_ref = entry.value.eq_ignore_ascii_case(reference)
                || entry.value.eq_ignore_ascii_case(resolved_reference)
                || entry
                    .model_id
                    .as_deref()
                    .map(|id| {
                        id.eq_ignore_ascii_case(reference)
                            || id.eq_ignore_ascii_case(resolved_reference)
                    })
                    .unwrap_or(false);
            if matches_ref {
                return (
                    entry.estimated_size_bytes,
                    entry.estimated_vram_gb,
                    entry.cuda_recommended,
                );
            }
        }
    }
    (None, None, false)
}

fn is_transcribe_cpp_catalog_backend(catalog: &CatalogFile, backend: &str) -> bool {
    if matches!(
        backend,
        "whisper" | "cohere-transcribe" | "parakeet" | "canary" | "nemotron-asr" | "voxtral"
    ) {
        return true;
    }
    catalog
        .backends
        .get(backend)
        .and_then(|meta| meta.runtime.as_deref())
        .is_some_and(|rt| rt == "transcribe_cpp")
}

fn default_package_for_backend(catalog: &CatalogFile, backend: &str) -> String {
    if is_transcribe_cpp_catalog_backend(catalog, backend) {
        return "transcribe.cpp".to_string();
    }
    match backend {
        "audiocpp"
        | "dots-tts"
        | "fish-speech"
        | "voxcpm"
        | "qwen3-asr"
        | "crisperwhisper"
        | "qwen3-forced-aligner" => "audio.cpp".to_string(),
        "gemini-api" => "gemini".to_string(),
        _ => catalog
            .backends
            .get(backend)
            .and_then(|meta| meta.package.clone().or_else(|| meta.runtime.clone()))
            .unwrap_or_else(|| backend.to_string()),
    }
}

pub fn is_backend_runtime_available(
    backend: &str,
    audiocpp_installed: bool,
    transcribe_installed: bool,
) -> bool {
    let catalog = load_catalog();
    if is_transcribe_cpp_catalog_backend(&catalog, backend) {
        return transcribe_installed;
    }
    match backend {
        "gemini-api" => true,
        "qwen3-asr" => audiocpp_installed || transcribe_installed,
        _ => audiocpp_installed,
    }
}

fn find_transcribe_gguf_for_ref(
    backend: &str,
    reference: &str,
    search_dirs: &[PathBuf],
) -> Option<PathBuf> {
    if let Some(spec) = resolve_gguf_download_spec(backend, reference) {
        if spec.target_dir_name.eq_ignore_ascii_case("transcribe") {
            if let Some(path) = find_gguf_spec_on_disk(&spec, search_dirs, false) {
                return Some(path);
            }
        }
    }

    let trimmed = reference.trim();
    if trimmed.is_empty() {
        return None;
    }
    let norm = trimmed.to_ascii_lowercase();
    let candidate_filename = match backend {
        "whisper" => {
            if norm.contains("turbo") {
                resolve_local_gguf_filename("whisper-large-v3-turbo")
            } else if norm == "small" || norm.ends_with("-small") || norm.contains("whisper-small") {
                resolve_local_gguf_filename("whisper-small")
            } else {
                return None;
            }
        }
        "cohere-transcribe" => resolve_local_gguf_filename("cohere-transcribe-03-2026"),
        "parakeet" => {
            if norm.contains("tdt") || norm.contains("0.6b") {
                resolve_local_gguf_filename("parakeet-tdt-0.6b-v3")
            } else {
                resolve_local_gguf_filename("parakeet-ultra")
            }
        }
        "canary" => resolve_local_gguf_filename("canary-1b-v2"),
        "nemotron-asr" => resolve_local_gguf_filename("nemotron-3.5-asr-streaming-0.6b"),
        "voxtral" => resolve_local_gguf_filename("Voxtral-Mini-4B-Realtime-2602"),
        "qwen3-asr" => {
            if norm.contains("1.7b") {
                resolve_local_gguf_filename("Qwen3-ASR-1.7B")
            } else if norm.contains("0.6b") || norm == "qwen3-asr" {
                resolve_local_gguf_filename("Qwen3-ASR-0.6B")
            } else {
                return None;
            }
        }
        _ => return None,
    };

    for dir in search_dirs {
        for sub in [dir.join(candidate_filename), dir.join("transcribe").join(candidate_filename)] {
            if sub.is_file() {
                return Some(PathBuf::from(clean_path_string(&sub)));
            }
        }
    }
    None
}

/// Inspect configured model references directly in Rust across `search_dirs` and Hugging Face cache.
pub fn native_model_inventory(
    requests: &[ModelInventoryRequest],
    search_dirs: &[PathBuf],
    hf_hub_root: Option<&Path>,
    audiocpp_installed: bool,
    transcribe_installed: bool,
    cuda_available: bool,
    loaded_transcribe_model: Option<&str>,
) -> Vec<PythonModelInventoryItem> {
    let catalog = load_catalog();
    let hf_entries = scan_hf_cache_entries(hf_hub_root, search_dirs);
    let hf_by_repo: HashMap<String, &ScannedHfCacheEntry> = hf_entries
        .iter()
        .map(|entry| (entry.repo_id.to_lowercase(), entry))
        .collect();
    let drama_ggufs = inspect_drama3_gguf_models_in_dirs(search_dirs);

    requests
        .iter()
        .map(|req| {
            let backend = req.backend.trim().to_string();
            let reference = req.model_path.trim().to_string();
            let meta = catalog.backends.get(&backend);
            let capabilities = meta.map(|m| m.capabilities.clone()).unwrap_or_default();
            let package = default_package_for_backend(&catalog, &backend);
            let runtime_available =
                is_backend_runtime_available(&backend, audiocpp_installed, transcribe_installed);

            if backend == "audiocpp" {
                let (estimated_size_bytes, estimated_vram_gb, cuda_recommended) =
                    find_catalog_requirements(&catalog, &backend, &reference, &reference);
                let downloaded = !drama_ggufs.is_empty();
                let location = drama_ggufs.first().map(|entry| entry.path.clone());
                let size_bytes = downloaded
                    .then(|| drama_ggufs.iter().map(|entry| entry.size_bytes).sum::<u64>());
                let status = if downloaded {
                    "downloaded"
                } else if audiocpp_installed {
                    "not-downloaded"
                } else {
                    "runtime-missing"
                };
                return PythonModelInventoryItem {
                    backend,
                    display_name: req.display_name.clone(),
                    package,
                    capabilities,
                    runtime_available,
                    cuda: cuda_available,
                    estimated_size_bytes,
                    estimated_vram_gb,
                    cuda_recommended,
                    configured_reference: reference.clone(),
                    resolved_reference: Some(reference),
                    model_revision: None,
                    downloaded,
                    location,
                    size_bytes,
                    loaded: false,
                    loaded_count: 0,
                    can_download: false,
                    can_delete: false,
                    free_disk_bytes: None,
                    download_warning: None,
                    status: status.to_string(),
                    message: None,
                };
            }

            let resolved_reference = resolve_alias(&catalog, &backend, &reference);
            let gguf_spec = resolve_gguf_download_spec(&backend, &reference);
            let repo_id = is_valid_hf_repo_id(&resolved_reference)
                .then(|| resolved_reference.clone());
            let (estimated_size_bytes, estimated_vram_gb, cuda_recommended) =
                find_catalog_requirements(&catalog, &backend, &reference, &resolved_reference);

            let gguf_match = gguf_spec.as_ref().and_then(|spec| {
                let allow_any = !spec.target_dir_name.eq_ignore_ascii_case("transcribe");
                find_gguf_spec_on_disk(spec, search_dirs, allow_any)
            });
            let local_match = gguf_match
                .or_else(|| find_local_model_in_search_dirs(&reference, &resolved_reference, search_dirs))
                .or_else(|| find_transcribe_gguf_for_ref(&backend, &reference, search_dirs));
            let hf_match = repo_id
                .as_deref()
                .and_then(|id| hf_by_repo.get(&id.to_lowercase()).copied());

            let (downloaded, location, size_bytes, model_revision, can_delete) =
                if let Some(local_path) = local_match {
                    let size = dir_size_bytes(&local_path);
                    let is_gguf = local_path
                        .extension()
                        .and_then(|e| e.to_str())
                        .is_some_and(|e| e.eq_ignore_ascii_case("gguf"));
                    let rev = if is_gguf {
                        "gguf".to_string()
                    } else {
                        "local".to_string()
                    };
                    (
                        true,
                        Some(clean_path_string(&local_path)),
                        Some(size),
                        Some(rev),
                        is_gguf,
                    )
                } else if let Some(hf) = hf_match {
                    let rev = hf
                        .revision
                        .as_deref()
                        .unwrap_or(if hf.downloaded { "cached" } else { "not-downloaded" });
                    (
                        hf.downloaded,
                        Some(clean_path_string(&hf.location)),
                        Some(hf.size_bytes),
                        Some(format!("hf:{}@{}", hf.repo_id, rev)),
                        hf.downloaded,
                    )
                } else {
                    (
                        false,
                        None,
                        None,
                        repo_id
                            .as_deref()
                            .map(|id| format!("hf:{id}@not-downloaded")),
                        false,
                    )
                };

            let loaded = loaded_transcribe_model.is_some_and(|loaded_path| {
                location
                    .as_deref()
                    .is_some_and(|loc| loc.eq_ignore_ascii_case(loaded_path))
            });

            let status = if reference.is_empty() {
                "not-configured"
            } else if downloaded {
                "downloaded"
            } else if runtime_available {
                "not-downloaded"
            } else {
                "runtime-missing"
            };

            let can_dl = (gguf_spec.is_some() || repo_id.is_some()) && !downloaded;
            PythonModelInventoryItem {
                backend,
                display_name: req.display_name.clone(),
                package,
                capabilities,
                runtime_available,
                cuda: cuda_available,
                estimated_size_bytes,
                estimated_vram_gb,
                cuda_recommended,
                configured_reference: reference,
                resolved_reference: gguf_spec
                    .as_ref()
                    .map(|s| format!("{}/{}", s.repo_id, s.repo_file_path))
                    .or(Some(resolved_reference)),
                model_revision,
                downloaded,
                location,
                size_bytes,
                loaded,
                loaded_count: usize::from(loaded),
                can_download: can_dl,
                can_delete,
                free_disk_bytes: None,
                download_warning: None,
                status: status.to_string(),
                message: if can_dl && gguf_spec.is_some() {
                    Some("Ready to download official GGUF via native Rust.".to_string())
                } else if can_dl {
                    Some("Ready to download directly from Hugging Face via native Rust.".to_string())
                } else {
                    None
                },
            }
        })
        .collect()
}

pub fn native_backend_list(
    audiocpp_installed: bool,
    transcribe_installed: bool,
    cuda_available: bool,
) -> Vec<PythonModelBackendInfo> {
    let catalog = load_catalog();
    let mut keys: Vec<String> = catalog.backends.keys().cloned().collect();
    keys.sort();
    keys.into_iter()
        .map(|backend| {
            let meta = &catalog.backends[&backend];
            PythonModelBackendInfo {
                package: default_package_for_backend(&catalog, &backend),
                capabilities: meta.capabilities.clone(),
                available: is_backend_runtime_available(
                    &backend,
                    audiocpp_installed,
                    transcribe_installed,
                ),
                cuda: cuda_available,
                backend,
            }
        })
        .collect()
}

pub fn native_backend_manifest(
    audiocpp_installed: bool,
    transcribe_installed: bool,
    cuda_available: bool,
) -> Vec<PythonBackendManifestItem> {
    let catalog = load_catalog();
    let mut keys: Vec<String> = catalog.backends.keys().cloned().collect();
    keys.sort();
    keys.into_iter()
        .map(|backend| {
            let meta = &catalog.backends[&backend];
            let runtime = meta
                .runtime
                .clone()
                .unwrap_or_else(|| "audiocpp".to_string());
            let display_name = meta
                .display_name
                .clone()
                .unwrap_or_else(|| backend.clone());
            let model_count = catalog.models.get(&backend).map(|v| v.len()).unwrap_or(0);
            PythonBackendManifestItem {
                display_name,
                external: runtime == "remote-api",
                runtime,
                capabilities: meta.capabilities.clone(),
                package: default_package_for_backend(&catalog, &backend),
                available: is_backend_runtime_available(
                    &backend,
                    audiocpp_installed,
                    transcribe_installed,
                ),
                cuda: cuda_available,
                model_count,
                backend,
            }
        })
        .collect()
}

pub fn native_model_catalog(
    audiocpp_installed: bool,
    transcribe_installed: bool,
    cuda_available: bool,
) -> Vec<PythonModelCatalogItem> {
    let catalog = load_catalog();
    let mut backends: Vec<String> = catalog.models.keys().cloned().collect();
    backends.sort();
    let mut out = Vec::new();
    for backend in backends {
        let Some(entries) = catalog.models.get(&backend) else {
            continue;
        };
        let meta = catalog.backends.get(&backend);
        let capabilities = meta.map(|m| m.capabilities.clone()).unwrap_or_default();
        let package = default_package_for_backend(&catalog, &backend);
        let runtime_available =
            is_backend_runtime_available(&backend, audiocpp_installed, transcribe_installed);
        for entry in entries {
            let model_id = entry
                .model_id
                .clone()
                .unwrap_or_else(|| entry.value.clone());
            out.push(PythonModelCatalogItem {
                backend: backend.clone(),
                value: entry.value.clone(),
                model_id,
                label: entry.label.clone().unwrap_or_else(|| entry.value.clone()),
                group: entry.group.clone().unwrap_or_default(),
                description: entry.description.clone().unwrap_or_default(),
                recommended: entry.recommended.unwrap_or(false),
                license: entry.license.clone(),
                package: package.clone(),
                capabilities: capabilities.clone(),
                runtime_available,
                cuda: cuda_available,
                estimated_size_bytes: entry.estimated_size_bytes,
                estimated_vram_gb: entry.estimated_vram_gb,
                cuda_recommended: entry.cuda_recommended,
            });
        }
    }
    out
}

pub fn native_runtime_status(
    audiocpp_installed: bool,
    audiocpp_running: bool,
    transcribe_installed: bool,
    transcribe_loaded_model: Option<(String, bool, i32)>,
    transcribe_pid: Option<u32>,
    cuda_available: bool,
) -> PythonBackendRuntimeStatus {
    let adapters = native_backend_list(audiocpp_installed, transcribe_installed, cuda_available);
    let mut loaded_model_details = Vec::new();
    if let Some((model_path, use_gpu, gpu_device)) = transcribe_loaded_model {
        let label = Path::new(&model_path)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(&model_path)
            .to_string();
        let backend = if label.to_ascii_lowercase().contains("qwen") {
            "qwen3-asr"
        } else {
            "whisper"
        };
        loaded_model_details.push(PythonLoadedModelInfo {
            backend: backend.to_string(),
            model_path,
            label,
            use_gpu,
            gpu_device,
            estimated_vram_gb: None,
            last_used: None,
        });
    }

    PythonBackendRuntimeStatus {
        running: transcribe_pid.is_some() || audiocpp_running,
        pid: transcribe_pid,
        loaded_models: loaded_model_details.len(),
        protocol_version: 2,
        adapters,
        auto_start: true,
        restart_count: 0,
        last_error: None,
        last_started_at: None,
        cuda_memory: None,
        loaded_model_details,
    }
}

pub fn native_model_cache_summary(
    requests: &[ModelInventoryRequest],
    search_dirs: &[PathBuf],
    hf_hub_root: Option<&Path>,
) -> PythonModelCacheSummary {
    let catalog = load_catalog();
    let mut protected_folders = HashSet::new();
    for req in requests {
        let resolved = resolve_alias(&catalog, req.backend.trim(), req.model_path.trim());
        if is_valid_hf_repo_id(&resolved) {
            protected_folders.insert(format!("models--{}", resolved.replace('/', "--")).to_lowercase());
        }
    }

    let scanned = scan_hf_cache_entries(hf_hub_root, search_dirs);
    let mut total_bytes = 0u64;
    let mut reclaimable_bytes = 0u64;
    let mut entries = Vec::with_capacity(scanned.len());

    for entry in scanned {
        let protected = protected_folders.contains(&entry.folder_name.to_lowercase());
        let can_delete = !protected;
        total_bytes = total_bytes.saturating_add(entry.size_bytes);
        if can_delete {
            reclaimable_bytes = reclaimable_bytes.saturating_add(entry.size_bytes);
        }
        entries.push(PythonModelCacheEntry {
            repo_id: entry.repo_id,
            folder_name: entry.folder_name,
            location: clean_path_string(&entry.location),
            size_bytes: entry.size_bytes,
            downloaded: entry.downloaded,
            loaded: false,
            protected,
            can_delete,
            reason: if protected {
                "Configured model".to_string()
            } else {
                "Unused cache".to_string()
            },
        });
    }

    PythonModelCacheSummary {
        cache_root: hf_hub_root.map(clean_path_string),
        total_bytes,
        reclaimable_bytes,
        entries,
        deleted_count: 0,
        deleted_bytes: 0,
    }
}

pub fn native_delete_hf_cache_model(
    backend: &str,
    model_path: &str,
    search_dirs: &[PathBuf],
    hf_hub_root: Option<&Path>,
) -> Result<PythonModelOperationResult, String> {
    if let Some(spec) = resolve_gguf_download_spec(backend, model_path) {
        let allow_any = !spec.target_dir_name.eq_ignore_ascii_case("transcribe");
        if let Some(gguf_path) = find_gguf_spec_on_disk(&spec, search_dirs, allow_any) {
            if gguf_path.is_file() && !gguf_path.is_symlink() {
                fs::remove_file(&gguf_path)
                    .map_err(|e| format!("Failed to remove local GGUF model file: {e}"))?;
                return Ok(PythonModelOperationResult {
                    backend: backend.to_string(),
                    configured_reference: model_path.to_string(),
                    resolved_reference: Some(format!("{}/{}", spec.repo_id, spec.repo_file_path)),
                    downloaded: false,
                    already_present: false,
                    deleted: true,
                    location: None,
                    size_bytes: None,
                    message: "Local GGUF model removed".to_string(),
                });
            }
        }
    }

    let catalog = load_catalog();
    let resolved = resolve_alias(&catalog, backend.trim(), model_path.trim());
    if !is_valid_hf_repo_id(&resolved) {
        return Err(
            "Only Hugging Face cache entries can be removed automatically; local model paths are kept intact"
                .to_string(),
        );
    }

    let folder_name = format!("models--{}", resolved.replace('/', "--"));
    let scanned = scan_hf_cache_entries(hf_hub_root, search_dirs);
    let target = scanned
        .into_iter()
        .find(|entry| entry.folder_name.eq_ignore_ascii_case(&folder_name));

    let Some(entry) = target else {
        return Ok(PythonModelOperationResult {
            backend: backend.to_string(),
            configured_reference: model_path.to_string(),
            resolved_reference: Some(resolved),
            downloaded: false,
            already_present: false,
            deleted: false,
            location: None,
            size_bytes: None,
            message: "Model was not present in the Hugging Face cache".to_string(),
        });
    };

    if entry.location.is_symlink() || !entry.location.is_dir() {
        return Err("Refusing to remove a non-directory Hugging Face cache entry".to_string());
    }

    fs::remove_dir_all(&entry.location)
        .map_err(|e| format!("Failed to remove Hugging Face cache entry: {e}"))?;

    Ok(PythonModelOperationResult {
        backend: backend.to_string(),
        configured_reference: model_path.to_string(),
        resolved_reference: Some(resolved),
        downloaded: false,
        already_present: false,
        deleted: true,
        location: None,
        size_bytes: None,
        message: "Model cache entry removed".to_string(),
    })
}

pub fn native_prune_hf_cache(
    requests: &[ModelInventoryRequest],
    search_dirs: &[PathBuf],
    hf_hub_root: Option<&Path>,
) -> Result<PythonModelCacheSummary, String> {
    let summary = native_model_cache_summary(requests, search_dirs, hf_hub_root);
    let mut deleted_count = 0usize;
    let mut deleted_bytes = 0u64;

    for entry in &summary.entries {
        if !entry.can_delete {
            continue;
        }
        let path = Path::new(&entry.location);
        if path.is_dir() && !path.is_symlink() && fs::remove_dir_all(path).is_ok() {
            deleted_count += 1;
            deleted_bytes = deleted_bytes.saturating_add(entry.size_bytes);
        }
    }

    let mut refreshed = native_model_cache_summary(requests, search_dirs, hf_hub_root);
    refreshed.deleted_count = deleted_count;
    refreshed.deleted_bytes = deleted_bytes;
    Ok(refreshed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scans_hf_cache_and_extra_local_dirs_without_python() {
        let temp = tempfile::tempdir().expect("tempdir");
        let hf_hub = temp.path().join("hf").join("hub");
        let snapshot = hf_hub
            .join("models--fishaudio--s2-pro")
            .join("snapshots")
            .join("abc123");
        fs::create_dir_all(&snapshot).expect("create snapshot");
        fs::write(snapshot.join("config.json"), b"{}").expect("write config");
        fs::create_dir_all(hf_hub.join("models--fishaudio--s2-pro").join("refs"))
            .expect("create refs");
        fs::write(
            hf_hub
                .join("models--fishaudio--s2-pro")
                .join("refs")
                .join("main"),
            b"abc123",
        )
        .expect("write ref");

        let extra_models = temp.path().join("subtitles_models");
        let qwen_dir = extra_models.join("Qwen3-ASR-0.6B");
        fs::create_dir_all(&qwen_dir).expect("create qwen dir");
        fs::write(qwen_dir.join("model.safetensors"), b"weights").expect("write weights");

        let drama_dir = extra_models.join("Drama-3-GGUF");
        fs::create_dir_all(&drama_dir).expect("create drama dir");
        fs::write(drama_dir.join("drama-3-q2.gguf"), b"GGUF").expect("write gguf");

        let resolved_hf = resolve_hf_hub_cache_root(Some(&temp.path().join("hf")));
        assert_eq!(
            resolved_hf.as_deref(),
            Some(PathBuf::from(clean_path_string(&fs::canonicalize(&hf_hub).unwrap())).as_path())
        );

        let requests = vec![
            ModelInventoryRequest {
                backend: "fish-speech".to_string(),
                display_name: "Fish S2 Pro".to_string(),
                model_path: "fishaudio/s2-pro".to_string(),
            },
            ModelInventoryRequest {
                backend: "qwen3-asr".to_string(),
                display_name: "Qwen3-ASR 0.6B (local)".to_string(),
                model_path: "models\\Qwen3-ASR-0.6B".to_string(),
            },
            ModelInventoryRequest {
                backend: "audiocpp".to_string(),
                display_name: "Drama 3".to_string(),
                model_path: "drama-3".to_string(),
            },
            ModelInventoryRequest {
                backend: "voxcpm".to_string(),
                display_name: "VoxCPM 2".to_string(),
                model_path: "openbmb/VoxCPM2".to_string(),
            },
        ];

        let items = native_model_inventory(
            &requests,
            &[extra_models.clone()],
            resolved_hf.as_deref(),
            true,
            true,
            true,
            None,
        );
        assert_eq!(items.len(), 4);
        assert!(items[0].downloaded);
        assert_eq!(items[0].status, "downloaded");
        assert!(items[1].downloaded);
        assert!(items[2].downloaded);
        assert!(!items[3].downloaded);
        assert_eq!(items[3].status, "not-downloaded");

        let catalog_items = native_model_catalog(true, true, false);
        assert!(catalog_items.iter().any(|c| c.backend == "whisper"));
        assert!(catalog_items.iter().any(|c| c.backend == "audiocpp"));

        let cache_summary =
            native_model_cache_summary(&requests, &[extra_models], resolved_hf.as_deref());
        assert_eq!(cache_summary.entries.len(), 1);
        assert_eq!(cache_summary.entries[0].repo_id, "fishaudio/s2-pro");
        assert!(cache_summary.entries[0].protected);
    }

    #[test]
    fn resolves_official_gguf_catalog_specs_detects_on_disk_and_deletes() {
        let vox = resolve_gguf_download_spec("voxcpm", "openbmb/VoxCPM2").expect("voxcpm spec");
        assert_eq!(vox.repo_id, "audio-cpp/audio.cpp-gguf");
        assert_eq!(vox.repo_file_path, "VoxCPM2-GGUF/voxcpm2-q8_0.gguf");
        assert_eq!(vox.target_dir_name, "VoxCPM2-GGUF");
        assert_eq!(vox.local_filename, "voxcpm2-q8_0.gguf");

        let fish =
            resolve_gguf_download_spec("fish-speech", "fishaudio/s2-pro").expect("fish spec");
        assert_eq!(fish.repo_id, "audio-cpp/audio.cpp-gguf");
        assert_eq!(
            fish.repo_file_path,
            "Fish-Audio-S2-Pro-GGUF/fish-audio-s2-pro-q8_0.gguf"
        );

        let dots = resolve_gguf_download_spec("dots-tts", "dots-studio/dots.tts-mf")
            .expect("dots.tts spec");
        assert_eq!(dots.repo_id, "audio-cpp/audio.cpp-gguf");
        assert_eq!(dots.repo_file_path, "DotTTS-MF-GGUF/dots-tts-mf-q8_0.gguf");

        let whisper_med = resolve_gguf_download_spec("whisper", "medium").expect("whisper medium");
        assert_eq!(whisper_med.repo_id, "handy-computer/whisper-medium-gguf");
        assert_eq!(whisper_med.repo_file_path, "whisper-medium-Q8_0.gguf");
        assert_eq!(whisper_med.target_dir_name, "transcribe");

        let parakeet = resolve_gguf_download_spec("parakeet", "parakeet-ultra").expect("parakeet ultra");
        assert_eq!(parakeet.repo_id, "handy-computer/parakeet-ultra-gguf");
        assert_eq!(parakeet.repo_file_path, "parakeet-ultra-Q8_0.gguf");
        assert_eq!(parakeet.target_dir_name, "transcribe");

        let cohere =
            resolve_gguf_download_spec("cohere-transcribe", "cohere-transcribe-03-2026")
                .expect("cohere spec");
        assert_eq!(cohere.repo_id, "handy-computer/cohere-transcribe-03-2026-gguf");
        assert_eq!(cohere.target_dir_name, "transcribe");

        let temp = tempfile::tempdir().expect("temp dir");
        let models_root = temp.path().join("models");
        let vox_dir = models_root.join(&vox.target_dir_name);
        fs::create_dir_all(&vox_dir).expect("mkdir vox");
        let vox_gguf = vox_dir.join(&vox.local_filename);
        fs::write(&vox_gguf, b"GGUF").expect("write vox gguf");

        let transcribe_dir = models_root.join("transcribe");
        fs::create_dir_all(&transcribe_dir).expect("mkdir transcribe");
        let whisper_gguf = transcribe_dir.join(&whisper_med.local_filename);
        fs::write(&whisper_gguf, b"GGUF").expect("write whisper gguf");

        let requests = vec![
            ModelInventoryRequest {
                backend: "voxcpm".to_string(),
                display_name: "VoxCPM 2".to_string(),
                model_path: "openbmb/VoxCPM2".to_string(),
            },
            ModelInventoryRequest {
                backend: "whisper".to_string(),
                display_name: "Whisper medium".to_string(),
                model_path: "medium".to_string(),
            },
        ];

        let items = native_model_inventory(
            &requests,
            &[models_root.clone()],
            None,
            true,
            true,
            true,
            None,
        );
        assert!(items[0].downloaded);
        assert_eq!(items[0].model_revision.as_deref(), Some("gguf"));
        assert!(items[0].can_delete);
        assert!(items[1].downloaded);
        assert_eq!(items[1].model_revision.as_deref(), Some("gguf"));
        assert!(items[1].can_delete);

        let del_res = native_delete_hf_cache_model(
            "voxcpm",
            "openbmb/VoxCPM2",
            &[models_root.clone()],
            None,
        )
        .expect("delete local gguf");
        assert!(del_res.deleted);
        assert!(!vox_gguf.exists());
    }
}
