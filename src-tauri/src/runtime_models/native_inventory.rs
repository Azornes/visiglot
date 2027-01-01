use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use serde::Deserialize;

use super::{
    ModelInventoryRequest, ModelQuantOption, PythonBackendRuntimeStatus, PythonCudaMemoryStatus,
    PythonLoadedModelInfo, PythonModelBackendInfo, PythonModelCacheEntry, PythonModelCacheSummary,
    PythonModelCatalogItem, PythonModelInventoryItem, PythonModelOperationResult,
};
use crate::audiocpp::process::inspect_drama3_gguf_models_in_dirs;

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
struct CatalogQuantEntry {
    filename: String,
    size_bytes: u64,
    #[serde(default)]
    sha256: Option<String>,
}

#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CatalogGgufCompanionFile {
    pub repo_file_path: String,
    pub local_filename: String,
    #[serde(default)]
    pub size_bytes: Option<u64>,
    #[serde(default)]
    pub sha256: Option<String>,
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
    gguf_companion_files: Vec<CatalogGgufCompanionFile>,
    #[serde(default)]
    revision: Option<String>,
    #[serde(default)]
    #[cfg_attr(not(test), allow(dead_code))]
    previous_revisions: Vec<String>,
    #[serde(default)]
    sha256: Option<String>,
    #[serde(default)]
    default_quant: Option<String>,
    #[serde(default)]
    quants: HashMap<String, CatalogQuantEntry>,
    #[serde(default)]
    parameters: Option<String>,
    #[serde(default)]
    languages: Vec<String>,
    #[serde(default)]
    streaming: bool,
    #[serde(default)]
    perf_accel: Option<f32>,
    #[serde(default)]
    perf_cpu: Option<f32>,
    #[serde(default)]
    accuracy: HashMap<String, f32>,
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
    #[serde(default)]
    model_capabilities: Option<serde_json::Value>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GgufCompanionSpec {
    pub repo_file_path: String,
    pub local_filename: String,
    pub size_bytes: Option<u64>,
    pub sha256: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GgufDownloadSpec {
    pub repo_id: String,
    pub repo_file_path: String,
    pub target_dir_name: String,
    pub local_filename: String,
    pub revision: Option<String>,
    pub sha256: Option<String>,
    pub companion_files: Vec<GgufCompanionSpec>,
}

/// Returns `true` if a locally cached HF snapshot revision matches the catalog's current
/// revision or any of its `previous_revisions`.
#[allow(dead_code)]
pub fn is_known_catalog_revision(
    revision: Option<&str>,
    current: Option<&str>,
    previous_revisions: &[String],
) -> bool {
    let Some(rev) = revision.map(str::trim).filter(|s| !s.is_empty()) else {
        return false;
    };
    if current
        .map(str::trim)
        .is_some_and(|cur| cur.eq_ignore_ascii_case(rev))
    {
        return true;
    }
    previous_revisions
        .iter()
        .any(|p| p.trim().eq_ignore_ascii_case(rev))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CatalogBackendMeta {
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
    crate::runtime_utils::strip_verbatim_path_prefix(&raw).to_string()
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

    for env_key in [
        "VISIGLOT_HF_CACHE_DIR",
        "HUGGINGFACE_HUB_CACHE",
        "HF_HUB_CACHE",
    ] {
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
    let backend_trimmed = backend.trim();
    let ref_trimmed = reference.trim();
    let resolved = resolve_alias(&catalog, backend_trimmed, ref_trimmed);
    resolve_catalog_hf_repo_id(&catalog, backend_trimmed, ref_trimmed, &resolved)
}

fn quant_display_rank(quant: &str) -> usize {
    match quant.trim().to_ascii_uppercase().as_str() {
        "Q4_K_M" => 0,
        "Q5_K_M" => 1,
        "Q6_K" => 2,
        "Q8_0" => 3,
        "F16" => 4,
        "BF16" => 5,
        "F32" => 6,
        _ => 99,
    }
}

fn quant_search_rank(quant: &str) -> usize {
    match quant.trim().to_ascii_uppercase().as_str() {
        "Q8_0" => 0,
        "Q6_K" => 1,
        "Q5_K_M" => 2,
        "Q4_K_M" => 3,
        "F16" => 4,
        "BF16" => 5,
        "F32" => 6,
        _ => 99,
    }
}

fn collect_entry_quants(entry: &CatalogModelEntry) -> Vec<ModelQuantOption> {
    let mut quants: Vec<ModelQuantOption> = entry
        .quants
        .iter()
        .filter(|(_, q)| !q.filename.trim().is_empty())
        .map(|(name, q)| ModelQuantOption {
            quant: name.clone(),
            filename: q.filename.trim().to_string(),
            size_bytes: q.size_bytes,
            sha256: q
                .sha256
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string),
        })
        .collect();
    quants.sort_by(|a, b| {
        quant_display_rank(&a.quant)
            .cmp(&quant_display_rank(&b.quant))
            .then_with(|| a.quant.cmp(&b.quant))
    });
    quants
}

fn find_catalog_entry<'a>(
    catalog: &'a CatalogFile,
    backend: &str,
    reference: &str,
) -> Option<&'a CatalogModelEntry> {
    let backend_trimmed = backend.trim();
    let ref_trimmed = reference.trim();
    if backend_trimmed.is_empty() || ref_trimmed.is_empty() {
        return None;
    }
    catalog
        .models
        .get(backend_trimmed)?
        .iter()
        .find(|item| item.value.eq_ignore_ascii_case(ref_trimmed))
}

/// Resolves an official single-file GGUF download specification from `catalog.json`
/// (`audio-cpp/audio.cpp-gguf`, `handy-computer/*-gguf`, etc.) when defined for `(backend, reference)`.
pub fn resolve_gguf_download_spec(backend: &str, reference: &str) -> Option<GgufDownloadSpec> {
    resolve_gguf_download_spec_with_quant(backend, reference, None)
}

