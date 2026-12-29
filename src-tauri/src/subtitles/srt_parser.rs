use super::common::{normalize_subtitle_newlines, parse_subtitle_file_with};
use super::models::SubtitleEntry;
use crate::time_utils::{format_export_time, hms_ms_to_total_ms, parse_validated_hms_ms};
use std::fs;
use std::path::Path;

pub struct SrtParser;

impl SrtParser {
    pub fn parse_file<P: AsRef<Path>>(path: P) -> Result<Vec<SubtitleEntry>, String> {
        parse_subtitle_file_with(path, Self::parse_str)
    }

    pub fn parse_str(content: &str) -> Result<Vec<SubtitleEntry>, String> {
        let normalized = normalize_subtitle_newlines(content);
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
                let idx = lines[0]
                    .trim()
                    .parse::<usize>()
                    .unwrap_or(entries.len() + 1);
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
            let Some((sh, sm, ss, sms)) = parse_validated_hms_ms(&start_time.replace(',', "."))
            else {
                continue;
            };
            let Some((eh, em, es, ems)) = parse_validated_hms_ms(&end_time.replace(',', "."))
            else {
                continue;
            };
            let start_ms = hms_ms_to_total_ms(sh, sm, ss, sms);
            let end_ms = hms_ms_to_total_ms(eh, em, es, ems);

            let text = lines[text_start..].join("\n").trim().to_string();

            entries.push(SubtitleEntry::new(
                index, start_time, end_time, start_ms, end_ms, text,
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
            out.push_str(&format!(
                "{} --> {}\n",
                format_export_time(&entry.start_time, ','),
                format_export_time(&entry.end_time, ',')
            ));
            out.push_str(entry.display_text(use_translated));
            out.push_str("\n\n");
        }

        fs::write(path, out).map_err(|e| format!("Failed to write SRT file: {}", e))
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
        let (h, m, s, ms) = parse_validated_hms_ms(&time_str.replace(',', ".")).unwrap();
        assert_eq!(
            hms_ms_to_total_ms(h, m, s, ms),
            (3600 + 2 * 60 + 3) * 1000 + 456
        );
        assert_eq!(format_export_time("1:02:03.456", ','), "01:02:03,456");
    }

    #[test]
    fn rejects_corrupt_srt_timestamps_and_skips_bad_cues() {
        let only_bad =
            "1\ngarbage --> bad\nBroken cue\n\n2\n00:65:00,000 --> 00:66:00,000\nOut of range\n";
        assert!(SrtParser::parse_str(only_bad).is_err());

        let mixed =
            "1\ngarbage --> bad\nBroken cue\n\n2\n00:00:01,250 --> 00:00:03,500\nValid cue\n";
        let entries = SrtParser::parse_str(mixed).expect("Should skip corrupt cue and keep valid");
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].original_text, "Valid cue");
        assert_eq!(entries[0].start_ms, 1250);
        assert_eq!(entries[0].end_ms, 3500);
    }

    #[test]
    fn test_write_srt_normalizes_ass_and_vtt_timestamps() {
        let mut entry = SubtitleEntry::new(
            1,
            "0:01:02.50".to_string(),
            "00:01:05.750".to_string(),
            62500,
            65750,
            "Line".to_string(),
        );
        entry.translated_text = "Linia".to_string();
        entry.is_translated = true;
        let out_path =
            std::env::temp_dir().join(format!("visiglot_srt_norm_{}.srt", uuid::Uuid::new_v4()));
        SrtParser::write_srt(&out_path, &[entry], true).expect("Should write SRT");
        let written = fs::read_to_string(&out_path).unwrap();
        let _ = fs::remove_file(&out_path);
        assert!(written.contains("00:01:02,500 --> 00:01:05,750"));
        assert!(written.contains("Linia"));
    }
}
