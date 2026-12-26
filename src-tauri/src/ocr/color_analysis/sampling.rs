use crate::ocr::trait_def::TextColorProfile;
use image::GenericImageView;

#[derive(Debug, Clone, Copy)]
pub struct ImageBoxRegion {
    pub img_w: u32,
    pub img_h: u32,
    pub lx: u32,
    pub ly: u32,
    pub lw: u32,
    pub lh: u32,
}

#[derive(Debug, Clone, Copy)]
pub(super) struct BoxLuminanceContext {
    pub bg_lum: f32,
    pub is_dark_bg: bool,
}

pub(crate) fn rgb_luminance(rgb: (u8, u8, u8)) -> f32 {
    0.299 * (rgb.0 as f32) + 0.587 * (rgb.1 as f32) + 0.114 * (rgb.2 as f32)
}

pub(super) fn trimmed_mean_rgb(
    samples: &mut [(u8, u8, u8)],
    fallback: (u8, u8, u8),
) -> (u8, u8, u8) {
    if samples.is_empty() {
        return fallback;
    }
    samples.sort_by(|a, b| {
        rgb_luminance(*a)
            .partial_cmp(&rgb_luminance(*b))
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    let start = samples.len() * 2 / 10;
    let end = (samples.len() * 8 / 10).max(start + 1);
    let slice = &samples[start..end];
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
}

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

    let (avg_bg_r, avg_bg_g, avg_bg_b) = trimmed_mean_rgb(&mut bg_samples, (18, 20, 26));

    let bg_lum = rgb_luminance((avg_bg_r, avg_bg_g, avg_bg_b));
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
            let lum = rgb_luminance((p[0], p[1], p[2]));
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

/// Samples core text color within a given box against background luminance.
pub(super) fn sample_box_text_color(
    img: &image::DynamicImage,
    region: ImageBoxRegion,
    lum_ctx: BoxLuminanceContext,
) -> Option<((u8, u8, u8), u32)> {
    let ImageBoxRegion {
        img_w,
        img_h,
        lx,
        ly,
        lw,
        lh,
    } = region;
    let BoxLuminanceContext { bg_lum, is_dark_bg } = lum_ctx;
    let mut candidates: Vec<(u8, u8, u8, f32)> = Vec::new();
    for y in ly..(ly + lh).min(img_h) {
        for x in lx..(lx + lw).min(img_w) {
            let p = img.get_pixel(x, y);
            if p[3] < 64 {
                continue;
            }
            let lum = rgb_luminance((p[0], p[1], p[2]));
            let contrast = if is_dark_bg {
                lum - bg_lum
            } else {
                bg_lum - lum
            };
            if contrast > 16.0 {
                candidates.push((p[0], p[1], p[2], contrast));
            }
        }
    }

    if candidates.is_empty() {
        return None;
    }

    // Sort by contrast and take top 20% core glyph pixels to avoid edge blur
    candidates.sort_by(|a, b| b.3.partial_cmp(&a.3).unwrap_or(std::cmp::Ordering::Equal));
    let take_count = ((candidates.len() * 20) / 100).max(1);
    let mut sr: u64 = 0;
    let mut sg: u64 = 0;
    let mut sb: u64 = 0;

    for c in &candidates[..take_count] {
        sr += c.0 as u64;
        sg += c.1 as u64;
        sb += c.2 as u64;
    }

    let count = take_count as u64;
    Some((
        ((sr / count) as u8, (sg / count) as u8, (sb / count) as u8),
        count as u32,
    ))
}

pub(crate) fn parse_hex_color(hex: &str) -> Option<(u8, u8, u8)> {
    let hex = hex.trim();
    if hex.len() == 7 && hex.starts_with('#') {
        let r = u8::from_str_radix(&hex[1..3], 16).ok()?;
        let g = u8::from_str_radix(&hex[3..5], 16).ok()?;
        let b = u8::from_str_radix(&hex[5..7], 16).ok()?;
        Some((r, g, b))
    } else {
        None
    }
}

pub(super) fn color_dist_rgb(c1: (u8, u8, u8), c2: (u8, u8, u8)) -> i32 {
    (c1.0 as i32 - c2.0 as i32).abs()
        + (c1.1 as i32 - c2.1 as i32).abs()
        + (c1.2 as i32 - c2.2 as i32).abs()
}

/// Detects local container background fill (e.g. for pill badges, buttons, tags)
/// by analyzing dominant color clusters directly within the bounding box interior.
pub(super) fn sample_box_background_color(
    img: &image::DynamicImage,
    region: ImageBoxRegion,
    outer_bg: (u8, u8, u8),
) -> (u8, u8, u8) {
    let ImageBoxRegion {
        img_w,
        img_h,
        lx,
        ly,
        lw,
        lh,
    } = region;
    if lw == 0 || lh == 0 {
        return outer_bg;
    }

    let step_x = ((lw / 35).max(1)) as usize;
    let step_y = ((lh / 25).max(1)) as usize;

    struct BgCluster {
        r_sum: u64,
        g_sum: u64,
        b_sum: u64,
        count: usize,
        rep: (u8, u8, u8),
    }

    let mut clusters: Vec<BgCluster> = Vec::new();
    let max_y = (ly + lh).min(img_h);
    let max_x = (lx + lw).min(img_w);
    let mut total_samples = 0usize;

    for y in (ly..max_y).step_by(step_y) {
        for x in (lx..max_x).step_by(step_x) {
            let p = img.get_pixel(x, y);
            if p[3] < 64 {
                continue;
            }
            total_samples += 1;
            let rgb = (p[0], p[1], p[2]);
            let mut matched = false;
            for c in &mut clusters {
                if color_dist_rgb(c.rep, rgb) <= 24 {
                    c.r_sum += rgb.0 as u64;
                    c.g_sum += rgb.1 as u64;
                    c.b_sum += rgb.2 as u64;
                    c.count += 1;
                    matched = true;
                    break;
                }
            }
            if !matched {
                clusters.push(BgCluster {
                    r_sum: rgb.0 as u64,
                    g_sum: rgb.1 as u64,
                    b_sum: rgb.2 as u64,
                    count: 1,
                    rep: rgb,
                });
            }
        }
    }

    if total_samples == 0 {
        return outer_bg;
    }

    clusters.sort_by_key(|c| std::cmp::Reverse(c.count));

    if let Some(dominant) = clusters.first() {
        let fill_pct = dominant.count * 100 / total_samples;
        // Dominant fill must cover a significant portion of the box interior (>= 38%) and at least 10 samples
        if fill_pct >= 38 && dominant.count >= 10 {
            let dom_color = (
                (dominant.r_sum / dominant.count as u64) as u8,
                (dominant.g_sum / dominant.count as u64) as u8,
                (dominant.b_sum / dominant.count as u64) as u8,
            );

            let dom_lum = rgb_luminance(dom_color);
            let outer_lum = rgb_luminance(outer_bg);

            // Reject high-contrast text glyph strokes falsely identified as background:
            // (e.g. white text pixels on a dark/metallic surface, or black text on light surface)
            let is_text_glyph =
                (outer_lum < 125.0 && dom_lum > 145.0) || (outer_lum > 135.0 && dom_lum < 75.0);

            if !is_text_glyph && color_dist_rgb(dom_color, outer_bg) > 35 {
                return dom_color;
            }
        }
    }

    outer_bg
}

#[derive(Debug, Clone, Copy)]
pub struct MeasuredTypography {
    pub line_count: usize,
    pub font_size: u32,
    pub is_bold: bool,
    pub is_header: bool,
}

/// Measures physical glyph typography directly from image pixels using Horizontal Projection Profile (HPP).
/// Detects physical text bands, line counts, cap-height, stroke fill factor (bold), and header scale without guessing.
pub fn measure_block_typography_from_image(
    img: &image::DynamicImage,
    region: ImageBoxRegion,
    bg_lum: f32,
    is_dark_bg: bool,
) -> MeasuredTypography {
    let ImageBoxRegion {
        img_w,
        img_h,
        lx,
        ly,
        lw,
        lh,
    } = region;
    if lw == 0 || lh == 0 {
        return MeasuredTypography {
            line_count: 1,
            font_size: 14,
            is_bold: false,
            is_header: false,
        };
    }

    let max_y = (ly + lh).min(img_h);
    let max_x = (lx + lw).min(img_w);
    let actual_h = (max_y - ly) as usize;
    let actual_w = (max_x - lx) as usize;

    if actual_h == 0 || actual_w == 0 {
        return MeasuredTypography {
            line_count: 1,
            font_size: 14,
            is_bold: false,
            is_header: false,
        };
    }

    let mut row_counts: Vec<u32> = vec![0; actual_h];
    let contrast_threshold = 18.0;

    for (r_idx, y) in (ly..max_y).enumerate() {
        let mut count = 0u32;
        for x in lx..max_x {
            let p = img.get_pixel(x, y);
            if p[3] < 64 {
                continue;
            }
            let lum = rgb_luminance((p[0], p[1], p[2]));
            let contrast = if is_dark_bg {
                lum - bg_lum
            } else {
                bg_lum - lum
            };
            if contrast > contrast_threshold {
                count += 1;
            }
        }
        row_counts[r_idx] = count;
    }

    let max_density = *row_counts.iter().max().unwrap_or(&0);
    if max_density == 0 {
        return MeasuredTypography {
            line_count: 1,
            font_size: 14,
            is_bold: false,
            is_header: false,
        };
    }

    // Noise filter: row must have at least 8% of peak density
    let min_density = (max_density * 8 / 100).max(2);

    let mut bands: Vec<(usize, usize, u32)> = Vec::new();
    let mut current_start: Option<usize> = None;
    let mut current_peak = 0u32;

    for (r, &count) in row_counts.iter().enumerate() {
        if count >= min_density {
            if current_start.is_none() {
                current_start = Some(r);
                current_peak = count;
            } else if count > current_peak {
                current_peak = count;
            }
        } else if let Some(start) = current_start.take() {
            let band_h = r - start;
            if band_h >= 5 {
                bands.push((start, r, current_peak));
            }
            current_peak = 0;
        }
    }
    if let Some(start) = current_start.take() {
        let band_h = actual_h - start;
        if band_h >= 5 {
            bands.push((start, actual_h, current_peak));
        }
    }

    let line_count = if actual_h <= 32 {
        1
    } else {
        bands.len().max(1)
    };

    let avg_ink_h = if !bands.is_empty() {
        let sum_h: usize = bands.iter().map(|b| b.1 - b.0).sum();
        sum_h as f32 / bands.len() as f32
    } else {
        actual_h as f32
    };

    // In Latin/CJK digital typography, snap cap-height to typographic em-scale:
    // 7.5..8.5px -> 12px, 8.6..10.8px -> 14px (Universal body font), 10.9..12.8px -> 15px (Reddit/Medium),
    // 13.0..15.5px -> 18px (Subheadings), 16.0..20.0px -> 22px (H2), >= 21px -> 26-34px (H1)
    let calculated_font = if avg_ink_h <= 8.5 {
        12
    } else if avg_ink_h <= 10.8 {
        14 // Universal standard body font (GitHub, Discord, docs)
    } else if avg_ink_h <= 12.8 {
        15 // Reddit / Medium body font
    } else if avg_ink_h <= 15.0 {
        18 // Prominent item / subtitle
    } else if avg_ink_h <= 19.5 {
        22 // Section header
    } else if lh <= 28 || (line_count == 1 && lw <= 380 && lh <= 32) {
        // Elements in compact rows/sidebars cannot physically be 26-34px display fonts
        18
    } else {
        ((avg_ink_h / 0.76).round() as u32).clamp(24, 160)
    };

    // Detect Bold font: only for short labels/titles (line_count == 1), NEVER for long prose paragraphs
    let mut total_band_pixels = 0u64;
    let mut total_band_area = 0u64;
    for &(s, e, _) in &bands {
        let band_h = (e - s) as u64;
        let band_px: u64 = row_counts[s..e].iter().map(|&c| c as u64).sum();
        total_band_pixels += band_px;
        total_band_area += band_h * (actual_w as u64);
    }

    let fill_ratio = if total_band_area > 0 {
        total_band_pixels as f32 / total_band_area as f32
    } else {
        0.0
    };

    let is_header = line_count == 1 && avg_ink_h >= 19.0;
    // Long prose paragraphs are never bold; only short single-line badges/titles with heavy stroke fill are bold
    let is_bold = is_header || (fill_ratio > 0.48 && avg_ink_h >= 11.5 && line_count == 1);

    MeasuredTypography {
        line_count,
        font_size: calculated_font,
        is_bold,
        is_header,
    }
}
