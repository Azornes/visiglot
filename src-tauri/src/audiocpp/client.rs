use std::{io::Cursor, path::Path, time::Duration};

use reqwest::multipart::{Form, Part};
use serde::Deserialize;
use serde_json::json;

use crate::{
    audio::read_pcm_s16le_wav,
    runtime_models::{ForcedAlignItem, ForcedAlignResult},
    speech::transcribe_worker::{decode_wav_to_16khz_mono, encode_16khz_mono_wav},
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

    match decode_wav_to_16khz_mono(&raw_bytes).and_then(|pcm| encode_16khz_mono_wav(&pcm)) {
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
}

pub(crate) fn build_speech_payload(
    model_id: &str,
    text: &str,
    options: &AudioCppSpeechOptions<'_>,
) -> serde_json::Value {
    let mut payload = json!({
        "model": model_id,
        "input": text,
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

    payload
}

#[derive(Debug, Deserialize)]
struct TranscriptionResponse {
    #[serde(default)]
    text: String,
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

    #[allow(dead_code)]
    pub async fn is_healthy(&self) -> bool {
        let url = format!("{}/health", self.base_url());
        self.client
            .get(&url)
            .send()
            .await
            .map(|resp| resp.status().is_success())
            .unwrap_or(false)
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

        read_pcm_s16le_wav(&wav_bytes)
            .map_err(|e| format!("Failed to parse WAV audio returned by audio.cpp: {e}"))
    }

    pub async fn transcribe(
        &self,
        audio_path: &Path,
        model_id: &str,
        language: Option<&str>,
        transcription_mode: Option<&str>,
    ) -> Result<String, String> {
        let url = format!("{}/v1/audio/transcriptions", self.base_url());
        let raw_bytes = tokio::fs::read(audio_path)
            .await
            .map_err(|e| format!("Failed to read audio file for transcription: {e}"))?;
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

        if let Some(lang) = language {
            if !lang.trim().is_empty() {
                form = form.text("language", lang.to_string());
            }
        }

        if let Some(mode) = transcription_mode {
            if !mode.trim().is_empty() {
                form = form.text("transcription_mode", mode.to_string());
            }
        }

        let resp = self
            .client
            .post(&url)
            .multipart(form)
            .send()
            .await
            .map_err(|e| format!("Failed to send transcription request: {e}"))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp
                .text()
                .await
                .unwrap_or_else(|_| "Unknown error".to_string());
            return Err(format!("audio.cpp transcription failed ({status}): {body}"));
        }

        let data: TranscriptionResponse = resp
            .json()
            .await
            .map_err(|e| format!("Failed to decode transcription response: {e}"))?;

        Ok(data.text)
    }

    pub async fn align(
        &self,
        audio_path: &Path,
        text: &str,
        model_id: &str,
        language: Option<&str>,
    ) -> Result<ForcedAlignResult, String> {
        let url = format!("{}/v1/audio/alignments", self.base_url());
        let raw_bytes = tokio::fs::read(audio_path)
            .await
            .map_err(|e| format!("Failed to read audio file for alignment: {e}"))?;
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
            .text("model", model_id.to_string())
            .text("text", text.to_string());

        if let Some(lang) = language {
            if !lang.trim().is_empty() {
                form = form.text("language", lang.to_string());
            }
        }

        let resp = self
            .client
            .post(&url)
            .multipart(form)
            .send()
            .await
            .map_err(|e| format!("Failed to send alignment request: {e}"))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp
                .text()
                .await
                .unwrap_or_else(|_| "Unknown error".to_string());
            return Err(format!("audio.cpp alignment failed ({status}): {body}"));
        }

        let data: AlignmentResponse = resp
            .json()
            .await
            .map_err(|e| format!("Failed to decode alignment response: {e}"))?;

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
}

#[cfg(test)]
mod tests {
    use super::{build_speech_payload, AudioCppSpeechOptions};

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
}
