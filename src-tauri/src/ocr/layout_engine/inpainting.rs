use super::grouping::color_delta_sq;
use crate::ocr::trait_def::Rect;
use base64::Engine;
use image::{Rgba, RgbaImage};

/// Fast morphological dilation on a binary mask by radius `r` pixels.
fn dilate_mask(mask: &[bool], w: u32, h: u32, r: i32) -> Vec<bool> {
    let mut out = mask.to_vec();
    let wi = w as i32;
    let hi = h as i32;

    for y in 0..hi {
        for x in 0..wi {
            if mask[(y * wi + x) as usize] {
                for dy in -r..=r {
                    for dx in -r..=r {
                        let nx = x + dx;
                        let ny = y + dy;
                        if nx >= 0 && nx < wi && ny >= 0 && ny < hi {
                            out[(ny * wi + nx) as usize] = true;
                        }
                    }
                }
            }
        }
    }
    out
}

/// Removes isolated 1-pixel background texture flecks that have zero contrasting 8-neighbors
/// while keeping true glyph strokes, serifs, and punctuation/diacritic dots.
fn despeckle_stroke_mask(
    mask: &[bool],
    patch: &RgbaImage,
    bg: &Rgba<u8>,
    strong_dist_sq: f32,
    w: u32,
    h: u32,
) -> Vec<bool> {
    let mut out = mask.to_vec();
    let wi = w as i32;
    let hi = h as i32;

    for y in 0..hi {
        for x in 0..wi {
            let idx = (y * wi + x) as usize;
            if !mask[idx] {
                continue;
            }
            let px = patch.get_pixel(x as u32, y as u32);
            if color_delta_sq(px, bg) >= strong_dist_sq {
                continue;
            }
            let mut neighbors = 0u32;
            for dy in -1..=1 {
                for dx in -1..=1 {
                    if dx == 0 && dy == 0 {
                        continue;
                    }
                    let nx = x + dx;
                    let ny = y + dy;
                    if nx >= 0 && nx < wi && ny >= 0 && ny < hi && mask[(ny * wi + nx) as usize] {
                        neighbors += 1;
                    }
                }
            }
            if neighbors == 0 {
                out[idx] = false;
            }
        }
    }
    out
}

/// Smooths the inpainted region to eliminate boundary stepping.
fn smooth_inpainted_region(patch: &mut RgbaImage, mask: &[bool], w: u32, h: u32) {
    let copy = patch.clone();
    for y in 1..(h.saturating_sub(1)) {
        for x in 1..(w.saturating_sub(1)) {
            if mask[(y * w + x) as usize] {
                let mut r = 0u32;
                let mut g = 0u32;
                let mut b = 0u32;
                for dy in [-1i32, 0, 1] {
                    for dx in [-1i32, 0, 1] {
                        let p = copy.get_pixel((x as i32 + dx) as u32, (y as i32 + dy) as u32);
                        r += p[0] as u32;
                        g += p[1] as u32;
                        b += p[2] as u32;
                    }
                }
                patch.put_pixel(
                    x,
                    y,
                    Rgba([(r / 9) as u8, (g / 9) as u8, (b / 9) as u8, 255]),
                );
            }
        }
    }
}

