use std::path::Path;
use std::sync::Arc;

use chrono::Utc;
use sha2::{Digest, Sha256};
use tauri::Emitter;
use uuid::Uuid;

use crate::audio::{
    PcmFormat, analysis::analyze_audio_quality, convert_pcm_at_sample_rate, probe_duration,
    trim_leading_trailing_silence,
};
use crate::audiocpp::AudioCppState;
use crate::config::SettingsManager;
use crate::runtime_models::TtsSynthesisOptions;
use crate::tts::dubbing::{
    AudioData, clean_voice_slug, decode_tts_audio_result, reusable_cached_audio,
};
use crate::tts::prompt::{
    build_tts_prompt, format_audiocpp_prompt, prepare_speech_text_with_rules,
};
use crate::tts::{TtsManager, resolve_gemini_tts_config, synthesize_gemini_tts_audio};

use super::models::{
    AudiobookAudioTake, AudiobookGenerateSegmentRequest, AudiobookGenerationPhaseEvent,
    AudiobookSegment,
};
use super::persistence::audiobooks_audio_dir;

const MAX_TAKES_PER_SEGMENT: usize = 10;

struct PhaseNotice<'a> {
    phase: &'a str,
    model: &'a str,
    voice: Option<&'a str>,
    backend: &'a str,
    message: &'a str,
    progress: Option<f32>,
    model_loaded: Option<bool>,
    detail: Option<String>,
    chunk_index: Option<usize>,
    chunk_total: Option<usize>,
}

fn emit_phase(
    app: &tauri::AppHandle,
    req: &AudiobookGenerateSegmentRequest,
    notice: PhaseNotice<'_>,
) {
    let _ = app.emit(
        "audiobook-generation-phase",
        AudiobookGenerationPhaseEvent {
            project_id: req.project_id.clone(),
            chapter_id: req.chapter_id.clone(),
            segment_id: req.segment.id.clone(),
            phase: notice.phase.to_string(),
            model: notice.model.to_string(),
            voice: notice.voice.map(ToOwned::to_owned),
            backend: notice.backend.to_string(),
            message: notice.message.to_string(),
            progress: notice.progress,
            model_loaded: notice.model_loaded,
            detail: notice.detail,
            chunk_index: notice.chunk_index,
            chunk_total: notice.chunk_total,
        },
    );
}

fn cache_key(
    prompt: &str,
    voice: &str,
    model: &str,
    backend: &str,
    segment: &AudiobookSegment,
    options: Option<&crate::subtitles::models::DubbingTtsOptions>,
    vc_post_command: Option<&str>,
) -> String {
    let mut hasher = Sha256::new();
    hasher.update(prompt.as_bytes());
    hasher.update(b"\x1f");
    hasher.update(voice.as_bytes());
    hasher.update(b"\x1f");
    hasher.update(model.as_bytes());
    hasher.update(b"\x1f");
    hasher.update(backend.as_bytes());
    hasher.update(b"\x1f");
    hasher.update(
        segment
            .reference_audio_path
            .as_deref()
            .unwrap_or_default()
            .as_bytes(),
    );
    hasher.update(b"\x1f");
    hasher.update(
        segment
            .reference_text
            .as_deref()
            .unwrap_or_default()
            .as_bytes(),
    );
    hasher.update(b"\x1f");
    hasher.update(
        segment
            .style_prompt
            .as_deref()
            .unwrap_or_default()
            .as_bytes(),
    );
    if let Some(opts) = options
        && let Ok(json) = serde_json::to_vec(opts)
    {
        hasher.update(&json);
    }
    // Only extend the hash when isolated VC post-processing is active so
    // existing non-VC cache keys remain byte-for-byte compatible.
    if let Some(cmd) = vc_post_command.map(str::trim).filter(|s| !s.is_empty()) {
        hasher.update(b"\x1fvc:");
        hasher.update(cmd.as_bytes());
    }
    hasher
        .finalize()
        .iter()
        .take(12)
        .map(|b| format!("{b:02x}"))
        .collect()
}

