use super::trait_def::{BlockKind, DetectedLine, HorizontalAlign, OverflowAxis, Rect};
use base64::Engine;
use image::{Rgba, RgbaImage};

#[inline]
pub fn color_delta_sq(p1: &Rgba<u8>, p2: &Rgba<u8>) -> f32 {
    let dr = p1[0] as f32 - p2[0] as f32;
    let dg = p1[1] as f32 - p2[1] as f32;
    let db = p1[2] as f32 - p2[2] as f32;
    dr * dr * 0.299 + dg * dg * 0.587 + db * db * 0.114
}

fn parse_hex_rgb(hex: &str) -> Option<[u8; 4]> {
    let hex = hex.trim();
    if hex.len() == 7 && hex.starts_with('#') {
        let r = u8::from_str_radix(&hex[1..3], 16).ok()?;
        let g = u8::from_str_radix(&hex[3..5], 16).ok()?;
        let b = u8::from_str_radix(&hex[5..7], 16).ok()?;
        Some([r, g, b, 255])
    } else {
        None
    }
}

/// Samples median background color from perimeter pixels of a bounding box.
pub fn sample_perimeter_median_color(img: &RgbaImage, tight: &Rect) -> Rgba<u8> {
    let (iw, ih) = (img.width(), img.height());
    if iw == 0 || ih == 0 {
        return Rgba([20, 24, 32, 255]);
    }

    let x0 = (tight.x.max(0.0).round() as u32).min(iw.saturating_sub(1));
    let y0 = (tight.y.max(0.0).round() as u32).min(ih.saturating_sub(1));
    let w = (tight.w.round() as u32).min(iw.saturating_sub(x0)).max(1);
    let h = (tight.h.round() as u32).min(ih.saturating_sub(y0)).max(1);

    let mut samples: Vec<(u8, u8, u8)> = Vec::new();
    let x_end = (x0 + w).min(iw.saturating_sub(1));
    let y_end = (y0 + h).min(ih.saturating_sub(1));

    for x in x0..=x_end {
        let p_top = img.get_pixel(x, y0);
        let p_bot = img.get_pixel(x, y_end);
        samples.push((p_top[0], p_top[1], p_top[2]));
        samples.push((p_bot[0], p_bot[1], p_bot[2]));
    }
    for y in y0..=y_end {
        let p_left = img.get_pixel(x0, y);
        let p_right = img.get_pixel(x_end, y);
        samples.push((p_left[0], p_left[1], p_left[2]));
        samples.push((p_right[0], p_right[1], p_right[2]));
    }

    if samples.is_empty() {
        return Rgba([20, 24, 32, 255]);
    }

    samples.sort_by(|a, b| {
        let la = 0.299 * (a.0 as f32) + 0.587 * (a.1 as f32) + 0.114 * (a.2 as f32);
        let lb = 0.299 * (b.0 as f32) + 0.587 * (b.1 as f32) + 0.114 * (b.2 as f32);
        la.partial_cmp(&lb).unwrap_or(std::cmp::Ordering::Equal)
    });

    let median = samples[samples.len() / 2];
    Rgba([median.0, median.1, median.2, 255])
}

