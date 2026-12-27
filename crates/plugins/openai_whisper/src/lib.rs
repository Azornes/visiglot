use ocr_translator_sdk::*;

export_visiglot_plugin!(name: "OpenAI Whisper STT", speech: GenericWhisperEngine::openai());

#[cfg(test)]
mod tests {
    use super::*;
    use abi_stable::std_types::{RSlice, RStr};
    use std::io::{Read, Write};
    use std::net::{TcpListener, TcpStream};
    use std::thread;

    fn read_http_request(stream: &mut TcpStream) -> String {
        let mut buf = Vec::new();
        let mut chunk = [0u8; 4096];
        let mut header_end = None;
        let mut content_length = 0usize;

        loop {
            let n = stream.read(&mut chunk).unwrap();
            if n == 0 {
                break;
            }
            buf.extend_from_slice(&chunk[..n]);
            if header_end.is_none()
                && let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n")
            {
                let end = pos + 4;
                header_end = Some(end);
                let headers = String::from_utf8_lossy(&buf[..end]);
                for line in headers.lines() {
                    if let Some((name, val)) = line.split_once(':')
                        && name.trim().eq_ignore_ascii_case("content-length")
                    {
                        content_length = val.trim().parse().unwrap_or(0);
                    }
                }
            }
            if let Some(end) = header_end
                && buf.len() >= end + content_length
            {
                break;
            }
        }

        String::from_utf8_lossy(&buf).into_owned()
    }

