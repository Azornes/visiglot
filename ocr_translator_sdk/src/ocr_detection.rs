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

pub const PP_DOCLAYOUT_PRIMARY_MODEL: &str = "pp_doclayout_s.onnx";
pub const PP_DOCLAYOUT_LEGACY_DIR_MODEL: &str = "pp_doclayout.onnx";
pub const PP_DOCLAYOUT_LEGACY_REL_PATHS: &[&str] = &[
    "models/pp_doclayout.onnx",
    "models/picodet_lcnet_layout.onnx",
];

/// Resolves the PP-DocLayout ONNX model path within `dir`, checking primary `pp_doclayout_s.onnx`
/// before legacy `pp_doclayout.onnx`, and falling back to `dir.join(PP_DOCLAYOUT_PRIMARY_MODEL)`.
pub fn resolve_pp_doclayout_model_in_dir(dir: &Path) -> PathBuf {
    let primary = dir.join(PP_DOCLAYOUT_PRIMARY_MODEL);
    if primary.is_file() {
        return primary;
    }
    let legacy = dir.join(PP_DOCLAYOUT_LEGACY_DIR_MODEL);
    if legacy.is_file() {
        return legacy;
    }
    primary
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
        candidates.push(
            local_data
                .join("Programs")
                .join("Tesseract-OCR")
                .join("tesseract.exe"),
        );
        candidates.push(local_data.join("Tesseract-OCR").join("tesseract.exe"));
        candidates.push(
            local_data
                .join("visiglot")
                .join("models")
                .join("tesseract")
                .join("tesseract.exe"),
        );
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
    if dir.is_dir()
        && let Ok(entries) = std::fs::read_dir(dir)
    {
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

/// Returns true if the requested execution device asks for GPU / DirectML acceleration.
pub fn is_directml_device(device: &str) -> bool {
    let trimmed = device.trim();
    trimmed.eq_ignore_ascii_case("gpu") || trimmed.eq_ignore_ascii_case("directml")
}

/// Specification for resolving a plugin's model directory across configured overrides,
/// executable-adjacent paths, working-directory relative paths, and `%LOCALAPPDATA%/visiglot/models`.
#[derive(Debug, Clone, Copy, Default)]
pub struct PluginModelDirSpec<'a> {
    pub configured_dir: &'a str,
    pub env_var: Option<&'a str>,
    pub model_subdir: &'a str,
    pub exe_rel_candidates: &'a [&'a str],
    pub rel_candidates: &'a [&'a str],
    pub strict_configured_dir: bool,
    pub fallback_to_local_data: bool,
    pub fallback_to_configured_dir: bool,
}

/// Builds the ordered list of candidate model directories for a plugin from [`PluginModelDirSpec`].
pub fn plugin_model_candidate_dirs(
    spec: &PluginModelDirSpec<'_>,
    local_data_dir: Option<&Path>,
) -> Vec<PathBuf> {
    let configured = spec.configured_dir.trim();
    if spec.strict_configured_dir {
        if !configured.is_empty() {
            return vec![PathBuf::from(configured)];
        }
        if let Some(env_name) = spec.env_var
            && let Ok(env_path) = std::env::var(env_name)
        {
            let trimmed = env_path.trim();
            if !trimmed.is_empty() {
                return vec![PathBuf::from(trimmed)];
            }
        }
    }

    let mut candidates = Vec::new();
    if !configured.is_empty() {
        candidates.push(PathBuf::from(configured));
    }

    if !spec.exe_rel_candidates.is_empty()
        && let Some(parent) = std::env::current_exe()
            .ok()
            .and_then(|e| e.parent().map(|p| p.to_path_buf()))
    {
        for rel in spec.exe_rel_candidates {
            candidates.push(parent.join(rel));
        }
    }

    for rel in spec.rel_candidates {
        candidates.push(PathBuf::from(rel));
    }

    if let Some(local_data) = local_data_dir {
        candidates.push(
            local_data
                .join("visiglot")
                .join("models")
                .join(spec.model_subdir),
        );
    }

    candidates
}

/// Resolves a plugin's model directory using a custom candidate priority scorer (`0` = no preference,
/// higher score wins; ties preserve candidate order), then falling back to the first existing
/// candidate and finally the configured/local-data/default fallback path.
pub fn resolve_plugin_models_dir_with<F>(
    spec: &PluginModelDirSpec<'_>,
    local_data_dir: Option<&Path>,
    mut scorer: F,
) -> PathBuf
where
    F: FnMut(&Path) -> usize,
{
    let candidates = plugin_model_candidate_dirs(spec, local_data_dir);

    let mut best: Option<(usize, &PathBuf)> = None;
    for dir in &candidates {
        let score = scorer(dir);
        if score > 0 && best.is_none_or(|(best_score, _)| score > best_score) {
            best = Some((score, dir));
        }
    }
    if let Some((_, best_dir)) = best {
        return best_dir.clone();
    }

    if let Some(existing) = candidates.into_iter().find(|dir| dir.exists()) {
        return existing;
    }

    let configured = spec.configured_dir.trim();
    if spec.fallback_to_configured_dir && !configured.is_empty() {
        return PathBuf::from(configured);
    }

    if spec.fallback_to_local_data
        && let Some(local_data) = local_data_dir
    {
        return local_data
            .join("visiglot")
            .join("models")
            .join(spec.model_subdir);
    }

    PathBuf::from("models").join(spec.model_subdir)
}

