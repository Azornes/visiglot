pub mod chrome_speech;
pub mod native_plugin;
pub mod trait_def;
pub mod whisper_api;

pub use chrome_speech::ChromeSpeechService;
pub use native_plugin::NativePluginSpeech;
pub use trait_def::SpeechProvider;
pub use whisper_api::WhisperApiProvider;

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

        // 0. Sprawdź, czy to wtyczka natywna .dll (np. "plugin:groq_whisper" lub po nazwie/ID)
        let native_mgr = crate::plugins::get_native_plugin_manager();
        let native_id = if let Some(stripped) = provider_name.strip_prefix("plugin:") {
            Some(stripped)
        } else if native_mgr.has_speech(provider_name) {
            Some(provider_name)
        } else {
            match provider_name {
                "GroqWhisper" if native_mgr.has_speech("groq_whisper") => Some("groq_whisper"),
                "OpenAIWhisper" if native_mgr.has_speech("openai_whisper") => Some("openai_whisper"),
                "CustomWhisper" if native_mgr.has_speech("custom_whisper") => Some("custom_whisper"),
                _ => None,
            }
        };

        if let Some(id) = native_id {
            let config_json = serde_json::json!({
                "groq_api_key": speech_cfg.groq_api_key,
                "openai_api_key": speech_cfg.openai_api_key,
                "custom_endpoint": speech_cfg.custom_endpoint,
                "custom_model": speech_cfg.custom_model,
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

            return Ok(Box::new(NativePluginSpeech::new(id, config_json)));
        }

        match provider_name {
            "GroqWhisper" => {
                let key = if !speech_cfg.groq_api_key.trim().is_empty() {
                    speech_cfg.groq_api_key.clone()
                } else if !speech_cfg.openai_api_key.trim().is_empty() {
                    speech_cfg.openai_api_key.clone()
                } else {
                    return Err("Brak klucza API dla Groq Whisper. Skonfiguruj klucz Groq w Ustawieniach.".to_string());
                };
                Ok(Box::new(WhisperApiProvider::new_groq(key)))
            }
            "OpenAIWhisper" => {
                let key = if !speech_cfg.openai_api_key.trim().is_empty() {
                    speech_cfg.openai_api_key.clone()
                } else if !app_settings.llm.api_key.trim().is_empty() {
                    app_settings.llm.api_key.clone()
                } else if !app_settings.translation.openai_api_key.trim().is_empty() {
                    app_settings.translation.openai_api_key.clone()
                } else {
                    return Err("Brak klucza API dla OpenAI Whisper. Skonfiguruj klucz OpenAI w zakładce Modele LLM & AI lub w Ustawieniach Mowy.".to_string());
                };
                let base_url = if !app_settings.llm.api_url.trim().is_empty() {
                    Some(app_settings.llm.api_url.clone())
                } else if !app_settings.translation.openai_api_url.trim().is_empty() {
                    Some(app_settings.translation.openai_api_url.clone())
                } else {
                    None
                };
                Ok(Box::new(WhisperApiProvider::new_openai(key, base_url, None)))
            }
            "CustomWhisper" => {
                let key = if !speech_cfg.openai_api_key.trim().is_empty() {
                    Some(speech_cfg.openai_api_key.clone())
                } else if !speech_cfg.groq_api_key.trim().is_empty() {
                    Some(speech_cfg.groq_api_key.clone())
                } else {
                    None
                };
                Ok(Box::new(WhisperApiProvider::new_custom(
                    speech_cfg.custom_endpoint.clone(),
                    key,
                    Some(speech_cfg.custom_model.clone()),
                )))
            }
            "EdgeSpeech" | "WebSpeech" => Err(
                "Dostawca EdgeSpeech / WebSpeech działa bezpośrednio w oknie aplikacji przez przeglądarkowe SpeechRecognition API (on-device / web).".to_string(),
            ),
            other => Err(format!(
                "Nieznany dostawca Speech-to-Text: '{}'. Dostępne: GroqWhisper, EdgeSpeech, OpenAIWhisper, CustomWhisper, WebSpeech",
                other
            )),
        }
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
    fn test_whisper_provider_initialization() {
        let groq = WhisperApiProvider::new_groq("test_key".to_string());
        assert_eq!(groq.name(), "Groq Whisper");
        assert!(groq.is_available());
    }
}
