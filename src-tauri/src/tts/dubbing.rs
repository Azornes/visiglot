use std::{
    error::Error,
    fs,
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
};

use base64::{Engine as _, engine::general_purpose};
use sha2::{Digest, Sha256};

use crate::{
    audio::{
        PcmFormat, convert_pcm_at_sample_rate, decode_wav_to_s16le_mono,
        quantize_f32_to_s16le_bytes, trim_leading_trailing_silence, write_pcm_s16le_wav,
    },
    audiocpp::AudioCppState,
    config::{AppSettings, SettingsManager},
    subtitles::models::{
        DubbingRequestSettings, DubbingTtsOptions, SubtitleEntry, TtsGenerationPhaseEvent,
    },
    tts::{
        TtsManager, TtsSynthesisOptions,
        postprocess::{
            AudioAnnotationPolicy, annotate_audio, annotate_audio_timing_with_duration,
            clear_audio_metadata,
        },
        prompt::{
            build_tts_prompt, combine_texts_with_silence_options, entry_dub_text,
            format_audiocpp_prompt, prepare_speech_text_with_rules, text_for_speech,
        },
        resolve_gemini_tts_config,
        segments::{split_audio_by_silence, split_audio_by_text_weights},
        synthesize_gemini_tts_audio,
    },
};

static PENDING_AUDIO_COUNTER: AtomicU64 = AtomicU64::new(0);

pub(crate) struct AudioData {
    pub(crate) bytes: Vec<u8>,
    pub(crate) sample_rate: u32,
}

pub(crate) fn generated_audio_dir(settings: &SettingsManager) -> Result<PathBuf, String> {
    let dir = settings.app_data_dir().join("generated_audio");
    fs::create_dir_all(&dir).map_err(|e| format!("Cannot create generated_audio dir: {e}"))?;
    Ok(dir)
}

pub(crate) fn clean_voice_slug(voice: &str) -> String {
    let slug: String = voice
        .trim()
        .to_ascii_lowercase()
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '-' | '_') {
                c
            } else {
                '_'
            }
        })
        .collect();
    if slug.is_empty() {
        "default".to_string()
    } else {
        slug
    }
}

fn audio_cache_key(
    text: &str,
    voice: &str,
    model: &str,
    backend: &str,
    entry: &SubtitleEntry,
    options: Option<&DubbingTtsOptions>,
) -> String {
    let mut hasher = Sha256::new();
    hasher.update(text.as_bytes());
    hasher.update(b"\x1f");
    hasher.update(voice.as_bytes());
    hasher.update(b"\x1f");
    hasher.update(model.as_bytes());
    hasher.update(b"\x1f");
    hasher.update(backend.as_bytes());
    hasher.update(b"\x1f");
    hasher.update(
        entry
            .reference_audio_path
            .as_deref()
            .unwrap_or_default()
            .as_bytes(),
    );
    hasher.update(b"\x1f");
    hasher.update(
        entry
            .reference_text
            .as_deref()
            .unwrap_or_default()
            .as_bytes(),
    );
    hasher.update(b"\x1f");
    hasher.update(entry.style_prompt.as_deref().unwrap_or_default().as_bytes());
    if let Some(opts) = options
        && let Ok(json) = serde_json::to_vec(opts)
    {
        hasher.update(&json);
    }
    let hex: String = hasher
        .finalize()
        .iter()
        .take(12)
        .map(|b| format!("{b:02x}"))
        .collect();
    hex
}

pub(crate) fn reusable_cached_audio(path: &Path, force_regenerate: bool) -> bool {
    !force_regenerate && fs::metadata(path).is_ok_and(|meta| meta.is_file() && meta.len() > 256)
}

pub(crate) struct DubPhaseUpdate<'a> {
    pub phase: &'a str,
    pub model: &'a str,
    pub voice: Option<&'a str>,
    pub backend: &'a str,
    pub row: Option<usize>,
    pub message: &'a str,
    pub progress: Option<f32>,
    pub model_loaded: Option<bool>,
    pub detail: Option<String>,
}

