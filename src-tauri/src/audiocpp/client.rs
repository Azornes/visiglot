use std::{io::Cursor, path::Path, time::Duration};

use reqwest::multipart::{Form, Part};
use serde::Deserialize;
use serde_json::json;

use crate::{
    audio::decode_wav_to_s16le_mono,
    runtime_models::{ForcedAlignItem, ForcedAlignResult},
    speech::transcribe_worker::{decode_wav_to_mono_at_rate, encode_16khz_mono_wav},
};

/// Normalizes WAV uploads to 16 kHz mono PCM16 so `audio.cpp` ASR/align models (notably
/// CrisperWhisper, which rejects non-16 kHz audio when built without SOXR) succeed reliably
/// for any microphone/dubbing sample rate.
pub(crate) fn normalize_wav_to_16khz_mono_pcm16(raw_bytes: Vec<u8>) -> Vec<u8> {
    let Ok(reader) = hound::WavReader::new(Cursor::new(&raw_bytes)) else {
        return raw_bytes;
    };
    let spec = reader.spec();
    if spec.sample_rate == 16_000
        && spec.channels == 1
        && spec.bits_per_sample == 16
        && spec.sample_format == hound::SampleFormat::Int
    {
        return raw_bytes;
    }

    match decode_wav_to_mono_at_rate(&raw_bytes, 16_000).and_then(|pcm| encode_16khz_mono_wav(&pcm))
    {
        Ok(normalized) => normalized,
        Err(err) => {
            log::warn!("Could not resample WAV to 16 kHz mono for audio.cpp: {err}");
            raw_bytes
        }
    }
}

pub struct AudioCppClient {
    client: reqwest::Client,
    port: u16,
}

#[derive(Debug, Clone, Default)]
pub struct AudioCppSpeechOptions<'a> {
    pub voice: Option<&'a str>,
    pub voice_ref: Option<&'a str>,
    pub reference_text: Option<&'a str>,
    pub temperature: Option<f32>,
    pub top_p: Option<f32>,
    pub top_k: Option<u32>,
    pub seed: Option<u64>,
    pub language: Option<&'a str>,
    pub num_steps: Option<u32>,
    pub guidance_scale: Option<f32>,
    pub speaker_scale: Option<f32>,
    pub cfg_value: Option<f32>,
    pub inference_timesteps: Option<u32>,
    pub lora_path: Option<&'a str>,
    pub lora_scale: Option<f32>,
}

pub(crate) fn lora_option_prefix(model_id: &str) -> &'static str {
    let lower = model_id.to_ascii_lowercase();
    if lower.contains("qwen3_asr") || lower.contains("qwen3-asr") {
        "qwen3_asr"
    } else if lower.contains("qwen3") {
        "qwen3_tts"
    } else if lower.contains("voxcpm1") || lower.contains("voxcpm-1") {
        "voxcpm1"
    } else if lower.contains("drama-3") || lower.contains("drama3") || lower.contains("fish_drama3") {
        "fish_drama3"
    } else if lower.contains("fish") || lower.contains("s2-pro") || lower.contains("s2_pro") {
        "fish_audio"
    } else if lower.contains("cosyvoice") {
        "cosyvoice3"
    } else if lower.contains("f5_tts") || lower.contains("f5-tts") || lower.contains("f5") || lower.contains("habibi") {
        "f5_tts"
    } else if lower.contains("outetts") {
        "outetts"
    } else if lower.contains("vibevoice") {
        "vibevoice"
    } else if lower.contains("irodori") {
        "irodori_tts_v5"
    } else if lower.contains("flamingo") {
        "audio_flamingo"
    } else if lower.contains("ace_step") || lower.contains("ace-step") {
        "ace_step"
    } else if lower.contains("ace_music") || lower.contains("ace-music") {
        "ace_music"
    } else if lower.contains("yue2") || lower.contains("yue-2") {
        "yue2"
    } else {
        "voxcpm2"
    }
}

/// Normalizes synthesis prompt text for `audio.cpp` model families with strict formatting rules.
/// Notably, `audio.cpp` VibeVoice rejects prompts lacking a `Speaker N:` prefix.
pub(crate) fn normalize_audiocpp_speech_input(model_id: &str, text: &str) -> String {
    if lora_option_prefix(model_id) != "vibevoice" {
        return text.to_string();
    }
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    let has_speaker_line = trimmed.lines().any(|line| {
        let lower = line.trim_start().to_ascii_lowercase();
        if let Some(rest) = lower.strip_prefix("speaker ") {
            if let Some((digits, _)) = rest.split_once(':') {
                return !digits.is_empty() && digits.chars().all(|c| c.is_ascii_digit());
            }
        }
        false
    });
    if has_speaker_line {
        text.to_string()
    } else {
        format!("Speaker 1: {trimmed}")
    }
}

