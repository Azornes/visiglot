use serde::{Deserialize, Serialize};

use super::{default_false, default_true};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UiSettings {
    pub theme: String, // "dark", "light", "system"
    pub scaling: String,
    #[serde(default = "default_global_hotkey")]
    pub global_hotkey: String,
    #[serde(default = "default_selection_hotkey")]
    pub selection_hotkey: String,
    #[serde(default = "default_replace_hotkey")]
    pub replace_hotkey: String,
    #[serde(default = "default_dictation_hotkey")]
    pub dictation_hotkey: String,
    #[serde(default)]
    pub dictation_post_process_hotkey: String,
    #[serde(default = "default_true")]
    pub sound_cues_enabled: bool,
    #[serde(default = "default_theme_preset")]
    pub theme_preset: String,
    #[serde(default)]
    pub light_theme_preset: Option<String>,
    #[serde(default)]
    pub dark_theme_preset: Option<String>,
    #[serde(default)]
    pub light_accent_color: Option<String>,
    #[serde(default)]
    pub dark_accent_color: Option<String>,
    #[serde(default)]
    pub light_bg_color: Option<String>,
    #[serde(default)]
    pub dark_bg_color: Option<String>,
    #[serde(default)]
    pub light_fg_color: Option<String>,
    #[serde(default)]
    pub dark_fg_color: Option<String>,
    #[serde(default)]
    pub light_font_family: Option<String>,
    #[serde(default)]
    pub dark_font_family: Option<String>,
    #[serde(default = "default_accent_color")]
    pub accent_color: String,
    #[serde(default = "default_bg_color")]
    pub bg_color: String,
    #[serde(default = "default_fg_color")]
    pub fg_color: String,
    #[serde(default = "default_font_family")]
    pub font_family: String,
    #[serde(default = "default_ui_font_size")]
    pub ui_font_size: u32,
    #[serde(default = "default_code_font_size")]
    pub code_font_size: u32,
    #[serde(default = "default_reduce_motion")]
    pub reduce_motion: String,
    #[serde(default = "default_false")]
    pub separate_light_dark: bool,
    #[serde(default = "default_font_style")]
    pub ui_font_style: String,
    #[serde(default = "default_content_font")]
    pub content_font: String,
    #[serde(default = "default_font_style")]
    pub content_font_style: String,
    #[serde(default = "default_code_font")]
    pub code_font: String,
    #[serde(default = "default_font_style")]
    pub code_font_style: String,
    #[serde(default = "default_true")]
    pub translucent_sidebar: bool,
    #[serde(default = "default_contrast")]
    pub contrast: u32,
    #[serde(default = "default_true")]
    pub sidebar_show_language: bool,
    #[serde(default = "default_true")]
    pub sidebar_show_theme_toggle: bool,
    #[serde(default = "default_true")]
    pub sidebar_show_logs: bool,
    #[serde(default = "default_true")]
    pub minimize_to_tray: bool,
    #[serde(default = "default_false")]
    pub autostart_enabled: bool,
    #[serde(default = "default_false")]
    pub start_minimized: bool,
    #[serde(default = "default_false")]
    pub default_full_window: bool,
    #[serde(default = "default_true")]
    pub confirm_before_exit: bool,
    #[serde(default)]
    pub repaste_last_hotkey: String,
    #[serde(default = "default_app_language")]
    pub app_language: String,
    #[serde(default = "default_true")]
    pub onboarding_completed: bool,
    #[serde(default)]
    pub last_seen_version: String,
    #[serde(default = "default_false")]
    pub commercial_safe_mode: bool,
    #[serde(default)]
    pub prefer_full_precision_quants: Option<bool>,
    #[serde(default = "default_false")]
    pub offline_mode: bool,
    #[serde(default = "default_true")]
    pub auto_check_updates: bool,
    #[serde(default = "default_true")]
    pub auto_download_updates: bool,
    #[serde(default = "default_update_channel")]
    pub update_channel: String,
    #[serde(default)]
    pub dismissed_update_version: String,
}

fn default_update_channel() -> String {
    "stable".to_string()
}

fn default_app_language() -> String {
    "en".to_string()
}

fn default_global_hotkey() -> String {
    "Control+Alt+Q".to_string()
}

fn default_selection_hotkey() -> String {
    "Control+Alt+T".to_string()
}

fn default_replace_hotkey() -> String {
    "Control+Alt+R".to_string()
}

fn default_dictation_hotkey() -> String {
    "Control+Alt+D".to_string()
}

fn default_theme_preset() -> String {
    "visiglot".to_string()
}

fn default_accent_color() -> String {
    "#d97757".to_string()
}

fn default_bg_color() -> String {
    "#191918".to_string()
}

fn default_fg_color() -> String {
    "#faf9f5".to_string()
}

fn default_font_family() -> String {
    "system".to_string()
}

fn default_ui_font_size() -> u32 {
    14
}

fn default_code_font_size() -> u32 {
    12
}

fn default_reduce_motion() -> String {
    "system".to_string()
}

fn default_font_style() -> String {
    "normal".to_string()
}

fn default_content_font() -> String {
    "same_as_ui".to_string()
}

fn default_code_font() -> String {
    "system".to_string()
}

fn default_contrast() -> u32 {
    60
}

impl Default for UiSettings {
    fn default() -> Self {
        Self {
            theme: "dark".to_string(),
            scaling: "100%".to_string(),
            global_hotkey: "Control+Alt+Q".to_string(),
            selection_hotkey: "Control+Alt+T".to_string(),
            replace_hotkey: "Control+Alt+R".to_string(),
            dictation_hotkey: "Control+Alt+D".to_string(),
            dictation_post_process_hotkey: String::new(),
            sound_cues_enabled: true,
            theme_preset: "visiglot".to_string(),
            light_theme_preset: None,
            dark_theme_preset: None,
            light_accent_color: None,
            dark_accent_color: None,
            light_bg_color: None,
            dark_bg_color: None,
            light_fg_color: None,
            dark_fg_color: None,
            light_font_family: None,
            dark_font_family: None,
            accent_color: "#d97757".to_string(),
            bg_color: "#191918".to_string(),
            fg_color: "#faf9f5".to_string(),
            font_family: "system".to_string(),
            ui_font_size: 14,
            code_font_size: 12,
            reduce_motion: "system".to_string(),
            separate_light_dark: false,
            ui_font_style: "normal".to_string(),
            content_font: "same_as_ui".to_string(),
            content_font_style: "normal".to_string(),
            code_font: "system".to_string(),
            code_font_style: "normal".to_string(),
            translucent_sidebar: false,
            contrast: 60,
            sidebar_show_language: true,
            sidebar_show_theme_toggle: true,
            sidebar_show_logs: true,
            minimize_to_tray: true,
            autostart_enabled: false,
            start_minimized: false,
            default_full_window: false,
            confirm_before_exit: true,
            repaste_last_hotkey: String::new(),
            app_language: default_app_language(),
            onboarding_completed: true,
            last_seen_version: String::new(),
            commercial_safe_mode: false,
            prefer_full_precision_quants: None,
            offline_mode: false,
            auto_check_updates: true,
            auto_download_updates: true,
            update_channel: default_update_channel(),
            dismissed_update_version: String::new(),
        }
    }
}
