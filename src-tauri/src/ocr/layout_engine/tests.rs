use super::*;
use crate::ocr::trait_def::{DetectedLine, Rect};
use image::{Rgba, RgbaImage};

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

    assert_eq!(
        lines.len(),
        2,
        "Card header must remain separate from 2-line body paragraph"
    );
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

    assert_eq!(
        lines.len(),
        2,
        "Two paragraphs separated after a short ending line must stay separate"
    );
}
