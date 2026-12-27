pub mod cdp_browser;

use abi_stable::std_types::{RBoxError, ROk, RResult, RStr, RString};
use cdp_browser::CdpBrowserManager;
use ocr_translator_sdk::*;
use serde::Deserialize;

#[derive(Default, Deserialize)]
struct GrokWebConfig {
    #[serde(default)]
    grok_browser_type: String,
    #[serde(default)]
    grok_chrome_path: String,
    #[serde(default)]
    grok_port: u16,
    #[serde(default)]
    grok_web_url: String,
    #[serde(default)]
    grok_profile_dir: String,
    #[serde(default)]
    system_prompt: Option<String>,
}

pub struct GrokWebTranslatorPlugin {
    config: GrokWebConfig,
}

impl GrokWebTranslatorPlugin {
    pub fn new() -> Self {
        Self {
            config: GrokWebConfig::default(),
        }
    }
}

impl Default for GrokWebTranslatorPlugin {
    fn default() -> Self {
        Self::new()
    }
}

impl TranslatorEngine for GrokWebTranslatorPlugin {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        init_json_config(&mut self.config, config_json)
    }

    fn translate(
        &self,
        text: RStr<'_>,
        from: RStr<'_>,
        to: RStr<'_>,
    ) -> RResult<RString, RBoxError> {
        let rt = shared_tokio_runtime();
        let btype = self.config.grok_browser_type.clone();
        let cpath = self.config.grok_chrome_path.clone();
        let pdir = self.config.grok_profile_dir.clone();
        let port = if self.config.grok_port == 0 {
            9222
        } else {
            self.config.grok_port
        };
        let target_url = if self.config.grok_web_url.trim().is_empty() {
            "https://grok.com".to_string()
        } else {
            self.config.grok_web_url.clone()
        };

        // Obsługa poleceń specjalnych z interfejsu aplikacji (status lub uruchomienie)
        if from.as_str() == "__ACTION__" {
            let action = text.as_str();
            match action {
                "launch" => {
                    let result = rt.block_on(async {
                        CdpBrowserManager::ensure_browser_running(
                            &btype,
                            &cpath,
                            &pdir,
                            port,
                            &target_url,
                        )
                        .await?;
                        let _ =
                            CdpBrowserManager::get_or_create_grok_tab_ws(port, &target_url).await;
                        let status =
                            CdpBrowserManager::check_status(port, &pdir, &target_url).await;
                        Ok::<GrokWebStatus, String>(status)
                    });
                    return match result {
                        Ok(st) => {
                            let json_str = serde_json::to_string(&st).unwrap_or_default();
                            ROk(RString::from(json_str))
                        }
                        Err(e) => RResult::RErr(RBoxError::new(std::io::Error::other(e))),
                    };
                }
                "status" => {
                    let st = rt.block_on(async {
                        CdpBrowserManager::check_status(port, &pdir, &target_url).await
                    });
                    let json_str = serde_json::to_string(&st).unwrap_or_default();
                    return ROk(RString::from(json_str));
                }
                _ => {}
            }
        }

        // Standardowe tłumaczenie tekstu przez sesję Grok Web CDP
        let text_str = text.as_str();
        let from_lang = from.as_str();
        let to_lang = to.as_str();

        let prompt = if let Some(sys) = &self.config.system_prompt {
            format!(
                "{}\n\nTranslate the following numbered lines into {}. Keep the exact same numbering format (1., 2., 3., etc.). Return ONLY the numbered translations, nothing else:\n\n{}",
                sys, to_lang, text_str
            )
        } else if text_str.contains("\n1.") || text_str.starts_with("1.") {
            // Paczka napisów z numeracją linii
            format!(
                "Translate the following numbered lines into {}. Keep the exact same numbering format (1., 2., 3., etc.). Return ONLY the numbered translations, nothing else:\n\n{}",
                to_lang, text_str
            )
        } else {
            // Zwykłe tłumaczenie pojedynczego tekstu / OCR
            format!(
                "Translate the following text accurately from {} to {}. Return ONLY the translation, with no explanation or extra notes:\n\n{}",
                from_lang, to_lang, text_str
            )
        };

        let res = rt.block_on(async {
            CdpBrowserManager::send_prompt_and_wait(
                &btype,
                &cpath,
                &pdir,
                port,
                &target_url,
                &prompt,
                180,
            )
            .await
        });

        match res {
            Ok(translated) => ROk(RString::from(translated)),
            Err(e) => RResult::RErr(RBoxError::new(std::io::Error::other(e))),
        }
    }
}

