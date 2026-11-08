use super::cli_runner::{format_cli_ocr_result, run_cli_command, TempImageFile};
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

            let temp_file = TempImageFile::create("ocr_tess", "png", image_bytes).await?;
            let temp_path = temp_file.path().to_path_buf();
            let exe = self.exe_path.clone();
            let tesseract_lang = crate::translation::languages::to_tesseract_code(lang).to_string();

            let output = run_cli_command(
                move || {
                    Command::new(&exe)
                        .arg(&temp_path)
                        .arg("stdout")
                        .arg("-l")
                        .arg(&tesseract_lang)
                        .output()
                },
                "Tesseract",
            )
            .await?;

            drop(temp_file);

            if !output.status.success() {
                let err = String::from_utf8_lossy(&output.stderr);
                return Err(format!("Tesseract failed: {}", err.trim()));
            }

            Ok(format_cli_ocr_result(&output.stdout))
        })
    }
}
