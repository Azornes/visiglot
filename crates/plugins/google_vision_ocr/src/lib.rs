use abi_stable::{
    export_root_module,
    prefix_type::PrefixTypeTrait,
    sabi_extern_fn,
    sabi_trait::TD_Opaque,
    std_types::{RBoxError, RNone, ROk, ROption, RResult, RSlice, RSome, RStr, RString},
};
use base64::Engine;
use ocr_translator_sdk::*;
use reqwest::blocking::Client;
use serde::Deserialize;
use serde_json::{json, Value};
use std::io::Cursor;

#[derive(Default, Deserialize)]
struct GoogleVisionConfig {
    #[serde(default)]
    google_vision_creds_path: String,
}

pub struct GoogleVisionOcrPlugin {
    client: Client,
    config: GoogleVisionConfig,
}

impl GoogleVisionOcrPlugin {
    pub fn new() -> Self {
        Self {
            client: Client::new(),
            config: GoogleVisionConfig::default(),
        }
    }
}

impl OcrEngine for GoogleVisionOcrPlugin {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        if !config_json.is_empty() {
            if let Ok(cfg) = serde_json::from_str::<GoogleVisionConfig>(config_json.as_str()) {
                self.config = cfg;
            }
        }
        ROk(())
    }

    fn recognize(&self, rgba_ptr: RSlice<'_, u8>, width: u32, height: u32) -> RResult<RString, RBoxError> {
        let key = self.config.google_vision_creds_path.trim();
        if key.is_empty() {
            return RResult::RErr(RBoxError::new(std::io::Error::new(
                std::io::ErrorKind::NotFound,
                "Klucz API Google Cloud Vision nie został skonfigurowany w Ustawieniach",
            )));
        }

        let img_buf = match image::RgbaImage::from_raw(width, height, rgba_ptr.as_slice().to_vec()) {
            Some(b) => b,
            None => {
                return RResult::RErr(RBoxError::new(std::io::Error::new(
                    std::io::ErrorKind::InvalidData,
                    "Niepoprawny bufor obrazu RGBA",
                )));
            }
        };

        let mut png_bytes = Vec::new();
        if let Err(e) = img_buf.write_to(&mut Cursor::new(&mut png_bytes), image::ImageFormat::Png) {
            return RResult::RErr(RBoxError::new(std::io::Error::new(
                std::io::ErrorKind::Other,
                format!("Błąd kodowania PNG: {}", e),
            )));
        }

        let b64 = base64::engine::general_purpose::STANDARD.encode(&png_bytes);
        let url = format!("https://vision.googleapis.com/v1/images:annotate?key={}", key);

        let payload = json!({
            "requests": [
                {
                    "image": { "content": b64 },
                    "features": [
                        { "type": "DOCUMENT_TEXT_DETECTION", "maxResults": 50 },
                        { "type": "TEXT_DETECTION", "maxResults": 50 }
                    ]
                }
            ]
        });

        let res = match self.client.post(&url).json(&payload).send() {
            Ok(r) => r,
            Err(e) => return RResult::RErr(RBoxError::new(std::io::Error::new(std::io::ErrorKind::Other, e.to_string()))),
        };

        let json: Value = match res.json() {
            Ok(j) => j,
            Err(e) => return RResult::RErr(RBoxError::new(std::io::Error::new(std::io::ErrorKind::Other, e.to_string()))),
        };

        if let Some(err) = json.get("error").and_then(|e| e.get("message")).and_then(|m| m.as_str()) {
            return RResult::RErr(RBoxError::new(std::io::Error::new(
                std::io::ErrorKind::Other,
                format!("Google Vision API error: {}", err),
            )));
        }

        if let Some(responses) = json.get("responses").and_then(|r| r.as_array()) {
            if let Some(first_resp) = responses.first() {
                if let Some(full_text) = first_resp
                    .get("fullTextAnnotation")
                    .and_then(|f| f.get("text"))
                    .and_then(|t| t.as_str())
                {
                    return ROk(RString::from(full_text.trim()));
                }

                if let Some(text_annotations) = first_resp.get("textAnnotations").and_then(|t| t.as_array()) {
                    if let Some(first_ann) = text_annotations.first() {
                        if let Some(desc) = first_ann.get("description").and_then(|d| d.as_str()) {
                            return ROk(RString::from(desc.trim()));
                        }
                    }
                }
            }
        }

        ROk(RString::from(""))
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
    RStr::from("Google Cloud Vision OCR")
}

#[sabi_extern_fn]
pub fn create_ocr() -> ROption<OcrEngineBox> {
    RSome(OcrEngine_TO::from_value(GoogleVisionOcrPlugin::new(), TD_Opaque))
}

#[sabi_extern_fn]
pub fn create_translator() -> ROption<TranslatorEngineBox> {
    RNone
}
