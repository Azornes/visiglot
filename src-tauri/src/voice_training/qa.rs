use super::{QaCandidateInput, QaCandidateScore};

fn tokenize_words(text: &str) -> Vec<String> {
    text.chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '\'' {
                c.to_lowercase().next().unwrap_or(c)
            } else {
                ' '
            }
        })
        .collect::<String>()
        .split_whitespace()
        .map(ToOwned::to_owned)
        .collect()
}

/// Computes word error rate (WER) between expected reference and ASR hypothesis.
/// If hypothesis is empty while expected is non-empty, returns `1.0` (100% penalty)
/// to avoid survivor bias from silent or collapsed generations.
pub fn compute_wer(expected: &str, hypothesis: &str) -> f32 {
    let ref_words = tokenize_words(expected);
    let hyp_words = tokenize_words(hypothesis);
    if ref_words.is_empty() {
        return 0.0;
    }
    if hyp_words.is_empty() {
        return 1.0;
    }

    let n = ref_words.len();
    let m = hyp_words.len();
    let mut prev: Vec<usize> = (0..=m).collect();
    let mut curr = vec![0usize; m + 1];

    for i in 1..=n {
        curr[0] = i;
        for j in 1..=m {
            let cost = usize::from(ref_words[i - 1] != hyp_words[j - 1]);
            curr[j] = (prev[j] + 1).min(curr[j - 1] + 1).min(prev[j - 1] + cost);
        }
        std::mem::swap(&mut prev, &mut curr);
    }

    (prev[m] as f32 / n as f32).min(1.0)
}

/// Returns `true` if the generated utterance finished cleanly (last expected word appears near
/// the end of the hypothesis and speaking pace is within plausible bounds).
pub fn is_utterance_complete(expected: &str, hypothesis: &str, duration_sec: f32) -> bool {
    let ref_words = tokenize_words(expected);
    let hyp_words = tokenize_words(hypothesis);
    if ref_words.is_empty() {
        return true;
    }
    if hyp_words.is_empty() || duration_sec <= 0.1 {
        return false;
    }
    let last_ref = &ref_words[ref_words.len() - 1];
    let tail_window = hyp_words.len().min(3);
    let tail_matches = hyp_words[hyp_words.len() - tail_window..]
        .iter()
        .any(|w| w == last_ref);
    let sec_per_word = duration_sec / ref_words.len().max(1) as f32;
    tail_matches && (0.15..=1.25).contains(&sec_per_word)
}

/// Evaluates and ranks candidate checkpoints / `lora_scale` combinations using the composite
/// score `0.50 * SPK_SIM + 0.35 * (1 - WER_CLIP) + 0.15 * Acoustic` with hard gates.
pub fn score_candidates(candidates: &[QaCandidateInput]) -> Vec<QaCandidateScore> {
    let mut results = Vec::with_capacity(candidates.len());

    for cand in candidates {
        let count = cand.samples.len().max(1) as f32;
        let mut wer_values = Vec::with_capacity(cand.samples.len());
        let mut complete_count = 0usize;
        let mut sim_sum = 0.0_f32;
        let mut acoustic_sum = 0.0_f32;
        let mut acoustic_count = 0usize;

        for s in &cand.samples {
            wer_values.push(compute_wer(&s.expected_text, &s.transcribed_text));
            if is_utterance_complete(&s.expected_text, &s.transcribed_text, s.duration_sec) {
                complete_count += 1;
            }
            sim_sum += s.speaker_similarity.clamp(0.0, 1.0);
            if let Some(ac) = s.acoustic_score {
                acoustic_sum += ac;
                acoustic_count += 1;
            }
        }

        let wer_clip = if wer_values.is_empty() {
            1.0
        } else {
            wer_values.iter().sum::<f32>() / wer_values.len() as f32
        };
        let mut sorted_wer = wer_values.clone();
        sorted_wer.sort_by(|a, b| a.total_cmp(b));
        let wer_tail = if sorted_wer.is_empty() {
            1.0
        } else {
            let idx = ((sorted_wer.len() - 1) * 50) / 100;
            sorted_wer[idx]
        };

        let completion_rate = complete_count as f32 / count;
        let avg_speaker_similarity = sim_sum / count;
        let avg_acoustic_score = (acoustic_count > 0).then(|| acoustic_sum / acoustic_count as f32);
        let acoustic_norm = avg_acoustic_score
            .map(|v| (v / 5.0).clamp(0.0, 1.0))
            .unwrap_or(avg_speaker_similarity);

        let mut gate_reasons = Vec::new();
        if completion_rate < 0.95 {
            gate_reasons.push(format!(
                "completion_rate {:.0}% < 95%",
                completion_rate * 100.0
            ));
        }
        if wer_tail > 0.10 {
            gate_reasons.push(format!("wer_tail {:.1}% > 10%", wer_tail * 100.0));
        }
        if let (Some(base), Some(avg)) = (cand.base_acoustic_score, avg_acoustic_score)
            && (base - avg) > 0.4
        {
            gate_reasons.push(format!("acoustic drop {:.2} > 0.40", base - avg));
        }

        let composite_score =
            0.50 * avg_speaker_similarity + 0.35 * (1.0 - wer_clip) + 0.15 * acoustic_norm;

        results.push(QaCandidateScore {
            id: cand.id.clone(),
            lora_path: cand.lora_path.clone(),
            lora_scale: cand.lora_scale,
            wer_clip,
            wer_tail,
            completion_rate,
            avg_speaker_similarity,
            avg_acoustic_score,
            composite_score,
            passed_hard_gate: gate_reasons.is_empty(),
            gate_reasons,
        });
    }

    results.sort_by(|a, b| {
        b.passed_hard_gate
            .cmp(&a.passed_hard_gate)
            .then_with(|| b.composite_score.total_cmp(&a.composite_score))
    });
    results
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::voice_training::QaSampleObservation;

    #[test]
    fn computes_wer_with_empty_hypothesis_penalty() {
        assert!((compute_wer("Witaj świecie", "witaj świecie!") - 0.0).abs() < 1e-5);
        assert!((compute_wer("Witaj świecie", "") - 1.0).abs() < 1e-5);
        assert!((compute_wer("a b c d", "a b x d") - 0.25).abs() < 1e-5);
    }

    #[test]
    fn ranks_passing_candidates_above_failed_gate() {
        let scored = score_candidates(&[
            QaCandidateInput {
                id: "collapsed".to_string(),
                lora_path: "a.safetensors".to_string(),
                lora_scale: 1.0,
                base_acoustic_score: Some(4.0),
                samples: vec![QaSampleObservation {
                    expected_text: "To jest test".to_string(),
                    transcribed_text: "".to_string(),
                    duration_sec: 1.5,
                    speaker_similarity: 0.99,
                    acoustic_score: Some(3.0),
                }],
            },
            QaCandidateInput {
                id: "winner".to_string(),
                lora_path: "b.safetensors".to_string(),
                lora_scale: 0.75,
                base_acoustic_score: Some(4.0),
                samples: vec![QaSampleObservation {
                    expected_text: "To jest test".to_string(),
                    transcribed_text: "To jest test".to_string(),
                    duration_sec: 1.6,
                    speaker_similarity: 0.86,
                    acoustic_score: Some(4.1),
                }],
            },
        ]);
        assert_eq!(scored[0].id, "winner");
        assert!(scored[0].passed_hard_gate);
        assert!(!scored[1].passed_hard_gate);
    }
}
