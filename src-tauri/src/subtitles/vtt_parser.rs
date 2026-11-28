use super::common::{decode_subtitle_bytes, parse_timestamp_to_ms};
use super::models::SubtitleEntry;
use crate::time_utils::format_vtt_export_time;
use regex::Regex;
use std::fs;
use std::path::Path;

pub struct VttParser;

impl VttParser {
    pub fn parse_file<P: AsRef<Path>>(path: P) -> Result<Vec<SubtitleEntry>, String> {
        let raw_bytes = fs::read(path).map_err(|e| format!("Cannot read file: {e}"))?;
        let content = decode_subtitle_bytes(&raw_bytes);
        Self::parse_str(&content)
    }

    pub fn parse_str(content: &str) -> Result<Vec<SubtitleEntry>, String> {
        let normalized = content
            .trim_start_matches('\u{feff}')
            .replace("\r\n", "\n")
            .replace('\r', "\n");
        let first_line = normalized.lines().next().unwrap_or_default().trim();
        if !first_line.starts_with("WEBVTT") {
            return Err("WebVTT file must start with WEBVTT".to_string());
        }

        let mut entries = Vec::new();
        for block in normalized.split("\n\n") {
            let lines: Vec<&str> = block.lines().map(str::trim_end).collect();
            if lines.is_empty()
                || lines[0].trim_start().starts_with("WEBVTT")
                || lines[0].trim_start().starts_with("NOTE")
                || lines[0].trim_start().starts_with("STYLE")
                || lines[0].trim_start().starts_with("REGION")
            {
                continue;
            }

            let Some(timing_index) = lines.iter().position(|line| line.contains("-->")) else {
                continue;
            };
            let Some((raw_start, raw_end)) = lines[timing_index].split_once("-->") else {
                continue;
            };
            let Some(start) = normalize_vtt_timestamp(raw_start) else {
                continue;
            };
            let end_token = raw_end.split_whitespace().next().unwrap_or_default();
            let Some(end) = normalize_vtt_timestamp(end_token) else {
                continue;
            };

            let raw_text = lines[timing_index + 1..].join("\n");
            let (speaker, text) = clean_vtt_text(&raw_text);
            if text.is_empty() {
                continue;
            }

            let start_ms = parse_timestamp_to_ms(&start);
            let end_ms = parse_timestamp_to_ms(&end);
            let mut entry = SubtitleEntry::new(
                entries.len() + 1,
                start,
                end,
                start_ms,
                end_ms,
                text,
            );
            entry.speaker = speaker;
            entries.push(entry);
        }

        if entries.is_empty() {
            return Err("Nie znaleziono prawidłowych wpisów WebVTT w pliku".to_string());
        }

        Ok(entries)
    }

    pub fn write_vtt<P: AsRef<Path>>(
        path: P,
        entries: &[SubtitleEntry],
        use_translated: bool,
    ) -> Result<(), String> {
        let mut out = String::from("WEBVTT\n\n");
        for (idx, entry) in entries.iter().enumerate() {
            let text = entry.display_text(use_translated).trim();
            let cue_text = match entry.speaker.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                Some(speaker) => format!("<v {speaker}>{text}"),
                None => text.to_string(),
            };
            out.push_str(&format!(
                "{}\n{} --> {}\n{}\n\n",
                idx + 1,
                format_vtt_export_time(&entry.start_time),
                format_vtt_export_time(&entry.end_time),
                cue_text
            ));
        }
        fs::write(path, out).map_err(|e| format!("Failed to write VTT file: {e}"))
    }
}

