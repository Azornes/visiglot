use super::models::SubtitleEntry;
use std::fs;
use std::path::Path;

pub struct SrtParser;

impl SrtParser {
    pub fn parse_file<P: AsRef<Path>>(path: P) -> Result<Vec<SubtitleEntry>, String> {
        let raw_bytes = fs::read(path).map_err(|e| format!("Cannot read file: {}", e))?;
        let content = Self::decode_text(&raw_bytes);
        Self::parse_str(&content)
    }

    pub fn decode_text(bytes: &[u8]) -> String {
        // 1. Try UTF-8 with or without BOM
        if let Ok(s) = std::str::from_utf8(bytes) {
            return s.trim_start_matches('\u{feff}').to_string();
        }

        // 2. Try Windows-1250 (common for Polish subtitles)
        let (cow_1250, _, malformed_1250) = encoding_rs::WINDOWS_1250.decode(bytes);
        if !malformed_1250 {
            return cow_1250.into_owned();
        }

        // 3. Try Windows-1252 (Western European)
        let (cow_1252, _, _) = encoding_rs::WINDOWS_1252.decode(bytes);
        cow_1252.into_owned()
    }

    pub fn parse_str(content: &str) -> Result<Vec<SubtitleEntry>, String> {
        let normalized = content.replace("\r\n", "\n").replace('\r', "\n");
        let blocks: Vec<&str> = normalized.split("\n\n").collect();
        let mut entries = Vec::new();

        for block in blocks {
            let trimmed = block.trim();
            if trimmed.is_empty() {
                continue;
            }

            let lines: Vec<&str> = trimmed.lines().collect();
            if lines.len() < 2 {
                continue;
            }

            // Line 0: index (optional/expected)
            // Line 1: time range
            // Remaining lines: text
            let (index, time_line, text_start) = if lines[0].contains("-->") {
                (entries.len() + 1, lines[0], 1)
            } else if lines.len() >= 2 && lines[1].contains("-->") {
                let idx = lines[0].trim().parse::<usize>().unwrap_or(entries.len() + 1);
                (idx, lines[1], 2)
            } else {
                continue;
            };

            let parts: Vec<&str> = time_line.split("-->").collect();
            if parts.len() != 2 {
                continue;
            }

            let start_time = parts[0].trim().to_string();
            let end_time = parts[1].trim().to_string();
            let start_ms = Self::time_to_ms(&start_time);
            let end_ms = Self::time_to_ms(&end_time);

            let text = lines[text_start..].join("\n").trim().to_string();

            entries.push(SubtitleEntry::new(
                index,
                start_time,
                end_time,
                start_ms,
                end_ms,
                text,
            ));
        }

        if entries.is_empty() {
            return Err("Nie znaleziono prawidłowych wpisów SRT w pliku".to_string());
        }

        Ok(entries)
    }

    pub fn write_srt<P: AsRef<Path>>(
        path: P,
        entries: &[SubtitleEntry],
        use_translated: bool,
    ) -> Result<(), String> {
        let mut out = String::new();
        for (i, entry) in entries.iter().enumerate() {
            out.push_str(&format!("{}\n", i + 1));
            out.push_str(&format!("{} --> {}\n", entry.start_time, entry.end_time));
            out.push_str(entry.display_text(use_translated));
            out.push_str("\n\n");
        }

        fs::write(path, out).map_err(|e| format!("Failed to write SRT file: {}", e))
    }

    pub fn time_to_ms(time_str: &str) -> u64 {
        // Format: HH:MM:SS,mmm or HH:MM:SS.mmm
        let clean = time_str.replace(',', ":").replace('.', ":");
        let parts: Vec<&str> = clean.split(':').collect();
        if parts.len() == 4 {
            let h: u64 = parts[0].trim().parse().unwrap_or(0);
            let m: u64 = parts[1].trim().parse().unwrap_or(0);
            let s: u64 = parts[2].trim().parse().unwrap_or(0);
            let ms: u64 = parts[3].trim().parse().unwrap_or(0);
            (h * 3600 + m * 60 + s) * 1000 + ms
        } else {
            0
        }
    }

    pub fn ms_to_time(ms: u64) -> String {
        let hours = ms / 3_600_000;
        let rem1 = ms % 3_600_000;
        let mins = rem1 / 60_000;
        let rem2 = rem1 % 60_000;
        let secs = rem2 / 1_000;
        let millis = rem2 % 1_000;
        format!("{:02}:{:02}:{:02},{:03}", hours, mins, secs, millis)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_srt() {
        let srt_content = "1\n00:01:20,000 --> 00:01:23,500\nHello world!\n\n2\n00:01:24,000 --> 00:01:26,000\nSecond line\n";
        let entries = SrtParser::parse_str(srt_content).expect("Should parse SRT");
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0].index, 1);
        assert_eq!(entries[0].original_text, "Hello world!");
        assert_eq!(entries[0].start_ms, 80000);
        assert_eq!(entries[0].end_ms, 83500);
        assert_eq!(entries[1].original_text, "Second line");
    }

    #[test]
    fn test_time_conversion() {
        let time_str = "01:02:03,456";
        let ms = SrtParser::time_to_ms(time_str);
        assert_eq!(ms, (1 * 3600 + 2 * 60 + 3) * 1000 + 456);
        let back = SrtParser::ms_to_time(ms);
        assert_eq!(back, "01:02:03,456");
    }
}
