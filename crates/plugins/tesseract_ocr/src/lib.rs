use abi_stable::std_types::{RBoxError, RResult, RSlice, RStr, RString};
use ocr_translator_sdk::*;
use serde::Deserialize;
use std::path::PathBuf;

#[derive(Default, Deserialize)]
struct TesseractConfig {
    #[serde(default)]
    tesseract_exe_path: String,
    #[serde(default)]
    language: String,
}

pub struct TesseractOcrPlugin {
    config: TesseractConfig,
}

impl Default for TesseractOcrPlugin {
    fn default() -> Self {
        Self::new()
    }
}

impl TesseractOcrPlugin {
    pub fn new() -> Self {
        Self {
            config: TesseractConfig::default(),
        }
    }

    fn exe_path(&self) -> PathBuf {
        let explicit = self.config.tesseract_exe_path.trim();
        let local_data = std::env::var_os("LOCALAPPDATA").map(PathBuf::from);
        if let Some(found) = detect_tesseract_exe(Some(explicit), &[], local_data.as_deref()) {
            return found;
        }

        if explicit.is_empty() {
            PathBuf::from(r"C:\Program Files\Tesseract-OCR\tesseract.exe")
        } else {
            PathBuf::from(explicit)
        }
    }
}

impl OcrEngine for TesseractOcrPlugin {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        init_json_config(&mut self.config, config_json)
    }

    fn recognize(
        &self,
        rgba_ptr: RSlice<'_, u8>,
        width: u32,
        height: u32,
    ) -> RResult<RString, RBoxError> {
        let exe = self.exe_path();
        if !exe.is_file() {
            return RResult::RErr(sdk_io_err(
                std::io::ErrorKind::NotFound,
                format!(
                    "Nie znaleziono pliku tesseract.exe pod ścieżką: {}. Wskaż poprawną ścieżkę w Ustawieniach lub pobierz instalator w sekcji Wtyczki.",
                    exe.display()
                ),
            ));
        }

        let img_buffer = match rgba_slice_to_rgba_image(rgba_ptr.as_slice(), width, height) {
            Ok(buf) => buf,
            Err(err) => {
                return RResult::RErr(sdk_io_err(std::io::ErrorKind::InvalidData, err));
            }
        };

        let lang = resolve_tesseract_language(&self.config.language);

        run_cli_ocr_temp_png(
            "tess_ocr",
            &exe,
            |temp_img| {
                img_buffer
                    .save(temp_img)
                    .map_err(|e| (std::io::ErrorKind::Other, format!("Błąd zapisu PNG: {}", e)))
            },
            |cmd, temp_img| {
                cmd.arg(temp_img).arg("stdout").arg("-l").arg(&lang);
            },
        )
    }
}

export_visiglot_plugin!(name: "Tesseract OCR", ocr: TesseractOcrPlugin::new());

fn resolve_tesseract_language(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return "eng".to_string();
    }
    if trimmed.contains('+') {
        let parts: Vec<&str> = trimmed
            .split('+')
            .map(str::trim)
            .filter(|part| !part.is_empty())
            .map(to_tesseract_code)
            .collect();
        if !parts.is_empty() {
            return parts.join("+");
        }
    }
    to_tesseract_code(trimmed).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_resolve_tesseract_language_uses_sdk_adapter() {
        assert_eq!(resolve_tesseract_language(""), "eng");
        assert_eq!(resolve_tesseract_language("   "), "eng");
        assert_eq!(resolve_tesseract_language("  pl  "), "pol");
        assert_eq!(resolve_tesseract_language("zh"), "chi_sim");
        assert_eq!(resolve_tesseract_language("auto"), "eng+pol");
        assert_eq!(resolve_tesseract_language("en+pl"), "eng+pol");
        assert_eq!(resolve_tesseract_language("en + pl"), "eng+pol");
        assert_eq!(resolve_tesseract_language("eng+pol"), "eng+pol");
        assert_eq!(resolve_tesseract_language("ja+ko+ru"), "jpn+kor+rus");
        assert_eq!(resolve_tesseract_language("deu+fra"), "deu+fra");
        assert_eq!(resolve_tesseract_language("unknown"), "eng");
        // Only separators falls back to SDK default mapping of raw input.
        assert_eq!(resolve_tesseract_language(" + + "), "eng");
    }

    #[test]
    fn test_tesseract_plugin_exports_and_init_config() {
        assert_eq!(plugin_name().as_str(), "Tesseract OCR");
        assert!(create_ocr().is_some());

        let mut plugin = TesseractOcrPlugin::default();
        assert!(plugin.config.tesseract_exe_path.is_empty());
        assert!(plugin.config.language.is_empty());

        assert!(
            plugin
                .init(RStr::from(
                    r#"{"tesseract_exe_path":"C:\\tess\\tesseract.exe","language":"pl"}"#
                ))
                .is_ok()
        );
        assert_eq!(plugin.config.tesseract_exe_path, r"C:\tess\tesseract.exe");
        assert_eq!(plugin.config.language, "pl");

        // Empty and invalid JSON preserve current config.
        assert!(plugin.init(RStr::from("")).is_ok());
        assert!(plugin.init(RStr::from("{invalid")).is_ok());
        assert_eq!(plugin.config.language, "pl");

        // Partial valid JSON uses serde defaults for missing fields.
        assert!(plugin.init(RStr::from(r#"{"language":"de"}"#)).is_ok());
        assert!(plugin.config.tesseract_exe_path.is_empty());
        assert_eq!(plugin.config.language, "de");
    }

    #[test]
    fn test_tesseract_exe_path_and_invalid_rgba_error() {
        let dummy_exe = unique_temp_file_path("tess_dummy_exe", "exe");
        std::fs::write(&dummy_exe, b"stub").unwrap();
        let _guard = TempFileGuard(dummy_exe.clone());

        let mut plugin = TesseractOcrPlugin::new();
        let cfg = serde_json::json!({
            "tesseract_exe_path": dummy_exe.to_string_lossy(),
            "language": "en"
        });
        plugin.init(RStr::from(cfg.to_string().as_str())).unwrap();
        assert_eq!(plugin.exe_path(), to_clean_abs_path(&dummy_exe));

        // Validation fails before spawning the dummy executable.
        let err = plugin
            .recognize(RSlice::from_slice(&[0u8; 4]), 2, 2)
            .unwrap_err();
        assert!(err.to_string().contains("Niekompletny bufor RGBA"));
        let io_err = err
            .downcast_ref::<std::io::Error>()
            .expect("expected std::io::Error");
        assert_eq!(io_err.kind(), std::io::ErrorKind::InvalidData);

        let overflow_err = plugin
            .recognize(RSlice::from_slice(&[]), u32::MAX, u32::MAX)
            .unwrap_err();
        assert!(overflow_err.to_string().contains("Przepełnienie"));

        let missing_exe = unique_temp_file_path("tess_missing_exe", "exe");
        let missing_cfg = serde_json::json!({
            "tesseract_exe_path": missing_exe.to_string_lossy(),
        });
        plugin
            .init(RStr::from(missing_cfg.to_string().as_str()))
            .unwrap();
        if !plugin.exe_path().is_file() {
            let not_found = plugin
                .recognize(RSlice::from_slice(&[255u8; 4]), 1, 1)
                .unwrap_err();
            assert!(not_found.to_string().contains("tesseract.exe"));
            assert_eq!(
                not_found.downcast_ref::<std::io::Error>().unwrap().kind(),
                std::io::ErrorKind::NotFound
            );
        }
    }
}
