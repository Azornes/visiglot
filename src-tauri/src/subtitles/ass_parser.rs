use super::common::{normalize_subtitle_newlines, parse_subtitle_file_with, parse_timestamp_to_ms};
use super::models::SubtitleEntry;
use regex::Regex;
use std::fs;
use std::path::Path;

pub struct AssParser;

impl AssParser {
    pub fn parse_file<P: AsRef<Path>>(
        path: P,
    ) -> Result<(Vec<String>, Vec<SubtitleEntry>), String> {
        parse_subtitle_file_with(path, Self::parse_str)
    }

    pub fn parse_str(content: &str) -> Result<(Vec<String>, Vec<SubtitleEntry>), String> {
        let normalized = normalize_subtitle_newlines(content);
        let mut headers = Vec::new();
        let mut entries = Vec::new();
        let mut in_events = false;

        let style_tag_re = Regex::new(r"^(\{[^}]+\})").unwrap();
        let close_tag_re = Regex::new(r"(\{[^}]+\})$").unwrap();

        for line in normalized.lines() {
            let trimmed = line.trim();

            if trimmed.eq_ignore_ascii_case("[Events]") {
                in_events = true;
                headers.push(line.to_string());
                continue;
            }

            if !in_events {
                headers.push(line.to_string());
                continue;
            }

            // Inside [Events]
            if trimmed.starts_with("Format:") {
                headers.push(line.to_string());
                continue;
            }

            if let Some(after_prefix) = trimmed.strip_prefix("Dialogue:") {
                // Dialogue: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
                let parts: Vec<&str> = after_prefix.splitn(10, ',').collect();

                if parts.len() == 10 {
                    let start_str = parts[1].trim();
                    let end_str = parts[2].trim();
                    let style_name = parts[3].trim().to_string();
                    let mut raw_text = parts[9].to_string();

                    let mut open_style = String::new();
                    let mut close_style = String::new();

                    if let Some(caps) = style_tag_re.captures(&raw_text) {
                        open_style = caps[1].to_string();
                        raw_text = raw_text[open_style.len()..].to_string();
                    }

                    if let Some(caps) = close_tag_re.captures(&raw_text) {
                        close_style = caps[1].to_string();
                        raw_text = raw_text[..raw_text.len() - close_style.len()].to_string();
                    }

                    let clean_text = raw_text
                        .replace("\\N", "\n")
                        .replace("\\n", "\n")
                        .trim()
                        .to_string();

                    let start_ms = parse_timestamp_to_ms(start_str);
                    let end_ms = parse_timestamp_to_ms(end_str);

                    let mut entry = SubtitleEntry::new(
                        entries.len() + 1,
                        start_str.to_string(),
                        end_str.to_string(),
                        start_ms,
                        end_ms,
                        clean_text,
                    );
                    entry.open_style = open_style;
                    entry.close_style = close_style;
                    entry.style_name = style_name;

                    entries.push(entry);
                } else {
                    headers.push(line.to_string());
                }
            } else {
                headers.push(line.to_string());
            }
        }

        if entries.is_empty() {
            return Err("Nie znaleziono linii dialogowych w pliku ASS".to_string());
        }

        Ok((headers, entries))
    }

    pub fn write_ass<P: AsRef<Path>>(
        path: P,
        headers: &[String],
        entries: &[SubtitleEntry],
        use_translated: bool,
    ) -> Result<(), String> {
        let mut out = String::new();

        if headers.is_empty() {
            // Write default minimal ASS header
            out.push_str("[Script Info]\n");
            out.push_str("ScriptType: v4.00+\n");
            out.push_str("PlayResX: 1920\n");
            out.push_str("PlayResY: 1080\n");
            out.push_str("WrapStyle: 0\n\n");
            out.push_str("[V4+ Styles]\n");
            out.push_str("Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n");
            out.push_str("Style: Default,Arial,48,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,2,2,2,10,10,20,1\n\n");
            out.push_str("[Events]\n");
            out.push_str(
                "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n",
            );
        } else {
            for h in headers {
                out.push_str(h);
                out.push('\n');
            }
        }

        for entry in entries {
            let text = entry.display_text(use_translated);
            let ass_text = text.replace('\n', "\\N");
            let start_ass = format_ass_time(&entry.start_time);
            let end_ass = format_ass_time(&entry.end_time);
            let style_raw = entry.style_name.replace([',', '\r', '\n'], " ");
            let style_name = if style_raw.trim().is_empty() {
                "Default"
            } else {
                style_raw.trim()
            };
            let full_dialogue = format!(
                "Dialogue: 0,{},{},{},,0,0,0,,{}{}{}\n",
                start_ass,
                end_ass,
                style_name,
                entry.open_style,
                ass_text,
                entry.close_style
            );
            out.push_str(&full_dialogue);
        }

        fs::write(path, out).map_err(|e| format!("Failed to write ASS file: {}", e))
    }
}

