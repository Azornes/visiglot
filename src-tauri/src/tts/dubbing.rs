use std::{
    error::Error,
    fs,
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
};

use base64::{engine::general_purpose, Engine as _};
use sha2::{Digest, Sha256};

use crate::{
    audio::{
        convert_pcm_at_sample_rate, read_pcm_s16le_wav, trim_leading_trailing_silence,
        write_pcm_s16le_wav, PcmFormat,
    },
    audiocpp::AudioCppState,
    config::SettingsManager,
    gemini_api::GeminiApiClient,
    python_backend::PythonBackendState,
    subtitles::models::{
        DubbingRequestSettings, DubbingTtsOptions, SubtitleEntry, TtsGenerationPhaseEvent,
    },
    tts::{
        postprocess::{
            annotate_audio, annotate_audio_timing_with_duration, clear_audio_quality,
            AudioAnnotationPolicy,
        },
        prompt::{
            build_tts_prompt, combine_texts_with_silence_options, entry_dub_text,
            format_audiocpp_prompt, prepare_speech_text_for_language, text_for_speech,
        },
        segments::{split_audio_by_silence, split_audio_by_text_weights},
        TtsManager, TtsSynthesisOptions,
    },
};

static PENDING_AUDIO_COUNTER: AtomicU64 = AtomicU64::new(0);

#[derive(Clone, Copy)]
enum CachedAudioKind {
    Single,
    Batch,
}

struct AudioData {
    bytes: Vec<u8>,
    sample_rate: u32,
}

pub(crate) fn generated_audio_dir(settings: &SettingsManager) -> Result<PathBuf, String> {
    let dir = settings.app_data_dir().join("generated_audio");
    fs::create_dir_all(&dir).map_err(|e| format!("Cannot create generated_audio dir: {e}"))?;
    Ok(dir)
}

fn clean_voice_slug(voice: &str) -> String {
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
    hasher.update(entry.reference_text.as_deref().unwrap_or_default().as_bytes());
    hasher.update(b"\x1f");
    hasher.update(entry.style_prompt.as_deref().unwrap_or_default().as_bytes());
    if let Some(opts) = options {
        if let Ok(json) = serde_json::to_vec(opts) {
            hasher.update(&json);
        }
    }
    let hex: String = hasher
        .finalize()
        .iter()
        .take(12)
        .map(|b| format!("{b:02x}"))
        .collect();
    hex
}

fn reusable_cached_audio(path: &Path, force_regenerate: bool) -> bool {
    !force_regenerate && fs::metadata(path).is_ok_and(|meta| meta.is_file() && meta.len() > 256)
}

fn emit_dub_phase(
    app: &tauri::AppHandle,
    phase: &str,
    model: &str,
    voice: Option<&str>,
    backend: &str,
    row: Option<usize>,
    message: &str,
    progress: Option<f32>,
) {
    use tauri::Emitter;
    let event = TtsGenerationPhaseEvent {
        phase: phase.to_string(),
        model: model.to_string(),
        voice: voice.map(ToOwned::to_owned),
        backend: backend.to_string(),
        row,
        message: message.to_string(),
        progress,
        vram_info: None,
    };
    if let Err(err) = app.emit("tts-generation-phase", &event) {
        log::debug!("Failed to emit tts-generation-phase: {err}");
    }
}