pub(crate) fn build_speech_payload(
    model_id: &str,
    text: &str,
    options: &AudioCppSpeechOptions<'_>,
) -> serde_json::Value {
    let normalized_input = normalize_audiocpp_speech_input(model_id, text);
    let mut payload = json!({
        "model": model_id,
        "input": normalized_input,
        "response_format": "wav"
    });

    if let Some(voice_name) = options.voice.map(str::trim).filter(|s| !s.is_empty()) {
        payload["voice"] = json!(voice_name);
    }

    if let Some(voice_ref) = options.voice_ref.map(str::trim).filter(|s| !s.is_empty()) {
        payload["voice_ref"] = json!(voice_ref);
    }

    if let Some(reference_text) = options
        .reference_text
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        payload["reference_text"] = json!(reference_text);
    }

    if let Some(temperature) = options.temperature {
        payload["temperature"] = json!(temperature);
    }
    if let Some(top_p) = options.top_p {
        payload["top_p"] = json!(top_p);
    }
    if let Some(top_k) = options.top_k {
        payload["top_k"] = json!(top_k);
    }
    if let Some(seed) = options.seed {
        payload["seed"] = json!(seed.to_string());
    }

    let mut extra_options = serde_json::Map::new();
    if let Some(language) = options.language.map(str::trim).filter(|s| !s.is_empty()) {
        extra_options.insert("language".to_string(), json!(language));
    }
    if let Some(num_steps) = options.num_steps {
        extra_options.insert("num_steps".to_string(), json!(num_steps));
    }
    if let Some(guidance_scale) = options.guidance_scale {
        extra_options.insert("guidance_scale".to_string(), json!(guidance_scale));
    }
    if let Some(speaker_scale) = options.speaker_scale {
        extra_options.insert("speaker_scale".to_string(), json!(speaker_scale));
    }
    if let Some(cfg_value) = options.cfg_value {
        extra_options.insert("cfg_value".to_string(), json!(cfg_value));
    }
    if let Some(inference_timesteps) = options.inference_timesteps {
        extra_options.insert(
            "inference_timesteps".to_string(),
            json!(inference_timesteps),
        );
    }
    if !extra_options.is_empty() {
        payload["options"] = serde_json::Value::Object(extra_options);
    }

    if let Some(lora_path) = options.lora_path.map(str::trim).filter(|s| !s.is_empty()) {
        let prefix = lora_option_prefix(model_id);
        let (path_key, scale_key) = if prefix == "yue2" {
            (format!("{prefix}.ar_lora"), format!("{prefix}.ar_lora_scale"))
        } else {
            (format!("{prefix}.lora"), format!("{prefix}.lora_scale"))
        };
        let mut session_options = serde_json::Map::new();
        session_options.insert(path_key, json!(lora_path));
        if let Some(scale) = options.lora_scale.filter(|v| v.is_finite() && *v > 0.0) {
            session_options.insert(scale_key, json!(scale));
        }
        payload["session_options"] = serde_json::Value::Object(session_options);
    }

    payload
}

#[derive(Debug, Deserialize)]
struct DiarizedSegment {
    #[serde(default)]
    speaker: Option<String>,
    #[serde(default)]
    text: String,
}

#[derive(Debug, Deserialize)]
struct TranscriptionResponse {
    #[serde(default)]
    text: String,
    #[serde(default)]
    segments: Vec<DiarizedSegment>,
}

fn format_transcription_with_speakers(resp: TranscriptionResponse) -> String {
    let has_speakers = resp
        .segments
        .iter()
        .any(|s| s.speaker.as_deref().is_some_and(|sp| !sp.trim().is_empty()));
    if !has_speakers {
        return resp.text;
    }
    let lines: Vec<String> = resp
        .segments
        .into_iter()
        .filter_map(|seg| {
            let text = seg.text.trim();
            if text.is_empty() {
                return None;
            }
            if let Some(sp) = seg
                .speaker
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                Some(format!("[{sp}] {text}"))
            } else {
                Some(text.to_string())
            }
        })
        .collect();
    if lines.is_empty() {
        resp.text
    } else {
        lines.join("\n")
    }
}

#[derive(Debug, Deserialize)]
struct WordAlignment {
    #[serde(default)]
    word: String,
    #[serde(default)]
    start: f32,
    #[serde(default)]
    end: f32,
}

#[derive(Debug, Deserialize)]
struct AlignmentResponse {
    #[serde(default)]
    #[allow(dead_code)]
    text: String,
    #[serde(default)]
    words: Vec<WordAlignment>,
}

#[derive(Debug, Clone)]
pub struct NamedAudioOutput {
    pub name: String,
    pub wav_bytes: Vec<u8>,
}

/// Parses `GET /v1/models` JSON payloads (`{"data":[...]}`, `{"models":[...]}`, or `[...]`)
/// and returns the `"loaded"` boolean for the requested `model_id` when present.
pub(crate) fn parse_models_loaded_flag(json_body: &str, model_id: &str) -> Option<bool> {
    let parsed: serde_json::Value = serde_json::from_str(json_body).ok()?;
    let list = parsed
        .as_array()
        .or_else(|| parsed.get("data").and_then(|v| v.as_array()))
        .or_else(|| parsed.get("models").and_then(|v| v.as_array()))?;
    let needle = model_id.trim();
    for item in list {
        let id = item.get("id").and_then(|v| v.as_str()).map(str::trim)?;
        if id.eq_ignore_ascii_case(needle) {
            return item.get("loaded").and_then(|v| v.as_bool());
        }
    }
    None
}

pub(crate) fn build_audio_task_payload(model_id: &str, wav_bytes: &[u8]) -> serde_json::Value {
    use base64::{Engine as _, engine::general_purpose};
    json!({
        "model": model_id,
        "request": {
            "audio_base64": general_purpose::STANDARD.encode(wav_bytes)
        }
    })
}

