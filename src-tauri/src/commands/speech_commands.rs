use crate::audiocpp::AudioCppState;
use crate::commands::model_commands::types::resolve_engine_models_dir;
use crate::config::SettingsManager;
use crate::plugins::get_native_plugin_manager;
use crate::speech::audio_capture::{
    CaptureSessionKind, NativeAudioDevice, NativeAudioManager, NativeRecordingResult,
};
use crate::speech::gguf_meta::{inspect_gguf_file, GgufInspectResult};
use crate::speech::hotkey_coordinator::DictationHotkeyManager;
use crate::speech::post_process::run_llm_speech_post_process;
use crate::speech::recordings_history::{SpeechRecordingEntry, SpeechRecordingsManager};
use crate::speech::transcribe_ffi::TranscribeDeviceInfo;
use crate::speech::transcribe_worker::get_transcribe_supervisor;
use crate::speech::{
    apply_speech_post_processing_with_prompted, resolve_local_gguf_model_path, SpeechManager,
};
use base64::Engine;
use std::path::PathBuf;
use abi_stable::std_types::{RResult, RSlice, RStr};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager, State};

static CHROME_LISTENING: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChromeSpeechEvent {
    pub r#type: String,
    #[serde(default)]
    pub text: Option<String>,
    #[serde(default)]
    pub error: Option<String>,
}

