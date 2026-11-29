//! Spoken language detection using `lang-id-voxlingua107-ecapa` (CPU via `transcribe.dll`)
//! paired with VAD-trimmed speech (`speech_head`) for `language = "auto"` runs.

use std::path::Path;

use crate::speech::transcribe_ffi::{find_langid_model, find_runtime_dll, LangIdHandle};
use crate::speech::vad::{VadFrame, VoiceActivityDetector, SAMPLE_RATE};

const MIN_SPEECH_SAMPLES: usize = SAMPLE_RATE / 2; // 0.5 s
const MAX_SPEECH_SAMPLES: usize = SAMPLE_RATE * 5; // 5.0 s of active speech

/// Extracts up to `max_samples` of active speech from `audio` using `vad`.
pub fn speech_head(
    vad: &mut dyn VoiceActivityDetector,
    audio: &[f32],
    max_samples: usize,
) -> Result<Vec<f32>, String> {
    let frame_len = vad.frame_samples();
    let mut speech = Vec::with_capacity(max_samples.min(audio.len()));
    for frame in audio.chunks_exact(frame_len) {
        if let VadFrame::Speech(kept) = vad.push_frame(frame)? {
            speech.extend_from_slice(kept);
            if speech.len() >= max_samples {
                break;
            }
        }
    }
    speech.truncate(max_samples);
    Ok(speech)
}

/// Attempts to identify the spoken language from `speech` using VoxLingua107 ECAPA GGUF.
/// Returns `None` cleanly if the model/runtime isn't installed or speech is too short (<0.5s).
pub fn detect_spoken_language_voxlingua(
    runtime_dir: Option<&Path>,
    speech: &[f32],
    allowed: &[String],
) -> Option<(String, f32)> {
    if speech.len() < MIN_SPEECH_SAMPLES {
        return None;
    }
    let dll_path = find_runtime_dll(runtime_dir)?;
    let langid_path = find_langid_model(runtime_dir)?;
    let sample_slice = &speech[..speech.len().min(MAX_SPEECH_SAMPLES)];

    let handle = match LangIdHandle::load(&dll_path, &langid_path) {
        Ok(h) => h,
        Err(e) => {
            log::debug!("[VoxLingua107] LangId load skipped: {e}");
            return None;
        }
    };

    match handle.identify(sample_slice, allowed) {
        Ok(Some((code, prob))) => {
            log::info!(
                "[VoxLingua107] Detected spoken language '{}' (p={:.1}%)",
                code,
                prob * 100.0
            );
            Some((code, prob))
        }
        Ok(None) => None,
        Err(e) => {
            log::debug!("[VoxLingua107] LangId inference skipped: {e}");
            None
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct PositiveVad;
    impl VoiceActivityDetector for PositiveVad {
        fn push_frame<'a>(&'a mut self, frame: &'a [f32]) -> Result<VadFrame<'a>, String> {
            if frame[0] > 0.0 {
                Ok(VadFrame::Speech(frame))
            } else {
                Ok(VadFrame::Noise)
            }
        }
        fn frame_samples(&self) -> usize {
            2
        }
        fn backend_name(&self) -> &'static str {
            "positive"
        }
    }

    #[test]
    fn speech_head_collects_only_voiced_frames_up_to_limit() {
        let pcm = [0.0, 0.0, 0.5, 0.6, 0.0, 0.0, 0.7, 0.8, 0.9, 1.0];
        assert_eq!(speech_head(&mut PositiveVad, &pcm, 3).unwrap(), vec![0.5, 0.6, 0.7]);
        assert_eq!(
            speech_head(&mut PositiveVad, &pcm, 100).unwrap(),
            vec![0.5, 0.6, 0.7, 0.8, 0.9, 1.0]
        );
    }
}