pub(crate) fn decode_single_audio_task_response(
    content_type: &str,
    bytes: &[u8],
    op_label: &str,
) -> Result<Vec<u8>, String> {
    if content_type.contains("application/json") || bytes.starts_with(b"{") {
        let parsed: serde_json::Value = serde_json::from_slice(bytes)
            .map_err(|e| format!("Invalid JSON response from audio.cpp {op_label}: {e}"))?;
        let b64 = parsed
            .get("audio")
            .or_else(|| parsed.get("audio_base64"))
            .or_else(|| parsed.get("data"))
            .and_then(|v| v.as_str())
            .ok_or_else(|| format!("audio.cpp {op_label} JSON response missing audio bytes"))?;
        let clean = b64
            .trim()
            .strip_prefix("data:audio/wav;base64,")
            .unwrap_or(b64.trim());
        use base64::{Engine as _, engine::general_purpose};
        return general_purpose::STANDARD
            .decode(clean)
            .map_err(|e| format!("Invalid base64 audio from audio.cpp {op_label}: {e}"));
    }
    Ok(bytes.to_vec())
}

pub(crate) fn decode_named_audio_outputs_response(
    bytes: &[u8],
    op_label: &str,
) -> Result<Vec<NamedAudioOutput>, String> {
    use base64::{Engine as _, engine::general_purpose};
    let parsed: serde_json::Value = serde_json::from_slice(bytes)
        .map_err(|e| format!("Invalid JSON response from audio.cpp {op_label}: {e}"))?;
    let arr = parsed
        .get("named_audio_outputs")
        .and_then(|v| v.as_array())
        .ok_or_else(|| format!("audio.cpp {op_label} response missing named_audio_outputs"))?;
    let mut outputs = Vec::with_capacity(arr.len());
    for (idx, item) in arr.iter().enumerate() {
        let raw_b64 = item
            .get("audio")
            .or_else(|| item.get("audio_base64"))
            .or_else(|| item.get("data"))
            .and_then(|v| v.as_str())
            .ok_or_else(|| format!("audio.cpp {op_label} stem #{idx} missing audio data"))?;
        let clean = raw_b64
            .trim()
            .strip_prefix("data:audio/wav;base64,")
            .unwrap_or(raw_b64.trim());
        let wav_bytes = general_purpose::STANDARD
            .decode(clean)
            .map_err(|e| format!("Invalid base64 stem #{idx} from audio.cpp {op_label}: {e}"))?;
        let name = item
            .get("name")
            .or_else(|| item.get("id"))
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned)
            .unwrap_or_else(|| format!("speaker_{}", idx + 1));
        outputs.push(NamedAudioOutput { name, wav_bytes });
    }
    if outputs.is_empty() {
        return Err(format!("audio.cpp {op_label} returned no separated stems"));
    }
    Ok(outputs)
}

