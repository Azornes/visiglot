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

    fn recognize(
        &self,
        rgba_ptr: RSlice<'_, u8>,
        width: u32,
        height: u32,
    ) -> RResult<RString, RBoxError> {
        let key = self.config.google_vision_creds_path.trim();
        if key.is_empty() {
            return RResult::RErr(RBoxError::new(std::io::Error::new(
                std::io::ErrorKind::NotFound,
                "Klucz API Google Cloud Vision nie został skonfigurowany w Ustawieniach",
            )));
        }

        let url = format!(
            "https://vision.googleapis.com/v1/images:annotate?key={}",
            key
        );
        let req = GoogleVisionRequest {
            url: &url,
            extra_headers: &[],
            raw_json_body: false,
            check_http_status: false,
        };
        match self
            .client
            .execute_rgba(&req, rgba_ptr.as_slice(), width, height)
        {
            Ok(parsed) => ROk(RString::from(parsed.text)),
            Err(GoogleVisionCallError::ImageEncode(err)) => RResult::RErr(RBoxError::new(
                std::io::Error::new(std::io::ErrorKind::InvalidData, err),
            )),
            Err(GoogleVisionCallError::ApiError(err)) => RResult::RErr(RBoxError::new(
                std::io::Error::other(format!("Google Vision API error: {}", err)),
            )),
            Err(GoogleVisionCallError::Network(err))
            | Err(GoogleVisionCallError::JsonParse(err)) => {
                RResult::RErr(RBoxError::new(std::io::Error::other(err)))
            }
            Err(GoogleVisionCallError::HttpStatus(status)) => RResult::RErr(RBoxError::new(
                std::io::Error::other(format!("Google Vision HTTP error: {}", status)),
            )),
        }
    }
}

