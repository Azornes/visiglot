use crate::audiocpp::AudioCppState;
use crate::config::SettingsManager;
use crate::plugins::get_native_plugin_manager;
use crate::speech::SpeechManager;
use crate::speech::audio_capture::{
    CaptureSessionKind, NativeAudioDevice, NativeAudioManager, NativeRecordingResult,
};
use crate::speech::gguf_meta::{GgufInspectResult, inspect_gguf_file};
use crate::speech::hotkey_coordinator::DictationHotkeyManager;
use crate::speech::recordings_history::{SpeechRecordingEntry, SpeechRecordingsManager};
use crate::speech::transcribe_ffi::TranscribeDeviceInfo;
use crate::speech::transcribe_worker::get_transcribe_supervisor;
use abi_stable::std_types::{RResult, RSlice, RStr};
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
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
pub async fn start_chrome_speech(lang: String, app_handle: AppHandle) -> Result<(), String> {
    tokio::task::spawn_blocking(move || {
        let mgr = get_native_plugin_manager();
        let mut engine = mgr.create_speech("chrome_speech").ok_or_else(|| {
            "Wtyczka 'chrome_speech.dll' nie została znaleziona w folderze plugins/".to_string()
        })?;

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
                        if let Some(engine) = mgr.create_speech("chrome_speech")
                            && let RResult::ROk(evt_str) = engine.transcribe(
                                RSlice::from_slice(&[]),
                                RStr::from("__CMD__"),
                                RStr::from("poll"),
                            )
                        {
                            let s = evt_str.as_str().trim();
                            if !s.is_empty()
                                && let Ok(event) = serde_json::from_str::<ChromeSpeechEvent>(s)
                            {
                                if event.r#type == "ended" || event.r#type == "error" {
                                    CHROME_LISTENING.store(false, Ordering::SeqCst);
                                }
                                let _ = app.emit("chrome-speech-event", event);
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
            let cmd = if mode == "close_on_stop" {
                "terminate"
            } else {
                "stop"
            };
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
    speech.whisper_model_tier.clone()
}

struct SettingsRestoreGuard<'a> {
    settings_manager: &'a SettingsManager,
    original: Option<crate::config::AppSettings>,
}

impl Drop for SettingsRestoreGuard<'_> {
    fn drop(&mut self) {
        if let Some(orig) = self.original.take() {
            let _ = self.settings_manager.save(orig);
        }
    }
}

struct ProcessingBusyGuard<'a> {
    app_handle: &'a AppHandle,
    hk_mgr: &'a DictationHotkeyManager,
}

impl<'a> ProcessingBusyGuard<'a> {
    fn acquire(app_handle: &'a AppHandle, hk_mgr: &'a DictationHotkeyManager) -> Self {
        crate::tray::set_tray_phase(app_handle, crate::tray::TrayPhase::Transcribing);
        hk_mgr.set_processing_busy(true);
        Self { app_handle, hk_mgr }
    }
}

impl Drop for ProcessingBusyGuard<'_> {
    fn drop(&mut self) {
        self.hk_mgr.set_processing_busy(false);
        crate::tray::set_tray_phase(self.app_handle, crate::tray::TrayPhase::Idle);
    }
}

struct ManagedTranscriptionCtx<'a> {
    app_handle: &'a AppHandle,
    settings_manager: &'a Arc<SettingsManager>,
    audiocpp_state: &'a AudioCppState,
    hk_mgr: &'a DictationHotkeyManager,
}

async fn execute_managed_transcription(
    ctx: ManagedTranscriptionCtx<'_>,
    audio_bytes: &[u8],
    format: &str,
    lang: &str,
    provider: Option<&str>,
    force_llm_post_process: Option<bool>,
) -> Result<String, String> {
    let _busy_guard = ProcessingBusyGuard::acquire(ctx.app_handle, ctx.hk_mgr);
    let manager = SpeechManager::new(ctx.settings_manager.clone())
        .with_runtime_states(Some(ctx.audiocpp_state.clone()));
    manager
        .transcribe_with_options(audio_bytes, format, lang, provider, force_llm_post_process)
        .await
}

