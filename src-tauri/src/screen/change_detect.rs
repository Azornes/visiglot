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

#[cfg(test)]
mod tests {
    use super::*;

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
}