pub(crate) async fn generate_dubbing_for_entry(
    app: &tauri::AppHandle,
    settings_manager: &std::sync::Arc<SettingsManager>,
    python_backend: &PythonBackendState,
    audiocpp_backend: &AudioCppState,
    mut entry: SubtitleEntry,
    settings: DubbingRequestSettings,
) -> Result<SubtitleEntry, String> {
    let app_settings = settings_manager.get();
    let tts_cfg = &app_settings.tts;
    let opts = settings.tts_options.clone().unwrap_or_default();

    let raw_backend = opts
        .backend
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| tts_cfg.active_provider.as_str());
    let backend = TtsManager::canonical_tts_provider(raw_backend);
    if backend == "web_speech" {
        return Err(
            "Web Speech API does not produce exportable audio files for dubbing. Select a file-producing TTS engine."
                .to_string(),
        );
    }

    let voice = settings
        .voice
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .or_else(|| entry.voice_name.as_deref().map(str::trim).filter(|v| !v.is_empty()))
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
            "audiocpp" => "drama-3",
            other => other,
        })
        .to_string();

    let target_language = opts
        .target_language
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| {
            let lang = app_settings.translation.target_language.trim();
            (!lang.is_empty()).then_some(lang)
        });

    let use_translated = opts.use_translated_text.unwrap_or(true);
    let raw_text = entry_dub_text(&entry, use_translated);
    let speech_text = prepare_speech_text_for_language(
        raw_text,
        settings.clean_text_for_speech,
        settings.normalize_polish_text,
        target_language,
    );
    if speech_text.trim().is_empty() {
        return Err("Subtitle text is empty after cleanup".to_string());
    }

    let effective_style_prompt = entry
        .style_prompt
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| opts.style_prompt.as_deref().map(str::trim).filter(|s| !s.is_empty()))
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
        .or_else(|| opts.reference_audio_path.as_deref().map(str::trim).filter(|s| !s.is_empty()))
        .map(ToOwned::to_owned);

    let effective_ref_text = entry
        .reference_text
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| opts.prompt_text.as_deref().map(str::trim).filter(|s| !s.is_empty()))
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
        "starting",
        &model,
        Some(&voice),
        &backend,
        Some(entry.index),
        "Preparing synthesis...",
        Some(0.1),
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
            "completed",
            &model,
            Some(&voice),
            &backend,
            Some(entry.index),
            "Loaded cached audio",
            Some(1.0),
        );
        return Ok(entry);
    }

    emit_dub_phase(
        app,
        "synthesizing",
        &model,
        Some(&voice),
        &backend,
        Some(entry.index),
        "Synthesizing audio...",
        Some(0.4),
    );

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
        ..Default::default()
    };

    let tts_manager = TtsManager::new(settings_manager.clone()).with_runtime_states(
        Some(python_backend.clone()),
        Some(audiocpp_backend.clone()),
    );

    let result = if backend == "gemini-tts"
        && settings
            .api_key
            .as_deref()
            .is_some_and(|k| !k.trim().is_empty())
    {
        synthesize_gemini_direct(
            settings.api_url.as_deref().unwrap_or(&tts_cfg.gemini_api_url),
            settings.api_key.as_deref().unwrap_or_default(),
            &prompt,
            &voice,
            &model,
        )
        .await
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

    let audio = match result {
        Ok(data) => data,
        Err(err) => {
            emit_dub_phase(
                app,
                "failed",
                &model,
                Some(&voice),
                &backend,
                Some(entry.index),
                &format!("Generation failed: {err}"),
                None,
            );
            return Err(err);
        }
    };

    entry.voice_name = Some(voice.clone());
    entry.batch_audio_file = None;
    entry.generation_fingerprint = Some(key);

    if settings.defer_postprocess {
        let sequence = PENDING_AUDIO_COUNTER.fetch_add(1, Ordering::Relaxed);
        let pending_path =
            out_dir.join(format!("pending_{sequence}_{}__{final_stem}.wav", entry.index));
        write_pcm_s16le_wav(&audio.bytes, audio.sample_rate, &pending_path)
            .map_err(|e| e.to_string())?;
        entry.audio_file = Some(pending_path.to_string_lossy().to_string());
        return Ok(entry);
    }

    emit_dub_phase(
        app,
        "postprocessing",
        &model,
        Some(&voice),
        &backend,
        Some(entry.index),
        "Encoding and analyzing audio...",
        Some(0.8),
    );
    convert_pcm_at_sample_rate(audio.bytes, audio.sample_rate, &output_path, PcmFormat::Mp3)
        .map_err(|e| e.to_string())?;
    if settings.trim_audio_silence {
        if let Err(err) = trim_leading_trailing_silence(&output_path) {
            log::warn!(
                "[POSTPROCESS][subtitle {}][trim:skipped] error={err}",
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
        "completed",
        &model,
        Some(&voice),
        &backend,
        Some(entry.index),
        "Generation finished",
        Some(1.0),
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
    let tts_cfg = &app_settings.tts;
    let opts = settings.tts_options.clone().unwrap_or_default();
    let raw_backend = opts
        .backend
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| tts_cfg.active_provider.as_str());
    let backend = TtsManager::canonical_tts_provider(raw_backend);
    if backend != "gemini-tts" {
        return Err(
            "Batch single-pass dubbing is supported only for gemini-tts; generate row-by-row for local backends"
                .to_string(),
        );
    }

    let voice = settings
        .voice
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .or_else(|| entries.first().and_then(|e| e.voice_name.as_deref()))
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
        .unwrap_or_else(|| {
            if tts_cfg.gemini_model.trim().is_empty() {
                "gemini-2.5-flash-preview-tts"
            } else {
                tts_cfg.gemini_model.as_str()
            }
        })
        .to_string();

    let target_language = opts
        .target_language
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| {
            let lang = app_settings.translation.target_language.trim();
            (!lang.is_empty()).then_some(lang)
        });
    let use_translated = opts.use_translated_text.unwrap_or(true);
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
        "synthesizing",
        &model,
        Some(&voice),
        "gemini-tts",
        None,
        &format!("Batch synthesizing {} subtitle rows...", entries.len()),
        Some(0.3),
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
        let api_url = settings
            .api_url
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(&tts_cfg.gemini_api_url);
        let api_key = settings
            .api_key
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(&tts_cfg.gemini_api_key);
        let audio = synthesize_gemini_direct(api_url, api_key, &prompt, &voice, &model).await?;
        convert_pcm_at_sample_rate(audio.bytes, audio.sample_rate, &batch_path, PcmFormat::Wav)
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
            entry.audio_duration = None;
            entry.timing_quality = None;
            clear_audio_quality(&mut entry);
            entry.dub_status = Some("failed".to_string());
            entry.dub_error = Some("No audio segment mapped from batch synthesis".to_string());
        }
        updated.push(entry);
    }

    emit_dub_phase(
        app,
        "completed",
        &model,
        Some(&voice),
        "gemini-tts",
        None,
        "Batch synthesis completed",
        Some(1.0),
    );
    Ok(updated)
}

