use ocr_translator_sdk::*;

export_visiglot_plugin!(name: "custom_http_tts", tts: GenericHttpTtsEngine::custom());

#[cfg(test)]
mod tests {
    use super::*;
    use abi_stable::std_types::RStr;
    use base64::{Engine, engine::general_purpose::STANDARD};
    use std::io::{Read, Write};
    use std::net::{TcpListener, TcpStream};
    use std::thread;

    fn read_http_request(stream: &mut TcpStream) -> (String, String) {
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

        let end = header_end.unwrap_or(buf.len());
        (
            String::from_utf8_lossy(&buf[..end]).into_owned(),
            String::from_utf8_lossy(&buf[end..]).into_owned(),
        )
    }

    fn spawn_tts_server(
        status_line: &'static str,
        body: &'static [u8],
    ) -> (std::net::SocketAddr, thread::JoinHandle<(String, String)>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let handle = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let req = read_http_request(&mut stream);
            let resp = format!(
                "HTTP/1.1 {status_line}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            );
            stream.write_all(resp.as_bytes()).unwrap();
            stream.write_all(body).unwrap();
            req
        });
        (addr, handle)
    }

    #[test]
    fn test_custom_http_tts_plugin_init() {
        let mut plugin = GenericHttpTtsEngine::custom();
        let cfg = r#"{"custom_endpoint":"http://localhost:8880/v1/audio/speech","custom_model":"kokoro","speed":1.0}"#;
        assert!(plugin.init(RStr::from(cfg)).is_ok());
        assert_eq!(
            plugin.config().custom_endpoint,
            "http://localhost:8880/v1/audio/speech"
        );
        assert_eq!(plugin.config().custom_model, "kokoro");
        assert_eq!(plugin.config().speed, 1.0);
    }

    #[test]
    fn test_custom_http_tts_plugin_metadata_and_defaults() {
        assert_eq!(plugin_name().as_str(), "custom_http_tts");
        assert!(create_tts().is_some());
        let plugin = GenericHttpTtsEngine::custom();
        assert_eq!(plugin.kind(), HttpTtsProviderKind::Custom);
        assert!(plugin.config().custom_endpoint.is_empty());
        assert_eq!(plugin.config().custom_model, "kokoro");
        assert_eq!(plugin.config().speed, 1.0);
    }

    #[test]
    fn test_custom_http_tts_init_empty_and_invalid_json_preserves_config() {
        let mut plugin = GenericHttpTtsEngine::custom();
        let cfg = r#"{"custom_endpoint":"http://127.0.0.1:9999/speech","custom_model":"piper"}"#;
        assert!(plugin.init(RStr::from(cfg)).is_ok());
        assert!(plugin.init(RStr::from("")).is_ok());
        assert!(plugin.init(RStr::from("{not json")).is_ok());
        assert_eq!(
            plugin.config().custom_endpoint,
            "http://127.0.0.1:9999/speech"
        );
        assert_eq!(plugin.config().custom_model, "piper");
        assert_eq!(plugin.config().speed, 1.0);
    }

    #[test]
    fn test_custom_http_tts_resolve_params_defaults_and_overrides() {
        let defaults = resolve_http_tts_params(
            HttpTtsProviderKind::Custom,
            &HttpTtsEngineConfig::default(),
            "default",
        )
        .unwrap();
        assert_eq!(defaults.endpoint, "http://localhost:8880/v1/audio/speech");
        assert_eq!(defaults.api_key, None);
        assert_eq!(defaults.model, "kokoro");
        assert_eq!(defaults.voice, "alloy");
        assert_eq!(defaults.provider_label, "Serwer TTS");

        let cfg = HttpTtsEngineConfig {
            openai_api_key: "  sk-local  ".to_string(),
            openai_model: "tts-1-hd".to_string(),
            openai_voice: "shimmer".to_string(),
            custom_endpoint: "  http://127.0.0.1:8881/tts  ".to_string(),
            custom_model: "  ".to_string(),
            speed: 1.5,
        };
        let resolved = resolve_http_tts_params(HttpTtsProviderKind::Custom, &cfg, "   ").unwrap();
        assert_eq!(resolved.endpoint, "http://127.0.0.1:8881/tts");
        assert_eq!(resolved.api_key.as_deref(), Some("sk-local"));
        assert_eq!(resolved.model, "kokoro");
        assert_eq!(resolved.voice, "alloy");

        let custom_voice =
            resolve_http_tts_params(HttpTtsProviderKind::Custom, &cfg, "  af_heart  ").unwrap();
        assert_eq!(custom_voice.voice, "af_heart");
    }

    #[test]
    fn test_custom_http_tts_empty_text_and_mock_server() {
        let plugin = GenericHttpTtsEngine::custom();
        let empty_err = plugin
            .synthesize(RStr::from("   "), RStr::from("en"), RStr::from(""))
            .unwrap_err()
            .to_string();
        assert!(empty_err.contains("Tekst do syntezy jest pusty"));

        let (addr, handle) = spawn_tts_server("200 OK", b"fake-mp3-bytes");
        let mut plugin = GenericHttpTtsEngine::custom();
        let cfg = format!(r#"{{"custom_endpoint":"http://{addr}/speech"}}"#);
        plugin.init(RStr::from(cfg.as_str())).unwrap();

        let res = plugin
            .synthesize(
                RStr::from("Hello world"),
                RStr::from("en"),
                RStr::from("alloy"),
            )
            .unwrap();
        let audio_res: TtsAudioResponse = serde_json::from_str(res.as_str()).unwrap();
        assert_eq!(audio_res.format, "mp3");
        assert_eq!(audio_res.sample_rate, 24000);
        assert_eq!(audio_res.channels, 1);
        assert!(audio_res.message.is_none());
        let decoded = STANDARD.decode(&audio_res.audio_base64).unwrap();
        assert_eq!(decoded, b"fake-mp3-bytes");

        let (headers, body) = handle.join().unwrap();
        assert!(!headers.to_lowercase().contains("authorization:"));
        let sent_body: serde_json::Value = serde_json::from_str(&body).unwrap();
        assert_eq!(sent_body["model"], "kokoro");
        assert_eq!(sent_body["input"], "Hello world");
        assert_eq!(sent_body["voice"], "alloy");
        assert_eq!(sent_body["response_format"], "mp3");
    }

    #[test]
    fn test_custom_http_tts_loopback_auth_trim_speed_clamp_and_empty_body() {
        let (addr, handle) = spawn_tts_server("200 OK", b"");
        let mut plugin = GenericHttpTtsEngine::custom();
        let cfg = format!(
            r#"{{"custom_endpoint":"http://{addr}/v1/audio/speech","custom_model":"piper-v2","openai_api_key":"  sk-local  ","speed":0.1}}"#
        );
        plugin.init(RStr::from(cfg.as_str())).unwrap();

        let res = plugin
            .synthesize(
                RStr::from("  Cześć  "),
                RStr::from("pl"),
                RStr::from("default"),
            )
            .unwrap();
        let audio_res: TtsAudioResponse = serde_json::from_str(res.as_str()).unwrap();
        assert!(audio_res.audio_base64.is_empty());

        let (headers, body) = handle.join().unwrap();
        assert!(
            headers
                .to_lowercase()
                .contains("authorization: bearer sk-local")
        );
        let sent_body: serde_json::Value = serde_json::from_str(&body).unwrap();
        assert_eq!(sent_body["model"], "piper-v2");
        assert_eq!(sent_body["input"], "Cześć");
        assert_eq!(sent_body["voice"], "alloy");
        assert_eq!(sent_body["speed"], 0.25);
    }

    #[test]
    fn test_custom_http_tts_loopback_http_error_and_closed_port() {
        let (addr, handle) = spawn_tts_server("500 Internal Server Error", b"synth failure");
        let mut plugin = GenericHttpTtsEngine::custom();
        let cfg = format!(
            r#"{{"custom_endpoint":"http://{addr}/speech","openai_api_key":"   ","speed":9.0}}"#
        );
        plugin.init(RStr::from(cfg.as_str())).unwrap();

        let err = plugin
            .synthesize(RStr::from("Test"), RStr::from("en"), RStr::from("af_bella"))
            .unwrap_err()
            .to_string();
        assert!(err.contains("Serwer TTS zwróciło błąd (HTTP 500"));
        assert!(err.contains("synth failure"));

        let (headers, body) = handle.join().unwrap();
        assert!(!headers.to_lowercase().contains("authorization:"));
        let sent_body: serde_json::Value = serde_json::from_str(&body).unwrap();
        assert_eq!(sent_body["voice"], "af_bella");
        assert_eq!(sent_body["speed"], 4.0);

        let closed_listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let closed_addr = closed_listener.local_addr().unwrap();
        drop(closed_listener);
        let mut offline_plugin = GenericHttpTtsEngine::custom();
        let offline_cfg = format!(r#"{{"custom_endpoint":"http://{closed_addr}/speech"}}"#);
        offline_plugin
            .init(RStr::from(offline_cfg.as_str()))
            .unwrap();
        let conn_err = offline_plugin
            .synthesize(RStr::from("Test"), RStr::from("en"), RStr::from("alloy"))
            .unwrap_err()
            .to_string();
        assert!(conn_err.contains("Błąd połączenia z Serwer TTS"));
    }
}
