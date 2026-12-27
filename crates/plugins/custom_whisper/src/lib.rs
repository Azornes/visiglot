use ocr_translator_sdk::*;

export_visiglot_plugin!(name: "Custom Whisper STT", speech: GenericWhisperEngine::custom());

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
    fn test_custom_whisper_plugin_init() {
        let mut plugin = GenericWhisperEngine::custom();
        let cfg = r#"{"custom_endpoint":"http://localhost:8000/v1/audio/transcriptions","custom_model":"whisper-large"}"#;
        assert!(plugin.init(RStr::from(cfg)).is_ok());
        assert_eq!(
            plugin.config().custom_endpoint,
            "http://localhost:8000/v1/audio/transcriptions"
        );
        assert_eq!(plugin.config().custom_model, "whisper-large");
    }

    #[test]
    fn test_custom_whisper_plugin_metadata_and_defaults() {
        assert_eq!(plugin_name().as_str(), "Custom Whisper STT");
        assert!(create_speech().is_some());
        let plugin = GenericWhisperEngine::custom();
        assert_eq!(plugin.kind(), WhisperProviderKind::Custom);
        assert!(plugin.config().custom_endpoint.is_empty());
        assert!(plugin.config().custom_model.is_empty());
        assert!(plugin.config().openai_api_key.is_empty());
        assert!(plugin.config().groq_api_key.is_empty());
    }

    #[test]
    fn test_custom_whisper_init_empty_and_invalid_json_preserves_config() {
        let mut plugin = GenericWhisperEngine::custom();
        let cfg = r#"{"custom_endpoint":"http://127.0.0.1:8000/stt","custom_model":"large-v3","openai_api_key":"sk-keep"}"#;
        assert!(plugin.init(RStr::from(cfg)).is_ok());

        assert!(plugin.init(RStr::from("")).is_ok());
        assert!(plugin.init(RStr::from("{not valid json")).is_ok());
        assert_eq!(plugin.config().custom_endpoint, "http://127.0.0.1:8000/stt");
        assert_eq!(plugin.config().custom_model, "large-v3");
        assert_eq!(plugin.config().openai_api_key, "sk-keep");
    }

    #[test]
    fn test_custom_whisper_loopback_multipart_auth_and_lang_normalization() {
        let (addr, handle) = spawn_single_response_server(
            "200 OK",
            "application/json",
            r#"{"text":"  Cześć świecie  "}"#,
        );
        let mut plugin = GenericWhisperEngine::custom();
        let cfg = format!(
            r#"{{"custom_endpoint":"http://{addr}/v1/audio/transcriptions","custom_model":"my-whisper","openai_api_key":"  sk-custom  ","groq_api_key":"gsk-ignored"}}"#
        );
        plugin.init(RStr::from(cfg.as_str())).unwrap();

        let res = plugin
            .transcribe(
                RSlice::from_slice(b"FAKE_MP3"),
                RStr::from("MP3"),
                RStr::from("POLISH"),
            )
            .unwrap();
        assert_eq!(res.as_str(), "Cześć świecie");

        let req = handle.join().unwrap();
        let lower = req.to_lowercase();
        assert!(req.starts_with("POST /v1/audio/transcriptions HTTP/1.1"));
        assert!(lower.contains("authorization: bearer sk-custom"));
        assert!(!req.contains("gsk-ignored"));
        assert!(req.contains("filename=\"audio.mp3\""));
        assert!(lower.contains("content-type: audio/mpeg"));
        assert!(req.contains("name=\"model\"\r\n\r\nmy-whisper"));
        assert!(req.contains("name=\"response_format\"\r\n\r\njson"));
        assert!(req.contains("name=\"language\"\r\n\r\npl"));
        assert!(req.contains("FAKE_MP3"));
    }

    #[test]
    fn test_custom_whisper_loopback_groq_key_fallback_default_model_and_auto_lang() {
        let (addr, handle) =
            spawn_single_response_server("200 OK", "application/json", r#"{"text":"ok"}"#);
        let mut plugin = GenericWhisperEngine::custom();
        let cfg = format!(
            r#"{{"custom_endpoint":"http://{addr}/stt","custom_model":"   ","openai_api_key":"   ","groq_api_key":"gsk-fallback"}}"#
        );
        plugin.init(RStr::from(cfg.as_str())).unwrap();

        let res = plugin
            .transcribe(
                RSlice::from_slice(b"OGG_DATA"),
                RStr::from("ogg"),
                RStr::from("auto"),
            )
            .unwrap();
        assert_eq!(res.as_str(), "ok");

        let req = handle.join().unwrap();
        let lower = req.to_lowercase();
        assert!(lower.contains("authorization: bearer gsk-fallback"));
        assert!(req.contains("name=\"model\"\r\n\r\nwhisper-large-v3-turbo"));
        assert!(req.contains("filename=\"audio.ogg\""));
        assert!(lower.contains("content-type: audio/ogg"));
        assert!(!req.contains("name=\"language\""));
    }

    #[test]
    fn test_custom_whisper_loopback_no_auth_header_and_unknown_format_mime() {
        let (addr, handle) =
            spawn_single_response_server("200 OK", "application/json", r#"{"text":"   "}"#);
        let mut plugin = GenericWhisperEngine::custom();
        let cfg = format!(
            r#"{{"custom_endpoint":"http://{addr}/stt","fallback_openai_api_key":"sk-unused"}}"#
        );
        plugin.init(RStr::from(cfg.as_str())).unwrap();

        let res = plugin
            .transcribe(
                RSlice::from_slice(b"FLAC"),
                RStr::from("flac"),
                RStr::from(""),
            )
            .unwrap();
        assert_eq!(res.as_str(), "");

        let req = handle.join().unwrap();
        let lower = req.to_lowercase();
        assert!(!lower.contains("authorization:"));
        assert!(!req.contains("sk-unused"));
        assert!(req.contains("filename=\"audio.flac\""));
        assert!(lower.contains("content-type: application/octet-stream"));
        assert!(!req.contains("name=\"language\""));
    }

    #[test]
    fn test_custom_whisper_loopback_error_and_malformed_responses() {
        let cases = [
            (
                "500 Internal Server Error",
                "text/plain",
                "backend down",
                "Custom Whisper zwróciło błąd 500",
            ),
            (
                "200 OK",
                "application/json",
                "{invalid-json",
                "Błąd parsowania odpowiedzi JSON Custom Whisper",
            ),
            (
                "200 OK",
                "application/json",
                r#"{"result":"missing text"}"#,
                "Brak pola 'text' w odpowiedzi Custom Whisper",
            ),
            (
                "200 OK",
                "application/json",
                r#"{"text":42}"#,
                "Brak pola 'text' w odpowiedzi Custom Whisper",
            ),
        ];

        for (status, ctype, body, expected_err) in cases {
            let (addr, handle) = spawn_single_response_server(status, ctype, body);
            let mut plugin = GenericWhisperEngine::custom();
            let cfg = format!(r#"{{"custom_endpoint":"http://{addr}/stt"}}"#);
            plugin.init(RStr::from(cfg.as_str())).unwrap();

            let err = plugin
                .transcribe(
                    RSlice::from_slice(b"WAV"),
                    RStr::from("wav"),
                    RStr::from("en"),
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
