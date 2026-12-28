//! Selection capture, reliable delayed-render paste-back, UIPI elevation detection, and pop-up translation triggers.

use super::ClipboardWatcher;
#[cfg(windows)]
use super::input_sim::wait_for_modifiers_release;
use super::input_sim::{
    get_cursor_pos, simulate_auto_submit_key, simulate_ctrl_c, simulate_direct_text,
    simulate_paste_chord,
};
use crate::config::SettingsManager;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_clipboard_manager::ClipboardExt;

#[cfg(any(test, target_os = "windows"))]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum ForegroundIntegrity {
    Level(u32),
    Denied,
    Unknown,
}

#[cfg(any(test, target_os = "windows"))]
fn integrity_blocks_input(foreground: ForegroundIntegrity, ours: Option<u32>) -> bool {
    match foreground {
        ForegroundIntegrity::Level(theirs) => ours.is_some_and(|ours| theirs > ours),
        ForegroundIntegrity::Denied => true,
        ForegroundIntegrity::Unknown => false,
    }
}

#[cfg(target_os = "windows")]
unsafe fn process_integrity_level(
    process: windows::Win32::Foundation::HANDLE,
) -> windows::core::Result<u32> {
    use windows::Win32::Foundation::{CloseHandle, HANDLE};
    use windows::Win32::Security::{
        GetSidSubAuthority, GetSidSubAuthorityCount, GetTokenInformation, IsValidSid,
        TOKEN_MANDATORY_LABEL, TOKEN_QUERY, TokenIntegrityLevel,
    };
    use windows::Win32::System::Threading::OpenProcessToken;

    unsafe {
        let mut token = HANDLE::default();
        OpenProcessToken(process, TOKEN_QUERY, &mut token)?;

        let mut buffer = [0u64; 16];
        let mut written = 0u32;
        let queried = GetTokenInformation(
            token,
            TokenIntegrityLevel,
            Some(buffer.as_mut_ptr().cast()),
            std::mem::size_of_val(&buffer) as u32,
            &mut written,
        );
        let _ = CloseHandle(token);
        queried?;

        if (written as usize) < std::mem::size_of::<TOKEN_MANDATORY_LABEL>() {
            return Err(windows::core::Error::from_hresult(
                windows::Win32::Foundation::E_FAIL,
            ));
        }
        let sid = (*buffer.as_ptr().cast::<TOKEN_MANDATORY_LABEL>()).Label.Sid;
        if sid.0.is_null() || !IsValidSid(sid).as_bool() {
            return Err(windows::core::Error::from_hresult(
                windows::Win32::Foundation::E_FAIL,
            ));
        }
        let count_ptr = GetSidSubAuthorityCount(sid);
        if count_ptr.is_null() || *count_ptr == 0 {
            return Err(windows::core::Error::from_hresult(
                windows::Win32::Foundation::E_FAIL,
            ));
        }
        let sub_ptr = GetSidSubAuthority(sid, u32::from(*count_ptr - 1));
        if sub_ptr.is_null() {
            return Err(windows::core::Error::from_hresult(
                windows::Win32::Foundation::E_FAIL,
            ));
        }
        Ok(*sub_ptr)
    }
}

#[cfg(target_os = "windows")]
fn foreground_integrity() -> ForegroundIntegrity {
    use windows::Win32::Foundation::{CloseHandle, E_ACCESSDENIED};
    use windows::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};
    use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};

    let level = unsafe {
        let window = GetForegroundWindow();
        if window.0.is_null() {
            return ForegroundIntegrity::Unknown;
        }
        let mut process_id = 0u32;
        if GetWindowThreadProcessId(window, Some(&mut process_id)) == 0 || process_id == 0 {
            return ForegroundIntegrity::Unknown;
        }
        OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, process_id).and_then(|process| {
            let lvl = process_integrity_level(process);
            let _ = CloseHandle(process);
            lvl
        })
    };

    match level {
        Ok(lvl) => ForegroundIntegrity::Level(lvl),
        Err(e) if e.code() == E_ACCESSDENIED => ForegroundIntegrity::Denied,
        Err(_) => ForegroundIntegrity::Unknown,
    }
}

/// Returns `true` when the currently focused Windows window runs at a higher integrity level
/// (e.g. Administrator), meaning UIPI will silently drop `SendInput` Ctrl+V.
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub fn foreground_window_is_elevated() -> bool {
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::System::Threading::GetCurrentProcess;
        let ours = unsafe { process_integrity_level(GetCurrentProcess()) }.ok();
        let fg = foreground_integrity();
        integrity_blocks_input(fg, ours)
    }
    #[cfg(not(target_os = "windows"))]
    {
        false
    }
}

