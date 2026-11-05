pub mod capture;
#[cfg(windows)]
pub mod snipping;

pub use capture::{capture_full_screen, capture_region, ScreenBounds};
#[cfg(windows)]
pub use snipping::run_native_snipping_overlay;