pub(crate) fn annotate_segment_audio(segment: &mut AudiobookSegment, path: &Path) {
    match analyze_audio_quality(path) {
        Ok(metrics) => {
            segment.audio_duration = Some(metrics.duration);
            segment.audio_peak_db = metrics.peak_db;
            segment.audio_mean_db = metrics.mean_db;
            segment.audio_silence_ratio = metrics.silence_ratio;
            segment.audio_lufs = metrics.integrated_lufs;
            segment.audio_true_peak_db = metrics.true_peak_db;
            segment.audio_snr_db = metrics.estimated_snr_db;
            segment.audio_crest_db = metrics.crest_factor_db;
            segment.audio_clipping_ratio = metrics.clipping_ratio;
            segment.audio_hf_rolloff_ratio = metrics.hf_rolloff_ratio;
            segment.audio_acoustic_score = metrics.acoustic_quality_score;
            segment.audio_quality = Some(metrics.quality);
            segment.audio_quality_issues = metrics.issues;
        }
        Err(err) => {
            log::warn!(
                "[Audiobooks][analyze:fallback] path={} error={err}",
                path.display()
            );
            segment.audio_duration = probe_duration(path).ok();
            segment.audio_peak_db = None;
            segment.audio_mean_db = None;
            segment.audio_silence_ratio = None;
            segment.audio_lufs = None;
            segment.audio_true_peak_db = None;
            segment.audio_snr_db = None;
            segment.audio_crest_db = None;
            segment.audio_clipping_ratio = None;
            segment.audio_hf_rolloff_ratio = None;
            segment.audio_acoustic_score = None;
            segment.audio_quality = Some("warning".to_string());
            segment.audio_quality_issues = vec!["Audio analysis unavailable".to_string()];
        }
    }
}

struct TakeProvenance<'a> {
    voice: &'a str,
    backend: &'a str,
    model: &'a str,
    seed: Option<u64>,
    temperature: Option<f32>,
    style_prompt: Option<&'a str>,
}

fn push_take(segment: &mut AudiobookSegment, audio_file: &Path, meta: TakeProvenance<'_>) {
    let path_str = audio_file.to_string_lossy().to_string();
    segment.takes.retain(|t| t.audio_file != path_str);
    segment.takes.insert(
        0,
        AudiobookAudioTake {
            id: format!("take-{}", Uuid::new_v4().simple()),
            audio_file: path_str,
            audio_duration: segment.audio_duration,
            voice_name: Some(meta.voice.to_string()),
            backend: Some(meta.backend.to_string()),
            model: Some(meta.model.to_string()),
            seed: meta.seed,
            temperature: meta.temperature,
            style_prompt: meta.style_prompt.map(ToOwned::to_owned),
            asr_similarity: segment.asr_verification_score,
            asr_transcript: segment.asr_transcribed_text.clone(),
            created_at: Utc::now().to_rfc3339(),
        },
    );
    segment.takes.truncate(MAX_TAKES_PER_SEGMENT);
}

const LONG_SYNTH_SPLIT_CHARS: usize = 500;
const SPLIT_CHUNK_FADE_MS: u32 = 40;
const SPLIT_CHUNK_PAUSE_MS: u32 = 80;

/// Splits ultra-long synthesis text on sentence boundaries (falling back to whitespace)
/// so tokenizer-free engines like VoxCPM2 avoid truncation or drift on huge paragraphs.
pub(crate) fn split_long_synthesis_text(input: &str, max_chars: usize) -> Vec<String> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Vec::new();
    }
    if trimmed.chars().count() <= max_chars || max_chars < 40 {
        return vec![trimmed.to_string()];
    }

    let mut chunks = Vec::new();
    let mut current = String::new();
    let mut sentence = String::new();

    for ch in trimmed.chars() {
        sentence.push(ch);
        if matches!(ch, '.' | '!' | '?' | '…' | '\n') {
            let candidate_len = current.chars().count() + sentence.chars().count();
            if !current.is_empty() && candidate_len > max_chars {
                chunks.push(current.trim().to_string());
                current.clear();
            }
            if sentence.chars().count() > max_chars {
                // Fall back to whitespace splitting for an unbroken run-on sentence.
                let mut part = String::new();
                for word in sentence.split_whitespace() {
                    if !part.is_empty() && part.chars().count() + 1 + word.len() > max_chars {
                        chunks.push(part.trim().to_string());
                        part.clear();
                    }
                    if !part.is_empty() {
                        part.push(' ');
                    }
                    part.push_str(word);
                }
                if !part.trim().is_empty() {
                    current.push_str(part.trim());
                    current.push(' ');
                }
            } else {
                current.push_str(&sentence);
            }
            sentence.clear();
        }
    }
    if !sentence.trim().is_empty() {
        if !current.is_empty() && current.chars().count() + sentence.chars().count() > max_chars {
            chunks.push(current.trim().to_string());
            current.clear();
        }
        current.push_str(&sentence);
    }
    if !current.trim().is_empty() {
        chunks.push(current.trim().to_string());
    }
    chunks
}

