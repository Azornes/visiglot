use abi_stable::{
    export_root_module,
    prefix_type::PrefixTypeTrait,
    sabi_extern_fn,
    sabi_trait::TD_Opaque,
    std_types::{RBoxError, RNone, ROk, ROption, RResult, RSlice, RSome, RStr, RString},
};
use ocr_translator_sdk::*;
use serde::Deserialize;

#[derive(Default, Deserialize)]
struct GoogleVisionConfig {
    #[serde(default)]
    google_vision_creds_path: String,
}

pub struct GoogleVisionOcrPlugin {
    client: GoogleVisionClient,
    config: GoogleVisionConfig,
}

impl Default for GoogleVisionOcrPlugin {
    fn default() -> Self {
        Self::new()
    }
}

impl GoogleVisionOcrPlugin {
    pub fn new() -> Self {
        Self {
            client: GoogleVisionClient::new(None).expect("Failed to initialize GoogleVisionClient"),
            config: GoogleVisionConfig::default(),
        }
    }
}

impl OcrEngine for GoogleVisionOcrPlugin {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        if !config_json.is_empty()
            && let Ok(cfg) = serde_json::from_str::<GoogleVisionConfig>(config_json.as_str())
        {
            self.config = cfg;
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

        let url = format!("https://vision.googleapis.com/v1/images:annotate?key={}", key);
        let req = GoogleVisionRequest {
            url: &url,
            extra_headers: &[],
            raw_json_body: false,
            check_http_status: false,
        };
        match self.client.execute_rgba(&req, rgba_ptr.as_slice(), width, height) {
            Ok(parsed) => ROk(RString::from(parsed.text)),
            Err(GoogleVisionCallError::ImageEncode(err)) => {
                RResult::RErr(RBoxError::new(std::io::Error::new(
                    std::io::ErrorKind::InvalidData,
                    err,
                )))
            }
            Err(GoogleVisionCallError::ApiError(err)) => {
                RResult::RErr(RBoxError::new(std::io::Error::other(format!(
                    "Google Vision API error: {}",
                    err
                ))))
            }
            Err(GoogleVisionCallError::Network(err))
            | Err(GoogleVisionCallError::JsonParse(err)) => {
                RResult::RErr(RBoxError::new(std::io::Error::other(err)))
            }
            Err(GoogleVisionCallError::HttpStatus(status)) => {
                RResult::RErr(RBoxError::new(std::io::Error::other(format!(
                    "Google Vision HTTP error: {}",
                    status
                ))))
            }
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_google_vision_missing_api_key_returns_error() {
        let plugin = GoogleVisionOcrPlugin::new();
        let rgba = [255u8; 4 * 4 * 4];
        let res = plugin.recognize(RSlice::from_slice(&rgba), 4, 4);
        match res {
            RResult::RErr(err) => {
                assert!(err.to_string().contains("Google Cloud Vision"));
            }
            RResult::ROk(ok) => panic!("expected RErr without API key, got ROk({})", ok),
        }
    }

    #[test]
    fn test_google_vision_invalid_rgba_returns_error() {
        let mut plugin = GoogleVisionOcrPlugin::new();
        plugin
            .init(RStr::from(r#"{"google_vision_creds_path":"test-key"}"#))
            .unwrap();
        let res = plugin.recognize(RSlice::from_slice(&[0u8; 4]), 2, 2);
        assert!(matches!(res, RResult::RErr(_)));
    }
}
