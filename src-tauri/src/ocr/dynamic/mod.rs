pub mod engine;
pub mod manager;
pub mod provider;

pub use crate::dynamic_extensions::{
    DynamicExtensionInfo, DynamicExtensionManifest, LoadedDynamicExtension,
};
pub use engine::DynamicOcrScriptEngine;
pub use manager::{
    DynamicOcrManager, default_extensions_dir, get_dynamic_ocr_engines, get_dynamic_ocr_providers,
    get_manager, reload_dynamic_ocr_engines, toggle_dynamic_ocr_engine,
};
pub use provider::DynamicOcrProvider;

use std::sync::RwLock;

static LATEST_SESSION_TOKEN: RwLock<Option<String>> = RwLock::new(None);

pub fn set_session_token(token: &str) {
    if let Ok(mut lock) = LATEST_SESSION_TOKEN.write() {
        *lock = Some(token.trim().to_string());
    }
}

pub fn get_session_token() -> Option<String> {
    LATEST_SESSION_TOKEN
        .read()
        .ok()
        .and_then(|guard| guard.clone())
}
