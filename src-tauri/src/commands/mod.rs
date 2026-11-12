pub mod grok_web_commands;
pub mod hooker_commands;
pub mod llm_commands;
pub mod log_commands;
pub mod model_commands;
pub mod ocr_commands;
pub mod plugin_commands;
pub mod settings_commands;
pub mod speech_commands;
pub mod subtitle_commands;
pub mod translate_commands;
pub mod tts_commands;

pub use grok_web_commands::*;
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_normalize_engine_error() {
        assert_eq!(normalize_engine_error("my_engine", "connection failed"), "[my_engine] connection failed");
        assert_eq!(normalize_engine_error("my_engine", "[my_engine] connection failed"), "[my_engine] connection failed");
        assert_eq!(normalize_engine_error("my_engine", "  [other] timed out  "), "[other] timed out");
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
}
