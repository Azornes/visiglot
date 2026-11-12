use std::path::{Path, PathBuf};

/// Normalizes a path to an absolute clean path without the Windows `\\?\` verbatim prefix.
pub fn to_clean_abs_path(path: &Path) -> PathBuf {
    let joined = if path.is_absolute() {
        path.to_path_buf()
    } else if let Ok(cwd) = std::env::current_dir() {
        cwd.join(path)
    } else {
        path.to_path_buf()
    };

    let resolved = std::fs::canonicalize(&joined).unwrap_or(joined);
    let raw = resolved.to_string_lossy();
    if let Some(stripped) = raw.strip_prefix(r"\\?\UNC\") {
        PathBuf::from(format!(r"\\{}", stripped))
    } else if let Some(stripped) = raw.strip_prefix(r"\\?\") {
        PathBuf::from(stripped)
    } else {
        resolved
    }
}

/// Searches for an executable in the system `PATH` environment variable.
pub fn find_exe_in_path(exe_name: &str) -> Option<PathBuf> {
    if let Ok(path) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path) {
            let p = dir.join(exe_name);
            if p.is_file() {
                return Some(p);
            }
        }
    }
    None
}

/// Resolves a configured executable path from plugin configs or legacy settings.
pub fn get_configured_plugin_exe(
    app_settings: &crate::config::AppSettings,
    plugin_ids: &[&str],
    legacy_path: &str,
) -> Option<PathBuf> {
    for pid in plugin_ids {
        if let Some(serde_json::Value::Object(map)) = app_settings.plugin_configs.get(*pid)
            && let Some(s) = map.get("executable_path").and_then(|v| v.as_str())
        {
            let p = PathBuf::from(s.trim());
            if !s.trim().is_empty() && p.is_file() {
                return Some(p);
            }
        }
    }
    let trimmed = legacy_path.trim();
    if !trimmed.is_empty() {
        let p = PathBuf::from(trimmed);
        if p.is_file() {
            return Some(p);
        }
    }
    None
}

/// Locates `tesseract.exe` within extra candidate directories, standard installation locations, or `PATH`.
pub fn find_tesseract_in_candidates(extra_dirs: &[&Path]) -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    for dir in extra_dirs {
        candidates.push(dir.join("tesseract.exe"));
        candidates.push(dir.join("bin").join("tesseract.exe"));
    }
    candidates.extend([
        PathBuf::from(r"C:\Program Files\Tesseract-OCR\tesseract.exe"),
        PathBuf::from(r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe"),
        PathBuf::from("models/tesseract/tesseract.exe"),
        PathBuf::from("models/tesseract/bin/tesseract.exe"),
        PathBuf::from("src-tauri/models/tesseract/tesseract.exe"),
        PathBuf::from("src-tauri/models/tesseract/bin/tesseract.exe"),
        PathBuf::from("plugins_bin/tesseract/tesseract.exe"),
    ]);

    if let Some(local_data) = dirs::data_local_dir() {
        candidates.push(local_data.join("Programs").join("Tesseract-OCR").join("tesseract.exe"));
        candidates.push(local_data.join("Tesseract-OCR").join("tesseract.exe"));
        candidates.push(local_data.join("visiglot").join("models").join("tesseract").join("tesseract.exe"));
    }

    for c in &candidates {
        if c.is_file() {
            return Some(to_clean_abs_path(c));
        }
    }

    find_exe_in_path("tesseract.exe").map(|p| to_clean_abs_path(&p))
}

/// Locates `tesseract.exe` using an explicit configured path, standard local/Windows locations, or `PATH`.
pub fn detect_tesseract_exe_from_config(custom_exe_path: &str) -> Option<PathBuf> {
    let trimmed = custom_exe_path.trim();
    if !trimmed.is_empty() {
        let p = Path::new(trimmed);
        if p.is_file() {
            return Some(to_clean_abs_path(p));
        }
    }
    find_tesseract_in_candidates(&[])
}

/// Locates `tesseract.exe` in `models_dir`, configured plugin settings, standard locations, or `PATH`.
pub fn find_tesseract_exe(
    models_dir: &Path,
    app_settings: Option<&crate::config::AppSettings>,
    check_configured: bool,
) -> Option<PathBuf> {
    if check_configured && let Some(s) = app_settings {
        if let Some(p) = get_configured_plugin_exe(
            s,
            &["tesseract_ocr", "tesseract"],
            &s.ocr.tesseract_exe_path,
        ) {
            return Some(to_clean_abs_path(&p));
        }
    }

    find_tesseract_in_candidates(&[models_dir])
}

/// Searches for `Capture2Text_CLI.exe` in a directory or its immediate child directories.
pub fn find_capture2text_in_dir(dir: &Path) -> Option<PathBuf> {
    let direct = dir.join("Capture2Text_CLI.exe");
    if direct.is_file() {
        return Some(direct);
    }
    let nested = dir.join("Capture2Text").join("Capture2Text_CLI.exe");
    if nested.is_file() {
        return Some(nested);
    }
    if dir.is_dir() && let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            let sub = entry.path();
            if sub.is_dir() {
                let candidate = sub.join("Capture2Text_CLI.exe");
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }
    None
}