pub(crate) fn emit_dub_phase(app: &tauri::AppHandle, update: DubPhaseUpdate<'_>) {
    use tauri::Emitter;
    let event = TtsGenerationPhaseEvent {
        phase: update.phase.to_string(),
        model: update.model.to_string(),
        voice: update.voice.map(ToOwned::to_owned),
        backend: update.backend.to_string(),
        row: update.row,
        message: update.message.to_string(),
        progress: update.progress,
        vram_info: None,
        model_loaded: update.model_loaded,
        detail: update.detail,
    };
    if let Err(err) = app.emit("tts-generation-phase", &event) {
        log::debug!("Failed to emit tts-generation-phase: {err}");
    }
}

struct ResolvedDubbingContext {
    backend: String,
    voice: String,
    model: String,
    target_language: Option<String>,
    use_translated: bool,
}

fn resolve_dubbing_context(
    app_settings: &AppSettings,
    settings: &DubbingRequestSettings,
    opts: &DubbingTtsOptions,
    entry_voice_hint: Option<&str>,
) -> ResolvedDubbingContext {
    let tts_cfg = &app_settings.tts;
    let raw_backend = opts
        .backend
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(tts_cfg.active_provider.as_str());
    let backend = TtsManager::canonical_tts_provider(raw_backend);

    let voice = settings
        .voice
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .or_else(|| entry_voice_hint.map(str::trim).filter(|v| !v.is_empty()))
        .unwrap_or_else(|| {
            if tts_cfg.voice.trim().is_empty() {
                "Kore"
            } else {
                tts_cfg.voice.as_str()
            }
        })
        .to_string();

    let model = settings
        .model
        .as_deref()
        .map(str::trim)
        .filter(|m| !m.is_empty())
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

    let target_language = opts
        .target_language
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned)
        .or_else(|| {
            let lang = app_settings.translation.target_language.trim();
            (!lang.is_empty()).then(|| lang.to_string())
        });

    let use_translated = opts.use_translated_text.unwrap_or(true);

    ResolvedDubbingContext {
        backend,
        voice,
        model,
        target_language,
        use_translated,
    }
}

