use abi_stable::{
    export_root_module,
    prefix_type::PrefixTypeTrait,
    sabi_extern_fn,
    sabi_trait::TD_Opaque,
    std_types::{RBoxError, RNone, ROk, ROption, RResult, RSlice, RSome, RStr, RString},
};
use ocr_translator_sdk::*;
use serde::Deserialize;
use std::path::PathBuf;
use std::process::Command;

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
        if !explicit.is_empty() {
            let p = PathBuf::from(explicit);
            if p.is_file() {
                return p;
            }
        }

        let candidates = [
            PathBuf::from("src-tauri/models/capture2text/Capture2Text_CLI.exe"),
            PathBuf::from("models/capture2text/Capture2Text_CLI.exe"),
            PathBuf::from("../models/capture2text/Capture2Text_CLI.exe"),
            PathBuf::from("../../models/capture2text/Capture2Text_CLI.exe"),
            PathBuf::from("../../../models/capture2text/Capture2Text_CLI.exe"),
            PathBuf::from("plugins/capture2text/Capture2Text_CLI.exe"),
        ];
        for c in &candidates {
            if c.is_file() {
                return c.clone();
            }
        }

        if let Some(local_data) = dirs::data_local_dir() {
            let p = local_data
                .join("visiglot")
                .join("models")
                .join("capture2text")
                .join("Capture2Text_CLI.exe");
            if p.is_file() {
                return p;
            }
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
        if !config_json.is_empty() {
            if let Ok(cfg) = serde_json::from_str::<Capture2TextConfig>(config_json.as_str()) {
                self.config = cfg;
            }
        }
        ROk(())
    }

    fn recognize(&self, rgba_ptr: RSlice<'_, u8>, width: u32, height: u32) -> RResult<RString, RBoxError> {
        let exe = self.exe_path();
        if !exe.is_file() {
            return RResult::RErr(RBoxError::new(std::io::Error::new(
                std::io::ErrorKind::NotFound,
                format!("Nie znaleziono pliku Capture2Text pod ścieżką: {}", exe.display()),
            )));
        }

        let temp_dir = std::env::temp_dir();
        let temp_img = temp_dir.join(format!("c2t_ocr_{}.png", uuid::Uuid::new_v4()));

        let img_buf = match image::RgbaImage::from_raw(width, height, rgba_ptr.as_slice().to_vec()) {
            Some(b) => b,
            None => {
                return RResult::RErr(RBoxError::new(std::io::Error::new(
                    std::io::ErrorKind::InvalidData,
                    "Niepoprawny bufor obrazu RGBA",
                )));
            }
        };

        // Konwersja RGBA do RGB na białym tle dla maksymalnej zgodności z silnikiem Leptonica
        let mut rgb_img = image::RgbImage::new(width, height);
        for (x, y, pixel) in img_buf.enumerate_pixels() {
            let alpha = pixel[3] as u32;
            let inv_alpha = 255 - alpha;
            let r = ((pixel[0] as u32 * alpha + 255 * inv_alpha) / 255) as u8;
            let g = ((pixel[1] as u32 * alpha + 255 * inv_alpha) / 255) as u8;
            let b = ((pixel[2] as u32 * alpha + 255 * inv_alpha) / 255) as u8;
            rgb_img.put_pixel(x, y, image::Rgb([r, g, b]));
        }

        if let Err(e) = rgb_img.save(&temp_img) {
            return RResult::RErr(RBoxError::new(std::io::Error::other(format!(
                "Błąd zapisu PNG na potrzeby Capture2Text: {}",
                e
            ))));
        }

        let mut cmd = Command::new(&exe);
        if let Some(parent) = exe.parent() {
            cmd.current_dir(parent);
        }
        cmd.arg("-b").arg("--image").arg(&temp_img);

        if !self.config.language.trim().is_empty() {
            cmd.arg("-l").arg(Self::map_language(&self.config.language));
        }

        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
        }

        let output = cmd.output();
        let _ = std::fs::remove_file(&temp_img);

        match output {
            Ok(out) if out.status.success() => {
                let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
                ROk(RString::from(text))
            }
            Ok(out) => {
                let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
                let msg = if err.is_empty() {
                    String::from_utf8_lossy(&out.stdout).trim().to_string()
                } else {
                    err
                };
                RResult::RErr(RBoxError::new(std::io::Error::other(msg)))
            }
            Err(e) => RResult::RErr(RBoxError::new(e)),
        }
    }
}

#[export_root_module]
pub fn get_library() -> PluginModule_Ref {
    PluginModule {
        plugin_name,
        create_ocr,
        create_translator,
        create_speech: default_create_speech,
        create_text_hook: default_create_text_hook,
        create_tts: default_create_tts,
    }
    .leak_into_prefix()
}

#[sabi_extern_fn]
pub fn plugin_name() -> RStr<'static> {
    RStr::from("Capture2Text OCR")
}

#[sabi_extern_fn]
pub fn create_ocr() -> ROption<OcrEngineBox> {
    RSome(OcrEngine_TO::from_value(Capture2TextOcrPlugin::new(), TD_Opaque))
}

#[sabi_extern_fn]
pub fn create_translator() -> ROption<TranslatorEngineBox> {
    RNone
}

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

