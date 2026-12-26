use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum BlockKind {
    Paragraph,
    Header,
    SingleLineWidget,
    TableCell,
}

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

/// Waliduje wymiary oraz długość bufora RGBA8 i zwraca `(pixel_count, expected_bytes)`.
pub fn validate_rgba_buffer(
    slice: &[u8],
    width: u32,
    height: u32,
) -> Result<(usize, usize), String> {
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
    Ok((pixel_count, expected_bytes))
}

/// Konwertuje bufor RGBA8 na RGB8 z kompozycją kanału alfa na białym tle (`255, 255, 255`).
pub fn rgba_to_rgb_white_bg_bytes(
    slice: &[u8],
    width: u32,
    height: u32,
) -> Result<Vec<u8>, String> {
    let (pixel_count, expected_bytes) = validate_rgba_buffer(slice, width, height)?;

    let mut rgb_vec = Vec::with_capacity(pixel_count * 3);
    for &[r, g, b, a] in slice[..expected_bytes].as_chunks::<4>().0 {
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

/// Konwertuje bufor `RGBA8` na `BGRA8`. Gdy `composite_white` ma wartość `true`,
/// piksele półprzezroczyste są komponowane na białym tle (`255, 255, 255`) z kanałem alfa `255`.
pub fn rgba_to_bgra(
    rgba: &[u8],
    width: u32,
    height: u32,
    composite_white: bool,
) -> Result<Vec<u8>, String> {
    let (_pixel_count, expected_bytes) = validate_rgba_buffer(rgba, width, height)?;

    let mut bgra = Vec::with_capacity(expected_bytes);
    for &[r, g, b, a] in rgba[..expected_bytes].as_chunks::<4>().0 {
        if !composite_white || a == 255 {
            bgra.push(b);
            bgra.push(g);
            bgra.push(r);
            bgra.push(a);
        } else {
            let alpha = a as u32;
            let inv = 255 - alpha;
            bgra.push(((b as u32 * alpha + 255 * inv) / 255) as u8);
            bgra.push(((g as u32 * alpha + 255 * inv) / 255) as u8);
            bgra.push(((r as u32 * alpha + 255 * inv) / 255) as u8);
            bgra.push(255);
        }
    }

    Ok(bgra)
}

/// Przelicza znormalizowane współrzędne `[xmin, ymin, xmax, ymax]` w skali `0..1000`
/// na piksele obrazu `(x, y, width, height)`.
pub fn scale_norm1000_bbox(bbox: &[f32], width: u32, height: u32) -> (i32, i32, u32, u32) {
    if bbox.len() < 4 {
        return (0, 0, width, height);
    }
    let xmin = bbox[0];
    let ymin = bbox[1];
    let xmax = bbox[2];
    let ymax = bbox[3];

    let px_x = (xmin / 1000.0 * width as f32).max(0.0).round() as i32;
    let px_y = (ymin / 1000.0 * height as f32).max(0.0).round() as i32;
    let px_w = ((xmax - xmin).max(1.0) / 1000.0 * width as f32).round() as u32;
    let px_h = ((ymax - ymin).max(1.0) / 1000.0 * height as f32).round() as u32;
    (px_x, px_y, px_w, px_h)
}

fn extract_vision_poly_box(poly: Option<&serde_json::Value>) -> (i32, i32, u32, u32) {
    let mut min_x = i32::MAX;
    let mut min_y = i32::MAX;
    let mut max_x = i32::MIN;
    let mut max_y = i32::MIN;

    if let Some(vertices) = poly
        .and_then(|p| p.get("vertices"))
        .and_then(|v| v.as_array())
    {
        for v in vertices {
            let x = v.get("x").and_then(|n| n.as_i64()).unwrap_or(0) as i32;
            let y = v.get("y").and_then(|n| n.as_i64()).unwrap_or(0) as i32;
            min_x = min_x.min(x);
            min_y = min_y.min(y);
            max_x = max_x.max(x);
            max_y = max_y.max(y);
        }
    }

    if min_x == i32::MAX {
        (0, 0, 1, 1)
    } else {
        (
            min_x.max(0),
            min_y.max(0),
            (max_x - min_x).max(1) as u32,
            (max_y - min_y).max(1) as u32,
        )
    }
}

/// Parsuje odpowiedź JSON z Google Cloud Vision (`responses[0]`) na `OcrStructuredResult`.
pub fn parse_google_vision_response(data: &serde_json::Value) -> OcrStructuredResult {
    let mut full_text = String::new();
    let mut lines = Vec::new();

    if let Some(responses) = data.get("responses").and_then(|r| r.as_array())
        && let Some(first) = responses.first()
    {
        if let Some(text) = first
            .get("fullTextAnnotation")
            .and_then(|fta| fta.get("text"))
            .and_then(|t| t.as_str())
        {
            full_text = text.trim().to_string();
        }

        if let Some(text_annotations) = first.get("textAnnotations").and_then(|t| t.as_array()) {
            if full_text.is_empty()
                && let Some(desc) = text_annotations
                    .first()
                    .and_then(|a| a.get("description"))
                    .and_then(|d| d.as_str())
            {
                full_text = desc.trim().to_string();
            }

            for ann in text_annotations.iter().skip(1) {
                if let Some(wtext) = ann.get("description").and_then(|d| d.as_str()) {
                    let w = wtext.trim();
                    if w.is_empty() {
                        continue;
                    }
                    let (x, y, width, height) = extract_vision_poly_box(ann.get("boundingPoly"));
                    lines.push(DetectedLine {
                        text: w.to_string(),
                        x,
                        y,
                        width,
                        height,
                        words: vec![DetectedWord {
                            text: w.to_string(),
                            x,
                            y,
                            width,
                            height,
                        }],
                    });
                }
            }
        }
    }

    OcrStructuredResult {
        text: full_text,
        lines,
    }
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

/// Waliduje surowy bufor `RGBA8` i buduje `image::RgbaImage`.
#[cfg(feature = "image_core")]
pub fn rgba_slice_to_rgba_image(
    rgba: &[u8],
    width: u32,
    height: u32,
) -> Result<image::RgbaImage, String> {
    let (_pixel_count, expected_bytes) = validate_rgba_buffer(rgba, width, height)?;
    image::RgbaImage::from_raw(width, height, rgba[..expected_bytes].to_vec())
        .ok_or_else(|| "Niepoprawny bufor obrazu RGBA".to_string())
}

/// Konwertuje surowy bufor `RGBA8` na `image::RgbImage` z kompozycją alfa na białym tle.
#[cfg(feature = "image_core")]
pub fn rgba_to_rgb_image(rgba: &[u8], width: u32, height: u32) -> Result<image::RgbImage, String> {
    let rgb_vec = rgba_to_rgb_white_bg_bytes(rgba, width, height)?;
    image::RgbImage::from_raw(width, height, rgb_vec)
        .ok_or_else(|| "Niepoprawny bufor obrazu RGB".to_string())
}

/// Koduje surowy bufor `RGBA8` jako obraz PNG w formacie Base64.
#[cfg(feature = "image_png")]
pub fn rgba_to_png_base64(rgba: &[u8], width: u32, height: u32) -> Result<String, String> {
    use base64::Engine as _;
    let img_buf = rgba_slice_to_rgba_image(rgba, width, height)?;
    let mut png_bytes = Vec::new();
    img_buf
        .write_to(
            &mut std::io::Cursor::new(&mut png_bytes),
            image::ImageFormat::Png,
        )
        .map_err(|e| format!("Błąd kodowania PNG: {e}"))?;
    Ok(base64::engine::general_purpose::STANDARD.encode(&png_bytes))
}

#[cfg(feature = "vision_client")]
#[derive(Debug)]
pub enum GoogleVisionCallError {
    ImageEncode(String),
    Network(String),
    HttpStatus(u16),
    JsonParse(String),
    ApiError(String),
}

#[cfg(feature = "vision_client")]
pub struct GoogleVisionRequest<'a> {
    pub url: &'a str,
    pub extra_headers: &'a [(&'a str, &'a str)],
    pub raw_json_body: bool,
    pub check_http_status: bool,
}

#[cfg(feature = "vision_client")]
pub struct GoogleVisionClient {
    client: reqwest::blocking::Client,
}

#[cfg(feature = "vision_client")]
impl GoogleVisionClient {
    pub fn new(timeout_secs: Option<u64>) -> Result<Self, String> {
        let mut builder = reqwest::blocking::Client::builder();
        if let Some(secs) = timeout_secs {
            builder = builder.timeout(std::time::Duration::from_secs(secs));
        }
        let client = builder.build().map_err(|e| e.to_string())?;
        Ok(Self { client })
    }

    pub fn execute_rgba(
        &self,
        request: &GoogleVisionRequest<'_>,
        rgba: &[u8],
        width: u32,
        height: u32,
    ) -> Result<OcrStructuredResult, GoogleVisionCallError> {
        let b64 =
            rgba_to_png_base64(rgba, width, height).map_err(GoogleVisionCallError::ImageEncode)?;
        let payload = build_google_vision_annotate_payload(&b64);

        let mut req = self.client.post(request.url);
        for (name, val) in request.extra_headers {
            req = req.header(*name, *val);
        }
        req = if request.raw_json_body {
            req.body(payload.to_string())
        } else {
            req.json(&payload)
        };

        let resp = req
            .send()
            .map_err(|e| GoogleVisionCallError::Network(e.to_string()))?;

        if request.check_http_status && !resp.status().is_success() {
            return Err(GoogleVisionCallError::HttpStatus(resp.status().as_u16()));
        }

        let json: serde_json::Value = resp
            .json()
            .map_err(|e| GoogleVisionCallError::JsonParse(e.to_string()))?;

        if let Some(err) = json
            .get("error")
            .and_then(|e| e.get("message"))
            .and_then(|m| m.as_str())
        {
            return Err(GoogleVisionCallError::ApiError(err.to_string()));
        }

        Ok(parse_google_vision_response(&json))
    }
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

    #[cfg(feature = "image_core")]
    #[test]
    fn test_validate_rgba_buffer_and_image_builders() {
        assert!(validate_rgba_buffer(&[0u8; 3], 1, 1).is_err());
        assert_eq!(validate_rgba_buffer(&[0u8; 10], 2, 1).unwrap(), (2, 8));
        assert!(validate_rgba_buffer(&[], u32::MAX, u32::MAX).is_err());

        let rgba = [10u8, 20, 30, 255, 0, 0, 0, 0, 99, 99];
        let rgba_img = rgba_slice_to_rgba_image(&rgba, 2, 1).unwrap();
        assert_eq!(rgba_img.dimensions(), (2, 1));
        assert_eq!(rgba_img.get_pixel(0, 0).0, [10, 20, 30, 255]);

        let rgb_img = rgba_to_rgb_image(&rgba, 2, 1).unwrap();
        assert_eq!(rgb_img.get_pixel(1, 0).0, [255, 255, 255]);
    }

    #[test]
    fn test_rgba_to_bgra_modes() {
        let rgba = [10u8, 20, 30, 255, 0, 0, 0, 0];
        let direct = rgba_to_bgra(&rgba, 2, 1, false).unwrap();
        assert_eq!(direct, vec![30, 20, 10, 255, 0, 0, 0, 0]);

        let composited = rgba_to_bgra(&rgba, 2, 1, true).unwrap();
        assert_eq!(composited, vec![30, 20, 10, 255, 255, 255, 255, 255]);
        assert!(rgba_to_bgra(&rgba[..4], 2, 1, false).is_err());
    }

    #[test]
    fn test_scale_norm1000_bbox() {
        assert_eq!(
            scale_norm1000_bbox(&[100.0, 200.0, 500.0, 400.0], 1000, 500),
            (100, 100, 400, 100)
        );
        assert_eq!(
            scale_norm1000_bbox(&[10.0, 20.0], 800, 600),
            (0, 0, 800, 600)
        );
    }

    #[test]
    fn test_parse_google_vision_response() {
        let json = serde_json::json!({
            "responses": [{
                "fullTextAnnotation": { "text": "  Line One  " },
                "textAnnotations": [
                    { "description": "Line One" },
                    {
                        "description": "Line",
                        "boundingPoly": { "vertices": [{ "x": 5, "y": 10 }, { "x": 45, "y": 30 }] }
                    }
                ]
            }]
        });
        let parsed = parse_google_vision_response(&json);
        assert_eq!(parsed.text, "Line One");
        assert_eq!(parsed.lines.len(), 1);
        assert_eq!(
            (
                parsed.lines[0].x,
                parsed.lines[0].y,
                parsed.lines[0].width,
                parsed.lines[0].height
            ),
            (5, 10, 40, 20)
        );
    }
}