impl AudioCppClient {
    pub fn new(port: u16) -> Self {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(300))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self { client, port }
    }

    pub fn base_url(&self) -> String {
        format!("http://127.0.0.1:{}", self.port)
    }

    /// Checks `GET /v1/models` with a short local timeout to determine whether `model_id`
    /// is already resident in memory (`Some(true)`), lazy-unloaded (`Some(false)`), or unknown (`None`).
    pub async fn is_model_loaded(&self, model_id: &str) -> Option<bool> {
        let url = format!("{}/v1/models", self.base_url());
        let resp = self
            .client
            .get(&url)
            .timeout(Duration::from_millis(600))
            .send()
            .await
            .ok()?;
        if !resp.status().is_success() {
            return None;
        }
        let body = resp.text().await.ok()?;
        parse_models_loaded_flag(&body, model_id)
    }

    pub async fn synthesize(
        &self,
        model_id: &str,
        text: &str,
        options: &AudioCppSpeechOptions<'_>,
    ) -> Result<(Vec<u8>, u32), String> {
        let url = format!("{}/v1/audio/speech", self.base_url());
        let payload = build_speech_payload(model_id, text, options);

        let resp = self
            .client
            .post(&url)
            .json(&payload)
            .send()
            .await
            .map_err(|e| format!("Failed to send speech synthesis request: {e}"))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp
                .text()
                .await
                .unwrap_or_else(|_| "Unknown error".to_string());
            return Err(format!("audio.cpp synthesis failed ({status}): {body}"));
        }

        let wav_bytes = resp
            .bytes()
            .await
            .map_err(|e| format!("Failed to read synthesized audio response: {e}"))?;

        decode_wav_to_s16le_mono(&wav_bytes)
            .map_err(|e| format!("Failed to parse WAV audio returned by audio.cpp: {e}"))
    }

    async fn post_audio_multipart<T: serde::de::DeserializeOwned>(
        &self,
        endpoint_path: &str,
        audio_path: &Path,
        model_id: &str,
        language: Option<&str>,
        extra_fields: &[(&str, &str)],
        op_label: &str,
    ) -> Result<T, String> {
        let url = format!("{}{}", self.base_url(), endpoint_path);
        let raw_bytes = tokio::fs::read(audio_path)
            .await
            .map_err(|e| format!("Failed to read audio file for {op_label}: {e}"))?;
        let file_bytes = normalize_wav_to_16khz_mono_pcm16(raw_bytes);

        let file_name = audio_path
            .file_name()
            .and_then(|f| f.to_str())
            .unwrap_or("audio.wav")
            .to_string();

        let part = Part::bytes(file_bytes)
            .file_name(file_name)
            .mime_str("audio/wav")
            .map_err(|e| e.to_string())?;

        let mut form = Form::new()
            .part("file", part)
            .text("model", model_id.to_string());

        for (key, value) in extra_fields {
            form = form.text((*key).to_string(), (*value).to_string());
        }

        if let Some(lang) = language.filter(|l| !l.trim().is_empty()) {
            form = form.text("language", lang.to_string());
        }

        let resp = self
            .client
            .post(&url)
            .multipart(form)
            .send()
            .await
            .map_err(|e| format!("Failed to send {op_label} request: {e}"))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp
                .text()
                .await
                .unwrap_or_else(|_| "Unknown error".to_string());
            return Err(format!("audio.cpp {op_label} failed ({status}): {body}"));
        }

        resp.json::<T>()
            .await
            .map_err(|e| format!("Failed to decode {op_label} response: {e}"))
    }

    pub async fn transcribe(
        &self,
        audio_path: &Path,
        model_id: &str,
        language: Option<&str>,
        transcription_mode: Option<&str>,
    ) -> Result<String, String> {
        let mut extra = Vec::new();
        if let Some(mode) = transcription_mode.filter(|m| !m.trim().is_empty()) {
            extra.push(("transcription_mode", mode));
        }
        let data: TranscriptionResponse = self
            .post_audio_multipart(
                "/v1/audio/transcriptions",
                audio_path,
                model_id,
                language,
                &extra,
                "transcription",
            )
            .await?;
        Ok(format_transcription_with_speakers(data))
    }

    pub async fn generate_audio(
        &self,
        model_id: &str,
        prompt: &str,
        duration_seconds: f32,
        num_inference_steps: Option<u32>,
        guidance_scale: Option<f32>,
    ) -> Result<Vec<u8>, String> {
        let url = format!("{}/v1/tasks/run", self.base_url());
        let dur = if duration_seconds.is_finite() {
            duration_seconds.clamp(1.0, 30.0)
        } else {
            5.0
        };
        let mut options = serde_json::Map::new();
        options.insert("duration_seconds".to_string(), json!(dur));
        if let Some(steps) = num_inference_steps {
            options.insert(
                "num_inference_steps".to_string(),
                json!(steps.clamp(1, 100)),
            );
        }
        if let Some(cfg) = guidance_scale {
            options.insert("guidance_scale".to_string(), json!(cfg.clamp(0.1, 20.0)));
        }

        let payload = json!({
            "task": "gen",
            "model": model_id,
            "text": prompt,
            "duration_seconds": dur,
            "response_format": "wav",
            "options": options
        });

        let resp = self
            .client
            .post(&url)
            .json(&payload)
            .send()
            .await
            .map_err(|e| format!("Failed to send audio generation request: {e}"))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp
                .text()
                .await
                .unwrap_or_else(|_| "Unknown error".to_string());
            return Err(format!("audio.cpp generation failed ({status}): {body}"));
        }

        let content_type = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_ascii_lowercase();
        let bytes = resp
            .bytes()
            .await
            .map_err(|e| format!("Failed to read generated audio response: {e}"))?;

        decode_single_audio_task_response(&content_type, &bytes, "generation")
    }

    pub async fn enhance_audio(&self, model_id: &str, wav_bytes: &[u8]) -> Result<Vec<u8>, String> {
        let url = format!("{}/v1/tasks/run", self.base_url());
        let payload = build_audio_task_payload(model_id, wav_bytes);
        let resp = self
            .client
            .post(&url)
            .json(&payload)
            .send()
            .await
            .map_err(|e| format!("Failed to send audio enhancement request: {e}"))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp
                .text()
                .await
                .unwrap_or_else(|_| "Unknown error".to_string());
            return Err(format!("audio.cpp enhancement failed ({status}): {body}"));
        }

        let content_type = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_ascii_lowercase();
        let bytes = resp
            .bytes()
            .await
            .map_err(|e| format!("Failed to read enhanced audio response: {e}"))?;

        decode_single_audio_task_response(&content_type, &bytes, "enhancement")
    }

    pub async fn separate_audio(
        &self,
        model_id: &str,
        wav_bytes: &[u8],
    ) -> Result<Vec<NamedAudioOutput>, String> {
        let url = format!("{}/v1/tasks/run", self.base_url());
        let payload = build_audio_task_payload(model_id, wav_bytes);
        let resp = self
            .client
            .post(&url)
            .json(&payload)
            .send()
            .await
            .map_err(|e| format!("Failed to send audio separation request: {e}"))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp
                .text()
                .await
                .unwrap_or_else(|_| "Unknown error".to_string());
            return Err(format!("audio.cpp separation failed ({status}): {body}"));
        }

        let bytes = resp
            .bytes()
            .await
            .map_err(|e| format!("Failed to read separation response: {e}"))?;

        decode_named_audio_outputs_response(&bytes, "separation")
    }

    pub async fn align(
        &self,
        audio_path: &Path,
        text: &str,
        model_id: &str,
        language: Option<&str>,
    ) -> Result<ForcedAlignResult, String> {
        let data: AlignmentResponse = self
            .post_audio_multipart(
                "/v1/audio/alignments",
                audio_path,
                model_id,
                language,
                &[("text", text)],
                "alignment",
            )
            .await?;

        let items = data
            .words
            .into_iter()
            .map(|w| ForcedAlignItem {
                text: w.word,
                start_time: w.start,
                end_time: w.end,
            })
            .collect();

        Ok(ForcedAlignResult {
            items,
            backend: format!("audio.cpp ({model_id})"),
        })
    }
    pub async fn extract_speaker_embedding(
        &self,
        model_id: &str,
        wav_bytes: &[u8],
    ) -> Result<Vec<f32>, String> {
        let url = format!("http://127.0.0.1:{}/v1/tasks/run", self.port);
        let payload = build_audio_task_payload(model_id, wav_bytes);
        let resp = self
            .client
            .post(&url)
            .json(&payload)
            .send()
            .await
            .map_err(|e| format!("Failed connecting to audio.cpp speaker encoder: {e}"))?;
        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(format!(
                "audio.cpp speaker encoder returned HTTP {status}: {text}"
            ));
        }
        let body = resp
            .bytes()
            .await
            .map_err(|e| format!("Failed reading audio.cpp speaker embedding response: {e}"))?;
        decode_speaker_embedding_response(&body)
    }
}