async fn synthesize_gemini_direct(
    api_url: &str,
    api_key: &str,
    prompt: &str,
    voice: &str,
    model: &str,
) -> Result<AudioData, String> {
    if api_key.trim().is_empty() {
        return Err("Gemini TTS API key is missing".to_string());
    }
    let clean_url = if api_url.trim().is_empty() {
        "https://generativelanguage.googleapis.com"
    } else {
        api_url.trim()
    };
    let body = GeminiApiClient::new(clean_url.to_string(), api_key.trim().to_string())
        .post_json(
            &format!("v1beta/models/{model}:generateContent"),
            &serde_json::json!({
                "contents": [{ "parts": [{ "text": prompt }] }],
                "generationConfig": {
                    "responseModalities": ["AUDIO"],
                    "speechConfig": {
                        "voiceConfig": {
                            "prebuiltVoiceConfig": { "voiceName": voice }
                        }
                    }
                }
            }),
            std::time::Duration::from_secs(90),
            "Gemini TTS request failed",
        )
        .await
        .map_err(|e| e.to_string())?;

    let b64 = body["candidates"][0]["content"]["parts"][0]["inlineData"]["data"]
        .as_str()
        .ok_or_else(|| "Gemini TTS returned no inlineData audio payload".to_string())?;
    let bytes = general_purpose::STANDARD
        .decode(b64)
        .map_err(|e| format!("Failed to decode Gemini audio base64: {e}"))?;
    Ok(AudioData {
        bytes,
        sample_rate: 24_000,
    })
}

fn decode_tts_audio_result(res: crate::tts::TtsAudioResult) -> Result<AudioData, String> {
    let raw = general_purpose::STANDARD
        .decode(&res.audio_base64)
        .map_err(|e| format!("Failed to decode synthesized audio base64: {e}"))?;
    if res.format.eq_ignore_ascii_case("wav") {
        let (pcm, sr) = read_pcm_s16le_wav(&raw).map_err(|e| e.to_string())?;
        Ok(AudioData {
            bytes: pcm,
            sample_rate: sr,
        })
    } else {
        decode_compressed_audio_to_pcm(&raw, &res.format).map_err(|e| e.to_string())
    }
}

fn decode_compressed_audio_to_pcm(bytes: &[u8], ext: &str) -> Result<AudioData, Box<dyn Error>> {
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
    let (pcm, sr) = read_pcm_s16le_wav(&wav)?;
    Ok(AudioData {
        bytes: pcm,
        sample_rate: sr,
    })
}
