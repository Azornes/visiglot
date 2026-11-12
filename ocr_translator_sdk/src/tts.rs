use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct TtsAudioResponse {
    pub format: String,
    pub sample_rate: u32,
    pub channels: u16,
    pub audio_base64: String,
    #[serde(default)]
    pub message: Option<String>,
}

/// Tworzy standardowy 44-bajtowy nagłówek WAV RIFF + próbki 16-bit PCM mono.
pub fn create_wav_pcm16_mono(pcm_samples: &[i16], sample_rate: u32) -> Vec<u8> {
    let channels: u16 = 1;
    let bits_per_sample: u16 = 16;
    let byte_rate = sample_rate * channels as u32 * (bits_per_sample as u32 / 8);
    let block_align = channels * (bits_per_sample / 8);
    let data_size = (pcm_samples.len() * 2) as u32;
    let chunk_size = 36 + data_size;

    let mut wav = Vec::with_capacity(44 + data_size as usize);
    wav.extend_from_slice(b"RIFF");
    wav.extend_from_slice(&chunk_size.to_le_bytes());
    wav.extend_from_slice(b"WAVE");
    wav.extend_from_slice(b"fmt ");
    wav.extend_from_slice(&16u32.to_le_bytes()); // subchunk1 size (16 for PCM)
    wav.extend_from_slice(&1u16.to_le_bytes()); // audio format (1 = PCM)
    wav.extend_from_slice(&channels.to_le_bytes());
    wav.extend_from_slice(&sample_rate.to_le_bytes());
    wav.extend_from_slice(&byte_rate.to_le_bytes());
    wav.extend_from_slice(&block_align.to_le_bytes());
    wav.extend_from_slice(&bits_per_sample.to_le_bytes());
    wav.extend_from_slice(b"data");
    wav.extend_from_slice(&data_size.to_le_bytes());

    for &sample in pcm_samples {
        wav.extend_from_slice(&sample.to_le_bytes());
    }

    wav
}

/// Buduje ujednolicony payload JSON zgodny z OpenAI Audio Speech API (MP3).
pub fn build_openai_tts_payload(
    model: &str,
    text: &str,
    voice: &str,
    speed: f32,
) -> serde_json::Value {
    serde_json::json!({
        "model": model,
        "input": text,
        "voice": voice,
        "response_format": "mp3",
        "speed": speed.clamp(0.25, 4.0),
    })
}

#[cfg(feature = "tts_client")]
pub struct OpenAiTtsRequest<'a> {
    pub endpoint: &'a str,
    pub api_key: Option<&'a str>,
    pub model: &'a str,
    pub text: &'a str,
    pub voice: &'a str,
    pub speed: f32,
    pub provider_label: &'a str,
}

#[cfg(feature = "tts_client")]
pub fn execute_openai_tts(
    client: &reqwest::blocking::Client,
    req: OpenAiTtsRequest<'_>,
) -> Result<TtsAudioResponse, std::io::Error> {
    use base64::{Engine, engine::general_purpose::STANDARD};

    let trimmed_text = req.text.trim();
    if trimmed_text.is_empty() {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "Tekst do syntezy jest pusty",
        ));
    }

    let payload = build_openai_tts_payload(req.model, trimmed_text, req.voice, req.speed);
    let mut http_req = client
        .post(req.endpoint)
        .header("Content-Type", "application/json");

    if let Some(key) = req.api_key.map(str::trim).filter(|k| !k.is_empty()) {
        http_req = http_req.header("Authorization", format!("Bearer {}", key));
    }

    let response = http_req
        .json(&payload)
        .send()
        .map_err(|e| {
            std::io::Error::new(
                std::io::ErrorKind::ConnectionRefused,
                format!("Błąd połączenia z {} ({}): {}", req.provider_label, req.endpoint, e),
            )
        })?;

    let status = response.status();
    if !status.is_success() {
        let err_body = response.text().unwrap_or_default();
        return Err(std::io::Error::other(format!(
            "{} zwróciło błąd (HTTP {}): {}",
            req.provider_label, status, err_body
        )));
    }

    let bytes = response.bytes().map_err(|e| {
        std::io::Error::new(
            std::io::ErrorKind::BrokenPipe,
            format!("Błąd odczytu strumienia audio z {}: {}", req.provider_label, e),
        )
    })?;

    Ok(TtsAudioResponse {
        format: "mp3".to_string(),
        sample_rate: 24000,
        channels: 1,
        audio_base64: STANDARD.encode(&bytes),
        message: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_create_wav_pcm16_mono_header() {
        let samples = [0i16, 1000, -1000];
        let wav = create_wav_pcm16_mono(&samples, 22050);
        assert_eq!(wav.len(), 44 + samples.len() * 2);
        assert_eq!(&wav[0..4], b"RIFF");
        assert_eq!(&wav[8..12], b"WAVE");
        assert_eq!(&wav[12..16], b"fmt ");
        assert_eq!(&wav[36..40], b"data");
        assert_eq!(u32::from_le_bytes(wav[24..28].try_into().unwrap()), 22050);
    }

    #[test]
    fn test_build_openai_tts_payload_clamps_speed() {
        let low = build_openai_tts_payload("tts-1", "hi", "alloy", 0.01);
        assert_eq!(low["speed"], 0.25);
        let high = build_openai_tts_payload("tts-1", "hi", "alloy", 10.0);
        assert_eq!(high["speed"], 4.0);
        assert_eq!(high["response_format"], "mp3");
    }
}
