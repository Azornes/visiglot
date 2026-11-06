use super::manager::get_manager;
use crate::ocr::trait_def::OcrProvider;
use std::future::Future;
use std::pin::Pin;

pub struct DynamicOcrProvider {
    pub id: String,
    pub name: String,
}

impl DynamicOcrProvider {
    pub fn new(id: &str) -> Self {
        let name = if let Some(p) = get_manager().get_provider(id) {
            p.manifest.name
        } else {
            id.to_string()
        };

        Self {
            id: id.to_string(),
            name,
        }
    }
}

impl OcrProvider for DynamicOcrProvider {
    fn name(&self) -> &str {
        &self.name
    }

    fn is_available(&self) -> bool {
        get_manager()
            .get_provider(&self.id)
            .map(|p| p.manifest.enabled)
            .unwrap_or(false)
    }

    fn recognize<'a>(
        &'a self,
        image_bytes: &'a [u8],
        lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<String, String>> + Send + 'a>> {
        Box::pin(async move {
            let raw = get_manager().recognize(&self.id, image_bytes, lang).await?;
            if let Ok(structured) = serde_json::from_str::<crate::ocr::trait_def::OcrStructuredResult>(&raw) {
                Ok(structured.text)
            } else {
                Ok(raw)
            }
        })
    }

    fn recognize_structured<'a>(
        &'a self,
        image_bytes: &'a [u8],
        lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<crate::ocr::trait_def::OcrStructuredResult, String>> + Send + 'a>> {
        Box::pin(async move {
            let raw = get_manager().recognize(&self.id, image_bytes, lang).await?;
            let mut structured = if let Ok(s) = serde_json::from_str::<crate::ocr::trait_def::OcrStructuredResult>(&raw) {
                s
            } else {
                crate::ocr::trait_def::OcrStructuredResult {
                    text: raw,
                    lines: Vec::new(),
                    color_profile: None,
                }
            };

            if structured.color_profile.is_none() {
                structured.color_profile = crate::ocr::color_analysis::analyze_image_colors(image_bytes);
            }
            crate::ocr::color_analysis::enrich_lines_with_style(image_bytes, &mut structured.lines);

            Ok(structured)
        })
    }
}
