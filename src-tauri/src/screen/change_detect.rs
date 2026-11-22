//! Fast perceptual luminance hashing and ROI frame-change detection.
//! Designed for Game / HUD auto-watch loops: computes a 64-bit difference hash (dHash)
//! and mean absolute luminance delta directly from raw RGBA pixel buffers without allocations.

/// Computes an 8x8 horizontal difference hash (64 bits) from an RGBA8 buffer.
/// Samples a 9x8 grid evenly across the image and sets bit `y * 8 + x` when
/// pixel `(x, y)` is brighter than `(x + 1, y)`.
pub fn compute_rgba_dhash(rgba: &[u8], width: u32, height: u32) -> u64 {
    if width < 2 || height == 0 || rgba.len() < (width as usize * height as usize * 4) {
        return 0;
    }

    let mut hash: u64 = 0;
    let mut bit: u32 = 0;

    for gy in 0..8u32 {
        let py = ((gy * height) / 8).min(height - 1);
        for gx in 0..8u32 {
            let px1 = ((gx * width) / 9).min(width - 1);
            let px2 = (((gx + 1) * width) / 9).min(width - 1);
            let l1 = sample_luma(rgba, width, px1, py);
            let l2 = sample_luma(rgba, width, px2, py);
            if l1 > l2 {
                hash |= 1u64 << bit;
            }
            bit += 1;
        }
    }

    hash
}

/// Computes the Hamming distance (0..=64) between two 64-bit dHash values.
#[inline]
pub fn dhash_hamming_distance(a: u64, b: u64) -> u32 {
    (a ^ b).count_ones()
}

/// Computes normalized mean absolute luminance change in [0.0, 1.0] across an 8x8 sample grid.
pub fn compute_rgba_luma_delta(
    rgba_a: &[u8],
    rgba_b: &[u8],
    width: u32,
    height: u32,
) -> f32 {
    let expected = width as usize * height as usize * 4;
    if width == 0 || height == 0 || rgba_a.len() < expected || rgba_b.len() < expected {
        return 1.0;
    }

    let mut diff_sum: u32 = 0;
    let samples = 64u32;

    for gy in 0..8u32 {
        let py = ((gy * height) / 8).min(height - 1);
        for gx in 0..8u32 {
            let px = ((gx * width) / 8).min(width - 1);
            let la = sample_luma(rgba_a, width, px, py);
            let lb = sample_luma(rgba_b, width, px, py);
            diff_sum += la.abs_diff(lb) as u32;
        }
    }

    (diff_sum as f32) / ((samples * 255) as f32)
}

#[inline]
fn sample_luma(rgba: &[u8], width: u32, x: u32, y: u32) -> u8 {
    let idx = ((y as usize) * (width as usize) + (x as usize)) * 4;
    let r = rgba[idx] as u32;
    let g = rgba[idx + 1] as u32;
    let b = rgba[idx + 2] as u32;
    // BT.601 integer approximation: (77*R + 150*G + 29*B) >> 8
    ((77 * r + 150 * g + 29 * b) >> 8) as u8
}

/// Evaluates whether two consecutive frames represent a significant visual change.
pub fn has_significant_visual_change(
    prev_hash: u64,
    curr_hash: u64,
    luma_delta: f32,
    min_hamming_bits: u32,
    min_luma_delta: f32,
) -> bool {
    dhash_hamming_distance(prev_hash, curr_hash) >= min_hamming_bits
        || luma_delta >= min_luma_delta
}

/// Configuration for the Rust-side pixel-level ROI stability watcher.
#[derive(Clone, Copy, Debug, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoiWatchConfig {
    /// Minimum Hamming distance (0..=64) between dHash frames to treat as changed.
    pub min_hamming_bits: u32,
    /// Minimum normalized mean absolute luminance delta [0.0..=1.0].
    pub min_luma_delta: f32,
    /// Duration (ms) a changed frame must stay visually calm before triggering OCR
    /// (prevents double-OCR during typewriter text animations in games/VNs).
    pub stabilize_ms: u64,
    /// Minimum cooldown (ms) between consecutive OCR triggers.
    pub min_trigger_interval_ms: u64,
}

impl Default for RoiWatchConfig {
    fn default() -> Self {
        Self {
            min_hamming_bits: 4,
            min_luma_delta: 0.035,
            stabilize_ms: 220,
            min_trigger_interval_ms: 350,
        }
    }
}

/// Lifecycle state returned by `RoiChangeWatchEngine::evaluate_rgba`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RoiFrameStatus {
    Initial,
    Unchanged,
    Changing,
    Stabilizing,
    Triggered,
}

/// Result of a zero-OCR pixel-level ROI change probe.
#[derive(Clone, Debug, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoiWatchEvaluation {
    pub status: RoiFrameStatus,
    pub should_trigger_ocr: bool,
    pub dhash: u64,
    pub hamming_distance: u32,
    pub luma_delta: f32,
}

#[derive(Clone)]
struct SampledFrame {
    dhash: u64,
    luma_grid: [u8; 64],
}

