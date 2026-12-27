use abi_stable::std_types::{RBoxError, ROk, RResult, RSlice, RStr, RString};
use ocr_translator_sdk::*;
use reqwest::blocking::Client;
use serde::Deserialize;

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

impl Default for BaiduOcrPlugin {
    fn default() -> Self {
        Self::new()
    }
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

        let res = self
            .client
            .post("https://aip.baidubce.com/oauth/2.0/token")
            .form(&[
                ("grant_type", "client_credentials"),
                ("client_id", key),
                ("client_secret", secret),
            ])
            .send()
            .map_err(|e| e.without_url().to_string())?;
        let json: BaiduTokenResponse = res.json().map_err(|e| e.to_string())?;
        if let Some(token) = json.access_token {
            Ok(token)
        } else {
            Err(json
                .error_description
                .unwrap_or_else(|| "Błąd uwierzytelniania Baidu".to_string()))
        }
    }
}

impl OcrEngine for BaiduOcrPlugin {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        init_json_config(&mut self.config, config_json)
    }

    fn recognize(
        &self,
        rgba_ptr: RSlice<'_, u8>,
        width: u32,
        height: u32,
    ) -> RResult<RString, RBoxError> {
        let token = match self.fetch_token() {
            Ok(t) => t,
            Err(e) => {
                return RResult::RErr(RBoxError::new(std::io::Error::other(e)));
            }
        };

        let b64 = match rgba_to_png_base64(rgba_ptr.as_slice(), width, height) {
            Ok(encoded) => encoded,
            Err(err) => {
                return RResult::RErr(RBoxError::new(std::io::Error::new(
                    std::io::ErrorKind::InvalidData,
                    err,
                )));
            }
        };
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
            Err(e) => {
                return RResult::RErr(RBoxError::new(std::io::Error::other(e.to_string())));
            }
        };

        let resp: BaiduOcrResponse = match res.json() {
            Ok(j) => j,
            Err(e) => {
                return RResult::RErr(RBoxError::new(std::io::Error::other(e.to_string())));
            }
        };

        if let Some(err) = resp.error_msg {
            return RResult::RErr(RBoxError::new(std::io::Error::other(format!(
                "Baidu AIP OCR error: {}",
                err
            ))));
        }

        if let Some(words) = resp.words_result {
            let full = words
                .into_iter()
                .map(|w| w.words)
                .collect::<Vec<_>>()
                .join("\n");
            return ROk(RString::from(full));
        }

        ROk(RString::from(""))
    }
}

