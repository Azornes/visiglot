//! Voice Activity Detection (VAD) module:
//! - Pure-Rust `EarshotVad` (always available offline, zero external files)
//! - Neural `SileroVad` (via dynamic `transcribe.dll` + `silero-vad-v6.2-F32.gguf` when installed)
//! - `SmoothedVad` state machine with pre-roll, onset confirmation, and hangover tail
//! - Whole-buffer `trim_silence_pcm` helper for cloud/batch STT

use std::collections::VecDeque;

pub const SAMPLE_RATE: usize = 16_000;
pub const VAD_PREFILL_MS: u64 = 450;
pub const VAD_OFFLINE_HANGOVER_MS: u64 = 450;
pub const VAD_CONTINUOUS_SILENCE_MS: u64 = 900;
pub const VAD_STREAMING_HANGOVER_MS: u64 = 1650;
pub const VAD_ONSET_MS: u64 = 60;

pub const fn frames_for_duration_ms(duration_ms: u64, frame_samples: usize) -> usize {
    assert!(frame_samples > 0, "VAD frame size must be non-zero");
    let numerator = duration_ms * SAMPLE_RATE as u64;
    let denominator = frame_samples as u64 * 1000;
    numerator.div_ceil(denominator) as usize
}

pub enum VadFrame<'a> {
    Speech(&'a [f32]),
    Noise,
}

impl<'a> VadFrame<'a> {
    #[inline]
    pub fn is_speech(&self) -> bool {
        matches!(self, VadFrame::Speech(_))
    }
}

#[derive(Debug, Clone, Copy)]
pub struct VadTailReport {
    pub withheld_frames: usize,
    pub withheld_voiced_frames: usize,
    pub in_speech: bool,
    pub onset_counter: usize,
    pub hangover_counter: usize,
}

pub trait VoiceActivityDetector: Send + Sync {
    fn push_frame<'a>(&'a mut self, frame: &'a [f32]) -> Result<VadFrame<'a>, String>;
    fn frame_samples(&self) -> usize;
    fn is_voice(&mut self, frame: &[f32]) -> Result<bool, String> {
        Ok(self.push_frame(frame)?.is_speech())
    }
    fn set_hangover_frames(&mut self, _frames: usize) {}
    fn tail_report(&self) -> Option<VadTailReport> {
        None
    }
    fn reset(&mut self) {}
    fn backend_name(&self) -> &'static str;
}

/// Optional per-frame probability scorer used by long-form chunking.
pub trait SpeechScorer: VoiceActivityDetector {
    fn score(&mut self, frames: &[f32]) -> Result<Vec<f32>, String>;
}

/// Pure-Rust neural/GMM VAD (`earshot` crate), 16 kHz / 16 ms (256 samples/frame).
pub struct EarshotVad {
    engine: Box<earshot::Detector>,
    threshold: f32,
    clamped_frame: [f32; 256],
}

impl EarshotVad {
    pub const FRAME_SAMPLES: usize = 256; // 16 ms @ 16 kHz

    pub fn new(threshold: f32) -> Self {
        Self {
            engine: earshot::Detector::default_boxed(),
            threshold: threshold.clamp(0.05, 0.95),
            clamped_frame: [0.0; 256],
        }
    }

    fn score_frame(&mut self, frame: &[f32]) -> Result<f32, String> {
        if frame.len() != Self::FRAME_SAMPLES {
            return Err(format!(
                "EarshotVad expected {} samples, got {}",
                Self::FRAME_SAMPLES,
                frame.len()
            ));
        }
        if frame.iter().any(|s| !s.is_finite()) {
            return Err("EarshotVad received non-finite audio sample".to_string());
        }
        if frame.iter().all(|s| (-1.0..=1.0).contains(s)) {
            Ok(self.engine.predict_f32(frame))
        } else {
            for (dst, &src) in self.clamped_frame.iter_mut().zip(frame.iter()) {
                *dst = src.clamp(-1.0, 1.0);
            }
            Ok(self.engine.predict_f32(&self.clamped_frame))
        }
    }
}

impl VoiceActivityDetector for EarshotVad {
    fn push_frame<'a>(&'a mut self, frame: &'a [f32]) -> Result<VadFrame<'a>, String> {
        if self.score_frame(frame)? >= self.threshold {
            Ok(VadFrame::Speech(frame))
        } else {
            Ok(VadFrame::Noise)
        }
    }

    fn frame_samples(&self) -> usize {
        Self::FRAME_SAMPLES
    }