/// Przechwytuje bieżące zaznaczenie tekstu użytkownika: zwalnia klawisze modyfikatorów,
/// symuluje Ctrl+C i oczekuje do 350 ms na zaktualizowanie bufora schowka przez system operacyjny.
pub async fn capture_selected_text(app_handle: &AppHandle) -> Option<String> {
    #[cfg(windows)]
    let initial_seq = unsafe { windows::Win32::System::DataExchange::GetClipboardSequenceNumber() };
    #[cfg(not(windows))]
    let previous_text = app_handle.clipboard().read_text().ok();

    #[cfg(windows)]
    {
        wait_for_modifiers_release().await;
        simulate_ctrl_c().await;
    }
    #[cfg(not(windows))]
    {
        simulate_ctrl_c().await;
    }

    let deadline = tokio::time::Instant::now() + tokio::time::Duration::from_millis(350);

    while tokio::time::Instant::now() < deadline {
        tokio::time::sleep(tokio::time::Duration::from_millis(25)).await;

        #[cfg(windows)]
        let changed = unsafe {
            windows::Win32::System::DataExchange::GetClipboardSequenceNumber() != initial_seq
        };
        #[cfg(not(windows))]
        let changed = true;

        if changed && let Ok(t) = app_handle.clipboard().read_text() {
            let trimmed = t.trim();
            #[cfg(not(windows))]
            let is_new = previous_text.as_deref().map(str::trim) != Some(trimmed);
            #[cfg(windows)]
            let is_new = true;
            if is_new && !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }

    None
}

/// Zapisuje tekst do schowka systemowego i symuluje Ctrl+V w aktywnym oknie,
/// przywracając poprzedni schowek po zakończeniu odczytu.
pub async fn paste_text_to_focused_window(
    app_handle: &AppHandle,
    text: &str,
) -> Result<(), String> {
    paste_text_to_focused_window_with_restore(app_handle, text, true).await
}

/// Zapisuje tekst do schowka systemowego, symuluje Ctrl+V i przy `restore_clipboard == true`
/// na Windowsie używa mechanizmu delayed rendering (`WM_RENDERFORMAT`), aby przywrócić poprzednią
/// zawartość schowka (w tym `CF_BITMAP`) dopiero po potwierdzonym odczycie przez okno docelowe.
pub async fn paste_text_to_focused_window_with_restore(
    app_handle: &AppHandle,
    text: &str,
    restore_clipboard: bool,
) -> Result<(), String> {
    paste_text_to_focused_window_with_options(app_handle, text, restore_clipboard, "ctrl_v", false)
        .await
}

#[derive(Debug, Clone)]
pub struct PasteOptions<'a> {
    pub restore_clipboard: bool,
    pub paste_method: &'a str,
    pub auto_submit: bool,
    pub auto_submit_key: &'a str,
    pub append_trailing_space: bool,
    pub paste_delay_ms: u64,
    pub paste_delay_after_ms: u64,
    pub external_script: &'a str,
}

impl Default for PasteOptions<'static> {
    fn default() -> Self {
        Self {
            restore_clipboard: true,
            paste_method: "ctrl_v",
            auto_submit: false,
            auto_submit_key: "enter",
            append_trailing_space: false,
            paste_delay_ms: 50,
            paste_delay_after_ms: 0,
            external_script: "",
        }
    }
}

async fn run_external_paste_script(script: &str, text: &str) -> Result<(), String> {
    let trimmed = script.trim();
    if trimmed.is_empty() {
        return Err(
            "Nie skonfigurowano ścieżki skryptu wklejania (external_paste_script).".to_string(),
        );
    }
    let script_path = std::path::Path::new(trimmed);
    if !script_path.is_file() {
        return Err(format!("Skrypt wklejania nie istnieje: {trimmed}"));
    }

    use std::process::Stdio;
    use tokio::io::AsyncWriteExt;

    #[cfg(windows)]
    let mut cmd = {
        let ext = script_path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_ascii_lowercase());
        let mut c = if matches!(ext.as_deref(), Some("cmd" | "bat")) {
            let mut cmd = tokio::process::Command::new("cmd.exe");
            cmd.arg("/C").arg(script_path);
            cmd
        } else {
            tokio::process::Command::new(script_path)
        };
        c.creation_flags(0x0800_0000);
        c
    };
    #[cfg(not(windows))]
    let mut cmd = tokio::process::Command::new(script_path);

    let mut child = cmd
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| format!("Nie udało się uruchomić skryptu wklejania: {e}"))?;

    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(text.as_bytes()).await;
    }
    let output = tokio::time::timeout(
        tokio::time::Duration::from_secs(15),
        child.wait_with_output(),
    )
    .await
    .map_err(|_| "Skrypt wklejania przekroczył limit czasu (15s)".to_string())?
    .map_err(|e| format!("Błąd skryptu wklejania: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!(
            "Skrypt wklejania zakończył się kodem {}: {}",
            output.status,
            stderr.trim()
        ));
    }
    Ok(())
}

/// Wkleja lub wpisuje bezpośrednio tekst do aktywnego okna, obsługując tryby:
/// `"ctrl_v"`, `"ctrl_shift_v"`, `"shift_insert"`, `"direct"` (SendInput Unicode bez zmiany schowka),
/// `"external_script"` oraz `"clipboard_only"`, wraz z opóźnieniami, spacją końcową i `auto_submit_key`.
pub async fn paste_text_to_focused_window_with_options(
    app_handle: &AppHandle,
    text: &str,
    restore_clipboard: bool,
    paste_method: &str,
    auto_submit: bool,
) -> Result<(), String> {
    paste_text_to_focused_window_with_config(
        app_handle,
        text,
        &PasteOptions {
            restore_clipboard,
            paste_method,
            auto_submit,
            ..PasteOptions::default()
        },
    )
    .await
}

