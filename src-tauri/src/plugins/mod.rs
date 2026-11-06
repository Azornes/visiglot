pub mod auto_build;
pub mod manager;

pub use auto_build::{auto_compile_plugins, is_cargo_available};
pub use manager::{get_native_plugin_manager, NativePluginInfo, NativePluginManager};
