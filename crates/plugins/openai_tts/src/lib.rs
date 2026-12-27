use ocr_translator_sdk::*;

export_visiglot_plugin!(name: "openai_tts", tts: GenericHttpTtsEngine::openai());

#[cfg(test)]
mod tests {
    use super::*;
    use abi_stable::std_types::RStr;

    #[test]
    fn test_openai_tts_plugin_init() {
        let mut plugin = GenericHttpTtsEngine::openai();
        let cfg = r#"{"openai_api_key":"sk-test123","openai_model":"tts-1-hd","openai_voice":"nova","speed":1.2}"#;
        assert!(plugin.init(RStr::from(cfg)).is_ok());
        assert_eq!(plugin.config().openai_api_key, "sk-test123");
        assert_eq!(plugin.config().openai_model, "tts-1-hd");
        assert_eq!(plugin.config().openai_voice, "nova");
        assert_eq!(plugin.config().speed, 1.2);
    }

    #[test]
    fn test_openai_tts_empty_text_and_missing_key_errors() {
        let plugin = GenericHttpTtsEngine::openai();
        assert!(
            plugin
                .synthesize(RStr::from("   "), RStr::from("en"), RStr::from("alloy"))
                .is_err()
        );
        assert!(
            plugin
                .synthesize(RStr::from("Hello"), RStr::from("en"), RStr::from("alloy"))
                .is_err()
        );
    }

    #[test]
    fn test_openai_tts_plugin_metadata_and_defaults() {
        assert_eq!(plugin_name().as_str(), "openai_tts");
        assert!(create_tts().is_some());
        let plugin = GenericHttpTtsEngine::openai();
        assert_eq!(plugin.kind(), HttpTtsProviderKind::OpenAi);
        assert!(plugin.config().openai_api_key.is_empty());
        assert_eq!(plugin.config().openai_model, "tts-1");
        assert_eq!(plugin.config().openai_voice, "alloy");
        assert_eq!(plugin.config().speed, 1.0);
    }

    #[test]
    fn test_openai_tts_init_empty_and_invalid_json_preserves_config() {
        let mut plugin = GenericHttpTtsEngine::openai();
        let cfg = r#"{"openai_api_key":"sk-keep","openai_voice":"shimmer"}"#;
        assert!(plugin.init(RStr::from(cfg)).is_ok());
        assert!(plugin.init(RStr::from("")).is_ok());
        assert!(plugin.init(RStr::from("{bad json")).is_ok());
        assert_eq!(plugin.config().openai_api_key, "sk-keep");
        assert_eq!(plugin.config().openai_voice, "shimmer");
        assert_eq!(plugin.config().openai_model, "tts-1");
        assert_eq!(plugin.config().speed, 1.0);
    }

    #[test]
    fn test_openai_tts_blank_key_and_empty_text_messages() {
        let mut plugin = GenericHttpTtsEngine::openai();
        plugin
            .init(RStr::from(r#"{"openai_api_key":"   "}"#))
            .unwrap();

        let empty_err = plugin
            .synthesize(RStr::from("\t\n "), RStr::from("pl"), RStr::from("alloy"))
            .unwrap_err()
            .to_string();
        assert!(empty_err.contains("Tekst do syntezy jest pusty"));

        let key_err = plugin
            .synthesize(RStr::from("Cześć"), RStr::from("pl"), RStr::from("alloy"))
            .unwrap_err()
            .to_string();
        assert!(key_err.contains("Brak klucza API dla OpenAI TTS w konfiguracji"));
    }

    #[test]
    fn test_openai_tts_resolve_params_precedence_and_defaults() {
        let mut cfg = HttpTtsEngineConfig {
            openai_api_key: "  sk-trim  ".to_string(),
            openai_model: "   ".to_string(),
            openai_voice: "  ".to_string(),
            ..Default::default()
        };

        let defaulted =
            resolve_http_tts_params(HttpTtsProviderKind::OpenAi, &cfg, "default").unwrap();
        assert_eq!(defaulted.endpoint, "https://api.openai.com/v1/audio/speech");
        assert_eq!(defaulted.api_key.as_deref(), Some("sk-trim"));
        assert_eq!(defaulted.model, "tts-1");
        assert_eq!(defaulted.voice, "alloy");
        assert_eq!(defaulted.provider_label, "OpenAI TTS");

        cfg.openai_voice = "echo".to_string();
        cfg.openai_model = "tts-1-hd".to_string();
        let from_cfg = resolve_http_tts_params(HttpTtsProviderKind::OpenAi, &cfg, "   ").unwrap();
        assert_eq!(from_cfg.voice, "echo");
        assert_eq!(from_cfg.model, "tts-1-hd");

        let overridden =
            resolve_http_tts_params(HttpTtsProviderKind::OpenAi, &cfg, "  nova  ").unwrap();
        assert_eq!(overridden.voice, "nova");

        cfg.openai_api_key = "  ".to_string();
        let err = resolve_http_tts_params(HttpTtsProviderKind::OpenAi, &cfg, "nova").unwrap_err();
        assert_eq!(err.kind(), std::io::ErrorKind::NotFound);
    }

    #[test]
    fn test_openai_tts_payload_builder_and_speed_clamping() {
        let low = build_openai_tts_payload("tts-1", "hi", "alloy", 0.0);
        assert_eq!(low["model"].as_str(), Some("tts-1"));
        assert_eq!(low["input"].as_str(), Some("hi"));
        assert_eq!(low["voice"].as_str(), Some("alloy"));
        assert_eq!(low["response_format"].as_str(), Some("mp3"));
        assert_eq!(low["speed"].as_f64(), Some(0.25));

        let mid = build_openai_tts_payload("tts-1-hd", "hello", "nova", 1.25);
        assert_eq!(mid["speed"].as_f64(), Some(1.25));

        let high = build_openai_tts_payload("tts-1", "fast", "echo", 99.0);
        assert_eq!(high["speed"].as_f64(), Some(4.0));
    }
}