pub async fn paste_text_to_focused_window_with_config(
    app_handle: &AppHandle,
    text: &str,
    opts: &PasteOptions<'_>,
) -> Result<(), String> {
    if text.trim().is_empty() {
        return Ok(());
    }

    let payload = if opts.append_trailing_space && !text.ends_with(char::is_whitespace) {
        format!("{text} ")
    } else {
        text.to_string()
    };

    let method = opts.paste_method.trim().to_ascii_lowercase();
    if method == "external_script" {
        return run_external_paste_script(opts.external_script, &payload).await;
    }

    if method == "clipboard_only" {
        if let Some(watcher) = app_handle.try_state::<Arc<ClipboardWatcher>>() {
            watcher.set_last_text(&payload);
        }
        app_handle
            .clipboard()
            .write_text(payload)
            .map_err(|e| format!("Błąd zapisu do schowka: {}", e))?;
        return Ok(());
    }

    #[cfg(windows)]
    if foreground_window_is_elevated() {
        return Err(
            "Okno docelowe działa z uprawnieniami administratora (UIPI blokuje wklejanie). Uruchom Visiglot jako administrator lub wklej ze schowka ręcznie.".to_string(),
        );
    }

    let pre_delay_ms = opts.paste_delay_ms.clamp(0, 2000);
    let post_delay_ms = opts.paste_delay_after_ms.clamp(0, 2000);

    if method == "direct" {
        if pre_delay_ms > 0 {
            tokio::time::sleep(tokio::time::Duration::from_millis(pre_delay_ms)).await;
        }
        simulate_direct_text(&payload).await;
        if post_delay_ms > 0 {
            tokio::time::sleep(tokio::time::Duration::from_millis(post_delay_ms)).await;
        }
        if opts.auto_submit {
            simulate_auto_submit_key(opts.auto_submit_key).await;
        }
        return Ok(());
    }

    // Suppress watcher from capturing Visiglot's own text write
    if let Some(watcher) = app_handle.try_state::<Arc<ClipboardWatcher>>() {
        watcher.set_last_text(&payload);
    }

    #[cfg(windows)]
    if opts.restore_clipboard {
        match delayed_paste::start_transaction(
            app_handle.clone(),
            payload.clone(),
            opts.auto_submit,
            opts.auto_submit_key.to_string(),
            post_delay_ms,
        ) {
            Ok(tx) => {
                if pre_delay_ms > 0 {
                    tokio::time::sleep(tokio::time::Duration::from_millis(pre_delay_ms)).await;
                }
                tx.mark_injected();
                if let Err(err) = simulate_paste_chord(&method).await {
                    log::warn!("[DelayedPaste] Chord injection failed: {err}");
                    tx.mark_injection_failed();
                    return Err(err);
                }
                // `auto_submit` is sequenced on the delayed-paste worker only after a
                // post-injection WM_RENDERFORMAT receipt confirms the target read the text.
                return Ok(());
            }
            Err(err) => {
                log::debug!("[Paste] Delayed-render fallback to legacy path: {err}");
            }
        }
    }

    #[cfg(windows)]
    let saved_snapshot = if opts.restore_clipboard {
        capture_windows_clipboard_snapshot()
    } else {
        None
    };
    #[cfg(not(windows))]
    let previous_clipboard_text = if opts.restore_clipboard {
        app_handle.clipboard().read_text().ok()
    } else {
        None
    };

    app_handle
        .clipboard()
        .write_text(payload.clone())
        .map_err(|e| format!("Błąd zapisu do schowka: {}", e))?;

    #[cfg(windows)]
    let seq_after_write = get_clipboard_sequence_number();

    if pre_delay_ms > 0 {
        tokio::time::sleep(tokio::time::Duration::from_millis(pre_delay_ms)).await;
    }

    let paste_res = simulate_paste_chord(&method).await;
    match &paste_res {
        Ok(()) => {
            if post_delay_ms > 0 {
                tokio::time::sleep(tokio::time::Duration::from_millis(post_delay_ms)).await;
            }
            if opts.auto_submit {
                simulate_auto_submit_key(opts.auto_submit_key).await;
            }
        }
        Err(err) => {
            log::warn!("[Paste] Chord injection failed: {err}");
        }
    }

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
    #[cfg(not(windows))]
    if let Some(prev_text) = previous_clipboard_text {
        tokio::time::sleep(tokio::time::Duration::from_millis(150)).await;
        if app_handle.clipboard().read_text().ok().as_deref() == Some(payload.as_str()) {
            if let Some(watcher) = app_handle.try_state::<Arc<ClipboardWatcher>>() {
                watcher.set_last_text(&prev_text);
            }
            if let Err(e) = app_handle.clipboard().write_text(prev_text) {
                log::debug!("[Paste] Clipboard restore failed: {e}");
            }
        }
    }

    #[cfg(not(windows))]
    paste_res?;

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
    capture_windows_clipboard_snapshot_with_owner(windows::Win32::Foundation::HWND::default())
}

