use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

use super::native_inventory::{
    clean_path_string, inspect_hf_repo_dir, load_catalog_hf_repo_map,
};
use crate::runtime_utils::dir_size_bytes_bounded;

const MIGRATION_SAFETY_BUFFER_BYTES: u64 = 1024 * 1024 * 1024; // 1 GiB
const COPY_BUF_BYTES: usize = 1024 * 1024; // 1 MiB

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageDiskInfo {
    pub root: String,
    pub free_bytes: u64,
    pub total_bytes: u64,
    pub is_system_drive: bool,
    pub models_bytes: u64,
    pub hf_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateModelCopy {
    pub path: String,
    pub size_bytes: u64,
    /// `"hf_cache"` or `"local_repo"`
    pub kind: String,
    pub complete: bool,
    pub suggested_delete: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateModelGroup {
    pub repo_id: String,
    pub total_reclaimable_bytes: u64,
    pub copies: Vec<DuplicateModelCopy>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelStorageOverview {
    pub active_models_dir: String,
    pub using_default_models_dir: bool,
    pub active_hf_cache_dir: String,
    pub using_default_hf_cache_dir: bool,
    pub extra_models_dirs: Vec<String>,
    pub models_dir_size_bytes: u64,
    pub hf_cache_size_bytes: u64,
    pub total_reclaimable_duplicate_bytes: u64,
    pub disks: Vec<StorageDiskInfo>,
    pub duplicates: Vec<DuplicateModelGroup>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelMigrationProgress {
    pub phase: String,
    pub current_item: String,
    pub copied_bytes: u64,
    pub total_bytes: u64,
    pub files_copied: usize,
    pub total_files: usize,
    pub done: bool,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelMigrationResult {
    pub new_models_dir: Option<String>,
    pub new_hf_cache_dir: Option<String>,
    pub files_copied: usize,
    pub bytes_copied: u64,
    pub bytes_removed: u64,
    pub warnings: Vec<String>,
}

pub fn extract_drive_root(path: &Path) -> String {
    let cleaned = clean_path_string(path);
    #[cfg(target_os = "windows")]
    {
        let bytes = cleaned.as_bytes();
        if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
            return format!("{}:\\", (bytes[0] as char).to_ascii_uppercase());
        }
        if cleaned.starts_with("\\\\") {
            let parts: Vec<&str> = cleaned.trim_start_matches('\\').split('\\').collect();
            if parts.len() >= 2 {
                return format!("\\\\{}\\{}\\", parts[0], parts[1]);
            }
        }
        cleaned
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = cleaned;
        "/".to_string()
    }
}

pub fn is_system_drive(root: &str) -> bool {
    #[cfg(target_os = "windows")]
    {
        let sys = std::env::var("SystemDrive").unwrap_or_else(|_| "C:".to_string());
        let sys_prefix = format!("{}\\", sys.trim_end_matches('\\').to_ascii_uppercase());
        root.to_ascii_uppercase().starts_with(&sys_prefix)
    }
    #[cfg(not(target_os = "windows"))]
    {
        root == "/"
    }
}

#[cfg(target_os = "windows")]
pub fn query_disk_space(root: &str) -> Option<(u64, u64)> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetDiskFreeSpaceExW(
            lp_directory_name: *const u16,
            lp_free_bytes_available_to_caller: *mut u64,
            lp_total_number_of_bytes: *mut u64,
            lp_total_number_of_free_bytes: *mut u64,
        ) -> i32;
    }

    let wide: Vec<u16> = OsStr::new(root).encode_wide().chain(Some(0)).collect();
    let mut free_avail: u64 = 0;
    let mut total: u64 = 0;
    let mut total_free: u64 = 0;
    let ok = unsafe {
        GetDiskFreeSpaceExW(
            wide.as_ptr(),
            &mut free_avail,
            &mut total,
            &mut total_free,
        )
    };
    if ok != 0 {
        Some((free_avail, total))
    } else {
        None
    }
}

#[cfg(not(target_os = "windows"))]
pub fn query_disk_space(root: &str) -> Option<(u64, u64)> {
    let output = std::process::Command::new("df")
        .args(["-Pk", root])
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let line = text.lines().nth(1)?;
    let cols: Vec<&str> = line.split_whitespace().collect();
    if cols.len() < 4 {
        return None;
    }
    let total = cols[1].parse::<u64>().ok()? * 1024;
    let avail = cols[3].parse::<u64>().ok()? * 1024;
    Some((avail, total))
}

fn dir_contains_weight_files(dir: &Path) -> bool {
    let Ok(entries) = fs::read_dir(dir) else {
        return false;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_file()
            && let Some(ext) = path.extension().and_then(|e| e.to_str())
        {
            let lower = ext.to_ascii_lowercase();
            if matches!(lower.as_str(), "safetensors" | "pt" | "pth" | "onnx" | "bin") {
                return true;
            }
        }
    }
    false
}

fn scan_duplicate_model_groups(
    hf_hub_root: Option<&Path>,
    search_dirs: &[PathBuf],
    catalog_repos: &HashMap<String, Vec<String>>,
) -> Vec<DuplicateModelGroup> {
    let mut by_repo: HashMap<String, (String, Vec<DuplicateModelCopy>)> = HashMap::new();
    let mut seen_canonical: HashSet<String> = HashSet::new();

    let mut add_hf_root = |root: &Path| {
        if !root.is_dir() {
            return;
        }
        let Ok(entries) = fs::read_dir(root) else {
            return;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_dir() {
                continue;
            }
            let Some(name) = entry.file_name().to_str().map(ToOwned::to_owned) else {
                continue;
            };
            if !name.starts_with("models--") {
                continue;
            }
            let canon = fs::canonicalize(&path).unwrap_or_else(|_| path.clone());
            let canon_key = clean_path_string(&canon).to_ascii_lowercase();
            if !seen_canonical.insert(canon_key) {
                continue;
            }
            if let Some(scanned) = inspect_hf_repo_dir(&path, &name) {
                let repo_key = scanned.repo_id.to_lowercase();
                let entry_ref = by_repo
                    .entry(repo_key)
                    .or_insert_with(|| (scanned.repo_id.clone(), Vec::new()));
                entry_ref.1.push(DuplicateModelCopy {
                    path: clean_path_string(&scanned.location),
                    size_bytes: scanned.size_bytes,
                    kind: "hf_cache".to_string(),
                    complete: scanned.downloaded,
                    suggested_delete: false,
                });
            }
        }
    };

    if let Some(root) = hf_hub_root {
        add_hf_root(root);
    }
    for dir in search_dirs {
        add_hf_root(dir);
        let hub_sub = dir.join("hub");
        if hub_sub.is_dir() {
            add_hf_root(&hub_sub);
        }
    }

    // Check raw local repo clones matching known catalog repos (skipping GGUF dirs and dirs containing `gguf/`).
    let mut name_to_repo: HashMap<String, String> = HashMap::new();
    for (repo_lower, candidates) in catalog_repos {
        for cand in candidates {
            name_to_repo.entry(cand.clone()).or_insert_with(|| repo_lower.clone());
        }
    }
    for dir in search_dirs {
        let Ok(entries) = fs::read_dir(dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_dir() {
                continue;
            }
            let Some(name) = entry.file_name().to_str().map(ToOwned::to_owned) else {
                continue;
            };
            let lower = name.to_ascii_lowercase();
            if lower.starts_with("models--") || lower.ends_with("-gguf") {
                continue;
            }
            if path.join("gguf").is_dir() {
                continue; // keeps multi-format PTQ directories like zonos3-mini intact
            }
            let Some(repo_key) = name_to_repo.get(&lower) else {
                continue;
            };
            if !dir_contains_weight_files(&path) {
                continue;
            }
            let canon = fs::canonicalize(&path).unwrap_or_else(|_| path.clone());
            let canon_key = clean_path_string(&canon).to_ascii_lowercase();
            if !seen_canonical.insert(canon_key) {
                continue;
            }
            let size_bytes = dir_size_bytes_bounded(&path, None);
            if size_bytes == 0 {
                continue;
            }
            let entry_ref = by_repo
                .entry(repo_key.clone())
                .or_insert_with(|| (repo_key.clone(), Vec::new()));
            entry_ref.1.push(DuplicateModelCopy {
                path: clean_path_string(&path),
                size_bytes,
                kind: "local_repo".to_string(),
                complete: true,
                suggested_delete: false,
            });
        }
    }

    let mut groups = Vec::new();
    for (_key, (repo_id, mut copies)) in by_repo {
        // Ignore zero-byte metadata skeletons unless there are >=2 non-trivial copies.
        let substantial_count = copies.iter().filter(|c| c.size_bytes >= 1024 * 1024).count();
        if copies.len() < 2 || substantial_count < 2 {
            continue;
        }
        // Best copy to KEEP: complete first, then largest bytes, then prefer hf_cache over local_repo.
        copies.sort_by(|a, b| {
            b.complete
                .cmp(&a.complete)
                .then_with(|| b.size_bytes.cmp(&a.size_bytes))
                .then_with(|| {
                    let a_rank = if a.kind == "hf_cache" { 0 } else { 1 };
                    let b_rank = if b.kind == "hf_cache" { 0 } else { 1 };
                    a_rank.cmp(&b_rank)
                })
        });
        let mut reclaimable = 0u64;
        for (idx, copy) in copies.iter_mut().enumerate() {
            if idx > 0 {
                copy.suggested_delete = true;
                reclaimable = reclaimable.saturating_add(copy.size_bytes);
            }
        }
        groups.push(DuplicateModelGroup {
            repo_id,
            total_reclaimable_bytes: reclaimable,
            copies,
        });
    }
    groups.sort_by(|a, b| b.total_reclaimable_bytes.cmp(&a.total_reclaimable_bytes));
    groups
}

pub fn build_storage_overview(
    active_models_dir: &Path,
    using_default_models_dir: bool,
    active_hf_cache_dir: &Path,
    using_default_hf_cache_dir: bool,
    extra_models_dirs: &[PathBuf],
    search_dirs: &[PathBuf],
) -> ModelStorageOverview {
    let models_dir_size_bytes = if active_models_dir.is_dir() {
        dir_size_bytes_bounded(active_models_dir, None)
    } else {
        0
    };
    let hf_cache_size_bytes = if active_hf_cache_dir.is_dir() {
        dir_size_bytes_bounded(active_hf_cache_dir, None)
    } else {
        0
    };

    let catalog_repos = load_catalog_hf_repo_map();
    let duplicates = scan_duplicate_model_groups(
        active_hf_cache_dir.is_dir().then_some(active_hf_cache_dir),
        search_dirs,
        &catalog_repos,
    );
    let total_reclaimable_duplicate_bytes = duplicates
        .iter()
        .map(|g| g.total_reclaimable_bytes)
        .sum();

    let mut drive_map: HashMap<String, StorageDiskInfo> = HashMap::new();
    let mut touch_drive = |path: &Path, add_models: u64, add_hf: u64| {
        let root = extract_drive_root(path);
        let entry = drive_map.entry(root.clone()).or_insert_with(|| {
            let (free_bytes, total_bytes) = query_disk_space(&root).unwrap_or((0, 0));
            StorageDiskInfo {
                is_system_drive: is_system_drive(&root),
                root,
                free_bytes,
                total_bytes,
                models_bytes: 0,
                hf_bytes: 0,
            }
        });
        entry.models_bytes = entry.models_bytes.saturating_add(add_models);
        entry.hf_bytes = entry.hf_bytes.saturating_add(add_hf);
    };

    touch_drive(active_models_dir, models_dir_size_bytes, 0);
    touch_drive(active_hf_cache_dir, 0, hf_cache_size_bytes);
    for extra in extra_models_dirs {
        let sz = if extra.is_dir() {
            dir_size_bytes_bounded(extra, None)
        } else {
            0
        };
        touch_drive(extra, sz, 0);
    }
    #[cfg(target_os = "windows")]
    {
        let sys_drive = format!(
            "{}\\",
            std::env::var("SystemDrive")
                .unwrap_or_else(|_| "C:".to_string())
                .trim_end_matches('\\')
                .to_ascii_uppercase()
        );
        if !drive_map.contains_key(&sys_drive)
            && let Some((free_bytes, total_bytes)) = query_disk_space(&sys_drive)
        {
            drive_map.insert(
                sys_drive.clone(),
                StorageDiskInfo {
                    root: sys_drive,
                    free_bytes,
                    total_bytes,
                    is_system_drive: true,
                    models_bytes: 0,
                    hf_bytes: 0,
                },
            );
        }
    }

    let mut disks: Vec<StorageDiskInfo> = drive_map.into_values().collect();
    disks.sort_by(|a, b| a.root.cmp(&b.root));

    ModelStorageOverview {
        active_models_dir: clean_path_string(active_models_dir),
        using_default_models_dir,
        active_hf_cache_dir: clean_path_string(active_hf_cache_dir),
        using_default_hf_cache_dir,
        extra_models_dirs: extra_models_dirs.iter().map(|p| clean_path_string(p)).collect(),
        models_dir_size_bytes,
        hf_cache_size_bytes,
        total_reclaimable_duplicate_bytes,
        disks,
        duplicates,
    }
}

pub fn is_path_within_allowed_roots(target: &Path, allowed_roots: &[PathBuf]) -> bool {
    let Ok(canon_target) = fs::canonicalize(target) else {
        return false;
    };
    allowed_roots.iter().any(|root| {
        if let Ok(canon_root) = fs::canonicalize(root) {
            canon_target.starts_with(&canon_root)
        } else {
            false
        }
    })
}

pub fn is_safe_deletable_model_copy(target: &Path, allowed_roots: &[PathBuf]) -> Result<PathBuf, String> {
    if !target.is_dir() {
        return Err("Target duplicate path does not exist or is not a directory.".to_string());
    }
    let canon_target = fs::canonicalize(target).map_err(|e| e.to_string())?;
    let mut inside_root = false;
    for root in allowed_roots {
        let Ok(canon_root) = fs::canonicalize(root) else {
            continue;
        };
        if canon_target == canon_root {
            return Err("Refusing to delete a configured root models directory.".to_string());
        }
        if canon_target.starts_with(&canon_root) {
            inside_root = true;
        }
    }
    if !inside_root {
        return Err("Refusing to delete path outside configured Visiglot model directories.".to_string());
    }
    Ok(canon_target)
}

pub fn delete_duplicate_copy_checked(
    target: &Path,
    allowed_roots: &[PathBuf],
) -> Result<u64, String> {
    let canon = is_safe_deletable_model_copy(target, allowed_roots)?;
    let bytes = dir_size_bytes_bounded(&canon, None);
    fs::remove_dir_all(&canon).map_err(|e| format!("Failed to remove duplicate folder: {e}"))?;
    Ok(bytes)
}

fn collect_files_recursive(root: &Path, out: &mut Vec<(PathBuf, PathBuf, u64)>) -> Result<(), String> {
    fn walk(base: &Path, cur: &Path, out: &mut Vec<(PathBuf, PathBuf, u64)>) -> Result<(), String> {
        let entries = fs::read_dir(cur).map_err(|e| format!("Failed reading {}: {e}", cur.display()))?;
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                walk(base, &path, out)?;
            } else if path.is_file() {
                let len = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
                let rel = path
                    .strip_prefix(base)
                    .map_err(|e| e.to_string())?
                    .to_path_buf();
                out.push((path, rel, len));
            }
        }
        Ok(())
    }
    if root.is_dir() {
        walk(root, root, out)?;
    }
    Ok(())
}

