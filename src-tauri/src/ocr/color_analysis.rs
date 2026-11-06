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
        candidate_pixels.sort_by(|a, b| b.3.partial_cmp(&a.3).unwrap_or(std::cmp::Ordering::Equal));
        let take_count = ((candidate_pixels.len() * 35) / 100).max(1);
        let mut sr: u64 = 0;
        let mut sg: u64 = 0;
        let mut sb: u64 = 0;
        for c in &candidate_pixels[..take_count] {
            sr += c.0 as u64;
            sg += c.1 as u64;
            sb += c.2 as u64;
        }
        let count = take_count as u64;
        ((sr / count) as u8, (sg / count) as u8, (sb / count) as u8)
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

// Samples core text color within a given box against background luminance
fn sample_box_text_color(
    img: &image::DynamicImage,
    img_w: u32,
    img_h: u32,
    lx: u32,
    ly: u32,
    lw: u32,
    lh: u32,
    bg_lum: f32,
    is_dark_bg: bool,
) -> Option<((u8, u8, u8), u32)> {
    let mut candidates: Vec<(u8, u8, u8, f32)> = Vec::new();
    for y in ly..(ly + lh).min(img_h) {
        for x in lx..(lx + lw).min(img_w) {
            let p = img.get_pixel(x, y);
            if p[3] < 64 {
                continue;
            }
            let lum = 0.299 * (p[0] as f32) + 0.587 * (p[1] as f32) + 0.114 * (p[2] as f32);
            let contrast = if is_dark_bg { lum - bg_lum } else { bg_lum - lum };
            if contrast > 16.0 {
                candidates.push((p[0], p[1], p[2], contrast));
            }
        }
    }

    if candidates.is_empty() {
        return None;
    }

    // Sort by contrast and take top 35% core glyph pixels to avoid edge blur
    candidates.sort_by(|a, b| b.3.partial_cmp(&a.3).unwrap_or(std::cmp::Ordering::Equal));
    let take_count = ((candidates.len() * 35) / 100).max(1);
    let mut sr: u64 = 0;
    let mut sg: u64 = 0;
    let mut sb: u64 = 0;

    for c in &candidates[..take_count] {
        sr += c.0 as u64;
        sg += c.1 as u64;
        sb += c.2 as u64;
    }

    let count = take_count as u64;
    Some((((sr / count) as u8, (sg / count) as u8, (sb / count) as u8), count as u32))
}

