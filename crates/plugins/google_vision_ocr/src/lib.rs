use abi_stable::std_types::{RBoxError, ROk, RResult, RSlice, RStr, RString};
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
        init_json_config(&mut self.config, config_json)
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

export_visiglot_plugin!(name: "Google Cloud Vision OCR", ocr: GoogleVisionOcrPlugin::new());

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
