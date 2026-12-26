use ocr_translator_sdk::*;

export_visiglot_plugin!(name: "custom_http_tts", tts: GenericHttpTtsEngine::custom());

#[cfg(test)]
mod tests {
    use super::*;
    use abi_stable::std_types::RStr;
    use base64::{Engine, engine::general_purpose::STANDARD};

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
    fn test_custom_http_tts_empty_text_and_mock_server() {
        use std::io::{Read, Write};
        use std::net::TcpListener;

        let plugin = GenericHttpTtsEngine::custom();
        assert!(
            plugin
                .synthesize(RStr::from("   "), RStr::from("en"), RStr::from(""))
                .is_err()
        );

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let handle = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut buf = [0u8; 1024];
            let n = stream.read(&mut buf).unwrap();
            let req = String::from_utf8_lossy(&buf[..n]).to_string();
            let req_body = req.split("\r\n\r\n").nth(1).unwrap_or("").to_string();
            let body = b"fake-mp3-bytes";
            let resp = format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n", body.len());
            stream.write_all(resp.as_bytes()).unwrap();
            stream.write_all(body).unwrap();
            req_body
        });

        let mut plugin = GenericHttpTtsEngine::custom();
        let cfg = format!(r#"{{"custom_endpoint":"http://{}/speech"}}"#, addr);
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
        let decoded = STANDARD.decode(&audio_res.audio_base64).unwrap();
        assert_eq!(decoded, b"fake-mp3-bytes");

        let sent_body: serde_json::Value = serde_json::from_str(&handle.join().unwrap()).unwrap();
        assert_eq!(sent_body["model"], "kokoro");
    }
}
