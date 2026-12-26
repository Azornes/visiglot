use super::*;

#[tokio::test]
async fn test_web_speech_returns_client_indicator() {
    let temp_dir = std::env::temp_dir().join(format!("visiglot_tts_test_{}", uuid::Uuid::new_v4()));
    let sm = Arc::new(SettingsManager::new(temp_dir.clone()));
    let manager = TtsManager::new(sm);

    let res = manager
        .synthesize("Witaj świecie", "pl", Some("web_speech"), None, None)
        .await
        .expect("web_speech synthesis");

    assert_eq!(res.format, "web_speech");
    assert!(res.message.is_some());

    let _ = std::fs::remove_dir_all(temp_dir);
}

#[tokio::test]
async fn test_empty_text_returns_error() {
    let temp_dir = std::env::temp_dir().join(format!("visiglot_tts_test_{}", uuid::Uuid::new_v4()));
    let sm = Arc::new(SettingsManager::new(temp_dir.clone()));
    let manager = TtsManager::new(sm);

    let res = manager
        .synthesize("   ", "pl", Some("web_speech"), None, None)
        .await;

    assert!(res.is_err());
    assert_eq!(res.unwrap_err(), "Tekst do syntezy mowy jest pusty");

    let _ = std::fs::remove_dir_all(temp_dir);
}

#[tokio::test]
async fn test_http_tts_validation_and_loopback_synthesis() {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    let temp_dir =
        std::env::temp_dir().join(format!("visiglot_tts_http_test_{}", uuid::Uuid::new_v4()));
    let sm = Arc::new(SettingsManager::new(temp_dir.clone()));
    let manager = TtsManager::new(sm.clone());

    let err_key = manager
        .synthesize("Hello", "en", Some("openai"), None, None)
        .await
        .unwrap_err();
    assert!(err_key.contains("Brak klucza API"));

    let default_custom_cfg = TtsManager::build_http_tts_config(&sm.get(), 1.0);
    let custom_defaults =
        resolve_http_tts_params(HttpTtsProviderKind::Custom, &default_custom_cfg, "")
            .expect("custom defaults should resolve");
    assert_eq!(
        custom_defaults.endpoint,
        "http://localhost:8880/v1/audio/speech"
    );
    assert_eq!(custom_defaults.model, "kokoro");
    assert_eq!(custom_defaults.voice, "alloy");

    let err_missing_plugin = manager
        .synthesize("Hello", "en", Some("nonexistent_tts_plugin"), None, None)
        .await
        .unwrap_err();
    assert!(err_missing_plugin.contains("nonexistent_tts_plugin"));

    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let srv = tokio::spawn(async move {
        let (mut sock, _) = listener.accept().await.unwrap();
        let mut buf = vec![0u8; 4096];
        let n = sock.read(&mut buf).await.unwrap();
        let req = String::from_utf8_lossy(&buf[..n]).to_string();
        let body = req.split("\r\n\r\n").nth(1).unwrap_or("").to_string();
        let payload = b"MP3_BYTES";
        let resp = format!(
            "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
            payload.len()
        );
        sock.write_all(resp.as_bytes()).await.unwrap();
        sock.write_all(payload).await.unwrap();
        (req, body)
    });

    let mut cfg = sm.get();
    cfg.tts.custom_endpoint = format!("http://{}/v1/audio/speech", addr);
    cfg.tts.custom_model = "kokoro-v1".to_string();
    cfg.tts.openai_api_key = "tok-123".to_string();
    sm.save(cfg).unwrap();

    let res = manager
        .synthesize(
            "Test TTS",
            "en",
            Some("custom_http"),
            Some("echo"),
            Some(8.0),
        )
        .await
        .unwrap();
    let (req, body) = srv.await.unwrap();
    assert!(req.to_lowercase().contains("authorization: bearer tok-123"));
    let sent: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(sent["model"], "kokoro-v1");
    assert_eq!(sent["input"], "Test TTS");
    assert_eq!(sent["voice"], "echo");
    assert_eq!(sent["response_format"], "mp3");
    assert_eq!(sent["speed"], 4.0);
    assert_eq!(res.format, "mp3");
    assert_eq!(res.sample_rate, 24000);
    assert_eq!(res.channels, 1);
    assert_eq!(STANDARD.decode(&res.audio_base64).unwrap(), b"MP3_BYTES");

    let _ = std::fs::remove_dir_all(temp_dir);
}