/// Enriches each detected line with exact local background color, foreground text color,
/// secondary accent/link color, estimated font size, and boldness.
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

        // 2. Word-level text color sampling & clustering
        let mut word_colors: Vec<((u8, u8, u8), usize)> = Vec::new();

        if !line.words.is_empty() {
            for w in line.words.iter_mut() {
                let wx = (w.x.max(0) as u32).min(img_w.saturating_sub(1));
                let wy = (w.y.max(0) as u32).min(img_h.saturating_sub(1));
                let ww = w.width.min(img_w.saturating_sub(wx)).max(1);
                let wh = w.height.min(img_h.saturating_sub(wy)).max(1);
                let char_len = w.text.trim().chars().count().max(1);

                if let Some((color, _count)) = sample_box_text_color(
                    &img, img_w, img_h, wx, wy, ww, wh, bg_lum, is_dark_bg
                ) {
                    w.color = Some(format!("#{:02x}{:02x}{:02x}", color.0, color.1, color.2));
                    word_colors.push((color, char_len));
                }
            }
        }

        let (dominant_rgb, accent_rgb) = if !word_colors.is_empty() {
            struct ColorCluster {
                r: u64,
                g: u64,
                b: u64,
                chars: usize,
                rep: (u8, u8, u8),
            }
            let mut clusters: Vec<ColorCluster> = Vec::new();

            for (color, chars) in word_colors {
                let mut matched = false;
                for cl in &mut clusters {
                    let dist = (cl.rep.0 as i32 - color.0 as i32).abs()
                        + (cl.rep.1 as i32 - color.1 as i32).abs()
                        + (cl.rep.2 as i32 - color.2 as i32).abs();
                    if dist <= 45 {
                        cl.r += (color.0 as u64) * (chars as u64);
                        cl.g += (color.1 as u64) * (chars as u64);
                        cl.b += (color.2 as u64) * (chars as u64);
                        cl.chars += chars;
                        matched = true;
                        break;
                    }
                }
                if !matched {
                    clusters.push(ColorCluster {
                        r: (color.0 as u64) * (chars as u64),
                        g: (color.1 as u64) * (chars as u64),
                        b: (color.2 as u64) * (chars as u64),
                        chars,
                        rep: color,
                    });
                }
            }

            // Largest cluster by character length is DOMINANT
            clusters.sort_by(|a, b| b.chars.cmp(&a.chars));

            let dom = &clusters[0];
            let dom_rgb = (
                (dom.r / dom.chars as u64) as u8,
                (dom.g / dom.chars as u64) as u8,
                (dom.b / dom.chars as u64) as u8,
            );

            // If a distinct secondary cluster exists (e.g. blue link #388bfd or #number token)
            let acc_rgb = if clusters.len() > 1 {
                let sec = &clusters[1];
                let dist = (dom_rgb.0 as i32 - sec.rep.0 as i32).abs()
                    + (dom_rgb.1 as i32 - sec.rep.1 as i32).abs()
                    + (dom_rgb.2 as i32 - sec.rep.2 as i32).abs();
                if dist > 35 {
                    Some((
                        (sec.r / sec.chars as u64) as u8,
                        (sec.g / sec.chars as u64) as u8,
                        (sec.b / sec.chars as u64) as u8,
                    ))
                } else {
                    None
                }
            } else {
                None
            };

            (dom_rgb, acc_rgb)
        } else if let Some((color, _count)) = sample_box_text_color(
            &img, img_w, img_h, lx, ly, lw, lh, bg_lum, is_dark_bg
        ) {
            (color, None)
        } else if is_dark_bg {
            ((240, 246, 252), None)
        } else {
            ((31, 35, 40), None)
        };

        // 3. Build pixel-verified color spans from words
        let mut color_spans: Vec<super::trait_def::ColorSpan> = Vec::new();
        for w in &line.words {
            if let Some(col) = &w.color {
                let is_accent = if let Some(acc) = &accent_rgb {
                    if let (Ok(r), Ok(g), Ok(b)) = (
                        u8::from_str_radix(&col[1..3], 16),
                        u8::from_str_radix(&col[3..5], 16),
                        u8::from_str_radix(&col[5..7], 16),
                    ) {
                        let dist = (acc.0 as i32 - r as i32).abs()
                            + (acc.1 as i32 - g as i32).abs()
                            + (acc.2 as i32 - b as i32).abs();
                        dist <= 35
                    } else {
                        false
                    }
                } else {
                    false
                };

                if let Some(last_span) = color_spans.last_mut() {
                    if last_span.color == *col && last_span.is_accent == is_accent {
                        last_span.text.push(' ');
                        last_span.text.push_str(&w.text);
                        continue;
                    }
                }
                color_spans.push(super::trait_def::ColorSpan {
                    text: w.text.clone(),
                    color: col.clone(),
                    is_accent,
                });
            }
        }
        if !color_spans.is_empty() {
            line.color_spans = Some(color_spans);
        }

        // 4. Compute font size & boldness
        let font_size = ((lh as f32) * 0.72).round().max(10.0).min(48.0) as u32;

        line.bg_color = Some(format!("#{:02x}{:02x}{:02x}", bg_r, bg_g, bg_b));
        line.text_color = Some(format!("#{:02x}{:02x}{:02x}", dominant_rgb.0, dominant_rgb.1, dominant_rgb.2));
        line.accent_color = accent_rgb.map(|a| format!("#{:02x}{:02x}{:02x}", a.0, a.1, a.2));
        line.font_size = Some(font_size);
        line.is_bold = Some(false);
    }

    // 4. Normalize font sizes & secondary text colors across lines in table/list blocks
    if lines.len() >= 3 {
        // Font size normalization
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

        // Secondary text color harmonization (commit messages / timestamps):
        // Collect luminance of lines with muted gray colors (lum between 80 and 150)
        let mut muted_lines: Vec<(usize, u8, u8, u8, f32)> = Vec::new();
        for (i, l) in lines.iter().enumerate() {
            if let Some(hex) = &l.text_color {
                if hex.len() == 7 && hex.starts_with('#') {
                    if let (Ok(r), Ok(g), Ok(b)) = (
                        u8::from_str_radix(&hex[1..3], 16),
                        u8::from_str_radix(&hex[3..5], 16),
                        u8::from_str_radix(&hex[5..7], 16),
                    ) {
                        let lum = 0.299 * (r as f32) + 0.587 * (g as f32) + 0.114 * (b as f32);
                        if lum >= 80.0 && lum <= 155.0 {
                            muted_lines.push((i, r, g, b, lum));
                        }
                    }
                }
            }
        }

        // If there are multiple muted secondary lines (like commit messages in a table),
        // normalize them to the median color so that row-to-row jitter is completely eliminated!
        if muted_lines.len() >= 2 {
            muted_lines.sort_by(|a, b| a.4.partial_cmp(&b.4).unwrap_or(std::cmp::Ordering::Equal));
            let median_idx = muted_lines.len() / 2;
            let med = muted_lines[median_idx];
            let target_hex = format!("#{:02x}{:02x}{:02x}", med.1, med.2, med.3);
            for &(orig_idx, _r, _g, _b, _lum) in &muted_lines {
                lines[orig_idx].text_color = Some(target_hex.clone());
            }
        }
    }
}
