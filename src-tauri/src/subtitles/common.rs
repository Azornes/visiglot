use std::str;

/// Decodes subtitle file raw bytes to UTF-8 String, detecting BOM and common fallbacks (Windows-1250, Windows-1252).
pub fn decode_subtitle_bytes(bytes: &[u8]) -> String {
    // 1. Try UTF-8 with or without BOM
    if let Ok(s) = str::from_utf8(bytes) {
        return s.trim_start_matches('\u{feff}').to_string();
    }

    // 2. Try Windows-1250 (common for Polish and Central European subtitles)
    let (cow_1250, _, malformed_1250) = encoding_rs::WINDOWS_1250.decode(bytes);
    if !malformed_1250 {
        return cow_1250.into_owned();
    }

    // 3. Try Windows-1252 (Western European)
    let (cow_1252, _, _) = encoding_rs::WINDOWS_1252.decode(bytes);
    cow_1252.into_owned()
}

/// Parses a subtitle timestamp string into milliseconds.
/// Supports both SRT format (`HH:MM:SS,mmm` or `HH:MM:SS.mmm`) and ASS format (`H:MM:SS.cc` centiseconds or `HH:MM:SS.mmm`).
pub fn parse_timestamp_to_ms(time_str: &str) -> u64 {
    let clean = time_str.replace(',', ":").replace('.', ":");
    let parts: Vec<&str> = clean.split(':').collect();
    if parts.len() == 4 {
        let h: u64 = parts[0].trim().parse().unwrap_or(0);
        let m: u64 = parts[1].trim().parse().unwrap_or(0);
        let s: u64 = parts[2].trim().parse().unwrap_or(0);
        let sub_str = parts[3].trim();
        let sub: u64 = sub_str.parse().unwrap_or(0);
        let ms = match sub_str.len() {
            1 => sub * 100,
            2 => sub * 10,
            _ => sub,
        };
        (h * 3600 + m * 60 + s) * 1000 + ms
    } else {
        0
    }
}

/// Formats milliseconds to SRT timestamp format `HH:MM:SS,mmm`.
pub fn format_ms_to_srt_time(ms: u64) -> String {
    let hours = ms / 3_600_000;
    let rem1 = ms % 3_600_000;
    let mins = rem1 / 60_000;
    let rem2 = rem1 % 60_000;
    let secs = rem2 / 1_000;
    let millis = rem2 % 1_000;
    format!("{:02}:{:02}:{:02},{:03}", hours, mins, secs, millis)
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
    }

    #[test]
    fn test_format_ms_to_srt_time() {
        assert_eq!(format_ms_to_srt_time(3723456), "01:02:03,456");
        assert_eq!(format_ms_to_srt_time(80000), "00:01:20,000");
    }
}