pub(crate) fn decode_speaker_embedding_response(bytes: &[u8]) -> Result<Vec<f32>, String> {
    use base64::{Engine as _, engine::general_purpose};
    let parsed: serde_json::Value = serde_json::from_slice(bytes)
        .map_err(|e| format!("Invalid JSON response from audio.cpp speaker encoder: {e}"))?;
    let artifacts = parsed
        .get("artifacts")
        .and_then(|v| v.as_array())
        .ok_or_else(|| "audio.cpp speaker encoder response missing artifacts array".to_string())?;
    let payload_b64 = artifacts
        .iter()
        .find(|a| a.get("kind").and_then(|k| k.as_str()) == Some("speaker_embedding"))
        .and_then(|a| a.get("payload").and_then(|p| p.as_str()))
        .ok_or_else(|| "audio.cpp response missing speaker_embedding artifact".to_string())?;
    let raw = general_purpose::STANDARD
        .decode(payload_b64.trim())
        .map_err(|e| format!("Invalid base64 speaker embedding payload: {e}"))?;
    if raw.is_empty() || !raw.len().is_multiple_of(4) {
        return Err(format!(
            "Invalid speaker embedding byte length: {}",
            raw.len()
        ));
    }
    Ok(raw
        .as_chunks::<4>()
        .0
        .iter()
        .map(|c| f32::from_le_bytes(*c))
        .collect())
}

#[cfg(test)]
mod tests {
    use super::{AudioCppSpeechOptions, build_speech_payload};

    #[test]
    fn builds_drama3_payload_with_voice_ref_transcript_and_sampling_options() {
        let payload = build_speech_payload(
            "drama-3",
            "[calm] Witaj świecie.",
            &AudioCppSpeechOptions {
                voice: None,
                voice_ref: Some("C:\\voices\\sample.wav"),
                reference_text: Some("Przykładowy tekst referencyjny."),
                temperature: Some(0.85),
                top_p: Some(0.9),
                top_k: Some(30),
                seed: Some(42),
                ..Default::default()
            },
        );

        assert_eq!(payload["model"], "drama-3");
        assert_eq!(payload["input"], "[calm] Witaj świecie.");
        assert_eq!(payload["response_format"], "wav");
        assert_eq!(payload["voice_ref"], "C:\\voices\\sample.wav");
        assert_eq!(payload["reference_text"], "Przykładowy tekst referencyjny.");
        assert_eq!(payload["top_k"], 30);
        assert_eq!(payload["seed"], "42");
        assert!(payload.get("voice").is_none());
    }

    #[test]
    fn omits_empty_optional_fields_from_speech_payload() {
        let payload = build_speech_payload(
            "drama-3",
            "Hello",
            &AudioCppSpeechOptions {
                voice: Some("  "),
                voice_ref: Some(""),
                reference_text: Some("   "),
                ..Default::default()
            },
        );

        assert!(payload.get("voice").is_none());
        assert!(payload.get("voice_ref").is_none());
        assert!(payload.get("reference_text").is_none());
        assert!(payload.get("temperature").is_none());
        assert!(payload.get("options").is_none());
    }

    #[test]
    fn includes_model_specific_options_when_configured() {
        let payload = build_speech_payload(
            "dots-tts",
            "Witaj",
            &AudioCppSpeechOptions {
                language: Some("PL"),
                num_steps: Some(6),
                guidance_scale: Some(1.4),
                speaker_scale: Some(1.5),
                cfg_value: Some(2.0),
                inference_timesteps: Some(12),
                ..Default::default()
            },
        );
        assert_eq!(payload["options"]["language"], "PL");
        assert_eq!(payload["options"]["num_steps"], 6);
        assert_eq!(payload["options"]["guidance_scale"], 1.4_f32);
        assert_eq!(payload["options"]["speaker_scale"], 1.5_f32);
        assert_eq!(payload["options"]["cfg_value"], 2.0_f32);
        assert_eq!(payload["options"]["inference_timesteps"], 12);
    }

