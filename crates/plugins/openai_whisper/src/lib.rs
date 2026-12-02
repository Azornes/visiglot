use ocr_translator_sdk::*;

export_visiglot_plugin!(name: "OpenAI Whisper STT", speech: GenericWhisperEngine::openai());

#[cfg(test)]
mod tests {
    use super::*;
    use abi_stable::std_types::{RSlice, RStr};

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
}
