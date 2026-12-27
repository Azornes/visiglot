use abi_stable::std_types::{RBoxError, ROk, RResult, RStr, RString};
use ocr_translator_sdk::*;
use reqwest::blocking::Client;
use reqwest::header::{AUTHORIZATION, HeaderMap, HeaderValue};
use serde::Deserialize;

#[derive(Default, Deserialize)]
struct DeepLConfig {
    #[serde(default)]
    deepl_api_key: String,
}

pub struct DeepLTranslator {
    client: Client,
    config: DeepLConfig,
}

impl Default for DeepLTranslator {
    fn default() -> Self {
        Self::new()
    }
}

impl DeepLTranslator {
    pub fn new() -> Self {
        Self {
            client: Client::new(),
            config: DeepLConfig::default(),
        }
    }
}

impl TranslatorEngine for DeepLTranslator {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        init_json_config(&mut self.config, config_json)
    }

    fn translate(
        &self,
        text: RStr<'_>,
        from: RStr<'_>,
        to: RStr<'_>,
    ) -> RResult<RString, RBoxError> {
        let key = self.config.deepl_api_key.trim();
        if key.is_empty() {
            return RResult::RErr(RBoxError::new(std::io::Error::new(
                std::io::ErrorKind::NotFound,
                "DeepL API Key is not configured in Settings",
            )));
        }

        let base_url = deepl_endpoint(key);
        let mut headers = HeaderMap::new();
        if let Ok(hv) = HeaderValue::from_str(&deepl_auth_header(key)) {
            headers.insert(AUTHORIZATION, hv);
        }

        let payload = build_deepl_payload(text.as_str(), from.as_str(), to.as_str());

        let res = match self
            .client
            .post(base_url)
            .headers(headers)
            .json(&payload)
            .send()
        {
            Ok(r) => r,
            Err(e) => {
                return RResult::RErr(RBoxError::new(std::io::Error::other(e.to_string())));
            }
        };

        if !res.status().is_success() {
            let err_text = res.text().unwrap_or_default();
            return RResult::RErr(RBoxError::new(std::io::Error::other(format!(
                "DeepL API error: {}",
                err_text
            ))));
        }

        let resp: DeepLResponse = match res.json() {
            Ok(j) => j,
            Err(e) => {
                return RResult::RErr(RBoxError::new(std::io::Error::other(e.to_string())));
            }
        };

        match parse_deepl_response(&resp, text.as_str()) {
            Ok(trans) => ROk(RString::from(trans)),
            Err(err) => RResult::RErr(RBoxError::new(std::io::Error::other(err))),
        }
    }
}

