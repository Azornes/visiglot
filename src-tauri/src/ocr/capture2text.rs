use super::cli_runner::execute_image_cli_ocr;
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

            let exe = self.exe_path.clone();

            execute_image_cli_ocr("Capture2Text", "ocr_c2t", "bmp", image_bytes, move |temp_path| {
                Command::new(&exe)
                    .args([
                        "--image",
                        &temp_path.to_string_lossy(),
                        "--output-format",
                        "${capture}",
                    ])
                    .output()
            })
            .await
        })
    }
}
