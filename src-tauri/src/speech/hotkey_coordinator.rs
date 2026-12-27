//! Global dictation shortcut coordinator backed by `handy-keys` (`HotkeyManager`) for real
//! key-down (`Pressed`) and key-up (`Released`) events across Windows/macOS/Linux.
//! Supports `push_to_talk`, `toggle`, `hold_or_toggle` (configurable hold threshold), and `vad`.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex, PoisonError};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use handy_keys::{Hotkey, HotkeyManager, HotkeyState};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

use crate::config::{AppSettings, settings::SpeechSettings};
use crate::speech::audio_capture::NativeAudioManager;

const DEBOUNCE: Duration = Duration::from_millis(30);
const RELEASE_GRACE: Duration = Duration::from_millis(50);
const IDLE_POLL_INTERVAL: Duration = Duration::from_millis(12);
// `handy-keys` 0.3.6 `HotkeyEvent` omits OS event timestamps, so tighten polling while a
// press/release transition is active to minimize tap-vs-hold measurement jitter without idle spin.
const ACTIVE_HOLD_POLL_INTERVAL: Duration = Duration::from_millis(2);

fn poll_timeout_for_state(state: &HotkeyRuntimeState) -> Duration {
    if state.press_started_at.is_some() || state.pending_release.is_some() {
        ACTIVE_HOLD_POLL_INTERVAL
    } else {
        IDLE_POLL_INTERVAL
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DictationHotkeyActionEvent {
    /// One of `"start"`, `"stop"`, `"toggle"`, `"locked"`, `"toggle_vad"`, `"cancel"`.
    pub action: String,
    pub mode: String,
    pub source: String,
    #[serde(default)]
    pub force_llm_post_process: bool,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct DictationHotkeySyncResult {
    pub primary_ok: bool,
    pub post_process_ok: bool,
}

enum CoordinatorCmd {
    RegisterHotkeys {
        primary: Option<String>,
        post_process: Option<String>,
    },
    SyncMode {
        trigger_mode: String,
        hold_threshold_ms: u32,
        cancel_on_escape: bool,
    },
    ProcessingFinished,
    Shutdown,
}

#[derive(Debug, Clone, Copy)]
enum PendingPress {
    Start {
        started_at: Instant,
        force_llm: bool,
    },
    Toggle {
        received_at: Instant,
        force_llm: bool,
    },
}

struct HotkeyRuntimeState {
    trigger_mode: String,
    hold_threshold: Duration,
    cancel_on_escape: bool,
    last_press_time: Option<Instant>,
    press_started_at: Option<Instant>,
    locked_session: bool,
    active_force_llm: bool,
    pending_release: Option<PendingRelease>,
    pending_press: Option<PendingPress>,
}

struct PendingRelease {
    deadline: Instant,
    released_at: Instant,
}

impl HotkeyRuntimeState {
    fn new(trigger_mode: String, hold_threshold_ms: u32, cancel_on_escape: bool) -> Self {
        Self {
            trigger_mode,
            hold_threshold: Duration::from_millis(hold_threshold_ms.clamp(120, 2000) as u64),
            cancel_on_escape,
            last_press_time: None,
            press_started_at: None,
            locked_session: false,
            active_force_llm: false,
            pending_release: None,
            pending_press: None,
        }
    }
}

/// Converts Visiglot canonical shortcut notation (e.g. `Control+Alt+D`, `Super+Shift+Space`)
/// into `handy-keys`' parser syntax (`ctrl+alt+d`, `super+shift+space`).
pub fn shortcut_to_handy_keys(raw: &str) -> String {
    raw.split('+')
        .map(str::trim)
        .filter(|part| !part.is_empty())
        .map(|part| {
            let lower = part.to_ascii_lowercase();
            match lower.as_str() {
                "control" | "ctrl" => "ctrl".to_string(),
                "option" | "alt" => "alt".to_string(),
                "shift" => "shift".to_string(),
                "super" | "meta" | "win" | "command" | "cmd" | "cmdorctrl" => "super".to_string(),
                "arrowup" => "up".to_string(),
                "arrowdown" => "down".to_string(),
                "arrowleft" => "left".to_string(),
                "arrowright" => "right".to_string(),
                other => other.to_string(),
            }
        })
        .collect::<Vec<_>>()
        .join("+")
}

fn take_due_pending_release(
    state: &mut HotkeyRuntimeState,
    now: Instant,
) -> Option<PendingRelease> {
    if state
        .pending_release
        .as_ref()
        .is_some_and(|pending| now >= pending.deadline)
    {
        state.pending_release.take()
    } else {
        None
    }
}

fn emit_action(
    app: &AppHandle,
    action: &str,
    mode: &str,
    source: &str,
    force_llm_post_process: bool,
) {
    let _ = app.emit(
        "dictation-hotkey-action",
        DictationHotkeyActionEvent {
            action: action.to_string(),
            mode: mode.to_string(),
            source: source.to_string(),
            force_llm_post_process,
        },
    );
}

fn is_recording_now(app: &AppHandle) -> bool {
    app.try_state::<Arc<NativeAudioManager>>()
        .map(|m| m.is_recording())
        .unwrap_or(false)
}

pub struct DictationHotkeyManager {
    tx: Mutex<Sender<CoordinatorCmd>>,
    thread: Mutex<Option<JoinHandle<()>>>,
    available: AtomicBool,
    registered: Arc<AtomicBool>,
    processing_busy: Arc<AtomicBool>,
}

struct WorkerLoopContext {
    rx: mpsc::Receiver<CoordinatorCmd>,
    app: AppHandle,
    manager: HotkeyManager,
    initial_mode: String,
    initial_hold_ms: u32,
    initial_cancel_on_escape: bool,
    registered_flag: Arc<AtomicBool>,
    processing_busy: Arc<AtomicBool>,
}

impl DictationHotkeyManager {
    pub fn new(app: AppHandle, initial_speech: &SpeechSettings) -> Self {
        let (tx, rx) = mpsc::channel::<CoordinatorCmd>();
        let processing_busy = Arc::new(AtomicBool::new(false));
        let busy_clone = Arc::clone(&processing_busy);
        let available = match HotkeyManager::new() {
            Ok(hk_manager) => {
                let registered = Arc::new(AtomicBool::new(false));
                let reg_clone = Arc::clone(&registered);
                let mode = initial_speech.speech_trigger_mode.clone();
                let hold_ms = initial_speech.hold_threshold_ms;
                let cancel_on_escape = initial_speech.cancel_dictation_on_escape;
                let handle = thread::spawn(move || {
                    Self::worker_loop(WorkerLoopContext {
                        rx,
                        app,
                        manager: hk_manager,
                        initial_mode: mode,
                        initial_hold_ms: hold_ms,
                        initial_cancel_on_escape: cancel_on_escape,
                        registered_flag: reg_clone,
                        processing_busy: busy_clone,
                    });
                });
                return Self {
                    tx: Mutex::new(tx),
                    thread: Mutex::new(Some(handle)),
                    available: AtomicBool::new(true),
                    registered,
                    processing_busy,
                };
            }
            Err(e) => {
                log::warn!(
                    "[DictationHotkey] handy-keys unavailable ({e}); falling back to tauri-plugin-global-shortcut"
                );
                false
            }
        };

        Self {
            tx: Mutex::new(tx),
            thread: Mutex::new(None),
            available: AtomicBool::new(available),
            registered: Arc::new(AtomicBool::new(false)),
            processing_busy,
        }
    }

    pub fn set_processing_busy(&self, busy: bool) {
        let was_busy = self.processing_busy.swap(busy, Ordering::AcqRel);
        if !busy && was_busy && self.available.load(Ordering::Acquire) {
            let _ = self
                .tx
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .send(CoordinatorCmd::ProcessingFinished);
        }
    }

    pub fn update_from_settings(&self, s: &AppSettings) -> DictationHotkeySyncResult {
        if !self.available.load(Ordering::Acquire) {
            return DictationHotkeySyncResult::default();
        }
        let _ =
            self.tx
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .send(CoordinatorCmd::SyncMode {
                    trigger_mode: s.speech.speech_trigger_mode.clone(),
                    hold_threshold_ms: s.speech.hold_threshold_ms,
                    cancel_on_escape: s.speech.cancel_dictation_on_escape,
                });

        let parse_binding = |raw: &str, label: &str| -> (Option<String>, bool) {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                return (None, true);
            }
            let hk_str = shortcut_to_handy_keys(trimmed);
            if hk_str.parse::<Hotkey>().is_err() {
                log::warn!(
                    "[DictationHotkey] Cannot parse {label} '{}' (converted '{}') for handy-keys; fallback to global-shortcut",
                    trimmed,
                    hk_str
                );
                return (None, false);
            }
            (Some(hk_str), true)
        };

        let (primary, primary_ok) = parse_binding(&s.ui.dictation_hotkey, "primary");
        let (mut post_process, post_process_ok) =
            parse_binding(&s.ui.dictation_post_process_hotkey, "post_process");

        if primary.is_some() && primary == post_process {
            log::warn!(
                "[DictationHotkey] Post-process hotkey duplicates primary hotkey; ignoring duplicate"
            );
            post_process = None;
        }

        if primary.is_none() {
            self.registered.store(false, Ordering::Release);
        }

        let _ = self.tx.lock().unwrap_or_else(PoisonError::into_inner).send(
            CoordinatorCmd::RegisterHotkeys {
                primary,
                post_process,
            },
        );
        DictationHotkeySyncResult {
            primary_ok,
            post_process_ok,
        }
    }

    pub fn shutdown(&self) {
        let _ = self
            .tx
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .send(CoordinatorCmd::Shutdown);
        if let Some(h) = self
            .thread
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .take()
        {
            let _ = h.join();
        }
    }

    fn handle_key_event(
        app: &AppHandle,
        state: &mut HotkeyRuntimeState,
        pressed: bool,
        force_llm: bool,
        processing_busy: &AtomicBool,
    ) {
        let mode = state.trigger_mode.as_str();
        let now = Instant::now();
        let is_busy = processing_busy.load(Ordering::Acquire);

        if is_busy && !is_recording_now(app) {
            if pressed {
                if let Some(prev) = state.last_press_time
                    && now.duration_since(prev) < DEBOUNCE
                {
                    return;
                }
                state.last_press_time = Some(now);
                match mode {
                    "toggle" | "vad" => {
                        if state.pending_press.is_some() {
                            state.pending_press = None;
                        } else {
                            state.pending_press = Some(PendingPress::Toggle {
                                received_at: now,
                                force_llm,
                            });
                        }
                    }
                    _ => {
                        state.pending_release = None;
                        state.pending_press = Some(PendingPress::Start {
                            started_at: now,
                            force_llm,
                        });
                    }
                }
            } else if matches!(state.pending_press, Some(PendingPress::Start { .. })) {
                state.pending_press = None;
            }
            return;
        }

        match mode {
            "vad" => {
                if pressed {
                    if let Some(prev) = state.last_press_time
                        && now.duration_since(prev) < DEBOUNCE
                    {
                        return;
                    }
                    state.last_press_time = Some(now);
                    state.active_force_llm = force_llm;
                    emit_action(app, "toggle_vad", "vad", "handy_keys", force_llm);
                }
            }
            "toggle" => {
                if pressed {
                    if let Some(prev) = state.last_press_time
                        && now.duration_since(prev) < DEBOUNCE
                    {
                        return;
                    }
                    state.last_press_time = Some(now);
                    let emit_force_llm = if is_recording_now(app) {
                        state.active_force_llm
                    } else {
                        state.active_force_llm = force_llm;
                        force_llm
                    };
                    emit_action(app, "toggle", "toggle", "handy_keys", emit_force_llm);
                }
            }
            "hold_or_toggle" => {
                if pressed {
                    // Cancel deferred release caused by OS key auto-repeat
                    if state.pending_release.take().is_some() {
                        return;
                    }
                    if let Some(prev) = state.last_press_time
                        && now.duration_since(prev) < DEBOUNCE
                    {
                        return;
                    }
                    state.last_press_time = Some(now);

                    if state.locked_session || is_recording_now(app) {
                        let emit_force_llm = state.active_force_llm;
                        state.locked_session = false;
                        state.press_started_at = None;
                        emit_action(app, "stop", "hold_or_toggle", "handy_keys", emit_force_llm);
                    } else {
                        state.press_started_at = Some(now);
                        state.locked_session = false;
                        state.active_force_llm = force_llm;
                        emit_action(app, "start", "hold_or_toggle", "handy_keys", force_llm);
                    }
                } else if state.press_started_at.is_some() {
                    state.pending_release = Some(PendingRelease {
                        deadline: now + RELEASE_GRACE,
                        released_at: now,
                    });
                }
            }
            // Default: "push_to_talk"
            _ => {
                if pressed {
                    if state.pending_release.take().is_some() {
                        return;
                    }
                    if let Some(prev) = state.last_press_time
                        && now.duration_since(prev) < DEBOUNCE
                    {
                        return;
                    }
                    state.last_press_time = Some(now);
                    state.press_started_at = Some(now);
                    state.active_force_llm = force_llm;
                    emit_action(app, "start", "push_to_talk", "handy_keys", force_llm);
                } else if state.press_started_at.is_some() {
                    state.pending_release = Some(PendingRelease {
                        deadline: now + RELEASE_GRACE,
                        released_at: now,
                    });
                }
            }
        }
    }

    fn flush_pending_press(
        app: &AppHandle,
        state: &mut HotkeyRuntimeState,
        processing_busy: &AtomicBool,
    ) {
        if processing_busy.load(Ordering::Acquire) {
            return;
        }
        let Some(pending) = state.pending_press.take() else {
            return;
        };
        let now = Instant::now();
        let max_age = Duration::from_secs(15);
        match pending {
            PendingPress::Toggle {
                received_at,
                force_llm,
            } => {
                if now.duration_since(received_at) <= max_age {
                    state.active_force_llm = force_llm;
                    let action = if state.trigger_mode == "vad" {
                        "toggle_vad"
                    } else {
                        "toggle"
                    };
                    emit_action(
                        app,
                        action,
                        &state.trigger_mode,
                        "handy_keys_pending",
                        force_llm,
                    );
                }
            }
            PendingPress::Start {
                started_at,
                force_llm,
            } => {
                if now.duration_since(started_at) <= max_age && !is_recording_now(app) {
                    state.press_started_at = Some(started_at);
                    state.locked_session = false;
                    state.active_force_llm = force_llm;
                    emit_action(
                        app,
                        "start",
                        &state.trigger_mode,
                        "handy_keys_pending",
                        force_llm,
                    );
                }
            }
        }
    }

    fn flush_pending_release(app: &AppHandle, state: &mut HotkeyRuntimeState) {
        let Some(pending) = take_due_pending_release(state, Instant::now()) else {
            return;
        };
        let started = state.press_started_at.take();
        let force_llm = state.active_force_llm;

        if state.trigger_mode == "hold_or_toggle" {
            let held_ms = started
                .map(|s| pending.released_at.saturating_duration_since(s))
                .unwrap_or_default();
            if held_ms >= state.hold_threshold {
                state.locked_session = false;
                emit_action(app, "stop", "hold_or_toggle", "handy_keys", force_llm);
            } else {
                // Quick tap -> lock session open until next press
                state.locked_session = true;
                emit_action(app, "locked", "hold_or_toggle", "handy_keys", force_llm);
            }
        } else {
            emit_action(app, "stop", "push_to_talk", "handy_keys", force_llm);
        }
    }

    fn worker_loop(ctx: WorkerLoopContext) {
        let WorkerLoopContext {
            rx,
            app,
            manager,
            initial_mode,
            initial_hold_ms,
            initial_cancel_on_escape,
            registered_flag,
            processing_busy,
        } = ctx;
        let mut active_id: Option<handy_keys::HotkeyId> = None;
        let mut post_process_id: Option<handy_keys::HotkeyId> = None;
        let mut cancel_id: Option<handy_keys::HotkeyId> = None;
        let mut state =
            HotkeyRuntimeState::new(initial_mode, initial_hold_ms, initial_cancel_on_escape);

        loop {
            while let Some(ev) = manager.try_recv() {
                if cancel_id == Some(ev.id) {
                    if ev.state == HotkeyState::Pressed {
                        if let Some(audio) = app.try_state::<Arc<NativeAudioManager>>() {
                            audio.cancel_recording();
                        }
                        crate::speech::transcribe_worker::get_transcribe_supervisor().cancel();
                        state.pending_press = None;
                        state.pending_release = None;
                        state.press_started_at = None;
                        state.locked_session = false;
                        state.active_force_llm = false;
                        emit_action(&app, "cancel", &state.trigger_mode, "escape", false);
                        crate::hide_dictation_overlay_window(&app);
                    }
                    continue;
                }
                if active_id == Some(ev.id) {
                    let pressed = ev.state == HotkeyState::Pressed;
                    Self::handle_key_event(&app, &mut state, pressed, false, &processing_busy);
                } else if post_process_id == Some(ev.id) {
                    let pressed = ev.state == HotkeyState::Pressed;
                    Self::handle_key_event(&app, &mut state, pressed, true, &processing_busy);
                }
            }

            Self::flush_pending_release(&app, &mut state);
            Self::flush_pending_press(&app, &mut state, &processing_busy);

            let should_have_cancel = state.cancel_on_escape
                && (is_recording_now(&app) || processing_busy.load(Ordering::Acquire));
            if should_have_cancel && cancel_id.is_none() {
                if let Ok(hk) = "escape".parse::<Hotkey>()
                    && let Ok(id) = manager.register(hk)
                {
                    cancel_id = Some(id);
                }
            } else if !should_have_cancel && let Some(id) = cancel_id.take() {
                let _ = manager.unregister(id);
            }

            match rx.recv_timeout(poll_timeout_for_state(&state)) {
                Ok(CoordinatorCmd::RegisterHotkeys {
                    primary,
                    post_process,
                }) => {
                    if let Some(old_id) = active_id.take() {
                        let _ = manager.unregister(old_id);
                    }
                    if let Some(old_id) = post_process_id.take() {
                        let _ = manager.unregister(old_id);
                    }
                    registered_flag.store(false, Ordering::Release);

                    let register_one = |hk_str: &str,
                                        label: &str|
                     -> Option<handy_keys::HotkeyId> {
                        match hk_str.parse::<Hotkey>() {
                            Ok(hk) => match manager.register(hk) {
                                Ok(id) => {
                                    log::debug!(
                                        "[DictationHotkey] Registered handy-keys {label}: {hk_str}"
                                    );
                                    Some(id)
                                }
                                Err(e) => {
                                    log::warn!(
                                        "[DictationHotkey] Register {label} '{}' failed: {e}",
                                        hk_str
                                    );
                                    None
                                }
                            },
                            Err(e) => {
                                log::warn!(
                                    "[DictationHotkey] Parse {label} '{}' failed: {e}",
                                    hk_str
                                );
                                None
                            }
                        }
                    };

                    if let Some(hk_str) = primary {
                        active_id = register_one(&hk_str, "primary");
                        registered_flag.store(active_id.is_some(), Ordering::Release);
                    }
                    if let Some(hk_str) = post_process {
                        post_process_id = register_one(&hk_str, "post_process");
                    }
                }
                Ok(CoordinatorCmd::SyncMode {
                    trigger_mode,
                    hold_threshold_ms,
                    cancel_on_escape,
                }) => {
                    state.trigger_mode = trigger_mode;
                    state.hold_threshold =
                        Duration::from_millis(hold_threshold_ms.clamp(120, 2000) as u64);
                    state.cancel_on_escape = cancel_on_escape;
                }
                Ok(CoordinatorCmd::ProcessingFinished) => {
                    Self::flush_pending_press(&app, &mut state, &processing_busy);
                }
                Ok(CoordinatorCmd::Shutdown) => {
                    if let Some(old_id) = cancel_id.take() {
                        let _ = manager.unregister(old_id);
                    }
                    if let Some(old_id) = active_id.take() {
                        let _ = manager.unregister(old_id);
                    }
                    if let Some(old_id) = post_process_id.take() {
                        let _ = manager.unregister(old_id);
                    }
                    registered_flag.store(false, Ordering::Release);
                    break;
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {}
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
            }
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KeyboardDiagnosticReport {
    pub key_down: u32,
    pub key_up: u32,
    pub changed_modifier: u32,
    pub duration_ms: u32,
}

/// Counts low-level keyboard events during `duration_secs` (clamped 3..=15) without
/// ever recording, logging, or returning which keys were pressed.
pub fn run_keyboard_diagnostic_blocking(
    duration_secs: u32,
) -> Result<KeyboardDiagnosticReport, String> {
    let listener = handy_keys::KeyboardListener::new()
        .map_err(|e| format!("KeyboardListener unavailable: {e}"))?;
    let duration = Duration::from_secs(duration_secs.clamp(3, 15) as u64);
    let started = Instant::now();
    let mut key_down = 0u32;
    let mut key_up = 0u32;
    let mut changed_modifier = 0u32;

    while started.elapsed() < duration {
        while let Some(ev) = listener.try_recv() {
            if ev.is_key_down {
                key_down = key_down.saturating_add(1);
            } else {
                key_up = key_up.saturating_add(1);
            }
            if ev.changed_modifier.is_some() {
                changed_modifier = changed_modifier.saturating_add(1);
            }
        }
        thread::sleep(Duration::from_millis(12));
    }

    Ok(KeyboardDiagnosticReport {
        key_down,
        key_up,
        changed_modifier,
        duration_ms: started.elapsed().as_millis().min(u32::MAX as u128) as u32,
    })
}

/// Captures a single global hotkey (including modifier-only chords like Right Alt / Ctrl / Super)
/// via `handy_keys::KeyboardListener` within `timeout_ms`, returning canonical Visiglot syntax.
pub fn capture_hotkey_with_handy_keys(timeout_ms: u64) -> Result<Option<String>, String> {
    let listener = handy_keys::KeyboardListener::new()
        .map_err(|e| format!("KeyboardListener unavailable: {e}"))?;
    let deadline = Instant::now() + Duration::from_millis(timeout_ms.clamp(1000, 15_000));
    let mut pressed_hotkey: Option<String> = None;

    while Instant::now() < deadline {
        if let Some(ev) = listener.try_recv() {
            if ev.is_key_down {
                if let Ok(hk) = ev.as_hotkey() {
                    pressed_hotkey = Some(hk.to_string());
                }
            } else if pressed_hotkey.is_some() {
                break;
            }
        }
        thread::sleep(Duration::from_millis(12));
    }

    Ok(pressed_hotkey.map(|raw| handy_keys_to_canonical(&raw)))
}

/// Converts `handy-keys` notation (e.g. `ctrl+alt+d`) into Visiglot canonical syntax (`Control+Alt+D`).
pub fn handy_keys_to_canonical(raw: &str) -> String {
    raw.split('+')
        .map(str::trim)
        .filter(|part| !part.is_empty())
        .map(|part| match part.to_ascii_lowercase().as_str() {
            "ctrl" | "control" => "Control".to_string(),
            "alt" | "option" => "Alt".to_string(),
            "shift" => "Shift".to_string(),
            "super" | "meta" | "win" | "cmd" | "command" => "Super".to_string(),
            "up" => "ArrowUp".to_string(),
            "down" => "ArrowDown".to_string(),
            "left" => "ArrowLeft".to_string(),
            "right" => "ArrowRight".to_string(),
            other if other.len() == 1 => other.to_ascii_uppercase(),
            other => {
                let mut chars = other.chars();
                match chars.next() {
                    Some(c) => format!("{}{}", c.to_uppercase(), chars.as_str()),
                    None => String::new(),
                }
            }
        })
        .collect::<Vec<_>>()
        .join("+")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converts_visiglot_shortcuts_for_handy_keys() {
        assert_eq!(shortcut_to_handy_keys("Control+Alt+D"), "ctrl+alt+d");
        assert_eq!(
            shortcut_to_handy_keys("Super+Shift+Space"),
            "super+shift+space"
        );
        assert_eq!(shortcut_to_handy_keys("Alt+Q"), "alt+q");
        assert_eq!(handy_keys_to_canonical("ctrl+alt+d"), "Control+Alt+D");
        assert_eq!(
            handy_keys_to_canonical("super+shift+space"),
            "Super+Shift+Space"
        );
        assert!("ctrl+alt+d".parse::<Hotkey>().is_ok());
        assert!("super+shift+space".parse::<Hotkey>().is_ok());
    }

    #[test]
    fn poll_timeout_tightens_only_while_hold_is_active() {
        let mut state = HotkeyRuntimeState::new("hold_or_toggle".to_string(), 300, true);
        assert_eq!(poll_timeout_for_state(&state), IDLE_POLL_INTERVAL);
        state.press_started_at = Some(Instant::now());
        assert_eq!(poll_timeout_for_state(&state), ACTIVE_HOLD_POLL_INTERVAL);
    }

    #[test]
    fn take_due_pending_release_only_consumes_expired_entry() {
        let mut state = HotkeyRuntimeState::new("push_to_talk".to_string(), 300, true);
        let base = Instant::now();
        assert!(take_due_pending_release(&mut state, base).is_none());

        state.pending_release = Some(PendingRelease {
            deadline: base + RELEASE_GRACE,
            released_at: base,
        });
        assert!(take_due_pending_release(&mut state, base + Duration::from_millis(10)).is_none());
        assert!(state.pending_release.is_some());

        let taken = take_due_pending_release(&mut state, base + RELEASE_GRACE);
        assert_eq!(taken.map(|p| p.released_at), Some(base));
        assert!(state.pending_release.is_none());
    }

    #[test]
    fn dictation_hotkey_event_defaults_force_llm_false() {
        let ev: DictationHotkeyActionEvent =
            serde_json::from_str(r#"{"action":"toggle","mode":"toggle","source":"handy_keys"}"#)
                .unwrap();
        assert!(!ev.force_llm_post_process);

        let llm_ev: DictationHotkeyActionEvent = serde_json::from_str(
            r#"{"action":"start","mode":"push_to_talk","source":"handy_keys","force_llm_post_process":true}"#,
        )
        .unwrap();
        assert!(llm_ev.force_llm_post_process);
    }
}
