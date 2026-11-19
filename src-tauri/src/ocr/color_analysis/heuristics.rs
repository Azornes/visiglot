use super::sampling::{color_dist_rgb, parse_hex_color};
use crate::ocr::trait_def::DetectedLine;

pub fn is_action_or_vote_bar(text: &str) -> bool {
    let lower = text.trim().to_lowercase();
    let keywords = [
        "głosuj", "odpowiedz", "nagródź", "udostępnij", "glosuj", "nagr6d", "udostepnij",
        "vote", "reply", "share", "award", "save", "hide", "report", "follow",
    ];
    let match_count = keywords.iter().filter(|&&kw| lower.contains(kw)).count();
    match_count >= 2
        || (match_count >= 1
            && (lower.starts_with("4 ")
                || lower.starts_with('^')
                || lower.contains("odpowiedzi")
                || lower.contains("comments")))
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
    t.starts_with("Top ")
        || t.starts_with("Help/")
        || t == "OP"
        || t.starts_with("Decentralist")
        || t.starts_with("Friendly")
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
            if !key.is_empty()
                && key.len() <= 35
                && !key.contains('.')
                && !key.contains('?')
                && !key.contains('!')
            {
                return true;
            }
        }
    }

    let lower = trimmed.to_lowercase();
    let meta_prefixes = [
        "liczba serii", "liczba odcinków", "data dodania", "rozmiar:", "seedów", "peerów",
        "pobrano", "komentarze", "dodał", "kategoria:", "format:", "jakość:", "waga:",
        "czas trwania", "język:", "napisy:", "lektor:", "dubbing:", "reżyseria:", "obsada:",
        "rok produkcji", "kraj produkcji",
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
    if (trimmed.starts_with("...") || trimmed.starts_with("..("))
        && (trimmed.contains('(') || trimmed.contains(')'))
    {
        return true;
    }
    if trimmed.starts_with("==") && trimmed.ends_with("==") {
        return true;
    }
    if (trimmed.starts_with('*') || trimmed.starts_with('['))
        && (trimmed.ends_with(']') || trimmed.ends_with('«') || trimmed.ends_with('*'))
    {
        return true;
    }
    let upper = trimmed.to_uppercase();
    if upper == "OPIS"
        || upper == "INFO"
        || upper == "CECHY"
        || upper == "FEATURES"
        || upper == "ABOUT"
        || upper.starts_with("INNE SPOŁECZNOŚCI")
        || upper.starts_with("REGUŁY SPOŁECZNOŚCI")
        || upper.starts_with("OSOBY MODERUJĄCE")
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
        "integrations", "sentry", "aws", "alias", "schemaversion", "agentdefaults",
    ];
    let lower_trimmed = trimmed.to_ascii_lowercase();
    let bare_key = lower_trimmed.trim_end_matches([':', '.', ';']);
    if code_dirs.contains(&trimmed) || code_dirs.contains(&bare_key) {
        return true;
    }
    // 4. File extensions (including OCR variants with space like "factory. yaml")
    let extensions = [
        ".rs", ".ts", ".tsx", ".js", ".py", ".json", ".toml", ".lock", ".md", ".txt",
        ".png", ".jpg", ".svg", ".css", ".html", ".sh", ".bat", ".yml", ".yaml",
    ];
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
            if after.contains(':')
                || after.contains('-')
                || after.chars().all(|c| c.is_ascii_uppercase() || c == '_')
            {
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

            if is_curr_handle
                || is_curr_all_caps
                || is_curr_action
                || is_curr_meta
                || is_curr_badge
                || is_curr_kv
                || is_curr_marker
                || is_curr_file
            {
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

                if is_next_handle
                    || is_next_action
                    || is_next_meta
                    || is_next_badge
                    || is_next_kv
                    || is_next_marker
                    || is_next_file
                {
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
                if is_curr_short_item
                    && is_next_short_item
                    && (next_starts_upper || v_gap >= 6)
                    && !ends_with_continuation_punct
                {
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
