use super::trait_def::{DetectedLine, TextColorProfile};
use image::GenericImageView;

pub fn analyze_image_colors(image_bytes: &[u8]) -> Option<TextColorProfile> {
    let img = image::load_from_memory(image_bytes).ok()?;
    let (width, height) = img.dimensions();
    if width == 0 || height == 0 {
        return None;
    }

    // Collect border pixels (sample background color)
    let mut bg_samples: Vec<(u8, u8, u8)> = Vec::new();

    // Sample top and bottom edges
    for x in 0..width {
        let p_top = img.get_pixel(x, 0);
        let p_bot = img.get_pixel(x, height - 1);
        if p_top[3] > 64 {
            bg_samples.push((p_top[0], p_top[1], p_top[2]));
        }
        if p_bot[3] > 64 {
            bg_samples.push((p_bot[0], p_bot[1], p_bot[2]));
        }
    }
    // Sample left and right edges
    for y in 0..height {
        let p_left = img.get_pixel(0, y);
        let p_right = img.get_pixel(width - 1, y);
        if p_left[3] > 64 {
            bg_samples.push((p_left[0], p_left[1], p_left[2]));
        }
        if p_right[3] > 64 {
            bg_samples.push((p_right[0], p_right[1], p_right[2]));
        }
    }

    let (avg_bg_r, avg_bg_g, avg_bg_b) = if !bg_samples.is_empty() {
        // Discard 20% extremes by luminance to eliminate noise
        bg_samples.sort_by(|a, b| {
            let la = 0.299 * (a.0 as f32) + 0.587 * (a.1 as f32) + 0.114 * (a.2 as f32);
            let lb = 0.299 * (b.0 as f32) + 0.587 * (b.1 as f32) + 0.114 * (b.2 as f32);
            la.partial_cmp(&lb).unwrap_or(std::cmp::Ordering::Equal)
        });
        let start = bg_samples.len() * 2 / 10;
        let end = (bg_samples.len() * 8 / 10).max(start + 1);
        let slice = &bg_samples[start..end];
        let mut sr: u64 = 0;
        let mut sg: u64 = 0;
        let mut sb: u64 = 0;
        for p in slice {
            sr += p.0 as u64;
            sg += p.1 as u64;
            sb += p.2 as u64;
        }
        let len = slice.len() as u64;
        ((sr / len) as u8, (sg / len) as u8, (sb / len) as u8)
    } else {
        (18, 20, 26)
    };

    // Luminance of background (Rec. 601)
    let bg_lum = 0.299 * (avg_bg_r as f32) + 0.587 * (avg_bg_g as f32) + 0.114 * (avg_bg_b as f32);
    let is_dark_bg = bg_lum < 128.0;

    // Sample high-contrast text pixels
    let mut candidate_pixels: Vec<(u8, u8, u8, f32)> = Vec::new();

    let x_start = (width / 10).min(width - 1);
    let x_end = (width - x_start).max(x_start + 1);
    let y_start = (height / 10).min(height - 1);
    let y_end = (height - y_start).max(y_start + 1);

    for y in y_start..y_end {
        for x in x_start..x_end {
            let p = img.get_pixel(x, y);
            if p[3] < 64 {
                continue;
            }
            let lum = 0.299 * (p[0] as f32) + 0.587 * (p[1] as f32) + 0.114 * (p[2] as f32);
            let contrast = (lum - bg_lum).abs();

            if (is_dark_bg && lum > bg_lum + 25.0) || (!is_dark_bg && lum < bg_lum - 25.0) {
                candidate_pixels.push((p[0], p[1], p[2], contrast));
            }
        }
    }

    let (text_r, text_g, text_b) = if !candidate_pixels.is_empty() {
        // Find max contrast and average only top 30% core text pixels
        let mut max_contrast: f32 = 0.0;
        for c in &candidate_pixels {
            if c.3 > max_contrast {
                max_contrast = c.3;
            }
        }
        let thresh = max_contrast * 0.70;
        let mut sr: u64 = 0;
        let mut sg: u64 = 0;
        let mut sb: u64 = 0;
        let mut count: u64 = 0;
        for c in &candidate_pixels {
            if c.3 >= thresh {
                sr += c.0 as u64;
                sg += c.1 as u64;
                sb += c.2 as u64;
                count += 1;
            }
        }

        if count > 0 {
            ((sr / count) as u8, (sg / count) as u8, (sb / count) as u8)
        } else if is_dark_bg {
            (240, 246, 252)
        } else {
            (31, 35, 40)
        }
    } else if is_dark_bg {
        (240, 246, 252)
    } else {
        (31, 35, 40)
    };

    let stroke_color = if is_dark_bg {
        "#000000".to_string()
    } else {
        "#ffffff".to_string()
    };

    Some(TextColorProfile {
        text_color: format!("#{:02x}{:02x}{:02x}", text_r, text_g, text_b),
        bg_color: format!("#{:02x}{:02x}{:02x}", avg_bg_r, avg_bg_g, avg_bg_b),
        stroke_color,
        is_dark_bg,
    })
}