export_visiglot_plugin!(name: "Grok Web (CDP)", translator: GrokWebTranslatorPlugin::new());

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::thread;

    #[test]
    fn test_grok_web_plugin_metadata_and_defaults() {
        assert_eq!(plugin_name().as_str(), "Grok Web (CDP)");
        assert!(create_translator().is_some());
        let plugin = GrokWebTranslatorPlugin::default();
        assert_eq!(plugin.config.grok_port, 0);
        assert!(plugin.config.grok_browser_type.is_empty());
        assert!(plugin.config.grok_chrome_path.is_empty());
        assert!(plugin.config.grok_web_url.is_empty());
        assert!(plugin.config.grok_profile_dir.is_empty());
        assert!(plugin.config.system_prompt.is_none());
    }

    #[test]
    fn test_grok_web_init_valid_partial_empty_and_invalid_json() {
        let mut plugin = GrokWebTranslatorPlugin::new();
        let cfg = r#"{
            "grok_browser_type":"edge",
            "grok_chrome_path":"C:/fake/msedge.exe",
            "grok_port":9333,
            "grok_web_url":"https://grok.x.ai",
            "grok_profile_dir":"C:/fake/profile",
            "system_prompt":"Be concise"
        }"#;
        assert!(plugin.init(RStr::from(cfg)).is_ok());
        assert_eq!(plugin.config.grok_browser_type, "edge");
        assert_eq!(plugin.config.grok_chrome_path, "C:/fake/msedge.exe");
        assert_eq!(plugin.config.grok_port, 9333);
        assert_eq!(plugin.config.grok_web_url, "https://grok.x.ai");
        assert_eq!(plugin.config.grok_profile_dir, "C:/fake/profile");
        assert_eq!(plugin.config.system_prompt.as_deref(), Some("Be concise"));

        // Empty and malformed JSON preserve existing config
        assert!(plugin.init(RStr::from("")).is_ok());
        assert!(plugin.init(RStr::from("{invalid json")).is_ok());
        assert_eq!(plugin.config.grok_port, 9333);
        assert_eq!(plugin.config.grok_web_url, "https://grok.x.ai");

        // Partial valid JSON resets omitted fields via serde defaults
        assert!(plugin.init(RStr::from(r#"{"grok_port":9555}"#)).is_ok());
        assert_eq!(plugin.config.grok_port, 9555);
        assert!(plugin.config.grok_web_url.is_empty());
        assert!(plugin.config.system_prompt.is_none());
    }

    #[test]
    fn test_grok_web_status_action_closed_port_and_default_url() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let closed_port = listener.local_addr().unwrap().port();
        drop(listener);

        let mut plugin = GrokWebTranslatorPlugin::new();
        let cfg = format!(r#"{{"grok_port":{closed_port},"grok_web_url":"   "}}"#);
        plugin.init(RStr::from(cfg.as_str())).unwrap();

        let resp = plugin
            .translate(
                RStr::from("status"),
                RStr::from("__ACTION__"),
                RStr::from("pl"),
            )
            .unwrap();
        let status: GrokWebStatus = serde_json::from_str(resp.as_str()).unwrap();
        assert!(!status.is_running);
        assert!(!status.is_connected);
        assert!(!status.is_logged_in);
        assert_eq!(status.port, closed_port);
        assert_eq!(status.current_url, "https://grok.com");
        assert!(
            status
                .error
                .as_deref()
                .is_some_and(|e| e.contains(&closed_port.to_string()))
        );
    }

    #[test]
    fn test_grok_web_status_action_loopback_bad_tab_list() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = thread::spawn(move || {
            for _ in 0..2 {
                let (mut stream, _) = listener.accept().unwrap();
                let mut buf = [0u8; 2048];
                let n = stream.read(&mut buf).unwrap();
                let req = String::from_utf8_lossy(&buf[..n]);
                let body = if req.starts_with("GET /json/version ") {
                    r#"{"Browser":"MockChrome"}"#
                } else {
                    "{bad-json"
                };
                let resp = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = stream.write_all(resp.as_bytes());
            }
        });

        let mut plugin = GrokWebTranslatorPlugin::new();
        let cfg = format!(r#"{{"grok_port":{port},"grok_web_url":"https://grok.x.ai"}}"#);
        plugin.init(RStr::from(cfg.as_str())).unwrap();

        let resp = plugin
            .translate(
                RStr::from("status"),
                RStr::from("__ACTION__"),
                RStr::from("en"),
            )
            .unwrap();
        server.join().unwrap();

        let status: GrokWebStatus = serde_json::from_str(resp.as_str()).unwrap();
        assert!(status.is_running);
        assert!(!status.is_connected);
        assert!(!status.is_logged_in);
        assert_eq!(status.current_url, "https://grok.x.ai");
        assert!(
            status
                .error
                .as_deref()
                .is_some_and(|e| e.contains("Nie można podłączyć się do karty"))
        );
    }
}
