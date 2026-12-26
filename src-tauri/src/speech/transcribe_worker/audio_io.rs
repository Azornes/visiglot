use std::collections::HashMap;
use std::path::{Path, PathBuf};

use rubato::audioadapter_buffers::direct::InterleavedSlice;
use rubato::{Fft, FixedSync, Indexing, Resampler};

use crate::speech::transcribe_ffi::SileroVadLease;
use crate::speech::vad::{EarshotVad, SAMPLE_RATE, SpeechScorer};

const RESAMPLER_CHUNK_FRAMES: usize = 1024;

/// Thread-local cache of initialized `rubato::Fft` plans keyed by `(source_rate, target_rate)`.
#[derive(Default)]
pub struct ResamplerCache {
    resamplers: HashMap<(u32, u32), Fft<f32>>,
}

impl ResamplerCache {
    pub fn new() -> Self {
        Self::default()
    }
}

/// Resamples mono f32 PCM from `sample_rate` to `target_sample_rate` Hz using a cached `rubato` FFT plan.
pub fn resample_mono_to_rate_with_cache(
    mono: &[f32],
    sample_rate: u32,
    target_sample_rate: u32,
    cache: &mut ResamplerCache,
) -> Result<Vec<f32>, String> {
    if sample_rate == target_sample_rate || mono.is_empty() {
        return Ok(mono.to_vec());
    }
    if sample_rate == 0 || target_sample_rate == 0 {
        return Err("Nieprawidłowa częstotliwość próbkowania WAV: 0 Hz".to_string());
    }

    let resampler = match cache.resamplers.entry((sample_rate, target_sample_rate)) {
        std::collections::hash_map::Entry::Occupied(entry) => {
            let existing = entry.into_mut();
            existing.reset();
            existing
        }
        std::collections::hash_map::Entry::Vacant(entry) => {
            let created = Fft::<f32>::new(
                sample_rate as usize,
                target_sample_rate as usize,
                RESAMPLER_CHUNK_FRAMES,
                1,
                FixedSync::Input,
            )
            .map_err(|e| format!("Błąd inicjalizacji resamplera FFT ({sample_rate} Hz): {e}"))?;
            entry.insert(created)
        }
    };

    let expected_len = (resampler.resample_ratio() * mono.len() as f64).ceil() as usize;
    let mut pending: Vec<f32> = Vec::with_capacity(2 * resampler.input_frames_max());
    let mut scratch: Vec<f32> = vec![0.0; resampler.output_frames_max()];
    let mut delay_left = resampler.output_delay();
    let mut output: Vec<f32> = Vec::with_capacity(expected_len);

    let step_slice = |pending: &[f32],
                      scratch: &mut [f32],
                      resampler: &mut Fft<f32>,
                      delay_left: &mut usize,
                      offset: usize,
                      partial: Option<usize>,
                      out_vec: &mut Vec<f32>|
     -> Result<usize, String> {
        let input = InterleavedSlice::new(pending, 1, pending.len())
            .map_err(|e| format!("Błąd bufora wejściowego resamplera: {e}"))?;
        let scratch_len = scratch.len();
        let mut out = InterleavedSlice::new_mut(scratch, 1, scratch_len)
            .map_err(|e| format!("Błąd bufora wyjściowego resamplera: {e}"))?;
        let mut indexing = Indexing::new().input_offset(offset);
        indexing.partial_len = partial;
        let (taken, produced) = resampler
            .process_into_buffer(&input, &mut out, Some(&indexing))
            .map_err(|e| format!("Błąd resamplingu FFT: {e}"))?;
        let dropped = (*delay_left).min(produced);
        *delay_left -= dropped;
        out_vec.extend_from_slice(&scratch[dropped..produced]);
        Ok(taken)
    };

    for packet in mono.chunks(4096) {
        pending.extend_from_slice(packet);
        let mut taken = 0usize;
        while pending.len() - taken >= resampler.input_frames_next() {
            taken += step_slice(
                &pending,
                &mut scratch,
                resampler,
                &mut delay_left,
                taken,
                None,
                &mut output,
            )?;
        }
        pending.drain(..taken);
    }

    if !pending.is_empty() {
        let left = pending.len();
        step_slice(
            &pending,
            &mut scratch,
            resampler,
            &mut delay_left,
            0,
            Some(left),
            &mut output,
        )?;
    }

    while output.len() < expected_len {
        step_slice(
            &[],
            &mut scratch,
            resampler,
            &mut delay_left,
            0,
            Some(0),
            &mut output,
        )?;
    }

    output.truncate(expected_len);
    Ok(output)
}

/// Resamples mono f32 PCM from `sample_rate` to `target_sample_rate` Hz using `rubato` FFT.
pub fn resample_mono_to_rate(
    mono: &[f32],
    sample_rate: u32,
    target_sample_rate: u32,
) -> Result<Vec<f32>, String> {
    let mut cache = ResamplerCache::new();
    resample_mono_to_rate_with_cache(mono, sample_rate, target_sample_rate, &mut cache)
}

/// Decodes a PCM/float WAV buffer into mono `target_sample_rate` Hz f32 samples using `crate::audio` and a cached resampler.
pub fn decode_wav_to_mono_at_rate_with_cache(
    wav_bytes: &[u8],
    target_sample_rate: u32,
    cache: &mut ResamplerCache,
) -> Result<Vec<f32>, String> {
    let (mono, sample_rate) = crate::audio::decode_wav_to_mono_samples(wav_bytes)?;
    resample_mono_to_rate_with_cache(&mono, sample_rate, target_sample_rate, cache)
}

/// Decodes a PCM/float WAV buffer into mono `target_sample_rate` Hz f32 samples using `crate::audio` and `rubato`.
pub fn decode_wav_to_mono_at_rate(
    wav_bytes: &[u8],
    target_sample_rate: u32,
) -> Result<Vec<f32>, String> {
    let mut cache = ResamplerCache::new();
    decode_wav_to_mono_at_rate_with_cache(wav_bytes, target_sample_rate, &mut cache)
}

/// Encodes mono 16 kHz f32 PCM samples into a 16-bit WAV byte buffer.
pub fn encode_16khz_mono_wav(pcm: &[f32]) -> Result<Vec<u8>, String> {
    crate::audio::encode_mono_s16le_wav_from_f32(pcm, SAMPLE_RATE as u32)
}

pub(crate) fn open_vad_scorer(
    dll_path: Option<&Path>,
    silero_path: Option<&Path>,
    silero_threshold: f32,
    earshot_threshold: f32,
) -> (Box<dyn SpeechScorer>, &'static str) {
    if let (Some(dll), Some(sp)) = (dll_path, silero_path) {
        match SileroVadLease::borrow(dll, sp, silero_threshold) {
            Ok(vad) => return (Box::new(vad), "silero"),
            Err(err) => {
                log::warn!(
                    "[NativeAudio] SileroVad init failed, falling back to EarshotVad: {err}"
                );
            }
        }
    }
    (Box::new(EarshotVad::new(earshot_threshold)), "earshot")
}

pub(crate) fn make_vad_scorer_factory(
    dll_path: Option<PathBuf>,
    silero_path: Option<PathBuf>,
    silero_threshold: f32,
    earshot_threshold: f32,
) -> crate::speech::chunking::MakeScorer {
    Box::new(move || {
        let (scorer, _) = open_vad_scorer(
            dll_path.as_deref(),
            silero_path.as_deref(),
            silero_threshold,
            earshot_threshold,
        );
        Ok(scorer)
    })
}
