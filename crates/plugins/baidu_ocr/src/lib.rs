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
use std::io::Cursor;

#[derive(Default, Deserialize)]
struct BaiduConfig {
    #[serde(default)]
    #[allow(dead_code)]
    baidu_app_id: String,
    #[serde(default)]
    baidu_api_key: String,
    #[serde(default)]
    baidu_secret_key: String,
    #[serde(default)]
    language: String,
}

#[derive(Deserialize)]
struct BaiduTokenResponse {
    access_token: Option<String>,
    error_description: Option<String>,
}

#[derive(Deserialize)]
struct BaiduWord {
    words: String,
}

#[derive(Deserialize)]
struct BaiduOcrResponse {
    words_result: Option<Vec<BaiduWord>>,
    error_msg: Option<String>,
}

pub struct BaiduOcrPlugin {
    client: Client,
    config: BaiduConfig,
}

impl BaiduOcrPlugin {
    pub fn new() -> Self {
        Self {
            client: Client::new(),
            config: BaiduConfig::default(),
        }
    }

    fn fetch_token(&self) -> Result<String, String> {
        let key = self.config.baidu_api_key.trim();
        let secret = self.config.baidu_secret_key.trim();
        if key.is_empty() || secret.is_empty() {
            return Err("Brak skonfigurowanego klucza API Baidu lub Secret Key".to_string());
        }

        let url = format!(
            "https://aip.baidubce.com/oauth/2.0/token?grant_type=client_credentials&client_id={}&client_secret={}",
            key, secret
        );

        let res = self.client.get(&url).send().map_err(|e| e.to_string())?;
        let json: BaiduTokenResponse = res.json().map_err(|e| e.to_string())?;
        if let Some(token) = json.access_token {
            Ok(token)
        } else {
            Err(json.error_description.unwrap_or_else(|| "Błąd uwierzytelniania Baidu".to_string()))
        }
    }
}

impl OcrEngine for BaiduOcrPlugin {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        if !config_json.is_empty() {
            if let Ok(cfg) = serde_json::from_str::<BaiduConfig>(config_json.as_str()) {
                self.config = cfg;
            }
        }
        ROk(())
    }

    fn recognize(&self, rgba_ptr: RSlice<'_, u8>, width: u32, height: u32) -> RResult<RString, RBoxError> {
        let token = match self.fetch_token() {
            Ok(t) => t,
            Err(e) => return RResult::RErr(RBoxError::new(std::io::Error::new(std::io::ErrorKind::Other, e))),
        };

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
        let url = format!(
            "https://aip.baidubce.com/rest/2.0/ocr/v1/general_basic?access_token={}",
            token
        );

        let mut params = vec![("image", b64)];
        let trimmed_lang = self.config.language.trim();
        if !trimmed_lang.is_empty() && !trimmed_lang.eq_ignore_ascii_case("auto") {
            params.push(("language_type", to_baidu_ocr_code(trimmed_lang).to_string()));
        }
        let res = match self.client.post(&url).form(&params).send() {
            Ok(r) => r,
            Err(e) => return RResult::RErr(RBoxError::new(std::io::Error::new(std::io::ErrorKind::Other, e.to_string()))),
        };

        let resp: BaiduOcrResponse = match res.json() {
            Ok(j) => j,
            Err(e) => return RResult::RErr(RBoxError::new(std::io::Error::new(std::io::ErrorKind::Other, e.to_string()))),
        };

        if let Some(err) = resp.error_msg {
            return RResult::RErr(RBoxError::new(std::io::Error::new(
                std::io::ErrorKind::Other,
                format!("Baidu AIP OCR error: {}", err),
            )));
        }

        if let Some(words) = resp.words_result {
            let full = words.into_iter().map(|w| w.words).collect::<Vec<_>>().join("\n");
            return ROk(RString::from(full));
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
    RStr::from("Baidu AIP OCR")
}

#[sabi_extern_fn]
pub fn create_ocr() -> ROption<OcrEngineBox> {
    RSome(OcrEngine_TO::from_value(BaiduOcrPlugin::new(), TD_Opaque))
}

#[sabi_extern_fn]
pub fn create_translator() -> ROption<TranslatorEngineBox> {
    RNone
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_baidu_ocr_uses_sdk_language_adapter() {
        assert_eq!(to_baidu_ocr_code("zh"), "CHN_ENG");
        assert_eq!(to_baidu_ocr_code("en"), "ENG");
        assert_eq!(to_baidu_ocr_code("ja"), "JAP");
        assert_eq!(to_baidu_ocr_code("auto"), "auto_detect");
    }
}
