use ocr_translator_sdk::*;

export_visiglot_plugin!(name: "Custom Whisper STT", speech: GenericWhisperEngine::custom());

#[cfg(test)]
mod tests {
    use super::*;
    use abi_stable::std_types::RStr;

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
}
