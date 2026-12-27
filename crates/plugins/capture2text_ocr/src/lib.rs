use abi_stable::std_types::{RBoxError, RResult, RSlice, RStr, RString};
use ocr_translator_sdk::*;
use serde::Deserialize;
use std::path::PathBuf;

#[derive(Default, Deserialize, Clone)]
struct Capture2TextConfig {
    #[serde(default, alias = "exe_path", alias = "executable_path", alias = "path")]
    capture2text_exe_path: String,
    #[serde(default)]
    language: String,
}

pub struct Capture2TextOcrPlugin {
    config: Capture2TextConfig,
}

impl Default for Capture2TextOcrPlugin {
    fn default() -> Self {
        Self::new()
    }
}

impl Capture2TextOcrPlugin {
    pub fn new() -> Self {
        Self {
            config: Capture2TextConfig::default(),
        }
    }

    fn exe_path(&self) -> PathBuf {
        let explicit = self.config.capture2text_exe_path.trim();
        let local_data = dirs::data_local_dir();
        if let Some(found) = detect_capture2text_exe(Some(explicit), &[], local_data.as_deref()) {
            return found;
        }

        PathBuf::from("src-tauri/models/capture2text/Capture2Text_CLI.exe")
    }

    fn map_language(lang: &str) -> &'static str {
        match lang.trim().to_lowercase().as_str() {
            "en" | "eng" | "english" => "English",
            "de" | "deu" | "ger" | "german" => "German",
            "fr" | "fra" | "fre" | "french" => "French",
            "ja" | "jpn" | "japanese" => "Japanese",
            "ko" | "kor" | "korean" => "Korean",
            "ru" | "rus" | "russian" => "Russian",
            "es" | "spa" | "spanish" => "Spanish",
            "zh" | "zho" | "chi" | "chinese" | "chinese - simplified" => "Chinese - Simplified",
            _ => "English",
        }
    }
}

impl OcrEngine for Capture2TextOcrPlugin {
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
                    "Nie znaleziono pliku Capture2Text pod ścieżką: {}",
                    exe.display()
                ),
            ));
        }

        // Konwersja RGBA do RGB na białym tle dla maksymalnej zgodności z silnikiem Leptonica
        let rgb_img = match rgba_to_rgb_image(rgba_ptr.as_slice(), width, height) {
            Ok(img) => img,
            Err(err) => {
                return RResult::RErr(sdk_io_err(std::io::ErrorKind::InvalidData, err));
            }
        };

        run_cli_ocr_temp_png(
            "c2t_ocr",
            &exe,
            |temp_img| {
                rgb_img.save(temp_img).map_err(|e| {
                    (
                        std::io::ErrorKind::Other,
                        format!("Błąd zapisu PNG na potrzeby Capture2Text: {}", e),
                    )
                })
            },
            |cmd, temp_img| {
                if let Some(parent) = exe.parent() {
                    cmd.current_dir(parent);
                }
                cmd.arg("-b").arg("--image").arg(temp_img);
                if !self.config.language.trim().is_empty() {
                    cmd.arg("-l").arg(Self::map_language(&self.config.language));
                }
            },
        )
    }
}

