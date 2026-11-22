pub mod capture;
pub mod change_detect;
pub mod window_tracker;
#[cfg(windows)]
pub mod snipping;

pub use capture::{capture_full_screen, capture_region, capture_region_raw, ScreenBounds};
pub use change_detect::{
    compute_rgba_dhash, compute_rgba_luma_delta, dhash_hamming_distance,
    has_significant_visual_change, RoiChangeWatchEngine, RoiFrameStatus, RoiWatchConfig,
    RoiWatchEvaluation,
};
pub use window_tracker::{extract_exe_basename, get_foreground_window_info, ForegroundWindowInfo};
#[cfg(windows)]
pub use snipping::run_native_snipping_overlay;