/// Resolves a GGUF download specification for a specific quantization tier (e.g. `Q4_K_M`, `Q8_0`, `F16`).
/// Falls back to the catalog entry's default file when `quant` is `None` or blank.
pub fn resolve_gguf_download_spec_with_quant(
    backend: &str,
    reference: &str,
    quant: Option<&str>,
) -> Option<GgufDownloadSpec> {
    let catalog = load_catalog();
    let entry = find_catalog_entry(&catalog, backend, reference)?;
    let repo_id = entry.gguf_repo.as_deref()?.trim();
    let target_dir_name = entry.gguf_target_dir.as_deref()?.trim();
    if repo_id.is_empty() || target_dir_name.is_empty() {
        return None;
    }

    let requested_quant = quant.map(str::trim).filter(|s| !s.is_empty());
    let (repo_file_path, sha256) = if let Some(q_name) = requested_quant {
        let (_, q_entry) = entry
            .quants
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case(q_name))?;
        (
            q_entry.filename.trim().to_string(),
            q_entry
                .sha256
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string),
        )
    } else {
        let path = entry.gguf_file.as_deref()?.trim();
        if path.is_empty() {
            return None;
        }
        (
            path.to_string(),
            entry
                .sha256
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string),
        )
    };

    let local_filename = repo_file_path
        .rsplit('/')
        .next()
        .map(str::trim)
        .filter(|s| !s.is_empty())?
        .to_string();
    let companion_files = entry
        .gguf_companion_files
        .iter()
        .filter(|c| !c.repo_file_path.trim().is_empty() && !c.local_filename.trim().is_empty())
        .map(|c| GgufCompanionSpec {
            repo_file_path: c.repo_file_path.trim().to_string(),
            local_filename: c.local_filename.trim().to_string(),
            size_bytes: c.size_bytes,
            sha256: c
                .sha256
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string),
        })
        .collect();
    Some(GgufDownloadSpec {
        repo_id: repo_id.to_string(),
        repo_file_path,
        target_dir_name: target_dir_name.to_string(),
        local_filename,
        revision: entry
            .revision
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string),
        sha256,
        companion_files,
    })
}

/// Returns ordered `(quant_label, local_filename)` candidates for a model entry
/// so runtime loaders and inventory detection recognize every installed quantization.
pub fn list_gguf_candidate_filenames(
    backend: &str,
    reference: &str,
) -> Vec<(Option<String>, String)> {
    let catalog = load_catalog();
    let Some(entry) = find_catalog_entry(&catalog, backend, reference) else {
        return Vec::new();
    };
    let mut out: Vec<(Option<String>, String)> = Vec::new();
    let mut seen = HashSet::new();

    if let Some(default_file) = entry
        .gguf_file
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        && let Some(fname) = default_file
            .rsplit('/')
            .next()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        && seen.insert(fname.to_ascii_lowercase())
    {
        let label = entry
            .default_quant
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .or_else(|| {
                entry
                    .quants
                    .iter()
                    .find(|(_, q)| q.filename.eq_ignore_ascii_case(default_file))
                    .map(|(k, _)| k.clone())
            });
        out.push((label, fname.to_string()));
    }

    let mut alt_quants: Vec<(&String, &CatalogQuantEntry)> = entry.quants.iter().collect();
    alt_quants.sort_by(|a, b| {
        quant_search_rank(a.0)
            .cmp(&quant_search_rank(b.0))
            .then_with(|| a.0.cmp(b.0))
    });
    for (q_name, q_entry) in alt_quants {
        if let Some(fname) = q_entry
            .filename
            .rsplit('/')
            .next()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            && seen.insert(fname.to_ascii_lowercase())
        {
            out.push((Some(q_name.clone()), fname.to_string()));
        }
    }
    out
}

