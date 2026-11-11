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
                use windows::Win32::System::DataExchange::{
                    AddClipboardFormatListener, RemoveClipboardFormatListener,
                };
                use windows::Win32::UI::WindowsAndMessaging::{
                    CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GetMessageW,
                    RegisterClassW, TranslateMessage, UnregisterClassW,
                    HWND_MESSAGE, MSG, WINDOW_EX_STYLE, WINDOW_STYLE, WM_CLIPBOARDUPDATE,
                    WNDCLASSW,
                };
                use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
                use windows::core::w;

                log::info!("[ClipboardWatcher] Starting Windows event-driven clipboard listener...");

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
                        HWND_MESSAGE,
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

                    log::info!(
                        "[ClipboardWatcher] Event-driven clipboard listener registered successfully (HWND: {:?}). Zero polling active.",
                        hwnd.0
                    );

                    let mut msg = MSG::default();
                    while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                        if msg.message == WM_USER_STOP {
                            log::info!("[ClipboardWatcher] Received stop signal, terminating message loop.");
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
            log::info!("[ClipboardWatcher] Started monitoring system clipboard (polling fallback).");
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
                                auto_translate: settings.translation.clipboard_watcher_auto_translate,
                            };
                            let _ = app_handle.emit("clipboard-text-captured", payload);
                        }
                    }
                }
            }
        });
    }

    pub fn stop(&self) {
        if !self.is_running.swap(false, Ordering::SeqCst) {
            return;
        }

        #[cfg(windows)]
        {
            let hwnd_raw = self.hwnd.load(Ordering::SeqCst);
            if hwnd_raw != 0 {
                use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
                use windows::Win32::UI::WindowsAndMessaging::PostMessageW;
                unsafe {
                    let hwnd = HWND(hwnd_raw as *mut _);
                    let _ = PostMessageW(hwnd, WM_USER_STOP, WPARAM(0), LPARAM(0));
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

    log::debug!("[ClipboardWatcher] Could not read clipboard text after retries (non-text content or permanent lock).");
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

/// Przechwytuje bieżące zaznaczenie tekstu użytkownika: zwalnia klawisze modyfikatorów,
/// symuluje Ctrl+C i oczekuje do 350 ms na zaktualizowanie bufora schowka przez system operacyjny.
pub async fn capture_selected_text(app_handle: &AppHandle) -> Option<String> {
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
                    return Some(trimmed.to_string());
                }
            }
        }
    }

    None
}

/// Zapisuje tekst do schowka systemowego, czeka 50ms na zatwierdzenie bufora przez OS
/// i symuluje skrót Ctrl+V w aktywnym oknie docelowym.
pub async fn paste_text_to_focused_window(
    app_handle: &AppHandle,
    text: &str,
) -> Result<(), String> {
    if text.trim().is_empty() {
        return Ok(());
    }

    // Suppress watcher from capturing Visiglot's own text write
    if let Some(watcher) = app_handle.try_state::<Arc<ClipboardWatcher>>() {
        watcher.set_last_text(text);
    }

    app_handle
        .clipboard()
        .write_text(text.to_string())
        .map_err(|e| format!("Błąd zapisu do schowka: {}", e))?;

    // Short sleep to ensure OS clipboard commitment
    tokio::time::sleep(tokio::time::Duration::from_millis(50)).await;

    #[cfg(windows)]
    simulate_ctrl_v().await;

    Ok(())
}

pub async fn trigger_selection_translate(app_handle: &AppHandle) {
    let captured_text = capture_selected_text(app_handle).await;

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

    // 5. If quick-popup window exists (or can be created), position and show it
    let popup_opt = app_handle.get_webview_window("quick-popup")
        .or_else(|| crate::get_or_create_quick_popup(app_handle).ok());
    if let Some(popup) = popup_opt {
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
    let text = match capture_selected_text(app_handle).await {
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
    match crate::translation::TranslationManager::translate_for_app(
        &settings,
        &trans_settings,
        &text,
        &from_lang,
        &to_lang,
        None,
    )
    .await
    {
        Ok(translated) if !translated.trim().is_empty() => {
            log::info!(
                "[SelectionReplace] Translated {} chars -> replacing selection via Ctrl+V",
                text.len()
            );

            if let Err(e) = paste_text_to_focused_window(app_handle, &translated).await {
                log::error!("[SelectionReplace] Failed to paste translated text: {}", e);
                return;
            }

            // Emit event so UI can play a chime or log history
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_get_cursor_pos_does_not_panic() {
        let (x, y) = get_cursor_pos();
        // Cursor positions on any OS must be within reasonable screen coordinate bounds or default (200, 200)
        assert!(x >= -100_000 && x <= 100_000);
        assert!(y >= -100_000 && y <= 100_000);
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
            CreateWindowExW, DefWindowProcW, DestroyWindow, RegisterClassW, UnregisterClassW,
            HWND_MESSAGE, WINDOW_EX_STYLE, WINDOW_STYLE, WNDCLASSW,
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
                HWND_MESSAGE,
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
            assert!(res_rm.is_ok(), "RemoveClipboardFormatListener failed: {:?}", res_rm);

            let _ = DestroyWindow(hwnd);
            let _ = UnregisterClassW(class_name, None);
        }
    }
}
