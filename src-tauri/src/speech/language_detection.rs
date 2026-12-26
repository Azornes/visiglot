//! Spoken language detection using `lang-id-voxlingua107-ecapa` (CPU via `transcribe.dll`)
//! paired with VAD-trimmed speech (`speech_head`) for `language = "auto"` runs.
//! Keeps the loaded LangID session cached in-process across transcriptions and
//! unloads it alongside the ASR worker.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock, TryLockError};

use crate::speech::transcribe_ffi::{LangIdHandle, find_langid_model, find_runtime_dll};
use crate::speech::vad::{SAMPLE_RATE, VadFrame, VoiceActivityDetector};

const MIN_SPEECH_SAMPLES: usize = SAMPLE_RATE / 2; // 0.5 s
const MAX_SPEECH_SAMPLES: usize = SAMPLE_RATE * 5; // 5.0 s of active speech

struct CachedLangId {
    dll_path: PathBuf,
    model_path: PathBuf,
    handle: LangIdHandle,
}

#[derive(Default)]
struct LangIdCache {
    loaded: Mutex<Option<CachedLangId>>,
    unload_requested: AtomicBool,
}

impl LangIdCache {
    fn identify(
        &self,
        dll_path: &Path,
        model_path: &Path,
        speech: &[f32],
        allowed: &[String],
    ) -> Result<Option<(String, f32)>, String> {
        let result = self.run(dll_path, model_path, speech, allowed);
        if self.unload_requested.load(Ordering::SeqCst) {
            self.unload();
        }
        result
    }

    fn run(
        &self,
        dll_path: &Path,
        model_path: &Path,
        speech: &[f32],
        allowed: &[String],
    ) -> Result<Option<(String, f32)>, String> {
        let mut guard = self.loaded.lock().unwrap_or_else(|e| e.into_inner());
        let needs_reload = guard
            .as_ref()
            .is_none_or(|c| c.dll_path != dll_path || c.model_path != model_path);
        if needs_reload {
            *guard = None;
            let handle = LangIdHandle::load(dll_path, model_path)?;
            *guard = Some(CachedLangId {
                dll_path: dll_path.to_path_buf(),
                model_path: model_path.to_path_buf(),
                handle,
            });
        }
        guard
            .as_ref()
            .expect("LangId cache populated")
            .handle
            .identify(speech, allowed)
    }

    fn unload(&self) {
        self.unload_requested.store(true, Ordering::SeqCst);
        let mut guard = match self.loaded.try_lock() {
            Ok(g) => g,
            Err(TryLockError::Poisoned(p)) => p.into_inner(),
            Err(TryLockError::WouldBlock) => return,
        };
        self.unload_requested.store(false, Ordering::SeqCst);
        if guard.take().is_some() {
            log::debug!("[VoxLingua107] Unloaded cached language detector");
        }
    }
}

static LANGID_CACHE: OnceLock<LangIdCache> = OnceLock::new();

fn langid_cache() -> &'static LangIdCache {
    LANGID_CACHE.get_or_init(LangIdCache::default)
}

/// Unloads the cached VoxLingua107 language detector without blocking any active inference.
pub fn unload_langid_cache() {
    if let Some(cache) = LANGID_CACHE.get() {
        cache.unload();
    }
}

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
/// Reuses the cached in-process session across calls and returns `None` cleanly if the
/// model/runtime isn't installed or speech is too short (<0.5s).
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

    match langid_cache().identify(&dll_path, &langid_path, sample_slice, allowed) {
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
        assert_eq!(
            speech_head(&mut PositiveVad, &pcm, 3).unwrap(),
            vec![0.5, 0.6, 0.7]
        );
        assert_eq!(
            speech_head(&mut PositiveVad, &pcm, 100).unwrap(),
            vec![0.5, 0.6, 0.7, 0.8, 0.9, 1.0]
        );
    }
}
