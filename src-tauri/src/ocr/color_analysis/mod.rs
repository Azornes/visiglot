mod heuristics;
mod sampling;
mod styling;
#[cfg(test)]
mod tests;

use crate::ocr::trait_def::OcrStructuredResult;

pub use heuristics::{
    is_action_or_vote_bar, is_key_value_or_metadata_row, is_user_metadata_header,
};
pub(crate) use sampling::parse_hex_color;
#[cfg(target_os = "windows")]
pub(crate) use sampling::rgb_luminance;
pub use sampling::{MeasuredTypography, analyze_image_colors, measure_block_typography_from_image};
pub use styling::enrich_lines_with_style;

/// Deserializes raw OCR output (which may be JSON-encoded `OcrStructuredResult` or plain text)
/// and enriches it with image color profile and per-line styles if needed.
pub fn parse_and_enrich_structured_result(
    raw_text: &str,
    image_bytes: &[u8],
) -> OcrStructuredResult {
    let mut structured =
        serde_json::from_str::<OcrStructuredResult>(raw_text).unwrap_or_else(|_| {
            OcrStructuredResult {
                text: raw_text.to_string(),
                lines: Vec::new(),
                color_profile: None,
            }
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
