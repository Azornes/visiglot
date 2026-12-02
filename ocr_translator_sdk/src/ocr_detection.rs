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

/// Resolved Windows OneOCR library and model pair together with its origin/package tag.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OneOcrPackageArtifact {
    pub package_id: String,
    pub dll_path: PathBuf,
    pub model_path: PathBuf,
}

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

#[cfg(windows)]
fn to_wide_null(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

#[cfg(windows)]
fn from_wide_slice(buf: &[u16]) -> String {
    let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    String::from_utf16_lossy(&buf[..end])
}

#[cfg(windows)]
fn find_one_ocr_registry_packages() -> Vec<(String, PathBuf)> {
    use windows_sys::Win32::Foundation::ERROR_SUCCESS;
    use windows_sys::Win32::System::Registry::{
        HKEY, HKEY_CURRENT_USER, KEY_READ, REG_SZ, RegCloseKey, RegEnumKeyExW, RegOpenKeyExW,
        RegQueryValueExW,
    };

    let mut results = Vec::new();
    let subkey = to_wide_null(
        r"Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\Repository\Packages",
    );

    let mut hkey: HKEY = std::ptr::null_mut();
    if unsafe { RegOpenKeyExW(HKEY_CURRENT_USER, subkey.as_ptr(), 0, KEY_READ, &mut hkey) }
        != ERROR_SUCCESS
    {
        return results;
    }

    let value_name = to_wide_null("PackageRootFolder");
    let mut index: u32 = 0;
    loop {
        let mut name_buf = [0u16; 260];
        let mut name_len: u32 = name_buf.len() as u32;
        let enum_status = unsafe {
            RegEnumKeyExW(
                hkey,
                index,
                name_buf.as_mut_ptr(),
                &mut name_len,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
            )
        };
        if enum_status != ERROR_SUCCESS {
            break;
        }
        index += 1;

        let pkg_name = String::from_utf16_lossy(&name_buf[..name_len as usize]);
        if !ONE_OCR_PACKAGE_PREFIXES
            .iter()
            .any(|p| pkg_name.starts_with(p))
        {
            continue;
        }

        let pkg_wide = to_wide_null(&pkg_name);
        let mut pkg_key: HKEY = std::ptr::null_mut();
        if unsafe { RegOpenKeyExW(hkey, pkg_wide.as_ptr(), 0, KEY_READ, &mut pkg_key) }
            != ERROR_SUCCESS
        {
            continue;
        }

        let mut reg_type: u32 = 0;
        let mut data_len: u32 = 0;
        let q1 = unsafe {
            RegQueryValueExW(
                pkg_key,
                value_name.as_ptr(),
                std::ptr::null_mut(),
                &mut reg_type,
                std::ptr::null_mut(),
                &mut data_len,
            )
        };
        if q1 == ERROR_SUCCESS && reg_type == REG_SZ && data_len >= 2 {
            let mut buf = vec![0u16; (data_len as usize).div_ceil(2)];
            let q2 = unsafe {
                RegQueryValueExW(
                    pkg_key,
                    value_name.as_ptr(),
                    std::ptr::null_mut(),
                    &mut reg_type,
                    buf.as_mut_ptr() as *mut u8,
                    &mut data_len,
                )
            };
            if q2 == ERROR_SUCCESS {
                let folder = PathBuf::from(from_wide_slice(&buf));
                if folder.is_dir() {
                    results.push((pkg_name, folder));
                }
            }
        }
        unsafe { RegCloseKey(pkg_key) };
    }
    unsafe { RegCloseKey(hkey) };

    results.sort_by(|a, b| b.0.cmp(&a.0));
    results
}

#[cfg(windows)]
fn find_one_ocr_windows_apps_packages() -> Vec<(String, PathBuf)> {
    let mut results = Vec::new();
    let base = Path::new(r"C:\Program Files\WindowsApps");
    if let Ok(entries) = std::fs::read_dir(base) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if ONE_OCR_PACKAGE_PREFIXES
                .iter()
                .any(|p| name.starts_with(p))
                && entry.path().is_dir()
            {
                results.push((name, entry.path()));
            }
        }
    }
    results.sort_by(|a, b| b.0.cmp(&a.0));
    results
}

