//! Selection capture, paste-back, and pop-up translation triggers.

use crate::config::SettingsManager;
use super::input_sim::{get_cursor_pos, simulate_ctrl_c};
#[cfg(windows)]
use super::input_sim::{simulate_ctrl_v, wait_for_modifiers_release};
use super::ClipboardWatcher;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_clipboard_manager::ClipboardExt;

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
    paste_text_to_focused_window_with_restore(app_handle, text, true).await
}

/// Zapisuje tekst do schowka systemowego, symuluje Ctrl+V, a gdy `restore_clipboard` == true
/// (Windows), przywraca pełną poprzednią zawartość schowka (tekst, obrazy CF_BITMAP, inne formaty),
/// o ile żadna inna aplikacja nie zmieniła schowka w międzyczasie (`GetClipboardSequenceNumber`).
pub async fn paste_text_to_focused_window_with_restore(
    app_handle: &AppHandle,
    text: &str,
    restore_clipboard: bool,
) -> Result<(), String> {
    if text.trim().is_empty() {
        return Ok(());
    }

    #[cfg(windows)]
    let saved_snapshot = if restore_clipboard {
        capture_windows_clipboard_snapshot()
    } else {
        None
    };

    // Suppress watcher from capturing Visiglot's own text write
    if let Some(watcher) = app_handle.try_state::<Arc<ClipboardWatcher>>() {
        watcher.set_last_text(text);
    }

    app_handle
        .clipboard()
        .write_text(text.to_string())
        .map_err(|e| format!("Błąd zapisu do schowka: {}", e))?;

    #[cfg(windows)]
    let seq_after_write = get_clipboard_sequence_number();

    // Short sleep to ensure OS clipboard commitment
    tokio::time::sleep(tokio::time::Duration::from_millis(50)).await;

    #[cfg(windows)]
    simulate_ctrl_v().await;

    #[cfg(windows)]
    if let Some(snapshot) = saved_snapshot {
        tokio::time::sleep(tokio::time::Duration::from_millis(120)).await;
        if get_clipboard_sequence_number() == seq_after_write {
            if let Some(watcher) = app_handle.try_state::<Arc<ClipboardWatcher>>() {
                watcher.set_last_text(snapshot.unicode_text.as_deref().unwrap_or(""));
            }
            if let Err(e) = restore_windows_clipboard_snapshot(snapshot) {
                log::debug!("[Paste] Clipboard restore failed: {e}");
            }
        } else {
            log::debug!("[Paste] Clipboard changed externally during paste; skipping restore");
        }
    }

    Ok(())
}

#[cfg(windows)]
fn get_clipboard_sequence_number() -> u32 {
    unsafe { windows::Win32::System::DataExchange::GetClipboardSequenceNumber() }
}

#[cfg(windows)]
struct SavedClipboardEntry {
    format: u32,
    bytes: Option<Vec<u8>>,
    bitmap_ptr: Option<isize>,
}

#[cfg(windows)]
struct SavedClipboardSnapshot {
    entries: Vec<SavedClipboardEntry>,
    unicode_text: Option<String>,
}

#[cfg(windows)]
impl Drop for SavedClipboardSnapshot {
    fn drop(&mut self) {
        use windows::Win32::Graphics::Gdi::{DeleteObject, HGDIOBJ};
        for entry in &mut self.entries {
            if let Some(ptr) = entry.bitmap_ptr.take() {
                unsafe {
                    let _ = DeleteObject(HGDIOBJ(ptr as *mut std::ffi::c_void));
                }
            }
        }
    }
}

#[cfg(windows)]
fn capture_windows_clipboard_snapshot() -> Option<SavedClipboardSnapshot> {
    use windows::Win32::Foundation::HGLOBAL;
    use windows::Win32::System::DataExchange::{
        CloseClipboard, EnumClipboardFormats, GetClipboardData, OpenClipboard,
    };
    use windows::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};
    use windows::Win32::System::Ole::CF_BITMAP;
    use windows::Win32::UI::WindowsAndMessaging::{CopyImage, IMAGE_BITMAP, IMAGE_FLAGS};

    const CF_UNICODETEXT_ID: u32 = 13;

    unsafe {
        if OpenClipboard(None).is_err() {
            return None;
        }

        let mut entries = Vec::new();
        let mut unicode_text: Option<String> = None;
        let mut fmt = EnumClipboardFormats(0);

        while fmt != 0 {
            if let Ok(handle) = GetClipboardData(fmt) {
                if fmt == CF_BITMAP.0 as u32 {
                    if let Ok(copied) = CopyImage(handle, IMAGE_BITMAP, 0, 0, IMAGE_FLAGS(0)) {
                        entries.push(SavedClipboardEntry {
                            format: fmt,
                            bytes: None,
                            bitmap_ptr: Some(copied.0 as isize),
                        });
                    }
                } else if !handle.is_invalid() {
                    let hglobal = HGLOBAL(handle.0);
                    let size = GlobalSize(hglobal);
                    if size > 0 {
                        let ptr = GlobalLock(hglobal);
                        if !ptr.is_null() {
                            let slice = std::slice::from_raw_parts(ptr as *const u8, size);
                            let owned = slice.to_vec();
                            let _ = GlobalUnlock(hglobal);

                            if fmt == CF_UNICODETEXT_ID && owned.len() >= 2 {
                                let u16s: Vec<u16> = owned
                                    .chunks_exact(2)
                                    .map(|c| u16::from_le_bytes([c[0], c[1]]))
                                    .take_while(|&v| v != 0)
                                    .collect();
                                unicode_text = Some(String::from_utf16_lossy(&u16s));
                            }

                            entries.push(SavedClipboardEntry {
                                format: fmt,
                                bytes: Some(owned),
                                bitmap_ptr: None,
                            });
                        }
                    }
                }
            }
            fmt = EnumClipboardFormats(fmt);
        }

        let _ = CloseClipboard();
        Some(SavedClipboardSnapshot {
            entries,
            unicode_text,
        })
    }
}

#[cfg(windows)]
fn restore_windows_clipboard_snapshot(mut snapshot: SavedClipboardSnapshot) -> Result<(), String> {
    use windows::Win32::Foundation::{GlobalFree, HANDLE};
    use windows::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData,
    };
    use windows::Win32::System::Memory::{
        GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE,
    };

    unsafe {
        if OpenClipboard(None).is_err() {
            return Err("OpenClipboard failed".to_string());
        }
        if EmptyClipboard().is_err() {
            let _ = CloseClipboard();
            return Err("EmptyClipboard failed".to_string());
        }

        for entry in &mut snapshot.entries {
            if let Some(ptr) = entry.bitmap_ptr.take() {
                if SetClipboardData(entry.format, HANDLE(ptr as *mut std::ffi::c_void)).is_err() {
                    entry.bitmap_ptr = Some(ptr);
                }
            } else if let Some(bytes) = &entry.bytes {
                if bytes.is_empty() {
                    continue;
                }
                if let Ok(hmem) = GlobalAlloc(GMEM_MOVEABLE, bytes.len()) {
                    let dst = GlobalLock(hmem);
                    if !dst.is_null() {
                        std::ptr::copy_nonoverlapping(bytes.as_ptr(), dst as *mut u8, bytes.len());
                        let _ = GlobalUnlock(hmem);
                        if SetClipboardData(entry.format, HANDLE(hmem.0)).is_err() {
                            let _ = GlobalFree(hmem);
                        }
                    } else {
                        let _ = GlobalFree(hmem);
                    }
                }
            }
        }

        let _ = CloseClipboard();
    }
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
    let popup_opt = app_handle
        .get_webview_window("quick-popup")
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
