use crate::config::SettingsManager;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_clipboard_manager::ClipboardExt;

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardCapturedPayload {
    pub text: String,
    pub auto_translate: bool,
}

#[derive(Default)]
pub struct ClipboardWatcher {
    is_running: Arc<AtomicBool>,
}

impl ClipboardWatcher {
    pub fn new() -> Self {
        Self {
            is_running: Arc::new(AtomicBool::new(false)),
        }
    }

    pub fn start(&self, app_handle: AppHandle, settings_manager: Arc<SettingsManager>) {
        if self.is_running.swap(true, Ordering::SeqCst) {
            return;
        }

        let is_running = self.is_running.clone();
        tauri::async_runtime::spawn(async move {
            log::info!("[ClipboardWatcher] Started monitoring system clipboard.");
            #[cfg(windows)]
            let mut last_seq = unsafe { windows::Win32::System::DataExchange::GetClipboardSequenceNumber() };
            #[cfg(not(windows))]
            let mut last_seq: u32 = 0;
            let mut last_text = String::new();

            while is_running.load(Ordering::Relaxed) {
                tokio::time::sleep(tokio::time::Duration::from_millis(300)).await;

                let settings = settings_manager.get();
                if !settings.translation.clipboard_watcher_enabled {
                    continue;
                }

                #[cfg(windows)]
                let current_seq = unsafe { windows::Win32::System::DataExchange::GetClipboardSequenceNumber() };

                #[cfg(not(windows))]
                let current_seq = last_seq.wrapping_add(1);

                if current_seq != last_seq {
                    last_seq = current_seq;

                    // Short delay to let the clipboard owner finish writing
                    tokio::time::sleep(tokio::time::Duration::from_millis(30)).await;

                    if let Ok(text) = app_handle.clipboard().read_text() {
                        let trimmed = text.trim();
                        if !trimmed.is_empty() && trimmed != last_text && trimmed.len() <= 10000 {
                            last_text = trimmed.to_string();
                            log::info!("[ClipboardWatcher] Captured clipboard text ({} chars)", trimmed.len());
                            let payload = ClipboardCapturedPayload {
                                text: trimmed.to_string(),
                                auto_translate: settings.translation.clipboard_watcher_auto_translate,
                            };
                            let _ = app_handle.emit("clipboard-text-captured", payload);
                        }
                    }
                }
            }
            log::info!("[ClipboardWatcher] Stopped clipboard monitoring.");
        });
    }

    pub fn stop(&self) {
        self.is_running.store(false, Ordering::SeqCst);
    }
}

// -------------------------------------------------------------
// Selection Translation Helpers (划词翻译 / Pop-up Selection)
// -------------------------------------------------------------

#[cfg(windows)]
pub fn get_cursor_pos() -> (i32, i32) {
    use windows::Win32::Foundation::POINT;
    use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;
    let mut pt = POINT { x: 0, y: 0 };
    unsafe {
        let _ = GetCursorPos(&mut pt);
    }
    (pt.x, pt.y)
}

#[cfg(not(windows))]
pub fn get_cursor_pos() -> (i32, i32) {
    (200, 200)
}

#[cfg(windows)]
fn send_key_event(vk: windows::Win32::UI::Input::KeyboardAndMouse::VIRTUAL_KEY, flags: windows::Win32::UI::Input::KeyboardAndMouse::KEYBD_EVENT_FLAGS) {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT,
    };
    let input = [INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: vk,
                wScan: 0,
                dwFlags: flags,
                time: 0,
                dwExtraInfo: 0,
            },
        },
    }];
    unsafe {
        SendInput(&input, std::mem::size_of::<INPUT>() as i32);
    }
}

#[cfg(windows)]
pub fn release_modifiers() {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        KEYEVENTF_KEYUP, VIRTUAL_KEY, VK_CONTROL, VK_LCONTROL, VK_LMENU, VK_LSHIFT, VK_LWIN,
        VK_MENU, VK_RCONTROL, VK_RMENU, VK_RSHIFT, VK_RWIN, VK_SHIFT,
    };

    let keys_to_release = [
        VK_MENU,
        VK_LMENU,
        VK_RMENU,
        VK_SHIFT,
        VK_LSHIFT,
        VK_RSHIFT,
        VK_LWIN,
        VK_RWIN,
        VIRTUAL_KEY(0x53), // 'S' key
        VK_CONTROL,
        VK_LCONTROL,
        VK_RCONTROL,
    ];

    for &vk in &keys_to_release {
        send_key_event(vk, KEYEVENTF_KEYUP);
    }
}

