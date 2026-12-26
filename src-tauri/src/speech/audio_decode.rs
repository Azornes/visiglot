//! Native Rust audio decoding (WAV, MP3, M4A/AAC/ALAC, FLAC, OGG/Vorbis/Opus, WebM, AIFF)
//! to 16 kHz mono float32 PCM using Symphonia 0.6 + pure-Rust `symphonia-opus` + `rubato`
//! FFT resampling, eliminating any external FFmpeg or C/CMake dependency for local GGUF STT.

use std::io::Cursor;
use std::sync::LazyLock;

use symphonia::core::codecs::audio::AudioDecoderOptions;
use symphonia::core::codecs::registry::CodecRegistry;
use symphonia::core::common::Tier;
use symphonia::core::errors::Error as SymphoniaError;
use symphonia::core::formats::probe::Hint;
use symphonia::core::formats::{FormatOptions, TrackType};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia_opus::OpusDecoder;

use crate::speech::transcribe_worker::{
    ResamplerCache, decode_wav_to_mono_at_rate_with_cache, resample_mono_to_rate_with_cache,
};

fn codecs() -> &'static CodecRegistry {
    static CODECS: LazyLock<CodecRegistry> = LazyLock::new(|| {
        let mut registry = CodecRegistry::new();
        symphonia::default::register_enabled_codecs(&mut registry);
        registry.register_audio_decoder_at_tier::<OpusDecoder>(Tier::Fallback);
        registry
    });
    &CODECS
}

/// Decodes owned audio bytes (`wav`, `mp3`, `m4a`, `aac`, `flac`, `ogg`, `opus`, `webm`, `aiff`)
/// into `target_sample_rate` Hz mono `f32` PCM samples using a reusable per-worker `ResamplerCache`.
pub fn decode_audio_owned_bytes_to_mono_pcm_cached(
    audio_bytes: Vec<u8>,
    format_hint: &str,
    target_sample_rate: u32,
    cache: &mut ResamplerCache,
) -> Result<Vec<f32>, String> {
    if audio_bytes.is_empty() {
        return Err("Dane audio są puste".to_string());
    }

    let fmt = format_hint
        .trim()
        .trim_start_matches('.')
        .to_ascii_lowercase();
    if (fmt == "wav" || audio_bytes.starts_with(b"RIFF"))
        && let Ok(pcm) =
            decode_wav_to_mono_at_rate_with_cache(&audio_bytes, target_sample_rate, cache)
    {
        return Ok(pcm);
    }

    let source = MediaSourceStream::new(Box::new(Cursor::new(audio_bytes)), Default::default());
    let mut hint = Hint::new();
    if !fmt.is_empty() {
        hint.with_extension(&fmt);
    }

    let mut format = symphonia::default::get_probe()
        .probe(
            &hint,
            source,
            FormatOptions::default(),
            MetadataOptions::default(),
        )
        .map_err(|e| format!("Nieobsługiwany format audio ({format_hint}): {e}"))?;

    let track = format
        .default_track(TrackType::Audio)
        .ok_or_else(|| "Plik nie zawiera ścieżki audio".to_string())?;
    let track_id = track.id;
    let codec_params = track
        .codec_params
        .as_ref()
        .and_then(|p| p.audio())
        .ok_or_else(|| "Ścieżka audio nie zawiera parametrów kodeka".to_string())?
        .clone();

    let mut decoder = codecs()
        .make_audio_decoder(&codec_params, &AudioDecoderOptions::default())
        .map_err(|e| format!("Nieobsługiwany kodek audio ({format_hint}): {e}"))?;

    let mut sample_rate: Option<u32> = None;
    let mut mono = Vec::<f32>::new();
    let mut interleaved = Vec::<f32>::new();

    loop {
        let packet = match format.next_packet() {
            Ok(Some(packet)) => packet,
            Ok(None) => break,
            Err(SymphoniaError::IoError(e)) if e.kind() == std::io::ErrorKind::UnexpectedEof => {
                break;
            }
            Err(e) => return Err(format!("Błąd odczytu strumienia audio: {e}")),
        };
        if packet.track_id != track_id {
            continue;
        }
        let decoded = match decoder.decode(&packet) {
            Ok(d) => d,
            Err(SymphoniaError::DecodeError(e)) => {
                log::warn!("[AudioDecode] Skipping undecodable packet: {e}");
                continue;
            }
            Err(e) => return Err(format!("Błąd dekodowania audio: {e}")),
        };

        let spec = decoded.spec();
        let channels = spec.channels().count().max(1);
        match sample_rate {
            None => sample_rate = Some(spec.rate()),
            Some(prev) if prev != spec.rate() => {
                return Err(
                    "Zmiana częstotliwości próbkowania w trakcie pliku nie jest obsługiwana"
                        .to_string(),
                );
            }
            Some(_) => {}
        }

        interleaved.clear();
        decoded.copy_to_vec_interleaved(&mut interleaved);
        crate::audio::downmix_interleaved_to_mono_into(&interleaved, channels, &mut mono);
    }

    let rate = sample_rate.ok_or_else(|| "Brak zdekodowanych ramek audio".to_string())?;
    resample_mono_to_rate_with_cache(&mono, rate, target_sample_rate, cache)
}

/// Decodes arbitrary encoded audio bytes (`wav`, `mp3`, `m4a`, `aac`, `flac`, `ogg`, `opus`, `webm`, `aiff`)
/// into `target_sample_rate` Hz mono `f32` PCM samples.
pub fn decode_audio_bytes_to_mono_pcm(
    audio_bytes: &[u8],
    format_hint: &str,
    target_sample_rate: u32,
) -> Result<Vec<f32>, String> {
    let mut cache = ResamplerCache::new();
    decode_audio_owned_bytes_to_mono_pcm_cached(
        audio_bytes.to_vec(),
        format_hint,
        target_sample_rate,
        &mut cache,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_invalid_audio_payload() {
        let err = decode_audio_bytes_to_mono_pcm(b"not valid audio", "mp3", 16_000).unwrap_err();
        assert!(!err.is_empty());
    }

    #[test]
    fn decodes_wav_with_non_wav_hint_via_symphonia_or_fallback() {
        let mut buf = Cursor::new(Vec::new());
        let spec = hound::WavSpec {
            channels: 1,
            sample_rate: 16_000,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        };
        {
            let mut w = hound::WavWriter::new(&mut buf, spec).unwrap();
            for i in 0..800 {
                w.write_sample(((i as f32 * 0.05).sin() * 12000.0) as i16)
                    .unwrap();
            }
            w.finalize().unwrap();
        }
        let pcm = decode_audio_bytes_to_mono_pcm(buf.get_ref(), "wav", 16_000).unwrap();
        assert_eq!(pcm.len(), 800);

        let pcm_24k = decode_audio_bytes_to_mono_pcm(buf.get_ref(), "wav", 24_000).unwrap();
        assert_eq!(pcm_24k.len(), 1200);
    }
}
