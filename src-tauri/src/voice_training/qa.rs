use std::{
    fs,
    path::{Path, PathBuf},
};

use base64::{Engine, engine::general_purpose::STANDARD};

use crate::{
    audio::encode_pcm_s16le_wav_bytes,
    audiocpp::{AudioCppRuntimeOverrides, AudioCppState, client::AudioCppSpeechOptions},
};

use super::{
    QaCandidateInput, QaCandidateScore, QaSampleObservation, QaSweepCandidateResult,
    QaSweepRequest, dataset::cosine_similarity,
};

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
        let avg_acoustic_score =
            (acoustic_count > 0).then(|| acoustic_sum / acoustic_count as f32);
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

/// Discovers LoRA adapter `.safetensors` files inside `output_dir`, preferring
/// `lora_weights.safetensors` files sorted newest-first / lexicographically.
pub fn discover_lora_adapters(output_dir: &Path, max_count: usize) -> Vec<PathBuf> {
    let mut found = Vec::new();
    fn walk(dir: &Path, out: &mut Vec<PathBuf>) {
        let Ok(entries) = fs::read_dir(dir) else {
            return;
        };
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                let name = p
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or_default();
                if name != "qa_previews" {
                    walk(&p, out);
                }
            } else if let Some(ext) = p.extension().and_then(|e| e.to_str())
                && ext.eq_ignore_ascii_case("safetensors")
            {
                out.push(p);
            }
        }
    }
    walk(output_dir, &mut found);
    found.sort_by(|a, b| {
        let a_pref = a
            .file_name()
            .and_then(|n| n.to_str())
            .is_some_and(|n| n == "lora_weights.safetensors");
        let b_pref = b
            .file_name()
            .and_then(|n| n.to_str())
            .is_some_and(|n| n == "lora_weights.safetensors");
        b_pref.cmp(&a_pref).then_with(|| b.cmp(a))
    });
    found.truncate(max_count.max(1));
    found
}

/// Default short evaluation sentences per language (with diacritics/numerals where relevant).
pub fn default_qa_sentences(language: Option<&str>) -> Vec<String> {
    match language
        .unwrap_or("en")
        .trim()
        .to_ascii_lowercase()
        .as_str()
    {
        "pl" => vec![
            "Wieczorem przy ulicy Lipowej zapala się dwanaście starych latarni.".to_string(),
            "Nie wiem, czy to dobry pomysł, ale nie mamy już innego wyjścia.".to_string(),
        ],
        "de" => vec![
            "Am Abend gehen entlang der Straße zwölf alte Laternen an.".to_string(),
            "Ich weiß nicht, ob das klappt, aber wir müssen es versuchen.".to_string(),
        ],
        "ar" => vec![
            "في المساء تضيء المصابيح القديمة على طول الشارع الهادئ.".to_string(),
            "لا أعرف إن كان هذا القرار صحيحاً، لكن علينا المحاولة.".to_string(),
        ],
        _ => vec![
            "Evening settles quietly as twelve old streetlamps flicker on along the road."
                .to_string(),
            "I am not sure if this will work, but we have run out of time.".to_string(),
        ],
    }
}

