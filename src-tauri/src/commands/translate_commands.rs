use crate::config::SettingsManager;
use crate::translation::dynamic::{
    get_dynamic_translators as list_dyn, reload_dynamic_translators as reload_dyn,
    DynamicTranslatorInfo,
};
use crate::translation::{get_available_languages, TranslationManager};
use std::sync::Arc;
use tauri::State;

#[tauri::command]
pub async fn translate_text(
    text: String,
    from_lang: String,
    to_lang: String,
    provider: Option<String>,
    settings_state: State<'_, Arc<SettingsManager>>,
) -> Result<String, String> {
    let mut settings = settings_state.get().translation;
    if let Some(prov) = provider {
        settings.active_provider = prov;
    }

    TranslationManager::translate(&settings, &text, &from_lang, &to_lang).await
}

#[tauri::command]
pub fn get_languages() -> Vec<(&'static str, &'static str)> {
    get_available_languages()
}

#[tauri::command]
pub fn get_dynamic_translators() -> Vec<DynamicTranslatorInfo> {
    list_dyn()
}

#[tauri::command]
pub fn reload_dynamic_translators() -> Result<Vec<DynamicTranslatorInfo>, String> {
    reload_dyn()?;
    Ok(list_dyn())
}
