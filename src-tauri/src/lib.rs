pub mod audio;
pub mod audiobooks;
pub mod audiocpp;
pub mod autostart;
pub mod cli;
pub mod clipboard_watcher;
pub mod commands;
pub mod config;
pub(crate) mod download_stream;
pub mod dynamic_extensions;
pub mod gemini_api;
pub mod llm_client;
pub mod mcp_bridge;
pub mod ocr;
pub mod plugins;
pub mod portable;
pub mod project;
pub mod runtime_models;
pub mod runtime_utils;
pub mod screen;
pub mod speech;
pub mod subtitles;
pub mod time_utils;
pub mod translation;
pub mod tray;
pub mod tts;
pub mod updater;
pub mod voice_training;

use config::SettingsManager;
use std::sync::Arc;
use tauri::{Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

pub const WEBVIEW2_FAST_ARGS: &str = "--proxy-server=direct:// --proxy-bypass-list=* --disable-features=WinHttpProxyResolver,msWebOOUI,msPdfOOUI,msSmartScreenProtection,msSmartScreenPua,msEdgeTranslate --disable-background-networking --disable-component-update --disable-sync --disable-default-apps --no-first-run --no-default-browser-check";

/// Merges `WEBVIEW2_FAST_ARGS` with any pre-existing `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS`
/// value so WebDriver (`msedgedriver` / `tauri-driver`) flags like `--remote-debugging-port`
/// and user-supplied overrides are preserved instead of overwritten.
pub fn merge_webview2_browser_args(existing: Option<&str>) -> String {
    let mut parts: Vec<String> = Vec::new();
    let existing_trimmed = existing.unwrap_or("").trim();
    if !existing_trimmed.is_empty() {
        parts.extend(existing_trimmed.split_whitespace().map(str::to_string));
    }
    for flag in WEBVIEW2_FAST_ARGS.split_whitespace() {
        let key = flag.split('=').next().unwrap_or(flag);
        let already_present = parts
            .iter()
            .any(|p| p == flag || p.split('=').next() == Some(key));
        if !already_present {
            parts.push(flag.to_string());
        }
    }
    parts.join(" ")
}

pub fn get_or_create_quick_popup(app: &tauri::AppHandle) -> Result<tauri::WebviewWindow, String> {
    if let Some(w) = app.get_webview_window("quick-popup") {
        return Ok(w);
    }
    tauri::WebviewWindowBuilder::new(
        app,
        "quick-popup",
        tauri::WebviewUrl::App("index.html?window=quick-popup".into()),
    )
    .title("Quick Translate")
    .inner_size(480.0, 310.0)
    .min_inner_size(380.0, 220.0)
    .decorations(false)
    .transparent(true)
    .always_on_top(true)
    .visible(false)
    .skip_taskbar(true)
    .resizable(true)
    .additional_browser_args(WEBVIEW2_FAST_ARGS)
    .build()
    .map_err(|e| e.to_string())
}

pub fn get_or_create_game_hud(app: &tauri::AppHandle) -> Result<tauri::WebviewWindow, String> {
    if let Some(w) = app.get_webview_window("game-hud") {
        return Ok(w);
    }
    let hud = tauri::WebviewWindowBuilder::new(
        app,
        "game-hud",
        tauri::WebviewUrl::App("index.html?window=game-hud".into()),
    )
    .title("Game HUD")
    .inner_size(300.0, 40.0)
    .decorations(false)
    .transparent(true)
    .always_on_top(true)
    .visible(false)
    .skip_taskbar(true)
    .resizable(true)
    .shadow(false)
    .additional_browser_args(WEBVIEW2_FAST_ARGS)
    .build()
    .map_err(|e| e.to_string())?;

    #[cfg(target_os = "windows")]
    {
        let _ = hud.set_background_color(Some(tauri::window::Color(0, 0, 0, 0)));
        let _ = window_vibrancy::clear_acrylic(&hud);
        let _ = window_vibrancy::apply_blur(&hud, Some((16, 20, 28, 80)));
    }
    Ok(hud)
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct DictationOverlayStateEvent {
    pub phase: String,
    pub label: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notice_code: Option<String>,
}

const DICTATION_OVERLAY_WIDTH: f64 = 320.0;
const DICTATION_OVERLAY_HEIGHT: f64 = 72.0;
const DICTATION_OVERLAY_STREAM_WIDTH: f64 = 400.0;
const DICTATION_OVERLAY_STREAM_HEIGHT: f64 = 120.0;
const DICTATION_NOTICE_AUTO_HIDE_MS: u64 = 3800;

fn dictation_overlay_dimensions(phase: &str) -> (f64, f64) {
    if phase.eq_ignore_ascii_case("streaming") {
        (
            DICTATION_OVERLAY_STREAM_WIDTH,
            DICTATION_OVERLAY_STREAM_HEIGHT,
        )
    } else {
        (DICTATION_OVERLAY_WIDTH, DICTATION_OVERLAY_HEIGHT)
    }
}

#[cfg(target_os = "windows")]
fn windows_text_scale_factor() -> f64 {
    use windows::Win32::System::Registry::{HKEY_CURRENT_USER, RRF_RT_REG_DWORD, RegGetValueW};
    use windows::core::w;

    let mut value: u32 = 100;
    let mut size: u32 = std::mem::size_of::<u32>() as u32;
    let status = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            w!("Software\\Microsoft\\Accessibility"),
            w!("TextScaleFactor"),
            RRF_RT_REG_DWORD,
            None,
            Some((&mut value as *mut u32).cast()),
            Some(&mut size),
        )
    };
    if status.is_ok() {
        (value as f64 / 100.0).clamp(1.0, 2.25)
    } else {
        1.0
    }
}

#[cfg(not(target_os = "windows"))]
fn windows_text_scale_factor() -> f64 {
    1.0
}

pub fn should_start_minimized(
    launched_minimized: bool,
    start_minimized: bool,
    show_tray_icon: bool,
) -> bool {
    show_tray_icon && (launched_minimized || start_minimized)
}

pub fn should_minimize_to_tray(
    is_exiting: bool,
    minimize_to_tray: bool,
    show_tray_icon: bool,
) -> bool {
    !is_exiting && minimize_to_tray && show_tray_icon
}

static DICTATION_OVERLAY_GEN: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// Maps a raw dictation/paste/capture error string to a structured overlay notice code.
pub fn classify_dictation_notice_code(raw: &str) -> &'static str {
    let lower = raw.to_ascii_lowercase();
    if lower.contains("uipi") || lower.contains("administrator") || lower.contains("elevated") {
        "paste_blocked_elevated"
    } else if lower.contains("cyfrową ciszę") || lower.contains("digital silence") {
        "microphone_silent"
    } else if lower.contains("uprawnie")
        || lower.contains("permission")
        || lower.contains("not-allowed")
    {
        "mic_permission_denied"
    } else if lower.contains("brak dostępnego mikrofonu")
        || lower.contains("no microphone")
        || lower.contains("deviceunavailable")
    {
        "no_microphone"
    } else if lower.contains("nie udało się załadować modelu")
        || lower.contains("model_load")
        || lower.contains("brak modelu gguf")
        || lower.contains("brak biblioteki runtime")
    {
        "model_load_failed"
    } else if lower.contains("nie wybrano modelu") || lower.contains("no model selected") {
        "no_model_selected"
    } else if lower.contains("wklej") || lower.contains("schowk") || lower.contains("paste") {
        "paste_failed"
    } else if lower.contains("nagrywani")
        || lower.contains("microphone")
        || lower.contains("audio-capture")
    {
        "recording_failed"
    } else {
        "transcription_failed"
    }
}

