use crate::plugins::get_native_plugin_manager;
use crate::speech::trait_def::SpeechProvider;
use abi_stable::std_types::{RResult, RSlice, RStr};
use std::future::Future;
use std::pin::Pin;

pub struct NativePluginSpeech {
    plugin_id: String,
    config_json: String,
}

impl NativePluginSpeech {
    pub fn new(plugin_id: impl Into<String>, config_json: impl Into<String>) -> Self {
        Self {
            plugin_id: plugin_id.into(),
            config_json: config_json.into(),
        }
    }
}

impl SpeechProvider for NativePluginSpeech {
    fn name(&self) -> &str {
        &self.plugin_id
    }

    fn is_available(&self) -> bool {
        get_native_plugin_manager().has_speech(&self.plugin_id)
    }

    fn transcribe<'a>(
        &'a self,
        audio_bytes: &'a [u8],
        format: &'a str,
        lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<String, String>> + Send + 'a>> {
        let plugin_id = self.plugin_id.clone();
        let config_json = self.config_json.clone();
        let audio_vec = audio_bytes.to_vec();
        let format_owned = format.to_string();
        let lang_owned = lang.to_string();

        Box::pin(async move {
            tokio::task::spawn_blocking(move || {
                let mgr = get_native_plugin_manager();
                let mut engine = mgr
                    .create_speech(&plugin_id)
                    .ok_or_else(|| format!("Nie znaleziono wtyczki Speech-to-Text '{}'", plugin_id))?;

                // Inicjalizacja konfiguracją JSON
                let _ = engine.init(RStr::from(config_json.as_str()));

                // Wywołanie transkrypcji przez abi_stable
                match engine.transcribe(
                    RSlice::from_slice(&audio_vec),
                    RStr::from(format_owned.as_str()),
                    RStr::from(lang_owned.as_str()),
                ) {
                    RResult::ROk(result) => Ok(result.into_string()),
                    RResult::RErr(err) => Err(err.to_string()),
                }
            })
            .await
            .map_err(|e| format!("Błąd zadania wtyczki speech: {}", e))?
        })
    }
}
