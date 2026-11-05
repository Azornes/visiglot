use super::trait_def::SpeechProvider;
use reqwest::multipart::{Form, Part};
use reqwest::Client;
use serde_json::Value;
use std::future::Future;
use std::pin::Pin;

pub struct WhisperApiProvider {
    pub client: Client,
    pub endpoint_url: String,
    pub api_key: Option<String>,
    pub model: String,
    pub provider_name: String,
}

impl WhisperApiProvider {
    pub fn new(
        endpoint_url: String,
        api_key: Option<String>,
        model: String,
        provider_name: String,
    ) -> Self {
        Self {
            client: Client::new(),
            endpoint_url,
            api_key: api_key.filter(|k| !k.trim().is_empty()),
            model,
            provider_name,
        }
    }

    pub fn new_groq(api_key: String) -> Self {
        Self::new(
            "https://api.groq.com/openai/v1/audio/transcriptions".to_string(),
            Some(api_key),
            "whisper-large-v3-turbo".to_string(),
            "Groq Whisper".to_string(),
        )
    }

    pub fn new_openai(
        api_key: String,
        custom_base_url: Option<String>,
        model: Option<String>,
    ) -> Self {
        let base_url = custom_base_url
            .filter(|u| !u.trim().is_empty())
            .unwrap_or_else(|| "https://api.openai.com/v1".to_string());

        let endpoint = if base_url.ends_with("/audio/transcriptions") {
            base_url
        } else {
            format!("{}/audio/transcriptions", base_url.trim_end_matches('/'))
        };

        Self::new(
            endpoint,
            Some(api_key),
            model.filter(|m| !m.trim().is_empty()).unwrap_or_else(|| "whisper-1".to_string()),
            "OpenAI Whisper".to_string(),
        )
    }

    pub fn new_custom(
        endpoint_url: String,
        api_key: Option<String>,
        model: Option<String>,
    ) -> Self {
        let endpoint = if endpoint_url.trim().is_empty() {
            "https://api.groq.com/openai/v1/audio/transcriptions".to_string()
        } else {
            endpoint_url
        };

        Self::new(
            endpoint,
            api_key,
            model.filter(|m| !m.trim().is_empty()).unwrap_or_else(|| "whisper-large-v3-turbo".to_string()),
            "Custom Whisper".to_string(),
        )
    }
}

impl SpeechProvider for WhisperApiProvider {
    fn name(&self) -> &str {
        &self.provider_name
    }

    fn is_available(&self) -> bool {
        if self.endpoint_url.contains("localhost") || self.endpoint_url.contains("127.0.0.1") {
            true
        } else {
            self.api_key.as_ref().map(|k| !k.trim().is_empty()).unwrap_or(false)
        }
    }

    fn transcribe<'a>(
        &'a self,
        audio_bytes: &'a [u8],
        format: &'a str,
        lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<String, String>> + Send + 'a>> {
        Box::pin(async move {
            let mime_type = match format.to_lowercase().as_str() {
                "wav" => "audio/wav",
                "mp3" => "audio/mpeg",
                "ogg" => "audio/ogg",
                "webm" => "audio/webm",
                "m4a" => "audio/mp4",
                _ => "application/octet-stream",
            };

            let filename = format!("audio.{}", format);
            let part = Part::bytes(audio_bytes.to_vec())
                .file_name(filename)
                .mime_str(mime_type)
                .map_err(|e| format!("Błąd przygotowania danych audio: {}", e))?;

            let mut form = Form::new()
                .part("file", part)
                .text("model", self.model.clone())
                .text("response_format", "json");

            if let Some(w_lang) = crate::translation::languages::to_whisper_code(lang) {
                form = form.text("language", w_lang.to_string());
            }

            let mut req = self.client.post(&self.endpoint_url).multipart(form);
            if let Some(key) = &self.api_key {
                if !key.trim().is_empty() {
                    req = req.bearer_auth(key.trim());
                }
            }

            let res = req
                .send()
                .await
                .map_err(|e| format!("Błąd sieci Speech API ({}): {}", self.name(), e))?;

            if !res.status().is_success() {
                let status = res.status();
                let err_body = res.text().await.unwrap_or_default();
                return Err(format!("Speech API zwróciło błąd {}: {}", status, err_body));
            }

            let json: Value = res
                .json()
                .await
                .map_err(|e| format!("Błąd parsowania odpowiedzi JSON: {}", e))?;

            if let Some(text) = json.get("text").and_then(|t| t.as_str()) {
                Ok(text.trim().to_string())
            } else {
                Err("Brak pola 'text' w odpowiedzi API transkrypcji".to_string())
            }
        })
    }
}
