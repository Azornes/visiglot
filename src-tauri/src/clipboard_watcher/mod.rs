mod input_sim;
mod selection;

use crate::config::SettingsManager;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter};
use tauri_plugin_clipboard_manager::ClipboardExt;

pub use input_sim::*;
pub use selection::{
    PasteOptions, capture_selected_text, paste_text_to_focused_window,
    paste_text_to_focused_window_with_config, paste_text_to_focused_window_with_options,
    paste_text_to_focused_window_with_restore, trigger_selection_replace,
    trigger_selection_translate,
};

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardCapturedPayload {
    pub text: String,
    pub auto_translate: bool,
}

#[cfg(windows)]
const WM_USER_STOP: u32 = windows::Win32::UI::WindowsAndMessaging::WM_USER + 101;

pub struct ClipboardWatcher {
    is_running: Arc<AtomicBool>,
    #[cfg(windows)]
    hwnd: Arc<std::sync::atomic::AtomicIsize>,
    last_text: Arc<std::sync::Mutex<String>>,
}

impl Default for ClipboardWatcher {
    fn default() -> Self {
        Self::new()
    }
}

impl ClipboardWatcher {
    pub fn new() -> Self {
        Self {
            is_running: Arc::new(AtomicBool::new(false)),
            #[cfg(windows)]
            hwnd: Arc::new(std::sync::atomic::AtomicIsize::new(0)),
            last_text: Arc::new(std::sync::Mutex::new(String::new())),
        }
    }

    /// Sets the last captured text to prevent Visiglot from reacting to its own clipboard writes.
    pub fn set_last_text(&self, text: &str) {
        let trimmed = text.trim();
        if let Ok(mut lock) = self.last_text.lock() {
            *lock = trimmed.to_string();
        }
    }

