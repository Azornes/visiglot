use crate::plugins::{get_native_plugin_manager, NativePluginInfo};

#[tauri::command]
pub fn get_native_plugins() -> Vec<NativePluginInfo> {
    get_native_plugin_manager().list_plugins()
}

#[tauri::command]
pub fn reload_native_plugins() -> Vec<NativePluginInfo> {
    get_native_plugin_manager().reload()
}