export_visiglot_plugin!(name: "DeepL Translator", translator: DeepLTranslator::new());

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    #[test]
    fn test_deepl_plugin_exports_and_defaults() {
        assert_eq!(plugin_name().as_str(), "DeepL Translator");
        assert!(create_translator().is_some());

        let plugin = DeepLTranslator::default();
        assert!(plugin.config.deepl_api_key.is_empty());
        let new_plugin = DeepLTranslator::new();
        assert!(new_plugin.config.deepl_api_key.is_empty());
    }

    #[test]
    fn test_deepl_init_json_config_cases() {
        let mut plugin = DeepLTranslator::new();

        assert!(plugin.init(RStr::from("")).is_ok());
        assert!(plugin.config.deepl_api_key.is_empty());

        assert!(plugin.init(RStr::from("{not valid json")).is_ok());
        assert!(plugin.config.deepl_api_key.is_empty());

        assert!(
            plugin
                .init(RStr::from(r#"{"deepl_api_key":"secret-key:fx"}"#))
                .is_ok()
        );
        assert_eq!(plugin.config.deepl_api_key, "secret-key:fx");

        // Empty or malformed config keeps existing value.
        assert!(plugin.init(RStr::from("")).is_ok());
        assert_eq!(plugin.config.deepl_api_key, "secret-key:fx");
        assert!(plugin.init(RStr::from(r#"{"deepl_api_key":123}"#)).is_ok());
        assert_eq!(plugin.config.deepl_api_key, "secret-key:fx");

        // Missing field in valid JSON object (or positional empty array "[]" in serde)
        // resets to serde default.
        assert!(plugin.init(RStr::from("[]")).is_ok());
        assert!(plugin.config.deepl_api_key.is_empty());
        assert!(
            plugin
                .init(RStr::from(r#"{"deepl_api_key":"secret-key:fx"}"#))
                .is_ok()
        );
        assert!(plugin.init(RStr::from("{}")).is_ok());
        assert!(plugin.config.deepl_api_key.is_empty());
    }

    #[test]
    fn test_deepl_translate_missing_or_blank_api_key_errors() {
        let mut plugin = DeepLTranslator::new();
        let err = plugin
            .translate(RStr::from("Hello"), RStr::from("en"), RStr::from("pl"))
            .unwrap_err();
        assert!(err.to_string().contains("DeepL API Key is not configured"));
        let io_err = err
            .downcast_ref::<std::io::Error>()
            .expect("expected std::io::Error");
        assert_eq!(io_err.kind(), std::io::ErrorKind::NotFound);

        plugin
            .init(RStr::from(r#"{"deepl_api_key":"   \t\n  "}"#))
            .unwrap();
        let err_ws = plugin
            .translate(RStr::from("Hello"), RStr::from("en"), RStr::from("pl"))
            .unwrap_err();
        assert!(
            err_ws
                .to_string()
                .contains("DeepL API Key is not configured")
        );
        let io_err_ws = err_ws
            .downcast_ref::<std::io::Error>()
            .expect("expected std::io::Error");
        assert_eq!(io_err_ws.kind(), std::io::ErrorKind::NotFound);
    }

    #[test]
    fn test_deepl_endpoint_and_auth_header_edge_cases() {
        assert_eq!(
            deepl_endpoint("key:fx"),
            "https://api-free.deepl.com/v2/translate"
        );
        assert_eq!(
            deepl_endpoint("  key:fx  \n"),
            "https://api-free.deepl.com/v2/translate"
        );
        assert_eq!(
            deepl_endpoint("pro-key"),
            "https://api.deepl.com/v2/translate"
        );
        assert_eq!(
            deepl_endpoint("key:fx:pro"),
            "https://api.deepl.com/v2/translate"
        );
        assert_eq!(deepl_endpoint(""), "https://api.deepl.com/v2/translate");
        assert_eq!(
            deepl_auth_header("  abc-123:fx\t"),
            "DeepL-Auth-Key abc-123:fx"
        );
    }

    #[test]
    fn test_deepl_payload_and_response_edge_cases() {
        let payload = build_deepl_payload("Line 1\nLine 2", "Japanese", "en");
        assert_eq!(payload["text"], json!(["Line 1\nLine 2"]));
        assert_eq!(payload["source_lang"], "JA");
        assert_eq!(payload["target_lang"], "EN-US");

        // Unknown codes normalize to "en" -> "EN-US"; "ar"/"hi" fall through to "PL".
        let auto_payload = build_deepl_payload("", "auto", "unknown");
        assert_eq!(auto_payload["text"], json!([""]));
        assert_eq!(auto_payload["target_lang"], "EN-US");
        assert!(auto_payload.get("source_lang").is_none());
        assert_eq!(auto_payload["source_lang"], Value::Null);

        let ar_payload = build_deepl_payload("مرحبا", "ar", "ar");
        assert_eq!(ar_payload["target_lang"], "PL");
        assert!(ar_payload.get("source_lang").is_none());

        let multi = DeepLResponse {
            translations: Some(vec![
                DeepLTranslation {
                    text: "Pierwszy".to_string(),
                },
                DeepLTranslation {
                    text: "Drugi".to_string(),
                },
            ]),
            message: Some("Ignored warning".to_string()),
        };
        assert_eq!(
            parse_deepl_response(&multi, "fallback").unwrap(),
            "Pierwszy"
        );

        let empty_vec_err = DeepLResponse {
            translations: Some(vec![]),
            message: Some("Forbidden".to_string()),
        };
        assert_eq!(
            parse_deepl_response(&empty_vec_err, "fallback").unwrap_err(),
            "Forbidden"
        );

        let empty_fallback = DeepLResponse {
            translations: Some(vec![]),
            message: None,
        };
        assert_eq!(
            parse_deepl_response(&empty_fallback, "orig").unwrap(),
            "orig"
        );
        assert_eq!(
            parse_deepl_response(&empty_fallback, "").unwrap_err(),
            "Unknown DeepL error"
        );
    }
}
