pub mod capture;
pub mod change_detect;
#[cfg(windows)]
pub mod snipping;

pub use capture::{capture_full_screen, capture_region, ScreenBounds};
pub use change_detect::{
    compute_rgba_dhash, compute_rgba_luma_delta, dhash_hamming_distance,
    has_significant_visual_change,
};
#[cfg(windows)]
pub use snipping::run_native_snipping_overlay;
