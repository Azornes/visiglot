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

    fn recognize(&self, rgba_ptr: RSlice<'_, u8>, width: u32, height: u32) -> RResult<RString, RBoxError> {
        let exe = self.exe_path();
        if !exe.is_file() {
            return RResult::RErr(sdk_io_err(
                std::io::ErrorKind::NotFound,
                format!("Nie znaleziono pliku Capture2Text pod ścieżką: {}", exe.display()),
            ));
        }

        // Konwersja RGBA do RGB na białym tle dla maksymalnej zgodności z silnikiem Leptonica
        let rgb_bytes = match rgba_to_rgb_white_bg_bytes(rgba_ptr.as_slice(), width, height) {
            Ok(bytes) => bytes,
            Err(err) => {
                return RResult::RErr(sdk_io_err(std::io::ErrorKind::InvalidData, err));
            }
        };
        let rgb_img = match image::RgbImage::from_raw(width, height, rgb_bytes) {
            Some(b) => b,
            None => {
                return RResult::RErr(sdk_io_err(
                    std::io::ErrorKind::InvalidData,
                    "Niepoprawny bufor obrazu RGBA",
                ));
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
        assert!(res.is_ok(), "Capture2Text recognize should succeed: {:?}", res.err());
    }
}

