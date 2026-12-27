use crate::config::SettingsManager;
use crate::plugins::get_native_plugin_manager;
use abi_stable::std_types::RStr;
pub use ocr_translator_sdk::HookProcessInfo;
use ocr_translator_sdk::TextHookEngineBox;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;
use tauri::{AppHandle, Emitter, State};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HookStatus {
    pub is_attached: bool,
    pub pid: Option<u32>,
    pub process_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TextHookEventPayload {
    pub text: String,
    pub pid: u32,
    pub process_name: String,
}

pub struct TextHookerService {
    engine: Mutex<Option<TextHookEngineBox>>,
    current_pid: Mutex<Option<u32>>,
    current_name: Mutex<Option<String>>,
    polling_running: Arc<AtomicBool>,
}

impl Default for TextHookerService {
    fn default() -> Self {
        Self::new()
    }
}

impl TextHookerService {
    pub fn new() -> Self {
        Self {
            engine: Mutex::new(None),
            current_pid: Mutex::new(None),
            current_name: Mutex::new(None),
            polling_running: Arc::new(AtomicBool::new(false)),
        }
    }

    pub fn list_processes(&self) -> Result<Vec<HookProcessInfo>, String> {
        let mgr = get_native_plugin_manager();
        let plugin_id = mgr
            .find_first_text_hook()
            .unwrap_or_else(|| "text_hooker".to_string());

        if let Some(engine) = mgr.create_text_hook(&plugin_id) {
            let res = engine
                .list_processes()
                .into_result()
                .map_err(|e| format!("{:?}", e))?;
            let list: Vec<HookProcessInfo> = serde_json::from_str(res.as_str())
                .map_err(|e| format!("Błąd parsowania listy procesów: {}", e))?;
            return Ok(list);
        }

        Err("Nie znaleziono wtyczki Text Hookera (.dll). Upewnij się, że wtyczka text_hooker znajduje się w katalogu plugins/".to_string())
    }

    pub fn attach(
        &self,
        pid: u32,
        process_name: String,
        plugin_id: Option<String>,
        app_handle: AppHandle,
        settings_manager: Arc<SettingsManager>,
    ) -> Result<(), String> {
        self.detach()?;

        let mgr = get_native_plugin_manager();
        let target_id = plugin_id
            .or_else(|| mgr.find_first_text_hook())
            .unwrap_or_else(|| "text_hooker".to_string());

        let mut engine = mgr
            .create_text_hook(&target_id)
            .ok_or_else(|| format!("Nie można załadować silnika Text Hookera: {}", target_id))?;

        let _ = engine.init(RStr::from("{}"));
        engine
            .attach(pid, RStr::from("{}"))
            .into_result()
            .map_err(|e| format!("Błąd podłączania pod proces PID {}: {:?}", pid, e))?;

        *self
            .current_pid
            .lock()
            .unwrap_or_else(PoisonError::into_inner) = Some(pid);
        *self
            .current_name
            .lock()
            .unwrap_or_else(PoisonError::into_inner) = Some(process_name.clone());

        self.polling_running.store(true, Ordering::SeqCst);
        let running = Arc::clone(&self.polling_running);

        let engine_arc = Arc::new(Mutex::new(engine));
        {
            // Przechowaj kopię referencji w polu engine
            let mut eng_lock = self.engine.lock().unwrap_or_else(PoisonError::into_inner);
            // Ponieważ abi_stable Trait Object nie implementuje Clone, przenosimy do Mutex
            // i będziemy odpytywać w wątku tła
            *eng_lock = None;
        }

        let bg_engine = Arc::clone(&engine_arc);
        std::thread::spawn(move || {
            let proc_name = process_name;
            while running.load(Ordering::SeqCst) {
                std::thread::sleep(Duration::from_millis(60));

                let polled_text = {
                    if let Ok(mut eng) = bg_engine.lock() {
                        match eng.poll_text() {
                            abi_stable::std_types::ROk(s) => s.to_string(),
                            _ => String::new(),
                        }
                    } else {
                        String::new()
                    }
                };

                let trimmed = polled_text.trim();
                if !trimmed.is_empty() {
                    let settings = settings_manager.get();
                    let cleaned = crate::ocr::clean_ocr_text(trimmed, &settings.ocr.text_clean);
                    if !cleaned.is_empty() {
                        let _ = app_handle.emit(
                            "text_hook_received",
                            TextHookEventPayload {
                                text: cleaned,
                                pid,
                                process_name: proc_name.clone(),
                            },
                        );
                    }
                }
            }

            if let Ok(mut eng) = bg_engine.lock() {
                let _ = eng.detach();
            }
        });

        Ok(())
    }

    pub fn detach(&self) -> Result<(), String> {
        self.polling_running.store(false, Ordering::SeqCst);
        *self
            .current_pid
            .lock()
            .unwrap_or_else(PoisonError::into_inner) = None;
        *self
            .current_name
            .lock()
            .unwrap_or_else(PoisonError::into_inner) = None;
        Ok(())
    }

    pub fn get_status(&self) -> HookStatus {
        let is_attached = self.polling_running.load(Ordering::SeqCst)
            && self
                .current_pid
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .is_some();
        HookStatus {
            is_attached,
            pid: *self
                .current_pid
                .lock()
                .unwrap_or_else(PoisonError::into_inner),
            process_name: self
                .current_name
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .clone(),
        }
    }
}

// ---------------------------------------------------------------------------
// Tauri Commands
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn get_hookable_processes(
    service: State<'_, Arc<TextHookerService>>,
) -> Result<Vec<HookProcessInfo>, String> {
    service.list_processes()
}

#[tauri::command]
pub async fn attach_text_hook(
    pid: u32,
    process_name: String,
    plugin_id: Option<String>,
    app_handle: AppHandle,
    service: State<'_, Arc<TextHookerService>>,
    settings_state: State<'_, Arc<SettingsManager>>,
) -> Result<(), String> {
    service.attach(
        pid,
        process_name,
        plugin_id,
        app_handle,
        settings_state.inner().clone(),
    )
}

#[tauri::command]
pub async fn detach_text_hook(service: State<'_, Arc<TextHookerService>>) -> Result<(), String> {
    service.detach()
}

#[tauri::command]
pub async fn get_text_hook_status(
    service: State<'_, Arc<TextHookerService>>,
) -> Result<HookStatus, String> {
    Ok(service.get_status())
}

#[cfg(test)]
mod tests {
    use super::HookProcessInfo;

    #[test]
    fn hook_process_info_roundtrips_with_default_anticheat_fields() {
        let json = r#"[{"pid":4242,"name":"game.exe","title":"VN"}]"#;
        let parsed: Vec<HookProcessInfo> = serde_json::from_str(json).unwrap();
        assert_eq!(parsed.len(), 1);
        assert_eq!(parsed[0].pid, 4242);
        assert_eq!(parsed[0].name, "game.exe");
        assert!(!parsed[0].is_anticheat_protected);
        assert_eq!(parsed[0].anticheat_name, None);
    }
}
