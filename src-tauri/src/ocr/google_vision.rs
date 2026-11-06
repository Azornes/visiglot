use super::trait_def::{DetectedLine, DetectedWord, OcrProvider, OcrStructuredResult};
use base64::Engine;
use reqwest::Client;
use serde_json::{json, Value};
use std::future::Future;
use std::pin::Pin;

pub struct GoogleVisionOcr {
    pub client: Client,
    pub api_key: Option<String>,
}

impl GoogleVisionOcr {
    pub fn new_api(api_key: String) -> Self {
        Self {
            client: Client::new(),
            api_key: if api_key.trim().is_empty() {
                None
            } else {
                Some(api_key.trim().to_string())
            },
        }
    }

    async fn call_vision_api(&self, image_bytes: &[u8]) -> Result<Value, String> {
        let key = match &self.api_key {
            Some(k) if !k.is_empty() => k,
            _ => return Err("Klucz API Google Cloud Vision nie został skonfigurowany w Ustawieniach".to_string()),
        };

        let base64_image = base64::engine::general_purpose::STANDARD.encode(image_bytes);

        let payload = json!({
            "requests": [
                {
                    "image": {
                        "content": base64_image
                    },
                    "features": [
                        { "type": "DOCUMENT_TEXT_DETECTION", "maxResults": 50 },
                        { "type": "TEXT_DETECTION", "maxResults": 50 }
                    ]
                }
            ]
        });

        let url = format!(
            "https://vision.googleapis.com/v1/images:annotate?key={}",
            key
        );

        let res = self
            .client
            .post(&url)
            .json(&payload)
            .send()
            .await
            .map_err(|e| format!("Google Vision API network error: {}", e))?;

        if !res.status().is_success() {
            let err_body = res.text().await.unwrap_or_default();
            return Err(format!("Google Vision API HTTP error: {}", err_body));
        }

        let response_val: Value = res
            .json()
            .await
            .map_err(|e| format!("Google Vision API json parse error: {}", e))?;

        Ok(response_val)
    }
}