    fn reset(&mut self) {
        self.engine.reset();
    }

    fn backend_name(&self) -> &'static str {
        "earshot"
    }
}

impl SpeechScorer for EarshotVad {
    fn score(&mut self, frames: &[f32]) -> Result<Vec<f32>, String> {
        if !frames.len().is_multiple_of(Self::FRAME_SAMPLES) {
            return Err(format!(
                "expected whole {}-sample frames, got {}",
                Self::FRAME_SAMPLES,
                frames.len()
            ));
        }
        let mut probs = Vec::with_capacity(frames.len() / Self::FRAME_SAMPLES);
        for chunk in frames.chunks_exact(Self::FRAME_SAMPLES) {
            probs.push(self.score_frame(chunk)?);
        }
        Ok(probs)
    }
}

struct BufferedFrame {
    samples: Vec<f32>,
    emitted: bool,
    voiced: bool,
}

/// Smoothing wrapper over any `VoiceActivityDetector` with pre-roll, onset confirmation, and hangover tail.
pub struct SmoothedVad {
    inner_vad: Box<dyn VoiceActivityDetector>,
    prefill_frames: usize,
    hangover_frames: usize,
    onset_frames: usize,
    frame_buffer: VecDeque<BufferedFrame>,
    hangover_counter: usize,
    onset_counter: usize,
    in_speech: bool,
    temp_out: Vec<f32>,
}

impl SmoothedVad {
    pub fn new(
        inner_vad: Box<dyn VoiceActivityDetector>,
        prefill_frames: usize,
        hangover_frames: usize,
        onset_frames: usize,
    ) -> Self {
        Self {
            inner_vad,
            prefill_frames,
            hangover_frames,
            onset_frames,
            frame_buffer: VecDeque::new(),
            hangover_counter: 0,
            onset_counter: 0,
            in_speech: false,
            temp_out: Vec::new(),
        }
    }

    pub fn with_offline_profile(inner_vad: Box<dyn VoiceActivityDetector>) -> Self {
        let fs = inner_vad.frame_samples();
        Self::new(
            inner_vad,
            frames_for_duration_ms(VAD_PREFILL_MS, fs),
            frames_for_duration_ms(VAD_OFFLINE_HANGOVER_MS, fs),
            frames_for_duration_ms(VAD_ONSET_MS, fs),
        )
    }

    pub fn with_continuous_profile(inner_vad: Box<dyn VoiceActivityDetector>) -> Self {
        let fs = inner_vad.frame_samples();
        Self::new(
            inner_vad,
            frames_for_duration_ms(VAD_PREFILL_MS, fs),
            frames_for_duration_ms(VAD_CONTINUOUS_SILENCE_MS, fs),
            frames_for_duration_ms(VAD_ONSET_MS, fs),
        )
    }

    pub fn is_in_speech(&self) -> bool {
        self.in_speech
    }

    fn mark_last_emitted(&mut self) {
        if let Some(frame) = self.frame_buffer.back_mut() {
            frame.emitted = true;
        }
    }
}

impl VoiceActivityDetector for SmoothedVad {
    fn push_frame<'a>(&'a mut self, frame: &'a [f32]) -> Result<VadFrame<'a>, String> {
        self.frame_buffer.push_back(BufferedFrame {
            samples: frame.to_vec(),
            emitted: false,
            voiced: false,
        });
        while self.frame_buffer.len() > self.prefill_frames + 1 {
            self.frame_buffer.pop_front();
        }

        let is_voice = self.inner_vad.is_voice(frame)?;
        if let Some(last) = self.frame_buffer.back_mut() {
            last.voiced = is_voice;
        }

        match (self.in_speech, is_voice) {
            (false, true) => {
                self.onset_counter += 1;
                if self.onset_counter >= self.onset_frames {
                    self.in_speech = true;
                    self.hangover_counter = self.hangover_frames;
                    self.onset_counter = 0;

                    self.temp_out.clear();
                    for buffered in self.frame_buffer.iter_mut().filter(|f| !f.emitted) {
                        self.temp_out.extend_from_slice(&buffered.samples);
                        buffered.emitted = true;
                    }
                    Ok(VadFrame::Speech(&self.temp_out))
                } else {
                    Ok(VadFrame::Noise)
                }
            }
            (true, true) => {
                self.hangover_counter = self.hangover_frames;
                self.mark_last_emitted();
                Ok(VadFrame::Speech(frame))
            }
            (true, false) => {
                if self.hangover_counter > 0 {
                    self.hangover_counter -= 1;
                    self.mark_last_emitted();
                    Ok(VadFrame::Speech(frame))
                } else {
                    self.in_speech = false;
                    Ok(VadFrame::Noise)
                }
            }
            (false, false) => {
                self.onset_counter = 0;
                Ok(VadFrame::Noise)
            }
        }
    }