#[cfg(any(test, windows))]
fn is_safe_hglobal_clipboard_format(format: u32) -> bool {
    // Allowlist only HGLOBAL-backed byte formats (plus registered app formats 0xC000..=0xFFFF).
    // Excludes GDI/handle-bearing formats such as CF_PALETTE, CF_ENHMETAFILE, CF_METAFILEPICT,
    // CF_DSP*, and CF_OWNERDISPLAY whose clipboard handles are not raw HGLOBAL byte buffers.
    matches!(format, 1 | 7 | 8 | 13 | 15 | 16 | 17 | 0xC000..=0xFFFF)
}

#[cfg(windows)]
fn capture_windows_clipboard_snapshot_with_owner(
    owner: windows::Win32::Foundation::HWND,
) -> Option<SavedClipboardSnapshot> {
    use windows::Win32::Foundation::HGLOBAL;
    use windows::Win32::System::DataExchange::{
        CloseClipboard, EnumClipboardFormats, GetClipboardData, OpenClipboard,
    };
    use windows::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};
    use windows::Win32::System::Ole::CF_BITMAP;
    use windows::Win32::UI::WindowsAndMessaging::{CopyImage, IMAGE_BITMAP, IMAGE_FLAGS};

    const CF_UNICODETEXT_ID: u32 = 13;
    const MAX_FORMAT_BYTES: usize = 64 * 1024 * 1024;

    unsafe {
        if OpenClipboard(Some(owner)).is_err() {
            return None;
        }

        let mut entries = Vec::new();
        let mut unicode_text: Option<String> = None;
        let mut fmt = EnumClipboardFormats(0);

        while fmt != 0 {
            if let Ok(handle) = GetClipboardData(fmt) {
                if fmt == CF_BITMAP.0 as u32 {
                    if let Ok(copied) = CopyImage(handle, IMAGE_BITMAP, 0, 0, IMAGE_FLAGS(0))
                        && !copied.is_invalid()
                    {
                        entries.push(SavedClipboardEntry {
                            format: fmt,
                            bytes: None,
                            bitmap_ptr: Some(copied.0 as isize),
                        });
                    }
                } else if is_safe_hglobal_clipboard_format(fmt) && !handle.is_invalid() {
                    let hglobal = HGLOBAL(handle.0);
                    let size = GlobalSize(hglobal);
                    if size > 0 && size <= MAX_FORMAT_BYTES {
                        let ptr = GlobalLock(hglobal);
                        if !ptr.is_null() {
                            let slice = std::slice::from_raw_parts(ptr as *const u8, size);
                            let owned = slice.to_vec();
                            let _ = GlobalUnlock(hglobal);

                            if fmt == CF_UNICODETEXT_ID && owned.len() >= 2 {
                                let u16s: Vec<u16> = owned
                                    .as_chunks::<2>()
                                    .0
                                    .iter()
                                    .map(|c| u16::from_le_bytes(*c))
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
unsafe fn set_clipboard_hglobal_bytes(format: u32, bytes: &[u8]) -> bool {
    use windows::Win32::Foundation::{GlobalFree, HANDLE};
    use windows::Win32::System::DataExchange::SetClipboardData;
    use windows::Win32::System::Memory::{GMEM_MOVEABLE, GlobalAlloc, GlobalLock, GlobalUnlock};

    if bytes.is_empty() {
        return false;
    }

    unsafe {
        let Ok(hmem) = GlobalAlloc(GMEM_MOVEABLE, bytes.len()) else {
            return false;
        };
        let dst = GlobalLock(hmem);
        if dst.is_null() {
            let _ = GlobalFree(Some(hmem));
            return false;
        }
        std::ptr::copy_nonoverlapping(bytes.as_ptr(), dst as *mut u8, bytes.len());
        let _ = GlobalUnlock(hmem);
        if SetClipboardData(format, Some(HANDLE(hmem.0))).is_err() {
            let _ = GlobalFree(Some(hmem));
            return false;
        }
        true
    }
}

#[cfg(windows)]
fn restore_windows_clipboard_snapshot(mut snapshot: SavedClipboardSnapshot) -> Result<(), String> {
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData,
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
                if SetClipboardData(entry.format, Some(HANDLE(ptr as *mut std::ffi::c_void)))
                    .is_err()
                {
                    entry.bitmap_ptr = Some(ptr);
                }
            } else if let Some(bytes) = &entry.bytes
                && !set_clipboard_hglobal_bytes(entry.format, bytes)
            {
                log::debug!(
                    "[Clipboard] Failed to restore clipboard format {}",
                    entry.format
                );
            }
        }

        let _ = CloseClipboard();
    }
    Ok(())
}

#[cfg(any(test, target_os = "windows"))]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum DelayedWaitDecision {
    KeepWaiting,
    Finish,
}

#[cfg(any(test, target_os = "windows"))]
const DELAYED_QUIET_PERIOD: std::time::Duration = std::time::Duration::from_millis(200);
#[cfg(any(test, target_os = "windows"))]
const DELAYED_RESTORE_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(8);
#[cfg(any(test, target_os = "windows"))]
const DELAYED_FAILED_INJECTION_TIMEOUT: std::time::Duration = std::time::Duration::from_millis(500);

#[cfg(any(test, target_os = "windows"))]
struct DelayedTxState {
    published_at: std::time::Instant,
    injected_at: Option<std::time::Instant>,
    injection_failed: bool,
    last_receipt: Option<std::time::Instant>,
    ownership_lost: bool,
    cancelled: bool,
    #[cfg_attr(not(target_os = "windows"), allow(dead_code))]
    auto_submit_sent: bool,
}

#[cfg(any(test, target_os = "windows"))]
impl DelayedTxState {
    fn new(now: std::time::Instant) -> Self {
        Self {
            published_at: now,
            injected_at: None,
            injection_failed: false,
            last_receipt: None,
            ownership_lost: false,
            cancelled: false,
            auto_submit_sent: false,
        }
    }

    fn record_receipt(&mut self, at: std::time::Instant) {
        if self.injected_at.is_some_and(|inj| at >= inj) {
            self.last_receipt = Some(at);
        }
    }

    fn any_receipt_after_injection(&self) -> bool {
        self.last_receipt.is_some()
    }
}

#[cfg(any(test, target_os = "windows"))]
fn evaluate_delayed_paste(state: &DelayedTxState, now: std::time::Instant) -> DelayedWaitDecision {
    if state.ownership_lost || state.cancelled {
        return DelayedWaitDecision::Finish;
    }
    if state
        .last_receipt
        .is_some_and(|last| now.duration_since(last) >= DELAYED_QUIET_PERIOD)
    {
        return DelayedWaitDecision::Finish;
    }
    let deadline = if state.injection_failed {
        DELAYED_FAILED_INJECTION_TIMEOUT
    } else {
        DELAYED_RESTORE_TIMEOUT
    };
    if now.duration_since(state.published_at) >= deadline {
        return DelayedWaitDecision::Finish;
    }
    DelayedWaitDecision::KeepWaiting
}

#[cfg(windows)]
mod delayed_paste {
    use super::super::input_sim::simulate_auto_submit_key_blocking;
    use super::{
        DelayedTxState, DelayedWaitDecision, SavedClipboardSnapshot,
        capture_windows_clipboard_snapshot_with_owner, evaluate_delayed_paste,
        get_clipboard_sequence_number, restore_windows_clipboard_snapshot,
        set_clipboard_hglobal_bytes,
    };
    use crate::clipboard_watcher::ClipboardWatcher;
    use std::sync::{Arc, Mutex, Once, PoisonError, mpsc};
    use std::time::{Duration, Instant};
    use tauri::{AppHandle, Manager};
    use windows::Win32::Foundation::{
        ERROR_SUCCESS, HINSTANCE, HWND, LPARAM, LRESULT, SetLastError, WPARAM,
    };
    use windows::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, GetClipboardOwner, OpenClipboard, RegisterClipboardFormatW,
        SetClipboardData,
    };
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::System::Ole::CF_UNICODETEXT;
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GWLP_USERDATA,
        GetMessageW, GetWindowLongPtrW, HWND_MESSAGE, KillTimer, MSG, PostQuitMessage,
        RegisterClassW, SetTimer, SetWindowLongPtrW, WINDOW_EX_STYLE, WINDOW_STYLE,
        WM_DESTROYCLIPBOARD, WM_RENDERALLFORMATS, WM_RENDERFORMAT, WM_TIMER, WNDCLASSW,
    };
    use windows::core::{PCWSTR, w};

    const CLASS_NAME: PCWSTR = w!("VisiglotDelayedPasteWindow");
    const TIMER_ID: usize = 1;
    const TIMER_INTERVAL_MS: u32 = 25;

    struct SharedTx {
        state: Mutex<DelayedTxState>,
        text: String,
        snapshot: Mutex<Option<SavedClipboardSnapshot>>,
        sequence: Mutex<u32>,
        app_handle: AppHandle,
        auto_submit: bool,
        auto_submit_key: String,
        auto_submit_delay_ms: u64,
    }

    pub struct PasteHandle {
        shared: Arc<SharedTx>,
    }

    impl PasteHandle {
        pub fn mark_injected(&self) {
            if let Ok(mut st) = self.shared.state.lock() {
                st.injected_at = Some(Instant::now());
            }
        }

        pub fn mark_injection_failed(&self) {
            if let Ok(mut st) = self.shared.state.lock() {
                st.injection_failed = true;
            }
        }
    }

    static PENDING: Mutex<Option<Arc<SharedTx>>> = Mutex::new(None);

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    fn send_auto_submit_once(shared: &SharedTx, delay_ms: u64) {
        let should_send = match shared.state.lock() {
            Ok(mut st) => {
                if st.auto_submit_sent {
                    false
                } else {
                    st.auto_submit_sent = true;
                    true
                }
            }
            Err(_) => false,
        };
        if !should_send {
            return;
        }
        if delay_ms > 0 {
            std::thread::sleep(Duration::from_millis(delay_ms.min(2000)));
        }
        simulate_auto_submit_key_blocking(&shared.auto_submit_key);
    }

    unsafe fn render_text(shared: &SharedTx) {
        let wide_text = wide(&shared.text);
        let bytes = unsafe {
            std::slice::from_raw_parts(wide_text.as_ptr() as *const u8, wide_text.len() * 2)
        };
        unsafe {
            let _ = set_clipboard_hglobal_bytes(CF_UNICODETEXT.0 as u32, bytes);
        }
    }

    fn settle_shared(shared: &SharedTx) {
        let snap = shared.snapshot.lock().ok().and_then(|mut g| g.take());
        if let Some(snapshot) = snap {
            if let Some(watcher) = shared.app_handle.try_state::<Arc<ClipboardWatcher>>() {
                watcher.set_last_text(snapshot.unicode_text.as_deref().unwrap_or(""));
            }
            if let Err(e) = restore_windows_clipboard_snapshot(snapshot) {
                log::debug!("[DelayedPaste] Restore skipped: {e}");
            }
        }
    }

    fn flush_pending() {
        let prev = PENDING.lock().ok().and_then(|mut g| g.take());
        let Some(prev) = prev else {
            return;
        };
        let (lost, has_receipt) = {
            let mut st = prev.state.lock().unwrap_or_else(PoisonError::into_inner);
            st.cancelled = true;
            (st.ownership_lost, st.any_receipt_after_injection())
        };
        // Only submit if the target demonstrably read this transcript before the next paste starts.
        if prev.auto_submit && has_receipt {
            send_auto_submit_once(&prev, 0);
        }
        let seq = *prev.sequence.lock().unwrap_or_else(PoisonError::into_inner);
        if !lost && get_clipboard_sequence_number() == seq {
            settle_shared(&prev);
        }
    }

    unsafe extern "system" fn wnd_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        unsafe {
            let ptr = GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *const SharedTx;
            match msg {
                WM_RENDERFORMAT => {
                    if !ptr.is_null() {
                        let shared = &*ptr;
                        if let Ok(mut st) = shared.state.lock() {
                            st.record_receipt(Instant::now());
                        }
                        if wparam.0 as u32 == CF_UNICODETEXT.0 as u32 {
                            render_text(shared);
                        }
                    }
                    LRESULT(0)
                }
                WM_RENDERALLFORMATS => {
                    if !ptr.is_null() {
                        let shared = &*ptr;
                        if OpenClipboard(Some(hwnd)).is_ok() {
                            if GetClipboardOwner().is_ok_and(|o| o == hwnd) {
                                render_text(shared);
                            }
                            let _ = CloseClipboard();
                        }
                    }
                    LRESULT(0)
                }
                WM_DESTROYCLIPBOARD => {
                    if !ptr.is_null()
                        && let Ok(mut st) = (&*ptr).state.lock()
                    {
                        st.ownership_lost = true;
                    }
                    LRESULT(0)
                }
                WM_TIMER => {
                    if !ptr.is_null() {
                        let shared = &*ptr;
                        let now = Instant::now();
                        let (finish, lost, has_receipt, injection_failed) = {
                            let mut st =
                                shared.state.lock().unwrap_or_else(PoisonError::into_inner);
                            let should_finish = st.cancelled
                                || matches!(
                                    evaluate_delayed_paste(&st, now),
                                    DelayedWaitDecision::Finish
                                );
                            if should_finish {
                                st.cancelled = true;
                            }
                            (
                                should_finish,
                                st.ownership_lost,
                                st.any_receipt_after_injection(),
                                st.injection_failed,
                            )
                        };
                        if finish {
                            if !has_receipt && injection_failed {
                                log::debug!(
                                    "[DelayedPaste] Settling early after chord injection failure"
                                );
                            }
                            // Only send auto-submit once a post-injection WM_RENDERFORMAT confirmed
                            // the target app actually consumed the clipboard content.
                            if shared.auto_submit && has_receipt {
                                send_auto_submit_once(shared, shared.auto_submit_delay_ms);
                            }
                            let seq = *shared
                                .sequence
                                .lock()
                                .unwrap_or_else(PoisonError::into_inner);
                            if !lost && get_clipboard_sequence_number() == seq {
                                settle_shared(shared);
                            }
                            if let Ok(mut slot) = PENDING.lock()
                                && slot
                                    .as_ref()
                                    .is_some_and(|p| std::ptr::eq(Arc::as_ptr(p), shared))
                            {
                                *slot = None;
                            }
                            PostQuitMessage(0);
                        }
                    }
                    LRESULT(0)
                }
                _ => DefWindowProcW(hwnd, msg, wparam, lparam),
            }
        }
    }

    fn ensure_class(hinstance: HINSTANCE) {
        static ONCE: Once = Once::new();
        ONCE.call_once(|| {
            let wc = WNDCLASSW {
                lpfnWndProc: Some(wnd_proc),
                hInstance: hinstance,
                lpszClassName: CLASS_NAME,
                ..Default::default()
            };
            unsafe {
                RegisterClassW(&wc);
            }
        });
    }

    unsafe fn publish(hwnd: HWND) -> Result<u32, String> {
        unsafe {
            OpenClipboard(Some(hwnd)).map_err(|e| format!("OpenClipboard failed: {e}"))?;
            let res = (|| -> Result<(), String> {
                EmptyClipboard().map_err(|e| format!("EmptyClipboard failed: {e}"))?;
                for (name, val) in [
                    ("ExcludeClipboardContentFromMonitorProcessing", 1u32),
                    ("CanIncludeInClipboardHistory", 0u32),
                    ("CanUploadToCloudClipboard", 0u32),
                ] {
                    let w = wide(name);
                    let fmt = RegisterClipboardFormatW(PCWSTR(w.as_ptr()));
                    if fmt != 0 {
                        let _ = set_clipboard_hglobal_bytes(fmt, &val.to_ne_bytes());
                    }
                }
                SetLastError(ERROR_SUCCESS);
                if let Err(e) = SetClipboardData(CF_UNICODETEXT.0 as u32, None)
                    && e.code().is_err()
                {
                    return Err(format!("SetClipboardData(NULL) failed: {e}"));
                }
                Ok(())
            })();
            let closed = CloseClipboard();
            res?;
            closed.map_err(|e| format!("CloseClipboard failed: {e}"))?;
            Ok(get_clipboard_sequence_number())
        }
    }

    pub fn start_transaction(
        app_handle: AppHandle,
        text: String,
        auto_submit: bool,
        auto_submit_key: String,
        auto_submit_delay_ms: u64,
    ) -> Result<PasteHandle, String> {
        let shared = Arc::new(SharedTx {
            state: Mutex::new(DelayedTxState::new(Instant::now())),
            text,
            snapshot: Mutex::new(None),
            sequence: Mutex::new(0),
            app_handle,
            auto_submit,
            auto_submit_key,
            auto_submit_delay_ms,
        });

        let (ready_tx, ready_rx) = mpsc::channel::<Result<(), String>>();
        let shared_worker = Arc::clone(&shared);

        std::thread::Builder::new()
            .name("visiglot-delayed-paste".into())
            .spawn(move || unsafe {
                flush_pending();
                let Ok(hmod) = GetModuleHandleW(PCWSTR::null()) else {
                    let _ = ready_tx.send(Err("GetModuleHandleW failed".to_string()));
                    return;
                };
                let hinst = HINSTANCE(hmod.0);
                ensure_class(hinst);
                let Ok(hwnd) = CreateWindowExW(
                    WINDOW_EX_STYLE::default(),
                    CLASS_NAME,
                    w!("VisiglotPasteTx"),
                    WINDOW_STYLE::default(),
                    0,
                    0,
                    0,
                    0,
                    Some(HWND_MESSAGE),
                    None,
                    Some(hinst),
                    None,
                ) else {
                    let _ = ready_tx.send(Err("CreateWindowExW failed".to_string()));
                    return;
                };

                SetWindowLongPtrW(
                    hwnd,
                    GWLP_USERDATA,
                    Arc::into_raw(Arc::clone(&shared_worker)) as isize,
                );

                *shared_worker
                    .snapshot
                    .lock()
                    .unwrap_or_else(PoisonError::into_inner) =
                    capture_windows_clipboard_snapshot_with_owner(hwnd);

                match publish(hwnd) {
                    Ok(seq) => {
                        *shared_worker
                            .sequence
                            .lock()
                            .unwrap_or_else(PoisonError::into_inner) = seq;
                        shared_worker
                            .state
                            .lock()
                            .unwrap_or_else(PoisonError::into_inner)
                            .published_at = Instant::now();
                        if let Ok(mut slot) = PENDING.lock() {
                            *slot = Some(Arc::clone(&shared_worker));
                        }
                        let _ = SetTimer(Some(hwnd), TIMER_ID, TIMER_INTERVAL_MS, None);
                        let _ = ready_tx.send(Ok(()));

                        let mut msg = MSG::default();
                        while GetMessageW(&mut msg, None, 0, 0).0 > 0 {
                            let _ = DispatchMessageW(&msg);
                        }
                        let _ = KillTimer(Some(hwnd), TIMER_ID);
                    }
                    Err(e) => {
                        settle_shared(&shared_worker);
                        let _ = ready_tx.send(Err(e));
                    }
                }

                let raw = GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *const SharedTx;
                let _ = DestroyWindow(hwnd);
                if !raw.is_null() {
                    drop(Arc::from_raw(raw));
                }
            })
            .map_err(|e| format!("Nie udało się uruchomić wątku wklejania: {e}"))?;

        ready_rx
            .recv()
            .map_err(|_| "Wątek delayed-paste zakończył się przed publikacją".to_string())??;

        Ok(PasteHandle { shared })
    }
}