fn copy_file_verified(
    src: &Path,
    dst: &Path,
    expected_len: u64,
    on_chunk: &mut impl FnMut(u64),
) -> Result<bool, String> {
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed creating {}: {e}", parent.display()))?;
    }
    if dst.is_file()
        && let Ok(meta) = fs::metadata(dst)
        && meta.len() == expected_len
    {
        on_chunk(expected_len);
        return Ok(false); // already copied with matching byte length
    }
    let tmp_dst = dst.with_extension(format!(
        "{}.visiglot_part",
        dst.extension()
            .and_then(|e| e.to_str())
            .unwrap_or("tmp")
    ));
    let mut reader = fs::File::open(src).map_err(|e| format!("Failed opening {}: {e}", src.display()))?;
    let mut writer = fs::File::create(&tmp_dst)
        .map_err(|e| format!("Failed creating {}: {e}", tmp_dst.display()))?;
    let mut buf = vec![0u8; COPY_BUF_BYTES];
    let mut written = 0u64;
    loop {
        let n = reader
            .read(&mut buf)
            .map_err(|e| format!("Read error on {}: {e}", src.display()))?;
        if n == 0 {
            break;
        }
        writer
            .write_all(&buf[..n])
            .map_err(|e| format!("Write error on {}: {e}", tmp_dst.display()))?;
        written = written.saturating_add(n as u64);
        on_chunk(n as u64);
    }
    writer
        .flush()
        .map_err(|e| format!("Flush error on {}: {e}", tmp_dst.display()))?;
    drop(writer);
    if written != expected_len {
        let _ = fs::remove_file(&tmp_dst);
        return Err(format!(
            "Byte count mismatch copying {}: expected {expected_len}, wrote {written}",
            src.display()
        ));
    }
    if dst.exists() {
        let _ = fs::remove_file(dst);
    }
    fs::rename(&tmp_dst, dst)
        .map_err(|e| format!("Failed finalizing {}: {e}", dst.display()))?;
    Ok(true)
}

