mod ai_media;
mod ocr_translation;
mod ui;

#[cfg(test)]
mod tests;

pub use ai_media::{
    LlmProviderProfile, LlmSettings, SpeechSettings, SubtitleSettings, TtsSettings, VoiceProfile,
};
pub use ocr_translation::{
    GlossaryEntry, OcrSettings, RegexRule, TextCleanSettings, TextCleanupRule, TranslationSettings,
};
pub use ui::UiSettings;

use ai_media::create_active_llm_profile;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

pub(super) fn default_true() -> bool {
    true
}

pub(super) fn default_false() -> bool {
    false
}

pub(super) fn default_device() -> String {
    "cpu".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct AppSettings {
    #[serde(default)]
    pub ocr: OcrSettings,
    #[serde(default)]
    pub translation: TranslationSettings,
    #[serde(default)]
    pub llm: LlmSettings,
    #[serde(default)]
    pub subtitles: SubtitleSettings,
    #[serde(default)]
    pub speech: SpeechSettings,
    #[serde(default)]
    pub tts: TtsSettings,
    #[serde(default)]
    pub ui: UiSettings,
    #[serde(default)]
    pub global_models_dir: String,
    #[serde(default)]
    pub extra_models_dirs: Vec<String>,
    #[serde(default)]
    pub huggingface_cache_dir: String,
    #[serde(default)]
    pub disabled_plugins: Vec<String>,
    #[serde(default)]
    pub plugin_configs: std::collections::HashMap<String, serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowState {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub is_maximized: bool,
}

pub fn load_window_state(app_data_dir: &std::path::Path) -> Option<WindowState> {
    let path = app_data_dir.join("window_state.json");
    if !path.exists() {
        return None;
    }
    let content = fs::read_to_string(path).ok()?;
    serde_json::from_str(&content).ok()
}

pub fn save_window_state(
    app_data_dir: &std::path::Path,
    state: &WindowState,
) -> Result<(), String> {
    let _ = fs::create_dir_all(app_data_dir);
    let tmp_path = app_data_dir.join("window_state.tmp");
    let path = app_data_dir.join("window_state.json");
    let json = serde_json::to_string_pretty(state).map_err(|e| e.to_string())?;
    fs::write(&tmp_path, json).map_err(|e| e.to_string())?;
    let _ = fs::rename(&tmp_path, &path);
    Ok(())
}

pub struct SettingsManager {
    config_path: PathBuf,
    settings: Arc<Mutex<AppSettings>>,
}

fn sync_llm_and_legacy_translation(settings: &mut AppSettings) {
    if !settings.llm.api_url.is_empty() {
        settings.translation.openai_api_url = settings.llm.api_url.clone();
    }
    settings.translation.openai_api_key = settings.llm.api_key.clone();
    if !settings.llm.translation_model.is_empty() {
        settings.translation.openai_model = settings.llm.translation_model.clone();
    } else if !settings.llm.model.is_empty() {
        settings.translation.openai_model = settings.llm.model.clone();
    }

    let active_preset = if settings.llm.provider_preset.is_empty() {
        "openai".to_string()
    } else {
        settings.llm.provider_preset.clone()
    };
    let profile = create_active_llm_profile(&settings.llm);
    settings.llm.providers.insert(active_preset, profile);
}

impl SettingsManager {
    pub fn new(app_data_dir: PathBuf) -> Self {
        let config_path = app_data_dir.join("visiglot_config.json");
        let legacy_config_path = app_data_dir.join("ocr_subtitle_config.json");
        let mut settings = if config_path.exists() {
            match fs::read_to_string(&config_path) {
                Ok(content) => serde_json::from_str::<AppSettings>(&content).unwrap_or_default(),
                Err(_) => AppSettings::default(),
            }
        } else if legacy_config_path.exists() {
            match fs::read_to_string(&legacy_config_path) {
                Ok(content) => serde_json::from_str::<AppSettings>(&content).unwrap_or_default(),
                Err(_) => AppSettings::default(),
            }
        } else {
            AppSettings::default()
        };

        // Automatic migration of legacy default hotkeys that conflict with Polish diacritics (AltGr)
        let mut migrated = false;
        let sel_lower = settings.ui.selection_hotkey.to_lowercase();
        if sel_lower == "control+alt+s" || sel_lower == "ctrl+alt+s" {
            log::info!(
                "[Config] Migrating legacy selection_hotkey '{}' to 'Control+Alt+T' to avoid Polish 'ś' conflict",
                settings.ui.selection_hotkey
            );
            settings.ui.selection_hotkey = "Control+Alt+T".to_string();
            migrated = true;
        }

        let glob_lower = settings.ui.global_hotkey.to_lowercase();
        if glob_lower == "control+alt+x" || glob_lower == "ctrl+alt+x" {
            log::info!(
                "[Config] Migrating legacy global_hotkey '{}' to 'Control+Alt+Q' to avoid Polish 'ź' conflict",
                settings.ui.global_hotkey
            );
            settings.ui.global_hotkey = "Control+Alt+Q".to_string();
            migrated = true;
        }

        // Automatic sync between legacy translation OpenAI config and new centralized LLM config
        if settings.llm.api_key.is_empty() && !settings.translation.openai_api_key.is_empty() {
            settings.llm.api_key = settings.translation.openai_api_key.clone();
            migrated = true;
        }
        if settings.llm.api_url == "https://api.openai.com/v1"
            && !settings.translation.openai_api_url.is_empty()
            && settings.translation.openai_api_url != "https://api.openai.com/v1"
        {
            settings.llm.api_url = settings.translation.openai_api_url.clone();
            migrated = true;
        }
        if settings.llm.translation_model == "gpt-4o-mini"
            && !settings.translation.openai_model.is_empty()
            && settings.translation.openai_model != "gpt-4o-mini"
        {
            settings.llm.translation_model = settings.translation.openai_model.clone();
            settings.llm.model = settings.translation.openai_model.clone();
            migrated = true;
        }

        // Ensure active provider profile is seeded in providers map
        let active_preset = if settings.llm.provider_preset.is_empty() {
            "openai".to_string()
        } else {
            settings.llm.provider_preset.clone()
        };
        if !settings.llm.providers.contains_key(&active_preset) {
            let profile = create_active_llm_profile(&settings.llm);
            settings.llm.providers.insert(active_preset, profile);
            migrated = true;
        }

        if migrated {
            if let Ok(json) = serde_json::to_string_pretty(&settings) {
                let _ = fs::write(&config_path, json);
            }
        }

        Self {
            config_path,
            settings: Arc::new(Mutex::new(settings)),
        }
    }

    pub fn app_data_dir(&self) -> PathBuf {
        self.config_path
            .parent()
            .map(|p| p.to_path_buf())
            .unwrap_or_else(|| PathBuf::from("."))
    }

    pub fn get(&self) -> AppSettings {
        self.settings.lock().unwrap().clone()
    }

    pub fn update<F>(&self, update_fn: F) -> Result<AppSettings, String>
    where
        F: FnOnce(&mut AppSettings),
    {
        let mut settings = self.settings.lock().unwrap();
        update_fn(&mut settings);
        sync_llm_and_legacy_translation(&mut settings);

        let updated = settings.clone();

        if let Some(parent) = self.config_path.parent() {
            let _ = fs::create_dir_all(parent);
        }

        match serde_json::to_string_pretty(&*settings) {
            Ok(json) => match fs::write(&self.config_path, json) {
                Ok(_) => Ok(updated),
                Err(e) => Err(format!("Failed to write config: {}", e)),
            },
            Err(e) => Err(format!("Failed to serialize config: {}", e)),
        }
    }

    pub fn save(&self, new_settings: AppSettings) -> Result<(), String> {
        let mut settings = self.settings.lock().unwrap();
        let mut new_settings = new_settings;
        sync_llm_and_legacy_translation(&mut new_settings);

        *settings = new_settings.clone();

        if let Some(parent) = self.config_path.parent() {
            let _ = fs::create_dir_all(parent);
        }

        match serde_json::to_string_pretty(&new_settings) {
            Ok(json) => match fs::write(&self.config_path, json) {
                Ok(_) => Ok(()),
                Err(e) => Err(format!("Failed to write config: {}", e)),
            },
            Err(e) => Err(format!("Failed to serialize config: {}", e)),
        }
    }
}