export_visiglot_plugin!(name: "Capture2Text OCR", ocr: Capture2TextOcrPlugin::new());

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_capture2text_exports_and_config_aliases() {
        assert_eq!(plugin_name().as_str(), "Capture2Text OCR");
        assert!(create_ocr().is_some());

        let mut plugin = Capture2TextOcrPlugin::default();
        assert!(plugin.config.capture2text_exe_path.is_empty());

        for field in [
            "capture2text_exe_path",
            "exe_path",
            "executable_path",
            "path",
        ] {
            let cfg = format!(r#"{{"{field}":"C:\\c2t\\Capture2Text_CLI.exe","language":"ja"}}"#);
            assert!(plugin.init(RStr::from(cfg.as_str())).is_ok());
            assert_eq!(
                plugin.config.capture2text_exe_path, r"C:\c2t\Capture2Text_CLI.exe",
                "alias {field} failed"
            );
            assert_eq!(plugin.config.language, "ja");
        }

        // Empty and invalid JSON preserve current config.
        assert!(plugin.init(RStr::from("")).is_ok());
        assert!(plugin.init(RStr::from("{invalid")).is_ok());
        assert_eq!(plugin.config.language, "ja");

        // Partial JSON resets omitted fields to serde defaults.
        assert!(plugin.init(RStr::from(r#"{"language":"de"}"#)).is_ok());
        assert!(plugin.config.capture2text_exe_path.is_empty());
        assert_eq!(plugin.config.language, "de");
    }

    #[test]
    fn test_capture2text_map_language() {
        let cases = [
            ("en", "English"),
            ("ENG", "English"),
            ("  English ", "English"),
            ("de", "German"),
            ("deu", "German"),
            ("ger", "German"),
            ("german", "German"),
            ("fr", "French"),
            ("fra", "French"),
            ("fre", "French"),
            ("french", "French"),
            ("ja", "Japanese"),
            ("jpn", "Japanese"),
            ("japanese", "Japanese"),
            ("ko", "Korean"),
            ("kor", "Korean"),
            ("korean", "Korean"),
            ("ru", "Russian"),
            ("rus", "Russian"),
            ("russian", "Russian"),
            ("es", "Spanish"),
            ("spa", "Spanish"),
            ("spanish", "Spanish"),
            ("zh", "Chinese - Simplified"),
            ("zho", "Chinese - Simplified"),
            ("chi", "Chinese - Simplified"),
            ("chinese", "Chinese - Simplified"),
            ("Chinese - Simplified", "Chinese - Simplified"),
            // Unsupported/unknown languages currently fall back to English.
            ("pl", "English"),
            ("auto", "English"),
            ("", "English"),
        ];
        for (input, expected) in cases {
            assert_eq!(
                Capture2TextOcrPlugin::map_language(input),
                expected,
                "input={input:?}"
            );
        }
    }

    #[test]
    fn test_capture2text_exe_path_and_invalid_rgba_error() {
        let dummy_exe = unique_temp_file_path("c2t_dummy_exe", "exe");
        std::fs::write(&dummy_exe, b"stub").unwrap();
        let _guard = TempFileGuard(dummy_exe.clone());

        let mut plugin = Capture2TextOcrPlugin::new();
        let cfg = serde_json::json!({
            "exe_path": dummy_exe.to_string_lossy(),
            "language": "en"
        });
        plugin.init(RStr::from(cfg.to_string().as_str())).unwrap();
        assert_eq!(plugin.exe_path(), to_clean_abs_path(&dummy_exe));

        // Validation fails before spawning the dummy executable.
        let err = plugin
            .recognize(RSlice::from_slice(&[0u8; 4]), 2, 2)
            .unwrap_err();
        assert!(err.to_string().contains("Niekompletny bufor RGBA"));
        assert_eq!(
            err.downcast_ref::<std::io::Error>().unwrap().kind(),
            std::io::ErrorKind::InvalidData
        );

        let overflow_err = plugin
            .recognize(RSlice::from_slice(&[]), u32::MAX, u32::MAX)
            .unwrap_err();
        assert!(overflow_err.to_string().contains("Przepełnienie"));

        let missing_exe = unique_temp_file_path("c2t_missing_exe", "exe");
        let missing_cfg = serde_json::json!({
            "path": missing_exe.to_string_lossy(),
        });
        plugin
            .init(RStr::from(missing_cfg.to_string().as_str()))
            .unwrap();
        if !plugin.exe_path().is_file() {
            let not_found = plugin
                .recognize(RSlice::from_slice(&[255u8; 4]), 1, 1)
                .unwrap_err();
            assert!(not_found.to_string().contains("Capture2Text"));
            assert_eq!(
                not_found.downcast_ref::<std::io::Error>().unwrap().kind(),
                std::io::ErrorKind::NotFound
            );
        }
    }

    #[test]
    fn test_capture2text_cli_recognition_if_present() {
        let plugin = Capture2TextOcrPlugin::new();
        let exe_path = plugin.exe_path();
        if !exe_path.is_file() {
            return;
        }

        // Utwórz prosty obrazek 200x60 z białym tłem
        let mut img = image::RgbImage::new(200, 60);
        for pixel in img.pixels_mut() {
            *pixel = image::Rgb([255, 255, 255]);
        }
        let rgba = image::DynamicImage::ImageRgb8(img).to_rgba8();
        let (w, h) = rgba.dimensions();
        let raw = rgba.into_raw();

        let res = plugin.recognize(RSlice::from_slice(&raw), w, h);
        assert!(
            res.is_ok(),
            "Capture2Text recognize should succeed: {:?}",
            res.err()
        );
    }
}
