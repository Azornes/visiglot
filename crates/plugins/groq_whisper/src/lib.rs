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
}
