//! Portable mode support for Visiglot.
//!
//! When a marker file named `portable` exists next to the executable (containing
//! `"Visiglot Portable Mode"`, or alongside an existing `Data/` directory), all
//! user data (settings, models, recordings, logs, and `HF_HOME`) is redirected
//! into `<exe_dir>/Data/` instead of the OS app-data directory.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;

pub const PORTABLE_MARKER_FILE: &str = "portable";
pub const VELOPACK_PORTABLE_MARKER_FILE: &str = ".portable";
pub const PORTABLE_MAGIC: &str = "Visiglot Portable Mode";

static PORTABLE_DATA_DIR: OnceLock<Option<PathBuf>> = OnceLock::new();

fn is_valid_portable_marker(path: &Path) -> bool {
    std::fs::read_to_string(path)
        .map(|s| s.trim() == PORTABLE_MAGIC)
        .unwrap_or(false)
}

fn hugging_face_home(data_dir: &Path) -> PathBuf {
    data_dir.join("huggingface")
}

/// Detects portable mode once at process startup, before Tauri resolves `app_data_dir`.
pub fn init() {
    PORTABLE_DATA_DIR.get_or_init(|| {
        let exe_path = std::env::current_exe().ok()?;
        let exe_dir = exe_path.parent()?;
        resolve_portable_dir_in(exe_dir)
    });
}

fn resolve_portable_dir_in(exe_dir: &Path) -> Option<PathBuf> {
    // Velopack Portable.zip places `.portable` at the package root alongside `current\` and `Update.exe`.
    // Keep `Data/` at the package root so updates replacing `current\` never wipe user data.
    if exe_dir
        .file_name()
        .is_some_and(|name| name.eq_ignore_ascii_case("current"))
        && let Some(root_dir) = exe_dir.parent()
        && root_dir.join(VELOPACK_PORTABLE_MARKER_FILE).is_file()
    {
        let data_dir = root_dir.join("Data");
        if !data_dir.exists() {
            std::fs::create_dir_all(&data_dir).ok()?;
        }
        let hf_home = hugging_face_home(&data_dir);
        unsafe {
            std::env::set_var("HF_HOME", &hf_home);
        }
        log::info!(
            "[Portable] Active Velopack portable data dir: {}",
            data_dir.display()
        );
        return Some(data_dir);
    }

    let marker_path = exe_dir.join(PORTABLE_MARKER_FILE);
    let dot_marker_path = exe_dir.join(VELOPACK_PORTABLE_MARKER_FILE);
    let data_dir = exe_dir.join("Data");

    let is_portable = if is_valid_portable_marker(&marker_path) || dot_marker_path.is_file() {
        true
    } else if marker_path.is_file() && data_dir.is_dir() {
        let _ = std::fs::write(&marker_path, PORTABLE_MAGIC);
        true
    } else {
        false
    };

    if !is_portable {
        return None;
    }

    if !data_dir.exists() {
        std::fs::create_dir_all(&data_dir).ok()?;
    }
    let hf_home = hugging_face_home(&data_dir);
    unsafe {
        std::env::set_var("HF_HOME", &hf_home);
    }
    log::info!(
        "[Portable] Active portable data dir: {}",
        data_dir.display()
    );
    Some(data_dir)
}

/// Returns `true` when Visiglot is running in portable mode.
pub fn is_portable() -> bool {
    PORTABLE_DATA_DIR.get().and_then(|v| v.as_ref()).is_some()
}

/// Returns the portable `Data/` path when active, or `None` otherwise.
pub fn data_dir() -> Option<&'static PathBuf> {
    PORTABLE_DATA_DIR.get().and_then(|v| v.as_ref())
}

/// Returns the portable `Data/` directory if active, otherwise `default_dir`.
pub fn resolve_app_data_dir(default_dir: PathBuf) -> PathBuf {
    data_dir().cloned().unwrap_or(default_dir)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_valid_marker_and_ignores_missing_or_unrelated_file() {
        let dir = tempfile::tempdir().unwrap();
        assert!(resolve_portable_dir_in(dir.path()).is_none());

        std::fs::write(dir.path().join(PORTABLE_MARKER_FILE), "something else").unwrap();
        assert!(resolve_portable_dir_in(dir.path()).is_none());

        std::fs::write(dir.path().join(PORTABLE_MARKER_FILE), PORTABLE_MAGIC).unwrap();
        let data = resolve_portable_dir_in(dir.path()).expect("portable data dir");
        assert_eq!(data, dir.path().join("Data"));
        assert!(data.is_dir());
        assert_eq!(hugging_face_home(&data), data.join("huggingface"));
    }

    #[test]
    fn upgrades_empty_marker_when_data_dir_already_exists() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join(PORTABLE_MARKER_FILE), "").unwrap();
        std::fs::create_dir_all(dir.path().join("Data")).unwrap();

        let data = resolve_portable_dir_in(dir.path()).expect("upgraded portable data dir");
        assert_eq!(data, dir.path().join("Data"));
        assert!(is_valid_portable_marker(
            &dir.path().join(PORTABLE_MARKER_FILE)
        ));
    }

    #[test]
    fn detects_velopack_root_dot_portable_marker_outside_current() {
        let root = tempfile::tempdir().unwrap();
        let current = root.path().join("current");
        std::fs::create_dir_all(&current).unwrap();
        std::fs::write(root.path().join(VELOPACK_PORTABLE_MARKER_FILE), "").unwrap();

        let data = resolve_portable_dir_in(&current).expect("velopack portable data dir");
        assert_eq!(data, root.path().join("Data"));
        assert!(data.is_dir());
    }
}