/// Per-Letter Pixel-Exact Stroke-Mask Inpainting (Drop-Shadow & 3D-Extrusion Safe).
/// Detects the exact contour of each individual letter (plus any attached 3D bevel or drop-shadow),
/// replaces only the letter pixels with the clean local background color sampled outside the shadow/stroke
/// via background-verified Onion-Peel propagation, and sets `alpha = 0` everywhere outside the letters.
pub fn inpaint_stroke_patch_clean(
    img: &RgbaImage,
    tight: &Rect,
    fg_color: [u8; 4],
    bg_color: [u8; 4],
) -> (Rect, RgbaImage) {
    let (img_w, img_h) = (img.width(), img.height());
    if img_w == 0 || img_h == 0 {
        return (*tight, RgbaImage::new(1, 1));
    }

    // 1. Scale margin dynamically with glyph height (3px for normal UI text, up to 12px for giant 3D/shadowed display titles)
    let pad = (tight.h * 0.12).clamp(3.0, 12.0);
    let x0 = (tight.x - pad)
        .clamp(0.0, (img_w.saturating_sub(1)) as f32)
        .round() as u32;
    let y0 = (tight.y - pad)
        .clamp(0.0, (img_h.saturating_sub(1)) as f32)
        .round() as u32;
    let x1 = (tight.x + tight.w + pad).clamp(0.0, img_w as f32).round() as u32;
    let y1 = (tight.y + tight.h + pad).clamp(0.0, img_h as f32).round() as u32;

    if x1 <= x0 || y1 <= y0 {
        return (*tight, RgbaImage::new(1, 1));
    }

    let w = x1 - x0;
    let h = y1 - y0;

    let inpaint_rect = Rect {
        x: x0 as f32,
        y: y0 as f32,
        w: w as f32,
        h: h as f32,
    };

    let mut work_patch = image::imageops::crop_imm(img, x0, y0, w, h).to_image();
    let (pw, ph) = work_patch.dimensions();
    if pw == 0 || ph == 0 {
        return (inpaint_rect, RgbaImage::new(1, 1));
    }
    let w = pw;
    let h = ph;
    let total_px = (w * h) as usize;
    let mut raw_mask = vec![false; total_px];

    let fg = Rgba(fg_color);
    let bg = Rgba(bg_color);
    let fg_bg_dist = color_delta_sq(&fg, &bg).max(1.0);
    let fg_luma = fg[0] as f32 * 0.299 + fg[1] as f32 * 0.587 + fg[2] as f32 * 0.114;
    let bg_luma = bg[0] as f32 * 0.299 + bg[1] as f32 * 0.587 + bg[2] as f32 * 0.114;
    let is_light_text_on_dark_bg = fg_luma > bg_luma + 35.0;
    let is_display_header = tight.h > 32.0;

    let stroke_thresh = (fg_bg_dist * 0.12).max(52.0);
    let fringe_thresh = (fg_bg_dist * 0.045).max(24.0);
    let shadow_luma_margin = if is_display_header { 2.0 } else { 8.0 };
    let shadow_dist_min = if is_display_header { 6.0 } else { 36.0 };

    // 2. Identify exact text stroke, 3D extrusion, and attached dark drop-shadow pixels for each individual letter
    for y in 0..h {
        for x in 0..w {
            let px = work_patch.get_pixel(x, y);
            let px_luma = px[0] as f32 * 0.299 + px[1] as f32 * 0.587 + px[2] as f32 * 0.114;
            let dist_bg = color_delta_sq(px, &bg);
            let dist_fg = color_delta_sq(px, &fg);
            let is_dark_drop_shadow = is_light_text_on_dark_bg
                && px_luma + shadow_luma_margin < bg_luma
                && dist_bg > shadow_dist_min;
            if (dist_bg > stroke_thresh && (dist_fg <= dist_bg * 3.0 || dist_bg > 110.0))
                || is_dark_drop_shadow
            {
                raw_mask[(y * w + x) as usize] = true;
            }
        }
    }

    // Despeckle isolated 1-pixel background noise while keeping letter strokes and dots
    let core_mask = despeckle_stroke_mask(
        &raw_mask,
        &work_patch,
        &bg,
        (fg_bg_dist * 0.45).max(360.0),
        w,
        h,
    );

    // 3. Tight per-letter halo:
    // - 1px inner dilation for normal UI text (3px for tall >32px display titles with 3D extrusions & shadows)
    // - Selective outer ring covers only pixels that still deviate from background
    let inner_radius = if is_display_header { 3 } else { 1 };
    let inner_mask = dilate_mask(&core_mask, w, h, inner_radius);
    let outer_candidates = dilate_mask(&inner_mask, w, h, if is_display_header { 2 } else { 1 });
    let mut outer_fringe_mask = vec![false; total_px];
    let mut cover_mask = vec![false; total_px];

    for y in 0..h {
        for x in 0..w {
            let idx = (y * w + x) as usize;
            if inner_mask[idx] {
                cover_mask[idx] = true;
            } else if outer_candidates[idx] {
                let px = work_patch.get_pixel(x, y);
                let px_luma = px[0] as f32 * 0.299 + px[1] as f32 * 0.587 + px[2] as f32 * 0.114;
                let is_shadow_fringe = is_light_text_on_dark_bg
                    && px_luma + (if is_display_header { 1.5 } else { 5.0 }) < bg_luma;
                if color_delta_sq(px, &bg) > fringe_thresh || is_shadow_fringe {
                    outer_fringe_mask[idx] = true;
                    cover_mask[idx] = true;
                }
            }
        }
    }

    // 4. Shadow-Proof Onion-Peel Inpainting:
    // Propagates clean local background inward from unmasked pixels around each letter.
    let mut active_mask = cover_mask.clone();
    let offsets = [
        (-1i32, 0i32, 2u32),
        (1, 0, 2),
        (0, -1, 2),
        (0, 1, 2),
        (-1, -1, 1),
        (1, -1, 1),
        (-1, 1, 1),
        (1, 1, 1),
    ];
    let max_layers = (w.min(h) as usize).clamp(16, 96);

    for _layer in 0..max_layers {
        let mut next_mask = active_mask.clone();
        let mut any_changed = false;

        for y in 0..h {
            for x in 0..w {
                let idx = (y * w + x) as usize;
                if !active_mask[idx] {
                    continue;
                }

                let mut r_sum = 0u32;
                let mut g_sum = 0u32;
                let mut b_sum = 0u32;
                let mut weight_sum = 0u32;

                for &(dx, dy, weight) in &offsets {
                    let nx = x as i32 + dx;
                    let ny = y as i32 + dy;
                    if nx >= 0 && nx < w as i32 && ny >= 0 && ny < h as i32 {
                        let n_idx = (ny as u32 * w + nx as u32) as usize;
                        if !active_mask[n_idx] {
                            let p = work_patch.get_pixel(nx as u32, ny as u32);
                            let n_luma =
                                p[0] as f32 * 0.299 + p[1] as f32 * 0.587 + p[2] as f32 * 0.114;
                            let is_residual_shadow = is_light_text_on_dark_bg
                                && n_luma + (if is_display_header { 1.5 } else { 6.0 }) < bg_luma;
                            let sample_px = if is_residual_shadow { bg } else { *p };
                            r_sum += (sample_px[0] as u32) * weight;
                            g_sum += (sample_px[1] as u32) * weight;
                            b_sum += (sample_px[2] as u32) * weight;
                            weight_sum += weight;
                        }
                    }
                }

                if let Some(r_avg) = r_sum.checked_div(weight_sum) {
                    work_patch.put_pixel(
                        x,
                        y,
                        Rgba([
                            r_avg as u8,
                            (g_sum / weight_sum) as u8,
                            (b_sum / weight_sum) as u8,
                            255,
                        ]),
                    );
                    next_mask[idx] = false;
                    any_changed = true;
                }
            }
        }

        active_mask = next_mask;
        if !any_changed {
            break;
        }
    }

    // Fallback for any deep interior stroke pixels not reached by onion-peel
    for y in 0..h {
        for x in 0..w {
            let idx = (y * w + x) as usize;
            if active_mask[idx] {
                work_patch.put_pixel(x, y, Rgba([bg_color[0], bg_color[1], bg_color[2], 255]));
            }
        }
    }

    // 5. Smooth inside the covered letter strokes for seamless local blending
    smooth_inpainted_region(&mut work_patch, &cover_mask, w, h);

    // 6. Build alpha-masked output patch:
    // ONLY detected letter pixels get covered (alpha 255 / 215); all background and inter-letter gaps get alpha = 0!
    let mut out_patch = RgbaImage::new(w, h);
    for y in 0..h {
        for x in 0..w {
            let idx = (y * w + x) as usize;
            if inner_mask[idx] {
                let p = work_patch.get_pixel(x, y);
                out_patch.put_pixel(x, y, Rgba([p[0], p[1], p[2], 255]));
            } else if outer_fringe_mask[idx] {
                let p = work_patch.get_pixel(x, y);
                out_patch.put_pixel(x, y, Rgba([p[0], p[1], p[2], 215]));
            } else {
                out_patch.put_pixel(x, y, Rgba([0, 0, 0, 0]));
            }
        }
    }

    (inpaint_rect, out_patch)
}

/// Converts an in-memory RgbaImage patch into a base64 PNG data URL.
pub fn patch_to_png_data_url(patch: &RgbaImage) -> Option<String> {
    use std::io::Cursor;
    let mut buf = Cursor::new(Vec::new());
    patch.write_to(&mut buf, image::ImageFormat::Png).ok()?;
    let encoded = base64::engine::general_purpose::STANDARD.encode(buf.into_inner());
    Some(format!("data:image/png;base64,{}", encoded))
}