pub fn get_or_create_dictation_overlay(
    app: &tauri::AppHandle,
) -> Result<tauri::WebviewWindow, String> {
    if let Some(w) = app.get_webview_window("dictation-overlay") {
        return Ok(w);
    }
    let overlay = tauri::WebviewWindowBuilder::new(
        app,
        "dictation-overlay",
        tauri::WebviewUrl::App("index.html?window=dictation-overlay".into()),
    )
    .title("Visiglot Dictation Overlay")
    .inner_size(DICTATION_OVERLAY_WIDTH, DICTATION_OVERLAY_HEIGHT)
    .decorations(false)
    .transparent(true)
    .always_on_top(true)
    .visible(false)
    .skip_taskbar(true)
    .resizable(false)
    .shadow(false)
    .focused(false)
    .focusable(false)
    .additional_browser_args(WEBVIEW2_FAST_ARGS)
    .build()
    .map_err(|e| e.to_string())?;

    #[cfg(target_os = "windows")]
    {
        let _ = overlay.set_background_color(Some(tauri::window::Color(0, 0, 0, 0)));
        harden_webview2_window(&overlay, false, true);
    }
    Ok(overlay)
}

#[cfg(target_os = "windows")]
fn harden_webview2_window(
    window: &tauri::WebviewWindow,
    disable_accelerators: bool,
    disable_context_menus: bool,
) {
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Settings3;
    use windows_core::Interface;

    let _ = window.with_webview(move |webview| unsafe {
        if let Ok(core) = webview.controller().CoreWebView2()
            && let Ok(settings) = core.Settings()
        {
            if disable_context_menus {
                let _ = settings.SetAreDefaultContextMenusEnabled(false);
            }
            if disable_accelerators && let Ok(settings3) = settings.cast::<ICoreWebView2Settings3>()
            {
                let _ = settings3.SetAreBrowserAcceleratorKeysEnabled(false);
            }
        }
    });
}

pub fn show_dictation_overlay_window(
    app: &tauri::AppHandle,
    phase: &str,
    label: Option<&str>,
    position_pref: &str,
) {
    show_dictation_overlay_window_with_notice(app, phase, label, None, position_pref);
}

pub fn show_dictation_overlay_window_with_notice(
    app: &tauri::AppHandle,
    phase: &str,
    label: Option<&str>,
    notice_code: Option<&str>,
    position_pref: &str,
) {
    DICTATION_OVERLAY_GEN.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
    if position_pref.eq_ignore_ascii_case("none") {
        hide_dictation_overlay_window(app);
        return;
    }
    let _ = app.emit(
        "dictation-overlay-state",
        DictationOverlayStateEvent {
            phase: phase.to_string(),
            label: label.map(str::to_string),
            notice_code: notice_code.map(str::to_string),
        },
    );

    let Ok(overlay) = get_or_create_dictation_overlay(app) else {
        return;
    };

    // Position on the monitor holding the cursor without stealing foreground focus
    let (cx, cy) = clipboard_watcher::get_cursor_pos();
    let target_mon = overlay
        .available_monitors()
        .ok()
        .and_then(|mons| {
            mons.into_iter().find(|m| {
                let p = m.position();
                let s = m.size();
                cx >= p.x && cx < p.x + s.width as i32 && cy >= p.y && cy < p.y + s.height as i32
            })
        })
        .or_else(|| overlay.primary_monitor().ok().flatten());

    if let Some(mon) = target_mon {
        let scale = mon.scale_factor();
        let text_scale = windows_text_scale_factor();
        let content_scale = scale * text_scale;
        let (logical_w, logical_h) = dictation_overlay_dimensions(phase);
        let wa = mon.work_area();
        let w_phys = (logical_w * content_scale).round().max(1.0) as i32;
        let h_phys = (logical_h * content_scale).round().max(1.0) as i32;
        let x = wa.position.x + ((wa.size.width as i32 - w_phys) / 2).max(0);
        // Keep edge offset DPI-only so the overlay stays flush near the work-area edge.
        let margin = (18.0 * scale).round() as i32;
        let y = if position_pref.eq_ignore_ascii_case("top") {
            wa.position.y + margin
        } else {
            wa.position.y + wa.size.height as i32 - h_phys - margin
        };
        let _ = overlay.set_size(tauri::PhysicalSize::new(w_phys as u32, h_phys as u32));
        let _ = overlay.set_position(tauri::PhysicalPosition::new(x, y));
    }

    #[cfg(target_os = "windows")]
    {
        use windows::Win32::UI::WindowsAndMessaging::{
            HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_SHOWWINDOW, SetWindowPos,
        };
        let overlay_clone = overlay.clone();
        let _ = app.run_on_main_thread(move || {
            if let Ok(hwnd) = overlay_clone.hwnd() {
                unsafe {
                    let win_hwnd = windows::Win32::Foundation::HWND(hwnd.0);
                    let _ = SetWindowPos(
                        win_hwnd,
                        Some(HWND_TOPMOST),
                        0,
                        0,
                        0,
                        0,
                        SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW,
                    );
                }
            } else {
                let _ = overlay_clone.show();
            }
        });
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = overlay.show();
    }
}

pub fn resize_dictation_overlay_for_streaming(app: &tauri::AppHandle, position_pref: &str) {
    if position_pref.eq_ignore_ascii_case("none") {
        return;
    }
    let Some(overlay) = app.get_webview_window("dictation-overlay") else {
        return;
    };
    let (cx, cy) = clipboard_watcher::get_cursor_pos();
    let target_mon = overlay
        .available_monitors()
        .ok()
        .and_then(|mons| {
            mons.into_iter().find(|m| {
                let p = m.position();
                let s = m.size();
                cx >= p.x && cx < p.x + s.width as i32 && cy >= p.y && cy < p.y + s.height as i32
            })
        })
        .or_else(|| overlay.primary_monitor().ok().flatten());

    if let Some(mon) = target_mon {
        let scale = mon.scale_factor();
        let text_scale = windows_text_scale_factor();
        let content_scale = scale * text_scale;
        let (logical_w, logical_h) = dictation_overlay_dimensions("streaming");
        let wa = mon.work_area();
        let w_phys = (logical_w * content_scale).round().max(1.0) as i32;
        let h_phys = (logical_h * content_scale).round().max(1.0) as i32;
        let x = wa.position.x + ((wa.size.width as i32 - w_phys) / 2).max(0);
        let margin = (18.0 * scale).round() as i32;
        let y = if position_pref.eq_ignore_ascii_case("top") {
            wa.position.y + margin
        } else {
            wa.position.y + wa.size.height as i32 - h_phys - margin
        };
        let _ = overlay.set_size(tauri::PhysicalSize::new(w_phys as u32, h_phys as u32));
        let _ = overlay.set_position(tauri::PhysicalPosition::new(x, y));
    }
}

