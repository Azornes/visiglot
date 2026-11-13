use super::trait_def::{DetectedLine, OcrStructuredResult, TextColorProfile};
use image::GenericImageView;

/// Deserializes raw OCR output (which may be JSON-encoded `OcrStructuredResult` or plain text)
/// and enriches it with image color profile and per-line styles if needed.
pub fn parse_and_enrich_structured_result(raw_text: &str, image_bytes: &[u8]) -> OcrStructuredResult {
    let mut structured = serde_json::from_str::<OcrStructuredResult>(raw_text)
        .unwrap_or_else(|_| OcrStructuredResult {
            text: raw_text.to_string(),
            lines: Vec::new(),
            color_profile: None,
        });

    if structured.color_profile.is_none() {
        structured.color_profile = analyze_image_colors(image_bytes);
    }
    enrich_lines_with_style(image_bytes, &mut structured.lines);
    structured
}

/// Extracts plain text from raw OCR output, which may be JSON-encoded `OcrStructuredResult` or plain text.
pub fn extract_ocr_text(raw_text: &str) -> String {
    if let Ok(structured) = serde_json::from_str::<OcrStructuredResult>(raw_text) {
        structured.text
    } else {
        raw_text.to_string()
    }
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
    Some((((sr / count) as u8, (sg / count) as u8, (sb / count) as u8), count as u32))
}

fn parse_hex_color(hex: &str) -> Option<(u8, u8, u8)> {
    if hex.len() == 7 && hex.starts_with('#') {
        let r = u8::from_str_radix(&hex[1..3], 16).ok()?;
        let g = u8::from_str_radix(&hex[3..5], 16).ok()?;
        let b = u8::from_str_radix(&hex[5..7], 16).ok()?;
        Some((r, g, b))
    } else {
        None
    }
}

fn color_dist_rgb(c1: (u8, u8, u8), c2: (u8, u8, u8)) -> i32 {
    (c1.0 as i32 - c2.0 as i32).abs()
        + (c1.1 as i32 - c2.1 as i32).abs()
        + (c1.2 as i32 - c2.2 as i32).abs()
}

