use super::trait_def::OcrProvider;
use std::future::Future;
use std::pin::Pin;
use std::process::Command;

pub struct RapidOcr;

impl RapidOcr {
    pub fn new() -> Self {
        Self
    }
}

impl OcrProvider for RapidOcr {
    fn name(&self) -> &'static str {
        "RapidOCR"
    }

    fn is_available(&self) -> bool {
        // Check if rapidocr CLI or rapidocr_openvino is callable
        Command::new("rapidocr")
            .arg("--version")
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
            || Command::new("python")
                .args(["-c", "import rapidocr_openvino"])
                .output()
                .map(|o| o.status.success())
                .unwrap_or(false)
    }

    fn recognize<'a>(
        &'a self,
        image_bytes: &'a [u8],
        _lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<String, String>> + Send + 'a>> {
        Box::pin(async move {
            let temp_dir = std::env::temp_dir();
            let temp_file = temp_dir.join(format!("ocr_rapid_{}.png", uuid::Uuid::new_v4()));

            tokio::fs::write(&temp_file, image_bytes)
                .await
                .map_err(|e| format!("Failed to write temp image: {}", e))?;

            let temp_file_clone = temp_file.clone();

            // Try CLI first, then python wrapper
            let output = tokio::task::spawn_blocking(move || {
                if let Ok(out) = Command::new("rapidocr")
                    .args(["-img", &temp_file_clone.to_string_lossy()])
                    .output()
                {
                    if out.status.success() {
                        return Ok(out);
                    }
                }

                // Fallback to python module
                let py_code = format!(
                    r#"
from rapidocr_openvino import RapidOCR
engine = RapidOCR()
result, _ = engine(r'{}')
if result:
    print(' '.join(res[1] for res in result))
                    "#,
                    temp_file_clone.to_string_lossy()
                );

                Command::new("python").args(["-c", &py_code]).output()
            })
            .await
            .map_err(|e| format!("Task join error: {}", e))?
            .map_err(|e| format!("RapidOCR execution failed: {}", e))?;

            let _ = tokio::fs::remove_file(&temp_file).await;

            if !output.status.success() {
                let err = String::from_utf8_lossy(&output.stderr);
                return Err(format!("RapidOCR error: {}", err));
            }

            let text = String::from_utf8_lossy(&output.stdout).trim().to_string();
            if text.is_empty() {
                Ok("Nie znaleziono tekstu.".to_string())
            } else {
                Ok(text)
            }
        })
    }
}
