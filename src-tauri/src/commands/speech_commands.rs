use crate::config::SettingsManager;
use crate::plugins::get_native_plugin_manager;
use crate::speech::SpeechManager;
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
) -> Result<String, String> {
    let audio_bytes = super::decode_base64_payload(&audio_base64)?;

    if audio_bytes.is_empty() {
        return Err("Przesłane dane audio są puste".to_string());
    }

    let manager = SpeechManager::new(settings_manager.inner().clone());
    manager
        .transcribe(&audio_bytes, &format, &lang, provider.as_deref())
        .await
}

#[tauri::command]
pub async fn paste_text_to_active_window(
    text: String,
    app_handle: tauri::AppHandle,
) -> Result<(), String> {
    crate::clipboard_watcher::paste_text_to_focused_window(&app_handle, &text).await
}
