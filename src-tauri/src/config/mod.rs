pub mod settings;

pub use settings::{
    AppSettings, OcrSettings, RegexRule, SettingsManager, SubtitleSettings, TextCleanSettings,
    TranslationSettings, UiSettings, WindowState, load_window_state, save_window_state,
};
