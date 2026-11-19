use super::heuristics::{is_action_or_vote_bar, is_user_metadata_header};
use super::sampling::{
    color_dist_rgb, measure_block_typography_from_image, parse_hex_color,
    sample_box_background_color, sample_box_text_color,
};
use crate::ocr::trait_def::{ColorSpan, DetectedLine};
use image::GenericImageView;

/// Enriches each detected line with exact local background color, foreground text color,
/// secondary accent/link color, estimated font size, and boldness.
pub fn enrich_lines_with_style(image_bytes: &[u8], lines: &mut Vec<DetectedLine>) {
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

    // 0. Filter out icon / avatar noise (e.g. text inside circular icons, badges, or avatars):
    let handle_or_header_positions: Vec<(i32, i32)> = lines
        .iter()
        .filter(|l| {
            let t = l.text.trim();
            t.starts_with("r/")
                || t.starts_with("u/")
                || t.starts_with('@')
                || is_user_metadata_header(&l.text)
        })
        .map(|l| (l.x, l.y))
        .collect();

    lines.retain(|l| {
        let t = l.text.trim();
        // If line is small (width <= 55, height <= 50) and located 10..125px to the left of a username/handle
        // on approximately the same horizontal row (|y - hy| <= 28), it is text inside the avatar icon!
        let is_avatar_icon_noise = (l.width <= 55 && l.height <= 50)
            && handle_or_header_positions.iter().any(|&(hx, hy)| {
                (hx - (l.x + l.width as i32)) >= -10
                    && (hx - l.x) <= 125
                    && (l.y - hy).abs() <= 28
            })
            && (t.len() <= 12
                || t.ends_with("...")
                || t == "napi..."
                || t == "Ip"
                || t.chars().all(|c| !c.is_alphanumeric() || c.is_ascii_punctuation()));
        if is_avatar_icon_noise {
            return false;
        }

        let char_count = t.chars().count();
        if char_count == 1 {
            let ch = t.chars().next().unwrap();
            if (ch == 'o' || ch == 'O' || ch == '0' || ch == '@' || ch == 'C' || ch == '•' || ch == '·')
                && l.width >= 16
                && l.height >= 16
                && (l.width as f32 / l.height as f32) >= 0.70
                && (l.width as f32 / l.height as f32) <= 1.40
            {
                return false;
            }
        }
        true
    });

    // 1. First pass: Sample precise local background and word stroke colors for each raw line
    for line in lines.iter_mut() {
        let lx = (line.x.max(0) as u32).min(img_w.saturating_sub(1));
        let ly = (line.y.max(0) as u32).min(img_h.saturating_sub(1));
        let lw = line.width.min(img_w.saturating_sub(lx)).max(1);
        let lh = line.height.min(img_h.saturating_sub(ly)).max(1);

        // Sample background color in the 2-5px margin around the bounding box (avoiding antialiased text edge glow)
        let mut bg_samples: Vec<(u8, u8, u8)> = Vec::new();

        // Top margin (2-5px above)
        if ly > 1 {
            let y_top_start = ly.saturating_sub(5);
            let y_top_end = ly.saturating_sub(1);
            for y in y_top_start..y_top_end {
                for x in lx..(lx + lw).min(img_w) {
                    let p = img.get_pixel(x, y);
                    if p[3] > 64 {
                        bg_samples.push((p[0], p[1], p[2]));
                    }
                }
            }
        }

        // Bottom margin (2-5px below)
        let y_bot_start = (ly + lh + 1).min(img_h);
        let y_bot_end = (ly + lh + 5).min(img_h);
        for y in y_bot_start..y_bot_end {
            for x in lx..(lx + lw).min(img_w) {
                let p = img.get_pixel(x, y);
                if p[3] > 64 {
                    bg_samples.push((p[0], p[1], p[2]));
                }
            }
        }

        // Left margin (2-5px left)
        if lx > 1 {
            let x_left_start = lx.saturating_sub(5);
            let x_left_end = lx.saturating_sub(1);
            for x in x_left_start..x_left_end {
                for y in ly..(ly + lh).min(img_h) {
                    let p = img.get_pixel(x, y);
                    if p[3] > 64 {
                        bg_samples.push((p[0], p[1], p[2]));
                    }
                }
            }
        }

        // Right margin (2-5px right)
        let x_right_start = (lx + lw + 1).min(img_w);
        let x_right_end = (lx + lw + 5).min(img_w);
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

        let (bg_r, bg_g, bg_b) = sample_box_background_color(
            &img,
            img_w,
            img_h,
            lx,
            ly,
            lw,
            lh,
            (bg_r, bg_g, bg_b),
        );

        let bg_lum = 0.299 * (bg_r as f32) + 0.587 * (bg_g as f32) + 0.114 * (bg_b as f32);
        let is_dark_bg = bg_lum < 128.0;

        // Word-level text color sampling & clustering
        let mut word_colors: Vec<((u8, u8, u8), usize)> = Vec::new();

        if !line.words.is_empty() {
            for w in line.words.iter_mut() {
                let wx = (w.x.max(0) as u32).min(img_w.saturating_sub(1));
                let wy = (w.y.max(0) as u32).min(img_h.saturating_sub(1));
                let ww = w.width.min(img_w.saturating_sub(wx)).max(1);
                let wh = w.height.min(img_h.saturating_sub(wy)).max(1);
                let char_len = w.text.trim().chars().count().max(1);

                if let Some((color, _count)) =
                    sample_box_text_color(&img, img_w, img_h, wx, wy, ww, wh, bg_lum, is_dark_bg)
                {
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

            clusters.sort_by(|a, b| b.chars.cmp(&a.chars));

            let dom = &clusters[0];
            let dom_rgb = (
                (dom.r / dom.chars as u64) as u8,
                (dom.g / dom.chars as u64) as u8,
                (dom.b / dom.chars as u64) as u8,
            );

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
        } else if let Some((color, _count)) =
            sample_box_text_color(&img, img_w, img_h, lx, ly, lw, lh, bg_lum, is_dark_bg)
        {
            (color, None)
        } else if is_dark_bg {
            ((240, 246, 252), None)
        } else {
            ((31, 35, 40), None)
        };

        // Build pixel-verified color spans from words
        let mut color_spans: Vec<ColorSpan> = Vec::new();
        for w in &line.words {
            if let Some(col) = &w.color {
                let is_accent = if let Some(acc) = &accent_rgb {
                    if let Some((r, g, b)) = parse_hex_color(col) {
                        color_dist_rgb(*acc, (r, g, b)) <= 35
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
                color_spans.push(ColorSpan {
                    text: w.text.clone(),
                    color: col.clone(),
                    is_accent,
                });
            }
        }
        if !color_spans.is_empty() {
            line.color_spans = Some(color_spans);
        }

        line.bg_color = Some(format!("#{:02x}{:02x}{:02x}", bg_r, bg_g, bg_b));
        line.text_color = Some(format!(
            "#{:02x}{:02x}{:02x}",
            dominant_rgb.0, dominant_rgb.1, dominant_rgb.2
        ));
        line.accent_color = accent_rgb.map(|a| format!("#{:02x}{:02x}{:02x}", a.0, a.1, a.2));

        // Measure per-line typography before grouping so headers and body lines keep distinct roles
        if line.font_size.is_none() || line.is_bold.is_none() {
            let line_typo = measure_block_typography_from_image(
                &img,
                img_w,
                img_h,
                lx,
                ly,
                lw,
                lh,
                bg_lum,
                is_dark_bg,
            );
            if line.font_size.is_none() {
                line.font_size = Some(line_typo.font_size);
            }
            if line.is_bold.is_none() {
                line.is_bold = Some(line_typo.is_bold || line_typo.is_header);
            }
        }
    }

    // 2. Consolidate wrapped multi-line paragraphs and bullet items into unified blocks
    let rgba_img = img.to_rgba8();
    crate::ocr::layout_engine::group_lines_into_smart_blocks(&rgba_img, lines);

    // 3. Typographic Font Size & Header Detection measured directly from screenshot pixels
    for block in lines.iter_mut() {
        let lx = (block.x.max(0) as u32).min(img_w.saturating_sub(1));
        let ly = (block.y.max(0) as u32).min(img_h.saturating_sub(1));
        let lw = block.width.min(img_w.saturating_sub(lx)).max(1);
        let lh = block.height.min(img_h.saturating_sub(ly)).max(1);

        let bg_lum = if let Some(hex) = &block.bg_color {
            if let Some((r, g, b)) = parse_hex_color(hex) {
                0.299 * (r as f32) + 0.587 * (g as f32) + 0.114 * (b as f32)
            } else {
                128.0
            }
        } else {
            128.0
        };
        let is_dark_bg = bg_lum < 128.0;

        let typo = measure_block_typography_from_image(
            &img,
            img_w,
            img_h,
            lx,
            ly,
            lw,
            lh,
            bg_lum,
            is_dark_bg,
        );

        block.font_size = Some(typo.font_size);
        block.is_bold = Some(typo.is_bold || typo.is_header);
        block.line_count = Some(typo.line_count);

        // Action bars and metadata timestamps are always 12px normal UI controls
        if is_action_or_vote_bar(&block.text) || is_user_metadata_header(&block.text) {
            block.font_size = Some(12);
            block.is_bold = Some(false);
        }
    }

    // 4. Normalize font sizes across body lines in the same document
    if lines.len() >= 2 {
        let body_sizes: Vec<u32> = lines
            .iter()
            .filter(|b| b.font_size.unwrap_or(0) <= 17)
            .filter_map(|b| b.font_size)
            .collect();

        if body_sizes.len() >= 2 {
            let mut sorted = body_sizes.clone();
            sorted.sort_unstable();
            let median_font = sorted[sorted.len() / 2];

            for b in lines.iter_mut() {
                if b.font_size.unwrap_or(0) <= 17 {
                    if let Some(fs) = b.font_size {
                        if (fs as i32 - median_font as i32).abs() <= 2 {
                            b.font_size = Some(median_font);
                        }
                    }
                }
            }
        }

        // 5. Harmonize font sizes across horizontally adjacent toolbar/navbar items
        // E.g. top menu tabs: Code, Issues, Pull requests, Actions, Projects, Insights
        let mut y_clusters: Vec<Vec<usize>> = Vec::new();
        for i in 0..lines.len() {
            let mut matched = false;
            for cluster in &mut y_clusters {
                let first_y = lines[cluster[0]].y;
                if (lines[i].y - first_y).abs() <= 6 {
                    cluster.push(i);
                    matched = true;
                    break;
                }
            }
            if !matched {
                y_clusters.push(vec![i]);
            }
        }

        for cluster in y_clusters {
            // A horizontal toolbar/navbar has at least 3 horizontally separated items
            if cluster.len() >= 3 {
                let mut fonts: Vec<u32> = cluster
                    .iter()
                    .filter_map(|&idx| lines[idx].font_size)
                    .collect();
                if !fonts.is_empty() {
                    fonts.sort_unstable();
                    let median_font = fonts[fonts.len() / 2];
                    // If toolbar median is standard UI font (12-16px), enforce it across all items in the toolbar
                    if median_font <= 16 {
                        for &idx in &cluster {
                            lines[idx].font_size = Some(median_font);
                            lines[idx].is_bold = Some(false);
                        }
                    }
                }
            }
        }

        // Color harmonization: ONLY harmonize lines that already share very close chromatic hue (dist <= 30)
        // Never convert grey text into blue, or blue text into grey!
        for i in 0..lines.len() {
            let col_i = lines[i].text_color.as_deref().and_then(parse_hex_color);
            if let Some(c_i) = col_i {
                let mut cluster: Vec<usize> = vec![i];
                for j in (i + 1)..lines.len() {
                    if let Some(c_j) = lines[j].text_color.as_deref().and_then(parse_hex_color) {
                        if color_dist_rgb(c_i, c_j) <= 30 {
                            cluster.push(j);
                        }
                    }
                }
                if cluster.len() >= 3 {
                    let mut sum_r = 0u64;
                    let mut sum_g = 0u64;
                    let mut sum_b = 0u64;
                    for &idx in &cluster {
                        let (r, g, b) = parse_hex_color(lines[idx].text_color.as_ref().unwrap()).unwrap();
                        sum_r += r as u64;
                        sum_g += g as u64;
                        sum_b += b as u64;
                    }
                    let avg_hex = format!(
                        "#{:02x}{:02x}{:02x}",
                        sum_r / cluster.len() as u64,
                        sum_g / cluster.len() as u64,
                        sum_b / cluster.len() as u64
                    );
                    for &idx in &cluster {
                        lines[idx].text_color = Some(avg_hex.clone());
                    }
                }
            }
        }
    }

    // 6. Compute safe bounds, semantic classifications, and stroke-inpainted background patches
    crate::ocr::layout_engine::finalize_layout_and_inpainting(&rgba_img, lines);
}