struct TranscriptionHistoryInput<'a> {
    stored_bytes: Option<&'a [u8]>,
    source_bytes: &'a [u8],
    format: &'a str,
    source_path: Option<String>,
    lang: &'a str,
    provider: Option<String>,
    text: &'a str,
}

fn record_transcription_if_nonempty(
    app_handle: &AppHandle,
    settings_manager: &SettingsManager,
    rec_mgr: &SpeechRecordingsManager,
    input: TranscriptionHistoryInput<'_>,
) {
    if input.text.trim().is_empty() {
        return;
    }
    let speech = settings_manager.get().speech;
    let used_provider = input
        .provider
        .unwrap_or_else(|| speech.active_provider.clone());
    let used_model = resolve_used_speech_model_label(&speech, &used_provider);
    let duration_ms = crate::audio::wav_duration_ms(input.source_bytes);
    let _ = rec_mgr.record_entry(
        crate::speech::recordings_history::RecordSpeechEntryRequest {
            audio_bytes: input.stored_bytes,
            audio_ext: input.format,
            source_file: input.source_path,
            duration_ms,
            provider: &used_provider,
            model: &used_model,
            language: input.lang,
            text: input.text,
            save_to_history: speech.save_recordings_history,
            retention: &speech.recording_retention,
        },
    );
    crate::tray::refresh_tray(app_handle);
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn transcribe_audio(
    audio_base64: String,
    format: String,
    lang: String,
    provider: Option<String>,
    force_llm_post_process: Option<bool>,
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

    let res = execute_managed_transcription(
        ManagedTranscriptionCtx {
            app_handle: &app_handle,
            settings_manager: settings_manager.inner(),
            audiocpp_state: audiocpp_state.inner(),
            hk_mgr: hk_mgr.inner(),
        },
        &audio_bytes,
        &format,
        &lang,
        provider.as_deref(),
        force_llm_post_process,
    )
    .await;

    if let Ok(ref text) = res {
        crate::speech::notices::clear(
            &app_handle,
            crate::speech::notices::DictationNoticeSource::Dictation,
        );
        record_transcription_if_nonempty(
            &app_handle,
            settings_manager.inner(),
            rec_mgr.inner(),
            TranscriptionHistoryInput {
                stored_bytes: Some(&audio_bytes),
                source_bytes: &audio_bytes,
                format: &format,
                source_path: None,
                lang: &lang,
                provider,
                text,
            },
        );
    }

    res
}

#[tauri::command]
pub async fn paste_text_to_active_window(
    text: String,
    app_handle: tauri::AppHandle,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<(), String> {
    if crate::speech::is_silence_punctuation_artifact(&text) {
        return Ok(());
    }
    let speech = settings_manager.get().speech;
    let res = crate::clipboard_watcher::paste_text_to_focused_window_with_config(
        &app_handle,
        &text,
        &crate::clipboard_watcher::PasteOptions {
            restore_clipboard: speech.restore_clipboard_after_paste,
            paste_method: &speech.paste_method,
            auto_submit: speech.auto_submit_after_paste,
            auto_submit_key: &speech.auto_submit_key,
            append_trailing_space: speech.append_trailing_space,
            paste_delay_ms: speech.paste_delay_ms,
            paste_delay_after_ms: speech.paste_delay_after_ms,
            external_script: &speech.external_paste_script,
        },
    )
    .await;
    if let Err(ref err) = res
        && speech.dictation_overlay_enabled
    {
        let code = crate::classify_dictation_notice_code(err);
        let level = if code == "paste_blocked_elevated" {
            "warning"
        } else {
            "error"
        };
        crate::show_dictation_notice(
            &app_handle,
            level,
            code,
            None,
            &speech.dictation_overlay_position,
        );
    }
    res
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
    force_llm_post_process: Option<bool>,
    app_handle: AppHandle,
    audio_mgr: State<'_, Arc<NativeAudioManager>>,
    settings_manager: State<'_, Arc<SettingsManager>>,
    hk_mgr: State<'_, Arc<DictationHotkeyManager>>,
    rec_mgr: State<'_, Arc<SpeechRecordingsManager>>,
) -> Result<NativeRecordingResult, String> {
    let _busy_guard = ProcessingBusyGuard::acquire(&app_handle, &hk_mgr);
    let mgr = Arc::clone(audio_mgr.inner());
    let stop_res = tokio::task::spawn_blocking(move || mgr.stop_recording())
        .await
        .map_err(|e| format!("Błąd zatrzymywania natywnego nagrania: {e}"));

    let mut result = match stop_res {
        Ok(Ok(r)) => r,
        Ok(Err(e)) | Err(e) => return Err(e),
    };

    if let Some(raw_stream) = result.stream_text.take() {
        let speech = settings_manager.get().speech;
        let lang_code = lang.unwrap_or_else(|| speech.language.clone());
        let sup = get_transcribe_supervisor();
        let model_languages = sup.loaded_model_languages();
        let post_lang = if speech.translate_to_english && sup.loaded_model_supports_translate() {
            "en"
        } else {
            lang_code.as_str()
        };
        let final_text = SpeechManager::finalize_transcript_with_options(
            &settings_manager,
            &raw_stream,
            post_lang,
            result.stream_vocabulary_prompted,
            &model_languages,
            force_llm_post_process,
        )
        .await;
        if !final_text.is_empty() {
            let wav_bytes = base64::engine::general_purpose::STANDARD
                .decode(&result.wav_base64)
                .ok();
            let used_model = resolve_used_speech_model_label(&speech, &speech.active_provider);
            let _ = rec_mgr.record_entry(
                crate::speech::recordings_history::RecordSpeechEntryRequest {
                    audio_bytes: wav_bytes.as_deref(),
                    audio_ext: "wav",
                    source_file: None,
                    duration_ms: result.duration_ms,
                    provider: &speech.active_provider,
                    model: &used_model,
                    language: &lang_code,
                    text: &final_text,
                    save_to_history: speech.save_recordings_history,
                    retention: &speech.recording_retention,
                },
            );
            crate::tray::refresh_tray(&app_handle);
        }
        result.stream_text = if final_text.is_empty() {
            None
        } else {
            Some(final_text)
        };
    }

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
    let runtime_dir = SpeechManager::resolve_transcribe_runtime_dir(&settings_manager);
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
    }
    let path = SpeechManager::resolve_streaming_gguf_model_path(&settings_manager, &speech)
        .ok_or_else(|| {
            let label = explicit_id.unwrap_or(speech.runtime_model.as_str());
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
#[allow(clippy::too_many_arguments)]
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

    let res = execute_managed_transcription(
        ManagedTranscriptionCtx {
            app_handle: &app_handle,
            settings_manager: settings_manager.inner(),
            audiocpp_state: audiocpp_state.inner(),
            hk_mgr: hk_mgr.inner(),
        },
        &audio_bytes,
        &format_hint,
        &lang,
        provider.as_deref(),
        None,
    )
    .await;

    if let Ok(ref text) = res {
        crate::speech::notices::clear(
            &app_handle,
            crate::speech::notices::DictationNoticeSource::File,
        );
        record_transcription_if_nonempty(
            &app_handle,
            settings_manager.inner(),
            rec_mgr.inner(),
            TranscriptionHistoryInput {
                stored_bytes: None,
                source_bytes: &audio_bytes,
                format: &format_hint,
                source_path: Some(trimmed.to_string()),
                lang: &lang,
                provider,
                text,
            },
        );
    } else if let Err(ref err) = res {
        crate::speech::notices::raise(
            &app_handle,
            crate::speech::notices::DictationNotice::new(
                "file_transcription_failed",
                crate::speech::notices::DictationNoticeLevel::Error,
                crate::speech::notices::DictationNoticeSource::File,
                Some(err.clone()),
            ),
        );
    }

    res
}

#[tauri::command]
pub fn show_dictation_overlay(
    phase: String,
    label: Option<String>,
    notice_code: Option<String>,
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
    if matches!(phase.as_str(), "error" | "warning") {
        let code = notice_code
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| {
                label
                    .as_deref()
                    .map(crate::classify_dictation_notice_code)
                    .unwrap_or(if phase == "warning" {
                        "paste_blocked_elevated"
                    } else {
                        "transcription_failed"
                    })
            });
        crate::show_dictation_notice(
            &app_handle,
            &phase,
            code,
            label.as_deref(),
            &speech.dictation_overlay_position,
        );
        return Ok(());
    }
    crate::show_dictation_overlay_window_with_notice(
        &app_handle,
        &phase,
        label.as_deref(),
        notice_code.as_deref(),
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
pub fn take_pending_dictation_action(
    pending: State<'_, crate::PendingDictationAction>,
) -> Option<crate::speech::hotkey_coordinator::DictationHotkeyActionEvent> {
    pending.0.lock().ok().and_then(|mut slot| slot.take())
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
            force_llm_post_process: false,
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
    let res = crate::clipboard_watcher::paste_text_to_focused_window_with_config(
        app_handle,
        &text,
        &crate::clipboard_watcher::PasteOptions {
            restore_clipboard: speech.restore_clipboard_after_paste,
            paste_method: &speech.paste_method,
            auto_submit: speech.auto_submit_after_paste,
            auto_submit_key: &speech.auto_submit_key,
            append_trailing_space: speech.append_trailing_space,
            paste_delay_ms: speech.paste_delay_ms,
            paste_delay_after_ms: speech.paste_delay_after_ms,
            external_script: &speech.external_paste_script,
        },
    )
    .await;
    if let Err(ref err) = res
        && speech.dictation_overlay_enabled
    {
        let code = crate::classify_dictation_notice_code(err);
        let level = if code == "paste_blocked_elevated" {
            "warning"
        } else {
            "error"
        };
        crate::show_dictation_notice(
            app_handle,
            level,
            code,
            None,
            &speech.dictation_overlay_position,
        );
    }
    res?;
    Ok(text)
}

#[tauri::command]
pub fn list_speech_recordings(
    rec_mgr: State<'_, Arc<SpeechRecordingsManager>>,
) -> Vec<SpeechRecordingEntry> {
    rec_mgr.list_entries()
}

#[tauri::command]
pub fn toggle_speech_recording_saved(
    id: String,
    rec_mgr: State<'_, Arc<SpeechRecordingsManager>>,
) -> Result<bool, String> {
    rec_mgr.toggle_saved(&id)
}

#[tauri::command]
pub fn get_dictation_notices(
    store: State<'_, crate::speech::notices::DictationNoticeStore>,
) -> Vec<crate::speech::notices::DictationNotice> {
    store.list()
}

#[tauri::command]
pub fn dismiss_dictation_notice(
    source: crate::speech::notices::DictationNoticeSource,
    code: String,
    app_handle: AppHandle,
) {
    crate::speech::notices::clear_matching(&app_handle, source, Some(&code));
}

#[tauri::command]
pub async fn run_keyboard_diagnostic(
    duration_secs: Option<u32>,
) -> Result<crate::speech::hotkey_coordinator::KeyboardDiagnosticReport, String> {
    let secs = duration_secs.unwrap_or(5).clamp(3, 15);
    tokio::task::spawn_blocking(move || {
        crate::speech::hotkey_coordinator::run_keyboard_diagnostic_blocking(secs)
    })
    .await
    .map_err(|e| format!("Keyboard diagnostic task failed: {e}"))?
}

#[tauri::command]
pub fn get_speech_recording_audio(
    id: String,
    rec_mgr: State<'_, Arc<SpeechRecordingsManager>>,
) -> Result<String, String> {
    let (bytes, ext) = rec_mgr.read_audio_bytes(&id)?;
    Ok(crate::audio::encode_audio_data_url(
        &bytes,
        &ext,
        "audio/wav",
    ))
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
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
        override_settings.speech.runtime_model = m.trim().to_string();
    }
    let effective_lang = lang_override
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| orig_settings.speech.language.clone());
    let effective_provider = provider_override
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| orig_settings.speech.active_provider.clone());

    let _restore_guard = if model_override.is_some() {
        let _ = settings_manager.save(override_settings.clone());
        Some(SettingsRestoreGuard {
            settings_manager: settings_manager.inner(),
            original: Some(orig_settings),
        })
    } else {
        None
    };

    let res = execute_managed_transcription(
        ManagedTranscriptionCtx {
            app_handle: &app_handle,
            settings_manager: settings_manager.inner(),
            audiocpp_state: audiocpp_state.inner(),
            hk_mgr: hk_mgr.inner(),
        },
        &bytes,
        &ext,
        &effective_lang,
        Some(&effective_provider),
        None,
    )
    .await;

    drop(_restore_guard);

    let text = res?;
    let used_model = model_override
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| {
            resolve_used_speech_model_label(&override_settings.speech, &effective_provider)
        });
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
pub fn search_speech_recordings(
    query: String,
    rec_mgr: State<'_, Arc<SpeechRecordingsManager>>,
) -> Vec<SpeechRecordingEntry> {
    rec_mgr.search_entries(&query)
}

#[tauri::command]
pub fn export_speech_recordings(
    format: String,
    rec_mgr: State<'_, Arc<SpeechRecordingsManager>>,
) -> String {
    rec_mgr.export_entries(&format)
}

#[tauri::command]
pub fn read_audio_cue_data_url(file_path: String) -> Result<String, String> {
    const MAX_CUE_BYTES: u64 = 10 * 1024 * 1024;
    crate::audio::read_audio_file_data_url(
        &file_path,
        MAX_CUE_BYTES,
        "audio/wav",
        "Ścieżka pliku dźwiękowego jest pusta",
    )
}

#[tauri::command]
pub fn enqueue_speech_file_job(
    file_path: String,
    lang: String,
    provider: Option<String>,
    model_override: Option<String>,
    app_handle: AppHandle,
    jobs: State<'_, Arc<crate::speech::transcription_jobs::SpeechJobQueue>>,
) -> Result<crate::speech::transcription_jobs::SpeechTranscriptionJob, String> {
    let trimmed = file_path.trim();
    if trimmed.is_empty() {
        return Err("Ścieżka do pliku audio jest pusta".to_string());
    }
    let path = PathBuf::from(trimmed);
    if !path.is_file() {
        return Err("Wybrana ścieżka nie jest plikiem".to_string());
    }
    Ok(jobs.enqueue_file(&app_handle, path, lang, provider, model_override))
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn enqueue_speech_retranscribe_job(
    recording_id: String,
    lang: Option<String>,
    provider: Option<String>,
    model_override: Option<String>,
    app_handle: AppHandle,
    settings_manager: State<'_, Arc<SettingsManager>>,
    rec_mgr: State<'_, Arc<SpeechRecordingsManager>>,
    jobs: State<'_, Arc<crate::speech::transcription_jobs::SpeechJobQueue>>,
) -> Result<crate::speech::transcription_jobs::SpeechTranscriptionJob, String> {
    let entry = rec_mgr
        .get_entry(&recording_id)
        .ok_or_else(|| "Nie znaleziono nagrania".to_string())?;
    let effective_lang = lang
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| settings_manager.get().speech.language);
    let label = entry
        .source_file
        .as_deref()
        .and_then(|p| std::path::Path::new(p).file_name().and_then(|n| n.to_str()))
        .unwrap_or(&recording_id)
        .to_string();
    Ok(jobs.enqueue_retranscribe(
        &app_handle,
        recording_id,
        label,
        effective_lang,
        provider,
        model_override,
    ))
}

#[tauri::command]
pub fn cancel_speech_job(
    job_id: String,
    app_handle: AppHandle,
    jobs: State<'_, Arc<crate::speech::transcription_jobs::SpeechJobQueue>>,
) -> bool {
    jobs.cancel(&app_handle, &job_id)
}

#[tauri::command]
pub fn list_speech_jobs(
    jobs: State<'_, Arc<crate::speech::transcription_jobs::SpeechJobQueue>>,
) -> Vec<crate::speech::transcription_jobs::SpeechTranscriptionJob> {
    jobs.list()
}

#[tauri::command]
pub async fn capture_hotkey_with_handy_keys(
    timeout_ms: Option<u64>,
) -> Result<Option<String>, String> {
    let ms = timeout_ms.unwrap_or(5000);
    tokio::task::spawn_blocking(move || {
        crate::speech::hotkey_coordinator::capture_hotkey_with_handy_keys(ms)
    })
    .await
    .map_err(|e| format!("Błąd wątku przechwytywania skrótu: {e}"))?
}

#[tauri::command]
pub fn play_native_sound_cue(
    kind: String,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> bool {
    let settings = settings_manager.get();
    if !settings.ui.sound_cues_enabled {
        return true;
    }
    let theme = settings.speech.sound_theme.as_str();
    let custom_path = match kind.trim().to_ascii_lowercase().as_str() {
        "start" => Some(settings.speech.sound_custom_start_path.as_str()),
        "stop" => Some(settings.speech.sound_custom_stop_path.as_str()),
        _ => None,
    };
    crate::speech::native_sound::play_cue(
        &kind,
        theme,
        custom_path,
        settings.speech.audio_feedback_volume,
    )
}

#[tauri::command]
pub async fn diarize_audio_file(
    file_path: String,
    model_id: Option<String>,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<Vec<crate::speech::transcribe_ffi::SpeakerSegment>, String> {
    let sm = settings_manager.inner().clone();
    run_diarize_path(sm, PathBuf::from(file_path.trim()), model_id).await
}

#[tauri::command]
pub async fn diarize_speech_recording(
    recording_id: String,
    model_id: Option<String>,
    rec_mgr: State<'_, Arc<SpeechRecordingsManager>>,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<Vec<crate::speech::transcribe_ffi::SpeakerSegment>, String> {
    let path = rec_mgr.resolve_audio_path(recording_id.trim())?;
    let sm = settings_manager.inner().clone();
    run_diarize_path(sm, path, model_id).await
}

async fn run_diarize_path(
    sm: Arc<SettingsManager>,
    p: PathBuf,
    model_id: Option<String>,
) -> Result<Vec<crate::speech::transcribe_ffi::SpeakerSegment>, String> {
    tokio::task::spawn_blocking(move || {
        if !p.is_file() {
            return Err(format!("Plik audio nie istnieje: {}", p.display()));
        }
        let (runtime_dir, model_path) =
            SpeechManager::resolve_runtime_gguf_for_role(&sm, "diarize", model_id.as_deref())?;
        let dll_path = crate::speech::transcribe_ffi::find_runtime_dll(runtime_dir.as_deref())
            .ok_or_else(|| {
                "Brak zainstalowanej biblioteki transcribe.dll. Zainstaluj runtime w Centrum Modeli."
                    .to_string()
            })?;
        let bytes = std::fs::read(&p).map_err(|e| format!("Błąd odczytu pliku audio: {e}"))?;
        let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("wav");
        let pcm = crate::speech::audio_decode::decode_audio_bytes_to_mono_pcm(&bytes, ext, 16_000)?;
        let force_cpu = sm
            .get()
            .speech
            .local_asr_device
            .trim()
            .eq_ignore_ascii_case("cpu");
        let handle =
            crate::speech::transcribe_ffi::DiarizeHandle::load(&dll_path, &model_path, force_cpu)?;
        handle.run(&pcm)
    })
    .await
    .map_err(|e| format!("Błąd zadania diaryzacji: {e}"))?
}

#[tauri::command]
pub async fn detect_speech_turn(
    audio_base64: String,
    format: String,
    model_id: Option<String>,
    threshold: Option<f64>,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<crate::speech::transcribe_ffi::TurnDetectionResult, String> {
    let sm = settings_manager.inner().clone();
    tokio::task::spawn_blocking(move || {
        let (runtime_dir, model_path) = SpeechManager::resolve_runtime_gguf_for_role(
            &sm,
            "turn-detection",
            model_id.as_deref(),
        )?;
        let dll_path = crate::speech::transcribe_ffi::find_runtime_dll(runtime_dir.as_deref())
            .ok_or_else(|| {
                "Brak zainstalowanej biblioteki transcribe.dll. Zainstaluj runtime w Centrum Modeli."
                    .to_string()
            })?;
        let bytes = crate::commands::decode_base64_payload(&audio_base64)?;
        let pcm =
            crate::speech::audio_decode::decode_audio_bytes_to_mono_pcm(&bytes, &format, 16_000)?;
        let handle =
            crate::speech::transcribe_ffi::TurnHandle::load(&dll_path, &model_path, true)?;
        handle.score(&pcm, threshold)
    })
    .await
    .map_err(|e| format!("Błąd zadania turn-detection: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::{SettingsRestoreGuard, read_audio_cue_data_url};
    use crate::config::SettingsManager;

    #[test]
    fn settings_restore_guard_restores_original_on_drop() {
        let dir = tempfile::tempdir().unwrap();
        let mgr = SettingsManager::new(dir.path().to_path_buf());
        let mut orig = mgr.get();
        orig.speech.runtime_model = "base".to_string();
        mgr.save(orig.clone()).unwrap();

        let mut modified = orig.clone();
        modified.speech.runtime_model = "large-v3".to_string();
        mgr.save(modified).unwrap();

        {
            let _guard = SettingsRestoreGuard {
                settings_manager: &mgr,
                original: Some(orig),
            };
            assert_eq!(mgr.get().speech.runtime_model, "large-v3");
        }

        assert_eq!(mgr.get().speech.runtime_model, "base");
    }

    #[test]
    fn read_audio_cue_data_url_validates_and_maps_mimes() {
        assert!(read_audio_cue_data_url("  ".to_string()).is_err());

        let dir = tempfile::tempdir().unwrap();
        let missing = dir.path().join("missing.wav");
        assert!(read_audio_cue_data_url(missing.to_string_lossy().to_string()).is_err());

        for (name, expected_mime) in [
            ("cue.mp3", "audio/mpeg"),
            ("cue.OGG", "audio/ogg"),
            ("cue.wav", "audio/wav"),
            ("cue.unknown", "audio/wav"),
        ] {
            let p = dir.path().join(name);
            std::fs::write(&p, b"AB").unwrap();
            let url = read_audio_cue_data_url(p.to_string_lossy().to_string()).unwrap();
            assert_eq!(url, format!("data:{expected_mime};base64,QUI="));
        }
    }

    #[test]
    fn wav_duration_ms_computes_duration_and_rejects_invalid_headers() {
        assert_eq!(crate::audio::wav_duration_ms(b"short"), 0);
        let pcm = vec![0u8; 32_000]; // 16kHz * 16-bit mono = 32,000 bytes/sec => 1000ms
        let wav = crate::audio::encode_pcm_s16le_wav_bytes(&pcm, 16_000).unwrap();
        assert_eq!(crate::audio::wav_duration_ms(&wav), 1000);
    }
}
