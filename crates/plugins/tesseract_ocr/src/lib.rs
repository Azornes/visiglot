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

impl TesseractOcrPlugin {
    pub fn new() -> Self {
        Self {
            config: TesseractConfig::default(),
        }
    }

    fn exe_path(&self) -> PathBuf {
        if self.config.tesseract_exe_path.trim().is_empty() {
            PathBuf::from(r"C:\Program Files\Tesseract-OCR\tesseract.exe")
        } else {
            PathBuf::from(self.config.tesseract_exe_path.trim())
        }
    }
}

impl OcrEngine for TesseractOcrPlugin {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        if !config_json.is_empty() {
            if let Ok(cfg) = serde_json::from_str::<TesseractConfig>(config_json.as_str()) {
                self.config = cfg;
            }
        }
        ROk(())
    }

    fn recognize(&self, rgba_ptr: RSlice<'_, u8>, width: u32, height: u32) -> RResult<RString, RBoxError> {
        let exe = self.exe_path();
        if !exe.exists() {
            return RResult::RErr(RBoxError::new(std::io::Error::new(
                std::io::ErrorKind::NotFound,
                format!("Nie znaleziono pliku tesseract.exe pod ścieżką: {}", exe.display()),
            )));
        }

        let temp_dir = std::env::temp_dir();
        let temp_img = temp_dir.join(format!("tess_ocr_{}.png", uuid::Uuid::new_v4()));

        let img_buffer = match image::RgbaImage::from_raw(width, height, rgba_ptr.as_slice().to_vec()) {
            Some(buf) => buf,
            None => {
                return RResult::RErr(RBoxError::new(std::io::Error::new(
                    std::io::ErrorKind::InvalidData,
                    "Niepoprawny bufor obrazu RGBA",
                )));
            }
        };

        if let Err(e) = img_buffer.save(&temp_img) {
            return RResult::RErr(RBoxError::new(std::io::Error::new(
                std::io::ErrorKind::Other,
                format!("Błąd zapisu PNG: {}", e),
            )));
        }

        let lang = if self.config.language.is_empty() {
            "eng"
        } else {
            &self.config.language
        };

        let output = Command::new(&exe)
            .arg(&temp_img)
            .arg("stdout")
            .arg("-l")
            .arg(lang)
            .output();

        let _ = std::fs::remove_file(&temp_img);

        match output {
            Ok(out) if out.status.success() => {
                let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
                ROk(RString::from(text))
            }
            Ok(out) => {
                let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
                RResult::RErr(RBoxError::new(std::io::Error::new(std::io::ErrorKind::Other, err)))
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
    RStr::from("Tesseract OCR")
}

#[sabi_extern_fn]
pub fn create_ocr() -> ROption<OcrEngineBox> {
    RSome(OcrEngine_TO::from_value(TesseractOcrPlugin::new(), TD_Opaque))
}

#[sabi_extern_fn]
pub fn create_translator() -> ROption<TranslatorEngineBox> {
    RNone
}
