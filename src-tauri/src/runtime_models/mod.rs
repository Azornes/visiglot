use std::path::PathBuf;

pub mod native_hf_downloader;
pub mod native_inventory;
mod protocol_types;

pub use native_hf_downloader::{new_hf_download_state, NativeHfDownloadState};
pub use protocol_types::*;

pub(crate) fn find_catalog_path() -> Result<PathBuf, String> {
    let mut candidates = Vec::new();
    if let Ok(path) = std::env::var("VISIGLOT_CATALOG_PATH") {
        candidates.push(PathBuf::from(path));
    }
    if let Ok(current) = std::env::current_dir() {
        candidates.push(current.join("catalog.json"));
        candidates.push(current.join("../catalog.json"));
    }
    let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    candidates.push(manifest.join("../catalog.json"));
    if let Ok(executable) = std::env::current_exe() {
        if let Some(parent) = executable.parent() {
            candidates.push(parent.join("catalog.json"));
            candidates.push(parent.join("resources/catalog.json"));
            candidates.push(parent.join("_up_/catalog.json"));
        }
    }
    candidates
        .into_iter()
        .find(|path| path.is_file())
        .ok_or_else(|| "catalog.json was not found".to_string())
}

pub(crate) fn find_project_root() -> Result<PathBuf, String> {
    if let Ok(catalog) = find_catalog_path() {
        if let Some(root) = catalog.parent() {
            if root.join("scripts").is_dir() || root.join("src-tauri").is_dir() {
                return Ok(root.to_path_buf());
            }
        }
    }
    let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    if let Some(root) = manifest.parent() {
        if root.join("scripts").is_dir() {
            return Ok(root.to_path_buf());
        }
    }
    std::env::current_dir().map_err(|error| error.to_string())
}

pub(crate) fn tail_text(value: &str, max_chars: usize) -> String {
    let chars = value.chars().collect::<Vec<_>>();
    if chars.len() <= max_chars {
        return value.to_string();
    }
    chars[chars.len() - max_chars..].iter().collect()
}
