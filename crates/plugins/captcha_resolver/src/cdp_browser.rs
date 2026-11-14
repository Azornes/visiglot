use ocr_translator_sdk::cdp::{self, BrowserLaunchOptions};
use serde_json::Value;
use std::path::PathBuf;
use std::process::Child;
use std::time::Duration;

pub struct CdpBrowserManager;

impl CdpBrowserManager {
    /// Wykrywa dostępną przeglądarkę Chromium (Chrome, Edge, Brave)
    pub fn detect_browser_path(custom_path: Option<&str>) -> Option<PathBuf> {
        cdp::detect_browser_path("auto", custom_path.unwrap_or_default())
    }

    /// Pobiera dedykowany katalog profilu dla Captcha Resolver
    pub fn get_profile_dir() -> PathBuf {
        cdp::resolve_profile_dir("captcha_resolver")
    }

    /// Znajduje wolny port TCP dla CDP
    pub async fn find_free_port() -> u16 {
        cdp::find_free_port(9444).await
    }

    /// Sprawdza czy port debugowania nasłuchuje
    pub async fn is_port_open(port: u16) -> bool {
        cdp::is_port_open(port, 500).await
    }

    /// Uruchamia przeglądarkę w trybie aplikacji standalone z portem debugowania
    pub async fn spawn_app_window(
        target_url: &str,
        custom_path: Option<&str>,
        port: u16,
    ) -> Result<Child, String> {
        let opts = BrowserLaunchOptions {
            target_url,
            browser_type: "auto",
            custom_path,
            profile_subfolder: "captcha_resolver",
            custom_profile_dir: None,
            port,
            as_app_window: true,
            window_size: Some((460, 580)),
            extra_args: &[],
        };
        cdp::spawn_cdp_browser(&opts).await
    }

    /// Pobiera websocket debugger URL dla aktywnej karty
    pub async fn get_tab_ws(port: u16) -> Result<String, String> {
        cdp::get_tab_ws_by_url_filter(port, Duration::from_secs(8), |url| {
            url.contains("vision") || url.contains("cloud.google") || url.starts_with("http")
        })
        .await
    }

    /// Wykonuje kod JavaScript na stronie za pomocą CDP
    pub async fn evaluate_js(ws_url: &str, js_code: &str) -> Result<Value, String> {
        cdp::evaluate_js(ws_url, js_code, Duration::from_secs(10)).await
    }
}

#[cfg(test)]
mod tests {
    use ocr_translator_sdk::cdp::CdpResponse;
    use serde_json::Value;

    #[test]
    fn test_cdp_response_parsing_nested_result() {
        let json_str = r#"{
            "id": 1,
            "result": {
                "result": {
                    "type": "object",
                    "value": {
                        "status": "solved",
                        "token": "test_token_12345678901234567890"
                    }
                }
            }
        }"#;
        let resp: CdpResponse = serde_json::from_str(json_str).unwrap();
        assert_eq!(resp.id, 1);
        let res = resp.result.unwrap();
        let val = res
            .get("result")
            .and_then(|r| r.get("value"))
            .or_else(|| res.get("value"))
            .cloned()
            .unwrap_or(Value::Null);
        assert_eq!(val.get("status").unwrap(), "solved");
        assert_eq!(val.get("token").unwrap(), "test_token_12345678901234567890");
    }

    #[test]
    fn test_cdp_response_parsing_primitive_string() {
        let json_str = r#"{
            "id": 2,
            "result": {
                "result": {
                    "type": "string",
                    "value": "VISIGLOT_SOLVED:tok_abc"
                }
            }
        }"#;
        let resp: CdpResponse = serde_json::from_str(json_str).unwrap();
        assert_eq!(resp.id, 2);
        let res = resp.result.unwrap();
        let val = res
            .get("result")
            .and_then(|r| r.get("value"))
            .or_else(|| res.get("value"))
            .cloned()
            .unwrap_or(Value::Null);
        assert_eq!(val.as_str().unwrap(), "VISIGLOT_SOLVED:tok_abc");
    }
}