/// Detects local container background fill (e.g. for pill badges, buttons, tags)
/// by analyzing dominant color clusters directly within the bounding box interior.
fn sample_box_background_color(
    img: &image::DynamicImage,
    img_w: u32,
    img_h: u32,
    lx: u32,
    ly: u32,
    lw: u32,
    lh: u32,
    outer_bg: (u8, u8, u8),
) -> (u8, u8, u8) {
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

    clusters.sort_by(|a, b| b.count.cmp(&a.count));

    if let Some(dominant) = clusters.first() {
        let fill_pct = dominant.count * 100 / total_samples;
        // Dominant fill must cover a significant portion of the box interior (>= 38%) and at least 10 samples
        if fill_pct >= 38 && dominant.count >= 10 {
            let dom_color = (
                (dominant.r_sum / dominant.count as u64) as u8,
                (dominant.g_sum / dominant.count as u64) as u8,
                (dominant.b_sum / dominant.count as u64) as u8,
            );

            let dom_lum = 0.299 * (dom_color.0 as f32) + 0.587 * (dom_color.1 as f32) + 0.114 * (dom_color.2 as f32);
            let outer_lum = 0.299 * (outer_bg.0 as f32) + 0.587 * (outer_bg.1 as f32) + 0.114 * (outer_bg.2 as f32);

            // Reject high-contrast text glyph strokes falsely identified as background:
            // (e.g. white text pixels on a dark/metallic surface, or black text on light surface)
            let is_text_glyph = (outer_lum < 125.0 && dom_lum > 145.0)
                || (outer_lum > 135.0 && dom_lum < 75.0);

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
    img_w: u32,
    img_h: u32,
    lx: u32,
    ly: u32,
    lw: u32,
    lh: u32,
    bg_lum: f32,
    is_dark_bg: bool,
) -> MeasuredTypography {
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
            let lum = 0.299 * (p[0] as f32) + 0.587 * (p[1] as f32) + 0.114 * (p[2] as f32);
            let contrast = if is_dark_bg { lum - bg_lum } else { bg_lum - lum };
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

pub fn is_action_or_vote_bar(text: &str) -> bool {
    let lower = text.trim().to_lowercase();
    let keywords = [
        "głosuj", "odpowiedz", "nagródź", "udostępnij", "glosuj", "nagr6d", "udostepnij",
        "vote", "reply", "share", "award", "save", "hide", "report", "follow"
    ];
    let match_count = keywords.iter().filter(|&&kw| lower.contains(kw)).count();
    match_count >= 2
        || (match_count >= 1 && (lower.starts_with("4 ") || lower.starts_with('^') || lower.contains("odpowiedzi") || lower.contains("comments")))
}

pub fn is_user_metadata_header(text: &str) -> bool {
    let lower = text.trim().to_lowercase();
    if lower.contains("temu") || lower.contains("ago") {
        return true;
    }
    // Check for short metadata like "user • 25 min", "OP • 12m", "11h", "2d"
    if text.contains('•') && text.len() < 55 {
        let after_bullet = text.rsplit('•').next().unwrap_or("").trim().to_lowercase();
        if after_bullet.contains("min")
            || after_bullet.contains("godz")
            || after_bullet.contains("dni")
            || after_bullet.split_whitespace().any(|tok| {
                let s = tok.trim_matches(|c: char| !c.is_alphanumeric());
                s.ends_with('h') || s.ends_with('m') || s.ends_with('d') || s.ends_with("min")
            })
        {
            return true;
        }
    }
    false
}

pub fn is_badge_label(text: &str) -> bool {
    let t = text.trim();
    t.starts_with("Top ") || t.starts_with("Help/") || t == "OP" || t.starts_with("Decentralist") || t.starts_with("Friendly")
}

pub fn is_bullet_or_list_start(text: &str) -> bool {
    let t = text.trim_start();
    if t.starts_with('•')
        || t.starts_with('-')
        || t.starts_with('*')
        || t.starts_with('·')
        || t.starts_with('⁃')
        || t.starts_with('▪')
        || t.starts_with('▫')
        || t.starts_with('—')
        || t.starts_with('◦')
        || t.starts_with('○')
        || t.starts_with('‣')
        || t.starts_with('|')
        || ((t.starts_with("o ") || t.starts_with("O ") || t.starts_with("v ")) && t.len() >= 3)
    {
        return true;
    }
    let first_token = t.split_whitespace().next().unwrap_or("");
    if (first_token.ends_with('.') || first_token.ends_with(')'))
        && first_token.len() > 1
        && first_token[..first_token.len() - 1].chars().all(|c| c.is_ascii_digit())
    {
        return true;
    }
    false
}

pub fn is_key_value_or_metadata_row(text: &str) -> bool {
    let trimmed = text.trim();
    if let Some(colon_pos) = trimmed.find(':') {
        let key = trimmed[..colon_pos].trim();
        if !key.eq_ignore_ascii_case("http") && !key.eq_ignore_ascii_case("https") {
            if !key.is_empty() && key.len() <= 35 && !key.contains('.') && !key.contains('?') && !key.contains('!') {
                return true;
            }
        }
    }

    let lower = trimmed.to_lowercase();
    let meta_prefixes = [
        "liczba serii", "liczba odcinków", "data dodania", "rozmiar:", "seedów", "peerów",
        "pobrano", "komentarze", "dodał", "kategoria:", "format:", "jakość:", "waga:",
        "czas trwania", "język:", "napisy:", "lektor:", "dubbing:", "reżyseria:", "obsada:",
        "rok produkcji", "kraj produkcji"
    ];
    for prefix in meta_prefixes {
        if lower.starts_with(prefix) {
            return true;
        }
    }
    false
}

pub fn is_section_divider_or_marker(text: &str) -> bool {
    let trimmed = text.trim();
    if (trimmed.starts_with("...") || trimmed.starts_with("..(")) && (trimmed.contains('(') || trimmed.contains(')')) {
        return true;
    }
    if trimmed.starts_with("==") && trimmed.ends_with("==") {
        return true;
    }
    if (trimmed.starts_with('*') || trimmed.starts_with('[')) && (trimmed.ends_with(']') || trimmed.ends_with('«') || trimmed.ends_with('*')) {
        return true;
    }
    let upper = trimmed.to_uppercase();
    if upper == "OPIS" || upper == "INFO" || upper == "CECHY" || upper == "FEATURES" || upper == "ABOUT"
        || upper.starts_with("INNE SPOŁECZNOŚCI") || upper.starts_with("REGUŁY SPOŁECZNOŚCI") || upper.starts_with("OSOBY MODERUJĄCE")
    {
        return true;
    }
    false
}

pub fn is_filename_or_code_identifier(text: &str) -> bool {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return false;
    }
    // 1. Dotfiles (.cargo, .github, .vscode, .env)
    if trimmed.starts_with('.') && trimmed.len() > 1 && !trimmed.contains(' ') {
        return true;
    }
    // 2. Directory names ending with slash (agents/, automations/, runners/, skills/, webhooks/)
    if trimmed.ends_with('/') && !trimmed.contains(' ') {
        return true;
    }
    // 3. Known code directories & config sections
    let code_dirs = [
        "src", "tests", "docs", "tools", "skrypty", "scripts", "crates", "packages",
        "dist", "build", "target", "bin", "lib", "agents", "skills", "runners",
        "automations", "webhooks", "scorers", "benchmarks", "repositories", "secrets",
        "integrations", "sentry", "aws", "alias", "schemaversion", "agentdefaults"
    ];
    let lower_trimmed = trimmed.to_ascii_lowercase();
    let bare_key = lower_trimmed.trim_end_matches([':', '.', ';']);
    if code_dirs.contains(&trimmed) || code_dirs.contains(&bare_key) {
        return true;
    }
    // 4. File extensions (including OCR variants with space like "factory. yaml")
    let extensions = [".rs", ".ts", ".tsx", ".js", ".py", ".json", ".toml", ".lock", ".md", ".txt", ".png", ".jpg", ".svg", ".css", ".html", ".sh", ".bat", ".yml", ".yaml"];
    let no_space = trimmed.replace(' ', "");
    for ext in extensions {
        if no_space.ends_with(ext) {
            return true;
        }
    }
    // 5. Code identifiers: camelCase (e.g. schemaVersion, mcpServers, cloudProviders, roleArn, agentDefaults)
    let is_camel = trimmed.len() >= 4
        && !trimmed.contains(' ')
        && trimmed.chars().next().map(|c| c.is_ascii_lowercase()).unwrap_or(false)
        && trimmed.chars().any(|c| c.is_ascii_uppercase())
        && trimmed.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == ':' || c == '.');
    if is_camel {
        return true;
    }
    // 6. SCREAMING_SNAKE_CASE: e.g. DEPLOY_API_TOKEN, YOUR_MCP_SERVER_ID, YAML
    let is_screaming = trimmed.len() >= 3
        && !trimmed.contains(' ')
        && trimmed.chars().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_' || c == ':' || c == '.');
    if is_screaming {
        return true;
    }
    // 7. kebab-case: e.g. web-server-factory, web-factory, web-server, web-client
    let is_kebab = trimmed.len() >= 5
        && trimmed.contains('-')
        && !trimmed.contains(' ')
        && trimmed.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-' || c == ':' || c == '.');
    if is_kebab {
        return true;
    }
    // 8. AWS ARN or URI identifier
    if trimmed.starts_with("arn:") || trimmed.starts_with("YOUR_") {
        return true;
    }
    // 9. YAML / Code bullet item: e.g. "- type: slack", "- type: linear", "- owner: acme", "- DEPLOY_API_TOKEN"
    if trimmed.len() <= 60 {
        if let Some(after) = trimmed.strip_prefix("- ").or_else(|| trimmed.strip_prefix("• ")) {
            let after = after.trim();
            if after.contains(':') || after.contains('-') || after.chars().all(|c| c.is_ascii_uppercase() || c == '_') {
                return true;
            }
        }
    }
    // 10. Single-token key-value code pairs (e.g. "name: web-server", "owner: acme", "warpId: YOUR_MCP_SERVER_ID", "type: slack", "schemaVersion: v1alpha1")
    if trimmed.len() <= 65 {
        let sep = [":", ";", "=", "•"].into_iter().find(|&s| trimmed.contains(s));
        if let Some(s) = sep {
            let parts: Vec<&str> = trimmed.splitn(2, s).collect();
            if parts.len() == 2 {
                let k = parts[0].trim();
                let v = parts[1].trim();
                if !k.is_empty() && !v.is_empty() && !v.contains(' ') && v.len() >= 2 {
                    return true;
                }
            }
        }
    }
    false
}

pub fn is_likely_header(line: &DetectedLine, v_gap_to_next: i32) -> bool {
    let t = line.text.trim();
    if t.len() > 60 || t.ends_with('.') {
        return false;
    }
    // A header must have significant physical glyph ink height (word height >= 20px)
    let max_w_h = line
        .words
        .iter()
        .map(|w| w.height)
        .max()
        .unwrap_or_else(|| {
            if line.height > 25 {
                14 // Multi-line merged block, not a single-line header
            } else {
                line.height
            }
        });

    if max_w_h >= 20 {
        return true;
    }
    // Or height >= 18px with large whitespace before/after (>= 22px) and short title text
    if max_w_h >= 18 && v_gap_to_next >= 22 && t.len() < 40 {
        return true;
    }
    false
}

/// Groups vertically adjacent lines that belong to the same wrapped paragraph or bullet item
/// using 2D column-aware spatial clustering, preventing interleaved elements in other columns
/// (such as dropdown arrows, badges, or avatars) from fragmenting sentences.
pub fn group_lines_into_blocks(lines: &mut Vec<DetectedLine>) {
    if lines.len() <= 1 {
        return;
    }

    // Sort by y, then x
    lines.sort_by(|a, b| {
        if (a.y - b.y).abs() <= 6 {
            a.x.cmp(&b.x)
        } else {
            a.y.cmp(&b.y)
        }
    });

    let mut merged_flags = vec![false; lines.len()];
    let mut blocks: Vec<DetectedLine> = Vec::new();

    for i in 0..lines.len() {
        if merged_flags[i] {
            continue;
        }

        let mut curr = lines[i].clone();
        merged_flags[i] = true;

        loop {
            let mut best_j: Option<usize> = None;
            let mut best_v_gap = i32::MAX;

            let curr_right = curr.x + curr.width as i32;
            let curr_bottom = curr.y + curr.height as i32;
            let curr_trimmed = curr.text.trim();

            let ends_with_terminator = curr_trimmed.ends_with('.')
                || curr_trimmed.ends_with('!')
                || curr_trimmed.ends_with('?')
                || curr_trimmed.ends_with(':')
                || curr_trimmed.ends_with(';');

            let is_curr_handle = curr_trimmed.starts_with("r/")
                || curr_trimmed.starts_with("u/")
                || curr_trimmed.starts_with('@');

            let is_curr_all_caps = {
                let alpha: Vec<char> = curr_trimmed.chars().filter(|c| c.is_alphabetic()).collect();
                alpha.len() >= 4 && alpha.iter().all(|c| c.is_uppercase())
            };

            let is_curr_action = is_action_or_vote_bar(&curr.text);
            let is_curr_meta = is_user_metadata_header(&curr.text);
            let is_curr_badge = is_badge_label(&curr.text);
            let is_curr_kv = is_key_value_or_metadata_row(&curr.text);
            let is_curr_marker = is_section_divider_or_marker(&curr.text);
            let is_curr_file = is_filename_or_code_identifier(&curr.text);

            if is_curr_handle || is_curr_all_caps || is_curr_action || is_curr_meta || is_curr_badge || is_curr_kv || is_curr_marker || is_curr_file {
                // Standalone UI elements: handles, all-caps headers, action bars, user headers, badges, key-value rows, section dividers, code files stand alone
                break;
            }

            for j in (i + 1)..lines.len() {
                if merged_flags[j] {
                    continue;
                }

                let next = &lines[j];
                let v_gap = next.y - curr_bottom;

                // Stop searching if lines are too far below (more than 28px)
                if v_gap > 28 {
                    break;
                }
                if v_gap < -4 {
                    continue;
                }

                let next_trimmed = next.text.trim();
                let next_right = next.x + next.width as i32;
                let overlap = curr_right.min(next_right) - curr.x.max(next.x);
                let x_diff = (curr.x - next.x).abs();

                // Lines wrapped around an image or thumbnail (e.g. Wikipedia photo)
                // MUST NOT merge with text below or beside it, so images remain completely visible!
                if x_diff > 28 {
                    continue;
                }

                // Must share left margin alignment OR significant horizontal overlap
                let same_column = x_diff <= 22 || overlap > 30;
                if !same_column {
                    continue;
                }

                // Check structural exclusions
                let is_next_bullet = is_bullet_or_list_start(&next.text);
                if is_next_bullet {
                    continue;
                }

                // Check if there is an isolated bullet glyph to the left of next (e.g. 'o', '•', '◦', '-' at x < next.x)
                let has_left_bullet = lines.iter().any(|m| {
                    m.x < next.x
                        && (m.y - next.y).abs() <= 8
                        && (m.text.trim() == "o"
                            || m.text.trim() == "O"
                            || m.text.trim() == "•"
                            || m.text.trim() == "◦"
                            || m.text.trim() == "-"
                            || m.text.trim() == "*")
                });
                if has_left_bullet {
                    continue;
                }

                let is_next_all_caps = {
                    let alpha: Vec<char> = next_trimmed.chars().filter(|c| c.is_alphabetic()).collect();
                    alpha.len() >= 4 && alpha.iter().all(|c| c.is_uppercase())
                };
                if is_next_all_caps {
                    continue;
                }

                let next_starts_with_digit = next_trimmed
                    .chars()
                    .next()
                    .map(|c| c.is_ascii_digit())
                    .unwrap_or(false);
                if next_starts_with_digit {
                    continue;
                }

                let is_next_handle = next_trimmed.starts_with("r/")
                    || next_trimmed.starts_with("u/")
                    || next_trimmed.starts_with('@');
                let is_next_action = is_action_or_vote_bar(&next.text);
                let is_next_meta = is_user_metadata_header(&next.text);
                let is_next_badge = is_badge_label(&next.text);
                let is_next_kv = is_key_value_or_metadata_row(&next.text);
                let is_next_marker = is_section_divider_or_marker(&next.text);
                let is_next_file = is_filename_or_code_identifier(&next.text);

                if is_next_handle || is_next_action || is_next_meta || is_next_badge || is_next_kv || is_next_marker || is_next_file {
                    continue;
                }

                // Distinct sentence terminator with line break (bullet lists, release notes, changelog items)
                if v_gap >= 8
                    && (curr_trimmed.ends_with('.')
                        || curr_trimmed.ends_with('!')
                        || curr_trimmed.ends_with('?'))
                    && next_trimmed
                        .chars()
                        .next()
                        .map(|c| c.is_uppercase())
                        .unwrap_or(false)
                {
                    continue;
                }

                // Check text color contrast: links/titles (blue/bright) vs snippets (muted gray)
                let text_color_differs = match (
                    curr.text_color.as_deref().and_then(parse_hex_color),
                    next.text_color.as_deref().and_then(parse_hex_color),
                ) {
                    (Some(c1), Some(c2)) => color_dist_rgb(c1, c2) >= 38,
                    _ => false,
                };
                if text_color_differs {
                    continue;
                }

                // Prominent heading/sitelink title (larger font or bold) above standard snippet/body line
                let is_curr_prominent = curr.is_bold.unwrap_or(false) || curr.font_size.unwrap_or(14) >= 16;
                let is_next_body_snippet = next.font_size.unwrap_or(14) <= 14
                    && !next.is_bold.unwrap_or(false)
                    && next.width >= 180;
                if is_curr_prominent && is_next_body_snippet {
                    continue;
                }

                // Explicit paragraph break check (interline gap >= 15px with sentence terminator)
                if v_gap >= 15 && ends_with_terminator {
                    continue;
                }

                // Trailing short line of previous paragraph (e.g. "looks like", "or striving?")
                if curr.width < 120 && v_gap >= 12 && next.width >= 180 {
                    continue;
                }

                let is_curr_head = is_likely_header(&curr, v_gap);
                let is_next_head = is_likely_header(next, 0);
                if is_curr_head || is_next_head {
                    continue;
                }

                let ends_with_continuation_punct = curr_trimmed.ends_with(',')
                    || curr_trimmed.ends_with('-')
                    || curr_trimmed.ends_with('(')
                    || curr_trimmed.ends_with('[')
                    || curr_trimmed.ends_with('\'')
                    || curr_trimmed.ends_with('"');

                // If curr is a short title/header line and next starts with uppercase and is full paragraph line,
                // curr is a standalone header above the paragraph! Do NOT merge them!
                let is_curr_short_title = curr.width < 120 && curr_trimmed.len() < 35;
                let is_next_full_para = next.width >= 160 && next_trimmed.len() >= 30;
                let next_starts_upper = next_trimmed
                    .chars()
                    .next()
                    .map(|c| c.is_uppercase())
                    .unwrap_or(false);

                if is_curr_short_title
                    && is_next_full_para
                    && next_starts_upper
                    && !ends_with_continuation_punct
                {
                    continue;
                }

                // If BOTH curr and next are short standalone lines (width < 140 or len < 24)
                // and next starts with an uppercase letter, they are separate menu/list items or table cells,
                // NOT parts of a continuous paragraph!
                let is_curr_short_item = curr.width < 140 && curr_trimmed.len() < 24;
                let is_next_short_item = next.width < 140 && next_trimmed.len() < 24;
                if is_curr_short_item && is_next_short_item && (next_starts_upper || v_gap >= 6) && !ends_with_continuation_punct {
                    continue;
                }

                // Check background color compatibility
                let bg_compatible = match (
                    curr.bg_color.as_deref().and_then(parse_hex_color),
                    next.bg_color.as_deref().and_then(parse_hex_color),
                ) {
                    (Some(c1), Some(c2)) => color_dist_rgb(c1, c2) <= 35,
                    _ => true,
                };
                if !bg_compatible {
                    continue;
                }

                let next_starts_lowercase = next_trimmed
                    .chars()
                    .next()
                    .map(|c| c.is_lowercase())
                    .unwrap_or(false);

                // In continuous columns (x_diff <= 18, v_gap <= 22), lines of a paragraph
                // naturally flow across sentences. Only short orphan lines ending with period break paragraph.
                let is_column_continuation = (x_diff <= 18 && v_gap <= 22)
                    && (curr.width >= 140 || !ends_with_terminator);

                let is_continuation = !ends_with_terminator
                    || next_starts_lowercase
                    || ends_with_continuation_punct
                    || is_column_continuation;

                if is_continuation && v_gap < best_v_gap {
                    best_v_gap = v_gap;
                    best_j = Some(j);
                }
            }

            if let Some(j) = best_j {
                let next = &lines[j];
                merged_flags[j] = true;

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
            } else {
                break;
            }
        }

        blocks.push(curr);
    }

    *lines = blocks;
}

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
            && (t.len() <= 12 || t.ends_with("...") || t == "napi..." || t == "Ip" || t.chars().all(|c| !c.is_alphanumeric() || c.is_ascii_punctuation()));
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
        let mut color_spans: Vec<super::trait_def::ColorSpan> = Vec::new();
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ocr::trait_def::{DetectedLine, DetectedWord, OcrProvider};
    use crate::ocr::NativePluginOcr;
    use std::path::PathBuf;

    fn get_debug_image_path(filename: &str) -> Option<PathBuf> {
        if let Ok(dir) = std::env::var("VISIGLOT_TEST_IMAGE_DIR") {
            let p = std::path::Path::new(&dir).join(filename);
            if p.exists() {
                return Some(p);
            }
        }
        let fallback = std::path::Path::new("tests/fixtures").join(filename);
        if fallback.exists() {
            Some(fallback)
        } else {
            None
        }
    }

    #[tokio::test]
    async fn test_full_pipeline_on_reddit_feed_image() {
        let Some(path) = get_debug_image_path("reddit_feed.png") else {
            return;
        };
        let bytes = match std::fs::read(path) {
            Ok(b) => b,
            Err(e) => {
                println!("Cannot read file: {}", e);
                return;
            }
        };

        let win_ocr = NativePluginOcr::new("windows_ocr", "{}");
        let result = win_ocr.recognize_structured(&bytes, "en").await;
        let structured = match result {
            Ok(s) => s,
            Err(e) => {
                println!("OCR failed: {}", e);
                return;
            }
        };

        println!("\n=== REDDIT FEED RESULT (TOTAL BLOCKS: {}) ===", structured.lines.len());
        for (i, l) in structured.lines.iter().enumerate() {
            println!(
                "[FEED BLOCK {:2}] x={:3}, y={:3}, w={:3}, h={:3} | fs={:?}, bold={:?}, bg={:?}, col={:?} | '{}'",
                i,
                l.x, l.y, l.width, l.height,
                l.font_size, l.is_bold, l.bg_color, l.text_color,
                if l.text.chars().count() > 60 { format!("{}...", l.text.chars().take(57).collect::<String>()) } else { l.text.clone() }
            );
        }

        // Verify Help/question badge has cyan background
        let badge = structured.lines.iter().find(|l| l.text.contains("Help") || l.text.contains("question"));
        if let Some(b) = badge {
            println!("Found badge: text='{}', bg={:?}, text_col={:?}", b.text, b.bg_color, b.text_color);
            assert!(b.bg_color.is_some(), "Badge must have background color");
            let (r, g, b_col) = parse_hex_color(b.bg_color.as_ref().unwrap()).unwrap();
            // Cyan/teal has high green & blue (> 80), much higher than dark page (< 30)
            assert!(g > 70 && b_col > 70, "Badge background must be cyan/teal, got ({}, {}, {})", r, g, b_col);
        }
    }

    #[tokio::test]
    async fn test_full_pipeline_on_reddit_comments_image() {
        let Some(path) = get_debug_image_path("reddit_comments.png") else {
            return;
        };
        let bytes = match std::fs::read(path) {
            Ok(b) => b,
            Err(e) => {
                println!("Cannot read file: {}", e);
                return;
            }
        };

        let win_ocr = NativePluginOcr::new("windows_ocr", "{}");
        let result = win_ocr.recognize_structured(&bytes, "en").await;
        let structured = match result {
            Ok(s) => s,
            Err(e) => {
                println!("OCR failed: {}", e);
                return;
            }
        };

        println!("\n=== FULL PIPELINE RESULT (TOTAL BLOCKS: {}) ===", structured.lines.len());
        for (i, l) in structured.lines.iter().enumerate() {
            println!(
                "[BLOCK {:2}] x={:3}, y={:3}, w={:3}, h={:3} | fs={:?}, bold={:?}, bg={:?}, col={:?} | '{}'",
                i,
                l.x, l.y, l.width, l.height,
                l.font_size, l.is_bold, l.bg_color, l.text_color,
                if l.text.chars().count() > 60 { format!("{}...", l.text.chars().take(57).collect::<String>()) } else { l.text.clone() }
            );
        }
    }

    #[test]
    fn test_diagnose_reddit_comments_image() {
        let Some(path) = get_debug_image_path("reddit_comments.png") else {
            return;
        };
        let bytes = match std::fs::read(path) {
            Ok(b) => b,
            Err(e) => {
                println!("Cannot read file: {}", e);
                return;
            }
        };

        // Let's use lines extracted by Windows OCR
        let mut lines = vec![
            DetectedLine {
                text: "• 25 min temu".to_string(),
                x: 86, y: 35, width: 66, height: 9,
                ..Default::default()
            },
            DetectedLine {
                text: "I'm a fan of UBI if it is truly unconditional, however I can easily imagine a scenario where it becomes conditional on".to_string(),
                x: 42, y: 63, width: 623, height: 13,
                ..Default::default()
            },
            DetectedLine {
                text: "'being a good citizen' and for one don't trust the government being the ones who get to decide what a good".to_string(),
                x: 42, y: 81, width: 599, height: 12,
                ..Default::default()
            },
            DetectedLine {
                text: "citizen looks like".to_string(),
                x: 42, y: 98, width: 88, height: 10,
                ..Default::default()
            },
            DetectedLine {
                text: "Głosuj Odpowiedz Nagródź Udostępnij".to_string(),
                x: 63, y: 126, width: 314, height: 11,
                ..Default::default()
            },
            DetectedLine {
                text: "Thats exactly what i think its going to happen lol. UBI would be the ultimate control tool.".to_string(),
                x: 63, y: 178, width: 440, height: 12,
                ..Default::default()
            },
            DetectedLine {
                text: "Głosuj Odpowiedz Nagródź Udostępnij".to_string(),
                x: 84, y: 206, width: 314, height: 11,
                ..Default::default()
            },
            DetectedLine {
                text: "Even if UBI and asset redistribution did happen, what would you do if you didn't like your life circumstance? What".to_string(),
                x: 42, y: 284, width: 602, height: 12,
                ..Default::default()
            },
            DetectedLine {
                text: "if you don't like where you live? What if you don't like the people you're surrounded by? What if you are ambitious".to_string(),
                x: 42, y: 302, width: 610, height: 12,
                ..Default::default()
            },
            DetectedLine {
                text: "or striving?".to_string(),
                x: 42, y: 320, width: 60, height: 10,
                ..Default::default()
            },
            DetectedLine {
                text: "The working population will completely lose its leverage and agency in society without work. Not having to work is".to_string(),
                x: 42, y: 348, width: 611, height: 12,
                ..Default::default()
            },
            DetectedLine {
                text: "excellent. Not being able to work because robots do everything better is horrible.".to_string(),
                x: 42, y: 366, width: 450, height: 12,
                ..Default::default()
            },
            DetectedLine {
                text: "I think the reality may in fact be that this future we are thinking about where robots and AI do all labour and take".to_string(),
                x: 42, y: 394, width: 625, height: 12,
                ..Default::default()
            },
            DetectedLine {
                text: "care of absolutely everything that requires any sort of work is fundamentally incompatible with humanity.".to_string(),
                x: 42, y: 412, width: 571, height: 12,
                ..Default::default()
            },
            DetectedLine {
                text: "4 Odpowiedz B 1 Udostępnij".to_string(),
                x: 62, y: 443, width: 254, height: 14,
                ..Default::default()
            },
            DetectedLine {
                text: "o".to_string(),
                x: 752, y: 391, width: 28, height: 29,
                ..Default::default()
            },
            DetectedLine {
                text: "u/DnDNecromantic".to_string(),
                x: 787, y: 250, width: 105, height: 10,
                ..Default::default()
            },
        ];

        enrich_lines_with_style(&bytes, &mut lines);

        for (i, l) in lines.iter().enumerate() {
            println!(
                "[LINE {}] text='{}' | x={}, y={}, w={}, h={} | fs={:?}, bold={:?}, bg={:?}, col={:?}",
                i,
                if l.text.chars().count() > 40 { format!("{}...", l.text.chars().take(37).collect::<String>()) } else { l.text.clone() },
                l.x, l.y, l.width, l.height,
                l.font_size, l.is_bold, l.bg_color, l.text_color
            );
        }
    }

    #[test]
    fn test_badge_background_sampling() {
        let mut img = image::RgbaImage::new(100, 50);
        // Fill whole image with dark page color (14, 17, 19)
        for p in img.pixels_mut() {
            *p = image::Rgba([14, 17, 19, 255]);
        }
        // Draw a cyan pill badge from x=20..80, y=15..35 with cyan (45, 130, 137)
        for y in 15..35 {
            for x in 20..80 {
                img.put_pixel(x, y, image::Rgba([45, 130, 137, 255]));
            }
        }
        // Draw white text strokes inside the pill from x=30..70, y=20..30
        for y in 20..30 {
            for x in 30..70 {
                if (x + y) % 3 == 0 {
                    img.put_pixel(x, y, image::Rgba([255, 255, 255, 255]));
                }
            }
        }

        let dyn_img = image::DynamicImage::ImageRgba8(img);
        let outer_bg = (14, 17, 19);
        // The text box is [28, 18, 44, 14]
        let bg = sample_box_background_color(&dyn_img, 100, 50, 28, 18, 44, 14, outer_bg);
        assert_eq!(bg, (45, 130, 137), "Must detect cyan pill container background, NOT black page background!");
    }

    #[test]
    fn test_gemini_sidebar_lines() {
        let mut lines = vec![
            DetectedLine {
                text: "GeminiAI".to_string(),
                x: 739,
                y: 24,
                width: 59,
                height: 13,
                ..Default::default()
            },
            DetectedLine {
                text: "Gemini AI is a neural network that has been".to_string(),
                x: 739,
                y: 44,
                width: 243,
                height: 13,
                ..Default::default()
            },
            DetectedLine {
                text: "trained on a massive dataset of text and".to_string(),
                x: 739,
                y: 63,
                width: 238,
                height: 12,
                ..Default::default()
            },
            DetectedLine {
                text: "code. This dataset includes books, articles,".to_string(),
                x: 739,
                y: 81,
                width: 241,
                height: 11,
                ..Default::default()
            },
            DetectedLine {
                text: "code repositories, and other forms of text.".to_string(),
                x: 739,
                y: 100,
                width: 240,
                height: 13,
                ..Default::default()
            },
        ];

        group_lines_into_blocks(&mut lines);
        for (idx, l) in lines.iter().enumerate() {
            println!("Block {}: x={}, y={}, w={}, h={}, text={}", idx, l.x, l.y, l.width, l.height, l.text);
        }
        assert_eq!(lines.len(), 2, "GeminiAI title + 1 merged paragraph");
    }

    #[test]
    fn test_group_multiline_paragraph() {
        let mut lines = vec![
            DetectedLine {
                text: "• Translates on-screen text in place: the translation replaces the original, with a matching background and font,".to_string(),
                x: 104,
                y: 121,
                width: 817,
                height: 17,
                words: vec![
                    DetectedWord { text: "•".to_string(), x: 104, y: 125, width: 6, height: 7, color: None },
                    DetectedWord { text: "Translates".to_string(), x: 121, y: 121, width: 72, height: 13, color: None },
                ],
                ..Default::default()
            },
            DetectedLine {
                text: "instead of appearing in a separate box.".to_string(),
                x: 122,
                y: 146,
                width: 285,
                height: 17,
                words: vec![
                    DetectedWord { text: "instead".to_string(), x: 122, y: 146, width: 52, height: 13, color: None },
                    DetectedWord { text: "box.".to_string(), x: 377, y: 146, width: 30, height: 13, color: None },
                ],
                ..Default::default()
            },
        ];

        group_lines_into_blocks(&mut lines);
        assert_eq!(lines.len(), 1, "Wrapped bullet lines should merge into a single block");
        assert_eq!(lines[0].x, 104);
        assert_eq!(lines[0].y, 121);
        assert_eq!(lines[0].width, 817);
        assert_eq!(lines[0].height, 42);
        assert!(lines[0].text.contains("instead of appearing"));
    }

    #[test]
    fn test_keep_headers_isolated() {
        let mut lines = vec![
            DetectedLine {
                text: "Features".to_string(),
                x: 90,
                y: 65,
                width: 94,
                height: 28,
                words: vec![
                    DetectedWord { text: "Features".to_string(), x: 90, y: 65, width: 94, height: 28, color: None },
                ],
                ..Default::default()
            },
            DetectedLine {
                text: "• Translates on-screen text in place:".to_string(),
                x: 104,
                y: 121,
                width: 300,
                height: 17,
                words: vec![
                    DetectedWord { text: "•".to_string(), x: 104, y: 121, width: 6, height: 7, color: None },
                ],
                ..Default::default()
            },
        ];

        group_lines_into_blocks(&mut lines);
        assert_eq!(lines.len(), 2, "Header must never merge with following bullet item");
        assert_eq!(lines[0].text, "Features");
    }

    #[test]
    fn test_keep_separate_bullets_isolated() {
        let mut lines = vec![
            DetectedLine {
                text: "• Item 1 description.".to_string(),
                x: 100,
                y: 100,
                width: 200,
                height: 16,
                ..Default::default()
            },
            DetectedLine {
                text: "• Item 2 description.".to_string(),
                x: 100,
                y: 122,
                width: 200,
                height: 16,
                ..Default::default()
            },
        ];

        group_lines_into_blocks(&mut lines);
        assert_eq!(lines.len(), 2, "Separate bullet points must remain independent blocks");
    }

    #[test]
    fn test_reddit_loose_multiline_merging() {
        let mut lines = vec![
            DetectedLine {
                text: "Ill intended fabricated Gemini".to_string(),
                x: 120,
                y: 100,
                width: 250,
                height: 12,
                words: vec![
                    DetectedWord { text: "Ill".to_string(), x: 120, y: 100, width: 20, height: 12, color: None },
                    DetectedWord { text: "intended".to_string(), x: 145, y: 100, width: 60, height: 12, color: None },
                    DetectedWord { text: "Gemini".to_string(), x: 280, y: 100, width: 50, height: 13, color: None },
                ],
                ..Default::default()
            },
            DetectedLine {
                text: "prompts violate rule 2".to_string(),
                x: 120,
                y: 128, // v_gap = 128 - (100 + 12) = 16px (loose Reddit/web line spacing)
                width: 170,
                height: 12,
                words: vec![
                    DetectedWord { text: "prompts".to_string(), x: 120, y: 128, width: 55, height: 12, color: None },
                    DetectedWord { text: "violate".to_string(), x: 180, y: 128, width: 45, height: 12, color: None },
                    DetectedWord { text: "rule 2".to_string(), x: 230, y: 128, width: 40, height: 12, color: None },
                ],
                ..Default::default()
            },
        ];

        group_lines_into_blocks(&mut lines);
        assert_eq!(lines.len(), 1, "Wrapped Reddit rule lines with 16px v_gap must merge into 1 block");
        assert_eq!(lines[0].text, "Ill intended fabricated Gemini prompts violate rule 2");
        assert_eq!(lines[0].height, 40); // 128 + 12 - 100 = 40px
    }

    #[test]
    fn test_interleaved_side_column_does_not_break_paragraph() {
        let mut lines = vec![
            DetectedLine {
                text: "Context and source when".to_string(),
                x: 80,
                y: 95,
                width: 200,
                height: 12,
                ..Default::default()
            },
            DetectedLine {
                text: "v".to_string(), // Dropdown arrow in separate right column at x=400
                x: 400,
                y: 108,
                width: 14,
                height: 14,
                ..Default::default()
            },
            DetectedLine {
                text: "posting some screenshot portraying information.".to_string(),
                x: 80,
                y: 118,
                width: 250,
                height: 12,
                ..Default::default()
            },
        ];

        group_lines_into_blocks(&mut lines);
        assert_eq!(lines.len(), 2, "Paragraph lines in x=80 must merge despite interleaved x=400 arrow");
        let merged_p = lines.iter().find(|l| l.x == 80).expect("Paragraph should exist at x=80");
        assert!(merged_p.text.contains("Context and source when posting some screenshot"));
    }

    #[test]
    fn test_full_pipeline_on_torrent_site_image() {
        let mut lines = vec![
            DetectedLine { text: "PARACISE".to_string(), x: 108, y: 142, width: 69, height: 20, ..Default::default() },
            DetectedLine { text: "Doda': AlicjaG".to_string(), x: 75, y: 275, width: 86, height: 11, ..Default::default() },
            DetectedLine { text: "Data".to_string(), x: 75, y: 289, width: 27, height: 8, ..Default::default() },
            DetectedLine { text: "TV/SeriaIe • Kryminalny".to_string(), x: 290, y: 55, width: 140, height: 11, ..Default::default() },
            DetectedLine { text: "Smierć pod palmami - Death in Paradise *2011-2019* [SOI-S07]".to_string(), x: 224, y: 59, width: 482, height: 12, ..Default::default() },
            DetectedLine { text: "W załączonym linku poprawiony sezon 6".to_string(), x: 224, y: 112, width: 223, height: 11, ..Default::default() },
            DetectedLine { text: "...( Info".to_string(), x: 224, y: 139, width: 58, height: 11, ..Default::default() },
            DetectedLine { text: "Produkda: Wielka Brytania".to_string(), x: 224, y: 164, width: 162, height: 12, ..Default::default() },
            DetectedLine { text: "Gatunek: Komedia kryminalna".to_string(), x: 224, y: 177, width: 181, height: 12, ..Default::default() },
            DetectedLine { text: "Premiera: 2011-10-25 (świat), 2012-10-08 (dvd)".to_string(), x: 224, y: 190, width: 268, height: 12, ..Default::default() },
            DetectedLine { text: "Muzyka: Magnus Fiennes".to_string(), x: 224, y: 203, width: 156, height: 12, ..Default::default() },
            DetectedLine { text: "Zdjęcia: Simon Sue Gibson".to_string(), x: 224, y: 216, width: 166, height: 12, ..Default::default() },
            DetectedLine { text: "Liczba serii 8".to_string(), x: 224, y: 229, width: 79, height: 10, ..Default::default() },
            DetectedLine { text: "Liczba odcinków 64".to_string(), x: 224, y: 242, width: 119, height: 11, ..Default::default() },
            DetectedLine { text: "Opis".to_string(), x: 224, y: 268, width: 35, height: 11, ..Default::default() },
            DetectedLine { text: "inspektor Richard Poole (Ben Miller) zostaje wysłany na maleńką wyspę Saint-Maire na".to_string(), x: 224, y: 294, width: 534, height: 12, ..Default::default() },
            DetectedLine { text: "2019-10-01".to_string(), x: 75, y: 301, width: 64, height: 10, ..Default::default() },
            DetectedLine { text: "Karaibach, by rozwikłać zagadkę tajemniczego morderstwa. Policjant nie może zaaklimatyzować się w".to_string(), x: 224, y: 307, width: 578, height: 12, ..Default::default() },
            DetectedLine { text: "Rozmiar: 108.78 GB".to_string(), x: 75, y: 315, width: 118, height: 11, ..Default::default() },
            DetectedLine { text: "nowyrn miejscu, które wydaje się rajem. On jednak nie znosi słońca, morza i piasku. Trafia do".to_string(), x: 224, y: 320, width: 560, height: 12, ..Default::default() },
            DetectedLine { text: "rozpadającego się komisariatu. Nowy zespół Poola ma swoje własne metody, które nie odpowiadają".to_string(), x: 224, y: 333, width: 577, height: 12, ..Default::default() },
            DetectedLine { text: "komisarzowi. Zadziorna i błyskotliwa sierżant Camille Bordey (Sara Martins) kieruje się instynktem.".to_string(), x: 224, y: 346, width: 590, height: 12, ..Default::default() },
            DetectedLine { text: "133 razy".to_string(), x: 134, y: 354, width: 52, height: 10, ..Default::default() },
            DetectedLine { text: "Funkcjonariusz Dwayne Myers (Danny John-)ules) według Richarda za bardzo spoufala się z".to_string(), x: 224, y: 359, width: 555, height: 12, ..Default::default() },
            DetectedLine { text: "przestępcami, a sierżant Fidel Best (Gary Carr) jest uczciwy i szczery do bólu. Tymczasem w".to_string(), x: 224, y: 372, width: 564, height: 12, ..Default::default() },
            DetectedLine { text: "Komentarze: I".to_string(), x: 75, y: 380, width: 87, height: 8, ..Default::default() },
            DetectedLine { text: "malowniczym miejscu".to_string(), x: 224, y: 385, width: 120, height: 11, ..Default::default() },
            DetectedLine { text: "*[Zobacz cały opis]«".to_string(), x: 224, y: 424, width: 114, height: 11, ..Default::default() },
            DetectedLine { text: "Przeg ląd aj".to_string(), x: 409, y: 490, width: 70, height: 12, ..Default::default() },
            DetectedLine { text: "< < Poprzdnia".to_string(), x: 346, y: 535, width: 91, height: 11, ..Default::default() },
            DetectedLine { text: "Następna".to_string(), x: 461, y: 536, width: 58, height: 10, ..Default::default() },
        ];

        let Some(path) = get_debug_image_path("torrent_site.png") else {
            return;
        };
        if let Ok(bytes) = std::fs::read(path) {
            enrich_lines_with_style(&bytes, &mut lines);

            // 1. Verify that Key: Value lines are NOT merged together
            let prod = lines.iter().find(|l| l.text.contains("Produkda")).expect("Produkcja should exist");
            assert_eq!(prod.text, "Produkda: Wielka Brytania", "Produkcja must NOT merge with Gatunek");

            let gatunek = lines.iter().find(|l| l.text.contains("Gatunek")).expect("Gatunek should exist");
            assert_eq!(gatunek.text, "Gatunek: Komedia kryminalna", "Gatunek must NOT merge with Premiera");

            let liczba_s = lines.iter().find(|l| l.text.contains("Liczba serii")).expect("Liczba serii should exist");
            assert_eq!(liczba_s.text, "Liczba serii 8", "Liczba serii must remain isolated");

            // 2. Verify that the synopsis paragraph is merged into 1 cohesive block
            let synopsis = lines.iter().find(|l| l.text.contains("inspektor Richard Poole")).expect("Synopsis must exist");
            assert!(synopsis.text.contains("malowniczym miejscu"), "All synopsis lines must form 1 cohesive block");
            assert!(!synopsis.text.contains("Liczba odcinków"), "Synopsis must NOT contain table metadata");
            assert!(!synopsis.text.contains("Zobacz cały opis"), "Synopsis must NOT absorb footer button");

            // 3. Verify that Przeglądaj button background is metallic/grey, NOT white (#ffffff)
            let button = lines.iter().find(|l| l.text.contains("Przeg ląd aj")).expect("Button must exist");
            let btn_bg = button.bg_color.as_deref().unwrap_or("");
            assert_ne!(btn_bg, "#ffffff", "Silver button must NOT sample pure white text as background!");

            println!("Torrent test passed! Remaining blocks count: {}", lines.len());
        }
    }

    #[test]
    fn test_full_pipeline_on_github_repo_image() {
        let mut lines = vec![
            DetectedLine { text: "<> Code".to_string(), x: 12, y: 10, width: 45, height: 11, ..Default::default() },
            DetectedLine { text: "Issues 91".to_string(), x: 80, y: 10, width: 50, height: 11, ..Default::default() },
            DetectedLine { text: "Pull requests 101".to_string(), x: 155, y: 10, width: 85, height: 11, ..Default::default() },
            DetectedLine { text: "Actions".to_string(), x: 265, y: 10, width: 40, height: 11, ..Default::default() },
            DetectedLine { text: "Projects".to_string(), x: 330, y: 10, width: 42, height: 11, ..Default::default() },
            DetectedLine { text: "Security and quality".to_string(), x: 395, y: 10, width: 100, height: 11, ..Default::default() },
            DetectedLine { text: "Insights".to_string(), x: 520, y: 10, width: 45, height: 11, ..Default::default() },
            DetectedLine { text: "Handy".to_string(), x: 168, y: 49, width: 40, height: 14, ..Default::default() },
            DetectedLine { text: "Public".to_string(), x: 215, y: 50, width: 35, height: 12, ..Default::default() },
            DetectedLine { text: ".cargo".to_string(), x: 175, y: 177, width: 35, height: 10, ..Default::default() },
            DetectedLine { text: "remove sccache dep".to_string(), x: 407, y: 177, width: 110, height: 10, ..Default::default() },
            DetectedLine { text: "last year".to_string(), x: 725, y: 177, width: 45, height: 10, ..Default::default() },
            DetectedLine { text: ".github".to_string(), x: 175, y: 203, width: 40, height: 10, ..Default::default() },
            DetectedLine { text: "docs/troubleshooting/ubuntu-26-04-gnome-w...".to_string(), x: 175, y: 287, width: 180, height: 10, ..Default::default() },
            DetectedLine { text: "src-tauri".to_string(), x: 175, y: 450, width: 50, height: 10, ..Default::default() },
            DetectedLine { text: "About".to_string(), x: 799, y: 98, width: 35, height: 12, ..Default::default() },
        ];

        let Some(path) = get_debug_image_path("github_repo.png") else {
            return;
        };
        if let Ok(bytes) = std::fs::read(path) {
            enrich_lines_with_style(&bytes, &mut lines);

            // 1. Verify that all horizontal navbar items are harmonized to the same body font size (<= 15px)
            let insights = lines.iter().find(|l| l.text == "Insights").expect("Insights must exist");
            let pull_req = lines.iter().find(|l| l.text.contains("Pull requests")).expect("Pull requests must exist");
            assert_eq!(insights.font_size, pull_req.font_size, "Navbar items must have identical font sizes");
            assert_eq!(insights.is_bold, Some(false), "Navbar items must not be bold headers");

            // 2. Verify that Handy is a single-line title (line_count == 1)
            let handy = lines.iter().find(|l| l.text == "Handy").expect("Handy must exist");
            assert_eq!(handy.line_count, Some(1), "Handy must be recognized as line_count = 1");

            // 3. Verify that table filenames and commits do NOT merge together
            let cargo_l = lines.iter().find(|l| l.text == ".cargo").expect(".cargo must exist");
            assert_eq!(cargo_l.text, ".cargo", ".cargo must NOT merge with adjacent row or commit");

            let docs_l = lines.iter().find(|l| l.text.contains("docs/")).expect("docs must exist");
            assert_eq!(docs_l.text, "docs/troubleshooting/ubuntu-26-04-gnome-w...", "File paths must remain standalone");

            println!("GitHub repo test passed!");
        }
    }

    #[test]
    fn test_sidebar_menu_items_do_not_merge() {
        let mut lines = vec![
            DetectedLine { text: "Views".to_string(), x: 28, y: 435, width: 40, height: 12, ..Default::default() },
            DetectedLine { text: "Projects".to_string(), x: 28, y: 455, width: 55, height: 12, ..Default::default() },
            DetectedLine { text: "Milestones".to_string(), x: 28, y: 475, width: 65, height: 12, ..Default::default() },
            DetectedLine { text: "Labels".to_string(), x: 28, y: 495, width: 45, height: 12, ..Default::default() },
        ];

        group_lines_into_blocks(&mut lines);
        assert_eq!(lines.len(), 4, "Sidebar menu items must NEVER merge into each other!");
        assert_eq!(lines[0].text, "Views");
        assert_eq!(lines[1].text, "Projects");
        assert_eq!(lines[2].text, "Milestones");
        assert_eq!(lines[3].text, "Labels");
    }

    #[test]
    fn test_full_pipeline_on_github_issues_image() {
        let mut lines = vec![
            DetectedLine { text: "Views".to_string(), x: 28, y: 435, width: 40, height: 12, ..Default::default() },
            DetectedLine { text: "Projects".to_string(), x: 28, y: 455, width: 55, height: 12, ..Default::default() },
            DetectedLine { text: "Milestones".to_string(), x: 28, y: 475, width: 65, height: 12, ..Default::default() },
            DetectedLine { text: "Labels".to_string(), x: 28, y: 495, width: 45, height: 12, ..Default::default() },
            DetectedLine { text: "New issue".to_string(), x: 915, y: 165, width: 75, height: 28, ..Default::default() },
            DetectedLine { text: "Preparing the game failed (???)".to_string(), x: 218, y: 480, width: 220, height: 14, ..Default::default() },
        ];

        let Some(path) = get_debug_image_path("github_issues.png") else {
            return;
        };
        if let Ok(bytes) = std::fs::read(path) {
            enrich_lines_with_style(&bytes, &mut lines);

            // 1. Verify that sidebar items remain discrete
            assert_eq!(lines.iter().filter(|l| l.x == 28).count(), 4, "Sidebar items must stay separate");

            // 2. Verify that New issue button is detected with single line_count
            let new_issue = lines.iter().find(|l| l.text == "New issue").expect("New issue must exist");
            assert_eq!(new_issue.line_count, Some(1));

            println!("GitHub issues test passed!");
        }
    }

    #[tokio::test]
    async fn test_diagnose_reddit_sidebar_image() {
        let Some(path) = get_debug_image_path("reddit_sidebar.png") else {
            return;
        };
        if let Ok(bytes) = std::fs::read(path) {
            let win_ocr = NativePluginOcr::new("windows_ocr", "{}");
            if let Ok(res) = win_ocr.recognize_structured(&bytes, "en").await {
                println!("\n=== CLEAN REDDIT RESULT ({} blocks) ===", res.lines.len());
                for (i, l) in res.lines.iter().enumerate() {
                    println!("[REDDIT {:2}] x={:3}, y={:3}, w={:3}, h={:3} | fs={:?}, bold={:?}, bg={:?}, col={:?} | '{}'",
                        i, l.x, l.y, l.width, l.height, l.font_size, l.is_bold, l.bg_color, l.text_color,
                        if l.text.chars().count() > 60 { l.text.chars().take(55).collect::<String>() } else { l.text.clone() });
                }
            }
        }
    }

    #[tokio::test]
    async fn test_diagnose_wikipedia_image() {
        let Some(path) = get_debug_image_path("wikipedia.png") else {
            return;
        };
        if let Ok(bytes) = std::fs::read(path) {
            let win_ocr = NativePluginOcr::new("windows_ocr", "{}");
            if let Ok(res) = win_ocr.recognize_structured(&bytes, "en").await {
                println!("\n=== WIKIPEDIA RESULT ({} blocks) ===", res.lines.len());
                for (i, l) in res.lines.iter().enumerate() {
                    println!("[WIKI {:2}] x={:3}, y={:3}, w={:3}, h={:3} | fs={:?}, bold={:?}, bg={:?}, col={:?} | '{}'",
                        i, l.x, l.y, l.width, l.height, l.font_size, l.is_bold, l.bg_color, l.text_color,
                        if l.text.chars().count() > 60 { l.text.chars().take(55).collect::<String>() } else { l.text.clone() });
                }
            }
        }
    }

    #[tokio::test]
    async fn test_diagnose_sharex_image() {
        let Some(path) = get_debug_image_path("sharex.png") else {
            return;
        };
        if let Ok(bytes) = std::fs::read(path) {
            let win_ocr = NativePluginOcr::new("windows_ocr", "{}");
            if let Ok(res) = win_ocr.recognize_structured(&bytes, "en").await {
                println!("\n=== SHAREX RESULT ({} blocks) ===", res.lines.len());
                for (i, l) in res.lines.iter().enumerate() {
                    println!("[SHAREX {:2}] x={:3}, y={:3}, w={:3}, h={:3} | fs={:?}, bold={:?}, bg={:?}, col={:?} | '{}'",
                        i, l.x, l.y, l.width, l.height, l.font_size, l.is_bold, l.bg_color, l.text_color,
                        if l.text.chars().count() > 60 { l.text.chars().take(55).collect::<String>() } else { l.text.clone() });
                }
            }
        }
    }

    #[tokio::test]
    async fn test_diagnose_google_search_image() {
        let Some(path) = get_debug_image_path("google_search.png") else {
            return;
        };
        if let Ok(bytes) = std::fs::read(path) {
            let win_ocr = NativePluginOcr::new("windows_ocr", "{}");
            if let Ok(res) = win_ocr.recognize_structured(&bytes, "en").await {
                println!("\n=== GOOGLE SEARCH RESULT ({} blocks) ===", res.lines.len());
                for (i, l) in res.lines.iter().enumerate() {
                    println!("[SERP {:2}] x={:3}, y={:3}, w={:3}, h={:3} | fs={:?}, bold={:?}, bg={:?}, col={:?} | '{}'",
                        i, l.x, l.y, l.width, l.height, l.font_size, l.is_bold, l.bg_color, l.text_color,
                        if l.text.chars().count() > 60 { l.text.chars().take(55).collect::<String>() } else { l.text.clone() });
                }
            }
        }
    }

    #[tokio::test]
    async fn test_diagnose_github_repo_image() {
        let Some(path) = get_debug_image_path("github_repo.png") else {
            return;
        };
        if let Ok(bytes) = std::fs::read(path) {
            let win_ocr = NativePluginOcr::new("windows_ocr", "{}");
            if let Ok(res) = win_ocr.recognize_structured(&bytes, "en").await {
                println!("\n=== GITHUB REPO RESULT ({} blocks) ===", res.lines.len());
                for (i, l) in res.lines.iter().enumerate() {
                    println!("[GH {:2}] x={:3}, y={:3}, w={:3}, h={:3} | fs={:?}, bold={:?}, cnt={:?}, bg={:?}, col={:?} | '{}'",
                        i, l.x, l.y, l.width, l.height, l.font_size, l.is_bold, l.line_count, l.bg_color, l.text_color,
                        if l.text.chars().count() > 60 { l.text.chars().take(55).collect::<String>() } else { l.text.clone() });
                }
            }
        }
    }

    #[tokio::test]
    async fn test_diagnose_torrent_image() {
        let Some(path) = get_debug_image_path("reddit_sidebar.png") else {
            return;
        };
        if let Ok(bytes) = std::fs::read(path) {
            let win_ocr = NativePluginOcr::new("windows_ocr", "{}");
            if let Ok(res) = win_ocr.recognize_structured(&bytes, "pl").await {
                println!("\n=== TORRENT RESULT ({} blocks) ===", res.lines.len());
                for (i, l) in res.lines.iter().enumerate() {
                    println!("[TORRENT {:2}] x={:3}, y={:3}, w={:3}, h={:3} | fs={:?}, bold={:?}, cnt={:?}, bg={:?}, col={:?} | '{}'",
                        i, l.x, l.y, l.width, l.height, l.font_size, l.is_bold, l.line_count, l.bg_color, l.text_color,
                        if l.text.chars().count() > 60 { l.text.chars().take(55).collect::<String>() } else { l.text.clone() });
                }
            }
        }
    }

    #[tokio::test]
    async fn test_diagnose_code_editor_image() {
        let Some(path) = get_debug_image_path("code_editor.png") else {
            return;
        };
        if let Ok(bytes) = std::fs::read(path) {
            let win_ocr = NativePluginOcr::new("windows_ocr", "{}");
            if let Ok(res) = win_ocr.recognize_structured(&bytes, "en").await {
                println!("\n=== CODE EDITOR RESULT ({} blocks) ===", res.lines.len());
                for (i, l) in res.lines.iter().enumerate() {
                    println!("[CODE {:2}] x={:3}, y={:3}, w={:3}, h={:3} | fs={:?}, bold={:?}, cnt={:?}, bg={:?}, col={:?} | '{}'",
                        i, l.x, l.y, l.width, l.height, l.font_size, l.is_bold, l.line_count, l.bg_color, l.text_color,
                        if l.text.chars().count() > 65 { l.text.chars().take(60).collect::<String>() } else { l.text.clone() });
                }
            }
        }
    }

    #[test]
    fn test_extract_ocr_text_plain_and_json() {
        assert_eq!(extract_ocr_text("Plain recognized text"), "Plain recognized text");

        let json = r#"{"text":"Extracted from structured JSON","lines":[]}"#;
        assert_eq!(extract_ocr_text(json), "Extracted from structured JSON");
    }

    #[test]
    fn test_parse_and_enrich_structured_result_plain_and_json() {
        let dummy_png = [
            0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48,
            0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00,
            0x00, 0x1F, 0x15, 0xC4, 0x89, 0x00, 0x00, 0x00, 0x0A, 0x49, 0x44, 0x41, 0x54, 0x78,
            0x9C, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00,
            0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
        ];

        // 1. Plain text input
        let res_plain = parse_and_enrich_structured_result("Raw text line", &dummy_png);
        assert_eq!(res_plain.text, "Raw text line");
        assert!(res_plain.lines.is_empty());
        assert!(res_plain.color_profile.is_some());

        // 2. Structured JSON input
        let json = r#"{"text":"JSON text","lines":[{"text":"Line 1","x":0,"y":0,"width":1,"height":1,"words":[]}]}"#;
        let res_json = parse_and_enrich_structured_result(json, &dummy_png);
        assert_eq!(res_json.text, "JSON text");
        assert_eq!(res_json.lines.len(), 1);
        assert_eq!(res_json.lines[0].text, "Line 1");
        assert!(res_json.color_profile.is_some());
    }
}