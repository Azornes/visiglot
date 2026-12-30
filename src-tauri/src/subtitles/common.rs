use std::path::Path;
use std::str;

/// Reads and decodes a subtitle file from disk, then passes the text to `parser`.
pub fn parse_subtitle_file_with<T, P: AsRef<Path>>(
    path: P,
    parser: fn(&str) -> Result<T, String>,
) -> Result<T, String> {
    let content = load_subtitle_file(path)?;
    parser(&content)
}

/// Reads a subtitle file from disk and decodes UTF-8/BOM or legacy encodings to UTF-8.
pub fn load_subtitle_file<P: AsRef<Path>>(path: P) -> Result<String, String> {
    let raw_bytes = std::fs::read(path).map_err(|e| format!("Cannot read file: {e}"))?;
    Ok(decode_subtitle_bytes(&raw_bytes))
}

/// Strips any UTF-8 BOM and normalizes CRLF/CR line endings to `\n`.
pub fn normalize_subtitle_newlines(content: &str) -> String {
    content
        .trim_start_matches('\u{feff}')
        .replace("\r\n", "\n")
        .replace('\r', "\n")
}

/// Decodes subtitle file raw bytes to UTF-8 String, detecting BOM (UTF-8, UTF-16LE, UTF-16BE)
/// and common fallbacks (Windows-1250, Windows-1252).
pub fn decode_subtitle_bytes(bytes: &[u8]) -> String {
    // 1. UTF-16 LE / BE BOM (common from Windows Notepad & Subtitle Edit)
    if let Some(rest) = bytes.strip_prefix(&[0xFF, 0xFE]) {
        let (cow, _, _) = encoding_rs::UTF_16LE.decode(rest);
        return cow.into_owned();
    }
    if let Some(rest) = bytes.strip_prefix(&[0xFE, 0xFF]) {
        let (cow, _, _) = encoding_rs::UTF_16BE.decode(rest);
        return cow.into_owned();
    }

    // 2. Try UTF-8 with or without BOM
    if let Ok(s) = str::from_utf8(bytes) {
        return s.trim_start_matches('\u{feff}').to_string();
    }

    // 3. Try Windows-1250 (common for Polish and Central European subtitles)
    let (cow_1250, _, malformed_1250) = encoding_rs::WINDOWS_1250.decode(bytes);
    if !malformed_1250 {
        return cow_1250.into_owned();
    }

    // 4. Try Windows-1252 (Western European)
    let (cow_1252, _, _) = encoding_rs::WINDOWS_1252.decode(bytes);
    cow_1252.into_owned()
}

/// Parses a subtitle timestamp string into milliseconds.
/// Supports both SRT format (`HH:MM:SS,mmm` or `HH:MM:SS.mmm`) and ASS format (`H:MM:SS.cc` centiseconds or `HH:MM:SS.mmm`).
pub fn parse_timestamp_to_ms(time_str: &str) -> u64 {
    let timestamp = crate::time_utils::split_timestamp_parts(time_str);
    if timestamp.components.len() != 3 || timestamp.fraction.is_none() {
        return 0;
    }
    let (h, m, s, ms) = crate::time_utils::parse_export_time_parts(&timestamp);
    crate::time_utils::hms_ms_to_total_ms(h, m, s, ms)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_decode_subtitle_bytes_utf8_with_bom() {
        let text = "Cześć świecie";
        let mut bytes = vec![0xEF, 0xBB, 0xBF];
        bytes.extend_from_slice(text.as_bytes());
        assert_eq!(decode_subtitle_bytes(&bytes), text);
    }

    #[test]
    fn test_decode_subtitle_bytes_utf8_without_bom() {
        let text = "Hello world";
        assert_eq!(decode_subtitle_bytes(text.as_bytes()), text);
    }

    #[test]
    fn test_decode_subtitle_bytes_windows_1250() {
        // Polish "Zażółć" in Windows-1250:
        // Z (0x5A) a (0x61) ż (0xBF) ó (0xF3) ł (0xB3) ć (0xE6)
        let bytes = [0x5A, 0x61, 0xBF, 0xF3, 0xB3, 0xE6];
        assert_eq!(decode_subtitle_bytes(&bytes), "Zażółć");
    }

    #[test]
    fn test_decode_subtitle_bytes_utf16_le_and_be_bom() {
        let text = "1\n00:00:01,000 --> 00:00:02,000\nZażółć gęślą jaźń\n";
        let mut le = vec![0xFF, 0xFE];
        for unit in text.encode_utf16() {
            le.extend_from_slice(&unit.to_le_bytes());
        }
        assert_eq!(decode_subtitle_bytes(&le), text);

        let mut be = vec![0xFE, 0xFF];
        for unit in text.encode_utf16() {
            be.extend_from_slice(&unit.to_be_bytes());
        }
        assert_eq!(decode_subtitle_bytes(&be), text);
    }

    #[test]
    fn test_parse_timestamp_to_ms_srt_format() {
        assert_eq!(parse_timestamp_to_ms("01:02:03,456"), 3723456);
        assert_eq!(parse_timestamp_to_ms("00:01:20,000"), 80000);
        assert_eq!(parse_timestamp_to_ms("00:00:05.123"), 5123);
    }

    #[test]
    fn test_parse_timestamp_to_ms_ass_format() {
        // ASS centiseconds (2 digits: .50 -> 500 ms)
        assert_eq!(parse_timestamp_to_ms("1:02:03.50"), 3723500);
        assert_eq!(parse_timestamp_to_ms("0:01:20.50"), 80500);
        assert_eq!(parse_timestamp_to_ms("0:00:01.05"), 1050);
        assert_eq!(parse_timestamp_to_ms("01:02.500"), 0);
        assert_eq!(parse_timestamp_to_ms("00:01:02"), 0);
    }
}
