use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq, Eq)]
pub struct DetectedWord {
    pub text: String,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq, Eq)]
pub struct DetectedLine {
    pub text: String,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub words: Vec<DetectedWord>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq, Eq)]
pub struct OcrStructuredResult {
    pub text: String,
    pub lines: Vec<DetectedLine>,
}

/// Konwertuje bufor RGBA8 na RGB8 z kompozycją kanału alfa na białym tle (`255, 255, 255`).
pub fn rgba_to_rgb_white_bg_bytes(
    slice: &[u8],
    width: u32,
    height: u32,
) -> Result<Vec<u8>, String> {
    let pixel_count = (width as usize)
        .checked_mul(height as usize)
        .ok_or_else(|| "Przepełnienie wymiarów obrazu".to_string())?;
    let expected_bytes = pixel_count
        .checked_mul(4)
        .ok_or_else(|| "Przepełnienie rozmiaru bufora RGBA".to_string())?;
    if slice.len() < expected_bytes {
        return Err(format!(
            "Niekompletny bufor RGBA: oczekiwano {} bajtów, otrzymano {}",
            expected_bytes,
            slice.len()
        ));
    }

    let mut rgb_vec = Vec::with_capacity(pixel_count * 3);
    for chunk in slice[..expected_bytes].chunks_exact(4) {
        let r = chunk[0];
        let g = chunk[1];
        let b = chunk[2];
        let a = chunk[3];
        if a == 255 {
            rgb_vec.push(r);
            rgb_vec.push(g);
            rgb_vec.push(b);
        } else {
            let alpha = a as u32;
            let inv_alpha = 255 - alpha;
            rgb_vec.push(((r as u32 * alpha + 255 * inv_alpha) / 255) as u8);
            rgb_vec.push(((g as u32 * alpha + 255 * inv_alpha) / 255) as u8);
            rgb_vec.push(((b as u32 * alpha + 255 * inv_alpha) / 255) as u8);
        }
    }

    Ok(rgb_vec)
}

/// Konwertuje czworobok wierzchołków `[x, y]` na osiowo wyrównany prostokąt `(x, y, width, height)`.
pub fn quad_points_to_rect(pts: &[[f32; 2]]) -> (i32, i32, u32, u32) {
    if pts.is_empty() {
        return (0, 0, 1, 1);
    }
    let min_x = pts
        .iter()
        .map(|p| p[0])
        .fold(f32::INFINITY, f32::min)
        .max(0.0)
        .round() as i32;
    let min_y = pts
        .iter()
        .map(|p| p[1])
        .fold(f32::INFINITY, f32::min)
        .max(0.0)
        .round() as i32;
    let max_x = pts
        .iter()
        .map(|p| p[0])
        .fold(f32::NEG_INFINITY, f32::max)
        .max(0.0)
        .round() as i32;
    let max_y = pts
        .iter()
        .map(|p| p[1])
        .fold(f32::NEG_INFINITY, f32::max)
        .max(0.0)
        .round() as i32;
    let w = (max_x - min_x).max(1) as u32;
    let h = (max_y - min_y).max(1) as u32;
    (min_x, min_y, w, h)
}

/// Buduje ustrukturyzowany JSON `OcrStructuredResult` z linii i czworoboków wierzchołków.
pub fn build_ocr_structured_json_from_quads<'a, I>(lines: I) -> String
where
    I: IntoIterator<Item = (&'a str, &'a [[f32; 2]])>,
{
    let mut detected_lines = Vec::new();
    for (raw_text, pts) in lines {
        let text = raw_text.trim().to_string();
        if text.is_empty() {
            continue;
        }
        let (x, y, width, height) = quad_points_to_rect(pts);
        detected_lines.push(DetectedLine {
            text: text.clone(),
            x,
            y,
            width,
            height,
            words: vec![DetectedWord {
                text,
                x,
                y,
                width,
                height,
            }],
        });
    }
    let full_text = detected_lines
        .iter()
        .map(|l| l.text.as_str())
        .collect::<Vec<_>>()
        .join("\n");
    let structured = OcrStructuredResult {
        text: full_text,
        lines: detected_lines,
    };
    serde_json::to_string(&structured).unwrap_or_else(|_| structured.text.clone())
}

/// Buduje standardowy payload JSON dla Google Cloud Vision (`DOCUMENT_TEXT_DETECTION` + `TEXT_DETECTION`).
pub fn build_google_vision_annotate_payload(image_base64: &str) -> serde_json::Value {
    serde_json::json!({
        "requests": [
            {
                "image": { "content": image_base64 },
                "features": [
                    { "type": "DOCUMENT_TEXT_DETECTION", "maxResults": 50 },
                    { "type": "TEXT_DETECTION", "maxResults": 50 }
                ]
            }
        ]
    })
}

/// Koduje surowy bufor `RGBA8` jako obraz PNG w formacie Base64.
#[cfg(feature = "image_png")]
pub fn rgba_to_png_base64(rgba: &[u8], width: u32, height: u32) -> Result<String, String> {
    use base64::Engine as _;
    let img_buf = image::RgbaImage::from_raw(width, height, rgba.to_vec())
        .ok_or_else(|| "Niepoprawny bufor obrazu RGBA".to_string())?;
    let mut png_bytes = Vec::new();
    img_buf
        .write_to(&mut std::io::Cursor::new(&mut png_bytes), image::ImageFormat::Png)
        .map_err(|e| format!("Błąd kodowania PNG: {e}"))?;
    Ok(base64::engine::general_purpose::STANDARD.encode(&png_bytes))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_rgba_to_rgb_white_bg_bytes() {
        let rgba = [10u8, 20, 30, 255, 0, 0, 0, 0];
        let rgb = rgba_to_rgb_white_bg_bytes(&rgba, 2, 1).unwrap();
        assert_eq!(rgb, vec![10, 20, 30, 255, 255, 255]);
        assert!(rgba_to_rgb_white_bg_bytes(&rgba[..4], 2, 1).is_err());
    }

    #[test]
    fn test_quad_points_to_rect() {
        let pts = [[10.2, 20.6], [50.4, 20.1], [50.4, 40.9], [10.2, 40.2]];
        assert_eq!(quad_points_to_rect(&pts), (10, 20, 40, 21));
    }

    #[test]
    fn test_build_ocr_structured_json_from_quads_and_vision_payload() {
        let pts = [[1.0_f32, 2.0], [11.0, 2.0], [11.0, 12.0], [1.0, 12.0]];
        let json_str = build_ocr_structured_json_from_quads([
            ("  Hello  ", pts.as_slice()),
            ("   ", pts.as_slice()),
            ("World", pts.as_slice()),
        ]);
        let parsed: OcrStructuredResult = serde_json::from_str(&json_str).unwrap();
        assert_eq!(parsed.text, "Hello\nWorld");
        assert_eq!(parsed.lines.len(), 2);
        assert_eq!(parsed.lines[0].width, 10);

        let payload = build_google_vision_annotate_payload("abc123");
        assert_eq!(payload["requests"][0]["image"]["content"], "abc123");
        assert_eq!(
            payload["requests"][0]["features"][0]["type"],
            "DOCUMENT_TEXT_DETECTION"
        );
    }

    #[cfg(feature = "image_png")]
    #[test]
    fn test_rgba_to_png_base64() {
        let rgba = [255u8, 0, 0, 255];
        let b64 = rgba_to_png_base64(&rgba, 1, 1).unwrap();
        assert!(!b64.is_empty());
        assert!(rgba_to_png_base64(&[0u8; 2], 1, 1).is_err());
    }
}
