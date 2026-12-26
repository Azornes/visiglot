//! Long-form chunking: splits >40s audio at VAD-detected pauses (~30s target)
//! so accuracy never degrades on long dictations or audio files.

use std::ops::Range;

use crate::speech::vad::{SAMPLE_RATE, SpeechScorer};

const TARGET_SECONDS: f64 = 30.0;
pub const MAX_CHUNK_SAMPLES: usize = 40 * SAMPLE_RATE;
pub const MIN_CHUNK_SAMPLES: usize = 5 * SAMPLE_RATE;
const LOOKAHEAD_SAMPLES: usize = MIN_CHUNK_SAMPLES;

const THRESHOLD: f32 = 0.5;
const NEG_THRESHOLD: f32 = 0.35;
const MIN_SPEECH_SAMPLES: usize = 250 * SAMPLE_RATE / 1000;
const MIN_SILENCE_SAMPLES: usize = 100 * SAMPLE_RATE / 1000;
const SPEECH_PAD_SAMPLES: usize = 30 * SAMPLE_RATE / 1000;

fn speech_segments(probs: &[f32], frame_samples: usize, samples: usize) -> Vec<Range<usize>> {
    let mut segments: Vec<Range<usize>> = Vec::new();
    let mut triggered = false;
    let mut start = 0;
    let mut temp_end: Option<usize> = None;

    for (i, &prob) in probs.iter().enumerate() {
        let at = i * frame_samples;
        if prob >= THRESHOLD {
            temp_end = None;
            if !triggered {
                triggered = true;
                start = at;
            }
            continue;
        }
        if prob < NEG_THRESHOLD && triggered {
            let end = *temp_end.get_or_insert(at);
            if at - end < MIN_SILENCE_SAMPLES {
                continue;
            }
            if end - start > MIN_SPEECH_SAMPLES {
                segments.push(start..end);
            }
            triggered = false;
            temp_end = None;
        }
    }
    if triggered && samples.saturating_sub(start) > MIN_SPEECH_SAMPLES {
        segments.push(start..samples);
    }

    for i in 0..segments.len() {
        if i == 0 {
            segments[0].start = segments[0].start.saturating_sub(SPEECH_PAD_SAMPLES);
        }
        if i + 1 == segments.len() {
            segments[i].end = (segments[i].end + SPEECH_PAD_SAMPLES).min(samples);
            continue;
        }
        let silence = segments[i + 1].start - segments[i].end;
        let pad = if silence < 2 * SPEECH_PAD_SAMPLES {
            silence / 2
        } else {
            SPEECH_PAD_SAMPLES
        };
        segments[i].end = (segments[i].end + pad).min(samples);
        segments[i + 1].start = segments[i + 1].start.saturating_sub(pad);
    }
    segments
}

#[derive(Debug, Clone, Copy)]
struct CutCandidate {
    cut: usize,
    gap_seconds: f64,
}

fn cut_candidates(segments: &[Range<usize>], samples: usize) -> Vec<CutCandidate> {
    let mut candidates = Vec::new();
    let mut silence_start = 0;
    for segment in segments
        .iter()
        .cloned()
        .chain(std::iter::once(samples..samples))
    {
        if segment.start > silence_start {
            candidates.push(CutCandidate {
                cut: (silence_start + segment.start) / 2,
                gap_seconds: (segment.start - silence_start) as f64 / SAMPLE_RATE as f64,
            });
        }
        silence_start = silence_start.max(segment.end);
    }
    candidates
}

fn plan_cuts(candidates: &[CutCandidate], samples: usize, from: usize) -> Vec<usize> {
    let mut cuts = Vec::new();
    let mut start = from;
    let mut first = 0;

    while samples - start > MAX_CHUNK_SAMPLES {
        while first < candidates.len() && candidates[first].cut < start + MIN_CHUNK_SAMPLES {
            first += 1;
        }
        let mut best: Option<(usize, f64)> = None;
        let mut fallback: Option<(usize, f64)> = None;
        for c in candidates[first..]
            .iter()
            .take_while(|c| c.cut <= start + MAX_CHUNK_SAMPLES)
        {
            let pos = (c.cut - start) as f64 / SAMPLE_RATE as f64;
            let off_target = if pos > TARGET_SECONDS {
                0.1 * (pos - TARGET_SECONDS)
            } else {
                0.05 * (TARGET_SECONDS - pos)
            };
            let score = c.gap_seconds.min(1.0) - off_target;
            if samples - c.cut >= MIN_CHUNK_SAMPLES && best.is_none_or(|(_, b)| score > b) {
                best = Some((c.cut, score));
            }
            if fallback.is_none_or(|(_, f)| score > f) {
                fallback = Some((c.cut, score));
            }
        }
        let hard_cut = if samples - start < MAX_CHUNK_SAMPLES + MIN_CHUNK_SAMPLES {
            start + (samples - start) / 2
        } else {
            start + MAX_CHUNK_SAMPLES
        };
        start = best.or(fallback).map_or(hard_cut, |(cut, _)| cut);
        cuts.push(start);
    }
    cuts
}

pub type MakeScorer = Box<dyn Fn() -> Result<Box<dyn SpeechScorer>, String> + Send>;