    #[test]
    fn includes_model_specific_session_lora_options() {
        let payload = build_speech_payload(
            "voxcpm2",
            "Witaj w Visiglot.",
            &AudioCppSpeechOptions {
                lora_path: Some("C:\\voices\\hero\\lora_weights.safetensors"),
                lora_scale: Some(0.75),
                ..Default::default()
            },
        );
        assert_eq!(
            payload["session_options"]["voxcpm2.lora"],
            "C:\\voices\\hero\\lora_weights.safetensors"
        );
        assert_eq!(payload["session_options"]["voxcpm2.lora_scale"], 0.75_f32);

        let qwen_payload = build_speech_payload(
            "qwen3-tts-1.7b-base",
            "Hello",
            &AudioCppSpeechOptions {
                lora_path: Some("/models/adapter"),
                lora_scale: Some(0.3),
                ..Default::default()
            },
        );
        assert_eq!(
            qwen_payload["session_options"]["qwen3_tts.lora"],
            "/models/adapter"
        );
        assert_eq!(qwen_payload["session_options"]["qwen3_tts.lora_scale"], 0.3_f32);

        let empty_payload = build_speech_payload(
            "voxcpm2",
            "Hello",
            &AudioCppSpeechOptions {
                lora_path: Some("   "),
                lora_scale: Some(0.5),
                ..Default::default()
            },
        );
        assert!(empty_payload.get("session_options").is_none());

        assert_eq!(super::lora_option_prefix("voxcpm1"), "voxcpm1");
        assert_eq!(super::lora_option_prefix("drama-3"), "fish_drama3");
        assert_eq!(super::lora_option_prefix("fish-s2-pro"), "fish_audio");
        assert_eq!(super::lora_option_prefix("f5-tts"), "f5_tts");
        assert_eq!(super::lora_option_prefix("outetts-1.0"), "outetts");
        assert_eq!(super::lora_option_prefix("vibevoice"), "vibevoice");
        assert_eq!(super::lora_option_prefix("irodori-tts-v5"), "irodori_tts_v5");
        assert_eq!(super::lora_option_prefix("qwen3-asr-1.7b"), "qwen3_asr");
        assert_eq!(super::lora_option_prefix("audio-flamingo-next"), "audio_flamingo");
        assert_eq!(super::lora_option_prefix("ace-step-1.5"), "ace_step");
        assert_eq!(super::lora_option_prefix("ace-music-v1-flash"), "ace_music");
        assert_eq!(super::lora_option_prefix("cosyvoice3"), "cosyvoice3");

        let yue_payload = build_speech_payload(
            "yue2",
            "Song lyrics",
            &AudioCppSpeechOptions {
                lora_path: Some("/models/yue_ar.safetensors"),
                lora_scale: Some(0.8),
                ..Default::default()
            },
        );
        assert_eq!(
            yue_payload["session_options"]["yue2.ar_lora"],
            "/models/yue_ar.safetensors"
        );
        assert_eq!(yue_payload["session_options"]["yue2.ar_lora_scale"], 0.8_f32);
    }

    #[test]
    fn normalizes_vibevoice_speaker_prefix_without_double_prefixing() {
        assert_eq!(
            super::normalize_audiocpp_speech_input("vibevoice", "Hello world."),
            "Speaker 1: Hello world."
        );
        assert_eq!(
            super::normalize_audiocpp_speech_input("vibevoice", "Speaker 2: Already tagged."),
            "Speaker 2: Already tagged."
        );
        assert_eq!(
            super::normalize_audiocpp_speech_input("vibevoice", "speaker 0: Lowercase ok."),
            "speaker 0: Lowercase ok."
        );
        assert_eq!(
            super::normalize_audiocpp_speech_input("voxcpm2", "Plain text"),
            "Plain text"
        );
        let vv_payload = build_speech_payload(
            "vibevoice",
            "Test line",
            &AudioCppSpeechOptions::default(),
        );
        assert_eq!(vv_payload["input"], "Speaker 1: Test line");
    }

    #[test]
    fn normalizes_48khz_stereo_wav_to_16khz_mono_pcm16() {
        let mut cursor = std::io::Cursor::new(Vec::new());
        let spec = hound::WavSpec {
            channels: 2,
            sample_rate: 48_000,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        };
        {
            let mut writer = hound::WavWriter::new(&mut cursor, spec).expect("wav writer");
            for i in 0..4800 {
                let sample = (((i as f32) * 0.05).sin() * 10_000.0) as i16;
                writer.write_sample(sample).expect("left");
                writer.write_sample(sample).expect("right");
            }
            writer.finalize().expect("finalize");
        }
        let normalized = super::normalize_wav_to_16khz_mono_pcm16(cursor.into_inner());
        let reader =
            hound::WavReader::new(std::io::Cursor::new(&normalized)).expect("read normalized wav");
        assert_eq!(reader.spec().sample_rate, 16_000);
        assert_eq!(reader.spec().channels, 1);
        assert_eq!(reader.spec().bits_per_sample, 16);
    }

