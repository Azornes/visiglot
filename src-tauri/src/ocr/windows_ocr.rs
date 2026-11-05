use super::trait_def::OcrProvider;
use std::future::Future;
use std::pin::Pin;
use std::process::Command;

const WIN_OCR_PS1: &str = include_str!("win_ocr.ps1");

pub struct WindowsOcr;

impl WindowsOcr {
    pub fn new() -> Self {
        Self
    }
}

impl OcrProvider for WindowsOcr {
    fn name(&self) -> &'static str {
        "Windows Local OCR"
    }

    fn is_available(&self) -> bool {
        cfg!(target_os = "windows")
    }

    fn recognize<'a>(
        &'a self,
        image_bytes: &'a [u8],
        lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<String, String>> + Send + 'a>> {
        Box::pin(async move {
            let temp_dir = std::env::temp_dir();
            let script_file = temp_dir.join("ocr_win_runner_v1.ps1");
            if !script_file.exists() {
                let _ = tokio::fs::write(&script_file, WIN_OCR_PS1.as_bytes()).await;
            }

            let temp_file = temp_dir.join(format!("ocr_win_{}.png", uuid::Uuid::new_v4()));

            tokio::fs::write(&temp_file, image_bytes)
                .await
                .map_err(|e| format!("Failed to write temp image: {}", e))?;

            let script_path = script_file.to_string_lossy().to_string();
            let img_path = temp_file.to_string_lossy().to_string();
            let lang_str = crate::translation::languages::to_bcp47_code(lang).to_string();

            let output = tokio::task::spawn_blocking(move || {
                Command::new("powershell.exe")
                    .args([
                        "-NoProfile",
                        "-NonInteractive",
                        "-ExecutionPolicy",
                        "Bypass",
                        "-File",
                        &script_path,
                        "-Path",
                        &img_path,
                        "-Language",
                        &lang_str,
                    ])
                    .output()
            })
            .await
            .map_err(|e| format!("Task join error: {}", e))?
            .map_err(|e| format!("PowerShell execution failed: {}", e))?;

            let _ = tokio::fs::remove_file(&temp_file).await;

            if !output.status.success() {
                let err_msg = String::from_utf8_lossy(&output.stderr);
                return Err(format!("Windows OCR error: {}", err_msg.trim()));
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