/// Searches for `Capture2Text_CLI.exe` across extra candidate directories, standard locations, or `PATH`.
pub fn find_capture2text_in_candidates(extra_dirs: &[&Path]) -> Option<PathBuf> {
    for dir in extra_dirs {
        if let Some(p) = find_capture2text_in_dir(dir) {
            return Some(to_clean_abs_path(&p));
        }
    }

    let mut candidates = vec![
        PathBuf::from("src-tauri/models/capture2text/Capture2Text_CLI.exe"),
        PathBuf::from("models/capture2text/Capture2Text_CLI.exe"),
        PathBuf::from("../models/capture2text/Capture2Text_CLI.exe"),
        PathBuf::from("plugins/capture2text/Capture2Text_CLI.exe"),
        PathBuf::from("plugins_bin/capture2text/Capture2Text_CLI.exe"),
        PathBuf::from(r"C:\Program Files\Capture2Text\Capture2Text_CLI.exe"),
    ];
    if let Some(local_data) = dirs::data_local_dir() {
        candidates.push(local_data.join("visiglot").join("models").join("capture2text").join("Capture2Text_CLI.exe"));
        candidates.push(local_data.join("Capture2Text").join("Capture2Text_CLI.exe"));
    }

    for c in &candidates {
        if c.is_file() {
            return Some(to_clean_abs_path(c));
        }
    }

    find_exe_in_path("Capture2Text_CLI.exe").map(|p| to_clean_abs_path(&p))
}

/// Locates `Capture2Text_CLI.exe` using an explicit configured path, standard locations, or `PATH`.
pub fn detect_capture2text_exe_from_config(custom_exe_path: &str) -> Option<PathBuf> {
    let trimmed = custom_exe_path.trim();
    if !trimmed.is_empty() {
        let p = Path::new(trimmed);
        if p.is_file() {
            return Some(to_clean_abs_path(p));
        }
    }
    find_capture2text_in_candidates(&[])
}

/// Locates `Capture2Text_CLI.exe` in `models_dir`, configured plugin settings, standard locations, or `PATH`.
pub fn find_capture2text_exe(
    models_dir: &Path,
    app_settings: Option<&crate::config::AppSettings>,
    check_configured: bool,
) -> Option<PathBuf> {
    if check_configured && let Some(s) = app_settings {
        if let Some(p) = get_configured_plugin_exe(
            s,
            &["capture2text_ocr", "capture2text"],
            &s.ocr.capture2text_exe_path,
        ) {
            return Some(to_clean_abs_path(&p));
        }
    }

    find_capture2text_in_candidates(&[models_dir])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_to_clean_abs_path_normalization() {
        let current = std::env::current_dir().unwrap();
        let cleaned = to_clean_abs_path(&current);
        assert!(!cleaned.to_string_lossy().starts_with(r"\\?\"));
        assert!(cleaned.is_absolute());
    }

    #[test]
    fn test_find_tesseract_and_capture2text_in_custom_dirs() {
        let tmp_dir = std::env::temp_dir().join(format!("visiglot_tool_detect_test_{}", uuid::Uuid::new_v4()));
        let tess_dir = tmp_dir.join("tess");
        let c2t_dir = tmp_dir.join("c2t");
        std::fs::create_dir_all(tess_dir.join("bin")).unwrap();
        std::fs::create_dir_all(c2t_dir.join("Capture2Text")).unwrap();

        let tess_exe = tess_dir.join("bin").join("tesseract.exe");
        let c2t_exe = c2t_dir.join("Capture2Text").join("Capture2Text_CLI.exe");
        std::fs::write(&tess_exe, b"MZ").unwrap();
        std::fs::write(&c2t_exe, b"MZ").unwrap();

        let found_tess = find_tesseract_exe(&tess_dir, None, false).expect("Should find tesseract.exe in bin/");
        assert!(found_tess.ends_with("tesseract.exe"));
        assert!(!found_tess.to_string_lossy().starts_with(r"\\?\"));

        let found_c2t = find_capture2text_exe(&c2t_dir, None, false).expect("Should find Capture2Text_CLI.exe");
        assert!(found_c2t.ends_with("Capture2Text_CLI.exe"));
        assert!(!found_c2t.to_string_lossy().starts_with(r"\\?\"));

        let detected_tess = detect_tesseract_exe_from_config(&tess_exe.to_string_lossy());
        assert_eq!(detected_tess, Some(to_clean_abs_path(&tess_exe)));

        let detected_c2t = detect_capture2text_exe_from_config(&c2t_exe.to_string_lossy());
        assert_eq!(detected_c2t, Some(to_clean_abs_path(&c2t_exe)));

        let _ = std::fs::remove_dir_all(&tmp_dir);
    }

    #[test]
    fn test_get_configured_plugin_exe() {
        let tmp_dir = std::env::temp_dir().join(format!("visiglot_cfg_exe_test_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp_dir).unwrap();
        let fake_exe = tmp_dir.join("my_ocr.exe");
        std::fs::write(&fake_exe, b"MZ").unwrap();

        let mut app_settings = crate::config::AppSettings::default();
        app_settings.plugin_configs.insert(
            "tesseract_ocr".to_string(),
            serde_json::json!({ "executable_path": fake_exe.to_string_lossy() }),
        );

        let res = get_configured_plugin_exe(&app_settings, &["tesseract_ocr"], "");
        assert_eq!(res, Some(fake_exe.clone()));

        let _ = std::fs::remove_dir_all(&tmp_dir);
    }
}
