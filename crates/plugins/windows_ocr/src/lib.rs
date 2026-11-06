use abi_stable::{
    export_root_module,
    prefix_type::PrefixTypeTrait,
    sabi_extern_fn,
    sabi_trait::TD_Opaque,
    std_types::{RBoxError, RNone, ROk, ROption, RResult, RSlice, RSome, RStr, RString},
};
use ocr_translator_sdk::*;
use serde::Deserialize;
use std::process::Command;

const WIN_OCR_PS1: &str = include_str!("win_ocr.ps1");

#[derive(Default, Deserialize)]
struct WindowsOcrConfig {
    #[serde(default)]
    language: String,
}

pub struct WindowsOcrPlugin {
    config: WindowsOcrConfig,
}

impl WindowsOcrPlugin {
    pub fn new() -> Self {
        Self {
            config: WindowsOcrConfig::default(),
        }
    }
}

impl OcrEngine for WindowsOcrPlugin {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        if !config_json.is_empty() {
            if let Ok(cfg) = serde_json::from_str::<WindowsOcrConfig>(config_json.as_str()) {
                self.config = cfg;
            }
        }
        ROk(())
    }

    fn recognize(&self, rgba_ptr: RSlice<'_, u8>, width: u32, height: u32) -> RResult<RString, RBoxError> {
        if rgba_ptr.is_empty() || width == 0 || height == 0 {
            return ROk(RString::from(""));
        }

        // Zapisujemy skrypt PowerShell do folderu temp
        let temp_dir = std::env::temp_dir();
        let script_file = temp_dir.join("ocr_win_runner_v1.ps1");
        if !script_file.exists() {
            let _ = std::fs::write(&script_file, WIN_OCR_PS1.as_bytes());
        }

        let temp_img = temp_dir.join(format!("win_ocr_{}.png", uuid::Uuid::new_v4()));

        // Kodowanie surowych bajtów RGBA do formatu PNG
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
                format!("Błąd zapisu tymczasowego pliku PNG: {}", e),
            )));
        }

        let lang = if self.config.language.is_empty() {
            "auto"
        } else {
            &self.config.language
        };

        let output = Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
                &script_file.to_string_lossy(),
                "-Path",
                &temp_img.to_string_lossy(),
                "-Language",
                lang,
            ])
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
    }
    .leak_into_prefix()
}

#[sabi_extern_fn]
pub fn plugin_name() -> RStr<'static> {
    RStr::from("Windows Local OCR")
}

#[sabi_extern_fn]
pub fn create_ocr() -> ROption<OcrEngineBox> {
    RSome(OcrEngine_TO::from_value(WindowsOcrPlugin::new(), TD_Opaque))
}

#[sabi_extern_fn]
pub fn create_translator() -> ROption<TranslatorEngineBox> {
    RNone
}