/// Locates `oneocr.dll` + `oneocr.onemodel` across explicit paths, configured directory,
/// standard local directories, and (on Windows) Microsoft Store packages.
pub fn detect_one_ocr_artifact(
    explicit_dll: &str,
    explicit_model: &str,
    custom_models_dir: &str,
    local_data_dir: Option<&Path>,
) -> Option<OneOcrPackageArtifact> {
    if let Some((dll_path, model_path)) = resolve_one_ocr_explicit_paths(explicit_dll, explicit_model)
    {
        return Some(OneOcrPackageArtifact {
            package_id: "custom_paths".to_string(),
            dll_path,
            model_path,
        });
    }

    let cfg_dir = custom_models_dir.trim();
    if !cfg_dir.is_empty()
        && let Some((dll_path, model_path)) = find_one_ocr_in_dir(Path::new(cfg_dir))
    {
        return Some(OneOcrPackageArtifact {
            package_id: "custom_dir".to_string(),
            dll_path,
            model_path,
        });
    }

    for dir in one_ocr_local_candidate_dirs(local_data_dir) {
        if let Some((dll_path, model_path)) = find_one_ocr_in_dir(&dir) {
            return Some(OneOcrPackageArtifact {
                package_id: "local".to_string(),
                dll_path,
                model_path,
            });
        }
    }

    #[cfg(windows)]
    {
        fn find_artifact_in_packages(pkgs: &[(String, PathBuf)]) -> Option<OneOcrPackageArtifact> {
            for prefix in ONE_OCR_PACKAGE_PREFIXES {
                for (pkg_id, root) in pkgs.iter().filter(|(id, _)| id.starts_with(prefix)) {
                    if let Some((dll_path, model_path)) = find_one_ocr_in_dir(root) {
                        return Some(OneOcrPackageArtifact {
                            package_id: pkg_id.clone(),
                            dll_path,
                            model_path,
                        });
                    }
                }
            }
            None
        }

        let store_pkgs = find_one_ocr_registry_packages();
        if let Some(artifact) = find_artifact_in_packages(&store_pkgs) {
            return Some(artifact);
        }

        let apps_pkgs = find_one_ocr_windows_apps_packages();
        if let Some(artifact) = find_artifact_in_packages(&apps_pkgs) {
            return Some(artifact);
        }
    }

    None
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PpOcrV6AssetNames {
    pub tier: &'static str,
    pub det_candidates: [&'static str; 2],
    pub rec_candidates: [&'static str; 2],
    pub dict_file: &'static str,
}

/// Normalizes a PP-OCRv6 model tier (`"tiny"`, `"small"`, or `"medium"`).
/// Aliases `"base"` and `"server"` map to `"medium"`; empty or unknown values default to `"small"`.
pub fn normalize_ppocrv6_tier(raw: &str) -> &'static str {
    match raw.trim().to_ascii_lowercase().as_str() {
        "tiny" => "tiny",
        "medium" | "base" | "server" => "medium",
        _ => "small",
    }
}

/// Returns the canonical (RapidOCR) and alternate (Paddle) PP-OCRv6 asset filenames for `raw_tier`.
pub fn ppocrv6_asset_names(raw_tier: &str) -> PpOcrV6AssetNames {
    match normalize_ppocrv6_tier(raw_tier) {
        "tiny" => PpOcrV6AssetNames {
            tier: "tiny",
            det_candidates: ["PP-OCRv6_det_tiny.onnx", "ppocrv6_tiny_det.onnx"],
            rec_candidates: ["PP-OCRv6_rec_tiny.onnx", "ppocrv6_tiny_rec.onnx"],
            dict_file: "ppocrv6_tiny_dict.txt",
        },
        "medium" => PpOcrV6AssetNames {
            tier: "medium",
            det_candidates: ["PP-OCRv6_det_medium.onnx", "ppocrv6_medium_det.onnx"],
            rec_candidates: ["PP-OCRv6_rec_medium.onnx", "ppocrv6_medium_rec.onnx"],
            dict_file: "ppocrv6_dict.txt",
        },
        _ => PpOcrV6AssetNames {
            tier: "small",
            det_candidates: ["PP-OCRv6_det_small.onnx", "ppocrv6_small_det.onnx"],
            rec_candidates: ["PP-OCRv6_rec_small.onnx", "ppocrv6_small_rec.onnx"],
            dict_file: "ppocrv6_dict.txt",
        },
    }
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

        let art_explicit = detect_one_ocr_artifact(&dll.to_string_lossy(), "", "", None)
            .expect("detect_one_ocr_artifact explicit");
        assert_eq!(art_explicit.package_id, "custom_paths");
        assert_eq!(art_explicit.dll_path, dll);
        assert_eq!(art_explicit.model_path, model);

        let art_dir = detect_one_ocr_artifact("", "", &root.to_string_lossy(), None)
            .expect("detect_one_ocr_artifact custom dir");
        assert_eq!(art_dir.package_id, "custom_dir");
        assert_eq!(art_dir.dll_path, dll);
        assert_eq!(art_dir.model_path, model);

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

    #[test]
    fn normalizes_ppocrv6_tiers_and_resolves_asset_names() {
        assert_eq!(normalize_ppocrv6_tier("tiny"), "tiny");
        assert_eq!(normalize_ppocrv6_tier(" TINY "), "tiny");
        assert_eq!(normalize_ppocrv6_tier("small"), "small");
        assert_eq!(normalize_ppocrv6_tier(""), "small");
        assert_eq!(normalize_ppocrv6_tier("unknown"), "small");
        assert_eq!(normalize_ppocrv6_tier("medium"), "medium");
        assert_eq!(normalize_ppocrv6_tier("base"), "medium");
        assert_eq!(normalize_ppocrv6_tier("SERVER"), "medium");

        let tiny = ppocrv6_asset_names("tiny");
        assert_eq!(tiny.tier, "tiny");
        assert_eq!(tiny.det_candidates, ["PP-OCRv6_det_tiny.onnx", "ppocrv6_tiny_det.onnx"]);
        assert_eq!(tiny.rec_candidates, ["PP-OCRv6_rec_tiny.onnx", "ppocrv6_tiny_rec.onnx"]);
        assert_eq!(tiny.dict_file, "ppocrv6_tiny_dict.txt");

        let medium = ppocrv6_asset_names("base");
        assert_eq!(medium.tier, "medium");
        assert_eq!(medium.det_candidates, ["PP-OCRv6_det_medium.onnx", "ppocrv6_medium_det.onnx"]);
        assert_eq!(medium.rec_candidates, ["PP-OCRv6_rec_medium.onnx", "ppocrv6_medium_rec.onnx"]);
        assert_eq!(medium.dict_file, "ppocrv6_dict.txt");

        let small = ppocrv6_asset_names("");
        assert_eq!(small.tier, "small");
        assert_eq!(small.det_candidates, ["PP-OCRv6_det_small.onnx", "ppocrv6_small_det.onnx"]);
        assert_eq!(small.rec_candidates, ["PP-OCRv6_rec_small.onnx", "ppocrv6_small_rec.onnx"]);
        assert_eq!(small.dict_file, "ppocrv6_dict.txt");
    }
}
