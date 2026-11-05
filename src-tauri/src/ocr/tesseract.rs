use super::trait_def::OcrProvider;
use std::future::Future;
use std::path::PathBuf;
use std::pin::Pin;
use std::process::Command;

pub struct TesseractOcr {
    pub exe_path: PathBuf,
}

impl TesseractOcr {
    pub fn new(exe_path: String) -> Self {
        let path = if exe_path.is_empty() {
            PathBuf::from(r"C:\Program Files\Tesseract-OCR\tesseract.exe")
        } else {
            PathBuf::from(exe_path)
        };
        Self { exe_path: path }
    }
}

impl OcrProvider for TesseractOcr {
    fn name(&self) -> &'static str {
        "Tesseract OCR"
    }

    fn is_available(&self) -> bool {
        self.exe_path.exists()
    }

    fn recognize<'a>(
        &'a self,
        image_bytes: &'a [u8],
        lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<String, String>> + Send + 'a>> {
        Box::pin(async move {
            if !self.is_available() {
                return Err(format!(
                    "Tesseract executable not found at: {}",
                    self.exe_path.display()
                ));
            }

            let temp_dir = std::env::temp_dir();
            let temp_file = temp_dir.join(format!("ocr_tess_{}.png", uuid::Uuid::new_v4()));

            tokio::fs::write(&temp_file, image_bytes)
                .await
                .map_err(|e| format!("Failed to write temp image: {}", e))?;

            let exe = self.exe_path.clone();
            let temp_file_clone = temp_file.clone();
            let tesseract_lang = if lang.is_empty() || lang == "auto" {
                "eng+pol".to_string()
            } else {
                lang.to_string()
            };

            let output = tokio::task::spawn_blocking(move || {
                Command::new(&exe)
                    .arg(&temp_file_clone)
                    .arg("stdout")
                    .arg("-l")
                    .arg(&tesseract_lang)
                    .output()
            })
            .await
            .map_err(|e| format!("Task join error: {}", e))?
            .map_err(|e| format!("Failed to execute tesseract: {}", e))?;

            let _ = tokio::fs::remove_file(&temp_file).await;

            if !output.status.success() {
                let err = String::from_utf8_lossy(&output.stderr);
                return Err(format!("Tesseract failed: {}", err.trim()));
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
