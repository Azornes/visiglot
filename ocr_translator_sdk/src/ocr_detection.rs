use std::path::{Path, PathBuf};

/// Subdirectories inside local or WindowsApps OneOCR packages where `oneocr.dll` and `oneocr.onemodel` may reside.
pub const ONE_OCR_SUBDIRS: [&str; 5] = [
    "",
    "SnippingTool",
    r"SnippingTool\SnippingTool.Vision.Interop",
    "SnippingToolSandbox",
    "PaintApp",
];

/// Windows Store package name prefixes that ship Windows OneOCR artifacts.
pub const ONE_OCR_PACKAGE_PREFIXES: [&str; 3] = [
    "Microsoft.ScreenSketch_",
    "Microsoft.Windows.Photos_",
    "Microsoft.Paint_",
];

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

/// Resolves explicit `oneocr.dll` / `oneocr.onemodel` configuration paths, inferring the sibling file
/// from the same directory when only one path is explicitly configured.
pub fn resolve_one_ocr_explicit_paths(dll_cfg: &str, model_cfg: &str) -> Option<(PathBuf, PathBuf)> {
    let cfg_dll = dll_cfg.trim();
    let cfg_model = model_cfg.trim();
    if cfg_dll.is_empty() && cfg_model.is_empty() {
        return None;
    }

    let dll_path = if !cfg_dll.is_empty() {
        PathBuf::from(cfg_dll)
    } else {
        PathBuf::from(cfg_model)
            .parent()
            .map(|p| p.join("oneocr.dll"))
            .unwrap_or_else(|| PathBuf::from("oneocr.dll"))
    };
    let model_path = if !cfg_model.is_empty() {
        PathBuf::from(cfg_model)
    } else {
        dll_path
            .parent()
            .map(|p| p.join("oneocr.onemodel"))
            .unwrap_or_else(|| PathBuf::from("oneocr.onemodel"))
    };

    if dll_path.is_file() && model_path.is_file() {
        Some((dll_path, model_path))
    } else {
        None
    }
}

/// Checks `base` and its known OneOCR package subdirectories for `oneocr.dll` + `oneocr.onemodel`.
pub fn find_one_ocr_in_dir(base: &Path) -> Option<(PathBuf, PathBuf)> {
    if !base.is_dir() {
        return None;
    }
    for sub in ONE_OCR_SUBDIRS {
        let dir = if sub.is_empty() {
            base.to_path_buf()
        } else {
            base.join(sub)
        };
        let dll = dir.join("oneocr.dll");
        let model = dir.join("oneocr.onemodel");
        if dll.is_file() && model.is_file() {
            return Some((dll, model));
        }
    }
    None
}

/// Returns the standard local candidate directories to search for bundled or user-installed OneOCR artifacts.
pub fn one_ocr_local_candidate_dirs(local_data_dir: Option<&Path>) -> Vec<PathBuf> {
    let mut local_candidates = Vec::new();
    if let Some(parent) = std::env::current_exe()
        .ok()
        .and_then(|e| e.parent().map(|p| p.to_path_buf()))
    {
        local_candidates.push(parent.join("models").join("one_ocr"));
        local_candidates.push(parent.join("plugins").join("one_ocr"));
    }
    local_candidates.push(PathBuf::from("models/one_ocr"));
    local_candidates.push(PathBuf::from("src-tauri/models/one_ocr"));
    local_candidates.push(PathBuf::from("../models/one_ocr"));
    local_candidates.push(PathBuf::from("plugins/one_ocr"));
    if let Some(local_data) = local_data_dir {
        local_candidates.push(local_data.join("visiglot").join("models").join("one_ocr"));
    }
    local_candidates
}