    async fn spawn_mock_audio_server(
        expected_status: &str,
        response_body: &'static str,
    ) -> (
        u16,
        tokio::sync::oneshot::Receiver<String>,
        tokio::task::JoinHandle<()>,
    ) {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
            .await
            .expect("bind mock server");
        let port = listener.local_addr().expect("local addr").port();
        let status_line = expected_status.to_string();
        let (tx, rx) = tokio::sync::oneshot::channel();

        let handle = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.expect("accept");
            let mut raw = Vec::new();
            let mut buf = [0u8; 4096];
            let mut expected_total_len: Option<usize> = None;

            loop {
                let n = socket.read(&mut buf).await.expect("read");
                if n == 0 {
                    break;
                }
                raw.extend_from_slice(&buf[..n]);
                if expected_total_len.is_none()
                    && let Some(hdr_end) = raw.windows(4).position(|w| w == b"\r\n\r\n")
                {
                    let headers = String::from_utf8_lossy(&raw[..hdr_end]);
                    let content_len = headers
                        .lines()
                        .find_map(|line| {
                            let (k, v) = line.split_once(':')?;
                            if k.eq_ignore_ascii_case("content-length") {
                                v.trim().parse::<usize>().ok()
                            } else {
                                None
                            }
                        })
                        .unwrap_or(0);
                    expected_total_len = Some(hdr_end + 4 + content_len);
                }
                if let Some(total) = expected_total_len
                    && raw.len() >= total
                {
                    break;
                }
            }

            let req_text = String::from_utf8_lossy(&raw).into_owned();
            let _ = tx.send(req_text);
            let http_resp = format!(
                "HTTP/1.1 {status_line}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{response_body}",
                response_body.len()
            );
            socket
                .write_all(http_resp.as_bytes())
                .await
                .expect("write response");
        });

        (port, rx, handle)
    }

    fn write_test_wav(dir: &std::path::Path) -> std::path::PathBuf {
        let wav_path = dir.join("sample.wav");
        let spec = hound::WavSpec {
            channels: 1,
            sample_rate: 16_000,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        };
        let mut writer = hound::WavWriter::create(&wav_path, spec).expect("create wav");
        for _ in 0..160 {
            writer.write_sample(100i16).expect("write sample");
        }
        writer.finalize().expect("finalize wav");
        wav_path
    }

    #[tokio::test]
    async fn transcribe_and_align_send_expected_multipart_requests_and_surface_http_errors() {
        let temp = tempfile::tempdir().expect("temp dir");
        let wav_path = write_test_wav(temp.path());

        let (tr_port, tr_rx, tr_handle) =
            spawn_mock_audio_server("200 OK", r#"{"text":"hello world"}"#).await;
        let tr_client = super::AudioCppClient::new(tr_port);
        let tr_text = tr_client
            .transcribe(&wav_path, "crisperwhisper", Some("en"), Some("verbatim"))
            .await
            .expect("transcribe ok");
        assert_eq!(tr_text, "hello world");
        let tr_req = tr_rx.await.expect("captured transcribe request");
        tr_handle.await.expect("server join");
        assert!(tr_req.starts_with("POST /v1/audio/transcriptions "));
        assert!(tr_req.contains("name=\"model\"\r\n\r\ncrisperwhisper"));
        assert!(tr_req.contains("name=\"language\"\r\n\r\nen"));
        assert!(tr_req.contains("name=\"transcription_mode\"\r\n\r\nverbatim"));

        let (al_port, al_rx, al_handle) = spawn_mock_audio_server(
            "200 OK",
            r#"{"words":[{"word":"hello","start":0.0,"end":0.4}]}"#,
        )
        .await;
        let al_client = super::AudioCppClient::new(al_port);
        let al_res = al_client
            .align(&wav_path, "hello", "qwen3-forced-aligner", Some("en"))
            .await
            .expect("align ok");
        assert_eq!(al_res.backend, "audio.cpp (qwen3-forced-aligner)");
        assert_eq!(al_res.items.len(), 1);
        assert_eq!(al_res.items[0].text, "hello");
        let al_req = al_rx.await.expect("captured align request");
        al_handle.await.expect("server join");
        assert!(al_req.starts_with("POST /v1/audio/alignments "));
        assert!(al_req.contains("name=\"model\"\r\n\r\nqwen3-forced-aligner"));
        assert!(al_req.contains("name=\"text\"\r\n\r\nhello"));
        assert!(al_req.contains("name=\"language\"\r\n\r\nen"));

        let (err_port, _err_rx, err_handle) =
            spawn_mock_audio_server("500 Internal Server Error", "boom").await;
        let err_client = super::AudioCppClient::new(err_port);
        let err = err_client
            .align(&wav_path, "hello", "qwen3-forced-aligner", None)
            .await
            .expect_err("500 should error");
        err_handle.await.expect("server join");
        assert!(err.contains("500"));
        assert!(err.contains("boom"));
    }

    #[test]
    fn formats_moss_diarized_segments_with_speaker_tags() {
        let resp: super::TranscriptionResponse = serde_json::from_str(
            r#"{
                "text": "Hello Hi there",
                "segments": [
                    {"speaker": "SPEAKER_00", "text": "Hello"},
                    {"speaker": "SPEAKER_01", "text": "Hi there"}
                ]
            }"#,
        )
        .unwrap();
        assert_eq!(
            super::format_transcription_with_speakers(resp),
            "[SPEAKER_00] Hello\n[SPEAKER_01] Hi there"
        );

        let plain: super::TranscriptionResponse =
            serde_json::from_str(r#"{"text":"No speakers","segments":[{"text":"No speakers"}]}"#)
                .unwrap();
        assert_eq!(
            super::format_transcription_with_speakers(plain),
            "No speakers"
        );
    }

    #[tokio::test]
    async fn generate_audio_posts_gen_task_and_decodes_json_or_wav() {
        let (port, rx, handle) =
            spawn_mock_audio_server("200 OK", r#"{"audio_base64":"UklGRg=="}"#).await;
        let client = super::AudioCppClient::new(port);
        let bytes = client
            .generate_audio(
                "stable-audio-3-small-sfx",
                "door creaking",
                4.0,
                Some(8),
                Some(1.0),
            )
            .await
            .expect("generate audio ok");
        let req = rx.await.expect("captured request");
        handle.await.expect("server join");
        assert!(req.starts_with("POST /v1/tasks/run "));
        assert!(req.contains("\"task\":\"gen\""));
        assert!(req.contains("\"model\":\"stable-audio-3-small-sfx\""));
        assert!(req.contains("\"text\":\"door creaking\""));
        assert_eq!(bytes, b"RIFF");
    }

    #[tokio::test]
    async fn enhance_audio_posts_audio_base64_and_decodes_wav() {
        let (port, rx, handle) = spawn_mock_audio_server(
            "200 OK",
            r#"{"audio":"UklGRg==","sample_rate":48000,"channels":1}"#,
        )
        .await;
        let client = super::AudioCppClient::new(port);
        let bytes = client
            .enhance_audio("mossformer2-se-48k", b"RIFF")
            .await
            .expect("enhance ok");
        let req = rx.await.expect("captured request");
        handle.await.expect("server join");
        assert!(req.starts_with("POST /v1/tasks/run "));
        assert!(req.contains("\"model\":\"mossformer2-se-48k\""));
        assert!(req.contains("\"audio_base64\":\"UklGRg==\""));
        assert_eq!(bytes, b"RIFF");
    }

    #[tokio::test]
    async fn separate_audio_decodes_named_audio_outputs() {
        let (port, rx, handle) = spawn_mock_audio_server(
            "200 OK",
            r#"{"named_audio_outputs":[{"name":"speaker_1","audio":"UklGRg=="},{"name":"speaker_2","audio":"data:audio/wav;base64,V0FW"}],"timing":null}"#,
        )
        .await;
        let client = super::AudioCppClient::new(port);
        let stems = client
            .separate_audio("mossformer2-ss-16k", b"RIFF")
            .await
            .expect("separate ok");
        let req = rx.await.expect("captured request");
        handle.await.expect("server join");
        assert!(req.starts_with("POST /v1/tasks/run "));
        assert!(req.contains("\"model\":\"mossformer2-ss-16k\""));
        assert_eq!(stems.len(), 2);
        assert_eq!(stems[0].name, "speaker_1");
        assert_eq!(stems[0].wav_bytes, b"RIFF");
        assert_eq!(stems[1].name, "speaker_2");
        assert_eq!(stems[1].wav_bytes, b"WAV");
    }

    #[tokio::test]
    async fn extract_speaker_embedding_decodes_f32_artifact() {
        use base64::{Engine as _, engine::general_purpose};
        let mut raw = Vec::new();
        for v in [0.6_f32, 0.8_f32] {
            raw.extend_from_slice(&v.to_le_bytes());
        }
        let b64 = general_purpose::STANDARD.encode(&raw);
        let body: &'static str = Box::leak(
            format!(r#"{{"artifacts":[{{"kind":"speaker_embedding","payload":"{b64}"}}]}}"#)
                .into_boxed_str(),
        );
        let (port, rx, handle) = spawn_mock_audio_server("200 OK", body).await;
        let client = super::AudioCppClient::new(port);
        let emb = client
            .extract_speaker_embedding("wespeaker-resnet34-lm", b"RIFF")
            .await
            .expect("embedding ok");
        let req = rx.await.expect("captured request");
        handle.await.expect("server join");
        assert!(req.starts_with("POST /v1/tasks/run "));
        assert_eq!(emb.len(), 2);
        assert!((emb[0] - 0.6).abs() < 1e-5);
        assert!((emb[1] - 0.8).abs() < 1e-5);
    }

    #[test]
    fn parse_models_loaded_flag_supports_openai_and_array_shapes() {
        let openai = r#"{"data":[{"id":"drama-3","loaded":true},{"id":"voxcpm","loaded":false}]}"#;
        assert_eq!(
            super::parse_models_loaded_flag(openai, "drama-3"),
            Some(true)
        );
        assert_eq!(
            super::parse_models_loaded_flag(openai, "VOXCPM"),
            Some(false)
        );
        assert_eq!(super::parse_models_loaded_flag(openai, "missing"), None);

        let wrapped = r#"{"models":[{"id":"drama-3","loaded":false}]}"#;
        assert_eq!(
            super::parse_models_loaded_flag(wrapped, "drama-3"),
            Some(false)
        );

        let bare = r#"[{"id":"qwen3-asr","loaded":true}]"#;
        assert_eq!(
            super::parse_models_loaded_flag(bare, "qwen3-asr"),
            Some(true)
        );
    }
}