    #[cfg(windows)]
    pub fn start(&self, app_handle: AppHandle, settings_manager: Arc<SettingsManager>) {
        if self.is_running.swap(true, Ordering::SeqCst) {
            return;
        }

        let is_running = self.is_running.clone();
        let hwnd_holder = self.hwnd.clone();
        let last_text = self.last_text.clone();

        std::thread::Builder::new()
            .name("visiglot-clipboard-watcher".into())
            .spawn(move || {
                use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
                use windows::Win32::System::DataExchange::{
                    AddClipboardFormatListener, RemoveClipboardFormatListener,
                };
                use windows::Win32::UI::WindowsAndMessaging::{
                    CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GetMessageW,
                    RegisterClassW, TranslateMessage, UnregisterClassW, HWND_MESSAGE, MSG,
                    WINDOW_EX_STYLE, WINDOW_STYLE, WM_CLIPBOARDUPDATE, WNDCLASSW,
                };
                use windows::core::w;

                log::debug!("[ClipboardWatcher] Starting Windows event-driven clipboard listener...");

                let class_name = w!("VisiglotClipboardWatcherClass");

                unsafe extern "system" fn watcher_wndproc(
                    hwnd: HWND,
                    msg: u32,
                    wparam: WPARAM,
                    lparam: LPARAM,
                ) -> LRESULT {
                    unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) }
                }

                let wc = WNDCLASSW {
                    lpfnWndProc: Some(watcher_wndproc),
                    lpszClassName: class_name,
                    ..Default::default()
                };

                unsafe {
                    let _ = RegisterClassW(&wc);

                    let hwnd_res = CreateWindowExW(
                        WINDOW_EX_STYLE::default(),
                        class_name,
                        w!("VisiglotClipboardWatcherWindow"),
                        WINDOW_STYLE::default(),
                        0,
                        0,
                        0,
                        0,
                        Some(HWND_MESSAGE),
                        None,
                        None,
                        None,
                    );

                    let hwnd = match hwnd_res {
                        Ok(h) if !h.0.is_null() => h,
                        _ => {
                            log::error!("[ClipboardWatcher] Failed to create message-only window for clipboard listener");
                            is_running.store(false, Ordering::SeqCst);
                            return;
                        }
                    };

                    hwnd_holder.store(hwnd.0 as isize, Ordering::SeqCst);

                    if let Err(e) = AddClipboardFormatListener(hwnd) {
                        log::error!("[ClipboardWatcher] AddClipboardFormatListener failed: {:?}", e);
                        let _ = DestroyWindow(hwnd);
                        let _ = UnregisterClassW(class_name, None);
                        hwnd_holder.store(0, Ordering::SeqCst);
                        is_running.store(false, Ordering::SeqCst);
                        return;
                    }

                    log::debug!(
                        "[ClipboardWatcher] Event-driven clipboard listener registered successfully (HWND: {:?}). Zero polling active.",
                        hwnd.0
                    );

                    let mut msg = MSG::default();
                    while GetMessageW(&mut msg, None, 0, 0).0 > 0 {
                        if msg.message == WM_USER_STOP {
                            log::debug!("[ClipboardWatcher] Received stop signal, terminating message loop.");
                            break;
                        }

                        if msg.message == WM_CLIPBOARDUPDATE {
                            let settings = settings_manager.get();
                            if settings.translation.clipboard_watcher_enabled {
                                let app = app_handle.clone();
                                let lt = last_text.clone();
                                let auto_translate = settings.translation.clipboard_watcher_auto_translate;

                                // Dispatch async retry reader so the message queue thread never blocks
                                tauri::async_runtime::spawn(async move {
                                    handle_clipboard_update_event(&app, &lt, auto_translate).await;
                                });
                            }
                        }

                        let _ = TranslateMessage(&msg);
                        DispatchMessageW(&msg);
                    }

                    let _ = RemoveClipboardFormatListener(hwnd);
                    let _ = DestroyWindow(hwnd);
                    let _ = UnregisterClassW(class_name, None);
                    hwnd_holder.store(0, Ordering::SeqCst);
                    log::info!("[ClipboardWatcher] Clipboard listener thread exited cleanly.");
                }
            })
            .expect("Failed to spawn clipboard watcher thread");
    }

    #[cfg(not(windows))]
    pub fn start(&self, app_handle: AppHandle, settings_manager: Arc<SettingsManager>) {
        if self.is_running.swap(true, Ordering::SeqCst) {
            return;
        }

        let is_running = self.is_running.clone();
        let last_text = self.last_text.clone();

        tauri::async_runtime::spawn(async move {
            log::info!(
                "[ClipboardWatcher] Started monitoring system clipboard (polling fallback)."
            );
            while is_running.load(Ordering::Relaxed) {
                tokio::time::sleep(tokio::time::Duration::from_millis(400)).await;

                let settings = settings_manager.get();
                if !settings.translation.clipboard_watcher_enabled {
                    continue;
                }

                if let Ok(text) = app_handle.clipboard().read_text() {
                    let trimmed = text.trim();
                    if !trimmed.is_empty() && trimmed.len() <= 10000 {
                        let mut guard = match last_text.lock() {
                            Ok(g) => g,
                            Err(poisoned) => poisoned.into_inner(),
                        };
                        if *guard != trimmed {
                            *guard = trimmed.to_string();
                            drop(guard);
                            let payload = ClipboardCapturedPayload {
                                text: trimmed.to_string(),
                                auto_translate: settings
                                    .translation
                                    .clipboard_watcher_auto_translate,
                            };
                            let _ = app_handle.emit("clipboard-text-captured", payload);
                        }
                    }
                }
            }
        });
    }

    pub fn stop(&self) {
        if self.is_running.swap(false, Ordering::SeqCst) {
            #[cfg(windows)]
            {
                let hwnd_raw = self.hwnd.load(Ordering::SeqCst);
                if hwnd_raw != 0 {
                    use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
                    use windows::Win32::UI::WindowsAndMessaging::PostMessageW;
                    unsafe {
                        let hwnd = HWND(hwnd_raw as *mut _);
                        let _ = PostMessageW(Some(hwnd), WM_USER_STOP, WPARAM(0), LPARAM(0));
                    }
                }
            }
        }
    }
}

impl Drop for ClipboardWatcher {
    fn drop(&mut self) {
        self.stop();
    }
}