fn normalize_vtt_timestamp(value: &str) -> Option<String> {
    let value = value.trim();
    let parts = value.split(':').collect::<Vec<_>>();
    if !(2..=3).contains(&parts.len()) {
        return None;
    }

    let (hours, minutes, seconds_part) = if parts.len() == 3 {
        (
            parts[0].parse::<u32>().ok()?,
            parts[1].parse::<u32>().ok()?,
            parts[2],
        )
    } else {
        (0, parts[0].parse::<u32>().ok()?, parts[1])
    };
    let (seconds, fraction) = seconds_part.split_once('.')?;
    let seconds = seconds.parse::<u32>().ok()?;
    if minutes >= 60
        || seconds >= 60
        || fraction.is_empty()
        || !fraction.chars().all(|c| c.is_ascii_digit())
    {
        return None;
    }
    let millis = format!("{fraction:0<3}");
    Some(format!(
        "{hours:02}:{minutes:02}:{seconds:02}.{}",
        &millis[..3.min(millis.len())]
    ))
}

fn clean_vtt_text(value: &str) -> (Option<String>, String) {
    let voice_re = Regex::new(r"(?is)^\s*<v\s+([^>]+)>(.*)$").expect("valid VTT voice regex");
    let (speaker, text) = if let Some(captures) = voice_re.captures(value) {
        (
            Some(captures[1].trim().to_string()),
            captures[2].to_string(),
        )
    } else {
        (None, value.to_string())
    };
    let line_break_re = Regex::new(r"(?i)<br\s*/?>").expect("valid VTT line break regex");
    let tag_re = Regex::new(r"(?is)<[^>]+>").expect("valid VTT tag regex");
    let text = tag_re
        .replace_all(&line_break_re.replace_all(&text, "\n"), "")
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .collect::<Vec<_>>()
        .join("\n");
    (speaker.filter(|value| !value.is_empty()), text)
}

#[cfg(test)]
mod tests {
    use super::VttParser;

    #[test]
    fn parses_webvtt_cues_with_voice_tags_and_settings() {
        let input = "\u{feff}WEBVTT - demo\r\n\r\nNOTE\r\nkept as metadata\r\n\r\ncue-1\r\n00:01.250 --> 00:03.500 align:start position:10%\r\n<v Alice><i>Hello</i><br>world\r\n\r\n00:04.000 --> 00:05.000\r\nSecond line\r\n";
        let entries = VttParser::parse_str(input).expect("parse webvtt");
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0].speaker.as_deref(), Some("Alice"));
        assert_eq!(entries[0].original_text, "Hello\nworld");
        assert_eq!(entries[0].start_time, "00:00:01.250");
        assert_eq!(entries[0].end_time, "00:00:03.500");
        assert_eq!(entries[0].start_ms, 1250);
        assert_eq!(entries[0].end_ms, 3500);
        assert_eq!(entries[1].original_text, "Second line");
    }

    #[test]
    fn rejects_invalid_webvtt_header_and_skips_bad_cues() {
        assert!(VttParser::parse_str("00:01.000 --> 00:02.000\nHi\n").is_err());

        let input = "WEBVTT\n\n1\n00:60.000 --> 00:61.000\nBad minutes\n\n2\n1:02:03.12 --> 1:02:04.9\n<v Bob>Valid line\n";
        let entries = VttParser::parse_str(input).expect("parse valid cue");
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].speaker.as_deref(), Some("Bob"));
        assert_eq!(entries[0].original_text, "Valid line");
        assert_eq!(entries[0].start_time, "01:02:03.120");
    }

    #[test]
    fn writes_webvtt_with_voice_tag() {
        let dir = tempfile::tempdir().expect("temp vtt dir");
        let path = dir.path().join("out.vtt");
        let mut entry = super::SubtitleEntry::new(
            1,
            "00:00:01,000".to_string(),
            "00:00:02,500".to_string(),
            1000,
            2500,
            "Hello CSV".to_string(),
        );
        entry.speaker = Some("Narrator".to_string());
        VttParser::write_vtt(&path, &[entry], false).expect("write vtt");

        let vtt = std::fs::read_to_string(&path).expect("read vtt");
        assert!(vtt.starts_with("WEBVTT\n\n"));
        assert!(vtt.contains("00:00:01.000 --> 00:00:02.500"));
        assert!(vtt.contains("<v Narrator>Hello CSV"));
    }
}
