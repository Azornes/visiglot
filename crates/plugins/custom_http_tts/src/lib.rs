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
    RStr::from("custom_http_tts")
}

#[sabi_extern_fn]
pub fn create_tts() -> ROption<TtsEngineBox> {
    ROption::RSome(TtsEngineBox::from_value(
        GenericHttpTtsEngine::custom(),
        TD_Opaque,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::{engine::general_purpose::STANDARD, Engine};

    #[test]
    fn test_custom_http_tts_plugin_init() {
        let mut plugin = GenericHttpTtsEngine::custom();
        let cfg = r#"{"custom_endpoint":"http://localhost:8880/v1/audio/speech","custom_model":"kokoro","speed":1.0}"#;
        assert!(plugin.init(RStr::from(cfg)).is_ok());
        assert_eq!(plugin.config().custom_endpoint, "http://localhost:8880/v1/audio/speech");
        assert_eq!(plugin.config().custom_model, "kokoro");
        assert_eq!(plugin.config().speed, 1.0);
    }

    #[test]
    fn test_custom_http_tts_empty_text_and_mock_server() {
        use std::io::{Read, Write};
        use std::net::TcpListener;

        let plugin = GenericHttpTtsEngine::custom();
        assert!(plugin
            .synthesize(RStr::from("   "), RStr::from("en"), RStr::from(""))
            .is_err());

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let handle = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut buf = [0u8; 1024];
            let _ = stream.read(&mut buf).unwrap();
            let body = b"fake-mp3-bytes";
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n",
                body.len()
            );
            stream.write_all(resp.as_bytes()).unwrap();
            stream.write_all(body).unwrap();
        });

        let mut plugin = GenericHttpTtsEngine::custom();
        let cfg = format!(r#"{{"custom_endpoint":"http://{}/speech"}}"#, addr);
        plugin.init(RStr::from(cfg.as_str())).unwrap();

        let res = plugin
            .synthesize(RStr::from("Hello world"), RStr::from("en"), RStr::from("alloy"))
            .unwrap();
        let audio_res: TtsAudioResponse = serde_json::from_str(res.as_str()).unwrap();
        assert_eq!(audio_res.format, "mp3");
        assert_eq!(audio_res.sample_rate, 24000);
        let decoded = STANDARD.decode(&audio_res.audio_base64).unwrap();
        assert_eq!(decoded, b"fake-mp3-bytes");

        handle.join().unwrap();
    }
}
