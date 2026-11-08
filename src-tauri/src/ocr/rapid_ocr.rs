use super::cli_runner::execute_image_cli_ocr;
use super::trait_def::OcrProvider;
use std::future::Future;
use std::path::{Path, PathBuf};
use std::pin::Pin;
use std::process::Command;

#[derive(Default)]
pub struct RapidOcr;

impl RapidOcr {
    pub fn new() -> Self {
        Self
    }

    fn find_python_or_runner() -> Option<PathBuf> {
        // 1. Direct venv python
        let venv_candidates = [
            r".venv\Scripts\python.exe",
            r"venv\Scripts\python.exe",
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
            let python_bin = Self::find_python_or_runner().unwrap_or_else(|| PathBuf::from("python"));

            execute_image_cli_ocr("RapidOCR", "ocr_rapid", "png", image_bytes, move |temp_path| {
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
                    temp_path.to_string_lossy()
                );

                Command::new(&python_bin)
                    .args(["-W", "ignore", "-c", &py_code])
                    .env("PYTHONIOENCODING", "utf-8")
                    .output()
            })
            .await
        })
    }
}
