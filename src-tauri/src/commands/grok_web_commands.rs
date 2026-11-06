use crate::config::SettingsManager;
use crate::translation::cdp_browser::{CdpBrowserManager, GrokWebStatus};
use crate::translation::GrokWebTranslator;
use crate::translation::TranslationProvider;
use std::sync::Arc;
use tauri::State;

#[tauri::command]
pub async fn launch_grok_web(
    settings_state: State<'_, Arc<SettingsManager>>,
) -> Result<GrokWebStatus, String> {
    let settings = settings_state.get();
    let btype = settings.translation.grok_browser_type.clone();
    let cpath = settings.translation.grok_chrome_path.clone();
    let port = if settings.translation.grok_port == 0 {
        9222
    } else {
        settings.translation.grok_port
    };
    let target_url = if settings.translation.grok_web_url.trim().is_empty() {
        "https://grok.com".to_string()
    } else {
        settings.translation.grok_web_url.clone()
    };

    // 1. Uruchom przeglądarkę
    CdpBrowserManager::ensure_browser_running(&btype, &cpath, port, &target_url).await?;

    // 2. Upewnij się, że karta jest otwarta
    let _ = CdpBrowserManager::get_or_create_grok_tab_ws(port, &target_url).await;

    // 3. Zwróć aktualny status
    let status = CdpBrowserManager::check_status(port, &target_url).await;
    Ok(status)
}

#[tauri::command]
pub async fn get_grok_web_status(
    settings_state: State<'_, Arc<SettingsManager>>,
) -> Result<GrokWebStatus, String> {
    let settings = settings_state.get();
    let port = if settings.translation.grok_port == 0 {
        9222
    } else {
        settings.translation.grok_port
    };
    let target_url = if settings.translation.grok_web_url.trim().is_empty() {
        "https://grok.com".to_string()
    } else {
        settings.translation.grok_web_url.clone()
    };

    let status = CdpBrowserManager::check_status(port, &target_url).await;
    Ok(status)
}

#[tauri::command]
pub async fn test_grok_web_translation(
    text: String,
    to_lang: String,
    settings_state: State<'_, Arc<SettingsManager>>,
) -> Result<String, String> {
    let settings = settings_state.get();
    let translator = GrokWebTranslator::new(
        settings.translation.grok_browser_type.clone(),
        settings.translation.grok_chrome_path.clone(),
        settings.translation.grok_port,
        settings.translation.grok_web_url.clone(),
    );

    translator.translate(&text, "auto", &to_lang).await
}
