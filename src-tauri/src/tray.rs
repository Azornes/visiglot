//! System tray icon & dynamic state menu (`Idle` / `Recording` / `Transcribing`),
//! supporting minimize-to-tray, instant cancel, repaste last transcript, and quick language/model switching.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::menu::{CheckMenuItem, Menu, MenuBuilder, MenuItem, PredefinedMenuItem, SubmenuBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager};

use crate::commands::model_commands::types::resolve_engine_models_dir;
use crate::config::{AppSettings, SettingsManager};
use crate::speech::recordings_history::SpeechRecordingsManager;
use crate::speech::{CURATED_LOCAL_GGUF_MODELS, SpeechManager};

const TRAY_ID: &str = "visiglot-tray";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TrayPhase {
    Idle,
    Recording,
    Transcribing,
}

struct TrayRuntime {
    phase: TrayPhase,
    tray: Option<TrayIcon>,
}

static TRAY_STATE: Mutex<TrayRuntime> = Mutex::new(TrayRuntime {
    phase: TrayPhase::Idle,
    tray: None,
});
static APP_EXITING: AtomicBool = AtomicBool::new(false);

pub fn is_exiting() -> bool {
    APP_EXITING.load(Ordering::Acquire)
}

pub fn mark_exiting() {
    APP_EXITING.store(true, Ordering::Release);
}

#[derive(Clone, Copy)]
struct TrayStrings {
    status_idle: &'static str,
    status_recording: &'static str,
    status_transcribing: &'static str,
    cancel_dictation: &'static str,
    repaste_last: &'static str,
    copy_last: &'static str,
    speech_language: &'static str,
    local_model: &'static str,
    lang_auto: &'static str,
    show_window: &'static str,
    quit: &'static str,
}

fn strings_for_locale(locale: &str) -> TrayStrings {
    let base = locale
        .trim()
        .split(['-', '_'])
        .next()
        .unwrap_or("en")
        .to_ascii_lowercase();
    match base.as_str() {
        "pl" => TrayStrings {
            status_idle: "Visiglot — Gotowy",
            status_recording: "Visiglot — Nagrywanie...",
            status_transcribing: "Visiglot — Przetwarzanie STT...",
            cancel_dictation: "Anuluj dyktowanie",
            repaste_last: "Wklej ponownie ostatnią transkrypcję",
            copy_last: "Kopiuj ostatnią transkrypcję",
            speech_language: "Język dyktowania",
            local_model: "Lokalny model GGUF",
            lang_auto: "Auto (wykryj język)",
            show_window: "Pokaż Visiglot",
            quit: "Zakończ",
        },
        "de" => TrayStrings {
            status_idle: "Visiglot — Bereit",
            status_recording: "Visiglot — Aufnahme...",
            status_transcribing: "Visiglot — Transkription...",
            cancel_dictation: "Diktat abbrechen",
            repaste_last: "Letzte Transkription erneut einfügen",
            copy_last: "Letzte Transkription kopieren",
            speech_language: "Diktiersprache",
            local_model: "Lokales GGUF-Modell",
            lang_auto: "Auto (Sprache erkennen)",
            show_window: "Visiglot anzeigen",
            quit: "Beenden",
        },
        "ar" => TrayStrings {
            status_idle: "Visiglot — جاهز",
            status_recording: "Visiglot — جارٍ التسجيل...",
            status_transcribing: "Visiglot — جارٍ التحويل...",
            cancel_dictation: "إلغاء الإملاء",
            repaste_last: "إعادة لصق آخر نص",
            copy_last: "نسخ آخر نص",
            speech_language: "لغة الإملاء",
            local_model: "نموذج GGUF المحلي",
            lang_auto: "تلقائي (كشف اللغة)",
            show_window: "إظهار Visiglot",
            quit: "إنهاء",
        },
        _ => TrayStrings {
            status_idle: "Visiglot — Ready",
            status_recording: "Visiglot — Recording...",
            status_transcribing: "Visiglot — Transcribing...",
            cancel_dictation: "Cancel dictation",
            repaste_last: "Repaste last transcript",
            copy_last: "Copy last transcript",
            speech_language: "Dictation language",
            local_model: "Local GGUF model",
            lang_auto: "Auto (detect language)",
            show_window: "Open Visiglot",
            quit: "Quit",
        },
    }
}