/// Enriches each detected line with exact local background color, foreground text color,
/// estimated font size, and boldness detected directly from the captured image region.
pub fn enrich_lines_with_style(image_bytes: &[u8], lines: &mut [DetectedLine]) {
    if lines.is_empty() {
        return;
    }

    let img = match image::load_from_memory(image_bytes) {
        Ok(i) => i,
        Err(_) => return,
    };
    let (img_w, img_h) = img.dimensions();
    if img_w == 0 || img_h == 0 {
        return;
    }

    for line in lines.iter_mut() {
        let lx = (line.x.max(0) as u32).min(img_w.saturating_sub(1));
        let ly = (line.y.max(0) as u32).min(img_h.saturating_sub(1));
        let lw = line.width.min(img_w.saturating_sub(lx)).max(1);
        let lh = line.height.min(img_h.saturating_sub(ly)).max(1);

        // 1. Sample background color in the 2px margin around the bounding box
        let mut bg_samples: Vec<(u8, u8, u8)> = Vec::new();

        // Top margin (1-2px above)
        if ly > 0 {
            let y_top_start = ly.saturating_sub(2);
            for y in y_top_start..ly {
                for x in lx..(lx + lw).min(img_w) {
                    let p = img.get_pixel(x, y);
                    if p[3] > 64 {
                        bg_samples.push((p[0], p[1], p[2]));
                    }
                }
            }
        }

        // Bottom margin (1-2px below)
        let y_bot_start = ly + lh;
        let y_bot_end = (ly + lh + 2).min(img_h);
        for y in y_bot_start..y_bot_end {
            for x in lx..(lx + lw).min(img_w) {
                let p = img.get_pixel(x, y);
                if p[3] > 64 {
                    bg_samples.push((p[0], p[1], p[2]));
                }
            }
        }

        // Left margin (1-3px left)
        if lx > 0 {
            let x_left_start = lx.saturating_sub(3);
            for x in x_left_start..lx {
                for y in ly..(ly + lh).min(img_h) {
                    let p = img.get_pixel(x, y);
                    if p[3] > 64 {
                        bg_samples.push((p[0], p[1], p[2]));
                    }
                }
            }
        }

        // Right margin (1-3px right)
        let x_right_start = lx + lw;
        let x_right_end = (lx + lw + 3).min(img_w);
        for x in x_right_start..x_right_end {
            for y in ly..(ly + lh).min(img_h) {
                let p = img.get_pixel(x, y);
                if p[3] > 64 {
                    bg_samples.push((p[0], p[1], p[2]));
                }
            }
        }

        // Compute median / trimmed average background color
        let (bg_r, bg_g, bg_b) = if !bg_samples.is_empty() {
            bg_samples.sort_by(|a, b| {
                let la = 0.299 * (a.0 as f32) + 0.587 * (a.1 as f32) + 0.114 * (a.2 as f32);
                let lb = 0.299 * (b.0 as f32) + 0.587 * (b.1 as f32) + 0.114 * (b.2 as f32);
                la.partial_cmp(&lb).unwrap_or(std::cmp::Ordering::Equal)
            });
            let start = bg_samples.len() * 2 / 10;
            let end = (bg_samples.len() * 8 / 10).max(start + 1);
            let slice = &bg_samples[start..end];
            let mut sr: u64 = 0;
            let mut sg: u64 = 0;
            let mut sb: u64 = 0;
            for p in slice {
                sr += p.0 as u64;
                sg += p.1 as u64;
                sb += p.2 as u64;
            }
            let len = slice.len() as u64;
            ((sr / len) as u8, (sg / len) as u8, (sb / len) as u8)
        } else {
            (16, 20, 26)
        };

        let bg_lum = 0.299 * (bg_r as f32) + 0.587 * (bg_g as f32) + 0.114 * (bg_b as f32);
        let is_dark_bg = bg_lum < 128.0;

        // 2. Sample text pixels inside the line box
        let mut candidates: Vec<(u8, u8, u8, f32)> = Vec::new();
        for y in ly..(ly + lh).min(img_h) {
            for x in lx..(lx + lw).min(img_w) {
                let p = img.get_pixel(x, y);
                if p[3] < 64 {
                    continue;
                }
                let lum = 0.299 * (p[0] as f32) + 0.587 * (p[1] as f32) + 0.114 * (p[2] as f32);
                let contrast = if is_dark_bg { lum - bg_lum } else { bg_lum - lum };
                if contrast > 20.0 {
                    candidates.push((p[0], p[1], p[2], contrast));
                }
            }
        }

        let (text_r, text_g, text_b) = if !candidates.is_empty() {
            let mut max_contrast: f32 = 0.0;
            for c in &candidates {
                if c.3 > max_contrast {
                    max_contrast = c.3;
                }
            }

            // Core text pixels (top 30% contrast, avoiding anti-aliasing edge blur)
            let threshold = max_contrast * 0.70;
            let mut sr: u64 = 0;
            let mut sg: u64 = 0;
            let mut sb: u64 = 0;
            let mut count: u64 = 0;

            for c in &candidates {
                if c.3 >= threshold {
                    sr += c.0 as u64;
                    sg += c.1 as u64;
                    sb += c.2 as u64;
                    count += 1;
                }
            }

            if count > 0 {
                ((sr / count) as u8, (sg / count) as u8, (sb / count) as u8)
            } else if is_dark_bg {
                (240, 246, 252)
            } else {
                (31, 35, 40)
            }
        } else if is_dark_bg {
            (240, 246, 252)
        } else {
            (31, 35, 40)
        };

        // 3. Compute font size & boldness
        let font_size = ((lh as f32) * 0.72).round().max(10.0).min(48.0) as u32;
        let is_bold = if !candidates.is_empty() && (lw * lh) > 0 {
            let density = (candidates.len() as f32) / ((lw * lh) as f32);
            density > 0.45
        } else {
            false
        };

        line.bg_color = Some(format!("#{:02x}{:02x}{:02x}", bg_r, bg_g, bg_b));
        line.text_color = Some(format!("#{:02x}{:02x}{:02x}", text_r, text_g, text_b));
        line.font_size = Some(font_size);
        line.is_bold = Some(is_bold);
    }

    // 4. Normalize font sizes across lines in table/list blocks
    // If lines belong to the same block (3+ lines), snap font sizes within 3px of median
    // to prevent jitter between rows that have or lack ascenders/descenders.
    if lines.len() >= 3 {
        let mut font_sizes: Vec<u32> = lines.iter().filter_map(|l| l.font_size).collect();
        if !font_sizes.is_empty() {
            font_sizes.sort_unstable();
            let median_font = font_sizes[font_sizes.len() / 2];
            for l in lines.iter_mut() {
                if let Some(fs) = l.font_size {
                    if (fs as i32 - median_font as i32).abs() <= 3 {
                        l.font_size = Some(median_font);
                    }
                }
            }
        }
    }
}