pub async fn trigger_selection_translate(app_handle: &AppHandle) {
    let captured_text = capture_selected_text(app_handle).await;

    let (cx, cy) = get_cursor_pos();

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

    let popup_opt = app_handle
        .get_webview_window("quick-popup")
        .or_else(|| crate::get_or_create_quick_popup(app_handle).ok());
    if let Some(popup) = popup_opt {
        let _ = popup.set_position(tauri::PhysicalPosition::new(cx + 10, cy + 10));
        let _ = popup.show();
        let _ = popup.set_focus();
        let _ = popup.emit("quick-translate-request", payload);
    } else {
        let _ = app_handle.emit("quick-translate-request", payload);
    }
}

pub async fn trigger_selection_replace(app_handle: &AppHandle) {
    let text = match capture_selected_text(app_handle).await {
        Some(t) => t,
        None => {
            log::warn!(
                "[SelectionReplace] No text selection detected or Ctrl+C didn't update clipboard."
            );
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
    fn uipi_integrity_blocks_only_higher_target_or_denied() {
        const MEDIUM: u32 = 0x2000;
        const HIGH: u32 = 0x3000;
        assert!(integrity_blocks_input(
            ForegroundIntegrity::Level(HIGH),
            Some(MEDIUM)
        ));
        assert!(!integrity_blocks_input(
            ForegroundIntegrity::Level(MEDIUM),
            Some(MEDIUM)
        ));
        assert!(!integrity_blocks_input(
            ForegroundIntegrity::Level(HIGH),
            Some(HIGH)
        ));
        assert!(integrity_blocks_input(
            ForegroundIntegrity::Denied,
            Some(MEDIUM)
        ));
        assert!(!integrity_blocks_input(
            ForegroundIntegrity::Unknown,
            Some(MEDIUM)
        ));
    }

    #[test]
    fn delayed_paste_evaluate_sequences_receipts_and_failed_injection_timeout() {
        use std::time::{Duration, Instant};

        let base = Instant::now();
        let mut st = DelayedTxState::new(base);
        assert_eq!(
            evaluate_delayed_paste(&st, base + Duration::from_millis(100)),
            DelayedWaitDecision::KeepWaiting
        );

        // Pre-injection receipt must be ignored (e.g. antivirus/clipboard manager probe).
        st.record_receipt(base + Duration::from_millis(10));
        assert!(!st.any_receipt_after_injection());
        assert_eq!(
            evaluate_delayed_paste(&st, base + Duration::from_millis(400)),
            DelayedWaitDecision::KeepWaiting
        );

        // Failed chord injection short-circuits restore to 500ms instead of 8s.
        st.injection_failed = true;
        assert_eq!(
            evaluate_delayed_paste(&st, base + Duration::from_millis(499)),
            DelayedWaitDecision::KeepWaiting
        );
        assert_eq!(
            evaluate_delayed_paste(&st, base + DELAYED_FAILED_INJECTION_TIMEOUT),
            DelayedWaitDecision::Finish
        );

        // Post-injection receipt triggers settle only after QUIET_PERIOD.
        let mut st2 = DelayedTxState::new(base);
        st2.injected_at = Some(base + Duration::from_millis(20));
        st2.record_receipt(base + Duration::from_millis(50));
        assert!(st2.any_receipt_after_injection());
        assert_eq!(
            evaluate_delayed_paste(&st2, base + Duration::from_millis(249)),
            DelayedWaitDecision::KeepWaiting
        );
        assert_eq!(
            evaluate_delayed_paste(
                &st2,
                base + Duration::from_millis(50) + DELAYED_QUIET_PERIOD
            ),
            DelayedWaitDecision::Finish
        );

        // Ownership loss settles immediately.
        let mut st3 = DelayedTxState::new(base);
        st3.ownership_lost = true;
        assert_eq!(
            evaluate_delayed_paste(&st3, base),
            DelayedWaitDecision::Finish
        );

        // Unconfirmed paste without injection failure waits up to RESTORE_TIMEOUT.
        let st4 = DelayedTxState::new(base);
        assert_eq!(
            evaluate_delayed_paste(&st4, base + Duration::from_secs(7)),
            DelayedWaitDecision::KeepWaiting
        );
        assert_eq!(
            evaluate_delayed_paste(&st4, base + DELAYED_RESTORE_TIMEOUT),
            DelayedWaitDecision::Finish
        );
    }

    #[test]
    fn is_safe_hglobal_clipboard_format_excludes_gdi_and_metafile_handles() {
        assert!(is_safe_hglobal_clipboard_format(1)); // CF_TEXT
        assert!(is_safe_hglobal_clipboard_format(8)); // CF_DIB
        assert!(is_safe_hglobal_clipboard_format(13)); // CF_UNICODETEXT
        assert!(is_safe_hglobal_clipboard_format(15)); // CF_HDROP
        assert!(is_safe_hglobal_clipboard_format(17)); // CF_DIBV5
        assert!(is_safe_hglobal_clipboard_format(0xC001)); // registered format
        assert!(!is_safe_hglobal_clipboard_format(2)); // CF_BITMAP (handled via CopyImage)
        assert!(!is_safe_hglobal_clipboard_format(3)); // CF_METAFILEPICT
        assert!(!is_safe_hglobal_clipboard_format(9)); // CF_PALETTE
        assert!(!is_safe_hglobal_clipboard_format(14)); // CF_ENHMETAFILE
        assert!(!is_safe_hglobal_clipboard_format(0x0080)); // CF_OWNERDISPLAY
        assert!(!is_safe_hglobal_clipboard_format(0x0082)); // CF_DSPBITMAP
    }

    #[cfg(windows)]
    #[test]
    fn set_clipboard_hglobal_bytes_rejects_empty_slice() {
        assert!(!unsafe { set_clipboard_hglobal_bytes(13, &[]) });
    }
}