/// Odczytuje zawartość schowka w odpowiedzi na zdarzenie WM_CLIPBOARDUPDATE
/// z mechanizmem ponawiania prób (retry).
/// Gdy aplikacja (np. Word, Excel, Chrome) kopiuje tekst, może przez kilka milisekund
/// trzymać wyłączną blokadę (OpenClipboard). Dlatego ponawiamy próby w odstępach:
/// 15ms, 35ms, 60ms, 90ms, 130ms.
#[cfg(windows)]
async fn handle_clipboard_update_event(
    app_handle: &AppHandle,
    last_text: &Arc<std::sync::Mutex<String>>,
    auto_translate: bool,
) {
    const RETRY_DELAYS_MS: [u64; 5] = [15, 35, 60, 90, 130];

    for (attempt, delay) in RETRY_DELAYS_MS.iter().enumerate() {
        tokio::time::sleep(tokio::time::Duration::from_millis(*delay)).await;

        match app_handle.clipboard().read_text() {
            Ok(text) => {
                let trimmed = text.trim();
                if trimmed.is_empty() {
                    // Schowek został wyczyszczony lub zawiera dane inne niż tekst (np. plik, obrazek)
                    return;
                }

                if trimmed.len() > 10000 {
                    // Ochrona przed gigantycznymi zrzutami danych
                    return;
                }

                let mut guard = match last_text.lock() {
                    Ok(g) => g,
                    Err(poisoned) => poisoned.into_inner(),
                };

                // Jeśli tekst się nie zmienił (duplikat zdarzenia lub własny zapis Visiglota), ignorujemy
                if *guard == trimmed {
                    return;
                }

                *guard = trimmed.to_string();
                drop(guard);

                log::info!(
                    "[ClipboardWatcher] Captured clipboard text via event ({} chars, attempt {}/{})",
                    trimmed.len(),
                    attempt + 1,
                    RETRY_DELAYS_MS.len()
                );

                let payload = ClipboardCapturedPayload {
                    text: trimmed.to_string(),
                    auto_translate,
                };
                let _ = app_handle.emit("clipboard-text-captured", payload);
                return;
            }
            Err(e) => {
                log::debug!(
                    "[ClipboardWatcher] Retry {}/{} to read clipboard (temporary lock): {}",
                    attempt + 1,
                    RETRY_DELAYS_MS.len(),
                    e
                );
            }
        }
    }

    log::debug!(
        "[ClipboardWatcher] Could not read clipboard text after retries (non-text content or permanent lock)."
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_get_cursor_pos_does_not_panic() {
        let (x, y) = get_cursor_pos();
        // Cursor positions on any OS must be within reasonable screen coordinate bounds or default (200, 200)
        assert!((-100_000..=100_000).contains(&x));
        assert!((-100_000..=100_000).contains(&y));
    }

    #[test]
    fn test_clipboard_watcher_struct_lifecycle() {
        let watcher = ClipboardWatcher::new();
        assert!(!watcher.is_running.load(Ordering::SeqCst));
        watcher.set_last_text("  hello test world  ");
        let guard = watcher.last_text.lock().unwrap();
        assert_eq!(*guard, "hello test world");
    }

    #[cfg(windows)]
    #[test]
    fn test_win32_clipboard_listener_registration() {
        use windows::Win32::System::DataExchange::{
            AddClipboardFormatListener, RemoveClipboardFormatListener,
        };
        use windows::Win32::UI::WindowsAndMessaging::{
            CreateWindowExW, DefWindowProcW, DestroyWindow, HWND_MESSAGE, RegisterClassW,
            UnregisterClassW, WINDOW_EX_STYLE, WINDOW_STYLE, WNDCLASSW,
        };
        use windows::core::w;

        let class_name = w!("VisiglotTestClipboardWatcher");
        unsafe extern "system" fn test_wndproc(
            hwnd: windows::Win32::Foundation::HWND,
            msg: u32,
            wparam: windows::Win32::Foundation::WPARAM,
            lparam: windows::Win32::Foundation::LPARAM,
        ) -> windows::Win32::Foundation::LRESULT {
            unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) }
        }

        let wc = WNDCLASSW {
            lpfnWndProc: Some(test_wndproc),
            lpszClassName: class_name,
            ..Default::default()
        };

        unsafe {
            let atom = RegisterClassW(&wc);
            assert!(atom != 0, "RegisterClassW failed");

            let hwnd = CreateWindowExW(
                WINDOW_EX_STYLE::default(),
                class_name,
                w!("VisiglotTest"),
                WINDOW_STYLE::default(),
                0,
                0,
                0,
                0,
                Some(HWND_MESSAGE),
                None,
                None,
                None,
            );
            assert!(hwnd.is_ok(), "CreateWindowExW failed");
            let hwnd = hwnd.unwrap();
            assert!(!hwnd.0.is_null());

            let res = AddClipboardFormatListener(hwnd);
            assert!(res.is_ok(), "AddClipboardFormatListener failed: {:?}", res);

            let res_rm = RemoveClipboardFormatListener(hwnd);
            assert!(
                res_rm.is_ok(),
                "RemoveClipboardFormatListener failed: {:?}",
                res_rm
            );

            let _ = DestroyWindow(hwnd);
            let _ = UnregisterClassW(class_name, None);
        }
    }
}
