use super::trait_def::OcrProvider;
use std::future::Future;
use std::path::{Path, PathBuf};
use std::pin::Pin;
use std::process::Command;

pub struct RapidOcr;

impl RapidOcr {
    pub fn new() -> Self {
        Self
    }

    fn find_python_or_runner() -> Option<PathBuf> {
        // 1. Direct venv python from ocrTranslator3
        let venv_candidates = [
            r"D:\Programowanie\Projekty\Python\HelpApps\ocrTranslator3\.venv312\Scripts\python.exe",
            r"D:\Programowanie\Projekty\Python\HelpApps\ocrTranslator3_old\venv\Scripts\python.exe",
        ];
        for candidate in venv_candidates {
            let p = Path::new(candidate);
            if p.exists() {
                return Some(p.to_path_buf());
            }
        }

        // 2. UV python candidates in AppData
        if let Ok(app_data) = std::env::var("APPDATA") {
            let uv_dir = Path::new(&app_data).join("uv").join("python");
            if uv_dir.exists() {
                if let Ok(entries) = std::fs::read_dir(&uv_dir) {
                    for entry in entries.flatten() {
                        let py = entry.path().join("python.exe");
                        if py.exists() {
                            return Some(py);
                        }
                    }
                }
            }
        }

        // 3. Fallback to system python
        Some(PathBuf::from("python"))
    }
}

impl OcrProvider for RapidOcr {
    fn name(&self) -> &'static str {
        "RapidOCR"
    }

    fn is_available(&self) -> bool {
        if let Some(py) = Self::find_python_or_runner() {
            if py.exists() {
                return true;
            }
        }
        Command::new("rapidocr")
            .arg("--version")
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
            let python_bin = Self::find_python_or_runner().unwrap_or_else(|| PathBuf::from("python"));
            let py_bin_clone = python_bin.clone();

            let output = tokio::task::spawn_blocking(move || {
                let py_code = format!(
                    r#"
import sys
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')
from rapidocr_openvino import RapidOCR
engine = RapidOCR()
result, _ = engine(r'{}')
if result:
    print(' '.join(res[1] for res in result))
                    "#,
                    temp_file_clone.to_string_lossy()
                );

                Command::new(&py_bin_clone)
                    .args(["-W", "ignore", "-c", &py_code])
                    .env("PYTHONIOENCODING", "utf-8")
                    .output()
            })
            .await
            .map_err(|e| format!("Task join error: {}", e))?
            .map_err(|e| format!("RapidOCR execution failed: {}", e))?;

            let _ = tokio::fs::remove_file(&temp_file).await;

            let stdout_text = String::from_utf8_lossy(&output.stdout).trim().to_string();

            // If stdout has text, succeed even if stderr printed warnings (e.g. OpenVINO deprecation)
            if !stdout_text.is_empty() {
                return Ok(stdout_text);
            }

            if !output.status.success() {
                let stderr_text = String::from_utf8_lossy(&output.stderr).trim().to_string();
                return Err(format!("RapidOCR error: {}", stderr_text));
            }

            Ok("Nie znaleziono tekstu.".to_string())
        })
    }
}