fn format_ass_time(time_str: &str) -> String {
    let (h, m, s, ms) = crate::time_utils::parse_export_time(time_str);
    let cs = ms / 10;
    format!("{h}:{m:02}:{s:02}.{cs:02}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_and_extract_tags() {
        let content = "[Script Info]\nTitle: Test\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:01:20.50,0:01:23.00,Default,,0,0,0,,{\\i1}Hello{\\i0}\n";
        let (headers, entries) = AssParser::parse_str(content).expect("Should parse ASS");
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].original_text, "Hello");
        assert_eq!(entries[0].open_style, "{\\i1}");
        assert_eq!(entries[0].close_style, "{\\i0}");
        assert_eq!(entries[0].start_ms, 80500);
        assert_eq!(entries[0].end_ms, 83000);
        assert!(headers.len() >= 3);
    }

    #[test]
    fn test_ass_time_conversion() {
        let ms = parse_timestamp_to_ms("1:02:03.50");
        assert_eq!(ms, (3600 + 2 * 60 + 3) * 1000 + 500);
    }

    #[test]
    fn test_write_ass_normalizes_srt_and_vtt_timestamps_and_roundtrips() {
        let dir = tempfile::tempdir().expect("temp ass dir");
        let path = dir.path().join("roundtrip.ass");
        let mut e1 = SubtitleEntry::new(
            1,
            "00:00:01,250".to_string(),
            "00:00:03,500".to_string(),
            1250,
            3500,
            "Hello".to_string(),
        );
        e1.translated_text = "Witaj, świecie!".to_string();
        e1.is_translated = true;
        e1.style_name = String::new();

        let mut e2 = SubtitleEntry::new(
            2,
            "00:00:04.000".to_string(),
            "00:00:06.750".to_string(),
            4000,
            6750,
            "Line 2".to_string(),
        );
        e2.translated_text = "Zażółć gęślą jaźń!".to_string();
        e2.is_translated = true;
        e2.style_name = "Top,Alt".to_string();

        AssParser::write_ass(&path, &[], &[e1, e2], true).expect("write ass");
        let written = fs::read_to_string(&path).expect("read ass");
        assert!(
            written.contains("Dialogue: 0,0:00:01.25,0:00:03.50,Default,,0,0,0,,Witaj, świecie!"),
            "unexpected ASS output:\n{written}"
        );
        assert!(
            written
                .contains("Dialogue: 0,0:00:04.00,0:00:06.75,Top Alt,,0,0,0,,Zażółć gęślą jaźń!"),
            "unexpected ASS output:\n{written}"
        );

        let (_, parsed) = AssParser::parse_str(&written).expect("re-parse written ass");
        assert_eq!(parsed.len(), 2);
        assert_eq!(parsed[0].start_ms, 1250);
        assert_eq!(parsed[0].end_ms, 3500);
        assert_eq!(parsed[0].style_name, "Default");
        assert_eq!(parsed[0].original_text, "Witaj, świecie!");
        assert_eq!(parsed[1].start_ms, 4000);
        assert_eq!(parsed[1].end_ms, 6750);
        assert_eq!(parsed[1].style_name, "Top Alt");
        assert_eq!(parsed[1].original_text, "Zażółć gęślą jaźń!");
    }
}