/// Runs an automated checkpoint × `lora_scale` sweep through `audio.cpp` (`synthesize` →
/// `Qwen3-ASR` → optional `ReDimNet2+`) and returns ranked candidates with A/B WAV previews.
pub fn run_qa_sweep(
    req: &QaSweepRequest,
    audiocpp: &AudioCppState,
    settings_manager: Option<&std::sync::Arc<crate::config::SettingsManager>>,
) -> Result<Vec<QaSweepCandidateResult>, String> {
    let out_dir = PathBuf::from(req.output_dir.trim());
    if !out_dir.is_dir() {
        return Err(format!(
            "LoRA output directory does not exist: {}",
            out_dir.display()
        ));
    }
    let adapters = discover_lora_adapters(&out_dir, req.max_adapters.unwrap_or(3));
    if adapters.is_empty() {
        return Err(format!(
            "No .safetensors LoRA adapters found inside {}",
            out_dir.display()
        ));
    }

    let scales: Vec<f32> = if req.lora_scales.is_empty() {
        vec![0.5, 0.75, 1.0]
    } else {
        req.lora_scales
            .iter()
            .copied()
            .filter(|v| v.is_finite() && *v > 0.0 && *v <= 1.5)
            .collect()
    };
    let sentences: Vec<String> = if req.test_sentences.is_empty() {
        default_qa_sentences(req.language.as_deref())
    } else {
        req.test_sentences
            .iter()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect()
    };
    let previews_dir = out_dir.join("qa_previews");
    fs::create_dir_all(&previews_dir)
        .map_err(|e| format!("Failed creating qa_previews dir: {e}"))?;

    let ref_path_clean = req
        .reference_audio_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let ref_embedding = if let Some(rp) = ref_path_clean {
        fs::read(rp).ok().and_then(|bytes| {
            audiocpp
                .lock()
                .ok()?
                .speaker_embedding(&req.speaker_model, &bytes, None, None)
                .ok()
        })
    } else {
        None
    };

    let lang_opt = req
        .language
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("auto"));

    let mut inputs = Vec::new();
    let mut extras: Vec<(Option<String>, Option<String>, Vec<String>)> = Vec::new();

    for adapter in &adapters {
        let adapter_str = adapter.to_string_lossy().into_owned();
        let adapter_label = adapter
            .parent()
            .and_then(|p| p.file_name())
            .and_then(|n| n.to_str())
            .unwrap_or("adapter")
            .to_string();

        for &scale in &scales {
            let cand_id = format!("{adapter_label}@scale_{scale:.2}");
            let mut observations = Vec::new();
            let mut warnings = Vec::new();
            let mut preview_path = None;
            let mut preview_b64 = None;

            for (s_idx, sentence) in sentences.iter().enumerate() {
                let synth_res = audiocpp
                    .lock()
                    .map_err(|_| "audio.cpp mutex poisoned".to_string())?
                    .synthesize_with_options(
                        &req.model_id,
                        sentence,
                        &AudioCppSpeechOptions {
                            voice: None,
                            voice_ref: ref_path_clean,
                            reference_text: req.reference_text.as_deref(),
                            language: lang_opt,
                            lora_path: Some(&adapter_str),
                            lora_scale: Some(scale),
                            ..Default::default()
                        },
                        AudioCppRuntimeOverrides {
                            cpu_expert_layers: None,
                            backend_override: None,
                            drama_model_override: None,
                            device_id: None,
                        },
                    );
                let (pcm, sr) = match synth_res {
                    Ok(pair) => pair,
                    Err(err) => {
                        warnings.push(format!("Synth failed on sentence {}: {err}", s_idx + 1));
                        observations.push(QaSampleObservation {
                            expected_text: sentence.clone(),
                            transcribed_text: String::new(),
                            duration_sec: 0.0,
                            speaker_similarity: 0.0,
                            acoustic_score: None,
                        });
                        continue;
                    }
                };
                let duration_sec = (pcm.len() / 2) as f32 / sr.max(1) as f32;
                let wav_bytes = encode_pcm_s16le_wav_bytes(&pcm, sr)?;
                let wav_path = previews_dir.join(format!(
                    "{}_{:.2}_s{}.wav",
                    adapter_label.replace(|c: char| !c.is_ascii_alphanumeric(), "_"),
                    scale,
                    s_idx + 1
                ));
                let _ = fs::write(&wav_path, &wav_bytes);
                if s_idx == 0 {
                    preview_path = Some(wav_path.to_string_lossy().into_owned());
                    preview_b64 = Some(STANDARD.encode(&wav_bytes));
                }

                let effective_asr =
                    super::resolve_effective_asr_model(&req.asr_model, lang_opt, settings_manager);
                let transcribed = super::transcribe_clip_with_asr(
                    &wav_path,
                    &effective_asr,
                    lang_opt,
                    audiocpp,
                    settings_manager,
                )
                .unwrap_or_default();

                let spk_sim = if let Some(ref ref_emb) = ref_embedding {
                    audiocpp
                        .lock()
                        .ok()
                        .and_then(|mut s| {
                            s.speaker_embedding(&req.speaker_model, &wav_bytes, None, None)
                                .ok()
                        })
                        .and_then(|emb| cosine_similarity(ref_emb, &emb))
                        .unwrap_or(0.0)
                } else {
                    0.75
                };

                observations.push(QaSampleObservation {
                    expected_text: sentence.clone(),
                    transcribed_text: transcribed,
                    duration_sec,
                    speaker_similarity: spk_sim,
                    acoustic_score: None,
                });
            }

            inputs.push(QaCandidateInput {
                id: cand_id,
                lora_path: adapter_str.clone(),
                lora_scale: scale,
                samples: observations,
                base_acoustic_score: None,
            });
            extras.push((preview_path, preview_b64, warnings));
        }
    }

    let scores = score_candidates(&inputs);
    let mut results = Vec::with_capacity(scores.len());
    for sc in scores {
        let idx = inputs.iter().position(|c| c.id == sc.id).unwrap_or(0);
        let (preview_audio_path, preview_audio_base64, warnings) = extras
            .get(idx)
            .cloned()
            .unwrap_or((None, None, Vec::new()));
        results.push(QaSweepCandidateResult {
            score: sc,
            preview_audio_path,
            preview_audio_base64,
            warnings,
        });
    }

    Ok(results)
}

#[cfg(test)]
mod tests {
    use super::*;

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

    #[test]
    fn discovers_lora_safetensors_and_skips_qa_previews() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let step_dir = tmp.path().join("step_500");
        let qa_dir = tmp.path().join("qa_previews");
        fs::create_dir_all(&step_dir).expect("mkdir step");
        fs::create_dir_all(&qa_dir).expect("mkdir qa");
        let target = step_dir.join("lora_weights.safetensors");
        fs::write(&target, b"dummy").expect("write");
        fs::write(qa_dir.join("ignored.safetensors"), b"dummy").expect("write");

        let found = discover_lora_adapters(tmp.path(), 5);
        assert_eq!(found, vec![target]);
    }
}
