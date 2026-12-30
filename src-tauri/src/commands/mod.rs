pub mod audio_commands;
pub mod audiobook_commands;
pub mod hooker_commands;
pub mod llm_commands;
pub mod log_commands;
pub mod model_commands;
pub mod ocr_commands;
pub mod plugin_commands;
pub mod runtime_commands;
pub mod settings_commands;
pub mod speech_commands;
pub mod subtitle_commands;
pub mod translate_commands;
pub mod tts_commands;
pub mod updater_commands;
pub mod voice_training_commands;
pub mod web_session_commands;

pub use audio_commands::*;
pub(crate) use audiobook_commands::*;
pub use hooker_commands::*;
pub use llm_commands::*;
pub use log_commands::*;
pub use model_commands::*;
pub use ocr_commands::*;
pub use plugin_commands::*;
pub use settings_commands::*;
pub use speech_commands::*;
pub use subtitle_commands::*;
pub use translate_commands::*;
pub use tts_commands::*;
pub use updater_commands::*;
pub use voice_training_commands::*;
pub use web_session_commands::*;

use base64::Engine;

/// Decodes a Base64-encoded string, stripping optional Data URL schemes (e.g. `data:image/png;base64,` or `data:audio/wav;base64,`)
/// and trimming any leading/trailing whitespace.
pub fn decode_base64_payload(raw: &str) -> Result<Vec<u8>, String> {
    let clean = match raw.find(',') {
        Some(idx) => &raw[idx + 1..],
        None => raw,
    };
    base64::engine::general_purpose::STANDARD
        .decode(clean.trim())
        .map_err(|e| format!("Błąd dekodowania danych Base64: {e}"))
}

/// Formats and normalizes an engine error string, ensuring it includes the engine identifier prefix.
pub fn normalize_engine_error(id: &str, err: &str) -> String {
    let trimmed = err.trim();
    if trimmed.starts_with('[') {
        trimmed.to_string()
    } else {
        format!("[{}] {}", id, trimmed)
    }
}

pub struct MultiEngineOutcome {
    pub id: String,
    pub success: bool,
    pub text: String,
    pub error: Option<String>,
    pub duration_ms: u64,
}

/// Runs a batch of `(engine_id, future)` tasks concurrently on Tokio, timing each call
/// and normalizing failures via `normalize_engine_error`.
pub async fn run_multi_engine_tasks<Fut, T>(
    tasks: Vec<(String, Fut)>,
    map_outcome: impl Fn(MultiEngineOutcome) -> T,
) -> Vec<T>
where
    Fut: std::future::Future<Output = Result<String, String>> + Send + 'static,
    T: Send,
{
    let handles: Vec<_> = tasks
        .into_iter()
        .map(|(id, fut)| {
            tokio::spawn(async move {
                let start = std::time::Instant::now();
                let res = fut.await;
                let duration_ms = start.elapsed().as_millis() as u64;
                match res {
                    Ok(text) => MultiEngineOutcome {
                        id,
                        success: true,
                        text,
                        error: None,
                        duration_ms,
                    },
                    Err(err) => {
                        let normalized = normalize_engine_error(&id, &err);
                        MultiEngineOutcome {
                            id,
                            success: false,
                            text: String::new(),
                            error: Some(normalized),
                            duration_ms,
                        }
                    }
                }
            })
        })
        .collect();

    let mut results = Vec::with_capacity(handles.len());
    for handle in handles {
        if let Ok(outcome) = handle.await {
            results.push(map_outcome(outcome));
        }
    }
    results
}

/// Opens the specified directory or file path in the operating system's native file explorer
/// (e.g. `explorer.exe` on Windows, `open` on macOS, `xdg-open` on Linux).
/// Ensures the directory exists before revealing.
pub fn reveal_path_in_explorer<P: AsRef<std::path::Path>>(path: P) -> Result<(), String> {
    let path_ref = path.as_ref();
    if !path_ref.exists() {
        let _ = std::fs::create_dir_all(path_ref);
    }

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer.exe")
            .arg(path_ref)
            .spawn()
            .map_err(|e| format!("Nie udało się uruchomić Eksploratora Windows: {}", e))?;
        Ok(())
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(path_ref)
            .spawn()
            .map_err(|e| format!("Nie udało się otworzyć folderu: {}", e))?;
        Ok(())
    }

    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(path_ref)
            .spawn()
            .map_err(|e| format!("Nie udało się otworzyć folderu: {}", e))?;
        Ok(())
    }

    #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
    {
        let _ = path_ref;
        Err("Unsupported operating system for revealing path in file manager".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_normalize_engine_error() {
        assert_eq!(
            normalize_engine_error("my_engine", "connection failed"),
            "[my_engine] connection failed"
        );
        assert_eq!(
            normalize_engine_error("my_engine", "[my_engine] connection failed"),
            "[my_engine] connection failed"
        );
        assert_eq!(
            normalize_engine_error("my_engine", "  [other] timed out  "),
            "[other] timed out"
        );
    }

    #[test]
    fn test_decode_base64_payload_plain() {
        let decoded = decode_base64_payload("SGVsbG8gVmlzaWdsb3Q=").unwrap();
        assert_eq!(String::from_utf8_lossy(&decoded), "Hello Visiglot");
    }

    #[test]
    fn test_decode_base64_payload_data_url_image() {
        let input = "data:image/png;base64,SGVsbG8gVmlzaWdsb3Q=";
        let decoded = decode_base64_payload(input).unwrap();
        assert_eq!(String::from_utf8_lossy(&decoded), "Hello Visiglot");
    }

    #[test]
    fn test_decode_base64_payload_data_url_audio() {
        let input = "data:audio/wav;base64,SGVsbG8gVmlzaWdsb3Q=";
        let decoded = decode_base64_payload(input).unwrap();
        assert_eq!(String::from_utf8_lossy(&decoded), "Hello Visiglot");
    }

    #[test]
    fn test_decode_base64_payload_whitespace_and_newlines() {
        let input = "  \r\n data:image/png;base64,\n SGVsbG8gVmlzaWdsb3Q= \r\n  ";
        let decoded = decode_base64_payload(input).unwrap();
        assert_eq!(String::from_utf8_lossy(&decoded), "Hello Visiglot");
    }

    #[test]
    fn test_decode_base64_payload_invalid() {
        let err = decode_base64_payload("!!!not-a-valid-base64!!!");
        assert!(err.is_err());
    }

    #[tokio::test]
    async fn test_run_multi_engine_tasks_preserves_order_and_normalizes_errors() {
        let tasks = vec![
            (
                "eng_ok".to_string(),
                std::future::ready(Ok("ok text".to_string())),
            ),
            (
                "eng_err".to_string(),
                std::future::ready(Err("timeout".to_string())),
            ),
            (
                "eng_prefixed".to_string(),
                std::future::ready(Err("[custom] bad key".to_string())),
            ),
        ];

        let out = run_multi_engine_tasks(tasks, |o| o).await;
        assert_eq!(out.len(), 3);
        assert_eq!(out[0].id, "eng_ok");
        assert!(out[0].success);
        assert_eq!(out[0].text, "ok text");
        assert_eq!(out[0].error, None);

        assert_eq!(out[1].id, "eng_err");
        assert!(!out[1].success);
        assert_eq!(out[1].text, "");
        assert_eq!(out[1].error.as_deref(), Some("[eng_err] timeout"));

        assert_eq!(out[2].id, "eng_prefixed");
        assert!(!out[2].success);
        assert_eq!(out[2].error.as_deref(), Some("[custom] bad key"));
    }
}