#[tauri::command]
pub async fn start_chrome_speech(
    lang: String,
    app_handle: AppHandle,
) -> Result<(), String> {
    tokio::task::spawn_blocking(move || {
        let mgr = get_native_plugin_manager();
        let mut engine = mgr
            .create_speech("chrome_speech")
            .ok_or_else(|| "Wtyczka 'chrome_speech.dll' nie została znaleziona w folderze plugins/".to_string())?;

        let _ = engine.init(RStr::from("{}"));
        match engine.transcribe(
            RSlice::from_slice(lang.as_bytes()),
            RStr::from("__CMD__"),
            RStr::from("start"),
        ) {
            RResult::ROk(_) => {
                CHROME_LISTENING.store(true, Ordering::SeqCst);

                let app = app_handle.clone();
                tauri::async_runtime::spawn(async move {
                    while CHROME_LISTENING.load(Ordering::SeqCst) {
                        tokio::time::sleep(std::time::Duration::from_millis(80)).await;
                        let mgr = get_native_plugin_manager();
                        if let Some(engine) = mgr.create_speech("chrome_speech") {
                            if let RResult::ROk(evt_str) = engine.transcribe(
                                RSlice::from_slice(&[]),
                                RStr::from("__CMD__"),
                                RStr::from("poll"),
                            ) {
                                let s = evt_str.as_str().trim();
                                if !s.is_empty() {
                                    if let Ok(event) = serde_json::from_str::<ChromeSpeechEvent>(s) {
                                        if event.r#type == "ended" || event.r#type == "error" {
                                            CHROME_LISTENING.store(false, Ordering::SeqCst);
                                        }
                                        let _ = app.emit("chrome-speech-event", event);
                                    }
                                }
                            }
                        }
                    }
                });
                Ok(())
            }
            RResult::RErr(err) => Err(err.to_string()),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn stop_chrome_speech(
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<(), String> {
    CHROME_LISTENING.store(false, Ordering::SeqCst);
    let settings = settings_manager.get();
    let mode = settings.speech.chrome_process_mode.clone();

    tokio::task::spawn_blocking(move || {
        let mgr = get_native_plugin_manager();
        if let Some(engine) = mgr.create_speech("chrome_speech") {
            let cmd = if mode == "close_on_stop" { "terminate" } else { "stop" };
            let _ = engine.transcribe(
                RSlice::from_slice(&[]),
                RStr::from("__CMD__"),
                RStr::from(cmd),
            );
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn is_chrome_speech_available() -> Result<bool, String> {
    let mgr = get_native_plugin_manager();
    if !mgr.has_speech("chrome_speech") {
        return Ok(false);
    }
    if let Some(engine) = mgr.create_speech("chrome_speech") {
        if let RResult::ROk(avail) = engine.transcribe(
            RSlice::from_slice(&[]),
            RStr::from("__CMD__"),
            RStr::from("is_available"),
        ) {
            return Ok(avail.as_str() == "true");
        }
    }
    Ok(false)
}

fn resolve_used_speech_model_label(
    speech: &crate::config::settings::SpeechSettings,
    used_provider: &str,
) -> String {
    if let Some(asr) = SpeechManager::runtime_asr_backend(used_provider) {
        if !speech.runtime_model.trim().is_empty() {
            return speech.runtime_model.clone();
        }
        if asr == crate::runtime_models::AsrBackend::Whisper {
            return speech.whisper_model_tier.clone();
        }
        return asr.default_model_ref().to_string();
    }
    if SpeechManager::is_local_gguf_provider(used_provider) {
        return speech.local_asr_model.clone();
    }
    speech.whisper_model_tier.clone()
}

#[tauri::command]
pub async fn transcribe_audio(
    audio_base64: String,
    format: String,
    lang: String,
    provider: Option<String>,
    app_handle: AppHandle,
    settings_manager: State<'_, Arc<SettingsManager>>,
    audiocpp_state: State<'_, AudioCppState>,
    hk_mgr: State<'_, Arc<DictationHotkeyManager>>,
    rec_mgr: State<'_, Arc<SpeechRecordingsManager>>,
) -> Result<String, String> {
    let audio_bytes = super::decode_base64_payload(&audio_base64)?;

    if audio_bytes.is_empty() {
        return Err("Przesłane dane audio są puste".to_string());
    }

    crate::tray::set_tray_phase(&app_handle, crate::tray::TrayPhase::Transcribing);
    hk_mgr.set_processing_busy(true);
    let manager = SpeechManager::new(settings_manager.inner().clone())
        .with_runtime_states(Some(audiocpp_state.inner().clone()));
    let res = manager
        .transcribe(&audio_bytes, &format, &lang, provider.as_deref())
        .await;
    hk_mgr.set_processing_busy(false);
    crate::tray::set_tray_phase(&app_handle, crate::tray::TrayPhase::Idle);

    if let Ok(ref text) = res
        && !text.trim().is_empty()
    {
        let speech = settings_manager.get().speech;
        let used_provider = provider.unwrap_or_else(|| speech.active_provider.clone());
        let used_model = resolve_used_speech_model_label(&speech, &used_provider);
        let duration_ms = wav_duration_ms(&audio_bytes);
        let _ = rec_mgr.record_entry(
            Some(&audio_bytes),
            &format,
            None,
            duration_ms,
            &used_provider,
            &used_model,
            &lang,
            text,
            speech.save_recordings_history,
            &speech.recording_retention,
        );
        crate::tray::refresh_tray(&app_handle);
    }

    res
}

fn wav_duration_ms(bytes: &[u8]) -> u64 {
    if bytes.len() >= 44 && bytes.starts_with(b"RIFF") {
        let byte_rate = u32::from_le_bytes([bytes[28], bytes[29], bytes[30], bytes[31]]);
        if byte_rate > 0 {
            let data_len = bytes.len().saturating_sub(44) as u64;
            return (data_len * 1000) / byte_rate as u64;
        }
    }
    0
}

#[tauri::command]
pub async fn paste_text_to_active_window(
    text: String,
    app_handle: tauri::AppHandle,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<(), String> {
    let speech = settings_manager.get().speech;
    crate::clipboard_watcher::paste_text_to_focused_window_with_options(
        &app_handle,
        &text,
        speech.restore_clipboard_after_paste,
        &speech.paste_method,
        speech.auto_submit_after_paste,
    )
    .await
}

#[tauri::command]
pub fn list_native_audio_devices() -> Result<Vec<NativeAudioDevice>, String> {
    NativeAudioManager::list_devices()
}

#[tauri::command]
pub fn start_native_recording(
    lang: String,
    provider: Option<String>,
    app_handle: AppHandle,
    audio_mgr: State<'_, Arc<NativeAudioManager>>,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<String, String> {
    let mut speech = settings_manager.get().speech;
    if let Some(p) = provider.filter(|s| !s.trim().is_empty()) {
        speech.active_provider = p;
    }
    let streaming_model_path =
        SpeechManager::resolve_streaming_gguf_model_path(&settings_manager, &speech);

    let vad_backend = audio_mgr.start_session(
        &app_handle,
        &speech,
        CaptureSessionKind::Dictation,
        &lang,
        streaming_model_path,
    )?;
    crate::tray::set_tray_phase(&app_handle, crate::tray::TrayPhase::Recording);
    Ok(vad_backend.to_string())
}

#[tauri::command]
pub async fn stop_native_recording(
    lang: Option<String>,
    app_handle: AppHandle,
    audio_mgr: State<'_, Arc<NativeAudioManager>>,
    settings_manager: State<'_, Arc<SettingsManager>>,
    hk_mgr: State<'_, Arc<DictationHotkeyManager>>,
    rec_mgr: State<'_, Arc<SpeechRecordingsManager>>,
) -> Result<NativeRecordingResult, String> {
    crate::tray::set_tray_phase(&app_handle, crate::tray::TrayPhase::Transcribing);
    hk_mgr.set_processing_busy(true);
    let mgr = Arc::clone(audio_mgr.inner());
    let stop_res = tokio::task::spawn_blocking(move || mgr.stop_recording())
        .await
        .map_err(|e| format!("Błąd zatrzymywania natywnego nagrania: {e}"));

    let mut result = match stop_res {
        Ok(Ok(r)) => r,
        Ok(Err(e)) => {
            hk_mgr.set_processing_busy(false);
            crate::tray::set_tray_phase(&app_handle, crate::tray::TrayPhase::Idle);
            return Err(e);
        }
        Err(e) => {
            hk_mgr.set_processing_busy(false);
            crate::tray::set_tray_phase(&app_handle, crate::tray::TrayPhase::Idle);
            return Err(e);
        }
    };

    if let Some(raw_stream) = result.stream_text.take() {
        let all_settings = settings_manager.get();
        let speech = &all_settings.speech;
        let lang_code = lang.unwrap_or_else(|| speech.language.clone());
        let cleaned = apply_speech_post_processing_with_prompted(
            &raw_stream,
            &lang_code,
            speech,
            result.stream_vocabulary_prompted,
        );
        let final_text = if speech.llm_post_process_enabled && !cleaned.is_empty() {
            run_llm_speech_post_process(&all_settings.llm, &cleaned, &speech.llm_post_process_prompt)
                .await
        } else {
            cleaned
        };
        if !final_text.is_empty() {
            let wav_bytes = base64::engine::general_purpose::STANDARD
                .decode(&result.wav_base64)
                .ok();
            let _ = rec_mgr.record_entry(
                wav_bytes.as_deref(),
                "wav",
                None,
                result.duration_ms,
                &speech.active_provider,
                &speech.local_asr_model,
                &lang_code,
                &final_text,
                speech.save_recordings_history,
                &speech.recording_retention,
            );
            crate::tray::refresh_tray(&app_handle);
        }
        result.stream_text = if final_text.is_empty() {
            None
        } else {
            Some(final_text)
        };
    }

    hk_mgr.set_processing_busy(false);
    crate::tray::set_tray_phase(&app_handle, crate::tray::TrayPhase::Idle);
    Ok(result)
}

#[tauri::command]
pub fn cancel_native_recording(
    app_handle: AppHandle,
    audio_mgr: State<'_, Arc<NativeAudioManager>>,
) -> Result<(), String> {
    audio_mgr.cancel_recording();
    crate::tray::set_tray_phase(&app_handle, crate::tray::TrayPhase::Idle);
    Ok(())
}

#[tauri::command]
pub fn start_native_mic_test(
    app_handle: AppHandle,
    audio_mgr: State<'_, Arc<NativeAudioManager>>,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<String, String> {
    let speech = settings_manager.get().speech;
    let vad_backend = audio_mgr.start_session(
        &app_handle,
        &speech,
        CaptureSessionKind::MicTest,
        &speech.language,
        None,
    )?;
    Ok(vad_backend.to_string())
}

#[tauri::command]
pub fn stop_native_mic_test(audio_mgr: State<'_, Arc<NativeAudioManager>>) -> Result<(), String> {
    audio_mgr.cancel_recording();
    Ok(())
}

#[tauri::command]
pub fn start_native_vad_continuous(
    lang: Option<String>,
    app_handle: AppHandle,
    audio_mgr: State<'_, Arc<NativeAudioManager>>,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<String, String> {
    let speech = settings_manager.get().speech;
    let effective_lang = lang.unwrap_or_else(|| speech.language.clone());
    let vad_backend = audio_mgr.start_session(
        &app_handle,
        &speech,
        CaptureSessionKind::ContinuousVad,
        &effective_lang,
        None,
    )?;
    Ok(vad_backend.to_string())
}

#[tauri::command]
pub fn stop_native_vad_continuous(
    audio_mgr: State<'_, Arc<NativeAudioManager>>,
) -> Result<(), String> {
    audio_mgr.cancel_recording();
    Ok(())
}

#[tauri::command]
pub async fn list_local_asr_devices(
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<Vec<TranscribeDeviceInfo>, String> {
    let speech = settings_manager.get().speech;
    let runtime_dir = {
        let d = resolve_engine_models_dir("transcribe", &settings_manager);
        if d.exists() {
            Some(d)
        } else if !speech.local_asr_models_dir.trim().is_empty() {
            Some(PathBuf::from(speech.local_asr_models_dir.trim()))
        } else {
            None
        }
    };
    let cpu_only = speech.local_asr_device.eq_ignore_ascii_case("cpu");
    tokio::task::spawn_blocking(move || {
        get_transcribe_supervisor().list_devices(runtime_dir.as_deref(), cpu_only)
    })
    .await
    .map_err(|e| format!("Błąd wątku listowania urządzeń ASR: {e}"))?
}

#[tauri::command]
pub fn inspect_local_gguf_model(
    model_id: Option<String>,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<GgufInspectResult, String> {
    let mut speech = settings_manager.get().speech;
    let explicit_id = model_id.as_deref().map(str::trim).filter(|s| !s.is_empty());
    if let Some(id) = explicit_id {
        speech.runtime_model = id.to_string();
        speech.local_asr_model = id.to_string();
    }
    let path = SpeechManager::resolve_streaming_gguf_model_path(&settings_manager, &speech)
        .or_else(|| resolve_local_gguf_model_path(&settings_manager, &speech))
        .ok_or_else(|| {
            let label = explicit_id.unwrap_or_else(|| {
                if !speech.runtime_model.trim().is_empty() {
                    speech.runtime_model.as_str()
                } else {
                    speech.local_asr_model.as_str()
                }
            });
            format!("Model GGUF '{}' nie jest zainstalowany.", label)
        })?;
    inspect_gguf_file(&path)
}

#[tauri::command]
pub fn notify_dictation_processing_state(
    busy: bool,
    hk_mgr: State<'_, Arc<DictationHotkeyManager>>,
) -> Result<(), String> {
    hk_mgr.set_processing_busy(busy);
    Ok(())
}

#[tauri::command]
pub async fn transcribe_audio_file(
    file_path: String,
    lang: String,
    provider: Option<String>,
    app_handle: AppHandle,
    settings_manager: State<'_, Arc<SettingsManager>>,
    audiocpp_state: State<'_, AudioCppState>,
    hk_mgr: State<'_, Arc<DictationHotkeyManager>>,
    rec_mgr: State<'_, Arc<SpeechRecordingsManager>>,
) -> Result<String, String> {
    let trimmed = file_path.trim();
    if trimmed.is_empty() {
        return Err("Ścieżka do pliku audio jest pusta".to_string());
    }
    let path = PathBuf::from(trimmed);
    let meta = tokio::fs::metadata(&path)
        .await
        .map_err(|e| format!("Nie można odczytać pliku audio: {e}"))?;
    if !meta.is_file() {
        return Err("Wybrana ścieżka nie jest plikiem".to_string());
    }
    const MAX_AUDIO_FILE_BYTES: u64 = 512 * 1024 * 1024;
    if meta.len() > MAX_AUDIO_FILE_BYTES {
        return Err("Plik audio przekracza limit 512 MB".to_string());
    }
    let audio_bytes = tokio::fs::read(&path)
        .await
        .map_err(|e| format!("Błąd odczytu pliku audio: {e}"))?;
    let format_hint = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("wav")
        .to_ascii_lowercase();

    crate::tray::set_tray_phase(&app_handle, crate::tray::TrayPhase::Transcribing);
    hk_mgr.set_processing_busy(true);
    let manager = SpeechManager::new(settings_manager.inner().clone())
        .with_runtime_states(Some(audiocpp_state.inner().clone()));
    let res = manager
        .transcribe(&audio_bytes, &format_hint, &lang, provider.as_deref())
        .await;
    hk_mgr.set_processing_busy(false);
    crate::tray::set_tray_phase(&app_handle, crate::tray::TrayPhase::Idle);

    if let Ok(ref text) = res
        && !text.trim().is_empty()
    {
        let speech = settings_manager.get().speech;
        let used_provider = provider.unwrap_or_else(|| speech.active_provider.clone());
        let used_model = resolve_used_speech_model_label(&speech, &used_provider);
        let duration_ms = wav_duration_ms(&audio_bytes);
        let _ = rec_mgr.record_entry(
            None,
            &format_hint,
            Some(trimmed.to_string()),
            duration_ms,
            &used_provider,
            &used_model,
            &lang,
            text,
            speech.save_recordings_history,
            &speech.recording_retention,
        );
        crate::tray::refresh_tray(&app_handle);
    }

    res
}

#[tauri::command]
pub fn show_dictation_overlay(
    phase: String,
    label: Option<String>,
    app_handle: AppHandle,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<(), String> {
    match phase.as_str() {
        "arming" | "recording" | "streaming" => {
            crate::tray::set_tray_phase(&app_handle, crate::tray::TrayPhase::Recording);
        }
        "transcribing" => {
            crate::tray::set_tray_phase(&app_handle, crate::tray::TrayPhase::Transcribing);
        }
        _ => crate::tray::set_tray_phase(&app_handle, crate::tray::TrayPhase::Idle),
    }

    let speech = settings_manager.get().speech;
    if !speech.dictation_overlay_enabled {
        crate::hide_dictation_overlay_window(&app_handle);
        return Ok(());
    }
    crate::show_dictation_overlay_window(
        &app_handle,
        &phase,
        label.as_deref(),
        &speech.dictation_overlay_position,
    );
    Ok(())
}

#[tauri::command]
pub fn hide_dictation_overlay(app_handle: AppHandle) -> Result<(), String> {
    crate::tray::set_tray_phase(&app_handle, crate::tray::TrayPhase::Idle);
    crate::hide_dictation_overlay_window(&app_handle);
    Ok(())
}

#[tauri::command]
pub fn cancel_dictation_session(
    app_handle: AppHandle,
    audio_mgr: State<'_, Arc<NativeAudioManager>>,
) -> Result<(), String> {
    audio_mgr.cancel_recording();
    get_transcribe_supervisor().cancel();
    let _ = app_handle.emit(
        "dictation-hotkey-action",
        crate::speech::hotkey_coordinator::DictationHotkeyActionEvent {
            action: "cancel".to_string(),
            mode: "overlay".to_string(),
            source: "overlay_button".to_string(),
        },
    );
    crate::tray::set_tray_phase(&app_handle, crate::tray::TrayPhase::Idle);
    crate::hide_dictation_overlay_window(&app_handle);
    Ok(())
}

pub async fn repaste_last_transcript_impl(app_handle: &AppHandle) -> Result<String, String> {
    let text = app_handle
        .try_state::<Arc<SpeechRecordingsManager>>()
        .and_then(|m| m.get_last_transcript())
        .ok_or_else(|| "Brak zapisanej ostatniej transkrypcji".to_string())?;
    let speech = app_handle
        .try_state::<Arc<SettingsManager>>()
        .map(|sm| sm.get().speech)
        .unwrap_or_default();
    crate::clipboard_watcher::paste_text_to_focused_window_with_options(
        app_handle,
        &text,
        speech.restore_clipboard_after_paste,
        &speech.paste_method,
        speech.auto_submit_after_paste,
    )
    .await?;
    Ok(text)
}

#[tauri::command]
pub fn get_last_transcript(rec_mgr: State<'_, Arc<SpeechRecordingsManager>>) -> Option<String> {
    rec_mgr.get_last_transcript()
}

#[tauri::command]
pub async fn repaste_last_transcript(app_handle: AppHandle) -> Result<String, String> {
    repaste_last_transcript_impl(&app_handle).await
}

#[tauri::command]
pub fn list_speech_recordings(
    rec_mgr: State<'_, Arc<SpeechRecordingsManager>>,
) -> Vec<SpeechRecordingEntry> {
    rec_mgr.list_entries()
}

#[tauri::command]
pub fn get_speech_recording_audio(
    id: String,
    rec_mgr: State<'_, Arc<SpeechRecordingsManager>>,
) -> Result<String, String> {
    let (bytes, ext) = rec_mgr.read_audio_bytes(&id)?;
    let mime = match ext.as_str() {
        "mp3" => "audio/mpeg",
        "m4a" | "aac" => "audio/mp4",
        "ogg" | "oga" => "audio/ogg",
        "opus" => "audio/opus",
        "flac" => "audio/flac",
        "webm" => "audio/webm",
        _ => "audio/wav",
    };
    let encoded = base64::engine::general_purpose::STANDARD.encode(bytes);
    Ok(format!("data:{mime};base64,{encoded}"))
}

#[tauri::command]
pub async fn retranscribe_speech_recording(
    id: String,
    provider_override: Option<String>,
    model_override: Option<String>,
    lang_override: Option<String>,
    app_handle: AppHandle,
    settings_manager: State<'_, Arc<SettingsManager>>,
    audiocpp_state: State<'_, AudioCppState>,
    hk_mgr: State<'_, Arc<DictationHotkeyManager>>,
    rec_mgr: State<'_, Arc<SpeechRecordingsManager>>,
) -> Result<SpeechRecordingEntry, String> {
    let (bytes, ext) = rec_mgr.read_audio_bytes(&id)?;
    let orig_settings = settings_manager.get();
    let mut override_settings = orig_settings.clone();
    if let Some(ref m) = model_override
        && !m.trim().is_empty()
    {
        override_settings.speech.local_asr_model = m.trim().to_string();
    }
    let effective_lang = lang_override
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| orig_settings.speech.language.clone());
    let effective_provider = provider_override
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| orig_settings.speech.active_provider.clone());

    if model_override.is_some() {
        let _ = settings_manager.save(override_settings.clone());
    }

    crate::tray::set_tray_phase(&app_handle, crate::tray::TrayPhase::Transcribing);
    hk_mgr.set_processing_busy(true);
    let manager = SpeechManager::new(settings_manager.inner().clone())
        .with_runtime_states(Some(audiocpp_state.inner().clone()));
    let res = manager
        .transcribe(&bytes, &ext, &effective_lang, Some(&effective_provider))
        .await;
    hk_mgr.set_processing_busy(false);
    crate::tray::set_tray_phase(&app_handle, crate::tray::TrayPhase::Idle);

    if model_override.is_some() {
        let _ = settings_manager.save(orig_settings);
    }

    let text = res?;
    let used_model = model_override
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| override_settings.speech.local_asr_model.clone());
    let updated = rec_mgr.update_entry_text(
        &id,
        &text,
        &effective_provider,
        &used_model,
        &effective_lang,
    )?;
    crate::tray::refresh_tray(&app_handle);
    Ok(updated)
}

#[tauri::command]
pub fn delete_speech_recording(
    id: String,
    rec_mgr: State<'_, Arc<SpeechRecordingsManager>>,
) -> Result<(), String> {
    rec_mgr.delete_entry(&id)
}

#[tauri::command]
pub fn clear_speech_recordings(
    app_handle: AppHandle,
    rec_mgr: State<'_, Arc<SpeechRecordingsManager>>,
) -> Result<(), String> {
    rec_mgr.clear_all()?;
    crate::tray::refresh_tray(&app_handle);
    Ok(())
}

#[tauri::command]
pub fn read_audio_cue_data_url(file_path: String) -> Result<String, String> {
    let trimmed = file_path.trim();
    if trimmed.is_empty() {
        return Err("Ścieżka pliku dźwiękowego jest pusta".to_string());
    }
    let path = PathBuf::from(trimmed);
    let meta = std::fs::metadata(&path).map_err(|e| format!("Nie można odczytać pliku: {e}"))?;
    if !meta.is_file() || meta.len() > 10 * 1024 * 1024 {
        return Err("Plik dźwiękowy jest nieprawidłowy lub przekracza 10 MB".to_string());
    }
    let bytes = std::fs::read(&path).map_err(|e| format!("Błąd odczytu pliku: {e}"))?;
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("wav")
        .to_ascii_lowercase();
    let mime = match ext.as_str() {
        "mp3" => "audio/mpeg",
        "ogg" => "audio/ogg",
        _ => "audio/wav",
    };
    let encoded = base64::engine::general_purpose::STANDARD.encode(bytes);
    Ok(format!("data:{mime};base64,{encoded}"))
}
