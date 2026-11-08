use super::cli_runner::{format_cli_ocr_result, run_cli_command, TempImageFile};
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

            let temp_file = TempImageFile::create("ocr_c2t", "bmp", image_bytes).await?;
            let temp_path = temp_file.path().to_path_buf();
            let exe = self.exe_path.clone();

            let output = run_cli_command(
                move || {
                    Command::new(&exe)
                        .args([
                            "--image",
                            &temp_path.to_string_lossy(),
                            "--output-format",
                            "${capture}",
                        ])
                        .output()
                },
                "Capture2Text",
            )
            .await?;

            drop(temp_file);

            if !output.status.success() {
                let err = String::from_utf8_lossy(&output.stderr);
                return Err(format!("Capture2Text error: {}", err));
            }

            Ok(format_cli_ocr_result(&output.stdout))
        })
    }
}