fn sample_luma_grid(rgba: &[u8], width: u32, height: u32) -> [u8; 64] {
    let mut grid = [0u8; 64];
    let expected = width as usize * height as usize * 4;
    if width == 0 || height == 0 || rgba.len() < expected {
        return grid;
    }
    for gy in 0..8u32 {
        let py = ((gy * height) / 8).min(height - 1);
        for gx in 0..8u32 {
            let px = ((gx * width) / 8).min(width - 1);
            grid[(gy * 8 + gx) as usize] = sample_luma(rgba, width, px, py);
        }
    }
    grid
}

fn grid_luma_delta(a: &[u8; 64], b: &[u8; 64]) -> f32 {
    let mut diff_sum: u32 = 0;
    for i in 0..64 {
        diff_sum += a[i].abs_diff(b[i]) as u32;
    }
    (diff_sum as f32) / (64.0 * 255.0)
}

/// Stateful, allocation-free pixel-level ROI stability engine.
/// Evaluates raw RGBA captures before OCR is ever invoked, avoiding wasted CPU/GPU/API
/// calls on static screens and debouncing typewriter text animations until settled.
pub struct RoiChangeWatchEngine {
    config: RoiWatchConfig,
    last_committed: Option<SampledFrame>,
    pending: Option<SampledFrame>,
    pending_since_ms: u64,
    last_triggered_ms: u64,
}

impl Default for RoiChangeWatchEngine {
    fn default() -> Self {
        Self::new(RoiWatchConfig::default())
    }
}

impl RoiChangeWatchEngine {
    pub fn new(config: RoiWatchConfig) -> Self {
        Self {
            config,
            last_committed: None,
            pending: None,
            pending_since_ms: 0,
            last_triggered_ms: 0,
        }
    }

    pub fn reset(&mut self) {
        self.last_committed = None;
        self.pending = None;
        self.pending_since_ms = 0;
        self.last_triggered_ms = 0;
    }

    pub fn evaluate_rgba(
        &mut self,
        rgba: &[u8],
        width: u32,
        height: u32,
        now_ms: u64,
    ) -> RoiWatchEvaluation {
        let frame = SampledFrame {
            dhash: compute_rgba_dhash(rgba, width, height),
            luma_grid: sample_luma_grid(rgba, width, height),
        };

        let Some(committed) = &self.last_committed else {
            self.last_committed = Some(frame.clone());
            self.last_triggered_ms = now_ms;
            return RoiWatchEvaluation {
                status: RoiFrameStatus::Initial,
                should_trigger_ocr: true,
                dhash: frame.dhash,
                hamming_distance: 64,
                luma_delta: 1.0,
            };
        };

        let hamming_committed = dhash_hamming_distance(committed.dhash, frame.dhash);
        let luma_committed = grid_luma_delta(&committed.luma_grid, &frame.luma_grid);

        if !has_significant_visual_change(
            committed.dhash,
            frame.dhash,
            luma_committed,
            self.config.min_hamming_bits,
            self.config.min_luma_delta,
        ) {
            self.pending = None;
            self.pending_since_ms = 0;
            return RoiWatchEvaluation {
                status: RoiFrameStatus::Unchanged,
                should_trigger_ocr: false,
                dhash: frame.dhash,
                hamming_distance: hamming_committed,
                luma_delta: luma_committed,
            };
        }

        let Some(pending) = &self.pending else {
            self.pending = Some(frame.clone());
            self.pending_since_ms = now_ms;
            return RoiWatchEvaluation {
                status: RoiFrameStatus::Changing,
                should_trigger_ocr: false,
                dhash: frame.dhash,
                hamming_distance: hamming_committed,
                luma_delta: luma_committed,
            };
        };

        let luma_pending = grid_luma_delta(&pending.luma_grid, &frame.luma_grid);
        if has_significant_visual_change(
            pending.dhash,
            frame.dhash,
            luma_pending,
            self.config.min_hamming_bits,
            self.config.min_luma_delta,
        ) {
            // Frame is still animating (e.g. typewriter text) -> reset stabilization timer
            self.pending = Some(frame.clone());
            self.pending_since_ms = now_ms;
            return RoiWatchEvaluation {
                status: RoiFrameStatus::Changing,
                should_trigger_ocr: false,
                dhash: frame.dhash,
                hamming_distance: hamming_committed,
                luma_delta: luma_committed,
            };
        }

        let stable_duration = now_ms.saturating_sub(self.pending_since_ms);
        let since_last_trigger = now_ms.saturating_sub(self.last_triggered_ms);
        if stable_duration >= self.config.stabilize_ms
            && since_last_trigger >= self.config.min_trigger_interval_ms
        {
            self.last_committed = Some(frame.clone());
            self.pending = None;
            self.pending_since_ms = 0;
            self.last_triggered_ms = now_ms;
            return RoiWatchEvaluation {
                status: RoiFrameStatus::Triggered,
                should_trigger_ocr: true,
                dhash: frame.dhash,
                hamming_distance: hamming_committed,
                luma_delta: luma_committed,
            };
        }

        RoiWatchEvaluation {
            status: RoiFrameStatus::Stabilizing,
            should_trigger_ocr: false,
            dhash: frame.dhash,
            hamming_distance: hamming_committed,
            luma_delta: luma_committed,
        }
    }

