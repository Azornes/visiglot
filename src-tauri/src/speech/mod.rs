pub mod native_plugin;
pub mod trait_def;

pub use native_plugin::NativePluginSpeech;
pub use trait_def::SpeechProvider;

use crate::config::SettingsManager;
use std::sync::Arc;

pub struct SpeechManager {
    settings_manager: Arc<SettingsManager>,
}

impl SpeechManager {
    pub fn new(settings_manager: Arc<SettingsManager>) -> Self {
        Self { settings_manager }
    }

    pub fn get_provider(&self, override_provider: Option<&str>) -> Result<Box<dyn SpeechProvider>, String> {
        let app_settings = self.settings_manager.get();
        let speech_cfg = &app_settings.speech;

        let provider_name = override_provider
            .filter(|p| !p.trim().is_empty())
            .unwrap_or(speech_cfg.active_provider.as_str());

        let plugin_id = match provider_name {
            "GroqWhisper" | "groq_whisper" => "groq_whisper",
            "OpenAIWhisper" | "openai_whisper" => "openai_whisper",
            "CustomWhisper" | "custom_whisper" => "custom_whisper",
            "EdgeSpeech" | "WebSpeech" | "chrome_speech" => "chrome_speech",
            other => other.strip_prefix("plugin:").unwrap_or(other),
        };

        let config_json = serde_json::json!({
            "language": &speech_cfg.language,
            "whistle_device": &speech_cfg.whisper_device,
            "groq_api_key": speech_cfg.groq_api_key,
            "openai_api_key": speech_cfg.openai_api_key,
            "custom_endpoint": speech_cfg.custom_endpoint,
            "custom_model": speech_cfg.custom_model,
            "cactus_dll_path": speech_cfg.whistle_dll_path,
            "whistle_model_path": speech_cfg.whistle_model_path,
            "whistle_models_dir": speech_cfg.whistle_models_dir,
            "fallback_openai_api_key": if !app_settings.llm.api_key.trim().is_empty() {
                &app_settings.llm.api_key
            } else {
                &app_settings.translation.openai_api_key
            },
            "fallback_openai_api_url": if !app_settings.llm.api_url.trim().is_empty() {
                &app_settings.llm.api_url
            } else {
                &app_settings.translation.openai_api_url
            },
        })
        .to_string();

        Ok(Box::new(NativePluginSpeech::new(plugin_id, config_json)))
    }

    pub async fn transcribe(
        &self,
        audio_bytes: &[u8],
        format: &str,
        lang: &str,
        provider_name: Option<&str>,
    ) -> Result<String, String> {
        let provider = self.get_provider(provider_name)?;
        provider.transcribe(audio_bytes, format, lang).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_speech_provider_plugin_initialization() {
        let provider = NativePluginSpeech::new("groq_whisper", "{}");
        assert_eq!(provider.name(), "groq_whisper");
    }
}