#[test]
fn canonical_tts_provider_maps_runtime_and_gemini_aliases() {
    assert_eq!(TtsManager::canonical_tts_provider("drama-3"), "audiocpp");
    assert_eq!(TtsManager::canonical_tts_provider("audio.cpp"), "audiocpp");
    assert_eq!(
        TtsManager::canonical_tts_provider("fish-speech-s2-pro"),
        "fish-speech"
    );
    assert_eq!(TtsManager::canonical_tts_provider("dots.tts"), "dots-tts");
    assert_eq!(TtsManager::canonical_tts_provider("voxcpm2"), "voxcpm");
    assert_eq!(TtsManager::canonical_tts_provider("gemini"), "gemini-tts");
    assert_eq!(TtsManager::canonical_tts_provider("openai"), "openai_tts");
}

#[test]
fn build_gemini_tts_payload_includes_optional_language_and_temperature() {
    let payload = super::build_gemini_tts_payload("Hello", "Kore", Some("pl-PL"), Some(0.6));
    assert_eq!(payload["contents"][0]["role"], "user");
    assert_eq!(payload["contents"][0]["parts"][0]["text"], "Hello");
    assert_eq!(
        payload["generationConfig"]["speechConfig"]["voiceConfig"]["prebuiltVoiceConfig"]["voiceName"],
        "Kore"
    );
    assert_eq!(
        payload["generationConfig"]["speechConfig"]["languageCode"],
        "pl-PL"
    );
    let temp = payload["generationConfig"]["temperature"].as_f64().unwrap();
    assert!((temp - 0.6).abs() < 1e-4);

    let minimal = super::build_gemini_tts_payload("Hi", "Puck", Some(" "), Some(f32::NAN));
    assert!(
        minimal["generationConfig"]["speechConfig"]
            .get("languageCode")
            .is_none()
    );
    assert!(minimal["generationConfig"].get("temperature").is_none());
}

