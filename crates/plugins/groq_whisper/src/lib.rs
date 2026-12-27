use ocr_translator_sdk::*;

export_visiglot_plugin!(name: "Groq Whisper STT", speech: GenericWhisperEngine::groq());

#[cfg(test)]
mod tests {
    use super::*;
    use abi_stable::std_types::{RSlice, RStr};

    #[test]
    fn test_groq_whisper_plugin_init() {
        let mut plugin = GenericWhisperEngine::groq();
        let cfg = r#"{"groq_api_key":"gsk-test","openai_api_key":"fallback-key"}"#;
        assert!(plugin.init(RStr::from(cfg)).is_ok());
        assert_eq!(plugin.config().groq_api_key, "gsk-test");
        assert_eq!(plugin.config().openai_api_key, "fallback-key");
    }

    #[test]
    fn test_groq_whisper_missing_key_error() {
        let plugin = GenericWhisperEngine::groq();
        let res = plugin.transcribe(RSlice::from_slice(&[]), RStr::from("wav"), RStr::from("en"));
        assert!(res.is_err());
        let err_msg = res.unwrap_err().to_string();
        assert!(err_msg.contains("Brak klucza API Groq w ustawieniach"));
    }

    #[test]
    fn test_groq_whisper_plugin_metadata_and_defaults() {
        assert_eq!(plugin_name().as_str(), "Groq Whisper STT");
        assert!(create_speech().is_some());
        let plugin = GenericWhisperEngine::groq();
        assert_eq!(plugin.kind(), WhisperProviderKind::Groq);
        assert!(plugin.config().groq_api_key.is_empty());
        assert!(plugin.config().openai_api_key.is_empty());
        assert!(plugin.config().fallback_openai_api_key.is_empty());
    }

    #[test]
    fn test_groq_whisper_blank_keys_and_fallback_ignored() {
        let mut plugin = GenericWhisperEngine::groq();
        let cfg = r#"{"groq_api_key":"   ","openai_api_key":"\n\t","fallback_openai_api_key":"sk-ignored"}"#;
        assert!(plugin.init(RStr::from(cfg)).is_ok());
        let err = plugin
            .transcribe(
                RSlice::from_slice(b"WAV"),
                RStr::from("wav"),
                RStr::from("pl"),
            )
            .unwrap_err()
            .to_string();
        assert!(err.contains("Brak klucza API Groq w ustawieniach"));
    }

    #[test]
    fn test_groq_whisper_init_empty_and_invalid_json_preserves_config() {
        let mut plugin = GenericWhisperEngine::groq();
        assert!(
            plugin
                .init(RStr::from(r#"{"groq_api_key":"gsk-keep"}"#))
                .is_ok()
        );
        assert!(plugin.init(RStr::from("")).is_ok());
        assert!(plugin.init(RStr::from("not-json")).is_ok());
        assert_eq!(plugin.config().groq_api_key, "gsk-keep");
        assert!(plugin.config().openai_api_key.is_empty());
    }

    #[test]
    fn test_groq_whisper_language_and_mime_helpers() {
        assert_eq!(to_whisper_lang(""), None);
        assert_eq!(to_whisper_lang("   "), None);
        assert_eq!(to_whisper_lang("AUTO"), None);
        assert_eq!(to_whisper_lang("  PL  "), Some("pl"));
        assert_eq!(to_whisper_lang("pol"), Some("pl"));
        assert_eq!(to_whisper_lang("eng"), Some("en"));
        assert_eq!(to_whisper_lang("ger"), Some("de"));
        assert_eq!(to_whisper_lang("fra"), Some("fr"));
        assert_eq!(to_whisper_lang("spa"), Some("es"));
        assert_eq!(to_whisper_lang("ita"), Some("it"));
        assert_eq!(to_whisper_lang("jpn"), Some("ja"));
        assert_eq!(to_whisper_lang("zh-tw"), Some("zh"));
        assert_eq!(to_whisper_lang("kor"), Some("ko"));
        assert_eq!(to_whisper_lang("rus"), Some("ru"));
        assert_eq!(to_whisper_lang("ukr"), Some("uk"));
        assert_eq!(to_whisper_lang("ces"), Some("cs"));
        assert_eq!(to_whisper_lang("slk"), Some("sk"));
        assert_eq!(to_whisper_lang("pt"), Some("pt"));
        assert_eq!(to_whisper_lang("nl"), Some("nl"));
        assert_eq!(to_whisper_lang("tr"), Some("tr"));
        assert_eq!(to_whisper_lang("sv"), Some("sv"));
        assert_eq!(to_whisper_lang("ar"), Some("ar"));
        assert_eq!(to_whisper_lang("hi"), Some("hi"));
        assert_eq!(to_whisper_lang("xx"), None);

        assert_eq!(audio_mime_type("WAV"), "audio/wav");
        assert_eq!(audio_mime_type(" mp3 "), "audio/mpeg");
        assert_eq!(audio_mime_type("ogg"), "audio/ogg");
        assert_eq!(audio_mime_type("webm"), "audio/webm");
        assert_eq!(audio_mime_type("m4a"), "audio/mp4");
        assert_eq!(audio_mime_type("flac"), "application/octet-stream");
    }
}
