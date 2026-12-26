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
}
