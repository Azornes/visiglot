pub mod chrome_speech;
pub mod trait_def;
pub mod whisper_api;

pub use chrome_speech::ChromeSpeechService;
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
                } else if !app_settings.translation.openai_api_key.trim().is_empty() {
                    app_settings.translation.openai_api_key.clone()
                } else {
                    return Err("Brak klucza API dla OpenAI Whisper. Skonfiguruj klucz OpenAI w Ustawieniach.".to_string());
                };
                let base_url = if !app_settings.translation.openai_api_url.trim().is_empty() {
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

        let openai = WhisperApiProvider::new_openai(
            "test_key".to_string(),
            Some("https://api.openai.com/v1".to_string()),
            Some("whisper-1".to_string()),
        );
        assert_eq!(openai.name(), "OpenAI Whisper");
        assert!(openai.is_available());
    }
}
