use crate::audiocpp::AudioCppState;
use crate::config::SettingsManager;
use crate::plugins::get_native_plugin_manager;
use crate::python_backend::PythonBackendState;
use crate::speech::audio_capture::{
    CaptureSessionKind, NativeAudioDevice, NativeAudioManager, NativeRecordingResult,
};
use crate::speech::{
    apply_speech_post_processing_with_prompted, resolve_local_gguf_model_path, SpeechManager,
};
use abi_stable::std_types::{RResult, RSlice, RStr};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};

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

#[tauri::command]
pub async fn transcribe_audio(
    audio_base64: String,
    format: String,
    lang: String,
    provider: Option<String>,
    settings_manager: State<'_, Arc<SettingsManager>>,
    python_backend: State<'_, PythonBackendState>,
    audiocpp_state: State<'_, AudioCppState>,
) -> Result<String, String> {
    let audio_bytes = super::decode_base64_payload(&audio_base64)?;

    if audio_bytes.is_empty() {
        return Err("Przesłane dane audio są puste".to_string());
    }

    let manager = SpeechManager::new(settings_manager.inner().clone()).with_runtime_states(
        Some(python_backend.inner().clone()),
        Some(audiocpp_state.inner().clone()),
    );
    manager
        .transcribe(&audio_bytes, &format, &lang, provider.as_deref())
        .await
}

#[tauri::command]
pub async fn paste_text_to_active_window(
    text: String,
    app_handle: tauri::AppHandle,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<(), String> {
    let restore = settings_manager.get().speech.restore_clipboard_after_paste;
    crate::clipboard_watcher::paste_text_to_focused_window_with_restore(&app_handle, &text, restore)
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
    let speech = settings_manager.get().speech;
    let active = provider.unwrap_or_else(|| speech.active_provider.clone());
    let streaming_model_path = if SpeechManager::is_local_gguf_provider(&active) {
        resolve_local_gguf_model_path(&settings_manager, &speech)
    } else {
        None
    };

    let vad_backend = audio_mgr.start_session(
        &app_handle,
        &speech,
        CaptureSessionKind::Dictation,
        &lang,
        streaming_model_path,
    )?;
    Ok(vad_backend.to_string())
}

#[tauri::command]
pub async fn stop_native_recording(
    lang: Option<String>,
    audio_mgr: State<'_, Arc<NativeAudioManager>>,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<NativeRecordingResult, String> {
    let mgr = Arc::clone(audio_mgr.inner());
    let mut result = tokio::task::spawn_blocking(move || mgr.stop_recording())
        .await
        .map_err(|e| format!("Błąd zatrzymywania natywnego nagrania: {e}"))??;

    if let Some(raw_stream) = result.stream_text.take() {
        let speech = settings_manager.get().speech;
        let lang_code = lang.unwrap_or_else(|| speech.language.clone());
        let cleaned = apply_speech_post_processing_with_prompted(
            &raw_stream,
            &lang_code,
            &speech,
            result.stream_vocabulary_prompted,
        );
        result.stream_text = if cleaned.is_empty() {
            None
        } else {
            Some(cleaned)
        };
    }

    Ok(result)
}

#[tauri::command]
pub fn cancel_native_recording(audio_mgr: State<'_, Arc<NativeAudioManager>>) -> Result<(), String> {
    audio_mgr.cancel_recording();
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