fn concat_pcm16_mono_with_fade(parts: Vec<AudioData>, fade_ms: u32, pause_ms: u32) -> AudioData {
    if parts.is_empty() {
        return AudioData {
            bytes: Vec::new(),
            sample_rate: 24_000,
        };
    }
    let sample_rate = parts[0].sample_rate;
    let clamped_fade_ms = fade_ms.clamp(15, 100);
    let fade_samples = ((sample_rate as usize) * (clamped_fade_ms as usize)) / 1000;
    let pause_samples = ((sample_rate as usize) * (pause_ms.min(500) as usize)) / 1000;
    let total_parts = parts.len();
    let mut out_samples: Vec<i16> = Vec::new();
    for (idx, part) in parts.into_iter().enumerate() {
        let mut s: Vec<i16> = part
            .bytes
            .as_chunks::<2>()
            .0
            .iter()
            .map(|c| i16::from_le_bytes(*c))
            .collect();
        if s.len() > fade_samples * 2 && fade_samples > 4 {
            for i in 0..fade_samples {
                let t = (i as f32 + 0.5) / fade_samples as f32;
                let g_in = 0.5 - 0.5 * (std::f32::consts::PI * t).cos();
                let g_out = 0.5 + 0.5 * (std::f32::consts::PI * t).cos();
                s[i] = ((s[i] as f32) * g_in).round() as i16;
                let tail_idx = s.len() - fade_samples + i;
                s[tail_idx] = ((s[tail_idx] as f32) * g_out).round() as i16;
            }
        }
        out_samples.extend(s);
        if idx + 1 < total_parts && pause_samples > 0 {
            out_samples.resize(out_samples.len() + pause_samples, 0);
        }
    }
    let mut bytes = Vec::with_capacity(out_samples.len() * 2);
    for sample in out_samples {
        bytes.extend_from_slice(&sample.to_le_bytes());
    }
    AudioData { bytes, sample_rate }
}

