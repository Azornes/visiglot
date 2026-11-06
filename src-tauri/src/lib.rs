pub mod clipboard_watcher;
pub mod commands;
pub mod config;
pub mod ocr;
pub mod plugins;
pub mod screen;
pub mod speech;
pub mod subtitles;
pub mod translation;

use config::SettingsManager;
use std::sync::Arc;
use tauri::{Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_log::Builder::default().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        if let Some(settings_manager) = app.try_state::<Arc<SettingsManager>>() {
                            let s = settings_manager.get();
                            if let Ok(sel_sc) = s.ui.selection_hotkey.parse::<Shortcut>() {
                                if shortcut == &sel_sc {
                                    let app_clone = app.clone();
                                    tauri::async_runtime::spawn(async move {
                                        clipboard_watcher::trigger_selection_translate(&app_clone).await;
                                    });
                                    return;
                                }
                            }
                            if let Ok(rep_sc) = s.ui.replace_hotkey.parse::<Shortcut>() {
                                if shortcut == &rep_sc {
                                    let app_clone = app.clone();
                                    tauri::async_runtime::spawn(async move {
                                        clipboard_watcher::trigger_selection_replace(&app_clone).await;
                                    });
                                    return;
                                }
                            }
                            if let Ok(dict_sc) = s.ui.dictation_hotkey.parse::<Shortcut>() {
                                if shortcut == &dict_sc {
                                    let _ = app.emit("trigger-dictation-toggle", ());
                                    return;
                                }
                            }
                        }
                        let _ = app.emit("trigger-global-capture", ());
                    }
                })
                .build(),
        )
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("ocr_subtitle_translator"));
            let settings_manager = Arc::new(SettingsManager::new(app_data_dir.clone()));
            app.manage(settings_manager.clone());

            let chrome_path_cfg = {
                let s = settings_manager.get();
                s.translation.grok_chrome_path.clone()
            };
            let chrome_service = speech::ChromeSpeechService::new(
                app.handle().clone(),
                app_data_dir.clone(),
                if chrome_path_cfg.trim().is_empty() { None } else { Some(&chrome_path_cfg) },
            );
            app.manage(chrome_service);

            // Restore saved window state (position, size, maximized)
            if let Some(window) = app.get_webview_window("main") {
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
                        }
                    }
                    if state.is_maximized {
                        let _ = window.maximize();
                    }
                }
            }

            #[cfg(target_os = "windows")]
            {
                if let Some(hud) = app.get_webview_window("game-hud") {
                    let _ = hud.set_background_color(Some(tauri::window::Color(0, 0, 0, 0)));
                    let _ = window_vibrancy::clear_acrylic(&hud);
                    let _ = window_vibrancy::apply_blur(&hud, Some((16, 20, 28, 80)));
                }
            }

            let (hotkey_str, selection_hotkey_str, replace_hotkey_str, dictation_hotkey_str) = {
                let settings = settings_manager.get();
                (
                    settings.ui.global_hotkey.clone(),
                    settings.ui.selection_hotkey.clone(),
                    settings.ui.replace_hotkey.clone(),
                    settings.ui.dictation_hotkey.clone(),
                )
            };

            // Register default or configured screen capture hotkey (e.g. "Control+Alt+x" or "Ctrl+Alt+X")
            if let Ok(shortcut) = hotkey_str.parse::<Shortcut>() {
                if let Err(e) = app.global_shortcut().register(shortcut) {
                    log::warn!("[Shortcut] Failed to register global shortcut '{}': {}", hotkey_str, e);
                } else {
                    log::info!("[Shortcut] Registered global shortcut: {}", hotkey_str);
                }
            } else if let Ok(fallback) = "Ctrl+Alt+X".parse::<Shortcut>() {
                let _ = app.global_shortcut().register(fallback);
            }

            // Register selection translate hotkey (划词翻译)
            if let Ok(sel_shortcut) = selection_hotkey_str.parse::<Shortcut>() {
                if let Err(e) = app.global_shortcut().register(sel_shortcut) {
                    log::warn!("[Shortcut] Failed to register selection shortcut '{}': {}", selection_hotkey_str, e);
                } else {
                    log::info!("[Shortcut] Registered selection translate shortcut: {}", selection_hotkey_str);
                }
            } else if let Ok(fallback) = "Control+Alt+S".parse::<Shortcut>() {
                let _ = app.global_shortcut().register(fallback);
            }

            // Register selection translate & replace hotkey (Zastąp zaznaczenie tłumaczeniem)
            if let Ok(rep_shortcut) = replace_hotkey_str.parse::<Shortcut>() {
                if let Err(e) = app.global_shortcut().register(rep_shortcut) {
                    log::warn!("[Shortcut] Failed to register replace shortcut '{}': {}", replace_hotkey_str, e);
                } else {
                    log::info!("[Shortcut] Registered selection replace shortcut: {}", replace_hotkey_str);
                }
            } else if let Ok(fallback) = "Control+Alt+R".parse::<Shortcut>() {
                let _ = app.global_shortcut().register(fallback);
            }

            // Register global dictation hotkey (Push-to-Talk / Dictate & Paste)
            if let Ok(dict_shortcut) = dictation_hotkey_str.parse::<Shortcut>() {
                if let Err(e) = app.global_shortcut().register(dict_shortcut) {
                    log::warn!("[Shortcut] Failed to register dictation shortcut '{}': {}", dictation_hotkey_str, e);
                } else {
                    log::info!("[Shortcut] Registered dictation shortcut: {}", dictation_hotkey_str);
                }
            } else if let Ok(fallback) = "Control+Alt+D".parse::<Shortcut>() {
                let _ = app.global_shortcut().register(fallback);
            }

            // Start background Clipboard Watcher
            let clipboard_watcher = Arc::new(clipboard_watcher::ClipboardWatcher::new());
            clipboard_watcher.start(app.handle().clone(), settings_manager.clone());
            app.manage(clipboard_watcher);

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::capture_full_screen,
            commands::start_interactive_snipping,
            commands::capture_and_ocr,
            commands::ocr_last_saved_area,
            commands::ocr_image_base64,
            commands::ocr_image_multi,
            commands::get_dynamic_ocr_engines,
            commands::reload_dynamic_ocr_engines,
            commands::toggle_dynamic_ocr_engine,
            commands::check_ocr_engines_availability,
            commands::translate_text,
            commands::translate_text_multi,
            commands::trigger_selection_translate_now,
            commands::hide_quick_popup,
            commands::show_game_hud,
            commands::hide_game_hud,
            commands::drag_game_hud,
            commands::set_game_hud_position,
            commands::resize_game_hud,
            commands::get_languages,
            commands::get_dynamic_translators,
            commands::reload_dynamic_translators,
            commands::get_native_plugins,
            commands::reload_native_plugins,
            commands::load_subtitles,
            commands::check_progress,
            commands::load_progress,
            commands::save_progress,
            commands::export_subtitles,
            commands::translate_subtitle_chunk,
            commands::transcribe_audio,
            commands::paste_text_to_active_window,
            commands::start_chrome_speech,
            commands::stop_chrome_speech,
            commands::is_chrome_speech_available,
            commands::list_video_subtitle_tracks,
            commands::extract_video_subtitles,
            commands::get_settings,
            commands::save_settings,
            commands::set_window_title,
            commands::open_google_captcha_resolver,
            commands::close_google_captcha_resolver,
            commands::launch_grok_web,
            commands::get_grok_web_status,
            commands::test_grok_web_translation,
        ])
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { .. } | tauri::WindowEvent::Destroyed = event {
                // Always terminate the dedicated Chrome speech process on application close
                if let Some(chrome_service) = window.try_state::<Arc<speech::ChromeSpeechService>>() {
                    chrome_service.terminate();
                }

                let is_maximized = window.is_maximized().unwrap_or(false);
                if let (Ok(pos), Ok(size)) = (window.outer_position(), window.outer_size()) {
                    if size.width >= 600 && size.height >= 400 {
                        if let Some(settings_manager) = window.try_state::<Arc<SettingsManager>>() {
                            let dir = settings_manager.app_data_dir();
                            let _ = config::save_window_state(
                                &dir,
                                &config::WindowState {
                                    x: pos.x,
                                    y: pos.y,
                                    width: size.width,
                                    height: size.height,
                                    is_maximized,
                                },
                            );
                        }
                    }
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