#[cfg(windows)]
pub async fn wait_for_modifiers_release() {
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_MENU};
    let deadline = tokio::time::Instant::now() + tokio::time::Duration::from_millis(100);
    while tokio::time::Instant::now() < deadline {
        let is_alt_down = (unsafe { GetAsyncKeyState(VK_MENU.0 as i32) } as u16 & 0x8000) != 0;
        if !is_alt_down {
            break;
        }
        tokio::time::sleep(tokio::time::Duration::from_millis(10)).await;
    }
}

#[cfg(windows)]
pub async fn simulate_ctrl_c() {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        KEYEVENTF_KEYUP, VIRTUAL_KEY, VK_CONTROL,
    };
    let vk_c = VIRTUAL_KEY(0x43); // 'C' key

    // 1. Explicitly release modifier keys (especially Alt) before sending Ctrl+C
    release_modifiers();
    tokio::time::sleep(tokio::time::Duration::from_millis(25)).await;

    // 2. Ctrl down
    send_key_event(VK_CONTROL, Default::default());
    tokio::time::sleep(tokio::time::Duration::from_millis(15)).await;

    // 3. C down
    send_key_event(vk_c, Default::default());
    tokio::time::sleep(tokio::time::Duration::from_millis(15)).await;

    // 4. C up
    send_key_event(vk_c, KEYEVENTF_KEYUP);
    tokio::time::sleep(tokio::time::Duration::from_millis(15)).await;

    // 5. Ctrl up
    send_key_event(VK_CONTROL, KEYEVENTF_KEYUP);
}

#[cfg(windows)]
pub async fn simulate_ctrl_v() {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        KEYEVENTF_KEYUP, VIRTUAL_KEY, VK_CONTROL,
    };
    let vk_v = VIRTUAL_KEY(0x56); // 'V' key

    // 1. Explicitly release modifier keys before sending Ctrl+V
    release_modifiers();
    tokio::time::sleep(tokio::time::Duration::from_millis(25)).await;

    // 2. Ctrl down
    send_key_event(VK_CONTROL, Default::default());
    tokio::time::sleep(tokio::time::Duration::from_millis(15)).await;

    // 3. V down
    send_key_event(vk_v, Default::default());
    tokio::time::sleep(tokio::time::Duration::from_millis(15)).await;

    // 4. V up
    send_key_event(vk_v, KEYEVENTF_KEYUP);
    tokio::time::sleep(tokio::time::Duration::from_millis(15)).await;

    // 5. Ctrl up
    send_key_event(VK_CONTROL, KEYEVENTF_KEYUP);
}

#[cfg(not(windows))]
pub async fn simulate_ctrl_c() {}

#[cfg(not(windows))]
pub async fn simulate_ctrl_v() {}

pub async fn trigger_selection_translate(app_handle: &AppHandle) {
    #[cfg(windows)]
    let initial_seq = unsafe { windows::Win32::System::DataExchange::GetClipboardSequenceNumber() };

    // 1. Wait briefly for modifier release and then simulate Ctrl+C
    #[cfg(windows)]
    {
        wait_for_modifiers_release().await;
        simulate_ctrl_c().await;
    }
    #[cfg(not(windows))]
    {
        simulate_ctrl_c().await;
    }

    // 2. Wait up to 350ms for clipboard sequence number to change and text to appear
    let mut captured_text = None;
    let deadline = tokio::time::Instant::now() + tokio::time::Duration::from_millis(350);

    while tokio::time::Instant::now() < deadline {
        tokio::time::sleep(tokio::time::Duration::from_millis(25)).await;

        #[cfg(windows)]
        let current_seq = unsafe { windows::Win32::System::DataExchange::GetClipboardSequenceNumber() };
        #[cfg(windows)]
        let changed = current_seq != initial_seq;
        #[cfg(not(windows))]
        let changed = true;

        if changed {
            if let Ok(t) = app_handle.clipboard().read_text() {
                let trimmed = t.trim();
                if !trimmed.is_empty() {
                    captured_text = Some(trimmed.to_string());
                    break;
                }
            }
        }
    }

    // 3. Get cursor position
    let (cx, cy) = get_cursor_pos();

    // 4. Show popup with either captured text or informative guidance
    let payload = match captured_text {
        Some(text) => serde_json::json!({
            "text": text,
            "error": null
        }),
        None => serde_json::json!({
            "text": "",
            "error": "Nie wykryto zaznaczonego tekstu. Zaznacz fragment tekstu kursorem myszy i wciśnij ponownie skrót tłumaczenia (Ctrl+Alt+T)."
        }),
    };

    // 5. If quick-popup window exists, position and show it
    if let Some(popup) = app_handle.get_webview_window("quick-popup") {
        let _ = popup.set_position(tauri::PhysicalPosition::new(cx + 10, cy + 10));
        let _ = popup.show();
        let _ = popup.set_focus();
        let _ = popup.emit("quick-translate-request", payload);
    } else {
        // Fallback: emit global event to main window
        let _ = app_handle.emit("quick-translate-request", payload);
    }
}