export_visiglot_plugin!(name: "Google Cloud Vision OCR", ocr: GoogleVisionOcrPlugin::new());

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::mpsc;
    use std::thread;
    use std::time::Duration;

    fn spawn_mock_http_server(
        status_line: &'static str,
        content_type: &'static str,
        body: String,
    ) -> (String, mpsc::Receiver<String>, thread::JoinHandle<()>) {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind loopback");
        let addr = listener.local_addr().expect("local_addr");
        let (tx, rx) = mpsc::channel();
        let handle = thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("accept");
            let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
            let mut raw = Vec::new();
            let mut buf = [0u8; 4096];
            let header_end = loop {
                let n = stream.read(&mut buf).expect("read request");
                if n == 0 {
                    break None;
                }
                raw.extend_from_slice(&buf[..n]);
                if let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
                    break Some(pos + 4);
                }
            };
            if let Some(end) = header_end {
                let headers = String::from_utf8_lossy(&raw[..end]);
                let content_len = headers
                    .lines()
                    .find_map(|line| {
                        let (k, v) = line.split_once(':')?;
                        if k.trim().eq_ignore_ascii_case("content-length") {
                            v.trim().parse::<usize>().ok()
                        } else {
                            None
                        }
                    })
                    .unwrap_or(0);
                while raw.len() < end + content_len {
                    let n = stream.read(&mut buf).expect("read body");
                    if n == 0 {
                        break;
                    }
                    raw.extend_from_slice(&buf[..n]);
                }
            }
            let _ = tx.send(String::from_utf8_lossy(&raw).into_owned());
            let resp = format!(
                "HTTP/1.1 {status_line}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            let _ = stream.write_all(resp.as_bytes());
            let _ = stream.flush();
        });
        (format!("http://{addr}/v1/images:annotate"), rx, handle)
    }

    #[test]
    fn test_google_vision_exports_and_init_config() {
        assert_eq!(plugin_name().as_str(), "Google Cloud Vision OCR");
        assert!(create_ocr().is_some());

        let mut plugin = GoogleVisionOcrPlugin::default();
        assert!(plugin.config.google_vision_creds_path.is_empty());

        assert!(
            plugin
                .init(RStr::from(r#"{"google_vision_creds_path":"vision-key"}"#))
                .is_ok()
        );
        assert_eq!(plugin.config.google_vision_creds_path, "vision-key");

        // Empty and invalid JSON preserve current config.
        assert!(plugin.init(RStr::from("")).is_ok());
        assert!(plugin.init(RStr::from("{bad")).is_ok());
        assert_eq!(plugin.config.google_vision_creds_path, "vision-key");

        // Missing field in valid JSON object resets to serde default.
        assert!(plugin.init(RStr::from("{}")).is_ok());
        assert!(plugin.config.google_vision_creds_path.is_empty());
    }

    #[test]
    fn test_google_vision_missing_api_key_returns_error() {
        let mut plugin = GoogleVisionOcrPlugin::new();
        let rgba = [255u8; 4 * 4 * 4];
        for key in ["", "   \t\n "] {
            plugin
                .init(RStr::from(
                    serde_json::json!({ "google_vision_creds_path": key })
                        .to_string()
                        .as_str(),
                ))
                .unwrap();
            let err = plugin
                .recognize(RSlice::from_slice(&rgba), 4, 4)
                .unwrap_err();
            assert!(err.to_string().contains("Google Cloud Vision"));
            assert_eq!(
                err.downcast_ref::<std::io::Error>().unwrap().kind(),
                std::io::ErrorKind::NotFound
            );
        }
    }

    #[test]
    fn test_google_vision_invalid_rgba_returns_error() {
        let mut plugin = GoogleVisionOcrPlugin::new();
        plugin
            .init(RStr::from(r#"{"google_vision_creds_path":"test-key"}"#))
            .unwrap();

        let err = plugin
            .recognize(RSlice::from_slice(&[0u8; 4]), 2, 2)
            .unwrap_err();
        assert!(err.to_string().contains("Niekompletny bufor RGBA"));
        assert_eq!(
            err.downcast_ref::<std::io::Error>().unwrap().kind(),
            std::io::ErrorKind::InvalidData
        );

        let empty_err = plugin.recognize(RSlice::from_slice(&[]), 1, 1).unwrap_err();
        assert!(empty_err.to_string().contains("Niekompletny bufor RGBA"));

        let overflow_err = plugin
            .recognize(RSlice::from_slice(&[]), u32::MAX, u32::MAX)
            .unwrap_err();
        assert!(overflow_err.to_string().contains("Przepełnienie"));
    }

    #[test]
    fn test_google_vision_client_execute_rgba_loopback_outcomes() {
        let client = GoogleVisionClient::new(Some(5)).unwrap();
        let rgba = [255u8, 0, 0, 255];

        // 200 OK with fullTextAnnotation and raw_json_body + extra header
        let ok_body = serde_json::json!({
            "responses": [{
                "fullTextAnnotation": { "text": "  Recognized  " },
                "textAnnotations": [
                    { "description": "Recognized" },
                    {
                        "description": "Recognized",
                        "boundingPoly": { "vertices": [{ "x": 1, "y": 2 }, { "x": 11, "y": 12 }] }
                    }
                ]
            }]
        })
        .to_string();
        let (url, rx, h) = spawn_mock_http_server("200 OK", "application/json", ok_body);
        let parsed = client
            .execute_rgba(
                &GoogleVisionRequest {
                    url: &url,
                    extra_headers: &[("X-Test-Header", "visiglot")],
                    raw_json_body: true,
                    check_http_status: true,
                },
                &rgba,
                1,
                1,
            )
            .unwrap();
        let raw_req = rx.recv().unwrap();
        h.join().unwrap();
        assert_eq!(parsed.text, "Recognized");
        assert_eq!(parsed.lines.len(), 1);
        assert!(
            raw_req
                .to_ascii_lowercase()
                .contains("x-test-header: visiglot")
        );
        assert!(raw_req.contains("DOCUMENT_TEXT_DETECTION"));

        // API error object
        let (url, _rx, h) = spawn_mock_http_server(
            "200 OK",
            "application/json",
            r#"{"error":{"message":"API key not valid"}}"#.to_string(),
        );
        let api_err = client
            .execute_rgba(
                &GoogleVisionRequest {
                    url: &url,
                    extra_headers: &[],
                    raw_json_body: false,
                    check_http_status: false,
                },
                &rgba,
                1,
                1,
            )
            .unwrap_err();
        h.join().unwrap();
        assert!(
            matches!(api_err, GoogleVisionCallError::ApiError(msg) if msg == "API key not valid")
        );

        // HTTP status check enabled vs disabled
        let (url, _rx, h) = spawn_mock_http_server(
            "502 Bad Gateway",
            "text/html",
            "<html>err</html>".to_string(),
        );
        let http_err = client
            .execute_rgba(
                &GoogleVisionRequest {
                    url: &url,
                    extra_headers: &[],
                    raw_json_body: false,
                    check_http_status: true,
                },
                &rgba,
                1,
                1,
            )
            .unwrap_err();
        h.join().unwrap();
        assert!(matches!(http_err, GoogleVisionCallError::HttpStatus(502)));

        // Non-JSON body with check_http_status: false yields JsonParse
        let (url, _rx, h) = spawn_mock_http_server(
            "502 Bad Gateway",
            "text/html",
            "<html>err</html>".to_string(),
        );
        let parse_err = client
            .execute_rgba(
                &GoogleVisionRequest {
                    url: &url,
                    extra_headers: &[],
                    raw_json_body: false,
                    check_http_status: false,
                },
                &rgba,
                1,
                1,
            )
            .unwrap_err();
        h.join().unwrap();
        assert!(matches!(parse_err, GoogleVisionCallError::JsonParse(_)));

        // Image encode error happens before any network call
        let enc_err = client
            .execute_rgba(
                &GoogleVisionRequest {
                    url: "http://127.0.0.1:1/unused",
                    extra_headers: &[],
                    raw_json_body: false,
                    check_http_status: false,
                },
                &[0u8; 2],
                1,
                1,
            )
            .unwrap_err();
        assert!(matches!(enc_err, GoogleVisionCallError::ImageEncode(_)));
    }

    #[test]
    fn test_google_vision_response_parsing_edge_cases() {
        let fallback_desc = serde_json::json!({
            "responses": [{
                "textAnnotations": [
                    { "description": "  Full Desc  " },
                    { "description": "   " },
                    { "description": "Word", "boundingPoly": { "vertices": [{ "x": -5, "y": -3 }, { "x": 10, "y": 17 }] } },
                    { "description": "NoPoly" }
                ]
            }]
        });
        let parsed = parse_google_vision_response(&fallback_desc);
        assert_eq!(parsed.text, "Full Desc");
        assert_eq!(parsed.lines.len(), 2);
        assert_eq!(parsed.lines[0].x, 0);
        assert_eq!(parsed.lines[0].y, 0);
        assert_eq!(parsed.lines[1].text, "NoPoly");
        assert_eq!((parsed.lines[1].width, parsed.lines[1].height), (1, 1));

        let empty = parse_google_vision_response(&serde_json::json!({}));
        assert_eq!(empty.text, "");
        assert!(empty.lines.is_empty());
    }
}