/// Casts vertical rays across the gap between two bounding boxes to detect
/// horizontal dividing lines, card borders, or high-contrast background steps.
pub fn has_visual_barrier_between(img: &RgbaImage, upper: &Rect, lower: &Rect) -> bool {
    let (img_w, img_h) = (img.width(), img.height());
    if img_w == 0 || img_h == 0 {
        return false;
    }

    let y_start = ((upper.y + upper.h).round() as u32).min(img_h.saturating_sub(1));
    let y_end = ((lower.y).round() as u32).min(img_h.saturating_sub(1));
    if y_end <= y_start {
        return false;
    }

    let gap = y_end - y_start;
    // Standard paragraph leading / line-spacing is 4-10px. UI card borders and dividers never exist in <= 10px gaps.
    if gap <= 10 {
        return false;
    }

    let overlap_start = upper.x.max(lower.x);
    let overlap_end = (upper.x + upper.w).min(lower.x + lower.w);
    let overlap_w = overlap_end - overlap_start;
    if overlap_w < 12.0 {
        return false;
    }

    // Step away from text glyph edges into the pure gap interior (+2px from top, -2px from bottom)
    // so font descenders (y, p, g) are never falsely classified as a UI divider line!
    let inner_y_start = (y_start + 2).min(img_h.saturating_sub(1));
    let inner_y_end = y_end.saturating_sub(2).max(inner_y_start);
    if inner_y_end <= inner_y_start {
        return false;
    }

    let steps = 5;
    let mut barrier_hits = 0;

    for i in 1..=steps {
        let t = i as f32 / (steps + 1) as f32;
        let x = ((overlap_start + overlap_w * t).round() as u32).min(img_w.saturating_sub(1));

        let mut prev_px = *img.get_pixel(x, inner_y_start);
        for y in (inner_y_start + 1)..=inner_y_end {
            let px = *img.get_pixel(x, y);

            // Ignore spellcheck red squiggly lines (high R, low G and B)
            let is_spellcheck_red = px[0] > 140
                && px[0] > px[1].saturating_add(45)
                && px[0] > px[2].saturating_add(45);
            if is_spellcheck_red {
                continue;
            }

            if color_delta_sq(&px, &prev_px) > 400.0 {
                barrier_hits += 1;
                break;
            }
            prev_px = px;
        }
    }

    // A real UI divider or button card border is continuous across the width (hits at least 4 of 5 rays)
    barrier_hits >= 4
}

/// Removes trailing and leading UI icon / chevron artifacts (e.g. " v", " >", " ⌄", " ▼", "Q ")
/// and tightens the bounding box so native icons are not overwritten.
pub fn strip_trailing_ui_icon_tokens(line: &mut DetectedLine) {
    let trimmed = line.text.trim_end();
    let icon_artifacts = [
        " v", " V", " >", " <", " ^", " x", " +", " |", " ⌄", " ▼", " ▶", " ◀", " ▲",
    ];
    for suffix in icon_artifacts {
        if trimmed.ends_with(suffix) && trimmed.len() > suffix.len() + 2 {
            let new_len = trimmed.len() - suffix.len();
            let ratio = (new_len as f32) / (trimmed.len() as f32);
            line.text = trimmed[..new_len].trim_end().to_string();
            line.width = (line.width as f32 * ratio).round().max(1.0) as u32;
            break;
        }
    }

    // Strip leading icon artifact (e.g. magnifying glass OCR'd as "Q ", "+ ", "o ") on short buttons
    let text = line.text.trim_start();
    let leading_artifacts = ["Q ", "q ", "o ", "+ ", "> ", "» "];
    for prefix in leading_artifacts {
        if text.starts_with(prefix) && text.len() > prefix.len() + 2 && line.width < 220 {
            let prefix_len = prefix.len();
            let shift_ratio = (prefix_len as f32) / (text.len() as f32);
            let shift_px = (line.width as f32 * shift_ratio).round() as i32;
            line.x += shift_px;
            line.width = line.width.saturating_sub(shift_px as u32).max(1);
            line.text = text[prefix_len..].trim_start().to_string();
            break;
        }
    }
}

