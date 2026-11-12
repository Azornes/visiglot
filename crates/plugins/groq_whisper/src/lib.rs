use abi_stable::{
    export_root_module,
    prefix_type::PrefixTypeTrait,
    sabi_extern_fn,
    sabi_trait::TD_Opaque,
    std_types::{ROption, RSome, RStr},
};
use ocr_translator_sdk::*;

#[export_root_module]
pub fn get_library() -> PluginModule_Ref {
    PluginModule {
        plugin_name,
        create_ocr: default_create_ocr,
        create_translator: default_create_translator,
        create_speech,
        create_text_hook: default_create_text_hook,
        create_tts: default_create_tts,
    }
    .leak_into_prefix()
}

#[sabi_extern_fn]
pub fn plugin_name() -> RStr<'static> {
    RStr::from("Groq Whisper STT")
}

#[sabi_extern_fn]
pub fn create_speech() -> ROption<SpeechEngineBox> {
    RSome(SpeechEngine_TO::from_value(GenericWhisperEngine::groq(), TD_Opaque))
}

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