pub fn show_dictation_notice(
    app: &tauri::AppHandle,
    level: &str,
    notice_code: &str,
    detail: Option<&str>,
    position_pref: &str,
) {
    let notice_level = if level.eq_ignore_ascii_case("warning") {
        speech::notices::DictationNoticeLevel::Warning
    } else {
        speech::notices::DictationNoticeLevel::Error
    };
    let notice_source = if notice_code.starts_with("file_") {
        speech::notices::DictationNoticeSource::File
    } else if notice_code.starts_with("model_") || notice_code == "no_model_selected" {
        speech::notices::DictationNoticeSource::Model
    } else {
        speech::notices::DictationNoticeSource::Dictation
    };
    speech::notices::raise(
        app,
        speech::notices::DictationNotice::new(
            notice_code,
            notice_level,
            notice_source,
            detail.map(str::to_string),
        ),
    );
    if position_pref.eq_ignore_ascii_case("none") {
        return;
    }
    show_dictation_overlay_window_with_notice(app, level, detail, Some(notice_code), position_pref);
    let my_gen = DICTATION_OVERLAY_GEN.load(std::sync::atomic::Ordering::SeqCst);
    let app_clone = app.clone();
    std::thread::Builder::new()
        .name("dictation-notice-hide".into())
        .spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(
                DICTATION_NOTICE_AUTO_HIDE_MS,
            ));
            if DICTATION_OVERLAY_GEN.load(std::sync::atomic::Ordering::SeqCst) == my_gen {
                hide_dictation_overlay_window(&app_clone);
            }
        })
        .ok();
}

pub fn hide_dictation_overlay_window(app: &tauri::AppHandle) {
    DICTATION_OVERLAY_GEN.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
    let _ = app.emit(
        "dictation-overlay-state",
        DictationOverlayStateEvent {
            phase: "idle".to_string(),
            label: None,
            notice_code: None,
        },
    );
    if let Some(overlay) = app.get_webview_window("dictation-overlay") {
        let _ = overlay.hide();
    }
}

pub fn cleanup_before_exit(app: &tauri::AppHandle) {
    static CLEANED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    if CLEANED.swap(true, std::sync::atomic::Ordering::AcqRel) {
        return;
    }

    if let Some(watcher) = app.try_state::<Arc<clipboard_watcher::ClipboardWatcher>>() {
        watcher.stop();
    }
    if let Some(audio_mgr) = app.try_state::<Arc<speech::audio_capture::NativeAudioManager>>() {
        audio_mgr.cancel_recording();
        audio_mgr.close_idle_stream();
    }
    if let Some(hk_mgr) = app.try_state::<Arc<speech::hotkey_coordinator::DictationHotkeyManager>>()
    {
        hk_mgr.shutdown();
    }
    speech::transcribe_worker::get_transcribe_supervisor().unload();

    if let Some(ac_state) = app.try_state::<audiocpp::AudioCppState>()
        && let Ok(mut ac) = ac_state.lock()
    {
        ac.stop();
    }

    let mgr = plugins::get_native_plugin_manager();
    if let Some(engine) = mgr.create_speech("chrome_speech") {
        let _ = engine.transcribe(
            abi_stable::std_types::RSlice::from_slice(&[]),
            abi_stable::std_types::RStr::from("__CMD__"),
            abi_stable::std_types::RStr::from("terminate"),
        );
    }

    if let Some(window) = app.get_webview_window("main") {
        let is_minimized = window.is_minimized().unwrap_or(false);
        let is_maximized = window.is_maximized().unwrap_or(false);
        if !is_minimized
            && let (Ok(pos), Ok(size)) = (window.outer_position(), window.outer_size())
            && let Some(settings_manager) = app.try_state::<Arc<SettingsManager>>()
        {
            let dir = settings_manager.app_data_dir();
            let (save_x, save_y, save_w, save_h) = if is_maximized {
                if let Some(prev) = config::load_window_state(&dir) {
                    (prev.x, prev.y, prev.width, prev.height)
                } else {
                    (pos.x, pos.y, size.width, size.height)
                }
            } else {
                (pos.x, pos.y, size.width, size.height)
            };

            if save_w >= 600 && save_h >= 400 {
                let _ = config::save_window_state(
                    &dir,
                    &config::WindowState {
                        x: save_x,
                        y: save_y,
                        width: save_w,
                        height: save_h,
                        is_maximized,
                    },
                );
            }
        }
    }
}

fn parse_log_level(raw: &str) -> log::LevelFilter {
    match raw.trim().to_ascii_lowercase().as_str() {
        "trace" => log::LevelFilter::Trace,
        "debug" => log::LevelFilter::Debug,
        "warn" => log::LevelFilter::Warn,
        "error" => log::LevelFilter::Error,
        "off" => log::LevelFilter::Off,
        _ => log::LevelFilter::Info,
    }
}

/// Stores a remote CLI dictation toggle received on a cold start so the frontend
/// can drain it as soon as `useOcrVoiceCapture` subscribes to `dictation-hotkey-action`.
#[derive(Default)]
pub struct PendingDictationAction(
    pub std::sync::Mutex<Option<speech::hotkey_coordinator::DictationHotkeyActionEvent>>,
);

fn build_cli_toggle_event(
    trigger_mode: &str,
    force_llm_post_process: bool,
) -> speech::hotkey_coordinator::DictationHotkeyActionEvent {
    speech::hotkey_coordinator::DictationHotkeyActionEvent {
        action: if trigger_mode == "vad" {
            "toggle_vad".to_string()
        } else {
            "toggle".to_string()
        },
        mode: trigger_mode.to_string(),
        source: "cli".to_string(),
        force_llm_post_process,
    }
}

fn dispatch_remote_cli_command(app: &tauri::AppHandle, cmd: cli::RemoteCliCommand) {
    match cmd {
        cli::RemoteCliCommand::Cancel => {
            if let Some(audio_mgr) =
                app.try_state::<Arc<speech::audio_capture::NativeAudioManager>>()
            {
                audio_mgr.cancel_recording();
            }
            speech::transcribe_worker::get_transcribe_supervisor().cancel();
            let _ = app.emit(
                "dictation-hotkey-action",
                speech::hotkey_coordinator::DictationHotkeyActionEvent {
                    action: "cancel".to_string(),
                    mode: "cli".to_string(),
                    source: "cli".to_string(),
                    force_llm_post_process: false,
                },
            );
            tray::set_tray_phase(app, tray::TrayPhase::Idle);
            hide_dictation_overlay_window(app);
        }
        cli::RemoteCliCommand::ToggleTranscription | cli::RemoteCliCommand::TogglePostProcess => {
            let trigger_mode = app
                .try_state::<Arc<SettingsManager>>()
                .map(|sm| sm.get().speech.speech_trigger_mode)
                .unwrap_or_else(|| "push_to_talk".to_string());
            let force_llm = matches!(cmd, cli::RemoteCliCommand::TogglePostProcess);
            let _ = app.emit(
                "dictation-hotkey-action",
                build_cli_toggle_event(&trigger_mode, force_llm),
            );
        }
    }
}

pub fn should_disable_vulkan_implicit_layers(
    existing_vk_disable: Option<&std::ffi::OsStr>,
    keep_flag: Option<&str>,
) -> bool {
    if existing_vk_disable.is_some() {
        return false;
    }
    !keep_flag.is_some_and(|raw| {
        matches!(
            raw.trim().to_ascii_lowercase().as_str(),
            "1" | "true" | "yes" | "on"
        )
    })
}