/// Evaluates whether two vertically adjacent OCR lines should merge into a single block
/// using physical layout invariants (Visual Barrier, Typographic Homogeneity, Intentional-Wrap).
pub fn should_merge_lines(
    img: &RgbaImage,
    upper: &DetectedLine,
    lower: &DetectedLine,
    _container_right_edge: f32,
) -> bool {
    let upper_h = upper.height as f32;
    let lower_h = lower.height as f32;
    let line_count = upper.line_count.unwrap_or(1).max(1) as f32;
    let upper_line_h = upper.font_size.map(|f| f as f32).unwrap_or_else(|| upper_h / line_count);
    let lower_line_h = lower.font_size.map(|f| f as f32).unwrap_or(lower_h);

    // 1. Font scale homogeneity (line heights must not differ by more than 45%,
    // or 22% when explicit pixel-measured font_size values are available on both lines)
    let max_h = upper_line_h.max(lower_line_h);
    let min_h = upper_line_h.min(lower_line_h);
    if max_h > 0.0 && (max_h - min_h) / max_h > 0.45 {
        return false;
    }
    if let (Some(fs1), Some(fs2)) = (upper.font_size, lower.font_size) {
        let fmax = fs1.max(fs2) as f32;
        let fdiff = (fs1 as f32 - fs2 as f32).abs();
        if fmax > 0.0 && fdiff / fmax > 0.22 {
            return false;
        }
    }

    // 1b. Bold heading vs non-bold body paragraph guard:
    // A bold single-line heading must NEVER absorb a regular-weight body paragraph below it.
    if upper.line_count.unwrap_or(1) == 1
        && upper.is_bold == Some(true)
        && lower.is_bold == Some(false)
    {
        return false;
    }

    // Code editor line numbers / gutters: lines consisting entirely of digits must stand alone
    let upper_trimmed = upper.text.trim();
    let lower_trimmed = lower.text.trim();
    if (upper_trimmed.chars().all(|c| c.is_ascii_digit()) && !upper_trimmed.is_empty())
        || (lower_trimmed.chars().all(|c| c.is_ascii_digit()) && !lower_trimmed.is_empty())
    {
        return false;
    }

    // Code / YAML declarations ending with colon (e.g. "repositories:", "secrets:") must never merge with indented block contents below
    if upper_trimmed.ends_with(':') {
        return false;
    }

    // List items or bullet points (e.g. "- owner: acme", "• LessWrong", "* item") start discrete items
    if lower_trimmed.starts_with("- ")
        || lower_trimmed.starts_with("* ")
        || lower_trimmed.starts_with("• ")
        || lower_trimmed.starts_with("1. ")
        || lower_trimmed.starts_with("2. ")
    {
        return false;
    }

    // 2. Vertical proximity check: paragraph line-spacing is <= ~0.9x line height (max 20px).
    // Wider gaps (e.g. 25px card title-to-body gaps or inter-paragraph breaks) must stay separate.
    let vertical_gap = lower.y - (upper.y + upper.height as i32);
    if vertical_gap < -4 || vertical_gap > (min_h * 0.90).clamp(11.0, 20.0) as i32 {
        return false;
    }

    // 3. Horizontal overlap and alignment check
    let upper_x = upper.x as f32;
    let lower_x = lower.x as f32;
    let upper_w = upper.width as f32;
    let lower_w = lower.width as f32;

    let horiz_overlap = (upper_x + upper_w).min(lower_x + lower_w) - upper_x.max(lower_x);
    let min_w = upper_w.min(lower_w);
    let overlap_ratio = if min_w > 0.0 { horiz_overlap / min_w } else { 0.0 };

    let left_diff = (upper_x - lower_x).abs();
    let center_upper = upper_x + upper_w * 0.5;
    let center_lower = lower_x + lower_w * 0.5;
    let center_diff = (center_upper - center_lower).abs();

    let is_aligned = left_diff < (min_h * 1.2).max(25.0)
        || center_diff < (min_h * 1.5).max(35.0)
        || (overlap_ratio > 0.60 && min_w >= 120.0);
    if !is_aligned {
        return false;
    }

    // 3b. Intentional-Break (Reverse-Wrap) Invariant:
    // If left-aligned `upper` stopped well short of `lower`'s width (e.g. a card title or the final
    // short line of a previous paragraph), the first word of `lower` would have fit on `upper`.
    // Therefore `upper` ended intentionally and must NEVER merge into `lower`.
    if left_diff <= (min_h * 1.2).max(25.0)
        && lower_w > upper_w * 1.22
        && (lower_w - upper_w) >= 50.0
    {
        return false;
    }

    // 4. Background color homogeneity (if detected)
    if let (Some(bg1), Some(bg2)) = (upper.bg_color.as_deref(), lower.bg_color.as_deref()) {
        if let (Some(c1), Some(c2)) = (parse_hex_rgb(bg1), parse_hex_rgb(bg2)) {
            let dr = c1[0] as f32 - c2[0] as f32;
            let dg = c1[1] as f32 - c2[1] as f32;
            let db = c1[2] as f32 - c2[2] as f32;
            if (dr * dr + dg * dg + db * db) > 1600.0 {
                return false;
            }
        }
    }

    // 5. Visual Barrier Test: ray-cast vertical rays across gap to check for dividers/card borders
    let upper_rect = Rect { x: upper_x, y: upper.y as f32, w: upper_w, h: upper_h };
    let lower_rect = Rect { x: lower_x, y: lower.y as f32, w: lower_w, h: lower_h };
    if has_visual_barrier_between(img, &upper_rect, &lower_rect) {
        return false;
    }

    // 6. Key-Value or tabular metadata rows stand alone
    if crate::ocr::color_analysis::is_key_value_or_metadata_row(&upper.text)
        || crate::ocr::color_analysis::is_key_value_or_metadata_row(&lower.text)
        || crate::ocr::color_analysis::is_action_or_vote_bar(&upper.text)
        || crate::ocr::color_analysis::is_action_or_vote_bar(&lower.text)
    {
        return false;
    }

    // 7. Standalone menu / list items / buttons:
    // If upper line is short (width < 140px), it is a discrete item (like "Playground", "History",
    // "Dashboard", "Documentation", or a button) and must NEVER absorb the line below it!
    if upper_w < 140.0 {
        return false;
    }

    // 8. Paragraph continuation:
    // Upper line is wide (>= 140px), and lower line is either another body line or the paragraph's ending line.
    true
}

