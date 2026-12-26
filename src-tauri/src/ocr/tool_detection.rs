pub use ocr_translator_sdk::{find_capture2text_in_dir, find_exe_in_path, to_clean_abs_path};
use std::path::{Path, PathBuf};

/// Resolves a configured executable path from plugin configs or legacy settings.
pub fn get_configured_plugin_exe(
    app_settings: &crate::config::AppSettings,
    plugin_ids: &[&str],
    legacy_path: &str,
) -> Option<PathBuf> {
    for pid in plugin_ids {
        if let Some(raw_path) = app_settings.first_plugin_config_str(&[*pid], &["executable_path"])
        {
            let p = PathBuf::from(raw_path);
            if p.is_file() {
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

/// Supported external CLI OCR executables managed across plugin settings and local models.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ExternalOcrTool {
    Tesseract,
    Capture2Text,
}

impl ExternalOcrTool {
    /// Maps a canonical OCR engine identifier to the corresponding external tool variant.
    pub fn from_canonical_engine(engine: &str) -> Option<Self> {
        match engine {
            "tesseract" => Some(Self::Tesseract),
            "capture2text" => Some(Self::Capture2Text),
            _ => None,
        }
    }

    pub const fn tool_key(self) -> &'static str {
        match self {
            Self::Tesseract => "tesseract",
            Self::Capture2Text => "capture2text",
        }
    }

    pub const fn plugin_ids(self) -> &'static [&'static str] {
        match self {
            Self::Tesseract => &["tesseract_ocr", "tesseract"],
            Self::Capture2Text => &["capture2text_ocr", "capture2text"],
        }
    }

    pub const fn primary_exe_name(self) -> &'static str {
        match self {
            Self::Tesseract => "tesseract.exe",
            Self::Capture2Text => "Capture2Text_CLI.exe",
        }
    }

    fn legacy_configured_path(self, app_settings: &crate::config::AppSettings) -> &str {
        match self {
            Self::Tesseract => &app_settings.ocr.tesseract_exe_path,
            Self::Capture2Text => &app_settings.ocr.capture2text_exe_path,
        }
    }

    fn find_in_candidates(self, extra_dirs: &[&Path]) -> Option<PathBuf> {
        match self {
            Self::Tesseract => find_tesseract_in_candidates(extra_dirs),
            Self::Capture2Text => find_capture2text_in_candidates(extra_dirs),
        }
    }
}

/// Locates `tesseract.exe` within extra candidate directories, standard installation locations, or `PATH`.
pub fn find_tesseract_in_candidates(extra_dirs: &[&Path]) -> Option<PathBuf> {
    let local_data = dirs::data_local_dir();
    ocr_translator_sdk::find_tesseract_in_candidates(extra_dirs, local_data.as_deref())
}

/// Locates `tesseract.exe` using an explicit configured path, standard local/Windows locations, or `PATH`.
pub fn detect_tesseract_exe_from_config(custom_exe_path: &str) -> Option<PathBuf> {
    let local_data = dirs::data_local_dir();
    ocr_translator_sdk::detect_tesseract_exe(Some(custom_exe_path), &[], local_data.as_deref())
}

/// Searches for `Capture2Text_CLI.exe` across extra candidate directories, standard locations, or `PATH`.
pub fn find_capture2text_in_candidates(extra_dirs: &[&Path]) -> Option<PathBuf> {
    let local_data = dirs::data_local_dir();
    ocr_translator_sdk::find_capture2text_in_candidates(extra_dirs, local_data.as_deref())
}

/// Locates `Capture2Text_CLI.exe` using an explicit configured path, standard locations, or `PATH`.
pub fn detect_capture2text_exe_from_config(custom_exe_path: &str) -> Option<PathBuf> {
    let local_data = dirs::data_local_dir();
    ocr_translator_sdk::detect_capture2text_exe(Some(custom_exe_path), &[], local_data.as_deref())
}

