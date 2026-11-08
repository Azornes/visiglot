use super::manifest::{DynamicExtensionInfo, DynamicExtensionManifest};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Clone)]
pub struct LoadedDynamicExtension {
    pub manifest: DynamicExtensionManifest,
    pub script_code: String,
    pub dir_path: PathBuf,
}

impl LoadedDynamicExtension {
    pub fn to_info(&self) -> DynamicExtensionInfo {
        DynamicExtensionInfo::from_manifest(&self.manifest, &self.dir_path)
    }
}

pub fn default_extensions_dir(subfolder: &str) -> PathBuf {
    let base = dirs::data_local_dir().unwrap_or_else(|| PathBuf::from("."));
    let new_dir = base.join("visiglot").join("extensions").join(subfolder);
    let old_dir = base.join("ocr-subtitle-translator").join("extensions").join(subfolder);
    if !new_dir.exists() && old_dir.exists() {
        return old_dir;
    }
    new_dir
}

pub fn project_extensions_dir(subfolder: &str) -> Option<PathBuf> {
    let cwd_ext = PathBuf::from("extensions").join(subfolder);
    if cwd_ext.is_dir() {
        return Some(cwd_ext);
    }
    let parent_ext = PathBuf::from("..").join("extensions").join(subfolder);
    if parent_ext.is_dir() {
        return Some(parent_ext);
    }
    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(parent) = exe_path.parent() {
            let next_to_exe = parent.join("extensions").join(subfolder);
            if next_to_exe.is_dir() {
                return Some(next_to_exe);
            }
            let resources_ext = parent.join("resources").join("extensions").join(subfolder);
            if resources_ext.is_dir() {
                return Some(resources_ext);
            }
        }
    }
    None
}

pub fn load_single_extension(dir: &Path) -> Result<LoadedDynamicExtension, String> {
    let manifest_path = dir.join("manifest.json");
    let script_path = dir.join("provider.js");

    if !manifest_path.exists() || !script_path.exists() {
        return Err(format!(
            "Brak manifest.json lub provider.js w katalogu wtyczki: {}",
            dir.display()
        ));
    }

    let manifest_content = fs::read_to_string(&manifest_path)
        .map_err(|e| format!("Błąd odczytu {}: {e}", manifest_path.display()))?;
    let manifest: DynamicExtensionManifest = serde_json::from_str(&manifest_content)
        .map_err(|e| format!("Błąd parsowania {}: {e}", manifest_path.display()))?;

    let script_code = fs::read_to_string(&script_path)
        .map_err(|e| format!("Błąd odczytu {}: {e}", script_path.display()))?;

    Ok(LoadedDynamicExtension {
        manifest,
        script_code,
        dir_path: dir.to_path_buf(),
    })
}

pub fn save_extension_manifest(dir: &Path, manifest: &DynamicExtensionManifest) -> Result<(), String> {
    let manifest_path = dir.join("manifest.json");
    let json = serde_json::to_string_pretty(manifest)
        .map_err(|e| format!("Błąd serializacji manifestu: {e}"))?;
    fs::write(&manifest_path, json)
        .map_err(|e| format!("Błąd zapisu manifestu {}: {e}", manifest_path.display()))
}