pub(crate) async fn generate_segment_audio(
    app: &tauri::AppHandle,
    settings_manager: &Arc<SettingsManager>,
    audiocpp_backend: &AudioCppState,
    request: AudiobookGenerateSegmentRequest,
) -> Result<AudiobookSegment, String> {
    let app_settings = settings_manager.get();
    let tts_cfg = &app_settings.tts;
    let opts = request.tts_options.clone().unwrap_or_default();

    let raw_backend = request
        .backend
        .as_deref()
        .or(opts.backend.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(tts_cfg.active_provider.as_str());
    let backend = TtsManager::canonical_tts_provider(raw_backend);

    if backend == "web_speech" {
        return Err(
            "Web Speech API does not produce exportable audio files. Select a file-producing TTS engine."
                .to_string(),
        );
    }

    let voice = request
        .voice
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| {
            request
                .segment
                .voice_name
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
        })
        .unwrap_or_else(|| {
            if tts_cfg.voice.trim().is_empty() {
                "Kore"
            } else {
                tts_cfg.voice.as_str()
            }
        })
        .to_string();

    let model = request
        .model
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| match backend.as_str() {
            "gemini-tts" => {
                if tts_cfg.gemini_model.trim().is_empty() {
                    "gemini-2.5-flash-preview-tts"
                } else {
                    tts_cfg.gemini_model.as_str()
                }
            }
            "audiocpp" => {
                if tts_cfg.model.trim().is_empty() {
                    "drama-3"
                } else {
                    tts_cfg.model.as_str()
                }
            }
            other => other,
        })
        .to_string();

    let target_language = request
        .language
        .as_deref()
        .or(opts.target_language.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned)
        .or_else(|| {
            let lang = app_settings.translation.target_language.trim();
            (!lang.is_empty()).then(|| lang.to_string())
        });

    let mut segment = request.segment.clone();
    let effective_raw_text = segment
        .spoken_text_override
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(segment.text.as_str());

    let mut combined_rules = request.pronunciation_rules.clone();
    combined_rules.extend(tts_cfg.pronunciation_rules.iter().cloned());

    let speech_text = prepare_speech_text_with_rules(
        effective_raw_text,
        request.clean_text_for_speech,
        request.normalize_polish_text,
        target_language.as_deref(),
        &combined_rules,
    );
    if speech_text.trim().is_empty() {
        return Err("Segment text is empty after speech cleanup".to_string());
    }

    let effective_style_prompt = segment
        .style_prompt
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| {
            opts.style_prompt
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
        })
        .or_else(|| {
            request
                .speaker_settings
                .as_ref()
                .and_then(|s| s.director_note.as_deref().or(s.style.as_deref()))
                .map(str::trim)
                .filter(|s| !s.is_empty())
        })
        .map(ToOwned::to_owned);

    let effective_ref_audio = segment
        .reference_audio_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| {
            opts.reference_audio_path
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
        })
        .map(ToOwned::to_owned);

    let effective_ref_text = segment
        .reference_text
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| {
            opts.prompt_text
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
        })
        .map(ToOwned::to_owned);

    let prompt = if backend == "gemini-tts" {
        build_tts_prompt(&speech_text, request.speaker_settings.as_ref())
    } else if backend == "audiocpp" {
        if let Some(ref style) = effective_style_prompt {
            format_audiocpp_prompt(&speech_text, style)
        } else {
            speech_text.clone()
        }
    } else {
        speech_text.clone()
    };

    emit_phase(
        app,
        &request,
        PhaseNotice {
            phase: "starting",
            model: &model,
            voice: Some(&voice),
            backend: &backend,
            message: "Preparing synthesis...",
            progress: Some(0.1),
            model_loaded: None,
            detail: None,
            chunk_index: None,
            chunk_total: None,
        },
    );

    let vc_post_active = tts_cfg.vc_post_enabled
        && !tts_cfg.vc_post_command.trim().is_empty()
        && (!app_settings.ui.commercial_safe_mode || tts_cfg.vc_post_license_ack);
    let vc_cache_cmd = vc_post_active.then_some(tts_cfg.vc_post_command.as_str());

    let out_dir = audiobooks_audio_dir(settings_manager, &request.project_id)?;
    let key = cache_key(
        &prompt,
        &voice,
        &model,
        &backend,
        &segment,
        Some(&opts),
        vc_cache_cmd,
    );
    let output_path = out_dir.join(format!("seg_{key}_{}.mp3", clean_voice_slug(&voice)));

    if reusable_cached_audio(&output_path, request.force_regenerate) {
        segment.voice_name = Some(voice.clone());
        segment.audio_file = Some(output_path.to_string_lossy().to_string());
        segment.generation_fingerprint = Some(key);
        annotate_segment_audio(&mut segment, &output_path);
        push_take(
            &mut segment,
            &output_path,
            TakeProvenance {
                voice: &voice,
                backend: &backend,
                model: &model,
                seed: opts.seed.and_then(|s| u64::try_from(s).ok()),
                temperature: opts.temperature,
                style_prompt: effective_style_prompt.as_deref(),
            },
        );
        segment.status = "completed".to_string();
        segment.error = None;
        emit_phase(
            app,
            &request,
            PhaseNotice {
                phase: "cached",
                model: &model,
                voice: Some(&voice),
                backend: &backend,
                message: "Loaded cached audio",
                progress: Some(1.0),
                model_loaded: None,
                detail: None,
                chunk_index: None,
                chunk_total: None,
            },
        );
        return Ok(segment);
    }

    let _audiocpp_ctx_guard = if backend == "audiocpp" {
        audiocpp_backend.lock().ok().map(|server| {
            server
                .telemetry()
                .set_context(crate::audiocpp::AudioCppActiveContext {
                    model: model.clone(),
                    voice: Some(voice.clone()),
                    backend: backend.clone(),
                    target: crate::audiocpp::AudioCppTarget::Audiobook {
                        project_id: request.project_id.clone(),
                        chapter_id: request.chapter_id.clone(),
                        segment_id: request.segment.id.clone(),
                    },
                })
        })
    } else {
        emit_phase(
            app,
            &request,
            PhaseNotice {
                phase: "synthesizing",
                model: &model,
                voice: Some(&voice),
                backend: &backend,
                message: "Synthesizing audio...",
                progress: Some(0.4),
                model_loaded: None,
                detail: None,
                chunk_index: None,
                chunk_total: None,
            },
        );
        None
    };

    let take_seed = opts.seed.and_then(|s| u64::try_from(s).ok());
    let take_temperature = opts.temperature;
    let take_style_prompt = effective_style_prompt.clone();

    let matched_profile = app_settings.tts.voice_profiles.iter().find(|p| {
        if let Some(pid) = segment
            .voice_profile_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            && p.id == pid
        {
            return true;
        }
        if let Some(vname) = segment
            .voice_name
            .as_deref()
            .or(request.voice.as_deref())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            && (p.name.eq_ignore_ascii_case(vname) || p.voice_name.eq_ignore_ascii_case(vname))
        {
            return true;
        }
        false
    });
    let effective_lora_path = segment
        .lora_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| {
            matched_profile
                .map(|p| p.lora_path.trim())
                .filter(|s| !s.is_empty())
        })
        .or_else(|| {
            opts.lora_path
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
        })
        .map(ToOwned::to_owned);
    let effective_lora_scale = segment
        .lora_scale
        .or_else(|| matched_profile.and_then(|p| p.lora_scale))
        .or(opts.lora_scale);

    let vc_ref_audio_path = effective_ref_audio.clone();
    let synthesis_opts = TtsSynthesisOptions {
        language: target_language.clone(),
        reference_audio_path: effective_ref_audio,
        prompt_audio_path: segment
            .reference_audio_path
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned),
        prompt_text: effective_ref_text,
        style_prompt: effective_style_prompt,
        seed: opts.seed.and_then(|s| u64::try_from(s).ok()),
        temperature: opts.temperature,
        top_p: opts.top_p,
        top_k: opts.top_k.and_then(|k| u32::try_from(k).ok()),
        num_steps: opts.num_steps,
        guidance_scale: opts.guidance_scale,
        speaker_scale: opts.speaker_scale,
        cfg_value: opts.cfg_value,
        inference_timesteps: opts.inference_timesteps,
        use_gpu: opts.use_gpu,
        gpu_device: opts.gpu_device,
        cpu_expert_layers: opts.cpu_expert_layers,
        audiocpp_backend: opts.audiocpp_backend.clone(),
        max_new_tokens: opts.max_new_tokens,
        chunk_length: opts.chunk_length,
        repetition_penalty: opts.repetition_penalty,
        denoise: opts.denoise,
        retry_badcase: opts.retry_badcase,
        normalize_text: opts.normalize_text,
        ode_method: opts.ode_method.clone(),
        template_name: opts.template_name.clone(),
        reference_id: opts.reference_id.clone(),
        latency: opts.latency.clone(),
        use_memory_cache: opts.use_memory_cache,
        use_local: opts.use_local,
        prefer_audiocpp: opts.prefer_audiocpp,
        torch_compile: opts.torch_compile,
        language_code: opts.language_code.clone(),
        extra_references: opts.extra_references.clone(),
        lora_path: effective_lora_path,
        lora_scale: effective_lora_scale,
    };

    let tts_manager = TtsManager::new(settings_manager.clone())
        .with_runtime_states(Some(audiocpp_backend.clone()));

    let result = if backend == "gemini-tts"
        && request
            .api_key
            .as_deref()
            .is_some_and(|k| !k.trim().is_empty())
    {
        let gem = resolve_gemini_tts_config(
            &app_settings,
            request.api_url.as_deref(),
            request.api_key.as_deref(),
            Some(&model),
            Some(&voice),
            false,
        );
        synthesize_gemini_tts_audio(
            &gem.api_url,
            &gem.api_key,
            &gem.model,
            &voice,
            &prompt,
            opts.language_code.as_deref(),
            opts.temperature,
        )
        .await
        .map(|(bytes, sample_rate)| AudioData { bytes, sample_rate })
    } else {
        let lang_str = target_language.as_deref().unwrap_or("en");
        let chunks = split_long_synthesis_text(&prompt, LONG_SYNTH_SPLIT_CHARS);
        if chunks.len() <= 1 {
            match tts_manager
                .synthesize_with_options(
                    &prompt,
                    lang_str,
                    Some(&backend),
                    Some(&voice),
                    None,
                    Some(synthesis_opts),
                )
                .await
            {
                Ok(res) => decode_tts_audio_result(res),
                Err(err) => Err(err),
            }
        } else {
            let total_chunks = chunks.len();
            let mut parts = Vec::with_capacity(total_chunks);
            let mut chunk_err = None;
            for (idx, chunk) in chunks.into_iter().enumerate() {
                if idx > 0 || backend != "audiocpp" {
                    emit_phase(
                        app,
                        &request,
                        PhaseNotice {
                            phase: "synthesizing",
                            model: &model,
                            voice: Some(&voice),
                            backend: &backend,
                            message: &format!("Synthesizing chunk {}/{total_chunks}...", idx + 1),
                            progress: Some(0.2 + 0.55 * (idx as f32 / total_chunks as f32)),
                            model_loaded: (backend == "audiocpp").then_some(true),
                            detail: None,
                            chunk_index: Some(idx + 1),
                            chunk_total: Some(total_chunks),
                        },
                    );
                }
                match tts_manager
                    .synthesize_with_options(
                        &chunk,
                        lang_str,
                        Some(&backend),
                        Some(&voice),
                        None,
                        Some(synthesis_opts.clone()),
                    )
                    .await
                    .and_then(decode_tts_audio_result)
                {
                    Ok(data) => parts.push(data),
                    Err(err) => {
                        chunk_err = Some(err);
                        break;
                    }
                }
            }
            match chunk_err {
                Some(err) => Err(err),
                None => Ok(concat_pcm16_mono_with_fade(
                    parts,
                    SPLIT_CHUNK_FADE_MS,
                    SPLIT_CHUNK_PAUSE_MS,
                )),
            }
        }
    };

    drop(_audiocpp_ctx_guard);

    let audio = match result {
        Ok(data) => data,
        Err(err) => {
            emit_phase(
                app,
                &request,
                PhaseNotice {
                    phase: "failed",
                    model: &model,
                    voice: Some(&voice),
                    backend: &backend,
                    message: &format!("Generation failed: {err}"),
                    progress: None,
                    model_loaded: None,
                    detail: Some(err.clone()),
                    chunk_index: None,
                    chunk_total: None,
                },
            );
            return Err(err);
        }
    };

    emit_phase(
        app,
        &request,
        PhaseNotice {
            phase: "postprocessing",
            model: &model,
            voice: Some(&voice),
            backend: &backend,
            message: "Encoding and analyzing audio...",
            progress: Some(0.8),
            model_loaded: (backend == "audiocpp").then_some(true),
            detail: None,
            chunk_index: None,
            chunk_total: None,
        },
    );

    convert_pcm_at_sample_rate(audio.bytes, audio.sample_rate, &output_path, PcmFormat::Mp3)
        .map_err(|e| e.to_string())?;

    if request.trim_audio_silence
        && let Err(err) = trim_leading_trailing_silence(&output_path)
    {
        log::warn!("[Audiobooks][trim:skipped] seg={} error={err}", segment.id);
    }

    if app_settings.tts.vc_post_enabled && !app_settings.tts.vc_post_command.trim().is_empty() {
        let ref_path = vc_ref_audio_path
            .as_deref()
            .or_else(|| {
                matched_profile
                    .map(|p| p.reference_audio_path.as_str())
                    .filter(|s| !s.trim().is_empty())
            })
            .map(Path::new);
        if let Err(err) = crate::tts::postprocess::run_isolated_vc_postprocess(
            &app_settings.tts.vc_post_command,
            &output_path,
            ref_path,
            app_settings.ui.commercial_safe_mode,
            app_settings.tts.vc_post_license_ack,
        ) {
            log::warn!(
                "[Audiobooks][vc_post:skipped] seg={} error={err}",
                segment.id
            );
        }
    }

    segment.voice_name = Some(voice.clone());
    segment.audio_file = Some(output_path.to_string_lossy().to_string());
    segment.generation_fingerprint = Some(key);
    segment.asr_verification_score = None;
    segment.asr_transcribed_text = None;
    annotate_segment_audio(&mut segment, &output_path);
    push_take(
        &mut segment,
        &output_path,
        TakeProvenance {
            voice: &voice,
            backend: &backend,
            model: &model,
            seed: take_seed,
            temperature: take_temperature,
            style_prompt: take_style_prompt.as_deref(),
        },
    );
    segment.status = "completed".to_string();
    segment.error = None;

    emit_phase(
        app,
        &request,
        PhaseNotice {
            phase: "completed",
            model: &model,
            voice: Some(&voice),
            backend: &backend,
            message: "Generation finished",
            progress: Some(1.0),
            model_loaded: (backend == "audiocpp").then_some(true),
            detail: None,
            chunk_index: None,
            chunk_total: None,
        },
    );

    Ok(segment)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_long_paragraphs_on_sentence_boundaries() {
        let short = "Krótkie zdanie.";
        assert_eq!(
            split_long_synthesis_text(short, 500),
            vec![short.to_string()]
        );

        let s1 = "Pierwsze długie zdanie narratora w rozdziale otwierającym książkę.";
        let s2 = "Drugie długie zdanie z wyraźną kropką na końcu fragmentu.";
        let s3 = "Trzecie zdanie zamykające cały akapit testowy.";
        let combined = format!("{s1} {s2} {s3}");
        let chunks = split_long_synthesis_text(&combined, 80);
        assert!(chunks.len() >= 3);
        assert!(chunks.iter().all(|c| c.chars().count() <= 80));
    }

    #[test]
    fn concat_applies_40ms_raised_cosine_fade_and_pause_gap() {
        let sr = 10_000u32;
        let samples = vec![20_000i16; 2_000];
        let bytes: Vec<u8> = samples.iter().flat_map(|s| s.to_le_bytes()).collect();
        let out = concat_pcm16_mono_with_fade(
            vec![
                AudioData {
                    bytes: bytes.clone(),
                    sample_rate: sr,
                },
                AudioData {
                    bytes,
                    sample_rate: sr,
                },
            ],
            40,
            80,
        );
        let out_samples: Vec<i16> = out
            .bytes
            .as_chunks::<2>()
            .0
            .iter()
            .map(|c| i16::from_le_bytes(*c))
            .collect();
        assert_eq!(out_samples.len(), 2_000 + 800 + 2_000);
        // Smooth fade-in and fade-out keep boundaries near zero.
        assert!(out_samples[0].abs() < 200);
        assert!(out_samples[1_999].abs() < 200);
        assert!(out_samples[2_000..2_800].iter().all(|&s| s == 0));
        assert!(out_samples[2_800].abs() < 200);
        assert!(out_samples[4_799].abs() < 200);
        // Middle samples untouched.
        assert_eq!(out_samples[1_000], 20_000);
    }

    #[test]
    fn cache_key_includes_vc_post_only_when_enabled() {
        let seg = AudiobookSegment {
            id: "seg-1".to_string(),
            index: 0,
            text: "Test line".to_string(),
            spoken_text_override: None,
            speaker: None,
            voice_profile_id: None,
            voice_name: None,
            reference_audio_path: None,
            reference_text: None,
            style_prompt: None,
            lora_path: None,
            lora_scale: None,
            pause_after_ms: 350,
            audio_file: None,
            audio_duration: None,
            audio_quality: None,
            audio_quality_issues: Vec::new(),
            audio_peak_db: None,
            audio_mean_db: None,
            audio_silence_ratio: None,
            audio_lufs: None,
            audio_true_peak_db: None,
            audio_snr_db: None,
            audio_crest_db: None,
            audio_clipping_ratio: None,
            audio_hf_rolloff_ratio: None,
            audio_acoustic_score: None,
            asr_verification_score: None,
            speaker_similarity: None,
            asr_transcribed_text: None,
            status: "pending".to_string(),
            error: None,
            generation_fingerprint: None,
            takes: Vec::new(),
        };
        let k_none = cache_key("Hello", "Kore", "voxcpm2", "audiocpp", &seg, None, None);
        let k_empty = cache_key("Hello", "Kore", "voxcpm2", "audiocpp", &seg, None, Some("  "));
        let k_vc = cache_key(
            "Hello",
            "Kore",
            "voxcpm2",
            "audiocpp",
            &seg,
            None,
            Some("rvc-cli --in {input} --out {output}"),
        );
        assert_eq!(k_none, k_empty);
        assert_ne!(k_none, k_vc);
    }
}