    fn spawn_single_response_server(
        status_line: &'static str,
        content_type: &'static str,
        body: &'static str,
    ) -> (std::net::SocketAddr, thread::JoinHandle<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let handle = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let req = read_http_request(&mut stream);
            let resp = format!(
                "HTTP/1.1 {status_line}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            stream.write_all(resp.as_bytes()).unwrap();
            req
        });
        (addr, handle)
    }

    #[test]
    fn test_openai_whisper_plugin_init() {
        let mut plugin = GenericWhisperEngine::openai();
        let cfg = r#"{"openai_api_key":"sk-test","openai_api_url":"https://api.openai.com/v1"}"#;
        assert!(plugin.init(RStr::from(cfg)).is_ok());
        assert_eq!(plugin.config().openai_api_key, "sk-test");
        assert_eq!(plugin.config().openai_api_url, "https://api.openai.com/v1");
    }

    #[test]
    fn test_openai_whisper_missing_key_error() {
        let plugin = GenericWhisperEngine::openai();
        let res = plugin.transcribe(RSlice::from_slice(&[]), RStr::from("wav"), RStr::from("en"));
        assert!(res.is_err());
        let err_msg = res.unwrap_err().to_string();
        assert!(err_msg.contains("Brak klucza API OpenAI w ustawieniach"));
    }

    #[test]
    fn test_openai_whisper_plugin_metadata_and_defaults() {
        assert_eq!(plugin_name().as_str(), "OpenAI Whisper STT");
        assert!(create_speech().is_some());
        let plugin = GenericWhisperEngine::openai();
        assert_eq!(plugin.kind(), WhisperProviderKind::OpenAi);
        assert!(plugin.config().openai_api_key.is_empty());
        assert!(plugin.config().fallback_openai_api_key.is_empty());
        assert!(plugin.config().openai_api_url.is_empty());
        assert!(plugin.config().fallback_openai_api_url.is_empty());
    }

    #[test]
    fn test_openai_whisper_blank_keys_and_invalid_json_preserve_config() {
        let mut plugin = GenericWhisperEngine::openai();
        let cfg = r#"{"openai_api_key":"   ","fallback_openai_api_key":"\t","groq_api_key":"gsk-not-used"}"#;
        assert!(plugin.init(RStr::from(cfg)).is_ok());
        let err = plugin
            .transcribe(
                RSlice::from_slice(b"WAV"),
                RStr::from("wav"),
                RStr::from("en"),
            )
            .unwrap_err()
            .to_string();
        assert!(err.contains("Brak klucza API OpenAI w ustawieniach"));

        let valid = r#"{"openai_api_key":"sk-keep","openai_api_url":"http://127.0.0.1:1/v1"}"#;
        assert!(plugin.init(RStr::from(valid)).is_ok());
        assert!(plugin.init(RStr::from("")).is_ok());
        assert!(plugin.init(RStr::from("{broken")).is_ok());
        assert_eq!(plugin.config().openai_api_key, "sk-keep");
        assert_eq!(plugin.config().openai_api_url, "http://127.0.0.1:1/v1");
    }

    #[test]
    fn test_openai_whisper_loopback_endpoint_normalization_and_model() {
        for (url_suffix, expected_path) in [
            ("/v1", "/v1/audio/transcriptions"),
            ("/v1/", "/v1/audio/transcriptions"),
            (
                "/custom/v1/audio/transcriptions",
                "/custom/v1/audio/transcriptions",
            ),
        ] {
            let (addr, handle) = spawn_single_response_server(
                "200 OK",
                "application/json",
                r#"{"text":"  你好  "}"#,
            );
            let mut plugin = GenericWhisperEngine::openai();
            let cfg = format!(
                r#"{{"openai_api_key":"  sk-primary  ","fallback_openai_api_key":"sk-fb","openai_api_url":"http://{addr}{url_suffix}","fallback_openai_api_url":"http://127.0.0.1:1/unused"}}"#
            );
            plugin.init(RStr::from(cfg.as_str())).unwrap();

            let res = plugin
                .transcribe(
                    RSlice::from_slice(b"WAV_BYTES"),
                    RStr::from("wav"),
                    RStr::from("zh-cn"),
                )
                .unwrap();
            assert_eq!(res.as_str(), "你好");

            let req = handle.join().unwrap();
            let lower = req.to_lowercase();
            assert!(
                req.starts_with(&format!("POST {expected_path} HTTP/1.1")),
                "expected POST {expected_path}, got first line {:?}",
                req.lines().next()
            );
            assert!(lower.contains("authorization: bearer sk-primary"));
            assert!(!req.contains("sk-fb"));
            assert!(req.contains("name=\"model\"\r\n\r\nwhisper-1"));
            assert!(req.contains("name=\"response_format\"\r\n\r\njson"));
            assert!(req.contains("name=\"language\"\r\n\r\nzh"));
            assert!(req.contains("filename=\"audio.wav\""));
            assert!(lower.contains("content-type: audio/wav"));
        }
    }

    #[test]
    fn test_openai_whisper_loopback_fallback_key_and_url() {
        let (addr, handle) =
            spawn_single_response_server("200 OK", "application/json", r#"{"text":"fallback ok"}"#);
        let mut plugin = GenericWhisperEngine::openai();
        let cfg = format!(
            r#"{{"openai_api_key":"  ","fallback_openai_api_key":"sk-fallback","openai_api_url":"","fallback_openai_api_url":"http://{addr}/alt"}}"#
        );
        plugin.init(RStr::from(cfg.as_str())).unwrap();

        let res = plugin
            .transcribe(
                RSlice::from_slice(b"WEBM"),
                RStr::from("webm"),
                RStr::from("auto"),
            )
            .unwrap();
        assert_eq!(res.as_str(), "fallback ok");

        let req = handle.join().unwrap();
        let lower = req.to_lowercase();
        assert!(req.starts_with("POST /alt/audio/transcriptions HTTP/1.1"));
        assert!(lower.contains("authorization: bearer sk-fallback"));
        assert!(lower.contains("content-type: audio/webm"));
        assert!(!req.contains("name=\"language\""));
    }

    #[test]
    fn test_openai_whisper_loopback_http_error_and_malformed_json() {
        let cases = [
            (
                "401 Unauthorized",
                "application/json",
                r#"{"error":"invalid_api_key"}"#,
                "OpenAI Whisper zwróciło błąd 401",
            ),
            (
                "200 OK",
                "application/json",
                "not json",
                "Błąd parsowania odpowiedzi JSON OpenAI Whisper",
            ),
            (
                "200 OK",
                "application/json",
                r#"{"segments":[]}"#,
                "Brak pola 'text' w odpowiedzi OpenAI Whisper",
            ),
        ];

        for (status, ctype, body, expected_err) in cases {
            let (addr, handle) = spawn_single_response_server(status, ctype, body);
            let mut plugin = GenericWhisperEngine::openai();
            let cfg =
                format!(r#"{{"openai_api_key":"sk-test","openai_api_url":"http://{addr}/v1"}}"#);
            plugin.init(RStr::from(cfg.as_str())).unwrap();

            let err = plugin
                .transcribe(
                    RSlice::from_slice(b"M4A"),
                    RStr::from("m4a"),
                    RStr::from("eng"),
                )
                .unwrap_err()
                .to_string();
            let _ = handle.join().unwrap();
            assert!(
                err.contains(expected_err),
                "expected error containing {expected_err:?}, got {err:?}"
            );
        }
    }
}
