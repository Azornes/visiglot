use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use serde_json::json;

use crate::audio::decode_wav_to_s16le_mono;
use crate::config::AppSettings;
use crate::gemini_api::GeminiApiClient;

pub(crate) struct GeminiTtsConfig {
    pub api_url: String,
    pub api_key: String,
    pub model: String,
    pub voice: String,
}

pub(crate) fn resolve_gemini_tts_config(
    app_settings: &AppSettings,
    override_url: Option<&str>,
    override_key: Option<&str>,
    override_model: Option<&str>,
    override_voice: Option<&str>,
    allow_llm_gemini_key_fallback: bool,
) -> GeminiTtsConfig {
    let tts_cfg = &app_settings.tts;
    let first_non_empty = |primary: Option<&str>, fallback: &str| -> Option<String> {
        primary
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .or_else(|| {
                let f = fallback.trim();
                (!f.is_empty()).then(|| f.to_string())
            })
    };

    let api_url = first_non_empty(override_url, &tts_cfg.gemini_api_url)
        .unwrap_or_else(|| "https://generativelanguage.googleapis.com".to_string());

    let api_key = first_non_empty(override_key, &tts_cfg.gemini_api_key)
        .or_else(|| {
            if allow_llm_gemini_key_fallback
                && !app_settings.llm.api_key.trim().is_empty()
                && app_settings
                    .llm
                    .provider_preset
                    .to_ascii_lowercase()
                    .contains("gemini")
            {
                Some(app_settings.llm.api_key.trim().to_string())
            } else {
                None
            }
        })
        .unwrap_or_default();

    let model = first_non_empty(override_model, &tts_cfg.gemini_model)
        .unwrap_or_else(|| "gemini-2.5-flash-preview-tts".to_string())
        .trim_start_matches("models/")
        .to_string();

    let voice = override_voice
        .map(str::trim)
        .filter(|v| !v.is_empty() && *v != "default")
        .map(str::to_string)
        .or_else(|| {
            let v = tts_cfg.gemini_voice.trim();
            (!v.is_empty()).then(|| v.to_string())
        })
        .unwrap_or_else(|| "Kore".to_string());

    GeminiTtsConfig {
        api_url,
        api_key,
        model,
        voice,
    }
}

pub(crate) fn build_gemini_tts_payload(
    text: &str,
    voice: &str,
    language_code: Option<&str>,
    temperature: Option<f32>,
) -> serde_json::Value {
    let mut speech_config = json!({
        "voiceConfig": {
            "prebuiltVoiceConfig": { "voiceName": voice }
        }
    });
    if let Some(code) = language_code.map(str::trim).filter(|s| !s.is_empty()) {
        speech_config["languageCode"] = json!(code);
    }
    let mut generation_config = json!({
        "responseModalities": ["AUDIO"],
        "speechConfig": speech_config
    });
    if let Some(temp) = temperature.filter(|v| v.is_finite()) {
        generation_config["temperature"] = json!(temp);
    }
    json!({
        "contents": [{
            "role": "user",
            "parts": [{ "text": text }]
        }],
        "generationConfig": generation_config
    })
}

/// Shared Gemini TTS synthesis returning decoded PCM s16le bytes and sample rate.
pub(crate) async fn synthesize_gemini_tts_audio(
    api_url: &str,
    api_key: &str,
    model: &str,
    voice: &str,
    text: &str,
    language_code: Option<&str>,
    temperature: Option<f32>,
) -> Result<(Vec<u8>, u32), String> {
    let clean_url = if api_url.trim().is_empty() {
        "https://generativelanguage.googleapis.com".to_string()
    } else {
        api_url.trim().to_string()
    };
    let clean_key = api_key.trim().to_string();
    if clean_key.is_empty() && clean_url.contains("googleapis.com") {
        return Err("Missing Gemini TTS API key in TTS Settings.".to_string());
    }
    let clean_model = model.trim().trim_start_matches("models/");
    let payload = build_gemini_tts_payload(text, voice, language_code, temperature);
    let path = format!("v1beta/models/{clean_model}:generateContent");
    let data = GeminiApiClient::new(clean_url, clean_key)
        .post_json(
            &path,
            &payload,
            Duration::from_secs(120),
            "Gemini TTS API error",
        )
        .await
        .map_err(|e| e.to_string())?;
    let audio_b64 = data["candidates"][0]["content"]["parts"][0]["inlineData"]["data"]
        .as_str()
        .ok_or_else(|| "Unexpected Gemini TTS response: missing inlineData.data".to_string())?;
    let raw_bytes = STANDARD
        .decode(audio_b64)
        .map_err(|e| format!("Invalid Gemini base64 audio payload: {e}"))?;
    if raw_bytes.starts_with(b"RIFF") {
        decode_wav_to_s16le_mono(&raw_bytes)
    } else {
        Ok((raw_bytes, 24_000))
    }
}