pub fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn build_menu(app: &AppHandle, phase: TrayPhase) -> Result<Menu<tauri::Wry>, String> {
    let settings = app
        .try_state::<Arc<SettingsManager>>()
        .map(|m| m.get())
        .unwrap_or_default();
    let tr = strings_for_locale(&settings.ui.app_language);

    let status_label = match phase {
        TrayPhase::Idle => tr.status_idle,
        TrayPhase::Recording => tr.status_recording,
        TrayPhase::Transcribing => tr.status_transcribing,
    };
    let status_item = MenuItem::with_id(app, "tray_status", status_label, false, None::<&str>)
        .map_err(|e| e.to_string())?;

    let has_last = app
        .try_state::<Arc<SpeechRecordingsManager>>()
        .and_then(|m| m.get_last_transcript())
        .is_some();

    let repaste_item =
        MenuItem::with_id(app, "tray_repaste", tr.repaste_last, has_last, None::<&str>)
            .map_err(|e| e.to_string())?;
    let copy_item = MenuItem::with_id(app, "tray_copy", tr.copy_last, has_last, None::<&str>)
        .map_err(|e| e.to_string())?;

    let mut lang_builder = SubmenuBuilder::with_id(app, "tray_lang_sub", tr.speech_language);
    let active_lang = settings.speech.language.trim().to_ascii_lowercase();
    let lang_choices = [
        ("auto", tr.lang_auto),
        ("pl", "Polski (pl)"),
        ("en", "English (en)"),
        ("de", "Deutsch (de)"),
        ("uk", "Українська (uk)"),
        ("fr", "Français (fr)"),
        ("es", "Español (es)"),
        ("ja", "日本語 (ja)"),
        ("zh", "中文 (zh)"),
        ("ar", "العربية (ar)"),
    ];
    for (code, label) in lang_choices {
        let checked = active_lang == code || (code != "auto" && active_lang.starts_with(&format!("{code}-")));
        let item = CheckMenuItem::with_id(
            app,
            format!("tray_lang:{code}"),
            label,
            true,
            checked,
            None::<&str>,
        )
        .map_err(|e| e.to_string())?;
        lang_builder = lang_builder.item(&item);
    }
    let lang_sub = lang_builder.build().map_err(|e| e.to_string())?;

    let mut model_builder = SubmenuBuilder::with_id(app, "tray_model_sub", tr.local_model);
    let models_dir = app
        .try_state::<Arc<SettingsManager>>()
        .map(|sm| resolve_engine_models_dir("transcribe", &sm));
    let mut added_models = 0usize;
    for spec in CURATED_LOCAL_GGUF_MODELS {
        // Qwen3-ASR is exposed through the audio.cpp catalog entry; skip legacy duplicate here.
        if spec.id.to_ascii_lowercase().starts_with("qwen3-asr") {
            continue;
        }
        let installed = models_dir
            .as_ref()
            .is_some_and(|d| d.join(spec.filename).is_file());
        let canonical_provider = SpeechManager::canonical_provider_for_gguf_model(spec.id);
        let active_matches_provider = settings
            .speech
            .active_provider
            .eq_ignore_ascii_case(canonical_provider)
            && (settings
                .speech
                .runtime_model
                .eq_ignore_ascii_case(spec.id)
                || (settings.speech.runtime_model.trim().is_empty()
                    && (spec.id.eq_ignore_ascii_case(
                        SpeechManager::runtime_asr_backend(canonical_provider)
                            .map(|b| b.default_model_ref())
                            .unwrap_or(""),
                    ) || (canonical_provider == "whisper"
                        && spec.id.contains(&settings.speech.whisper_model_tier)))));
        let legacy_checked = settings.speech.local_asr_model.eq_ignore_ascii_case(spec.id)
            && SpeechManager::is_local_gguf_provider(&settings.speech.active_provider);
        if installed || active_matches_provider || legacy_checked {
            let checked = active_matches_provider || legacy_checked;
            let item = CheckMenuItem::with_id(
                app,
                format!("tray_model:{}", spec.id),
                spec.id,
                true,
                checked,
                None::<&str>,
            )
            .map_err(|e| e.to_string())?;
            model_builder = model_builder.item(&item);
            added_models += 1;
        }
    }
    if added_models == 0 {
        let empty = MenuItem::with_id(app, "tray_model_none", "—", false, None::<&str>)
            .map_err(|e| e.to_string())?;
        model_builder = model_builder.item(&empty);
    }
    let model_sub = model_builder.build().map_err(|e| e.to_string())?;

    let show_item =
        MenuItem::with_id(app, "tray_show", tr.show_window, true, None::<&str>)
            .map_err(|e| e.to_string())?;
    let quit_item = MenuItem::with_id(app, "tray_quit", tr.quit, true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let sep1 = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
    let sep2 = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;

    let mut builder = MenuBuilder::new(app).item(&status_item);
    if phase != TrayPhase::Idle {
        let cancel_item = MenuItem::with_id(
            app,
            "tray_cancel",
            tr.cancel_dictation,
            true,
            None::<&str>,
        )
        .map_err(|e| e.to_string())?;
        builder = builder.item(&cancel_item);
    }
    builder = builder
        .item(&sep1)
        .item(&repaste_item)
        .item(&copy_item)
        .item(&lang_sub)
        .item(&model_sub)
        .item(&sep2)
        .item(&show_item)
        .item(&quit_item);
    builder.build().map_err(|e| e.to_string())
}

fn handle_menu_event(app: &AppHandle, event_id: &str) {
    if event_id == "tray_show" {
        show_main_window(app);
        return;
    }
    if event_id == "tray_quit" {
        mark_exiting();
        crate::cleanup_before_exit(app);
        app.exit(0);
        return;
    }
    if event_id == "tray_cancel" {
        if let Some(audio_mgr) = app.try_state::<Arc<crate::speech::audio_capture::NativeAudioManager>>() {
            audio_mgr.cancel_recording();
        }
        crate::speech::transcribe_worker::get_transcribe_supervisor().cancel();
        let _ = app.emit(
            "dictation-hotkey-action",
            crate::speech::hotkey_coordinator::DictationHotkeyActionEvent {
                action: "cancel".to_string(),
                mode: "tray".to_string(),
                source: "tray".to_string(),
            },
        );
        crate::hide_dictation_overlay_window(app);
        set_tray_phase(app, TrayPhase::Idle);
        return;
    }
    if event_id == "tray_repaste" {
        let app_clone = app.clone();
        tauri::async_runtime::spawn(async move {
            let _ = crate::commands::speech_commands::repaste_last_transcript_impl(&app_clone).await;
        });
        return;
    }
    if event_id == "tray_copy" {
        if let Some(rec) = app.try_state::<Arc<SpeechRecordingsManager>>()
            && let Some(text) = rec.get_last_transcript()
        {
            use tauri_plugin_clipboard_manager::ClipboardExt;
            if let Some(watcher) = app.try_state::<Arc<crate::clipboard_watcher::ClipboardWatcher>>() {
                watcher.set_last_text(&text);
            }
            let _ = app.clipboard().write_text(text);
        }
        return;
    }
    if let Some(lang) = event_id.strip_prefix("tray_lang:") {
        if let Some(sm) = app.try_state::<Arc<SettingsManager>>() {
            let mut next = sm.get();
            next.speech.language = lang.to_string();
            let _ = sm.save(next.clone());
            let _ = app.emit("settings-updated-from-backend", next);
            refresh_tray(app);
        }
        return;
    }
    if let Some(model_id) = event_id.strip_prefix("tray_model:") {
        if let Some(sm) = app.try_state::<Arc<SettingsManager>>() {
            let mut next = sm.get();
            next.speech.active_provider =
                SpeechManager::canonical_provider_for_gguf_model(model_id).to_string();
            next.speech.runtime_model = model_id.to_string();
            next.speech.local_asr_model = model_id.to_string();
            let _ = sm.save(next.clone());
            let _ = app.emit("settings-updated-from-backend", next);
            refresh_tray(app);
        }
    }
}

pub fn init_tray(app: &AppHandle) -> Result<(), String> {
    let phase = TRAY_STATE.lock().unwrap().phase;
    let menu = build_menu(app, phase)?;

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .tooltip("Visiglot")
        .on_menu_event(|app, event| {
            handle_menu_event(app, event.id().as_ref());
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    let tray = builder.build(app).map_err(|e| e.to_string())?;
    TRAY_STATE.lock().unwrap().tray = Some(tray);
    Ok(())
}

pub fn set_tray_phase(app: &AppHandle, phase: TrayPhase) {
    {
        let mut st = TRAY_STATE.lock().unwrap();
        if st.phase == phase {
            return;
        }
        st.phase = phase;
    }
    refresh_tray(app);
}

pub fn refresh_tray(app: &AppHandle) {
    let app_clone = app.clone();
    let _ = app.run_on_main_thread(move || {
        let phase = TRAY_STATE.lock().unwrap().phase;
        let Ok(menu) = build_menu(&app_clone, phase) else {
            return;
        };
        let settings = app_clone
            .try_state::<Arc<SettingsManager>>()
            .map(|m| m.get())
            .unwrap_or_default();
        let tr = strings_for_locale(&settings.ui.app_language);
        let tip = match phase {
            TrayPhase::Idle => tr.status_idle,
            TrayPhase::Recording => tr.status_recording,
            TrayPhase::Transcribing => tr.status_transcribing,
        };
        let guard = TRAY_STATE.lock().unwrap();
        if let Some(tray) = guard.tray.as_ref() {
            let _ = tray.set_menu(Some(menu));
            let _ = tray.set_tooltip(Some(tip));
        }
    });
}

pub fn sync_from_settings(app: &AppHandle, _settings: &AppSettings) {
    refresh_tray(app);
}