pub(crate) async fn generate_dubbing_for_entry(
    app: &tauri::AppHandle,
    settings_manager: &std::sync::Arc<SettingsManager>,
    audiocpp_backend: &AudioCppState,
    mut entry: SubtitleEntry,
    settings: DubbingRequestSettings,
) -> Result<SubtitleEntry, String> {
    let app_settings = settings_manager.get();
    let opts = settings.tts_options.clone().unwrap_or_default();
    let ResolvedDubbingContext {
        backend,
        voice,
        model,
        target_language,
        use_translated,
    } = resolve_dubbing_context(&app_settings, &settings, &opts, entry.voice_name.as_deref());
    let target_language = target_language.as_deref();
    if backend == "web_speech" {
        return Err(
            "Web Speech API does not produce exportable audio files for dubbing. Select a file-producing TTS engine."
                .to_string(),
        );
    }

    let raw_text = entry_dub_text(&entry, use_translated);
    let speech_text = prepare_speech_text_with_rules(
        raw_text,
        settings.clean_text_for_speech,
        settings.normalize_polish_text,
        target_language,
        &app_settings.tts.pronunciation_rules,
    );
    if speech_text.trim().is_empty() {
        return Err("Subtitle text is empty after cleanup".to_string());
    }

    let effective_style_prompt = entry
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
            settings
                .speaker_settings
                .as_ref()
                .and_then(|s| s.director_note.as_deref().or(s.style.as_deref()))
                .map(str::trim)
                .filter(|s| !s.is_empty())
        })
        .map(ToOwned::to_owned);

    let effective_ref_audio = entry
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

    let effective_ref_text = entry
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
        build_tts_prompt(&speech_text, settings.speaker_settings.as_ref())
    } else if backend == "audiocpp" {
        if let Some(ref style) = effective_style_prompt {
            format_audiocpp_prompt(&speech_text, style)
        } else {
            speech_text.clone()
        }
    } else {
        speech_text.clone()
    };

    entry.dub_status = Some("processing".to_string());
    entry.dub_error = None;
    emit_dub_phase(
        app,
        DubPhaseUpdate {
            phase: "starting",
            model: &model,
            voice: Some(&voice),
            backend: &backend,
            row: Some(entry.index),
            message: "Preparing synthesis...",
            progress: Some(0.1),
            model_loaded: None,
            detail: None,
        },
    );

    let out_dir = generated_audio_dir(settings_manager)?;
    let key = audio_cache_key(&prompt, &voice, &model, &backend, &entry, Some(&opts));
    let final_stem = format!("audio_{key}_{}", clean_voice_slug(&voice));
    let output_path = out_dir.join(format!("{final_stem}.mp3"));
    let force_regenerate = opts.force_regenerate.unwrap_or(false);

    if reusable_cached_audio(&output_path, force_regenerate) {
        entry.voice_name = Some(voice.clone());
        entry.audio_file = Some(output_path.to_string_lossy().to_string());
        entry.batch_audio_file = None;
        entry.generation_fingerprint = Some(key);
        if !settings.defer_postprocess {
            annotate_audio(
                &mut entry,
                &output_path,
                AudioAnnotationPolicy::RecoverTimingOnAnalysisFailure,
            );
            entry.dub_status = Some("completed".to_string());
        }
        emit_dub_phase(
            app,
            DubPhaseUpdate {
                phase: "cached",
                model: &model,
                voice: Some(&voice),
                backend: &backend,
                row: Some(entry.index),
                message: "Loaded cached audio",
                progress: Some(1.0),
                model_loaded: None,
                detail: None,
            },
        );
        return Ok(entry);
    }

    let _audiocpp_ctx_guard = if backend == "audiocpp" {
        audiocpp_backend.lock().ok().map(|server| {
            server
                .telemetry()
                .set_context(crate::audiocpp::AudioCppActiveContext {
                    model: model.clone(),
                    voice: Some(voice.clone()),
                    backend: backend.clone(),
                    target: crate::audiocpp::AudioCppTarget::Dubbing { row: entry.index },
                })
        })
    } else {
        emit_dub_phase(
            app,
            DubPhaseUpdate {
                phase: "synthesizing",
                model: &model,
                voice: Some(&voice),
                backend: &backend,
                row: Some(entry.index),
                message: "Synthesizing audio...",
                progress: Some(0.4),
                model_loaded: None,
                detail: None,
            },
        );
        None
    };

    let matched_profile = app_settings.tts.voice_profiles.iter().find(|p| {
        if let Some(vname) = entry
            .voice_name
            .as_deref()
            .or(settings.voice.as_deref())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            && (p.name.eq_ignore_ascii_case(vname) || p.voice_name.eq_ignore_ascii_case(vname))
        {
            return true;
        }
        false
    });
    let effective_lora_path = entry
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
    let effective_lora_scale = entry
        .lora_scale
        .or_else(|| matched_profile.and_then(|p| p.lora_scale))
        .or(opts.lora_scale);

    let synthesis_opts = TtsSynthesisOptions {
        language: target_language.map(ToOwned::to_owned),
        reference_audio_path: effective_ref_audio,
        prompt_audio_path: entry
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
        && settings
            .api_key
            .as_deref()
            .is_some_and(|k| !k.trim().is_empty())
    {
        let gem = resolve_gemini_tts_config(
            &app_settings,
            settings.api_url.as_deref(),
            settings.api_key.as_deref(),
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
        let lang_str = target_language.unwrap_or("en");
        let audio_res = tts_manager
            .synthesize_with_options(
                &prompt,
                lang_str,
                Some(&backend),
                Some(&voice),
                None,
                Some(synthesis_opts),
            )
            .await;
        match audio_res {
            Ok(res) => decode_tts_audio_result(res),
            Err(err) => Err(err),
        }
    };

    drop(_audiocpp_ctx_guard);

    let audio = match result {
        Ok(data) => data,
        Err(err) => {
            emit_dub_phase(
                app,
                DubPhaseUpdate {
                    phase: "failed",
                    model: &model,
                    voice: Some(&voice),
                    backend: &backend,
                    row: Some(entry.index),
                    message: &format!("Generation failed: {err}"),
                    progress: None,
                    model_loaded: None,
                    detail: Some(err.clone()),
                },
            );
            return Err(err);
        }
    };

    entry.voice_name = Some(voice.clone());
    entry.batch_audio_file = None;
    entry.generation_fingerprint = Some(key);

    if settings.defer_postprocess {
        let sequence = PENDING_AUDIO_COUNTER.fetch_add(1, Ordering::Relaxed);
        let pending_path = out_dir.join(format!(
            "pending_{sequence}_{}__{final_stem}.wav",
            entry.index
        ));
        write_pcm_s16le_wav(&audio.bytes, audio.sample_rate, &pending_path)
            .map_err(|e| e.to_string())?;
        entry.audio_file = Some(pending_path.to_string_lossy().to_string());
        return Ok(entry);
    }

    emit_dub_phase(
        app,
        DubPhaseUpdate {
            phase: "postprocessing",
            model: &model,
            voice: Some(&voice),
            backend: &backend,
            row: Some(entry.index),
            message: "Encoding and analyzing audio...",
            progress: Some(0.8),
            model_loaded: (backend == "audiocpp").then_some(true),
            detail: None,
        },
    );
    convert_pcm_at_sample_rate(audio.bytes, audio.sample_rate, &output_path, PcmFormat::Mp3)
        .map_err(|e| e.to_string())?;
    if settings.trim_audio_silence
        && let Err(err) = trim_leading_trailing_silence(&output_path)
    {
        log::warn!(
            "[POSTPROCESS][subtitle {}][trim:skipped] error={err}",
            entry.index + 1
        );
    }
    if app_settings.tts.vc_post_enabled && !app_settings.tts.vc_post_command.trim().is_empty() {
        let ref_path = entry
            .reference_audio_path
            .as_deref()
            .or(matched_profile.map(|p| p.reference_audio_path.as_str()))
            .filter(|s| !s.trim().is_empty())
            .map(std::path::Path::new);
        if let Err(err) = super::postprocess::run_isolated_vc_postprocess(
            &app_settings.tts.vc_post_command,
            &output_path,
            ref_path,
            app_settings.ui.commercial_safe_mode,
            app_settings.tts.vc_post_license_ack,
        ) {
            log::warn!(
                "[POSTPROCESS][subtitle {}][vc_post:skipped] error={err}",
                entry.index + 1
            );
        }
    }
    annotate_audio(
        &mut entry,
        &output_path,
        AudioAnnotationPolicy::RecoverTimingOnAnalysisFailure,
    );
    entry.audio_file = Some(output_path.to_string_lossy().to_string());
    entry.dub_status = Some("completed".to_string());
    entry.dub_error = None;

    emit_dub_phase(
        app,
        DubPhaseUpdate {
            phase: "completed",
            model: &model,
            voice: Some(&voice),
            backend: &backend,
            row: Some(entry.index),
            message: "Generation finished",
            progress: Some(1.0),
            model_loaded: (backend == "audiocpp").then_some(true),
            detail: None,
        },
    );
    Ok(entry)
}

pub(crate) async fn generate_dubbing_batch(
    app: &tauri::AppHandle,
    settings_manager: &std::sync::Arc<SettingsManager>,
    entries: Vec<SubtitleEntry>,
    settings: DubbingRequestSettings,
    silence_seconds: f32,
    min_silence_duration: f32,
) -> Result<Vec<SubtitleEntry>, String> {
    if entries.is_empty() {
        return Ok(Vec::new());
    }
    let app_settings = settings_manager.get();
    let opts = settings.tts_options.clone().unwrap_or_default();
    let ResolvedDubbingContext {
        backend,
        voice,
        model,
        target_language,
        use_translated,
    } = resolve_dubbing_context(
        &app_settings,
        &settings,
        &opts,
        entries.first().and_then(|e| e.voice_name.as_deref()),
    );
    let target_language = target_language.as_deref();
    if backend != "gemini-tts" {
        return Err(
            "Batch single-pass dubbing is supported only for gemini-tts; generate row-by-row for local backends"
                .to_string(),
        );
    }

    let combined_text = combine_texts_with_silence_options(
        &entries,
        silence_seconds,
        settings.clean_text_for_speech,
        settings.normalize_polish_text,
        target_language,
        use_translated,
    );
    if settings.clean_text_for_speech
        && entries
            .iter()
            .all(|e| text_for_speech(entry_dub_text(e, use_translated), true).is_empty())
    {
        return Err("All selected subtitle text is empty after cleanup".to_string());
    }
    let prompt = build_tts_prompt(&combined_text, settings.speaker_settings.as_ref());

    emit_dub_phase(
        app,
        DubPhaseUpdate {
            phase: "synthesizing",
            model: &model,
            voice: Some(&voice),
            backend: "gemini-tts",
            row: None,
            message: &format!("Batch synthesizing {} subtitle rows...", entries.len()),
            progress: Some(0.3),
            model_loaded: None,
            detail: None,
        },
    );

    let out_dir = generated_audio_dir(settings_manager)?;
    let key = audio_cache_key(
        &prompt,
        &voice,
        &model,
        "gemini-tts",
        &entries[0],
        Some(&opts),
    );
    let batch_path = out_dir.join(format!("batch_{key}_{}.wav", clean_voice_slug(&voice)));
    let force_regenerate = opts.force_regenerate.unwrap_or(false);

    if !reusable_cached_audio(&batch_path, force_regenerate) {
        let gem = resolve_gemini_tts_config(
            &app_settings,
            settings.api_url.as_deref(),
            settings.api_key.as_deref(),
            Some(&model),
            Some(&voice),
            false,
        );
        let (bytes, sample_rate) = synthesize_gemini_tts_audio(
            &gem.api_url,
            &gem.api_key,
            &gem.model,
            &voice,
            &prompt,
            opts.language_code.as_deref(),
            opts.temperature,
        )
        .await?;
        convert_pcm_at_sample_rate(bytes, sample_rate, &batch_path, PcmFormat::Wav)
            .map_err(|e| e.to_string())?;
    }

    let mut segments = split_audio_by_silence(&out_dir, &batch_path, min_silence_duration)
        .map_err(|e| e.to_string())?;
    if segments.len() < entries.len() {
        segments = split_audio_by_text_weights(&out_dir, &batch_path, &entries, use_translated)
            .map_err(|e| e.to_string())?;
    }

    let batch_str = batch_path.to_string_lossy().to_string();
    let mut updated = Vec::with_capacity(entries.len());
    for (idx, mut entry) in entries.into_iter().enumerate() {
        entry.voice_name = Some(voice.clone());
        entry.batch_audio_file = Some(batch_str.clone());
        if let Some((seg_path, duration)) = segments.get(idx) {
            entry.audio_file = Some(seg_path.to_string_lossy().to_string());
            annotate_audio(
                &mut entry,
                seg_path,
                AudioAnnotationPolicy::PreserveTimingOnAnalysisFailure,
            );
            if entry.audio_duration.is_none() {
                annotate_audio_timing_with_duration(&mut entry, *duration);
            }
            entry.dub_status = Some("completed".to_string());
            entry.dub_error = None;
        } else {
            clear_audio_metadata(&mut entry);
            entry.dub_status = Some("failed".to_string());
            entry.dub_error = Some("No audio segment mapped from batch synthesis".to_string());
        }
        updated.push(entry);
    }

    emit_dub_phase(
        app,
        DubPhaseUpdate {
            phase: "completed",
            model: &model,
            voice: Some(&voice),
            backend: "gemini-tts",
            row: None,
            message: "Batch synthesis completed",
            progress: Some(1.0),
            model_loaded: None,
            detail: None,
        },
    );
    Ok(updated)
}

pub(crate) fn decode_tts_audio_result(
    res: crate::tts::TtsAudioResponse,
) -> Result<AudioData, String> {
    let raw = general_purpose::STANDARD
        .decode(&res.audio_base64)
        .map_err(|e| format!("Failed to decode synthesized audio base64: {e}"))?;
    if res.format.eq_ignore_ascii_case("wav") {
        let (pcm, sr) = decode_wav_to_s16le_mono(&raw)?;
        Ok(AudioData {
            bytes: pcm,
            sample_rate: sr,
        })
    } else {
        decode_compressed_audio_to_pcm(&raw, &res.format).map_err(|e| e.to_string())
    }
}

fn decode_compressed_audio_to_pcm(bytes: &[u8], ext: &str) -> Result<AudioData, Box<dyn Error>> {
    if let Ok(samples) =
        crate::speech::audio_decode::decode_audio_bytes_to_mono_pcm(bytes, ext, 24_000)
    {
        return Ok(AudioData {
            bytes: quantize_f32_to_s16le_bytes(&samples),
            sample_rate: 24_000,
        });
    }

    let temp = tempfile::tempdir()?;
    let safe_ext = if ext.chars().all(|c| c.is_ascii_alphanumeric()) && !ext.is_empty() {
        ext
    } else {
        "mp3"
    };
    let in_path = temp.path().join(format!("in.{safe_ext}"));
    let out_path = temp.path().join("out.wav");
    fs::write(&in_path, bytes)?;
    let output = crate::runtime_utils::background_command("ffmpeg")
        .args(["-y", "-i"])
        .arg(&in_path)
        .args(["-ac", "1", "-ar", "24000", "-f", "wav"])
        .arg(&out_path)
        .output()?;
    if !output.status.success() {
        return Err(format!(
            "FFmpeg audio decode failed: {}",
            String::from_utf8_lossy(&output.stderr)
        )
        .into());
    }
    let wav = fs::read(&out_path)?;
    let (pcm, sr) = decode_wav_to_s16le_mono(&wav)?;
    Ok(AudioData {
        bytes: pcm,
        sample_rate: sr,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_wav_tts_audio_result_to_pcm() {
        let pcm_samples: Vec<u8> = [100i16, -200, 300, -400]
            .into_iter()
            .flat_map(i16::to_le_bytes)
            .collect();
        let wav = crate::audio::encode_pcm_s16le_wav_bytes(&pcm_samples, 24_000).unwrap();
        let res = crate::tts::TtsAudioResponse {
            audio_base64: general_purpose::STANDARD.encode(&wav),
            format: "wav".to_string(),
            sample_rate: 24_000,
            channels: 1,
            message: None,
        };
        let decoded = decode_tts_audio_result(res).unwrap();
        assert_eq!(decoded.sample_rate, 24_000);
        assert_eq!(decoded.bytes, pcm_samples);
    }

    #[test]
    fn resolve_dubbing_context_unifies_single_and_batch_fallbacks() {
        let mut app = AppSettings::default();
        app.tts.active_provider = "audio.cpp".to_string();
        app.tts.voice = "Fenrir".to_string();
        app.tts.gemini_model = "gemini-2.5-pro-preview-tts".to_string();
        app.translation.target_language = "pl".to_string();

        let req = DubbingRequestSettings::default();
        let opts = DubbingTtsOptions::default();

        let ctx = resolve_dubbing_context(&app, &req, &opts, Some("  "));
        assert_eq!(ctx.backend, "audiocpp");
        assert_eq!(ctx.voice, "Fenrir");
        assert_eq!(ctx.model, "drama-3");
        assert_eq!(ctx.target_language.as_deref(), Some("pl"));
        assert!(ctx.use_translated);

        let req2 = DubbingRequestSettings {
            voice: Some(" Puck ".to_string()),
            ..Default::default()
        };
        let opts2 = DubbingTtsOptions {
            backend: Some("gemini".to_string()),
            target_language: Some(" de ".to_string()),
            use_translated_text: Some(false),
            ..Default::default()
        };

        let ctx2 = resolve_dubbing_context(&app, &req2, &opts2, Some("HintVoice"));
        assert_eq!(ctx2.backend, "gemini-tts");
        assert_eq!(ctx2.voice, "Puck");
        assert_eq!(ctx2.model, "gemini-2.5-pro-preview-tts");
        assert_eq!(ctx2.target_language.as_deref(), Some("de"));
        assert!(!ctx2.use_translated);
    }
}