pub fn parse_google_vision_response(response_val: &Value) -> OcrStructuredResult {
    let mut full_text = String::new();
    let mut lines = Vec::new();

    if let Some(first_resp) = response_val
        .get("responses")
        .and_then(|r| r.as_array())
        .and_then(|a| a.first())
    {
        if let Some(fta) = first_resp.get("fullTextAnnotation") {
            if let Some(t) = fta.get("text").and_then(|s| s.as_str()) {
                full_text = t.trim().to_string();
            }

            if let Some(pages) = fta.get("pages").and_then(|p| p.as_array()) {
                for page in pages {
                    if let Some(blocks) = page.get("blocks").and_then(|b| b.as_array()) {
                        for block in blocks {
                            if let Some(paras) = block.get("paragraphs").and_then(|p| p.as_array()) {
                                for para in paras {
                                    if let Some(words) = para.get("words").and_then(|w| w.as_array()) {
                                        let mut cur_words = Vec::new();
                                        let mut cur_line_text = Vec::new();

                                        for word in words {
                                            let mut word_str = String::new();
                                            let mut is_line_end = false;

                                            if let Some(syms) = word.get("symbols").and_then(|s| s.as_array()) {
                                                for sym in syms {
                                                    if let Some(ch) = sym.get("text").and_then(|c| c.as_str()) {
                                                        word_str.push_str(ch);
                                                    }
                                                    if let Some(b_type) = sym
                                                        .get("property")
                                                        .and_then(|pr| pr.get("detectedBreak"))
                                                        .and_then(|br| br.get("type"))
                                                        .and_then(|tp| tp.as_str())
                                                    {
                                                        if b_type == "LINE_BREAK" || b_type == "EOL_SURE_SPACE" {
                                                            is_line_end = true;
                                                        }
                                                    }
                                                }
                                            }

                                            if word_str.is_empty() {
                                                continue;
                                            }

                                            let box_rect = extract_vertices_box(word.get("boundingBox"));
                                            cur_words.push(DetectedWord {
                                                text: word_str.clone(),
                                                x: box_rect.0,
                                                y: box_rect.1,
                                                width: box_rect.2,
                                                height: box_rect.3,
                                                color: None,
                                            });
                                            cur_line_text.push(word_str);

                                            if is_line_end && !cur_words.is_empty() {
                                                let (lx, ly, lw, lh) = compute_words_bounding_box(&cur_words);
                                                lines.push(DetectedLine {
                                                    text: cur_line_text.join(" ").trim().to_string(),
                                                    x: lx,
                                                    y: ly,
                                                    width: lw,
                                                    height: lh,
                                                    words: std::mem::take(&mut cur_words),
                                                    ..Default::default()
                                                });
                                                cur_line_text.clear();
                                            }
                                        }

                                        if !cur_words.is_empty() {
                                            let (lx, ly, lw, lh) = compute_words_bounding_box(&cur_words);
                                            lines.push(DetectedLine {
                                                text: cur_line_text.join(" ").trim().to_string(),
                                                x: lx,
                                                y: ly,
                                                width: lw,
                                                height: lh,
                                                words: cur_words,
                                                ..Default::default()
                                            });
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        } else if let Some(annotations) = first_resp.get("textAnnotations").and_then(|a| a.as_array()) {
            if let Some(first_ann) = annotations.first() {
                if let Some(desc) = first_ann.get("description").and_then(|d| d.as_str()) {
                    full_text = desc.trim().to_string();
                }
            }
            for word_ann in annotations.iter().skip(1) {
                if let Some(w_text) = word_ann.get("description").and_then(|d| d.as_str()) {
                    let box_rect = extract_vertices_box(word_ann.get("boundingPoly"));
                    let word = DetectedWord {
                        text: w_text.to_string(),
                        x: box_rect.0,
                        y: box_rect.1,
                        width: box_rect.2,
                        height: box_rect.3,
                        color: None,
                    };
                    lines.push(DetectedLine {
                        text: w_text.to_string(),
                        x: box_rect.0,
                        y: box_rect.1,
                        width: box_rect.2,
                        height: box_rect.3,
                        words: vec![word],
                        ..Default::default()
                    });
                }
            }
        }
    }

    OcrStructuredResult {
        text: if full_text.is_empty() { "Nie znaleziono tekstu.".to_string() } else { full_text },
        lines,
        color_profile: None,
    }
}

fn extract_vertices_box(poly_val: Option<&Value>) -> (i32, i32, u32, u32) {
    let vertices = match poly_val.and_then(|p| p.get("vertices")).and_then(|v| v.as_array()) {
        Some(v) => v,
        None => return (0, 0, 1, 1),
    };

    let mut min_x = i32::MAX;
    let mut min_y = i32::MAX;
    let mut max_x = i32::MIN;
    let mut max_y = i32::MIN;

    for v in vertices {
        let x = v.get("x").and_then(|val| val.as_i64()).unwrap_or(0) as i32;
        let y = v.get("y").and_then(|val| val.as_i64()).unwrap_or(0) as i32;
        if x < min_x { min_x = x; }
        if x > max_x { max_x = x; }
        if y < min_y { min_y = y; }
        if y > max_y { max_y = y; }
    }

    if min_x == i32::MAX {
        return (0, 0, 1, 1);
    }

    let w = (max_x - min_x).max(1) as u32;
    let h = (max_y - min_y).max(1) as u32;
    (min_x.max(0), min_y.max(0), w, h)
}

fn compute_words_bounding_box(words: &[DetectedWord]) -> (i32, i32, u32, u32) {
    if words.is_empty() {
        return (0, 0, 1, 1);
    }
    let mut min_x = i32::MAX;
    let mut min_y = i32::MAX;
    let mut max_x = i32::MIN;
    let mut max_y = i32::MIN;

    for w in words {
        if w.x < min_x { min_x = w.x; }
        if w.y < min_y { min_y = w.y; }
        let right = w.x + w.width as i32;
        let bottom = w.y + w.height as i32;
        if right > max_x { max_x = right; }
        if bottom > max_y { max_y = bottom; }
    }

    let w = (max_x - min_x).max(1) as u32;
    let h = (max_y - min_y).max(1) as u32;
    (min_x.max(0), min_y.max(0), w, h)
}

impl OcrProvider for GoogleVisionOcr {
    fn name(&self) -> &str {
        "Google Cloud Vision API"
    }

    fn is_available(&self) -> bool {
        self.api_key.is_some()
    }

    fn recognize<'a>(
        &'a self,
        image_bytes: &'a [u8],
        _lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<String, String>> + Send + 'a>> {
        Box::pin(async move {
            let res_val = self.call_vision_api(image_bytes).await?;
            let structured = parse_google_vision_response(&res_val);
            Ok(structured.text)
        })
    }

    fn recognize_structured<'a>(
        &'a self,
        image_bytes: &'a [u8],
        _lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<OcrStructuredResult, String>> + Send + 'a>> {
        Box::pin(async move {
            let res_val = self.call_vision_api(image_bytes).await?;
            let mut structured = parse_google_vision_response(&res_val);

            structured.color_profile = crate::ocr::color_analysis::analyze_image_colors(image_bytes);
            crate::ocr::color_analysis::enrich_lines_with_style(image_bytes, &mut structured.lines);

            Ok(structured)
        })
    }
}
