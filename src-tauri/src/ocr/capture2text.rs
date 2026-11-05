use super::trait_def::OcrProvider;
use std::future::Future;
use std::path::PathBuf;
use std::pin::Pin;
use std::process::Command;

pub struct Capture2TextOcr {
    pub exe_path: PathBuf,
}

impl Capture2TextOcr {
    pub fn new(exe_path: String) -> Self {
        Self {
            exe_path: PathBuf::from(exe_path),
        }
    }
}

impl OcrProvider for Capture2TextOcr {
    fn name(&self) -> &'static str {
        "Capture2Text"
    }

    fn is_available(&self) -> bool {
        !self.exe_path.as_os_str().is_empty() && self.exe_path.exists()
    }

    fn recognize<'a>(
        &'a self,
        image_bytes: &'a [u8],
        _lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<String, String>> + Send + 'a>> {
        Box::pin(async move {
            if !self.is_available() {
                return Err("Capture2Text CLI executable path is not configured or does not exist".to_string());
            }

            let temp_dir = std::env::temp_dir();
            let temp_file = temp_dir.join(format!("ocr_c2t_{}.bmp", uuid::Uuid::new_v4()));

            tokio::fs::write(&temp_file, image_bytes)
                .await
                .map_err(|e| format!("Failed to write temp image: {}", e))?;

            let exe = self.exe_path.clone();
            let temp_file_clone = temp_file.clone();

            let output = tokio::task::spawn_blocking(move || {
                Command::new(&exe)
                    .args([
                        "--image",
                        &temp_file_clone.to_string_lossy(),
                        "--output-format",
                        "${capture}",
                    ])
                    .output()
            })
            .await
            .map_err(|e| format!("Task join error: {}", e))?
            .map_err(|e| format!("Capture2Text CLI execution failed: {}", e))?;

            let _ = tokio::fs::remove_file(&temp_file).await;

            if !output.status.success() {
                let err = String::from_utf8_lossy(&output.stderr);
                return Err(format!("Capture2Text error: {}", err));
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
