use ocr_translator_sdk::cdp::{self, CdpTarget};
use serde_json::Value;
use std::path::PathBuf;
use std::process::Child;
use std::time::{Duration, Instant};

pub struct CdpBrowserManager;

impl CdpBrowserManager {
    /// Wykrywa dostępną przeglądarkę Chromium (Chrome, Edge, Brave)
    pub fn detect_browser_path(custom_path: Option<&str>) -> Option<PathBuf> {
        cdp::detect_browser_path("auto", custom_path.unwrap_or_default())
    }

    /// Pobiera dedykowany katalog profilu dla Captcha Resolver
    pub fn get_profile_dir() -> PathBuf {
        dirs::data_local_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("visiglot")
            .join("browser_profiles")
            .join("captcha_resolver")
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
        let browser_exe = Self::detect_browser_path(custom_path).ok_or_else(|| {
            "Nie odnaleziono przeglądarki Chromium (Chrome, Edge, Brave) do otwarcia resolvera reCAPTCHA".to_string()
        })?;

        let profile_dir = Self::get_profile_dir();
        let _ = std::fs::create_dir_all(&profile_dir);

        log::info!(
            "[CaptchaResolver CDP] Uruchamianie okna aplikacji: {:?} na porcie {} (profil: {:?})",
            browser_exe,
            port,
            profile_dir
        );

        let mut cmd = std::process::Command::new(&browser_exe);
        cmd.arg(format!("--app={}", target_url))
            .arg(format!("--remote-debugging-port={}", port))
            .arg(format!("--user-data-dir={}", profile_dir.display()))
            .arg("--window-size=460,580")
            .arg("--no-first-run")
            .arg("--no-default-browser-check")
            .arg("--disable-session-crashed-bubble")
            .arg("--hide-crash-restore-bubble");

        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x00000200); // CREATE_NEW_PROCESS_GROUP
        }

        let child = cmd
            .spawn()
            .map_err(|e| format!("Błąd uruchamiania procesu przeglądarki {:?}: {}", browser_exe, e))?;

        if cdp::wait_for_cdp_port(port, Duration::from_secs(10), Duration::from_millis(250)).await {
            log::info!("[CaptchaResolver CDP] Przeglądarka gotowa na porcie {}", port);
            return Ok(child);
        }

        Err(format!("Przeglądarka uruchomiona, lecz port CDP {} nie odpowiada", port))
    }

    /// Pobiera websocket debugger URL dla aktywnej karty
    pub async fn get_tab_ws(port: u16) -> Result<String, String> {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(2))
            .build()
            .map_err(|e| e.to_string())?;

        let list_url = format!("http://127.0.0.1:{}/json/list", port);
        let start = Instant::now();
        let timeout = Duration::from_secs(8);

        while start.elapsed() < timeout {
            if let Ok(resp) = client.get(&list_url).send().await {
                if let Ok(targets) = resp.json::<Vec<CdpTarget>>().await {
                    // 1. Priorytet: karta z docelowym adresem Vision / Cloud
                    for target in &targets {
                        if target.target_type == "page" {
                            if target.url.contains("vision") || target.url.contains("cloud.google") {
                                if let Some(ws) = &target.websocket_debugger_url {
                                    return Ok(ws.clone());
                                }
                            }
                        }
                    }

                    // 2. Karta HTTP/HTTPS (o ile nie jest stroną rozszerzenia ani pustą)
                    for target in &targets {
                        if target.target_type == "page" && target.url.starts_with("http") {
                            if let Some(ws) = &target.websocket_debugger_url {
                                return Ok(ws.clone());
                            }
                        }
                    }
                }
            }
            tokio::time::sleep(Duration::from_millis(200)).await;
        }

        // Fallback: jakakolwiek strona z debuggerem
        if let Ok(resp) = client.get(&list_url).send().await {
            if let Ok(targets) = resp.json::<Vec<CdpTarget>>().await {
                for target in targets {
                    if target.target_type == "page" {
                        if let Some(ws) = target.websocket_debugger_url {
                            return Ok(ws);
                        }
                    }
                }
            }
        }

        Err("Brak aktywnej karty z webSocketDebuggerUrl w przeglądarce".to_string())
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