    fn frame_samples(&self) -> usize {
        self.inner_vad.frame_samples()
    }

    fn set_hangover_frames(&mut self, frames: usize) {
        self.hangover_frames = frames;
    }

    fn tail_report(&self) -> Option<VadTailReport> {
        let mut withheld_frames = 0;
        let mut withheld_voiced_frames = 0;
        for frame in self
            .frame_buffer
            .iter()
            .rev()
            .take_while(|f| !f.emitted)
        {
            withheld_frames += 1;
            if frame.voiced {
                withheld_voiced_frames += 1;
            }
        }
        Some(VadTailReport {
            withheld_frames,
            withheld_voiced_frames,
            in_speech: self.in_speech,
            onset_counter: self.onset_counter,
            hangover_counter: self.hangover_counter,
        })
    }

    fn reset(&mut self) {
        self.inner_vad.reset();
        self.frame_buffer.clear();
        self.hangover_counter = 0;
        self.onset_counter = 0;
        self.in_speech = false;
        self.temp_out.clear();
    }

    fn backend_name(&self) -> &'static str {
        self.inner_vad.backend_name()
    }
}

/// Filters a whole 16 kHz mono buffer through `SmoothedVad`, returning only active speech frames
/// (with pre-roll and hangover preserved).
pub fn filter_speech_pcm(vad: &mut SmoothedVad, pcm: &[f32]) -> Result<Vec<f32>, String> {
    let frame_len = vad.frame_samples();
    let mut out = Vec::new();
    let mut padded = vec![0.0f32; frame_len];

    for chunk in pcm.chunks(frame_len) {
        let frame: &[f32] = if chunk.len() == frame_len {
            chunk
        } else {
            padded.fill(0.0);
            padded[..chunk.len()].copy_from_slice(chunk);
            &padded
        };
        if let VadFrame::Speech(samples) = vad.push_frame(frame)? {
            out.extend_from_slice(samples);
        }
    }

    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct ScriptedVad {
        script: VecDeque<bool>,
    }

    impl VoiceActivityDetector for ScriptedVad {
        fn push_frame<'a>(&'a mut self, frame: &'a [f32]) -> Result<VadFrame<'a>, String> {
            if self.script.pop_front().unwrap_or(false) {
                Ok(VadFrame::Speech(frame))
            } else {
                Ok(VadFrame::Noise)
            }
        }
        fn frame_samples(&self) -> usize {
            4
        }
        fn backend_name(&self) -> &'static str {
            "scripted"
        }
    }

    #[test]
    fn smoothed_vad_prefills_and_holds_hangover() {
        let inner = Box::new(ScriptedVad {
            script: VecDeque::from([false, false, true, true, false, false, false]),
        });
        let mut vad = SmoothedVad::new(inner, 2, 1, 2);

        // 2 silence frames
        assert!(!vad.push_frame(&[0.1; 4]).unwrap().is_speech());
        assert!(!vad.push_frame(&[0.2; 4]).unwrap().is_speech());
        // 1st voiced frame (onset=2, so withheld)
        assert!(!vad.push_frame(&[0.3; 4]).unwrap().is_speech());
        // 2nd voiced frame confirms onset and emits prefill + buffered voiced frames
        match vad.push_frame(&[0.4; 4]).unwrap() {
            VadFrame::Speech(s) => assert_eq!(s.len(), 12), // 2 prefill/buffered + current
            VadFrame::Noise => panic!("expected speech"),
        }
        // Hangover=1 keeps 1 trailing unvoiced frame
        assert!(vad.push_frame(&[0.5; 4]).unwrap().is_speech());
        // Next unvoiced drops to Noise
        assert!(!vad.push_frame(&[0.6; 4]).unwrap().is_speech());
    }

    #[test]
    fn earshot_vad_rejects_digital_silence() {
        let mut vad = SmoothedVad::with_offline_profile(Box::new(EarshotVad::new(0.5)));
        let silence = vec![0.0f32; 16_000];
        let out = filter_speech_pcm(&mut vad, &silence).unwrap();
        assert!(out.is_empty());
    }
}