/// Searches for `tesseract.exe` in extra candidate directories, standard installation paths, or `PATH`.
pub fn find_tesseract_in_candidates(
    extra_dirs: &[&Path],
    local_data_dir: Option<&Path>,
) -> Option<PathBuf> {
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

    if let Some(local_data) = local_data_dir {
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

/// Locates `tesseract.exe` starting from an optional explicit path, then standard locations and `PATH`.
pub fn detect_tesseract_exe(
    explicit_path: Option<&str>,
    extra_dirs: &[&Path],
    local_data_dir: Option<&Path>,
) -> Option<PathBuf> {
    if let Some(raw) = explicit_path {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            let p = Path::new(trimmed);
            if p.is_file() {
                return Some(to_clean_abs_path(p));
            }
        }
    }
    find_tesseract_in_candidates(extra_dirs, local_data_dir)
}

/// Searches for `Capture2Text_CLI.exe` in a directory, `Capture2Text/`, or immediate child directories.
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
pub fn find_capture2text_in_candidates(
    extra_dirs: &[&Path],
    local_data_dir: Option<&Path>,
) -> Option<PathBuf> {
    for dir in extra_dirs {
        if let Some(p) = find_capture2text_in_dir(dir) {
            return Some(to_clean_abs_path(&p));
        }
    }

    let mut candidates = vec![
        PathBuf::from("src-tauri/models/capture2text/Capture2Text_CLI.exe"),
        PathBuf::from("models/capture2text/Capture2Text_CLI.exe"),
        PathBuf::from("../models/capture2text/Capture2Text_CLI.exe"),
        PathBuf::from("../../models/capture2text/Capture2Text_CLI.exe"),
        PathBuf::from("../../../models/capture2text/Capture2Text_CLI.exe"),
        PathBuf::from("plugins/capture2text/Capture2Text_CLI.exe"),
        PathBuf::from("plugins_bin/capture2text/Capture2Text_CLI.exe"),
        PathBuf::from(r"C:\Program Files\Capture2Text\Capture2Text_CLI.exe"),
    ];
    if let Some(local_data) = local_data_dir {
        candidates.push(
            local_data
                .join("visiglot")
                .join("models")
                .join("capture2text")
                .join("Capture2Text_CLI.exe"),
        );
        candidates.push(local_data.join("Capture2Text").join("Capture2Text_CLI.exe"));
    }

    for c in &candidates {
        if c.is_file() {
            return Some(to_clean_abs_path(c));
        }
    }

    find_exe_in_path("Capture2Text_CLI.exe").map(|p| to_clean_abs_path(&p))
}

/// Locates `Capture2Text_CLI.exe` starting from an optional explicit path, then standard locations and `PATH`.
pub fn detect_capture2text_exe(
    explicit_path: Option<&str>,
    extra_dirs: &[&Path],
    local_data_dir: Option<&Path>,
) -> Option<PathBuf> {
    if let Some(raw) = explicit_path {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            let p = Path::new(trimmed);
            if p.is_file() {
                return Some(to_clean_abs_path(p));
            }
        }
    }
    find_capture2text_in_candidates(extra_dirs, local_data_dir)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn make_temp_dir(prefix: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("visiglot_sdk_{prefix}_{nanos}"));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn resolves_one_ocr_explicit_and_subdir_artifacts() {
        let root = make_temp_dir("oneocr");
        let snip = root.join("SnippingTool");
        std::fs::create_dir_all(&snip).unwrap();
        let dll = snip.join("oneocr.dll");
        let model = snip.join("oneocr.onemodel");
        std::fs::write(&dll, b"MZ").unwrap();
        std::fs::write(&model, b"MODEL").unwrap();

        let (found_dll, found_model) = find_one_ocr_in_dir(&root).expect("should find in SnippingTool");
        assert_eq!(found_dll, dll);
        assert_eq!(found_model, model);

        let by_dll = resolve_one_ocr_explicit_paths(&dll.to_string_lossy(), "")
            .expect("should infer sibling model");
        assert_eq!(by_dll.1, model);

        let by_model = resolve_one_ocr_explicit_paths("", &model.to_string_lossy())
            .expect("should infer sibling dll");
        assert_eq!(by_model.0, dll);

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn detects_tesseract_and_capture2text_from_explicit_and_extra_dirs() {
        let root = make_temp_dir("tools");
        let tess_bin = root.join("tess").join("bin");
        let c2t_sub = root.join("c2t").join("Capture2Text");
        std::fs::create_dir_all(&tess_bin).unwrap();
        std::fs::create_dir_all(&c2t_sub).unwrap();

        let tess_exe = tess_bin.join("tesseract.exe");
        let c2t_exe = c2t_sub.join("Capture2Text_CLI.exe");
        std::fs::write(&tess_exe, b"MZ").unwrap();
        std::fs::write(&c2t_exe, b"MZ").unwrap();

        let tess_root = root.join("tess");
        let c2t_root = root.join("c2t");

        let found_tess = detect_tesseract_exe(None, &[&tess_root], None).unwrap();
        assert_eq!(found_tess, to_clean_abs_path(&tess_exe));

        let found_c2t = detect_capture2text_exe(None, &[&c2t_root], None).unwrap();
        assert_eq!(found_c2t, to_clean_abs_path(&c2t_exe));

        let explicit_tess = detect_tesseract_exe(Some(&tess_exe.to_string_lossy()), &[], None).unwrap();
        assert_eq!(explicit_tess, to_clean_abs_path(&tess_exe));

        let _ = std::fs::remove_dir_all(&root);
    }
}