export_visiglot_plugin!(name: "Baidu AIP OCR", ocr: BaiduOcrPlugin::new());

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_baidu_ocr_uses_sdk_language_adapter() {
        assert_eq!(to_baidu_ocr_code("zh"), "CHN_ENG");
        assert_eq!(to_baidu_ocr_code("zh-CN"), "CHN_ENG");
        assert_eq!(to_baidu_ocr_code("en"), "ENG");
        assert_eq!(to_baidu_ocr_code("ja"), "JAP");
        assert_eq!(to_baidu_ocr_code("Japanese"), "JAP");
        assert_eq!(to_baidu_ocr_code("ko"), "KOR");
        assert_eq!(to_baidu_ocr_code("fr"), "FRE");
        assert_eq!(to_baidu_ocr_code("es"), "SPA");
        assert_eq!(to_baidu_ocr_code("pt"), "POR");
        assert_eq!(to_baidu_ocr_code("de"), "GER");
        assert_eq!(to_baidu_ocr_code("it"), "ITA");
        assert_eq!(to_baidu_ocr_code("ru"), "RUS");
        assert_eq!(to_baidu_ocr_code("pl"), "auto_detect");
        assert_eq!(to_baidu_ocr_code("auto"), "auto_detect");
        // Unknown values normalize to "en" in normalize_canonical_code, yielding "ENG".
        assert_eq!(to_baidu_ocr_code("unknown"), "ENG");
    }

    #[test]
    fn test_baidu_plugin_exports_and_init_config() {
        assert_eq!(plugin_name().as_str(), "Baidu AIP OCR");
        assert!(create_ocr().is_some());

        let mut plugin = BaiduOcrPlugin::default();
        assert!(plugin.config.baidu_api_key.is_empty());
        assert!(plugin.config.baidu_secret_key.is_empty());

        assert!(
            plugin
                .init(RStr::from(
                    r#"{"baidu_app_id":"123","baidu_api_key":"ak","baidu_secret_key":"sk","language":"ja"}"#
                ))
                .is_ok()
        );
        assert_eq!(plugin.config.baidu_app_id, "123");
        assert_eq!(plugin.config.baidu_api_key, "ak");
        assert_eq!(plugin.config.baidu_secret_key, "sk");
        assert_eq!(plugin.config.language, "ja");

        // Empty and invalid JSON preserve current config.
        assert!(plugin.init(RStr::from("")).is_ok());
        assert!(plugin.init(RStr::from("{bad")).is_ok());
        assert_eq!(plugin.config.baidu_api_key, "ak");

        // Partial JSON resets omitted fields via serde defaults.
        assert!(
            plugin
                .init(RStr::from(r#"{"baidu_api_key":"only-key"}"#))
                .is_ok()
        );
        assert_eq!(plugin.config.baidu_api_key, "only-key");
        assert!(plugin.config.baidu_secret_key.is_empty());
        assert!(plugin.config.language.is_empty());
    }

    #[test]
    fn test_baidu_missing_credentials_errors() {
        let rgba = [255u8; 4];

        let mut plugin = BaiduOcrPlugin::new();
        let err = plugin
            .recognize(RSlice::from_slice(&rgba), 1, 1)
            .unwrap_err();
        assert!(err.to_string().contains("Baidu"));
        assert!(plugin.fetch_token().unwrap_err().contains("Baidu"));

        plugin
            .init(RStr::from(r#"{"baidu_api_key":"key-only"}"#))
            .unwrap();
        assert!(plugin.fetch_token().unwrap_err().contains("Baidu"));

        plugin
            .init(RStr::from(
                r#"{"baidu_api_key":"   ","baidu_secret_key":"\t"}"#,
            ))
            .unwrap();
        assert!(plugin.fetch_token().unwrap_err().contains("Baidu"));
    }

    #[test]
    fn test_baidu_response_deserialization() {
        let token_ok: BaiduTokenResponse =
            serde_json::from_str(r#"{"access_token":"tok123"}"#).unwrap();
        assert_eq!(token_ok.access_token.as_deref(), Some("tok123"));
        assert!(token_ok.error_description.is_none());

        let token_err: BaiduTokenResponse =
            serde_json::from_str(r#"{"error_description":"invalid client"}"#).unwrap();
        assert!(token_err.access_token.is_none());
        assert_eq!(
            token_err.error_description.as_deref(),
            Some("invalid client")
        );

        let ocr_ok: BaiduOcrResponse =
            serde_json::from_str(r#"{"words_result":[{"words":"line1"},{"words":"line2"}]}"#)
                .unwrap();
        let joined = ocr_ok
            .words_result
            .unwrap()
            .into_iter()
            .map(|w| w.words)
            .collect::<Vec<_>>()
            .join("\n");
        assert_eq!(joined, "line1\nline2");

        let ocr_err: BaiduOcrResponse =
            serde_json::from_str(r#"{"error_msg":"Open api daily request limit reached"}"#)
                .unwrap();
        assert_eq!(
            ocr_err.error_msg.as_deref(),
            Some("Open api daily request limit reached")
        );

        let ocr_empty: BaiduOcrResponse = serde_json::from_str("{}").unwrap();
        assert!(ocr_empty.words_result.is_none());
        assert!(ocr_empty.error_msg.is_none());
    }
}