/// Locates an external OCR executable in `models_dir`, configured plugin settings, standard locations, or `PATH`.
pub fn find_external_ocr_exe(
    tool: ExternalOcrTool,
    models_dir: &Path,
    app_settings: Option<&crate::config::AppSettings>,
    check_configured: bool,
) -> Option<PathBuf> {
    if check_configured
        && let Some(s) = app_settings
        && let Some(p) =
            get_configured_plugin_exe(s, tool.plugin_ids(), tool.legacy_configured_path(s))
    {
        return Some(to_clean_abs_path(&p));
    }

    tool.find_in_candidates(&[models_dir])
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
        let tmp_dir = std::env::temp_dir().join(format!(
            "visiglot_tool_detect_test_{}",
            uuid::Uuid::new_v4()
        ));
        let tess_dir = tmp_dir.join("tess");
        let c2t_dir = tmp_dir.join("c2t");
        std::fs::create_dir_all(tess_dir.join("bin")).unwrap();
        std::fs::create_dir_all(c2t_dir.join("Capture2Text")).unwrap();

        let tess_exe = tess_dir.join("bin").join("tesseract.exe");
        let c2t_exe = c2t_dir.join("Capture2Text").join("Capture2Text_CLI.exe");
        std::fs::write(&tess_exe, b"MZ").unwrap();
        std::fs::write(&c2t_exe, b"MZ").unwrap();

        let found_tess = find_external_ocr_exe(ExternalOcrTool::Tesseract, &tess_dir, None, false)
            .expect("Should find tesseract.exe in bin/");
        assert!(found_tess.ends_with("tesseract.exe"));
        assert!(!found_tess.to_string_lossy().starts_with(r"\\?\"));

        let found_c2t = find_external_ocr_exe(ExternalOcrTool::Capture2Text, &c2t_dir, None, false)
            .expect("Should find Capture2Text_CLI.exe");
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
        let tmp_dir =
            std::env::temp_dir().join(format!("visiglot_cfg_exe_test_{}", uuid::Uuid::new_v4()));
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

        // Falls through to second plugin_id when first points to a missing file
        app_settings.plugin_configs.insert(
            "tesseract_ocr".to_string(),
            serde_json::json!({ "executable_path": tmp_dir.join("missing.exe").to_string_lossy() }),
        );
        app_settings.plugin_configs.insert(
            "tesseract".to_string(),
            serde_json::json!({ "executable_path": fake_exe.to_string_lossy() }),
        );
        let fallback_res =
            get_configured_plugin_exe(&app_settings, &["tesseract_ocr", "tesseract"], "");
        assert_eq!(fallback_res, Some(fake_exe.clone()));

        let _ = std::fs::remove_dir_all(&tmp_dir);
    }

    #[test]
    fn test_find_configured_tesseract_and_capture2text_paths() {
        let tmp_dir =
            std::env::temp_dir().join(format!("visiglot_cfg_tools_test_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp_dir).unwrap();
        let tess_custom = tmp_dir.join("custom_tess.exe");
        let c2t_custom = tmp_dir.join("custom_c2t.exe");
        std::fs::write(&tess_custom, b"tess-bin").unwrap();
        std::fs::write(&c2t_custom, b"c2t-bin").unwrap();

        let mut app_settings = crate::config::AppSettings::default();
        app_settings.ocr.tesseract_exe_path = tess_custom.to_string_lossy().to_string();
        app_settings.ocr.capture2text_exe_path = c2t_custom.to_string_lossy().to_string();

        let empty_models = tmp_dir.join("empty_models");
        std::fs::create_dir_all(&empty_models).unwrap();

        assert_eq!(
            find_external_ocr_exe(
                ExternalOcrTool::Tesseract,
                &empty_models,
                Some(&app_settings),
                true
            ),
            Some(to_clean_abs_path(&tess_custom))
        );
        assert_eq!(
            find_external_ocr_exe(
                ExternalOcrTool::Capture2Text,
                &empty_models,
                Some(&app_settings),
                true
            ),
            Some(to_clean_abs_path(&c2t_custom))
        );

        // Plugin config overrides legacy field
        let tess_plugin = tmp_dir.join("plugin_tess.exe");
        std::fs::write(&tess_plugin, b"tess-plugin").unwrap();
        app_settings.plugin_configs.insert(
            "tesseract".to_string(),
            serde_json::json!({ "executable_path": tess_plugin.to_string_lossy() }),
        );
        assert_eq!(
            find_external_ocr_exe(
                ExternalOcrTool::Tesseract,
                &empty_models,
                Some(&app_settings),
                true
            ),
            Some(to_clean_abs_path(&tess_plugin))
        );

        let _ = std::fs::remove_dir_all(&tmp_dir);
    }
}
