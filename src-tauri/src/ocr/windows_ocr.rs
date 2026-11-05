use super::trait_def::OcrProvider;
use std::future::Future;
use std::pin::Pin;
use std::process::Command;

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
        _lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<String, String>> + Send + 'a>> {
        Box::pin(async move {
            let temp_dir = std::env::temp_dir();
            let temp_file = temp_dir.join(format!("ocr_win_{}.png", uuid::Uuid::new_v4()));

            tokio::fs::write(&temp_file, image_bytes)
                .await
                .map_err(|e| format!("Failed to write temp image: {}", e))?;

            let path_str = temp_file.to_string_lossy().to_string();

            let ps_script = format!(
                r#"
                [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime] | Out-Null
                [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime] | Out-Null
                [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime] | Out-Null
                Add-Type -AssemblyName System.Runtime.WindowsRuntime
                
                $getAwaiter = [WindowsRuntimeSystemExtensions].GetMember('GetAwaiter').Where({{$PSItem.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'}}, 'First')[0]
                function AwaitTask($task, $type) {{
                    $getAwaiter.MakeGenericMethod($type).Invoke($null, @($task)).GetResult()
                }}

                $storageFile = AwaitTask ([Windows.Storage.StorageFile]::GetFileFromPathAsync('{path}')) ([Windows.Storage.StorageFile])
                $stream = AwaitTask ($storageFile.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
                $decoder = AwaitTask ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
                $bitmap = AwaitTask ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
                $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
                if (-not $engine) {{
                    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage([Windows.Globalization.Language]::new("en-US"))
                }}
                $ocrResult = AwaitTask ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
                Write-Output $ocrResult.Text
                "#,
                path = path_str.replace("'", "''")
            );

            let output = tokio::task::spawn_blocking(move || {
                Command::new("powershell")
                    .args(["-NoProfile", "-NonInteractive", "-Command", &ps_script])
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

            // Windows PowerShell output is typically OEM/UTF-8
            let text = String::from_utf8_lossy(&output.stdout).trim().to_string();
            if text.is_empty() {
                Ok("Nie znaleziono tekstu.".to_string())
            } else {
                Ok(text)
            }
        })
    }
}
