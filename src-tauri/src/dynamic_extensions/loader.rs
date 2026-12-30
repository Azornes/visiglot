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

fn join_optional_subfolder(base: PathBuf, subfolder: Option<&str>) -> PathBuf {
    match subfolder {
        Some(sub) if !sub.is_empty() => base.join(sub),
        _ => base,
    }
}

fn resolve_default_extensions_path(subfolder: Option<&str>) -> PathBuf {
    let base = dirs::data_local_dir().unwrap_or_else(|| PathBuf::from("."));
    let new_dir = join_optional_subfolder(base.join("visiglot").join("extensions"), subfolder);
    let old_dir = join_optional_subfolder(
        base.join("ocr-subtitle-translator").join("extensions"),
        subfolder,
    );
    if !new_dir.exists() && old_dir.exists() {
        return old_dir;
    }
    new_dir
}

fn resolve_project_extensions_path(subfolder: Option<&str>) -> Option<PathBuf> {
    let cwd_ext = join_optional_subfolder(PathBuf::from("extensions"), subfolder);
    if cwd_ext.is_dir() {
        return Some(cwd_ext);
    }
    let parent_ext = join_optional_subfolder(PathBuf::from("..").join("extensions"), subfolder);
    if parent_ext.is_dir() {
        return Some(parent_ext);
    }
    if let Ok(exe_path) = std::env::current_exe()
        && let Some(parent) = exe_path.parent()
    {
        let next_to_exe = join_optional_subfolder(parent.join("extensions"), subfolder);
        if next_to_exe.is_dir() {
            return Some(next_to_exe);
        }
        let resources_ext =
            join_optional_subfolder(parent.join("resources").join("extensions"), subfolder);
        if resources_ext.is_dir() {
            return Some(resources_ext);
        }
    }
    None
}

pub fn default_extensions_dir(subfolder: &str) -> PathBuf {
    resolve_default_extensions_path(Some(subfolder))
}

pub fn project_extensions_dir(subfolder: &str) -> Option<PathBuf> {
    resolve_project_extensions_path(Some(subfolder))
}

pub fn resolve_extensions_root_dir() -> PathBuf {
    resolve_project_extensions_path(None).unwrap_or_else(|| resolve_default_extensions_path(None))
}

pub const PRIMARY_PLUGIN_SCRIPT_FILE: &str = "provider.js";
pub const FALLBACK_PLUGIN_SCRIPT_FILE: &str = "index.js";

/// Resolves the script entrypoint path inside a dynamic extension directory.
/// When `explicit_entrypoint` is provided and non-empty, only a safe relative path staying
/// inside `dir` (no absolute paths, drive prefixes, `..` traversal, or backslashes) is allowed;
/// otherwise `provider.js` takes priority over the legacy `index.js` fallback.
pub fn resolve_plugin_script_path(
    dir: &Path,
    explicit_entrypoint: Option<&str>,
) -> Option<PathBuf> {
    if let Some(entrypoint) = explicit_entrypoint.map(str::trim).filter(|s| !s.is_empty()) {
        if entrypoint.contains('\0') || entrypoint.contains('\\') {
            return None;
        }
        let rel = Path::new(entrypoint);
        if rel.is_absolute()
            || rel.components().any(|c| {
                !matches!(
                    c,
                    std::path::Component::Normal(_) | std::path::Component::CurDir
                )
            })
        {
            return None;
        }
        let candidate = dir.join(rel);
        if !candidate.exists() {
            return None;
        }
        if let (Ok(canon_dir), Ok(canon_file)) = (dir.canonicalize(), candidate.canonicalize())
            && !canon_file.starts_with(&canon_dir)
        {
            return None;
        }
        return Some(candidate);
    }
    for filename in [PRIMARY_PLUGIN_SCRIPT_FILE, FALLBACK_PLUGIN_SCRIPT_FILE] {
        let candidate = dir.join(filename);
        if candidate.exists() {
            return Some(candidate);
        }
    }
    None
}

pub fn load_single_extension(dir: &Path) -> Result<LoadedDynamicExtension, String> {
    let manifest_path = dir.join("manifest.json");
    let script_path = resolve_plugin_script_path(dir, None);

    if !manifest_path.exists() {
        return Err(format!(
            "Brak manifest.json lub provider.js w katalogu wtyczki: {}",
            dir.display()
        ));
    }
    let script_path = script_path.ok_or_else(|| {
        format!(
            "Brak manifest.json lub provider.js w katalogu wtyczki: {}",
            dir.display()
        )
    })?;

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

pub fn save_extension_manifest(
    dir: &Path,
    manifest: &DynamicExtensionManifest,
) -> Result<(), String> {
    let manifest_path = dir.join("manifest.json");
    let json = serde_json::to_string_pretty(manifest)
        .map_err(|e| format!("Błąd serializacji manifestu: {e}"))?;
    fs::write(&manifest_path, json)
        .map_err(|e| format!("Błąd zapisu manifestu {}: {e}", manifest_path.display()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn load_single_extension_reads_provider_js_with_index_fallback_and_errors_when_missing() {
        let dir = tempfile::tempdir().unwrap();
        let manifest = r#"{"id":"ext_a","name":"Ext A","version":"1.0.0","kind":"translator"}"#;
        fs::write(dir.path().join("manifest.json"), manifest).unwrap();
        assert!(load_single_extension(dir.path()).is_err());

        fs::write(dir.path().join("index.js"), "export default 'fallback';").unwrap();
        let fallback_loaded = load_single_extension(dir.path()).unwrap();
        assert_eq!(fallback_loaded.script_code, "export default 'fallback';");

        fs::write(dir.path().join("provider.js"), "export default {};").unwrap();
        let loaded = load_single_extension(dir.path()).unwrap();
        assert_eq!(loaded.manifest.id, "ext_a");
        assert_eq!(loaded.script_code, "export default {};");
    }

    #[test]
    fn resolve_plugin_script_path_blocks_traversal_and_absolute_paths() {
        let parent = tempfile::tempdir().unwrap();
        let ext_dir = parent.path().join("ext");
        fs::create_dir_all(ext_dir.join("sub")).unwrap();
        fs::write(parent.path().join("secret.txt"), "top-secret").unwrap();
        fs::write(ext_dir.join("provider.js"), "ok").unwrap();
        fs::write(ext_dir.join("sub").join("main.js"), "sub-ok").unwrap();

        assert!(resolve_plugin_script_path(&ext_dir, Some("../secret.txt")).is_none());
        assert!(resolve_plugin_script_path(&ext_dir, Some("..\\secret.txt")).is_none());
        assert!(resolve_plugin_script_path(&ext_dir, Some("sub/../../secret.txt")).is_none());
        assert!(
            resolve_plugin_script_path(
                &ext_dir,
                Some(&parent.path().join("secret.txt").to_string_lossy())
            )
            .is_none()
        );
        assert!(resolve_plugin_script_path(&ext_dir, Some("provider.js\0.txt")).is_none());
        assert!(resolve_plugin_script_path(&ext_dir, Some("provider.js")).is_some());
        assert!(resolve_plugin_script_path(&ext_dir, Some("sub/main.js")).is_some());
    }
}