/// Groups lines using image-guided invariants (Visual Barrier, Intentional-Wrap, Typographic Homogeneity).
pub fn group_lines_into_smart_blocks(img: &RgbaImage, lines: &mut Vec<DetectedLine>) {
    if lines.len() <= 1 {
        return;
    }

    // Clean UI icon tokens before block clustering
    for line in lines.iter_mut() {
        strip_trailing_ui_icon_tokens(line);
    }

    // Sort lines spatially (y-major, then x)
    lines.sort_by(|a, b| {
        if (a.y - b.y).abs() <= 6 {
            a.x.cmp(&b.x)
        } else {
            a.y.cmp(&b.y)
        }
    });

    let container_right_edge = img.width() as f32;
    let mut merged_flags = vec![false; lines.len()];
    let mut blocks: Vec<DetectedLine> = Vec::new();

    for i in 0..lines.len() {
        if merged_flags[i] {
            continue;
        }

        let mut curr = lines[i].clone();
        let mut last_merged_line = lines[i].clone();
        merged_flags[i] = true;
        let mut line_count = 1usize;
        let mut single_line_heights: Vec<u32> = vec![curr.height];

        loop {
            let mut best_j: Option<usize> = None;
            let mut best_v_gap = i32::MAX;
            let curr_bottom = last_merged_line.y + last_merged_line.height as i32;

            for j in (i + 1)..lines.len() {
                if merged_flags[j] {
                    continue;
                }

                let next = &lines[j];
                let v_gap = next.y - curr_bottom;
                if v_gap > 22 {
                    break;
                }
                if v_gap < -4 {
                    continue;
                }

                if should_merge_lines(img, &last_merged_line, next, container_right_edge)
                    && v_gap < best_v_gap
                {
                    best_v_gap = v_gap;
                    best_j = Some(j);
                }
            }

            if let Some(j) = best_j {
                let next = &lines[j];
                merged_flags[j] = true;
                line_count += 1;
                single_line_heights.push(next.height);

                let curr_right = curr.x + curr.width as i32;
                let curr_bottom = curr.y + curr.height as i32;
                let next_right = next.x + next.width as i32;
                let next_bottom = next.y + next.height as i32;

                let union_x = curr.x.min(next.x);
                let union_y = curr.y.min(next.y);
                let union_max_x = curr_right.max(next_right);
                let union_max_y = curr_bottom.max(next_bottom);

                curr.text = format!("{} {}", curr.text.trim(), next.text.trim());
                curr.x = union_x;
                curr.y = union_y;
                curr.width = (union_max_x - union_x).max(1) as u32;
                curr.height = (union_max_y - union_y).max(1) as u32;
                curr.words.extend(next.words.clone());
                curr.line_count = Some(line_count);
                last_merged_line = next.clone();
            } else {
                break;
            }
        }

        curr.line_count = Some(line_count);
        // Calculate font size from median of individual line heights, NOT union height!
        single_line_heights.sort_unstable();
        let median_single_h = single_line_heights[single_line_heights.len() / 2];
        let calculated_fs = ((median_single_h as f32) * 0.82).round().clamp(10.0, 160.0) as u32;
        curr.font_size = curr.font_size.or(Some(calculated_fs));
        blocks.push(curr);
    }

    *lines = blocks;
}

