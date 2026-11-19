mod grouping;
mod inpainting;

#[cfg(test)]
mod tests;

pub use grouping::{
    color_delta_sq, compute_safe_bounds, group_lines_into_smart_blocks, has_visual_barrier_between,
    sample_perimeter_median_color, should_merge_lines, strip_trailing_ui_icon_tokens,
};
pub use inpainting::{inpaint_stroke_patch_clean, patch_to_png_data_url};

use super::trait_def::{BlockKind, DetectedLine, HorizontalAlign, OverflowAxis, Rect};
use image::RgbaImage;

pub(super) fn parse_hex_rgb(hex: &str) -> Option<[u8; 4]> {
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
        let safe =
            compute_safe_bounds(img, idx, &tight_bounds, Some(bg), max_expand_x, max_expand_y);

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