pub async fn trigger_selection_replace(app_handle: &AppHandle) {
    #[cfg(windows)]
    let initial_seq = unsafe { windows::Win32::System::DataExchange::GetClipboardSequenceNumber() };

    // 1. Wait briefly for modifier release and then simulate Ctrl+C
    #[cfg(windows)]
    {
        wait_for_modifiers_release().await;
        simulate_ctrl_c().await;
    }
    #[cfg(not(windows))]
    {
        simulate_ctrl_c().await;
    }

    // 2. Wait up to 350ms for clipboard sequence number to change and text to appear
    let mut captured_text = None;
    let deadline = tokio::time::Instant::now() + tokio::time::Duration::from_millis(350);

    while tokio::time::Instant::now() < deadline {
        tokio::time::sleep(tokio::time::Duration::from_millis(25)).await;

        #[cfg(windows)]
        let current_seq = unsafe { windows::Win32::System::DataExchange::GetClipboardSequenceNumber() };
        #[cfg(windows)]
        let changed = current_seq != initial_seq;
        #[cfg(not(windows))]
        let changed = true;

        if changed {
            if let Ok(t) = app_handle.clipboard().read_text() {
                let trimmed = t.trim();
                if !trimmed.is_empty() {
                    captured_text = Some(trimmed.to_string());
                    break;
                }
            }
        }
    }

    let text = match captured_text {
        Some(t) => t,
        None => {
            log::warn!("[SelectionReplace] No text selection detected or Ctrl+C didn't update clipboard.");
            return;
        }
    };

    let settings_manager = match app_handle.try_state::<Arc<SettingsManager>>() {
        Some(sm) => sm,
        None => return,
    };
    let settings = settings_manager.get();
    let trans_settings = settings.translation.clone();
    let from_lang = trans_settings.source_language.clone();
    let to_lang = trans_settings.target_language.clone();

    // 3. Translate the captured text
    match crate::translation::TranslationManager::translate(
        &trans_settings,
        &text,
        &from_lang,
        &to_lang,
    )
    .await
    {
        Ok(translated) if !translated.trim().is_empty() => {
            log::info!(
                "[SelectionReplace] Translated {} chars -> replacing selection via Ctrl+V",
                text.len()
            );

            // 4. Put translated text into clipboard
            if let Err(e) = app_handle.clipboard().write_text(translated.clone()) {
                log::error!("[SelectionReplace] Failed to write translated text to clipboard: {}", e);
                return;
            }

            // 5. Short sleep to ensure OS clipboard commitment
            tokio::time::sleep(tokio::time::Duration::from_millis(50)).await;

            // 6. Simulate Ctrl+V to paste & replace original selection
            #[cfg(windows)]
            simulate_ctrl_v().await;

            // 7. Emit event so UI can play a chime or log history
            let _ = app_handle.emit(
                "selection-replaced",
                serde_json::json!({
                    "original": text,
                    "translated": translated,
                    "provider": trans_settings.active_provider,
                    "sourceLang": from_lang,
                    "targetLang": to_lang
                }),
            );
        }
        Ok(_) => {
            log::warn!("[SelectionReplace] Translation returned empty string.");
        }
        Err(e) => {
            log::error!("[SelectionReplace] Translation failed: {}", e);
        }
    }
}
