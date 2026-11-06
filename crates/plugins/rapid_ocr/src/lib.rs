use abi_stable::{
    export_root_module,
    prefix_type::PrefixTypeTrait,
    sabi_extern_fn,
    sabi_trait::TD_Opaque,
    std_types::{RBoxError, RNone, ROk, ROption, RResult, RSlice, RSome, RStr, RString},
};
use ocr_translator_sdk::*;
use serde::Deserialize;
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Default, Deserialize)]
struct RapidOcrConfig {
    #[serde(default)]
    rapid_ocr_python_path: String,
}

pub struct RapidOcrPlugin {
    config: RapidOcrConfig,
}

impl RapidOcrPlugin {
    pub fn new() -> Self {
        Self {
            config: RapidOcrConfig::default(),
        }
    }

    fn find_python(&self) -> PathBuf {
        if !self.config.rapid_ocr_python_path.trim().is_empty() {
            let p = PathBuf::from(self.config.rapid_ocr_python_path.trim());
            if p.exists() {
                return p;
            }
        }

        let candidates = [
            r"D:\Programowanie\Projekty\Python\HelpApps\ocrTranslator3\.venv312\Scripts\python.exe",
            r"D:\Programowanie\Projekty\Python\HelpApps\ocrTranslator3_old\venv\Scripts\python.exe",
        ];
        for c in candidates {
            let p = Path::new(c);
            if p.exists() {
                return p.to_path_buf();
            }
        }

        if let Ok(app_data) = std::env::var("APPDATA") {
            let uv_dir = Path::new(&app_data).join("uv").join("python");
            if uv_dir.exists() {
                if let Ok(entries) = std::fs::read_dir(&uv_dir) {
                    for entry in entries.flatten() {
                        let py = entry.path().join("python.exe");
                        if py.exists() {
                            return py;
                        }
                    }
                }
            }
        }

        PathBuf::from("python")
    }
}

impl OcrEngine for RapidOcrPlugin {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        if !config_json.is_empty() {
            if let Ok(cfg) = serde_json::from_str::<RapidOcrConfig>(config_json.as_str()) {
                self.config = cfg;
            }
        }
        ROk(())
    }

    fn recognize(&self, rgba_ptr: RSlice<'_, u8>, width: u32, height: u32) -> RResult<RString, RBoxError> {
        let temp_dir = std::env::temp_dir();
        let temp_img = temp_dir.join(format!("rapid_ocr_{}.png", uuid::Uuid::new_v4()));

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

        let py = self.find_python();
        let script = r#"
import sys
from rapidocr_onnxruntime import RapidOCR
engine = RapidOCR()
result, _ = engine(sys.argv[1])
if result:
    print('\n'.join([line[1] for line in result]))
"#;

        let output = Command::new(&py)
            .args(["-c", script, &temp_img.to_string_lossy()])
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
    RStr::from("RapidOCR")
}

#[sabi_extern_fn]
pub fn create_ocr() -> ROption<OcrEngineBox> {
    RSome(OcrEngine_TO::from_value(RapidOcrPlugin::new(), TD_Opaque))
}

#[sabi_extern_fn]
pub fn create_translator() -> ROption<TranslatorEngineBox> {
    RNone
}
