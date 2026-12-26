pub mod capture;
pub mod change_detect;
#[cfg(windows)]
pub mod snipping;
pub mod window_tracker;

pub use capture::{ScreenBounds, capture_region, capture_region_raw};
pub use change_detect::{
    RoiChangeWatchEngine, RoiFrameStatus, RoiWatchConfig, RoiWatchEvaluation, compute_rgba_dhash,
    dhash_hamming_distance, has_significant_visual_change,
};
#[cfg(windows)]
pub use snipping::run_native_snipping_overlay;
pub use window_tracker::{ForegroundWindowInfo, extract_exe_basename, get_foreground_window_info};