#[test]
fn try_synthesize_with_piper_cli_returns_none_when_model_missing() {
    let tmp_dir =
        std::env::temp_dir().join(format!("visiglot_piper_cli_miss_{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&tmp_dir).unwrap();
    let res = try_synthesize_with_piper_cli("Hello", "missing_voice", &tmp_dir.to_string_lossy());
    assert!(res.is_none());
    let _ = std::fs::remove_dir_all(&tmp_dir);
}

#[test]
fn parse_native_tts_output_supports_json_and_raw_base64_fallback() {
    let json_payload =
        r#"{"format":"mp3","sample_rate":24000,"channels":1,"audio_base64":"QUJD","message":"ok"}"#;
    let parsed = super::parse_native_tts_output(json_payload);
    assert_eq!(parsed.format, "mp3");
    assert_eq!(parsed.sample_rate, 24000);
    assert_eq!(parsed.channels, 1);
    assert_eq!(parsed.audio_base64, "QUJD");
    assert_eq!(parsed.message.as_deref(), Some("ok"));

    let raw_b64 = super::parse_native_tts_output("UklGRg==");
    assert_eq!(raw_b64.format, "wav");
    assert_eq!(raw_b64.sample_rate, 22050);
    assert_eq!(raw_b64.channels, 1);
    assert_eq!(raw_b64.audio_base64, "UklGRg==");
    assert!(raw_b64.message.is_none());
}

#[tokio::test]
async fn test_gemini_tts_resolves_llm_key_fallback_model_prefix_and_voice() {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    let temp_dir =
        std::env::temp_dir().join(format!("visiglot_tts_gemini_test_{}", uuid::Uuid::new_v4()));
    let sm = Arc::new(SettingsManager::new(temp_dir.clone()));
    let manager = TtsManager::new(sm.clone());

    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let srv = tokio::spawn(async move {
        let (mut sock, _) = listener.accept().await.unwrap();
        let mut buf = vec![0u8; 8192];
        let n = sock.read(&mut buf).await.unwrap();
        let req = String::from_utf8_lossy(&buf[..n]).to_string();
        let body = req.split("\r\n\r\n").nth(1).unwrap_or("").to_string();
        let pcm = [0u8, 1u8, 2u8, 3u8];
        let resp_json = serde_json::json!({
            "candidates": [{
                "content": {
                    "parts": [{
                        "inlineData": { "data": STANDARD.encode(pcm) }
                    }]
                }
            }]
        })
        .to_string();
        let resp = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            resp_json.len(),
            resp_json
        );
        sock.write_all(resp.as_bytes()).await.unwrap();
        (req, body)
    });

    let mut cfg = sm.get();
    cfg.tts.gemini_api_url = format!("http://{addr}");
    cfg.tts.gemini_api_key = String::new();
    cfg.tts.gemini_model = "models/gemini-2.5-pro-tts".to_string();
    cfg.tts.gemini_voice = "Puck".to_string();
    cfg.llm.provider_preset = "gemini".to_string();
    cfg.llm.api_key = "llm-gem-key".to_string();
    sm.save(cfg).unwrap();

    let res = manager
        .synthesize("Hello Gemini", "en", Some("gemini"), Some("default"), None)
        .await
        .unwrap();
    let (req, body) = srv.await.unwrap();
    assert!(req.starts_with("POST /v1beta/models/gemini-2.5-pro-tts:generateContent "));
    assert!(
        req.to_lowercase()
            .contains("authorization: bearer llm-gem-key")
    );
    let sent: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(
        sent["generationConfig"]["speechConfig"]["voiceConfig"]["prebuiltVoiceConfig"]["voiceName"],
        "Puck"
    );
    assert_eq!(res.format, "wav");
    assert_eq!(res.sample_rate, 24000);

    let _ = std::fs::remove_dir_all(temp_dir);
}

#[test]
fn resolve_gemini_tts_config_handles_overrides_empty_strings_and_fallbacks() {
    let mut settings = AppSettings::default();
    settings.tts.gemini_api_url = "  ".to_string();
    settings.tts.gemini_api_key = "".to_string();
    settings.tts.gemini_model = "models/gemini-2.5-pro-preview-tts".to_string();
    settings.tts.gemini_voice = "Aoede".to_string();
    settings.llm.provider_preset = "Gemini AI Studio".to_string();
    settings.llm.api_key = " llm-key ".to_string();

    let resolved = resolve_gemini_tts_config(&settings, None, None, None, Some("default"), true);
    assert_eq!(
        resolved.api_url,
        "https://generativelanguage.googleapis.com"
    );
    assert_eq!(resolved.api_key, "llm-key");
    assert_eq!(resolved.model, "gemini-2.5-pro-preview-tts");
    assert_eq!(resolved.voice, "Aoede");

    let no_llm_fallback = resolve_gemini_tts_config(
        &settings,
        Some(" https://proxy.example.com "),
        Some(" override-key "),
        Some("models/gemini-2.5-flash-tts"),
        Some("Charon"),
        false,
    );
    assert_eq!(no_llm_fallback.api_url, "https://proxy.example.com");
    assert_eq!(no_llm_fallback.api_key, "override-key");
    assert_eq!(no_llm_fallback.model, "gemini-2.5-flash-tts");
    assert_eq!(no_llm_fallback.voice, "Charon");

    settings.tts.gemini_voice = "  ".to_string();
    let default_voice = resolve_gemini_tts_config(&settings, None, None, None, Some(""), false);
    assert_eq!(default_voice.api_key, "");
    assert_eq!(default_voice.voice, "Kore");
}
