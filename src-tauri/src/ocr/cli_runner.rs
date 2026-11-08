use std::path::{Path, PathBuf};
use std::process::Output;

/// RAII guard ensuring the temporary image file is deleted when dropped.
pub struct TempImageFile {
    path: PathBuf,
}

impl TempImageFile {
    pub async fn create(prefix: &str, extension: &str, data: &[u8]) -> Result<Self, String> {
        let temp_dir = std::env::temp_dir();
        let path = temp_dir.join(format!("{prefix}_{}.{extension}", uuid::Uuid::new_v4()));
        tokio::fs::write(&path, data)
            .await
            .map_err(|e| format!("Failed to write temp image: {e}"))?;
        Ok(Self { path })
    }

    pub fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for TempImageFile {
    fn drop(&mut self) {
        if self.path.exists() {
            let _ = std::fs::remove_file(&self.path);
        }
    }
}

/// Normalizes CLI OCR stdout: returns "Nie znaleziono tekstu." if output is empty.
pub fn format_cli_ocr_result(raw_stdout: &[u8]) -> String {
    let text = String::from_utf8_lossy(raw_stdout).trim().to_string();
    if text.is_empty() {
        "Nie znaleziono tekstu.".to_string()
    } else {
        text
    }
}

/// Spawns a blocking command on a background worker thread.
pub async fn run_cli_command<F>(command_builder: F, engine_name: &str) -> Result<Output, String>
where
    F: FnOnce() -> std::io::Result<Output> + Send + 'static,
{
    let engine = engine_name.to_string();
    tokio::task::spawn_blocking(command_builder)
        .await
        .map_err(|e| format!("Task join error for {engine}: {e}"))?
        .map_err(|e| format!("{engine} execution failed: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_temp_image_file_creation_and_raii_cleanup() {
        let dummy_data = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR";
        let temp_path: PathBuf;

        {
            let temp_file = TempImageFile::create("test_ocr", "png", dummy_data)
                .await
                .expect("Temp image should be created");
            temp_path = temp_file.path().to_path_buf();

            assert!(temp_path.exists(), "Temp file must exist while in scope");
            let read_bytes = std::fs::read(&temp_path).expect("File should be readable");
            assert_eq!(read_bytes, dummy_data);
        }

        // After dropping temp_file, RAII Drop must have deleted the file
        assert!(!temp_path.exists(), "Temp file must be cleaned up on Drop");
    }

    #[test]
    fn test_format_cli_ocr_result_empty() {
        assert_eq!(format_cli_ocr_result(b""), "Nie znaleziono tekstu.");
        assert_eq!(format_cli_ocr_result(b"   \r\n\t  "), "Nie znaleziono tekstu.");
    }

    #[test]
    fn test_format_cli_ocr_result_content() {
        assert_eq!(
            format_cli_ocr_result(b"  Detected Text From Screen \n"),
            "Detected Text From Screen"
        );
    }
}
