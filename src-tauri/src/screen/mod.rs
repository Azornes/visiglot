pub mod capture;
pub mod change_detect;
#[cfg(windows)]
pub mod snipping;
pub mod unix_snipping;
pub mod window_tracker;

pub use capture::{ScreenBounds, capture_region, capture_region_raw};
pub use change_detect::{
    RoiChangeWatchEngine, RoiFrameStatus, RoiWatchConfig, RoiWatchEvaluation, compute_rgba_dhash,
    dhash_hamming_distance, has_significant_visual_change,
};
#[cfg(windows)]
pub use snipping::run_native_snipping_overlay;
#[cfg(target_os = "macos")]
pub use unix_snipping::capture_macos_interactive_png;
#[cfg(target_os = "linux")]
pub use unix_snipping::run_linux_region_picker;
pub use window_tracker::{ForegroundWindowInfo, extract_exe_basename, get_foreground_window_info};
