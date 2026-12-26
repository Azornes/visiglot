pub use ocr_translator_sdk::BlockKind;
use serde::{Deserialize, Serialize};
use std::future::Future;
use std::pin::Pin;

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct DetectedWord {
    pub text: String,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct ColorSpan {
    pub text: String,
    pub color: String,
    pub is_accent: bool,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, Default, PartialEq)]
pub struct Rect {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum OverflowAxis {
    HorizontalOnly,
    VerticalOnly,
    Both,
    None,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum HorizontalAlign {
    Left,
    Center,
    Right,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct DetectedLine {
    pub text: String,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub words: Vec<DetectedWord>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub translated_text: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text_color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub accent_color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bg_color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub font_size: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub is_bold: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line_count: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color_spans: Option<Vec<ColorSpan>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tight_bounds: Option<Rect>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub safe_bounds: Option<Rect>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub block_kind: Option<BlockKind>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub allowed_overflow: Option<OverflowAxis>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub alignment: Option<HorizontalAlign>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub inpainted_patch_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub inpaint_bounds: Option<Rect>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct TextColorProfile {
    pub text_color: String,
    pub bg_color: String,
    pub stroke_color: String,
    pub is_dark_bg: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct OcrStructuredResult {
    pub text: String,
    pub lines: Vec<DetectedLine>,
    pub color_profile: Option<TextColorProfile>,
}

pub trait OcrProvider: Send + Sync {
    fn name(&self) -> &str;
    fn is_available(&self) -> bool;
    fn recognize<'a>(
        &'a self,
        image_bytes: &'a [u8],
        lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<String, String>> + Send + 'a>>;

    fn recognize_structured<'a>(
        &'a self,
        image_bytes: &'a [u8],
        lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<OcrStructuredResult, String>> + Send + 'a>> {
        Box::pin(async move {
            let text = self.recognize(image_bytes, lang).await?;
            Ok(OcrStructuredResult {
                text,
                lines: Vec::new(),
                color_profile: None,
            })
        })
    }
}

#[cfg(test)]
mod tests {
    use super::BlockKind;

    #[test]
    fn block_kind_serializes_snake_case() {
        assert_eq!(
            serde_json::to_string(&BlockKind::Paragraph).unwrap(),
            "\"paragraph\""
        );
        assert_eq!(
            serde_json::to_string(&BlockKind::Header).unwrap(),
            "\"header\""
        );
        assert_eq!(
            serde_json::to_string(&BlockKind::SingleLineWidget).unwrap(),
            "\"single_line_widget\""
        );
        assert_eq!(
            serde_json::to_string(&BlockKind::TableCell).unwrap(),
            "\"table_cell\""
        );
    }
}
