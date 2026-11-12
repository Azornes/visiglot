use abi_stable::{
    export_root_module,
    prefix_type::PrefixTypeTrait,
    sabi_extern_fn,
    sabi_trait::TD_Opaque,
    std_types::{ROption, RStr},
};
use ocr_translator_sdk::*;

#[export_root_module]
pub fn get_library() -> PluginModule_Ref {
    PluginModule {
        plugin_name,
        create_ocr: default_create_ocr,
        create_translator: default_create_translator,
        create_speech: default_create_speech,
        create_text_hook: default_create_text_hook,
        create_tts,
    }
    .leak_into_prefix()
}

#[sabi_extern_fn]
pub fn plugin_name() -> RStr<'static> {
    RStr::from("openai_tts")
}

#[sabi_extern_fn]
pub fn create_tts() -> ROption<TtsEngineBox> {
    ROption::RSome(TtsEngineBox::from_value(
        GenericHttpTtsEngine::openai(),
        TD_Opaque,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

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
        assert!(plugin
            .synthesize(RStr::from("   "), RStr::from("en"), RStr::from("alloy"))
            .is_err());
        assert!(plugin
            .synthesize(RStr::from("Hello"), RStr::from("en"), RStr::from("alloy"))
            .is_err());
    }
}