/// Resolves a plugin's model directory by picking the first existing candidate directory,
/// applying the spec's configured/local-data fallback if none exist yet.
pub fn resolve_plugin_models_dir(
    spec: &PluginModelDirSpec<'_>,
    local_data_dir: Option<&Path>,
) -> PathBuf {
    resolve_plugin_models_dir_with(spec, local_data_dir, |_| 0)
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

        let explicit_tess =
            detect_tesseract_exe(Some(&tess_exe.to_string_lossy()), &[], None).unwrap();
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
        assert_eq!(
            tiny.det_candidates,
            ["PP-OCRv6_det_tiny.onnx", "ppocrv6_tiny_det.onnx"]
        );
        assert_eq!(
            tiny.rec_candidates,
            ["PP-OCRv6_rec_tiny.onnx", "ppocrv6_tiny_rec.onnx"]
        );
        assert_eq!(tiny.dict_file, "ppocrv6_tiny_dict.txt");

        let medium = ppocrv6_asset_names("base");
        assert_eq!(medium.tier, "medium");
        assert_eq!(
            medium.det_candidates,
            ["PP-OCRv6_det_medium.onnx", "ppocrv6_medium_det.onnx"]
        );
        assert_eq!(
            medium.rec_candidates,
            ["PP-OCRv6_rec_medium.onnx", "ppocrv6_medium_rec.onnx"]
        );
        assert_eq!(medium.dict_file, "ppocrv6_dict.txt");

        let small = ppocrv6_asset_names("");
        assert_eq!(small.tier, "small");
        assert_eq!(
            small.det_candidates,
            ["PP-OCRv6_det_small.onnx", "ppocrv6_small_det.onnx"]
        );
        assert_eq!(
            small.rec_candidates,
            ["PP-OCRv6_rec_small.onnx", "ppocrv6_small_rec.onnx"]
        );
        assert_eq!(small.dict_file, "ppocrv6_dict.txt");
    }

    #[test]
    fn recognizes_directml_device_strings() {
        assert!(is_directml_device("gpu"));
        assert!(is_directml_device(" DirectML "));
        assert!(!is_directml_device("cpu"));
        assert!(!is_directml_device(""));
    }

    #[test]
    fn resolves_plugin_model_dirs_across_priorities_and_fallbacks() {
        let root = make_temp_dir("plugin_dirs");
        let existing_dir = root.join("existing");
        let scored_dir = root.join("scored");
        let local_data = root.join("local_app_data");
        std::fs::create_dir_all(&existing_dir).unwrap();
        std::fs::create_dir_all(&scored_dir).unwrap();
        std::fs::write(scored_dir.join("weights.bin"), b"OK").unwrap();

        let existing_str = existing_dir.to_string_lossy().to_string();
        let scored_str = scored_dir.to_string_lossy().to_string();
        let rel_slices: &[&str] = &[&existing_str, &scored_str];

        // Higher-scored later candidate beats earlier existing directory
        let spec_scored = PluginModelDirSpec {
            configured_dir: "",
            model_subdir: "pocket_tts",
            rel_candidates: rel_slices,
            fallback_to_configured_dir: true,
            ..Default::default()
        };
        let picked = resolve_plugin_models_dir_with(&spec_scored, Some(&local_data), |dir| {
            usize::from(dir.join("weights.bin").is_file())
        });
        assert_eq!(picked, scored_dir);

        // Missing configured dir with strict=true short-circuits candidate list and falls back to models/<subdir>
        let missing_dir = root.join("missing");
        let missing_str = missing_dir.to_string_lossy().to_string();
        let spec_strict = PluginModelDirSpec {
            configured_dir: &missing_str,
            model_subdir: "pp_ocrv6",
            rel_candidates: &[&existing_str],
            strict_configured_dir: true,
            ..Default::default()
        };
        assert_eq!(
            plugin_model_candidate_dirs(&spec_strict, Some(&local_data)),
            vec![missing_dir.clone()]
        );
        assert_eq!(
            resolve_plugin_models_dir(&spec_strict, Some(&local_data)),
            PathBuf::from("models").join("pp_ocrv6")
        );

        // fallback_to_local_data picks local_data/visiglot/models/<subdir> when nothing exists
        let spec_local_fallback = PluginModelDirSpec {
            configured_dir: &missing_str,
            model_subdir: "rapid_ocr",
            fallback_to_local_data: true,
            ..Default::default()
        };
        assert_eq!(
            resolve_plugin_models_dir(&spec_local_fallback, Some(&local_data)),
            local_data.join("visiglot").join("models").join("rapid_ocr")
        );

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn resolves_pp_doclayout_primary_and_legacy_model_in_dir() {
        let root = make_temp_dir("doclayout_model");
        assert_eq!(
            resolve_pp_doclayout_model_in_dir(&root),
            root.join(PP_DOCLAYOUT_PRIMARY_MODEL)
        );

        let legacy = root.join(PP_DOCLAYOUT_LEGACY_DIR_MODEL);
        std::fs::write(&legacy, b"legacy").unwrap();
        assert_eq!(resolve_pp_doclayout_model_in_dir(&root), legacy);

        let primary = root.join(PP_DOCLAYOUT_PRIMARY_MODEL);
        std::fs::write(&primary, b"primary").unwrap();
        assert_eq!(resolve_pp_doclayout_model_in_dir(&root), primary);

        let _ = std::fs::remove_dir_all(&root);
    }
}