fn default_log_level() -> log::LevelFilter {
    std::env::var("VISIGLOT_LOG")
        .or_else(|_| std::env::var("RUST_LOG"))
        .map(|v| parse_log_level(&v))
        .unwrap_or(log::LevelFilter::Info)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let raw_args: Vec<String> = std::env::args().collect();
    if raw_args
        .iter()
        .any(|a| a == speech::transcribe_worker::WORKER_FLAG)
    {
        std::process::exit(speech::transcribe_worker::run_worker_stdio_loop());
    }

    // Detect portable mode before resolving app data dir or running headless CLI commands.
    portable::init();

    if cli::is_headless_request(&raw_args) {
        std::process::exit(cli::run_headless_from_args(&raw_args));
    }

    let startup_remote_cmd = cli::parse_remote_control_command(&raw_args);

    #[cfg(target_os = "windows")]
    unsafe {
        let merged = merge_webview2_browser_args(
            std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS")
                .ok()
                .as_deref(),
        );
        std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", merged);
    }

    let mut builder = tauri::Builder::default();
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if let Some(cmd) = cli::parse_remote_control_command(&args) {
                dispatch_remote_cli_command(app, cmd);
                return;
            }
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }));
    }

    builder
        .plugin(
            tauri_plugin_log::Builder::default()
                .level(default_log_level())
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state() == ShortcutState::Pressed
                        && let Some(settings_manager) = app.try_state::<Arc<SettingsManager>>() {
                            let s = settings_manager.get();
                            if let Ok(sel_sc) = s.ui.selection_hotkey.parse::<Shortcut>()
                                && shortcut == &sel_sc {
                                    let app_clone = app.clone();
                                    tauri::async_runtime::spawn(async move {
                                        clipboard_watcher::trigger_selection_translate(&app_clone).await;
                                    });
                                    return;
                                }
                            if let Ok(rep_sc) = s.ui.replace_hotkey.parse::<Shortcut>()
                                && shortcut == &rep_sc {
                                    let app_clone = app.clone();
                                    tauri::async_runtime::spawn(async move {
                                        clipboard_watcher::trigger_selection_replace(&app_clone).await;
                                    });
                                    return;
                                }
                            if let Ok(dict_sc) = s.ui.dictation_hotkey.parse::<Shortcut>()
                                && shortcut == &dict_sc {
                                    let _ = app.emit(
                                        "dictation-hotkey-action",
                                        speech::hotkey_coordinator::DictationHotkeyActionEvent {
                                            action: if s.speech.speech_trigger_mode == "vad" {
                                                "toggle_vad".to_string()
                                            } else {
                                                "toggle".to_string()
                                            },
                                            mode: s.speech.speech_trigger_mode.clone(),
                                            source: "global_shortcut".to_string(),
                                            force_llm_post_process: false,
                                        },
                                    );
                                    let _ = app.emit("trigger-dictation-toggle", ());
                                    return;
                                }
                            if !s.ui.dictation_post_process_hotkey.trim().is_empty()
                                && let Ok(pp_sc) = s.ui.dictation_post_process_hotkey.parse::<Shortcut>()
                                && shortcut == &pp_sc {
                                    let _ = app.emit(
                                        "dictation-hotkey-action",
                                        speech::hotkey_coordinator::DictationHotkeyActionEvent {
                                            action: if s.speech.speech_trigger_mode == "vad" {
                                                "toggle_vad".to_string()
                                            } else {
                                                "toggle".to_string()
                                            },
                                            mode: s.speech.speech_trigger_mode.clone(),
                                            source: "global_shortcut".to_string(),
                                            force_llm_post_process: true,
                                        },
                                    );
                                    return;
                                }
                            if let Ok(glob_sc) = s.ui.global_hotkey.parse::<Shortcut>()
                                && shortcut == &glob_sc {
                                    let _ = app.emit("trigger-global-capture", ());
                                    return;
                                }
                            if !s.ui.repaste_last_hotkey.trim().is_empty()
                                && let Ok(repaste_sc) = s.ui.repaste_last_hotkey.parse::<Shortcut>()
                                && shortcut == &repaste_sc
                            {
                                let app_clone = app.clone();
                                tauri::async_runtime::spawn(async move {
                                    let _ = commands::speech_commands::repaste_last_transcript_impl(&app_clone).await;
                                });
                            }
                        }
                })
                .build(),
        )
        .setup(move |app| {
            let t_setup = std::time::Instant::now();
            log::debug!("[Startup::Setup] Entered setup handler (+0ms)");

            let default_app_data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("visiglot"));
            let app_data_dir = portable::resolve_app_data_dir(default_app_data_dir);
            log::debug!(
                "[Startup::Setup] App data dir resolved (portable={}, +{:?}): {:?}",
                portable::is_portable(),
                t_setup.elapsed(),
                app_data_dir
            );

            let settings_manager = Arc::new(SettingsManager::new(app_data_dir.clone()));
            app.manage(settings_manager.clone());
            log::debug!("[Startup::Setup] SettingsManager initialized (+{:?})", t_setup.elapsed());

            let recordings_manager =
                Arc::new(speech::recordings_history::SpeechRecordingsManager::new(&app_data_dir));
            app.manage(recordings_manager);
            app.manage(Arc::new(speech::transcription_jobs::SpeechJobQueue::new()));
            app.manage(speech::notices::DictationNoticeStore::default());

            let pending_action = PendingDictationAction::default();
            if let Some(cmd @ (cli::RemoteCliCommand::ToggleTranscription
            | cli::RemoteCliCommand::TogglePostProcess)) = startup_remote_cmd
            {
                let mode = settings_manager.get().speech.speech_trigger_mode;
                let force_llm = matches!(cmd, cli::RemoteCliCommand::TogglePostProcess);
                if let Ok(mut slot) = pending_action.0.lock() {
                    *slot = Some(build_cli_toggle_event(&mode, force_llm));
                }
            }
            app.manage(pending_action);

            let launched_minimized = std::env::args().any(|a| a == "--minimized");

            // Restore saved window state (position, size, maximized)
            if let Some(window) = app.get_webview_window("main") {
                log::debug!("[Startup::Setup] Main window handle obtained (+{:?})", t_setup.elapsed());
                if let Some(icon) = app.default_window_icon() {
                    let _ = window.set_icon(icon.clone());
                }
                let mut restored_pos = false;
                if let Some(state) = config::load_window_state(&app_data_dir) {
                    if state.width >= 600 && state.height >= 400 {
                        let _ = window.set_size(tauri::PhysicalSize::new(state.width, state.height));
                    }
                    if let Ok(monitors) = window.available_monitors() {
                        let is_on_screen = monitors.iter().any(|m| {
                            let pos = m.position();
                            let size = m.size();
                            state.x >= pos.x - 20
                                && state.x < pos.x + size.width as i32 - 100
                                && state.y >= pos.y - 20
                                && state.y < pos.y + size.height as i32 - 100
                        });
                        if is_on_screen {
                            let _ = window.set_position(tauri::PhysicalPosition::new(state.x, state.y));
                            restored_pos = true;
                        }
                    }
                    if state.is_maximized || settings_manager.get().ui.default_full_window {
                        let _ = window.maximize();
                    }
                } else if settings_manager.get().ui.default_full_window {
                    let _ = window.maximize();
                }
                if !restored_pos {
                    let _ = window.center();
                }

                // Apply initial window titlebar theme color matching sidebar
                let ui_settings = settings_manager.get().ui;
                #[cfg(target_os = "windows")]
                {
                    let is_dark = ui_settings.theme != "light";
                    let initial_topbar_bg = match ui_settings.theme_preset.as_str() {
                        "chatgpt" => if is_dark { "#2d2d2d" } else { "#f9f9f9" },
                        "oled" => if is_dark { "#161616" } else { "#f8f8f8" },
                        "paper" => "#f8f7f2",
                        "midnight" => if is_dark { "#182238" } else { "#f4f7fb" },
                        "nord" => if is_dark { "#313847" } else { "#f4f7fb" },
                        _ => if is_dark { "#2c2c2a" } else { "#f8f7f2" },
                    };
                    let initial_fg = if is_dark { "#faf9f5" } else { "#1f1e1b" };
                    if let Ok(hwnd) = window.hwnd() {
                        let _ = commands::apply_native_window_theme_hwnd(
                            hwnd.0 as isize,
                            initial_topbar_bg,
                            Some(initial_fg),
                            Some(is_dark),
                        );
                    }
                    harden_webview2_window(&window, true, false);
                }

                // Reveal window only after size, position, maximization, and theme are configured.
                // Never start hidden when the tray icon is disabled, or the app becomes unreachable.
                let show_tray = settings_manager.get().speech.show_tray_icon;
                if !should_start_minimized(launched_minimized, ui_settings.start_minimized, show_tray) {
                    let _ = window.show();
                    let _ = window.set_focus();
                }

                log::debug!("[Startup::Setup] Main window geometry restored (+{:?})", t_setup.elapsed());
            }

            let settings = settings_manager.get();
            autostart::apply_autostart(settings.ui.autostart_enabled, settings.ui.start_minimized);
            if let Err(e) = tray::init_tray(app.handle()) {
                log::warn!("[Tray] Initialization failed: {e}");
            }

            // Initialize native HuggingFace downloader & audio.cpp GGUF server states with writable app_data_dir
            let custom_models = (!settings.global_models_dir.trim().is_empty())
                .then(|| std::path::PathBuf::from(settings.global_models_dir.trim()));
            let extra_models: Vec<std::path::PathBuf> = settings
                .extra_models_dirs
                .iter()
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .map(std::path::PathBuf::from)
                .collect();
            app.manage(runtime_models::new_hf_download_state());
            {
                let cleanup_dir = app_data_dir.join("models");
                let _ = std::thread::Builder::new()
                    .name("partial-cleanup".into())
                    .spawn(move || {
                        let removed =
                            runtime_models::native_hf_downloader::cleanup_stale_partial_files(
                                &cleanup_dir,
                                std::time::Duration::from_secs(24 * 3600),
                            );
                        if removed > 0 {
                            log::info!("[Startup] Removed {removed} stale partial download file(s)");
                        }
                    });
            }
            let audiocpp_state = audiocpp::new_state();
            if let Ok(mut ac) = audiocpp_state.lock() {
                let hf_cache = (!settings.huggingface_cache_dir.trim().is_empty())
                    .then(|| std::path::PathBuf::from(settings.huggingface_cache_dir.trim()));
                ac.set_paths(Some(app_data_dir.clone()), custom_models);
                ac.set_extra_models_dirs(extra_models);
                ac.set_hf_cache_dir(hf_cache);
                ac.set_server_limits(
                    settings.tts.audiocpp_max_loaded_models,
                    settings.tts.audiocpp_idle_unload_sec,
                );
                let telemetry_app = app.handle().clone();
                ac.telemetry().set_listener(Arc::new(move |update| {
                    let _ = telemetry_app.emit(
                        "audiocpp-model-status",
                        serde_json::json!({
                            "phase": update.phase,
                            "model": update.model,
                            "progress": update.progress,
                            "modelLoaded": update.model_loaded,
                            "message": update.message,
                            "detail": update.detail,
                        }),
                    );
                    if let Some(ctx) = update.context {
                        match ctx.target {
                            audiocpp::AudioCppTarget::Audiobook {
                                project_id,
                                chapter_id,
                                segment_id,
                            } => {
                                let _ = telemetry_app.emit(
                                    "audiobook-generation-phase",
                                    audiobooks::models::AudiobookGenerationPhaseEvent {
                                        project_id,
                                        chapter_id,
                                        segment_id,
                                        phase: update.phase,
                                        model: ctx.model,
                                        voice: ctx.voice,
                                        backend: ctx.backend,
                                        message: update.message,
                                        progress: update.progress,
                                        model_loaded: update.model_loaded,
                                        detail: update.detail,
                                        chunk_index: None,
                                        chunk_total: None,
                                    },
                                );
                            }
                            audiocpp::AudioCppTarget::Dubbing { row } => {
                                let _ = telemetry_app.emit(
                                    "tts-generation-phase",
                                    subtitles::models::TtsGenerationPhaseEvent {
                                        phase: update.phase,
                                        model: ctx.model,
                                        voice: ctx.voice,
                                        backend: ctx.backend,
                                        row: Some(row),
                                        message: update.message,
                                        progress: update.progress,
                                        vram_info: None,
                                        model_loaded: update.model_loaded,
                                        detail: update.detail,
                                    },
                                );
                            }
                        }
                    }
                }));
            }
            app.manage(audiocpp_state);
            let audiocpp_setup_state = audiocpp::new_setup_state();
            if let Ok(mut setup) = audiocpp_setup_state.lock() {
                setup.set_app_data_dir(app_data_dir.clone());
            }
            app.manage(audiocpp_setup_state);
            app.manage(audiobooks::export::AudiobookExportCancel::default());
            app.manage(voice_training::new_state());
            app.manage(Arc::new(mcp_bridge::LiveMcpBridgeManager::new()));

            // Initialize native audio capture & handy-keys dictation hotkey coordinator BEFORE shortcut registration
            let native_audio_manager = Arc::new(speech::audio_capture::NativeAudioManager::new());
            native_audio_manager.sync_from_settings(app.handle(), &settings.speech);
            app.manage(native_audio_manager);
            let dictation_hotkey_manager = Arc::new(
                speech::hotkey_coordinator::DictationHotkeyManager::new(
                    app.handle().clone(),
                    &settings.speech,
                ),
            );
            app.manage(dictation_hotkey_manager);

            update_global_shortcuts(app.handle(), &settings);
            log::debug!("[Startup::Setup] Shortcuts configured (+{:?})", t_setup.elapsed());

            // Start background Clipboard Watcher
            let clipboard_watcher = Arc::new(clipboard_watcher::ClipboardWatcher::new());
            clipboard_watcher.start(app.handle().clone(), settings_manager.clone());
            app.manage(clipboard_watcher);
            log::debug!("[Startup::Setup] ClipboardWatcher started (+{:?})", t_setup.elapsed());

            // Initialize Game Text Hooker Service
            let hooker_service = Arc::new(commands::hooker_commands::TextHookerService::new());
            app.manage(hooker_service);

            // Initialize stateful ROI pixel-change watch engine (fast pre-OCR change detection)
            let roi_watch_engine = std::sync::Mutex::new(screen::RoiChangeWatchEngine::new(
                screen::RoiWatchConfig::default(),
            ));
            app.manage(roi_watch_engine);

            // Pre-warm overlay windows in background so WebView2 and event listeners are fully ready
            let _ = get_or_create_game_hud(app.handle());
            let _ = get_or_create_quick_popup(app.handle());
            let _ = get_or_create_dictation_overlay(app.handle());

            // Background idle watchdog: unloads local GGUF STT worker cleanly after configured idle timeout
            {
                let app_wd = app.handle().clone();
                let settings_wd = settings_manager.clone();
                std::thread::Builder::new()
                    .name("local-asr-idle-watchdog".into())
                    .spawn(move || loop {
                        std::thread::sleep(std::time::Duration::from_secs(15));
                        let timeout_secs = settings_wd.get().speech.model_unload_timeout_secs;
                        if timeout_secs == 0 {
                            continue;
                        }
                        let active_audio = app_wd
                            .try_state::<Arc<speech::audio_capture::NativeAudioManager>>()
                            .is_some_and(|m| m.is_recording() || m.is_continuous_active());
                        if !active_audio {
                            speech::transcribe_worker::get_transcribe_supervisor()
                                .unload_if_idle(std::time::Duration::from_secs(timeout_secs));
                        }
                    })
                    .ok();
            }

            // Warm native plugins asynchronously and rebuild stale plugin crates off the main UI thread
            {
                let app_plugins = app.handle().clone();
                std::thread::Builder::new()
                    .name("plugin-auto-builder".into())
                    .spawn(move || {
                        let mgr = plugins::get_native_plugin_manager();
                        let initial = mgr.list_plugins();
                        let _ = app_plugins.emit("native-plugins-updated", &initial);
                        mgr.run_background_auto_build(|updated| {
                            let _ = app_plugins.emit("native-plugins-updated", updated);
                        });
                    })
                    .ok();
            }

            // Background auto-update check (Velopack delta updates on Windows; quiet 30s delay, then 2h cadence)
            updater::start_background_checker(app.handle().clone(), settings_manager.clone());

            log::info!("[Startup] Backend initialized in {:?}", t_setup.elapsed());
            Ok(())
        })
        .on_page_load(|window, payload| {
            match payload.event() {
                tauri::webview::PageLoadEvent::Started => {
                    log::debug!("[Startup::Webview] Window '{}' started page load: {:?}", window.label(), payload.url());
                }
                tauri::webview::PageLoadEvent::Finished => {
                    log::debug!("[Startup::Webview] Window '{}' finished page load: {:?}", window.label(), payload.url());
                    if window.label() == "main" {
                        let launched_minimized = std::env::args().any(|a| a == "--minimized");
                        let (start_minimized, show_tray) = window
                            .try_state::<Arc<SettingsManager>>()
                            .map(|sm| {
                                let s = sm.get();
                                (s.ui.start_minimized, s.speech.show_tray_icon)
                            })
                            .unwrap_or((false, true));
                        if !should_start_minimized(launched_minimized, start_minimized, show_tray) {
                            let _ = window.show();
                        }
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::voice_training_list_engines,
            commands::voice_training_get_env_status,
            commands::voice_training_install_env,
            commands::voice_training_probe_cuda,
            commands::voice_training_prepare_dataset,
            commands::voice_training_cancel_dataset,
            commands::voice_training_list_dataset_clips,
            commands::voice_training_delete_dataset_clip,
            commands::voice_training_update_dataset_clip,
            commands::voice_training_build_voxcpm_yaml,
            commands::voice_training_build_engine_config,
            commands::voice_training_export_merged_gguf,
            commands::voice_training_export_cloud_bundle,
            commands::voice_training_start,
            commands::voice_training_stop,
            commands::voice_training_get_status,
            commands::voice_training_score_qa,
            commands::voice_training_run_qa_sweep,
            commands::voice_training_load_showcase_manifest,
            commands::voice_training_activate_profile,
            commands::start_interactive_snipping,
            commands::probe_roi_change,
            commands::reset_roi_watch_state,
            commands::get_foreground_window_info,
            commands::ocr_last_saved_area,
            commands::ocr_image_base64,
            commands::ocr_image_structured,
            commands::ocr_image_multi,
            commands::clean_text,
            commands::get_dynamic_ocr_engines,
            commands::reload_dynamic_ocr_engines,
            commands::toggle_dynamic_ocr_engine,
            commands::check_ocr_engines_availability,
            commands::translate_text,
            commands::translate_text_multi,
            commands::hide_quick_popup,
            commands::show_game_hud,
            commands::hide_game_hud,
            commands::get_game_hud_state,
            commands::set_game_hud_position,
            commands::resize_game_hud,
            commands::set_game_hud_click_through,
            commands::get_dynamic_translators,
            commands::reload_dynamic_translators,
            commands::toggle_dynamic_translator,
            commands::get_native_plugins,
            commands::reload_native_plugins,
            commands::test_plugin_health,
            commands::open_plugins_folder,
            commands::scaffold_dynamic_extension,
            commands::install_plugin_file,
            commands::install_plugin_from_url,
            commands::export_plugin_bundle,
            commands::check_plugin_updates,
            commands::update_plugin_from_manifest,
            commands::fetch_marketplace_plugins,
            commands::load_subtitles,
            commands::check_progress,
            commands::load_progress,
            commands::save_progress,
            commands::export_subtitles,
            commands::translate_subtitle_chunk,
            commands::transcribe_audio,
            commands::paste_text_to_active_window,
            commands::list_native_audio_devices,
            commands::start_native_recording,
            commands::stop_native_recording,
            commands::cancel_native_recording,
            commands::start_native_mic_test,
            commands::stop_native_mic_test,
            commands::start_native_vad_continuous,
            commands::stop_native_vad_continuous,
            commands::list_local_asr_devices,
            commands::inspect_local_gguf_model,
            commands::notify_dictation_processing_state,
            commands::transcribe_audio_file,
            commands::show_dictation_overlay,
            commands::hide_dictation_overlay,
            commands::take_pending_dictation_action,
            commands::cancel_dictation_session,
            commands::list_speech_recordings,
            commands::search_speech_recordings,
            commands::export_speech_recordings,
            commands::toggle_speech_recording_saved,
            commands::get_speech_recording_audio,
            commands::retranscribe_speech_recording,
            commands::delete_speech_recording,
            commands::clear_speech_recordings,
            commands::get_dictation_notices,
            commands::dismiss_dictation_notice,
            commands::run_keyboard_diagnostic,
            commands::enqueue_speech_file_job,
            commands::enqueue_speech_retranscribe_job,
            commands::cancel_speech_job,
            commands::list_speech_jobs,
            commands::capture_hotkey_with_handy_keys,
            commands::play_native_sound_cue,
            commands::diarize_audio_file,
            commands::diarize_speech_recording,
            commands::detect_speech_turn,
            commands::check_app_update,
            commands::install_app_update,
            commands::get_app_update_state,
            commands::download_app_update,
            commands::restart_to_apply_update,
            commands::dismiss_app_update,
            commands::read_audio_cue_data_url,
            commands::start_chrome_speech,
            commands::stop_chrome_speech,
            commands::synthesize_speech,
            commands::check_model_status,
            commands::download_model,
            commands::open_models_folder,
            commands::list_video_subtitle_tracks,
            commands::extract_video_subtitles,
            commands::get_settings,
            commands::save_settings,
            commands::import_setting_file,
            commands::get_system_font_families,
            commands::set_window_title,
            commands::start_window_dragging,
            commands::set_window_theme_color,
            commands::open_ocr_verification_helper,
            commands::close_ocr_verification_helper,
            commands::test_llm_connection,
            commands::evaluate_llm_judge,
            commands::fetch_llm_models,
            commands::launch_web_translator,
            commands::get_web_translator_status,
            commands::test_web_translator,
            commands::get_hookable_processes,
            commands::attach_text_hook,
            commands::detach_text_hook,
            commands::get_text_hook_status,
            commands::log_client_message,
            commands::open_logs_folder,
            commands::get_system_diagnostics,
            commands::get_process_resource_metrics,
            commands::get_recent_backend_logs,
            commands::runtime_commands::runtime_model_backend_status,
            commands::runtime_commands::stop_model_backend,
            commands::runtime_commands::restart_model_backend,
            commands::runtime_commands::runtime_model_inventory,
            commands::runtime_commands::runtime_model_cache_summary,
            commands::runtime_commands::prune_runtime_model_cache,
            commands::runtime_commands::runtime_storage_overview,
            commands::runtime_commands::reveal_model_location,
            commands::runtime_commands::delete_duplicate_model_copy,
            commands::runtime_commands::migrate_model_storage,
            commands::runtime_commands::runtime_model_catalog,
            commands::runtime_commands::start_runtime_model_download,
            commands::runtime_commands::install_transcribe_runtime,
            commands::runtime_commands::runtime_model_download_status,
            commands::runtime_commands::cancel_runtime_model_download,
            commands::runtime_commands::delete_runtime_model,
            commands::runtime_commands::unload_runtime_model,
            commands::runtime_commands::load_runtime_model,
            commands::runtime_commands::audiocpp_status,
            commands::runtime_commands::start_audiocpp_setup,
            commands::runtime_commands::audiocpp_setup_status,
            commands::runtime_commands::stop_audiocpp_server,
            commands::runtime_commands::list_audiocpp_models,
            commands::runtime_commands::download_drama3_gguf,
            commands::runtime_commands::check_ffmpeg,
            commands::runtime_commands::list_cuda_gpus,
            commands::runtime_commands::verify_audio_with_whisper,
            commands::runtime_commands::align_audio,
            commands::list_gemini_tts_models,
            commands::generate_dubbing_audio,
            commands::postprocess_generated_dub_audio,
            commands::generate_dubbing_audio_batch,
            commands::split_dub_batch_audio_source,
            commands::split_dub_batch_audio_by_timestamps,
            commands::export_dubbed_audio,
            commands::probe_media_streams,
            commands::detect_media_boundaries,
            commands::export_dubbed_video,
            commands::fit_dub_row_audio_to_slot,
            commands::cleanup_orphaned_dub_audio,
            commands::save_dubbing_project,
            commands::load_dubbing_project,
            commands::dubbing_project_asset_report,
            commands::export_dubbing_package,
            commands::import_dubbing_package,
            commands::read_dubbing_audio_data_url,
            commands::save_dubbing_autosave,
            commands::load_dubbing_autosave,
            commands::clear_dubbing_autosave,
            commands::enhance_audio_with_mossformer2,
            commands::separate_speakers_with_mossformer2,
            commands::separate_media_stems_audiocpp,
            commands::enhance_audio_with_overtone,
            commands::compute_speaker_similarity_audiocpp,
            commands::get_audiocpp_version,
            commands::get_audio_spectrum_frames,
            commands::restart_audiocpp_server,
            commands::unload_local_llm,
            commands::get_local_llm_router_status,
            commands::control_local_llm_router,
            commands::get_live_mcp_bridge_status,
            commands::start_live_mcp_bridge,
            commands::stop_live_mcp_bridge,
            commands::extract_surround_center_channel,
            commands::export_dubbing_audacity_zip,
            commands::get_audio_waveform_peaks,
            commands::list_audiobook_projects,
            commands::load_audiobook_project,
            commands::save_audiobook_project,
            commands::delete_audiobook_project,
            commands::import_audiobook_source,
            commands::parse_audiobook_text,
            commands::save_audiobook_project_file,
            commands::load_audiobook_project_file,
            commands::import_audiobook_cover,
            commands::read_audiobook_cover_data_url,
            commands::generate_audiobook_segment_audio,
            commands::generate_audiobook_audio_asset,
            commands::reanalyze_audiobook_segment_audio,
            commands::export_audiobook,
            commands::cancel_audiobook_export,
            commands::cleanup_audiobook_cache,
            commands::preview_audiobook_speech_text,
            commands::list_audiobook_series,
            commands::save_audiobook_series,
            commands::delete_audiobook_series,
        ])
        .on_window_event(|window, event| {
            match event {
                tauri::WindowEvent::Focused(f) => {
                    log::debug!("[Startup::Window] Window '{}' focused: {}", window.label(), f);
                }
                tauri::WindowEvent::CloseRequested { api, .. }
                    if window.label() == "main" => {
                        let (minimize_pref, show_tray) = window
                            .try_state::<Arc<SettingsManager>>()
                            .map(|sm| {
                                let s = sm.get();
                                (s.ui.minimize_to_tray, s.speech.show_tray_icon)
                            })
                            .unwrap_or((false, true));
                        if should_minimize_to_tray(tray::is_exiting(), minimize_pref, show_tray) {
                            log::debug!("[Startup::Window] Main window minimize-to-tray triggered; hiding instead of exiting.");
                            api.prevent_close();
                            let _ = window.hide();
                        } else {
                            log::debug!("[Startup::Window] Window 'main' closing cleanly.");
                            cleanup_before_exit(window.app_handle());
                            window.app_handle().exit(0);
                        }
                    }
                tauri::WindowEvent::Destroyed => {
                    log::debug!("[Startup::Window] Window '{}' destroyed", window.label());
                    if window.label() == "main" {
                        cleanup_before_exit(window.app_handle());
                        window.app_handle().exit(0);
                    }
                }
                _ => {}
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

pub fn update_global_shortcuts(app: &tauri::AppHandle, settings: &config::AppSettings) {
    let global_shortcut = app.global_shortcut();
    let _ = global_shortcut.unregister_all();

    // Register screen capture hotkey (e.g. "Control+Alt+Q")
    if let Ok(shortcut) = settings.ui.global_hotkey.parse::<Shortcut>() {
        if let Err(e) = global_shortcut.register(shortcut) {
            log::warn!(
                "[Shortcut] Failed to register global shortcut '{}': {}",
                settings.ui.global_hotkey,
                e
            );
        } else {
            log::debug!(
                "[Shortcut] Registered global shortcut: {}",
                settings.ui.global_hotkey
            );
        }
    } else if let Ok(fallback) = "Control+Alt+Q".parse::<Shortcut>() {
        let _ = global_shortcut.register(fallback);
    }

    // Register selection translate hotkey (e.g. "Control+Alt+T")
    if let Ok(sel_shortcut) = settings.ui.selection_hotkey.parse::<Shortcut>() {
        if let Err(e) = global_shortcut.register(sel_shortcut) {
            log::warn!(
                "[Shortcut] Failed to register selection shortcut '{}': {}",
                settings.ui.selection_hotkey,
                e
            );
        } else {
            log::debug!(
                "[Shortcut] Registered selection translate shortcut: {}",
                settings.ui.selection_hotkey
            );
        }
    } else if let Ok(fallback) = "Control+Alt+T".parse::<Shortcut>() {
        let _ = global_shortcut.register(fallback);
    }

    // Register selection translate & replace hotkey (e.g. "Control+Alt+R")
    if let Ok(rep_shortcut) = settings.ui.replace_hotkey.parse::<Shortcut>() {
        if let Err(e) = global_shortcut.register(rep_shortcut) {
            log::warn!(
                "[Shortcut] Failed to register replace shortcut '{}': {}",
                settings.ui.replace_hotkey,
                e
            );
        } else {
            log::debug!(
                "[Shortcut] Registered selection replace shortcut: {}",
                settings.ui.replace_hotkey
            );
        }
    } else if let Ok(fallback) = "Control+Alt+R".parse::<Shortcut>() {
        let _ = global_shortcut.register(fallback);
    }

    // Register global dictation hotkeys (primary & optional LLM post-process) via handy-keys
    // (real Pressed/Released PTT); fall back to tauri-plugin-global-shortcut independently.
    let hk_sync = app
        .try_state::<Arc<speech::hotkey_coordinator::DictationHotkeyManager>>()
        .map(|mgr| mgr.update_from_settings(settings))
        .unwrap_or_default();

    if !hk_sync.primary_ok {
        if let Ok(dict_shortcut) = settings.ui.dictation_hotkey.parse::<Shortcut>() {
            if let Err(e) = global_shortcut.register(dict_shortcut) {
                log::warn!(
                    "[Shortcut] Failed to register fallback dictation shortcut '{}': {}",
                    settings.ui.dictation_hotkey,
                    e
                );
            } else {
                log::debug!(
                    "[Shortcut] Registered fallback dictation shortcut: {}",
                    settings.ui.dictation_hotkey
                );
            }
        } else if let Ok(fallback) = "Control+Alt+D".parse::<Shortcut>() {
            let _ = global_shortcut.register(fallback);
        }
    }

    if !hk_sync.post_process_ok
        && !settings.ui.dictation_post_process_hotkey.trim().is_empty()
        && settings.ui.dictation_post_process_hotkey.trim() != settings.ui.dictation_hotkey.trim()
        && let Ok(pp_shortcut) = settings
            .ui
            .dictation_post_process_hotkey
            .parse::<Shortcut>()
    {
        if let Err(e) = global_shortcut.register(pp_shortcut) {
            log::warn!(
                "[Shortcut] Failed to register fallback LLM post-process dictation shortcut '{}': {}",
                settings.ui.dictation_post_process_hotkey,
                e
            );
        } else {
            log::debug!(
                "[Shortcut] Registered fallback LLM post-process dictation shortcut: {}",
                settings.ui.dictation_post_process_hotkey
            );
        }
    }

    // Optional global hotkey to re-paste the last speech transcript into the active window
    if !settings.ui.repaste_last_hotkey.trim().is_empty()
        && let Ok(repaste_sc) = settings.ui.repaste_last_hotkey.parse::<Shortcut>()
    {
        if let Err(e) = global_shortcut.register(repaste_sc) {
            log::warn!(
                "[Shortcut] Failed to register repaste shortcut '{}': {}",
                settings.ui.repaste_last_hotkey,
                e
            );
        } else {
            log::debug!(
                "[Shortcut] Registered repaste last transcript shortcut: {}",
                settings.ui.repaste_last_hotkey
            );
        }
    }
}

#[cfg(test)]
mod shortcut_tests {
    use super::*;

    #[test]
    fn test_shortcut_parsing() {
        assert!("Control+Alt+Q".parse::<Shortcut>().is_ok());
        assert!("Ctrl+Alt+Q".parse::<Shortcut>().is_ok());
        assert!("Control+Shift+T".parse::<Shortcut>().is_ok());
        assert!("Alt+F2".parse::<Shortcut>().is_ok());
        assert!("F9".parse::<Shortcut>().is_ok());
        assert!("Control+Alt+1".parse::<Shortcut>().is_ok());
        assert!("Super+Alt+D".parse::<Shortcut>().is_ok());
        assert!("Control+Space".parse::<Shortcut>().is_ok());
        assert!("Control+Alt+Enter".parse::<Shortcut>().is_ok());
        assert!("Control+Alt+Tab".parse::<Shortcut>().is_ok());
        assert!("Control+Alt+ArrowUp".parse::<Shortcut>().is_ok());
        assert!("Control+Alt+Up".parse::<Shortcut>().is_ok());
        assert!("Control+Alt+Delete".parse::<Shortcut>().is_ok());
        assert!("Control+Alt+Numpad1".parse::<Shortcut>().is_ok());
        assert!("Control+Alt+Minus".parse::<Shortcut>().is_ok());
        assert!("Control+Alt+Equal".parse::<Shortcut>().is_ok());
        assert!("Control+Alt+Home".parse::<Shortcut>().is_ok());
        assert!("Control+Alt+PageUp".parse::<Shortcut>().is_ok());
    }

    #[test]
    fn parse_log_level_handles_known_values_and_defaults_to_info() {
        assert_eq!(parse_log_level("debug"), log::LevelFilter::Debug);
        assert_eq!(parse_log_level(" TRACE "), log::LevelFilter::Trace);
        assert_eq!(parse_log_level("warn"), log::LevelFilter::Warn);
        assert_eq!(parse_log_level("error"), log::LevelFilter::Error);
        assert_eq!(parse_log_level("off"), log::LevelFilter::Off);
        assert_eq!(parse_log_level(""), log::LevelFilter::Info);
        assert_eq!(parse_log_level("unknown"), log::LevelFilter::Info);
    }

    #[test]
    fn vulkan_implicit_layer_policy_preserves_overrides_and_opt_out() {
        use std::ffi::OsStr;
        assert!(should_disable_vulkan_implicit_layers(None, None));
        assert!(should_disable_vulkan_implicit_layers(None, Some("0")));
        assert!(should_disable_vulkan_implicit_layers(None, Some("false")));
        assert!(!should_disable_vulkan_implicit_layers(None, Some("1")));
        assert!(!should_disable_vulkan_implicit_layers(None, Some(" TRUE ")));
        assert!(!should_disable_vulkan_implicit_layers(None, Some("yes")));
        assert!(!should_disable_vulkan_implicit_layers(None, Some("on")));
        assert!(!should_disable_vulkan_implicit_layers(
            Some(OsStr::new("VK_LAYER_KHRONOS_validation")),
            None
        ));
    }

    #[test]
    fn tray_visibility_guards_prevent_invisible_unreachable_window() {
        assert!(should_start_minimized(true, false, true));
        assert!(should_start_minimized(false, true, true));
        assert!(!should_start_minimized(true, true, false));
        assert!(!should_start_minimized(false, false, true));

        assert!(should_minimize_to_tray(false, true, true));
        assert!(!should_minimize_to_tray(false, true, false));
        assert!(!should_minimize_to_tray(true, true, true));
        assert!(!should_minimize_to_tray(false, false, true));
    }

    #[test]
    fn merge_webview2_browser_args_preserves_existing_flags() {
        let merged_empty = merge_webview2_browser_args(None);
        assert_eq!(merged_empty, WEBVIEW2_FAST_ARGS);

        let merged_wd = merge_webview2_browser_args(Some(
            "--remote-debugging-port=9222 --proxy-server=http://127.0.0.1:8080",
        ));
        assert!(merged_wd.contains("--remote-debugging-port=9222"));
        assert!(merged_wd.contains("--proxy-server=http://127.0.0.1:8080"));
        assert!(!merged_wd.contains("--proxy-server=direct://"));
        assert!(merged_wd.contains("--disable-background-networking"));
    }

    #[test]
    fn tauri_conf_contains_valid_updater_plugin_config() {
        let raw = include_str!("../tauri.conf.json");
        let parsed: serde_json::Value =
            serde_json::from_str(raw).expect("tauri.conf.json must be valid JSON");
        let updater = parsed
            .get("plugins")
            .and_then(|p| p.get("updater"))
            .expect("plugins.updater must be present to prevent tauri-plugin-updater init panic");
        assert!(
            updater.get("pubkey").and_then(|v| v.as_str()).is_some(),
            "plugins.updater.pubkey must be a string"
        );
        assert!(
            updater
                .get("endpoints")
                .and_then(|v| v.as_array())
                .is_some(),
            "plugins.updater.endpoints must be an array"
        );
    }

    #[test]
    fn dictation_overlay_expands_for_streaming_phase() {
        assert_eq!(
            dictation_overlay_dimensions("recording"),
            (DICTATION_OVERLAY_WIDTH, DICTATION_OVERLAY_HEIGHT)
        );
        assert_eq!(
            dictation_overlay_dimensions("streaming"),
            (
                DICTATION_OVERLAY_STREAM_WIDTH,
                DICTATION_OVERLAY_STREAM_HEIGHT
            )
        );
        let scale = windows_text_scale_factor();
        assert!((1.0..=2.25).contains(&scale));
    }
}
