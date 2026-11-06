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
pub fn simulate_ctrl_c() {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VIRTUAL_KEY,
        VK_CONTROL,
    };
    let vk_c = VIRTUAL_KEY(0x43); // 'C' key

    let inputs = [
        // Ctrl down
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: VK_CONTROL,
                    wScan: 0,
                    dwFlags: Default::default(),
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        },
        // C down
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: vk_c,
                    wScan: 0,
                    dwFlags: Default::default(),
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        },
        // C up
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: vk_c,
                    wScan: 0,
                    dwFlags: KEYEVENTF_KEYUP,
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        },
        // Ctrl up
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: VK_CONTROL,
                    wScan: 0,
                    dwFlags: KEYEVENTF_KEYUP,
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        },
    ];

    unsafe {
        SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
    }
}

#[cfg(windows)]
pub fn simulate_ctrl_v() {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VIRTUAL_KEY,
        VK_CONTROL,
    };
    let vk_v = VIRTUAL_KEY(0x56); // 'V' key

    let inputs = [
        // Ctrl down
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: VK_CONTROL,
                    wScan: 0,
                    dwFlags: Default::default(),
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        },
        // V down
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: vk_v,
                    wScan: 0,
                    dwFlags: Default::default(),
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        },
        // V up
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: vk_v,
                    wScan: 0,
                    dwFlags: KEYEVENTF_KEYUP,
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        },
        // Ctrl up
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: VK_CONTROL,
                    wScan: 0,
                    dwFlags: KEYEVENTF_KEYUP,
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        },
    ];

    unsafe {
        SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
    }
}

#[cfg(not(windows))]
pub fn simulate_ctrl_c() {}

#[cfg(not(windows))]
pub fn simulate_ctrl_v() {}

pub async fn trigger_selection_translate(app_handle: &AppHandle) {
    // 1. Simulate Ctrl+C to capture currently selected text
    simulate_ctrl_c();

    // 2. Wait 75ms for clipboard to populate
    tokio::time::sleep(tokio::time::Duration::from_millis(75)).await;

    // 3. Read clipboard
    let text = match app_handle.clipboard().read_text() {
        Ok(t) if !t.trim().is_empty() => t.trim().to_string(),
        _ => return,
    };

    // 4. Get cursor position
    let (cx, cy) = get_cursor_pos();

    // 5. If quick-popup window exists, position and show it
    if let Some(popup) = app_handle.get_webview_window("quick-popup") {
        let _ = popup.set_position(tauri::PhysicalPosition::new(cx + 10, cy + 10));
        let _ = popup.show();
        let _ = popup.set_focus();
        let _ = popup.emit("quick-translate-request", serde_json::json!({ "text": text }));
    } else {
        // Fallback: emit global event to main window
        let _ = app_handle.emit("quick-translate-request", serde_json::json!({ "text": text }));
    }
}
