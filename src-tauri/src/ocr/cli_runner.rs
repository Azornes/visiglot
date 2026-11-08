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

/// Helper executing a CLI OCR workflow:
/// 1. Creates a temporary image file with the given prefix and extension.
/// 2. Spawns the CLI command built by `build_cmd(&temp_path)` on a background worker thread.
/// 3. Ensures the temporary image file is dropped and deleted via RAII.
/// 4. Handles process status, stderr errors, and stdout normalization.
pub async fn execute_image_cli_ocr<F>(
    engine_name: &str,
    prefix: &str,
    extension: &str,
    image_bytes: &[u8],
    build_cmd: F,
) -> Result<String, String>
where
    F: FnOnce(&Path) -> std::io::Result<Output> + Send + 'static,
{
    let temp_file = TempImageFile::create(prefix, extension, image_bytes).await?;
    let temp_path = temp_file.path().to_path_buf();
    let name_owned = engine_name.to_string();

    let output = run_cli_command(move || build_cmd(&temp_path), &name_owned).await?;
    drop(temp_file);

    let stdout_text = String::from_utf8_lossy(&output.stdout).trim().to_string();

    // If stdout has recognized text, prioritize returning it (some engines emit OpenVINO/deprecation warnings to stderr)
    if !stdout_text.is_empty() {
        return Ok(stdout_text);
    }

    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let prefix = if engine_name == "Tesseract" { "failed" } else { "error" };
        return Err(format!("{engine_name} {prefix}: {err}"));
    }

    Ok("Nie znaleziono tekstu.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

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

    #[tokio::test]
    async fn test_execute_image_cli_ocr_success() {
        let dummy = b"test image payload";
        let res = execute_image_cli_ocr("MockEngine", "mock_prefix", "txt", dummy, |path| {
            assert!(path.exists());
            #[cfg(windows)]
            {
                Command::new("cmd").args(["/C", "echo Detected Text"]).output()
            }
            #[cfg(not(windows))]
            {
                Command::new("echo").arg("Detected Text").output()
            }
        })
        .await;

        assert_eq!(res.unwrap(), "Detected Text");
    }

    #[tokio::test]
    async fn test_execute_image_cli_ocr_empty_fallback() {
        let dummy = b"test image payload";
        let res = execute_image_cli_ocr("MockEngine", "mock_prefix", "txt", dummy, |_path| {
            #[cfg(windows)]
            {
                Command::new("cmd").args(["/C", "echo."]).output()
            }
            #[cfg(not(windows))]
            {
                Command::new("echo").arg("").output()
            }
        })
        .await;

        assert_eq!(res.unwrap(), "Nie znaleziono tekstu.");
    }
}
