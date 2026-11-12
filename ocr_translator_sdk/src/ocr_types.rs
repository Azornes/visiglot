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
}