    /// Convenience wrapper: decodes arbitrary encoded image bytes (PNG, JPEG, etc.)
    /// into RGBA pixels and evaluates visual ROI change.
    pub fn evaluate_encoded_image(
        &mut self,
        bytes: &[u8],
        now_ms: u64,
    ) -> Result<RoiWatchEvaluation, String> {
        let img = image::load_from_memory(bytes)
            .map_err(|e| format!("Failed to decode image bytes for ROI watch: {e}"))?
            .to_rgba8();
        Ok(self.evaluate_rgba(img.as_raw(), img.width(), img.height(), now_ms))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_solid_rgba(val: u8) -> Vec<u8> {
        let mut frame = vec![0u8; 16 * 16 * 4];
        for px in frame.chunks_exact_mut(4) {
            px.copy_from_slice(&[val, val, val, 255]);
        }
        frame
    }

    #[test]
    fn identical_frames_have_zero_distance_and_delta() {
        let mut frame = vec![0u8; 16 * 16 * 4];
        for (i, px) in frame.chunks_exact_mut(4).enumerate() {
            let v = ((i * 7) % 255) as u8;
            px[0] = v;
            px[1] = v;
            px[2] = v;
            px[3] = 255;
        }
        let h1 = compute_rgba_dhash(&frame, 16, 16);
        let h2 = compute_rgba_dhash(&frame, 16, 16);
        assert_eq!(dhash_hamming_distance(h1, h2), 0);
        assert_eq!(compute_rgba_luma_delta(&frame, &frame, 16, 16), 0.0);
        assert!(!has_significant_visual_change(h1, h2, 0.0, 4, 0.04));
    }

    #[test]
    fn inverted_gradient_triggers_visual_change() {
        let mut frame_a = vec![0u8; 16 * 16 * 4];
        let mut frame_b = vec![0u8; 16 * 16 * 4];
        for y in 0..16usize {
            for x in 0..16usize {
                let idx = (y * 16 + x) * 4;
                let va = (x * 16) as u8;
                let vb = 255u8.saturating_sub(va);
                frame_a[idx..idx + 4].copy_from_slice(&[va, va, va, 255]);
                frame_b[idx..idx + 4].copy_from_slice(&[vb, vb, vb, 255]);
            }
        }
        let ha = compute_rgba_dhash(&frame_a, 16, 16);
        let hb = compute_rgba_dhash(&frame_b, 16, 16);
        let delta = compute_rgba_luma_delta(&frame_a, &frame_b, 16, 16);
        assert!(dhash_hamming_distance(ha, hb) > 16);
        assert!(delta > 0.3);
        assert!(has_significant_visual_change(ha, hb, delta, 4, 0.04));
    }

    #[test]
    fn roi_watch_engine_debounces_typewriter_frames_before_triggering_ocr() {
        let mut engine = RoiChangeWatchEngine::new(RoiWatchConfig {
            min_hamming_bits: 4,
            min_luma_delta: 0.04,
            stabilize_ms: 200,
            min_trigger_interval_ms: 300,
        });

        let f0 = make_solid_rgba(20);
        let f1 = make_solid_rgba(120);
        let f2 = make_solid_rgba(220);

        let e0 = engine.evaluate_rgba(&f0, 16, 16, 1000);
        assert_eq!(e0.status, RoiFrameStatus::Initial);
        assert!(e0.should_trigger_ocr);

        let e_static = engine.evaluate_rgba(&f0, 16, 16, 1100);
        assert_eq!(e_static.status, RoiFrameStatus::Unchanged);
        assert!(!e_static.should_trigger_ocr);

        // Typewriter mid-animation frame 1 -> changing
        let e1 = engine.evaluate_rgba(&f1, 16, 16, 1200);
        assert_eq!(e1.status, RoiFrameStatus::Changing);
        assert!(!e1.should_trigger_ocr);

        // Typewriter continues to frame 2 -> resets stability timer
        let e2 = engine.evaluate_rgba(&f2, 16, 16, 1300);
        assert_eq!(e2.status, RoiFrameStatus::Changing);
        assert!(!e2.should_trigger_ocr);

        // Frame 2 holds for 100ms -> still stabilizing
        let e3 = engine.evaluate_rgba(&f2, 16, 16, 1400);
        assert_eq!(e3.status, RoiFrameStatus::Stabilizing);
        assert!(!e3.should_trigger_ocr);

        // Frame 2 holds past 200ms -> triggers OCR once
        let e4 = engine.evaluate_rgba(&f2, 16, 16, 1520);
        assert_eq!(e4.status, RoiFrameStatus::Triggered);
        assert!(e4.should_trigger_ocr);

        // Next identical frame -> unchanged
        let e5 = engine.evaluate_rgba(&f2, 16, 16, 1700);
        assert_eq!(e5.status, RoiFrameStatus::Unchanged);
        assert!(!e5.should_trigger_ocr);
    }
}