/// Ray-casts outward in 4 directions from `tight_bounds` to find the obstacle-free `safe_bounds`.
/// Specially calibrated for subtle Dark Mode buttons, pills, chips, and icons.
pub fn compute_safe_bounds(
    img: &RgbaImage,
    target_idx: usize,
    all_tight_bounds: &[Rect],
    target_bg: Option<[u8; 4]>,
    max_expand_x: f32,
    max_expand_y: f32,
) -> Rect {
    let tight = all_tight_bounds[target_idx];
    let pad = 4.0;
    let (img_w, img_h) = (img.width() as f32, img.height() as f32);

    let mut min_x = (tight.x - max_expand_x).max(0.0);
    let mut max_x = (tight.x + tight.w + max_expand_x).min(img_w);
    let mut min_y = (tight.y - max_expand_y * 0.3).max(0.0);
    let mut max_y = (tight.y + tight.h + max_expand_y).min(img_h);

    // 1. Constrain by neighboring OCR boxes
    for (idx, other) in all_tight_bounds.iter().enumerate() {
        if idx == target_idx {
            continue;
        }

        let vert_dist = if other.y > tight.y + tight.h {
            other.y - (tight.y + tight.h)
        } else if tight.y > other.y + other.h {
            tight.y - (other.y + other.h)
        } else {
            0.0
        };

        // Neighbor in adjacent column / sidebar / action buttons within +/- 120px vertically
        if other.x >= tight.x + tight.w && vert_dist <= 120.0 {
            max_x = max_x.min(other.x - pad);
        }

        // Left neighbor (avatar / line numbers gutter / file tree within +/- 120px)
        if other.x + other.w <= tight.x && vert_dist <= 120.0 {
            min_x = min_x.max(other.x + other.w + pad);
        }

        let horiz_overlap = (tight.x + tight.w).min(other.x + other.w) - tight.x.max(other.x);
        if horiz_overlap >= 4.0 {
            if other.y + other.h <= tight.y {
                min_y = min_y.max(other.y + other.h + pad);
            } else if other.y >= tight.y + tight.h {
                max_y = max_y.min(other.y - pad);
            }
        }
    }

    // 2. Multi-ray Dark Mode & container boundary detector
    let (iw, ih) = (img.width(), img.height());
    if iw > 0 && ih > 0 {
        let ref_bg = target_bg
            .map(Rgba)
            .unwrap_or_else(|| sample_perimeter_median_color(img, &tight));
        let sample_ys = [
            ((tight.y + tight.h * 0.15).round() as u32).min(ih.saturating_sub(1)),
            ((tight.y + tight.h * 0.35).round() as u32).min(ih.saturating_sub(1)),
            ((tight.y + tight.h * 0.50).round() as u32).min(ih.saturating_sub(1)),
            ((tight.y + tight.h * 0.65).round() as u32).min(ih.saturating_sub(1)),
            ((tight.y + tight.h * 0.85).round() as u32).min(ih.saturating_sub(1)),
        ];

        // Sweep right: stops at dark button border or next element
        let sweep_right_start = ((tight.x + tight.w + 4.0).round() as u32).min(iw.saturating_sub(2));
        let sweep_right_end = (max_x.round() as u32).min(iw.saturating_sub(2));
        if sweep_right_start < sweep_right_end {
            for x in sweep_right_start..=sweep_right_end {
                let mut hits = 0;
                for &y in &sample_ys {
                    let p_curr = *img.get_pixel(x, y);
                    let p_next = *img.get_pixel((x + 2).min(iw.saturating_sub(1)), y);
                    let diff_from_bg = color_delta_sq(&p_curr, &ref_bg);
                    let local_edge_step = color_delta_sq(&p_curr, &p_next);

                    if local_edge_step > 320.0 || diff_from_bg > 350.0 {
                        hits += 1;
                    }
                }
                if hits >= 2 {
                    max_x = (x as f32 - 4.0).max(tight.x + tight.w);
                    break;
                }
            }
        }

        // Sweep left: stops at left pill border or icon (✨, android, gamepad)
        let sweep_left_start = ((tight.x - 4.0).round() as u32).min(iw.saturating_sub(1));
        let sweep_left_end = (min_x.round() as u32).min(sweep_left_start);
        if sweep_left_end < sweep_left_start {
            for x in (sweep_left_end..=sweep_left_start).rev() {
                let mut hits = 0;
                for &y in &sample_ys {
                    let p_curr = *img.get_pixel(x, y);
                    let p_prev = *img.get_pixel(x.saturating_sub(2), y);
                    let diff_from_bg = color_delta_sq(&p_curr, &ref_bg);
                    let local_edge_step = color_delta_sq(&p_curr, &p_prev);

                    if local_edge_step > 320.0 || diff_from_bg > 350.0 {
                        hits += 1;
                    }
                }
                if hits >= 2 {
                    min_x = (x as f32 + 4.0).min(tight.x);
                    break;
                }
            }
        }
    }

    Rect {
        x: min_x,
        y: min_y,
        w: (max_x - min_x).max(tight.w),
        h: (max_y - min_y).max(tight.h),
    }
}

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
                patch.put_pixel(x, y, Rgba([(r / 9) as u8, (g / 9) as u8, (b / 9) as u8, 255]));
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
    let x0 = (tight.x - pad).clamp(0.0, (img_w.saturating_sub(1)) as f32).round() as u32;
    let y0 = (tight.y - pad).clamp(0.0, (img_h.saturating_sub(1)) as f32).round() as u32;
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

                if weight_sum > 0 {
                    work_patch.put_pixel(
                        x,
                        y,
                        Rgba([
                            (r_sum / weight_sum) as u8,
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

/// Classifies the semantic layout kind of a block.
fn classify_block_kind(line: &DetectedLine, original_line_count: usize) -> BlockKind {
    let text_len = line.text.trim().chars().count();
    let h = line.height;
    let is_bold = line.is_bold.unwrap_or(false);

    if original_line_count > 1 || text_len >= 50 {
        BlockKind::Paragraph
    } else if is_bold || h >= 22 || (h >= 18 && text_len <= 35) {
        BlockKind::Header
    } else {
        BlockKind::SingleLineWidget
    }
}

/// Computes safe bounds, classifications, and stroke-inpainted background patches for all final blocks.
pub fn finalize_layout_and_inpainting(img: &RgbaImage, blocks: &mut [DetectedLine]) {
    if blocks.is_empty() {
        return;
    }
    let img_w = img.width() as f32;

    let tight_bounds: Vec<Rect> = blocks
        .iter()
        .map(|b| Rect {
            x: b.x as f32,
            y: b.y as f32,
            w: b.width as f32,
            h: b.height as f32,
        })
        .collect();

    for (idx, block) in blocks.iter_mut().enumerate() {
        let tight = tight_bounds[idx];
        let fg = block
            .text_color
            .as_deref()
            .and_then(parse_hex_rgb)
            .unwrap_or([240, 240, 240, 255]);
        let bg = block
            .bg_color
            .as_deref()
            .and_then(parse_hex_rgb)
            .unwrap_or([20, 24, 32, 255]);
        let kind = classify_block_kind(block, block.line_count.unwrap_or(1));
        let (max_expand_x, max_expand_y) = match kind {
            BlockKind::Paragraph => (
                (tight.w * 0.08).clamp(10.0, 32.0), // Multi-line paragraphs preserve reading column width!
                140.0,
            ),
            BlockKind::SingleLineWidget => (
                220.0, // Ray-cast up to 220px left/right to discover full button borders around short labels ("PLAY", "EXIT")
                24.0,
            ),
            BlockKind::Header => (220.0, 60.0),
            BlockKind::TableCell => (20.0, 20.0),
        };
        let safe = compute_safe_bounds(img, idx, &tight_bounds, Some(bg), max_expand_x, max_expand_y);

        let overflow = match kind {
            BlockKind::Paragraph => OverflowAxis::VerticalOnly,
            BlockKind::Header => OverflowAxis::Both,
            BlockKind::SingleLineWidget => OverflowAxis::HorizontalOnly,
            BlockKind::TableCell => OverflowAxis::None,
        };

        let center_x = tight.x + tight.w * 0.5;
        let safe_center_x = safe.x + safe.w * 0.5;
        let left_pad = (tight.x - safe.x).max(0.0);
        let right_pad = (safe.x + safe.w - (tight.x + tight.w)).max(0.0);

        let has_horizontal_neighbor = tight_bounds.iter().enumerate().any(|(o_idx, other)| {
            if o_idx == idx {
                return false;
            }
            let vert_overlap = (tight.y + tight.h).min(other.y + other.h) - tight.y.max(other.y);
            vert_overlap >= 4.0
        });

        // Invariant 1: Symmetric padding inside a detected button/pill container (`safe_bounds`)
        let is_container_centered = !has_horizontal_neighbor
            && kind != BlockKind::Paragraph
            && left_pad >= 8.0
            && right_pad >= 8.0
            && (center_x - safe_center_x).abs() <= (safe.w * 0.08).max(16.0);

        // Invariant 2: Vertically stacked menu buttons sharing a common horizontal center axis
        // while having different word widths / left X coordinates (e.g. PLAY, WISHLIST ON STEAM, FEEDBACK, SETTINGS, EXIT)
        let is_stack_centered = !has_horizontal_neighbor
            && kind != BlockKind::Paragraph
            && tight_bounds.iter().enumerate().any(|(o_idx, other)| {
                if o_idx == idx {
                    return false;
                }
                let vert_dist = if other.y > tight.y + tight.h {
                    other.y - (tight.y + tight.h)
                } else if tight.y > other.y + other.h {
                    tight.y - (other.y + other.h)
                } else {
                    0.0
                };
                let other_center_x = other.x + other.w * 0.5;
                vert_dist <= 95.0
                    && (other.h - tight.h).abs() <= 14.0
                    && (center_x - other_center_x).abs() <= 16.0
                    && (tight.x - other.x).abs() >= 6.0
            });

        // Invariant 3: Centered relative to the whole screen/capture area
        let is_screen_centered = (center_x - img_w * 0.5).abs() < (img_w * 0.06).max(35.0)
            && !has_horizontal_neighbor
            && kind != BlockKind::Paragraph;

        let alignment = if is_container_centered || is_stack_centered || is_screen_centered {
            HorizontalAlign::Center
        } else {
            HorizontalAlign::Left
        };

        block.tight_bounds = Some(tight);
        block.safe_bounds = Some(safe);
        block.block_kind = Some(kind);
        block.allowed_overflow = Some(overflow);
        block.alignment = Some(alignment);

        let (inpaint_rect, patch) = inpaint_stroke_patch_clean(img, &tight, fg, bg);
        block.inpaint_bounds = Some(inpaint_rect);
        block.inpainted_patch_url = patch_to_png_data_url(&patch);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_inpaint_stroke_patch_masks_only_individual_letters() {
        let mut img = RgbaImage::from_pixel(80, 30, Rgba([28, 30, 34, 255]));
        // Draw hollow letter 'O' from x=10..20, y=8..22 (hollow center x=13..17, y=11..19)
        for y in 8..=22 {
            for x in 10..=20 {
                let is_border = x == 10 || x == 20 || y == 8 || y == 22;
                if is_border {
                    img.put_pixel(x, y, Rgba([245, 245, 250, 255]));
                }
            }
        }
        // Leave gap x=21..29 untouched, draw vertical stem 'l' at x=30, y=8..22
        for y in 8..=22 {
            img.put_pixel(30, y, Rgba([245, 245, 250, 255]));
        }

        let tight = Rect {
            x: 8.0,
            y: 6.0,
            w: 30.0,
            h: 20.0,
        };
        let (rect, patch) = inpaint_stroke_patch_clean(
            &img,
            &tight,
            [245, 245, 250, 255],
            [28, 30, 34, 255],
        );

        let ox = (10.0 - rect.x).round() as u32;
        let oy = (8.0 - rect.y).round() as u32;
        // Stroke pixel of 'O' must be covered with local background color and alpha = 255
        let covered_stroke = patch.get_pixel(ox, oy);
        assert_eq!(covered_stroke[3], 255, "Letter stroke pixel must be opaque");
        assert!((covered_stroke[0] as i32 - 28).abs() <= 4);

        // Center hole inside 'O' (x=15, y=15) must remain completely transparent (alpha = 0)
        let hole_x = (15.0 - rect.x).round() as u32;
        let hole_y = (15.0 - rect.y).round() as u32;
        assert_eq!(
            patch.get_pixel(hole_x, hole_y)[3],
            0,
            "Hollow interior of letter 'O' must have alpha = 0"
        );

        // Gap between 'O' and 'l' (x=25, y=15) must remain completely transparent (alpha = 0)
        let gap_x = (25.0 - rect.x).round() as u32;
        let gap_y = (15.0 - rect.y).round() as u32;
        assert_eq!(
            patch.get_pixel(gap_x, gap_y)[3],
            0,
            "Gap between individual letters must have alpha = 0"
        );
    }

    #[test]
    fn test_card_header_does_not_merge_with_wider_body_paragraph() {
        let img = RgbaImage::from_pixel(760, 420, Rgba([34, 34, 32, 255]));
        let mut lines = vec![
            DetectedLine {
                text: "Hardware Acceleration (CUDA / DirectML)".to_string(),
                x: 56,
                y: 118,
                width: 360,
                height: 20,
                font_size: Some(18),
                is_bold: Some(true),
                ..Default::default()
            },
            DetectedLine {
                text: "Executes neural OCR and local ONNX translation models directly on your graphics card".to_string(),
                x: 56,
                y: 152,
                width: 703,
                height: 21,
                font_size: Some(15),
                is_bold: Some(false),
                ..Default::default()
            },
            DetectedLine {
                text: "to keep latency below 50 milliseconds during fullscreen gameplay.".to_string(),
                x: 56,
                y: 179,
                width: 490,
                height: 21,
                font_size: Some(15),
                is_bold: Some(false),
                ..Default::default()
            },
        ];

        group_lines_into_smart_blocks(&img, &mut lines);

        assert_eq!(lines.len(), 2, "Card header must remain separate from 2-line body paragraph");
        assert_eq!(lines[0].text, "Hardware Acceleration (CUDA / DirectML)");
        assert!(lines[1].text.contains("Executes neural OCR"));
        assert!(lines[1].text.contains("fullscreen gameplay."));
    }

    #[test]
    fn test_short_last_line_of_paragraph_does_not_merge_with_next_paragraph() {
        let img = RgbaImage::from_pixel(760, 420, Rgba([34, 34, 32, 255]));
        let mut lines = vec![
            DetectedLine {
                text: "First paragraph line one wrapping cleanly at column width".to_string(),
                x: 56,
                y: 40,
                width: 600,
                height: 18,
                ..Default::default()
            },
            DetectedLine {
                text: "short ending.".to_string(),
                x: 56,
                y: 65,
                width: 120,
                height: 18,
                ..Default::default()
            },
            DetectedLine {
                text: "Second paragraph starts here and spans full width of the container".to_string(),
                x: 56,
                y: 94,
                width: 610,
                height: 18,
                ..Default::default()
            },
        ];

        group_lines_into_smart_blocks(&img, &mut lines);

        assert_eq!(lines.len(), 2, "Two paragraphs separated after a short ending line must stay separate");
    }
}