fn emit_migration_progress(app: Option<&AppHandle>, progress: ModelMigrationProgress) {
    if let Some(handle) = app {
        let _ = handle.emit("model-storage://migrate-progress", progress);
    }
}

#[derive(Debug, Clone)]
pub struct MigrationPlanParams {
    pub source_models_dir: PathBuf,
    pub source_hf_cache_dir: PathBuf,
    pub using_default_hf_cache_dir: bool,
    pub target_root: PathBuf,
    pub move_gguf: bool,
    pub move_hf: bool,
    pub remove_source: bool,
}

/// Copies model folders (GGUF and/or Visiglot-known HF cache repos) to `<target_root>/{models,hf_cache/hub}`,
/// verifies every copied file's byte count before optionally removing source copies.
pub fn execute_model_migration(
    params: &MigrationPlanParams,
    app: Option<&AppHandle>,
) -> Result<ModelMigrationResult, String> {
    if !params.move_gguf && !params.move_hf {
        return Err("Select at least one category to move (GGUF models or HF cache).".to_string());
    }
    if params.target_root.as_os_str().is_empty() {
        return Err("Target directory cannot be empty.".to_string());
    }
    if params.target_root.is_file() {
        return Err("Target path must be a folder, not a file.".to_string());
    }

    let dest_models = params.target_root.join("models");
    let dest_hf = params.target_root.join("hf_cache").join("hub");

    let mut items_to_move: Vec<(PathBuf, PathBuf, String)> = Vec::new();
    let catalog_repos = load_catalog_hf_repo_map();

    if params.move_gguf && params.source_models_dir.is_dir() {
        let src_canon = fs::canonicalize(&params.source_models_dir)
            .unwrap_or_else(|_| params.source_models_dir.clone());
        let dst_norm = fs::canonicalize(&dest_models).unwrap_or_else(|_| dest_models.clone());
        if dst_norm != src_canon {
            if dst_norm.starts_with(&src_canon) {
                return Err("Target folder cannot be inside the source models folder.".to_string());
            }
            if let Ok(entries) = fs::read_dir(&params.source_models_dir) {
                for entry in entries.flatten() {
                    let p = entry.path();
                    let name = entry.file_name().to_string_lossy().to_string();
                    items_to_move.push((p.clone(), dest_models.join(&name), name));
                }
            }
        }
    }

    if params.move_hf && params.source_hf_cache_dir.is_dir() {
        let src_canon = fs::canonicalize(&params.source_hf_cache_dir)
            .unwrap_or_else(|_| params.source_hf_cache_dir.clone());
        let dst_norm = fs::canonicalize(&dest_hf).unwrap_or_else(|_| dest_hf.clone());
        if dst_norm != src_canon {
            if dst_norm.starts_with(&src_canon) {
                return Err("Target folder cannot be inside the source HF cache folder.".to_string());
            }
            if let Ok(entries) = fs::read_dir(&params.source_hf_cache_dir) {
                for entry in entries.flatten() {
                    let p = entry.path();
                    if !p.is_dir() {
                        continue;
                    }
                    let name = entry.file_name().to_string_lossy().to_string();
                    if !name.starts_with("models--") {
                        continue;
                    }
                    // When migrating from the shared default `~/.cache/huggingface/hub`,
                    // only move repos known to Visiglot so other apps (e.g. ComfyUI) stay untouched.
                    if params.using_default_hf_cache_dir {
                        let Some(encoded) = name.strip_prefix("models--") else {
                            continue;
                        };
                        let repo_id = encoded.replacen("--", "/", 1).to_lowercase();
                        if !catalog_repos.contains_key(&repo_id) {
                            continue;
                        }
                    }
                    items_to_move.push((p.clone(), dest_hf.join(&name), name));
                }
            }
        }
    }

    let mut all_files: Vec<(PathBuf, PathBuf, u64, String)> = Vec::new();
    let mut total_bytes = 0u64;
    let mut bytes_needing_copy = 0u64;

    for (src_item, dst_item, label) in &items_to_move {
        if src_item.is_file() {
            let len = fs::metadata(src_item).map(|m| m.len()).unwrap_or(0);
            total_bytes = total_bytes.saturating_add(len);
            let already_ok = dst_item.is_file()
                && fs::metadata(dst_item).map(|m| m.len() == len).unwrap_or(false);
            if !already_ok {
                bytes_needing_copy = bytes_needing_copy.saturating_add(len);
            }
            all_files.push((src_item.clone(), dst_item.clone(), len, label.clone()));
        } else if src_item.is_dir() {
            let mut sub_files = Vec::new();
            collect_files_recursive(src_item, &mut sub_files)?;
            for (src_file, rel, len) in sub_files {
                let dst_file = dst_item.join(rel);
                total_bytes = total_bytes.saturating_add(len);
                let already_ok = dst_file.is_file()
                    && fs::metadata(&dst_file).map(|m| m.len() == len).unwrap_or(false);
                if !already_ok {
                    bytes_needing_copy = bytes_needing_copy.saturating_add(len);
                }
                all_files.push((src_file, dst_file, len, label.clone()));
            }
        }
    }

    // Create target directories before checking disk space on the target volume.
    if params.move_gguf {
        fs::create_dir_all(&dest_models)
            .map_err(|e| format!("Failed creating {}: {e}", dest_models.display()))?;
    }
    if params.move_hf {
        fs::create_dir_all(&dest_hf)
            .map_err(|e| format!("Failed creating {}: {e}", dest_hf.display()))?;
    }

    let target_root_drive = extract_drive_root(&params.target_root);
    if bytes_needing_copy > 0
        && let Some((free_bytes, _)) = query_disk_space(&target_root_drive)
    {
        let required = bytes_needing_copy.saturating_add(MIGRATION_SAFETY_BUFFER_BYTES);
        if free_bytes < required {
            return Err(format!(
                "Insufficient free disk space on {target_root_drive}: need ~{:.1} GB (incl. 1 GB buffer), have {:.1} GB free.",
                required as f64 / (1024.0 * 1024.0 * 1024.0),
                free_bytes as f64 / (1024.0 * 1024.0 * 1024.0)
            ));
        }
    }

    let total_files = all_files.len();
    let mut copied_bytes = 0u64;
    let mut files_copied = 0usize;
    let mut actual_bytes_copied = 0u64;
    let mut last_emit_bytes = 0u64;

    emit_migration_progress(
        app,
        ModelMigrationProgress {
            phase: "copying".to_string(),
            current_item: String::new(),
            copied_bytes: 0,
            total_bytes,
            files_copied: 0,
            total_files,
            done: false,
            error: None,
        },
    );

    for (src_file, dst_file, len, label) in &all_files {
        let copied_now = copy_file_verified(src_file, dst_file, *len, &mut |chunk| {
            copied_bytes = copied_bytes.saturating_add(chunk);
            if copied_bytes.saturating_sub(last_emit_bytes) >= 16 * 1024 * 1024 {
                last_emit_bytes = copied_bytes;
                emit_migration_progress(
                    app,
                    ModelMigrationProgress {
                        phase: "copying".to_string(),
                        current_item: label.clone(),
                        copied_bytes,
                        total_bytes,
                        files_copied,
                        total_files,
                        done: false,
                        error: None,
                    },
                );
            }
        })?;
        files_copied += 1;
        if copied_now {
            actual_bytes_copied = actual_bytes_copied.saturating_add(*len);
        }
    }

    let mut bytes_removed = 0u64;
    let mut warnings = Vec::new();
    if params.remove_source && !items_to_move.is_empty() {
        emit_migration_progress(
            app,
            ModelMigrationProgress {
                phase: "cleaning".to_string(),
                current_item: String::new(),
                copied_bytes: total_bytes,
                total_bytes,
                files_copied: total_files,
                total_files,
                done: false,
                error: None,
            },
        );
        for (src_item, _dst_item, label) in &items_to_move {
            let sz = if src_item.is_dir() {
                dir_size_bytes_bounded(src_item, None)
            } else {
                fs::metadata(src_item).map(|m| m.len()).unwrap_or(0)
            };
            let res = if src_item.is_dir() {
                fs::remove_dir_all(src_item)
            } else {
                fs::remove_file(src_item)
            };
            match res {
                Ok(()) => bytes_removed = bytes_removed.saturating_add(sz),
                Err(err) => warnings.push(format!("Could not remove source '{label}': {err}")),
            }
        }
    }

    emit_migration_progress(
        app,
        ModelMigrationProgress {
            phase: "done".to_string(),
            current_item: String::new(),
            copied_bytes: total_bytes,
            total_bytes,
            files_copied: total_files,
            total_files,
            done: true,
            error: None,
        },
    );

    Ok(ModelMigrationResult {
        new_models_dir: params.move_gguf.then(|| clean_path_string(&dest_models)),
        new_hf_cache_dir: params.move_hf.then(|| clean_path_string(&dest_hf)),
        files_copied,
        bytes_copied: actual_bytes_copied,
        bytes_removed,
        warnings,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extract_drive_root_normalizes_windows_and_unix() {
        #[cfg(target_os = "windows")]
        {
            assert_eq!(extract_drive_root(Path::new(r"d:\VisiglotModels\models")), r"D:\");
            assert_eq!(extract_drive_root(Path::new(r"\\?\C:\Users\test")), r"C:\");
        }
        #[cfg(not(target_os = "windows"))]
        {
            assert_eq!(extract_drive_root(Path::new("/tmp/models")), "/");
        }
    }

    #[test]
    fn duplicate_detection_keeps_complete_hf_copy_and_flags_incomplete() {
        let tmp = tempfile::tempdir().expect("temp dir");
        let root_a = tmp.path().join("hf_a");
        let root_b = tmp.path().join("hf_b");
        let complete = root_a.join("models--openbmb--VoxCPM2").join("snapshots").join("rev1");
        let incomplete = root_b.join("models--openbmb--VoxCPM2").join("blobs");
        fs::create_dir_all(&complete).unwrap();
        fs::create_dir_all(&incomplete).unwrap();

        let big = vec![0u8; 2 * 1024 * 1024];
        fs::write(complete.join("model.safetensors"), &big).unwrap();
        fs::write(incomplete.join("blob1"), &big[..1_500_000]).unwrap();

        let groups = scan_duplicate_model_groups(
            Some(&root_a),
            &[root_b.clone()],
            &HashMap::new(),
        );
        assert_eq!(groups.len(), 1);
        assert_eq!(groups[0].repo_id, "openbmb/VoxCPM2");
        assert!(groups[0].copies[0].complete);
        assert!(!groups[0].copies[0].suggested_delete);
        assert!(!groups[0].copies[1].complete);
        assert!(groups[0].copies[1].suggested_delete);
        assert_eq!(groups[0].total_reclaimable_bytes, 1_500_000);
    }

    #[test]
    fn safe_delete_refuses_root_and_outside_paths() {
        let tmp = tempfile::tempdir().expect("temp dir");
        let root = tmp.path().join("models");
        let outside = tmp.path().join("outside");
        let child = root.join("models--foo--bar");
        fs::create_dir_all(&child).unwrap();
        fs::create_dir_all(&outside).unwrap();

        assert!(is_safe_deletable_model_copy(&root, std::slice::from_ref(&root)).is_err());
        assert!(is_safe_deletable_model_copy(&outside, std::slice::from_ref(&root)).is_err());
        assert!(is_safe_deletable_model_copy(&child, std::slice::from_ref(&root)).is_ok());
    }

    #[test]
    fn migrate_copies_verifies_and_skips_non_catalog_default_hf_repos() {
        let tmp = tempfile::tempdir().expect("temp dir");
        let src_models = tmp.path().join("src_models");
        let src_hf = tmp.path().join("src_hf");
        let target_root = tmp.path().join("VisiglotModels");

        fs::create_dir_all(src_models.join("Drama-3-GGUF")).unwrap();
        fs::write(src_models.join("Drama-3-GGUF").join("model.gguf"), b"gguf-bytes").unwrap();

        let visiglot_repo = src_hf.join("models--openbmb--VoxCPM2").join("snapshots").join("r1");
        let other_repo = src_hf.join("models--other--ComfyThing").join("snapshots").join("r1");
        fs::create_dir_all(&visiglot_repo).unwrap();
        fs::create_dir_all(&other_repo).unwrap();
        fs::write(visiglot_repo.join("w.bin"), b"vox").unwrap();
        fs::write(other_repo.join("x.bin"), b"comfy").unwrap();

        let res = execute_model_migration(
            &MigrationPlanParams {
                source_models_dir: src_models.clone(),
                source_hf_cache_dir: src_hf.clone(),
                using_default_hf_cache_dir: true,
                target_root: target_root.clone(),
                move_gguf: true,
                move_hf: true,
                remove_source: true,
            },
            None,
        )
        .expect("migration succeeds");

        assert!(target_root.join("models/Drama-3-GGUF/model.gguf").is_file());
        assert!(target_root.join("hf_cache/hub/models--openbmb--VoxCPM2/snapshots/r1/w.bin").is_file());
        assert!(!src_models.join("Drama-3-GGUF").exists());
        assert!(!src_hf.join("models--openbmb--VoxCPM2").exists());
        // Non-Visiglot repo on default HF cache must stay untouched!
        assert!(src_hf.join("models--other--ComfyThing/snapshots/r1/x.bin").is_file());
        assert!(res.warnings.is_empty());
    }
}
