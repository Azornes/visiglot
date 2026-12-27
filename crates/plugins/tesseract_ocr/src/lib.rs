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
        assert_eq!(resolve_tesseract_language("pl"), "pol");
        assert_eq!(resolve_tesseract_language("zh"), "chi_sim");
        assert_eq!(resolve_tesseract_language("auto"), "eng+pol");
        assert_eq!(resolve_tesseract_language("en+pl"), "eng+pol");
        assert_eq!(resolve_tesseract_language("eng+pol"), "eng+pol");
    }
}