fn find_gguf_any_quant_on_disk(
    backend: &str,
    reference: &str,
    target_dir_name: &str,
    search_dirs: &[PathBuf],
    allow_any_gguf_in_target_dir: bool,
) -> Option<(Option<String>, PathBuf)> {
    let candidates = list_gguf_candidate_filenames(backend, reference);
    for (quant_label, local_filename) in candidates {
        let probe_spec = GgufDownloadSpec {
            repo_id: String::new(),
            repo_file_path: String::new(),
            target_dir_name: target_dir_name.to_string(),
            local_filename,
            revision: None,
            sha256: None,
            companion_files: Vec::new(),
        };
        if let Some(path) = find_gguf_spec_on_disk(&probe_spec, search_dirs, false) {
            return Some((quant_label, path));
        }
    }
    if allow_any_gguf_in_target_dir
        && let Some(spec) = resolve_gguf_download_spec(backend, reference)
    {
        return find_gguf_spec_on_disk(&spec, search_dirs, true).map(|p| (None, p));
    }
    None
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
            if allow_any_gguf_in_target_dir
                && folder.is_dir()
                && let Ok(entries) = fs::read_dir(&folder)
            {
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
    None
}

pub(crate) fn snapshot_has_files(snapshot: &Path) -> bool {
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

pub(crate) fn inspect_hf_repo_dir(
    repo_dir: &Path,
    folder_name: &str,
) -> Option<ScannedHfCacheEntry> {
    let encoded = folder_name.strip_prefix("models--")?;
    if !encoded.contains("--") {
        return None;
    }
    let repo_id = encoded.replacen("--", "/", 1);
    let snapshots = repo_dir.join("snapshots");
    let mut downloaded = false;
    let mut snapshot_names = Vec::new();
    if snapshots.is_dir()
        && let Ok(entries) = fs::read_dir(&snapshots)
    {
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
        size_bytes: crate::runtime_utils::dir_size_bytes_bounded(repo_dir, None),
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
    dirs.sort_by_key(|a| a.0.to_lowercase());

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
    if let Ok(path) = super::find_catalog_path()
        && let Ok(content) = fs::read_to_string(&path)
        && let Ok(parsed) = serde_json::from_str::<CatalogFile>(&content)
    {
        return parsed;
    }
    serde_json::from_str::<CatalogFile>(EMBEDDED_CATALOG_JSON).unwrap_or(CatalogFile {
        models: HashMap::new(),
        backends: HashMap::new(),
    })
}

pub(crate) fn load_catalog_hf_repo_map() -> HashMap<String, Vec<String>> {
    let catalog = load_catalog();
    let mut map: HashMap<String, Vec<String>> = HashMap::new();
    for entries in catalog.models.values() {
        for entry in entries {
            if let Some(model_id) = entry.model_id.as_deref().map(str::trim)
                && is_valid_hf_repo_id(model_id)
            {
                let key = model_id.to_lowercase();
                let candidates = map.entry(key).or_default();
                let val_lower = entry.value.trim().to_ascii_lowercase();
                if !val_lower.is_empty()
                    && !val_lower.ends_with("-gguf")
                    && !candidates.contains(&val_lower)
                {
                    candidates.push(val_lower);
                }
                if let Some((_, repo_leaf)) = model_id.split_once('/') {
                    let leaf_lower = repo_leaf.trim().to_ascii_lowercase();
                    if !leaf_lower.is_empty()
                        && !leaf_lower.ends_with("-gguf")
                        && !candidates.contains(&leaf_lower)
                    {
                        candidates.push(leaf_lower);
                    }
                }
            }
            if let Some(caps) = entry.model_capabilities.as_ref()
                && let Some(companions) = caps.get("hfCompanionRepos").and_then(|v| v.as_array())
            {
                for comp in companions {
                    if let Some(repo_id) = comp.get("repoId").and_then(|v| v.as_str()).map(str::trim)
                        && is_valid_hf_repo_id(repo_id)
                    {
                        let key = repo_id.to_lowercase();
                        let candidates = map.entry(key).or_default();
                        if let Some((_, repo_leaf)) = repo_id.split_once('/') {
                            let leaf_lower = repo_leaf.trim().to_ascii_lowercase();
                            if !leaf_lower.is_empty()
                                && !leaf_lower.ends_with("-gguf")
                                && !candidates.contains(&leaf_lower)
                            {
                                candidates.push(leaf_lower);
                            }
                        }
                    }
                }
            }
        }
    }
    map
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
    if matches!(backend, "whisper" | "crisperwhisper")
        && let Some(entries) = catalog.models.get(backend)
    {
        for entry in entries {
            if entry.value.eq_ignore_ascii_case(reference)
                && let Some(model_id) = &entry.model_id
                && model_id != &entry.value
            {
                return model_id.clone();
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
        "whisper"
            | "cohere-transcribe"
            | "parakeet"
            | "canary"
            | "nemotron-asr"
            | "voxtral"
            | "sensevoice"
            | "gigaam"
            | "granite-speech"
            | "moonshine"
            | "funasr-nano"
            | "medasr"
            | "diarize"
            | "turn-detection"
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

/// Returns all unique `(backend, value, local_filename)` entries configured in `catalog.json`
/// for `transcribe_cpp` models (skipping Whisper alias duplicates like `large`/`turbo`).
pub fn list_transcribe_cpp_catalog_entries() -> Vec<(String, String, String)> {
    let catalog = load_catalog();
    let mut out = Vec::new();
    let mut seen_filenames = HashSet::new();
    for (backend, entries) in &catalog.models {
        if !is_transcribe_cpp_catalog_backend(&catalog, backend) {
            continue;
        }
        for entry in entries {
            if let Some(repo_file) = entry.gguf_file.as_deref()
                && let Some(fname) = repo_file
                    .rsplit('/')
                    .next()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                && seen_filenames.insert(fname.to_ascii_lowercase())
            {
                out.push((backend.clone(), entry.value.clone(), fname.to_string()));
            }
        }
    }
    out.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.cmp(&b.1)));
    out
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
        _ => audiocpp_installed,
    }
}

fn find_transcribe_gguf_for_ref(
    backend: &str,
    reference: &str,
    search_dirs: &[PathBuf],
) -> Option<PathBuf> {
    let spec = resolve_gguf_download_spec(backend, reference)?;
    if !spec.target_dir_name.eq_ignore_ascii_case("transcribe") {
        return None;
    }
    find_gguf_spec_on_disk(&spec, search_dirs, false)
}

fn is_shared_gguf_target_dir(catalog: &CatalogFile, target_dir_name: &str) -> bool {
    let mut count = 0usize;
    for entries in catalog.models.values() {
        for entry in entries {
            if entry
                .gguf_target_dir
                .as_deref()
                .is_some_and(|d| d.trim().eq_ignore_ascii_case(target_dir_name))
            {
                count += 1;
                if count > 1 {
                    return true;
                }
            }
        }
    }
    false
}

fn check_gguf_companions_on_disk(parent_dir: &Path, spec: &GgufDownloadSpec) -> Option<u64> {
    let mut total = 0u64;
    for companion in &spec.companion_files {
        let comp_path = parent_dir.join(&companion.local_filename);
        let meta = fs::metadata(&comp_path).ok()?;
        if !meta.is_file() || meta.len() == 0 {
            return None;
        }
        total = total.saturating_add(meta.len());
    }
    Some(total)
}

fn protected_filenames_in_shared_gguf_dir(
    catalog: &CatalogFile,
    deleting_backend: &str,
    deleting_model_path: &str,
    target_dir_name: &str,
    parent_dir: &Path,
) -> Vec<(String, HashSet<String>)> {
    let mut out = Vec::new();
    for (other_backend, entries) in &catalog.models {
        for entry in entries {
            if other_backend.eq_ignore_ascii_case(deleting_backend)
                && entry.value.eq_ignore_ascii_case(deleting_model_path)
            {
                continue;
            }
            let Some(other_dir) = entry.gguf_target_dir.as_deref() else {
                continue;
            };
            if !other_dir.trim().eq_ignore_ascii_case(target_dir_name) {
                continue;
            }
            let Some(other_spec) = resolve_gguf_download_spec(other_backend, &entry.value) else {
                continue;
            };
            let main_path = parent_dir.join(&other_spec.local_filename);
            if !main_path.is_file() {
                continue;
            }
            if !other_spec.companion_files.is_empty()
                && check_gguf_companions_on_disk(parent_dir, &other_spec).is_none()
            {
                continue;
            }
            let mut files = HashSet::new();
            files.insert(other_spec.local_filename.to_ascii_lowercase());
            for c in &other_spec.companion_files {
                files.insert(c.local_filename.to_ascii_lowercase());
            }
            out.push((entry.value.clone(), files));
        }
    }
    out
}

fn resolve_catalog_hf_repo_id(
    catalog: &CatalogFile,
    backend: &str,
    reference: &str,
    resolved_reference: &str,
) -> Option<String> {
    if is_valid_hf_repo_id(resolved_reference) {
        return Some(resolved_reference.to_string());
    }
    let entry = find_catalog_entry(catalog, backend, reference)?;
    let model_id = entry.model_id.as_deref()?.trim();
    is_valid_hf_repo_id(model_id).then(|| model_id.to_string())
}

fn find_local_hf_repo_dir_in_search_dirs(
    hf_repo_id: &str,
    search_dirs: &[PathBuf],
) -> Option<PathBuf> {
    let (_, repo_name) = hf_repo_id.split_once('/')?;
    for dir in search_dirs {
        let candidate = dir.join(repo_name);
        if candidate.is_dir() && snapshot_has_files(&candidate) {
            let lower_name = candidate
                .file_name()
                .and_then(|n| n.to_str())
                .map(|n| n.to_ascii_lowercase())
                .unwrap_or_default();
            if !lower_name.ends_with("-gguf") {
                return Some(PathBuf::from(clean_path_string(&candidate)));
            }
        }
    }
    None
}

fn resolve_hf_cache_state(
    hf_repo_id: Option<&str>,
    hf_by_repo: &HashMap<String, &ScannedHfCacheEntry>,
    search_dirs: &[PathBuf],
    allow_local_repo_clone: bool,
) -> (bool, Option<String>, Option<String>, Option<u64>) {
    let Some(repo_id) = hf_repo_id else {
        return (false, None, None, None);
    };
    if let Some(hf) = hf_by_repo.get(&repo_id.to_lowercase()).copied()
        && hf.downloaded
    {
        return (
            true,
            Some(hf.repo_id.clone()),
            Some(clean_path_string(&hf.location)),
            Some(hf.size_bytes),
        );
    }
    if allow_local_repo_clone
        && let Some(local_repo) = find_local_hf_repo_dir_in_search_dirs(repo_id, search_dirs)
    {
        let size = crate::runtime_utils::dir_size_bytes_bounded(&local_repo, None);
        return (
            true,
            Some(repo_id.to_string()),
            Some(clean_path_string(&local_repo)),
            Some(size),
        );
    }
    (false, Some(repo_id.to_string()), None, None)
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

            if backend == "audiocpp" && reference.eq_ignore_ascii_case("drama-3") {
                let (estimated_size_bytes, estimated_vram_gb, cuda_recommended) =
                    find_catalog_requirements(&catalog, &backend, &reference, &reference);
                let drama_hf_repo =
                    resolve_catalog_hf_repo_id(&catalog, &backend, &reference, &reference);
                let (
                    hf_cache_downloaded,
                    hf_cache_repo_id,
                    hf_cache_location,
                    hf_cache_size_bytes,
                ) = resolve_hf_cache_state(
                    drama_hf_repo.as_deref(),
                    &hf_by_repo,
                    search_dirs,
                    true,
                );
                let downloaded = !drama_ggufs.is_empty();
                let location = drama_ggufs.first().map(|entry| entry.path.clone());
                let size_bytes = downloaded.then(|| {
                    drama_ggufs
                        .iter()
                        .map(|entry| entry.size_bytes)
                        .sum::<u64>()
                });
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
                    model_revision: downloaded.then(|| "gguf".to_string()),
                    installed_quant: None,
                    available_quants: Vec::new(),
                    downloaded,
                    location,
                    size_bytes,
                    hf_cache_downloaded,
                    hf_cache_repo_id,
                    hf_cache_location,
                    hf_cache_size_bytes,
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
            let available_quants = find_catalog_entry(&catalog, &backend, &reference)
                .map(collect_entry_quants)
                .unwrap_or_default();
            let repo_id =
                is_valid_hf_repo_id(&resolved_reference).then(|| resolved_reference.clone());
            let catalog_hf_repo =
                resolve_catalog_hf_repo_id(&catalog, &backend, &reference, &resolved_reference);
            let (estimated_size_bytes, estimated_vram_gb, cuda_recommended) =
                find_catalog_requirements(&catalog, &backend, &reference, &resolved_reference);

            let has_companions = gguf_spec
                .as_ref()
                .is_some_and(|spec| !spec.companion_files.is_empty());
            let gguf_match = gguf_spec.as_ref().and_then(|spec| {
                let allow_any = !spec.target_dir_name.eq_ignore_ascii_case("transcribe")
                    && backend != "audiocpp"
                    && !is_shared_gguf_target_dir(&catalog, &spec.target_dir_name);
                find_gguf_any_quant_on_disk(
                    &backend,
                    &reference,
                    &spec.target_dir_name,
                    search_dirs,
                    allow_any,
                )
            });
            let (installed_quant, gguf_path, gguf_companion_bytes) = match gguf_match {
                Some((q, p)) => {
                    if let Some(spec) = gguf_spec.as_ref()
                        && has_companions
                    {
                        if let Some(parent) = p.parent()
                            && let Some(cbytes) = check_gguf_companions_on_disk(parent, spec)
                        {
                            (q, Some(p), cbytes)
                        } else {
                            (None, None, 0u64)
                        }
                    } else {
                        (q, Some(p), 0u64)
                    }
                }
                None => (None, None, 0u64),
            };
            let local_match = gguf_path
                .or_else(|| {
                    if gguf_spec.is_some() {
                        let direct = Path::new(&reference);
                        if direct.is_absolute() && direct.exists() {
                            return Some(PathBuf::from(clean_path_string(direct)));
                        }
                        return None;
                    }
                    find_local_model_in_search_dirs(&reference, &resolved_reference, search_dirs)
                })
                .or_else(|| find_transcribe_gguf_for_ref(&backend, &reference, search_dirs));
            let hf_match = catalog_hf_repo
                .as_deref()
                .and_then(|id| hf_by_repo.get(&id.to_lowercase()).copied());
            let (hf_cache_downloaded, hf_cache_repo_id, hf_cache_location, hf_cache_size_bytes) =
                resolve_hf_cache_state(
                    catalog_hf_repo.as_deref(),
                    &hf_by_repo,
                    search_dirs,
                    gguf_spec.is_some(),
                );

            let (downloaded, location, size_bytes, model_revision, can_delete) =
                if let Some(local_path) = local_match {
                    let size = crate::runtime_utils::dir_size_bytes_bounded(&local_path, None)
                        .saturating_add(gguf_companion_bytes);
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
                } else if gguf_spec.is_none()
                    && let Some(hf) = hf_match
                {
                    let rev = hf.revision.as_deref().unwrap_or(if hf.downloaded {
                        "cached"
                    } else {
                        "not-downloaded"
                    });
                    (
                        hf.downloaded,
                        Some(clean_path_string(&hf.location)),
                        Some(hf.size_bytes),
                        Some(format!("hf:{}@{}", hf.repo_id, rev)),
                        hf.downloaded,
                    )
                } else {
                    let rev = if let Some(hf) = hf_match {
                        let r = hf.revision.as_deref().unwrap_or(if hf.downloaded {
                            "cached"
                        } else {
                            "not-downloaded"
                        });
                        Some(format!("hf:{}@{}", hf.repo_id, r))
                    } else {
                        catalog_hf_repo
                            .as_deref()
                            .map(|id| format!("hf:{id}@not-downloaded"))
                    };
                    (false, None, None, rev, false)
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
                installed_quant,
                available_quants,
                downloaded,
                location,
                size_bytes,
                hf_cache_downloaded,
                hf_cache_repo_id,
                hf_cache_location,
                hf_cache_size_bytes,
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
                    Some(
                        "Ready to download directly from Hugging Face via native Rust.".to_string(),
                    )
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
                parameters: entry.parameters.clone(),
                languages: entry.languages.clone(),
                streaming: entry.streaming,
                perf_accel: entry.perf_accel,
                perf_cpu: entry.perf_cpu,
                accuracy: entry.accuracy.clone(),
                default_quant: entry.default_quant.clone(),
                quants: collect_entry_quants(entry),
                model_capabilities: entry.model_capabilities.clone(),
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
    cuda_memory: Option<PythonCudaMemoryStatus>,
) -> PythonBackendRuntimeStatus {
    let adapters = native_backend_list(audiocpp_installed, transcribe_installed, cuda_available);
    let mut loaded_model_details = Vec::new();
    if let Some((model_path, use_gpu, gpu_device)) = transcribe_loaded_model {
        let label = Path::new(&model_path)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(&model_path)
            .to_string();
        let backend = crate::speech::SpeechManager::canonical_provider_for_gguf_model(&label);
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
        cuda_memory,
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
            protected_folders
                .insert(format!("models--{}", resolved.replace('/', "--")).to_lowercase());
        }
        if let Some(hf_repo) =
            resolve_catalog_hf_repo_id(&catalog, req.backend.trim(), req.model_path.trim(), &resolved)
        {
            protected_folders
                .insert(format!("models--{}", hf_repo.replace('/', "--")).to_lowercase());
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
    native_delete_hf_cache_model_with_quant(backend, model_path, None, search_dirs, hf_hub_root)
}

pub fn native_delete_hf_cache_model_with_quant(
    backend: &str,
    model_path: &str,
    quant: Option<&str>,
    search_dirs: &[PathBuf],
    hf_hub_root: Option<&Path>,
) -> Result<PythonModelOperationResult, String> {
    native_delete_hf_cache_model_with_options(
        backend,
        model_path,
        quant,
        None,
        search_dirs,
        hf_hub_root,
    )
}

pub fn native_delete_hf_cache_model_with_options(
    backend: &str,
    model_path: &str,
    quant: Option<&str>,
    format: Option<&str>,
    search_dirs: &[PathBuf],
    hf_hub_root: Option<&Path>,
) -> Result<PythonModelOperationResult, String> {
    let force_hf = format.is_some_and(|f| f.trim().eq_ignore_ascii_case("hf"));
    if !force_hf
        && let Some(spec) = resolve_gguf_download_spec_with_quant(backend, model_path, quant)
    {
        let catalog = load_catalog();
        let allow_any = !spec.target_dir_name.eq_ignore_ascii_case("transcribe")
            && !backend.eq_ignore_ascii_case("audiocpp")
            && !is_shared_gguf_target_dir(&catalog, &spec.target_dir_name);
        let found_path = if quant.is_some_and(|q| !q.trim().is_empty()) {
            find_gguf_spec_on_disk(&spec, search_dirs, false)
        } else {
            find_gguf_any_quant_on_disk(
                backend,
                model_path,
                &spec.target_dir_name,
                search_dirs,
                allow_any,
            )
            .map(|(_, p)| p)
        };
        if let Some(gguf_path) = found_path
            && gguf_path.is_file()
            && !gguf_path.is_symlink()
        {
            let parent_dir = gguf_path.parent().unwrap_or(gguf_path.as_path());
            let protected = protected_filenames_in_shared_gguf_dir(
                &catalog,
                backend,
                model_path,
                &spec.target_dir_name,
                parent_dir,
            );
            let is_protected = |file_name: &str| {
                let lower = file_name.to_ascii_lowercase();
                protected.iter().find(|(_, files)| files.contains(&lower))
            };

            let mut files_to_remove: Vec<PathBuf> = Vec::new();
            let mut blocking_model: Option<String> = None;

            if let Some(main_name) = gguf_path.file_name().and_then(|n| n.to_str()) {
                if let Some((blocker, _)) = is_protected(main_name) {
                    blocking_model = Some(blocker.clone());
                } else {
                    files_to_remove.push(gguf_path.clone());
                }
            }
            for companion in &spec.companion_files {
                let comp_path = parent_dir.join(&companion.local_filename);
                if comp_path.is_file()
                    && !comp_path.is_symlink()
                    && is_protected(&companion.local_filename).is_none()
                {
                    files_to_remove.push(comp_path);
                }
            }

            if files_to_remove.is_empty() {
                let blocker = blocking_model.unwrap_or_else(|| "another model".to_string());
                return Err(format!(
                    "Cannot remove '{model_path}' while '{blocker}' is installed because they share GGUF files. Remove '{blocker}' first."
                ));
            }
            for file_path in files_to_remove {
                fs::remove_file(&file_path)
                    .map_err(|e| format!("Failed to remove local GGUF model file: {e}"))?;
            }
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

    let catalog = load_catalog();
    let resolved = resolve_alias(&catalog, backend.trim(), model_path.trim());
    let hf_repo = if force_hf {
        resolve_catalog_hf_repo_id(&catalog, backend.trim(), model_path.trim(), &resolved)
    } else {
        is_valid_hf_repo_id(&resolved).then(|| resolved.clone())
    };
    let Some(resolved) = hf_repo else {
        return Err(
            "Only Hugging Face cache entries can be removed automatically; local model paths are kept intact"
                .to_string(),
        );
    };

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
            std::slice::from_ref(&extra_models),
            resolved_hf.as_deref(),
            true,
            true,
            true,
            None,
        );
        assert_eq!(items.len(), 4);
        // fishaudio/s2-pro has a GGUF runtime spec, so raw HF safetensors surface as hf_cache_downloaded only.
        assert!(!items[0].downloaded);
        assert!(items[0].hf_cache_downloaded);
        assert_eq!(items[0].hf_cache_repo_id.as_deref(), Some("fishaudio/s2-pro"));
        assert!(items[0].can_download);
        assert!(!items[0].can_delete);
        assert_eq!(items[0].status, "not-downloaded");
        assert!(items[1].downloaded);
        assert!(items[2].downloaded);
        assert_eq!(items[2].model_revision.as_deref(), Some("gguf"));
        assert!(!items[3].downloaded);
        assert!(!items[3].hf_cache_downloaded);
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

        let parakeet =
            resolve_gguf_download_spec("parakeet", "parakeet-ultra").expect("parakeet ultra");
        assert_eq!(parakeet.repo_id, "handy-computer/parakeet-ultra-gguf");
        assert_eq!(parakeet.repo_file_path, "parakeet-ultra-Q8_0.gguf");
        assert_eq!(parakeet.target_dir_name, "transcribe");

        let cohere = resolve_gguf_download_spec("cohere-transcribe", "cohere-transcribe-03-2026")
            .expect("cohere spec");
        assert_eq!(
            cohere.repo_id,
            "handy-computer/cohere-transcribe-03-2026-gguf"
        );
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
            std::slice::from_ref(&models_root),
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
            std::slice::from_ref(&models_root),
            None,
        )
        .expect("delete local gguf");
        assert!(del_res.deleted);
        assert!(!vox_gguf.exists());
    }

    #[test]
    fn snapshot_has_files_ignores_partial_transfers_and_empty_dirs() {
        let temp = tempfile::tempdir().expect("temp dir");
        assert!(!snapshot_has_files(&temp.path().join("missing")));
        assert!(!snapshot_has_files(temp.path()));

        let nested = temp.path().join("weights");
        fs::create_dir_all(&nested).expect("mkdir nested");
        fs::write(nested.join("model.safetensors.part"), b"partial").expect("write part");
        fs::write(nested.join("temp.tmp"), b"tmp").expect("write tmp");
        assert!(!snapshot_has_files(temp.path()));

        fs::write(nested.join("model.safetensors"), b"ready").expect("write model");
        assert!(snapshot_has_files(temp.path()));
    }

    #[test]
    fn clean_path_string_strips_windows_verbatim_prefix() {
        assert_eq!(
            clean_path_string(Path::new(r"\\?\D:\Models\model.bin")),
            r"D:\Models\model.bin"
        );
        assert_eq!(
            clean_path_string(Path::new(r"D:\Models\model.bin")),
            r"D:\Models\model.bin"
        );
    }

    #[test]
    fn resolves_and_detects_alternate_quantization_variants() {
        let q4 = resolve_gguf_download_spec_with_quant(
            "cohere-transcribe",
            "cohere-transcribe-2.0",
            Some("Q4_K_M"),
        )
        .expect("Q4_K_M spec");
        assert_eq!(q4.local_filename, "cohere-transcribe-2.0-Q4_K_M.gguf");
        assert!(q4.sha256.is_some());

        let candidates =
            list_gguf_candidate_filenames("cohere-transcribe", "cohere-transcribe-2.0");
        assert!(candidates.len() >= 4);
        assert_eq!(candidates[0].1, "cohere-transcribe-2.0-Q8_0.gguf");
        assert!(
            candidates
                .iter()
                .any(|(q, f)| q.as_deref() == Some("Q4_K_M") && f == &q4.local_filename)
        );

        let temp = tempfile::tempdir().expect("temp dir");
        let transcribe_dir = temp.path().join("transcribe");
        fs::create_dir_all(&transcribe_dir).expect("mkdir transcribe");
        let alt_file = transcribe_dir.join(&q4.local_filename);
        fs::write(&alt_file, b"GGUF").expect("write q4 file");

        let inv = native_model_inventory(
            &[ModelInventoryRequest {
                backend: "cohere-transcribe".to_string(),
                display_name: "Cohere Transcribe 2.0".to_string(),
                model_path: "cohere-transcribe-2.0".to_string(),
            }],
            &[temp.path().to_path_buf()],
            None,
            true,
            true,
            true,
            None,
        );
        assert!(inv[0].downloaded);
        assert_eq!(inv[0].installed_quant.as_deref(), Some("Q4_K_M"));
        assert!(inv[0].available_quants.len() >= 4);

        let moonshine_spec =
            resolve_gguf_download_spec("moonshine", "moonshine-base").expect("moonshine spec");
        assert_eq!(moonshine_spec.local_filename, "moonshine-base-Q8_0.gguf");
        assert!(resolve_gguf_download_spec("diarize", "Nemotron-3-Diarization").is_some());
        assert!(resolve_gguf_download_spec("turn-detection", "smart-turn-v3.2").is_some());
    }

    #[test]
    fn recognizes_catalog_previous_revisions() {
        let catalog = load_catalog();
        let canary = find_catalog_entry(&catalog, "canary", "canary-1b-flash")
            .expect("canary-1b-flash in catalog");
        assert!(!canary.previous_revisions.is_empty());
        assert!(is_known_catalog_revision(
            Some(&canary.previous_revisions[0]),
            canary.revision.as_deref(),
            &canary.previous_revisions
        ));
        assert!(is_known_catalog_revision(
            canary.revision.as_deref(),
            canary.revision.as_deref(),
            &canary.previous_revisions
        ));
        assert!(!is_known_catalog_revision(
            Some("deadbeef"),
            canary.revision.as_deref(),
            &canary.previous_revisions
        ));
    }

    #[test]
    fn audiocpp_catalog_entries_include_sha256_hashes() {
        for model_id in [
            "omnivoice",
            "kugelaudio-0-open",
            "moss-tts-local-v1.5",
            "stable-audio-3-small-sfx",
            "stable-audio-3-small-music",
            "mossformer2-se-48k",
            "mossformer2-sr-48k",
            "mossformer2-ss-16k",
            "zonos3-mini",
            "dbs-tiger-dnr",
            "dbs-bsrnn-dnr",
            "bs-roformer-ep368",
            "mel-band-roformer",
            "dialogue-sidon2",
            "overtone-base",
            "overtone-small",
            "wespeaker-resnet34-lm",
            "redimnet2-plus-lmft",
            "zonos3-mini-raw-ref",
            "audio8-tts",
            "moss-tts-nano",
            "fireredtts3",
            "fireredtts3-instruct",
        ] {
            let spec = resolve_gguf_download_spec("audiocpp", model_id)
                .unwrap_or_else(|| panic!("missing gguf spec for {model_id}"));
            let sha = spec.sha256.expect("sha256 must be present");
            assert_eq!(sha.len(), 64, "invalid sha256 length for {model_id}");
            assert!(
                sha.chars().all(|c| c.is_ascii_hexdigit()),
                "non-hex sha256 for {model_id}"
            );
            for companion in &spec.companion_files {
                let csha = companion
                    .sha256
                    .as_deref()
                    .expect("companion sha256 must be present");
                assert_eq!(
                    csha.len(),
                    64,
                    "invalid companion sha256 length for {model_id}/{}",
                    companion.local_filename
                );
                assert!(
                    csha.chars().all(|c| c.is_ascii_hexdigit()),
                    "non-hex companion sha256 for {model_id}/{}",
                    companion.local_filename
                );
            }
        }
        let zonos =
            resolve_gguf_download_spec("audiocpp", "zonos3-mini").expect("zonos3-mini spec");
        assert_eq!(zonos.companion_files.len(), 2);
    }

    #[test]
    fn audiocpp_inventory_isolates_drama3_shared_dirs_and_companions() {
        let temp = tempfile::tempdir().expect("tempdir");
        let models_dir = temp.path().join("models");

        // Drama 3 installed in Drama-3-GGUF (16 bytes)
        let drama_dir = models_dir.join("Drama-3-GGUF");
        fs::create_dir_all(&drama_dir).expect("create drama dir");
        fs::write(drama_dir.join("drama-3-q2.gguf"), vec![0u8; 16]).expect("write drama");

        // Only MossFormer2 SE installed inside shared MossFormer2-GGUF dir
        let moss_dir = models_dir.join("MossFormer2-GGUF");
        fs::create_dir_all(&moss_dir).expect("create moss dir");
        fs::write(moss_dir.join("mossformer2-se-48k-f32.gguf"), vec![1u8; 10]).expect("write se");

        // ZONOS3-Mini base (3 files) installed; raw-ref adds 2 extra files
        let zonos_dir = models_dir.join("ZONOS3-Mini-GGUF");
        fs::create_dir_all(&zonos_dir).expect("create zonos dir");
        fs::write(zonos_dir.join("backbone-ptq.gguf"), vec![2u8; 100]).expect("write backbone");
        fs::write(zonos_dir.join("zac-keep2.gguf"), vec![3u8; 20]).expect("write zac-keep2");
        fs::write(zonos_dir.join("spk-encoder.gguf"), vec![4u8; 30]).expect("write spk");

        let make_req = |model_path: &str| ModelInventoryRequest {
            backend: "audiocpp".to_string(),
            display_name: model_path.to_string(),
            model_path: model_path.to_string(),
        };
        let requests = vec![
            make_req("drama-3"),
            make_req("kokoro-82m-multilingual"),
            make_req("mossformer2-se-48k"),
            make_req("mossformer2-sr-48k"),
            make_req("zonos3-mini"),
            make_req("zonos3-mini-raw-ref"),
        ];

        let items = native_model_inventory(
            &requests,
            std::slice::from_ref(&models_dir),
            None,
            true,
            true,
            true,
            None,
        );
        let by_id = |id: &str| {
            items
                .iter()
                .find(|i| i.configured_reference == id)
                .unwrap_or_else(|| panic!("missing {id}"))
        };

        let drama = by_id("drama-3");
        assert!(drama.downloaded);
        assert_eq!(drama.size_bytes, Some(16));
        assert!(!drama.can_download);
        assert!(!drama.can_delete);

        let kokoro = by_id("kokoro-82m-multilingual");
        assert!(!kokoro.downloaded);
        assert_eq!(kokoro.size_bytes, None);
        assert!(kokoro.can_download);
        assert!(!kokoro.can_delete);

        let moss_se = by_id("mossformer2-se-48k");
        assert!(moss_se.downloaded);
        assert_eq!(moss_se.size_bytes, Some(10));
        assert!(moss_se.can_delete);

        let moss_sr = by_id("mossformer2-sr-48k");
        assert!(!moss_sr.downloaded);
        assert!(moss_sr.can_download);

        let zonos_base = by_id("zonos3-mini");
        assert!(zonos_base.downloaded);
        assert_eq!(zonos_base.size_bytes, Some(150));
        assert!(zonos_base.can_delete);

        let zonos_raw = by_id("zonos3-mini-raw-ref");
        assert!(!zonos_raw.downloaded);
        assert!(zonos_raw.can_download);

        // Add raw-ref companions, verify deleting raw-ref keeps base intact, and base cannot be deleted first.
        fs::write(zonos_dir.join("zac-encoder.gguf"), vec![5u8; 40]).expect("write zac-enc");
        fs::write(zonos_dir.join("ssl-teacher.gguf"), vec![6u8; 50]).expect("write ssl");

        let items_full = native_model_inventory(
            &requests,
            std::slice::from_ref(&models_dir),
            None,
            true,
            true,
            true,
            None,
        );
        let zonos_raw_full = items_full
            .iter()
            .find(|i| i.configured_reference == "zonos3-mini-raw-ref")
            .expect("raw-ref");
        assert!(zonos_raw_full.downloaded);
        assert_eq!(zonos_raw_full.size_bytes, Some(240));

        assert!(
            native_delete_hf_cache_model_with_quant(
                "audiocpp",
                "zonos3-mini",
                None,
                std::slice::from_ref(&models_dir),
                None,
            )
            .is_err()
        );
        let del_raw = native_delete_hf_cache_model_with_quant(
            "audiocpp",
            "zonos3-mini-raw-ref",
            None,
            std::slice::from_ref(&models_dir),
            None,
        )
        .expect("delete raw-ref");
        assert!(del_raw.deleted);
        assert!(!zonos_dir.join("zac-encoder.gguf").exists());
        assert!(!zonos_dir.join("ssl-teacher.gguf").exists());
        assert!(zonos_dir.join("backbone-ptq.gguf").exists());
        assert!(zonos_dir.join("zac-keep2.gguf").exists());
        assert!(zonos_dir.join("spk-encoder.gguf").exists());

        let del_base = native_delete_hf_cache_model_with_quant(
            "audiocpp",
            "zonos3-mini",
            None,
            std::slice::from_ref(&models_dir),
            None,
        )
        .expect("delete base");
        assert!(del_base.deleted);
        assert!(!zonos_dir.join("backbone-ptq.gguf").exists());
        assert!(!zonos_dir.join("zac-keep2.gguf").exists());
        assert!(!zonos_dir.join("spk-encoder.gguf").exists());
    }

    #[test]
    fn separates_gguf_status_from_hf_cache_by_catalog_model_id_and_protects_cache() {
        let temp = tempfile::tempdir().expect("tempdir");
        let hf_hub = temp.path().join("hf").join("hub");

        // Qwen3-TTS 1.7B Base cached in HF hub by modelId (catalog value is alias "qwen3-tts-1.7b-base")
        let qwen_snap = hf_hub
            .join("models--Qwen--Qwen3-TTS-12Hz-1.7B-Base")
            .join("snapshots")
            .join("rev1");
        fs::create_dir_all(&qwen_snap).expect("mkdir qwen snap");
        fs::write(qwen_snap.join("model.safetensors"), vec![0u8; 64]).expect("write qwen");

        // Drama 3 raw HF weights cached AND GGUF installed
        let drama_snap = hf_hub
            .join("models--fishaudio--drama-3")
            .join("snapshots")
            .join("rev2");
        fs::create_dir_all(&drama_snap).expect("mkdir drama snap");
        fs::write(drama_snap.join("model.safetensors"), vec![0u8; 32]).expect("write drama hf");

        let models_dir = temp.path().join("models");
        let drama_dir = models_dir.join("Drama-3-GGUF");
        fs::create_dir_all(&drama_dir).expect("mkdir drama gguf");
        fs::write(drama_dir.join("drama-3-q2.gguf"), vec![0u8; 16]).expect("write drama gguf");

        // Local cloned PyTorch dir (non-GGUF) for Zyphra/ZONOS3-Mini
        let zonos_local = models_dir.join("zonos3-mini");
        fs::create_dir_all(&zonos_local).expect("mkdir zonos local");
        fs::write(zonos_local.join("model.pth"), vec![0u8; 48]).expect("write zonos pth");

        let requests = vec![
            ModelInventoryRequest {
                backend: "audiocpp".to_string(),
                display_name: "Qwen3 TTS 1.7B Base".to_string(),
                model_path: "qwen3-tts-1.7b-base".to_string(),
            },
            ModelInventoryRequest {
                backend: "audiocpp".to_string(),
                display_name: "Drama 3".to_string(),
                model_path: "drama-3".to_string(),
            },
            ModelInventoryRequest {
                backend: "audiocpp".to_string(),
                display_name: "ZONOS3-Mini".to_string(),
                model_path: "zonos3-mini".to_string(),
            },
            ModelInventoryRequest {
                backend: "audiocpp".to_string(),
                display_name: "OmniVoice".to_string(),
                model_path: "omnivoice".to_string(),
            },
        ];

        let items = native_model_inventory(
            &requests,
            std::slice::from_ref(&models_dir),
            Some(&hf_hub),
            true,
            true,
            true,
            None,
        );
        let qwen = &items[0];
        assert!(!qwen.downloaded);
        assert!(qwen.hf_cache_downloaded);
        assert_eq!(
            qwen.hf_cache_repo_id.as_deref(),
            Some("Qwen/Qwen3-TTS-12Hz-1.7B-Base")
        );
        assert_eq!(qwen.hf_cache_size_bytes, Some(64));
        assert!(qwen.can_download);
        assert!(!qwen.can_delete);

        let drama = &items[1];
        assert!(drama.downloaded);
        assert_eq!(drama.model_revision.as_deref(), Some("gguf"));
        assert!(drama.hf_cache_downloaded);
        assert_eq!(drama.hf_cache_repo_id.as_deref(), Some("fishaudio/drama-3"));
        assert_eq!(drama.size_bytes, Some(16));
        assert_eq!(drama.hf_cache_size_bytes, Some(32));

        let zonos = &items[2];
        assert!(!zonos.downloaded);
        assert!(zonos.hf_cache_downloaded);
        assert_eq!(zonos.hf_cache_repo_id.as_deref(), Some("Zyphra/ZONOS3-Mini"));
        assert_eq!(zonos.hf_cache_size_bytes, Some(48));
        assert!(zonos.can_download);

        let omni = &items[3];
        assert!(!omni.downloaded);
        assert!(!omni.hf_cache_downloaded);

        let cache =
            native_model_cache_summary(&requests, std::slice::from_ref(&models_dir), Some(&hf_hub));
        assert_eq!(cache.entries.len(), 2);
        assert!(
            cache.entries.iter().all(|e| e.protected),
            "expected Qwen3-TTS and Drama 3 HF caches to be protected from pruning"
        );

        // resolve_hf_repo_id must resolve catalog aliases via modelId for HF safetensors downloads.
        assert_eq!(
            resolve_hf_repo_id("audiocpp", "qwen3-tts-1.7b-base").as_deref(),
            Some("Qwen/Qwen3-TTS-12Hz-1.7B-Base")
        );
        assert_eq!(
            resolve_hf_repo_id("audiocpp", "drama-3").as_deref(),
            Some("fishaudio/drama-3")
        );

        // Deleting with format="hf" removes only the HF cache entry and leaves the GGUF intact.
        let del_hf = native_delete_hf_cache_model_with_options(
            "audiocpp",
            "drama-3",
            None,
            Some("hf"),
            std::slice::from_ref(&models_dir),
            Some(&hf_hub),
        )
        .expect("delete drama-3 hf cache");
        assert!(del_hf.deleted);
        assert!(!hf_hub.join("models--fishaudio--drama-3").exists());
        assert!(drama_dir.join("drama-3-q2.gguf").is_file());
    }
}