pub struct Chunker {
    make_scorer: MakeScorer,
    scorer: Option<Box<dyn SpeechScorer>>,
    frame_samples: usize,
    uncut: bool,
    pending: Vec<f32>,
    probs: Vec<f32>,
    start: usize,
    len: usize,
}

impl Chunker {
    pub fn new(make_scorer: MakeScorer) -> Self {
        Self {
            make_scorer,
            scorer: None,
            frame_samples: 0,
            uncut: false,
            pending: Vec::new(),
            probs: Vec::new(),
            start: 0,
            len: 0,
        }
    }

    pub fn push(&mut self, pcm: impl Into<Vec<f32>>) -> Vec<Vec<f32>> {
        let pcm = pcm.into();
        self.len += pcm.len();
        if self.pending.is_empty() {
            self.pending = pcm;
        } else {
            self.pending.extend_from_slice(&pcm);
        }
        if self.uncut || self.len - self.start <= MAX_CHUNK_SAMPLES + LOOKAHEAD_SAMPLES {
            return Vec::new();
        }
        let scored = match self.score(false) {
            Ok(s) => s,
            Err(_) => {
                self.uncut = true;
                return Vec::new();
            }
        };
        let segments = speech_segments(&self.probs, self.frame_samples, scored);
        if segments.last().map(|s| s.end) != Some(scored) {
            return Vec::new();
        }
        let cuts = plan_cuts(&cut_candidates(&segments, scored), scored, self.start);
        let mut chunks = Vec::new();
        for cut in cuts {
            if scored - self.start <= MAX_CHUNK_SAMPLES + LOOKAHEAD_SAMPLES {
                break;
            }
            chunks.push(self.take_until(cut));
        }
        chunks
    }

    pub fn finish(&mut self) -> Vec<Vec<f32>> {
        let mut chunks = Vec::new();
        if !self.uncut && self.len - self.start > MAX_CHUNK_SAMPLES {
            if self.score(true).is_ok() {
                let segments = speech_segments(&self.probs, self.frame_samples, self.len);
                let cuts = plan_cuts(&cut_candidates(&segments, self.len), self.len, self.start);
                for cut in cuts {
                    chunks.push(self.take_until(cut));
                }
            } else {
                self.uncut = true;
            }
        }
        if self.len > self.start {
            chunks.push(self.take_until(self.len));
        }
        chunks
    }

    fn score(&mut self, pad_last: bool) -> Result<usize, String> {
        if self.scorer.is_none() {
            let scorer = (self.make_scorer)()?;
            self.frame_samples = scorer.frame_samples();
            self.scorer = Some(scorer);
        }
        let scorer = self.scorer.as_mut().unwrap();
        let frame = self.frame_samples;
        let scored = self.probs.len() * frame;
        let from = scored - self.start;
        let tail = self.pending.len() - from;
        let whole = (tail / frame) * frame;
        if whole > 0 {
            let new_probs = scorer.score(&self.pending[from..from + whole])?;
            self.probs.extend(new_probs);
        }
        if pad_last && tail > whole {
            let mut last_frame = vec![0.0f32; frame];
            last_frame[..tail - whole].copy_from_slice(&self.pending[from + whole..]);
            let new_probs = scorer.score(&last_frame)?;
            self.probs.extend(new_probs);
        }
        Ok((self.probs.len() * frame).min(self.len))
    }

    fn take_until(&mut self, end: usize) -> Vec<f32> {
        let take = end - self.start;
        let mut chunk = self.pending.split_off(take);
        std::mem::swap(&mut chunk, &mut self.pending);
        self.start = end;
        chunk
    }
}

pub fn chunk_audio(pcm: Vec<f32>, make_scorer: MakeScorer) -> Vec<Vec<f32>> {
    if pcm.len() <= MAX_CHUNK_SAMPLES {
        return if pcm.is_empty() { vec![] } else { vec![pcm] };
    }
    let mut chunker = Chunker::new(make_scorer);
    let mut chunks = chunker.push(pcm);
    chunks.extend(chunker.finish());
    chunks
}

pub fn join_transcripts(parts: &[&str]) -> String {
    parts
        .iter()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::speech::vad::EarshotVad;

    #[test]
    fn short_audio_stays_single_chunk() {
        let pcm = vec![0.1f32; 10 * SAMPLE_RATE];
        let chunks = chunk_audio(pcm, Box::new(|| Ok(Box::new(EarshotVad::new(0.5)))));
        assert_eq!(chunks.len(), 1);
        assert_eq!(chunks[0].len(), 10 * SAMPLE_RATE);
    }

    #[test]
    fn long_audio_splits_into_bounded_chunks() {
        // 90 seconds of synthetic audio
        let pcm = vec![0.0f32; 90 * SAMPLE_RATE];
        let chunks = chunk_audio(pcm, Box::new(|| Ok(Box::new(EarshotVad::new(0.5)))));
        assert!(chunks.len() >= 3);
        let total: usize = chunks.iter().map(|c| c.len()).sum();
        assert_eq!(total, 90 * SAMPLE_RATE);
        for c in chunks {
            assert!(c.len() <= MAX_CHUNK_SAMPLES);
        }
    }
}
