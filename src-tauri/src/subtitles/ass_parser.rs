use super::models::SubtitleEntry;
use super::srt_parser::SrtParser;
use regex::Regex;
use std::fs;
use std::path::Path;

pub struct AssParser;

impl AssParser {
    pub fn parse_file<P: AsRef<Path>>(
        path: P,
    ) -> Result<(Vec<String>, Vec<SubtitleEntry>), String> {
        let raw_bytes = fs::read(path).map_err(|e| format!("Cannot read file: {}", e))?;
        let content = SrtParser::decode_text(&raw_bytes);
        Self::parse_str(&content)
    }

    pub fn parse_str(content: &str) -> Result<(Vec<String>, Vec<SubtitleEntry>), String> {
        let normalized = content.replace("\r\n", "\n").replace('\r', "\n");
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

            if trimmed.starts_with("Dialogue:") {
                // Dialogue: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
                let after_prefix = &trimmed["Dialogue:".len()..];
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

                    let start_ms = Self::ass_time_to_ms(start_str);
                    let end_ms = Self::ass_time_to_ms(end_str);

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
            out.push_str("Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n");
        } else {
            for h in headers {
                out.push_str(h);
                out.push('\n');
            }
        }

        for entry in entries {
            let text = entry.display_text(use_translated);
            let ass_text = text.replace('\n', "\\N");
            let full_dialogue = format!(
                "Dialogue: 0,{},{},{},,0,0,0,,{}{}{}\n",
                entry.start_time,
                entry.end_time,
                entry.style_name,
                entry.open_style,
                ass_text,
                entry.close_style
            );
            out.push_str(&full_dialogue);
        }

        fs::write(path, out).map_err(|e| format!("Failed to write ASS file: {}", e))
    }

    pub fn ass_time_to_ms(time_str: &str) -> u64 {
        // Format: H:MM:SS.cc (centiseconds) or HH:MM:SS.mmm
        let clean = time_str.replace('.', ":");
        let parts: Vec<&str> = clean.split(':').collect();
        if parts.len() == 4 {
            let h: u64 = parts[0].trim().parse().unwrap_or(0);
            let m: u64 = parts[1].trim().parse().unwrap_or(0);
            let s: u64 = parts[2].trim().parse().unwrap_or(0);
            let sub: u64 = parts[3].trim().parse().unwrap_or(0);

            let ms = if parts[3].len() == 2 {
                sub * 10 // centiseconds to ms
            } else {
                sub
            };

            (h * 3600 + m * 60 + s) * 1000 + ms
        } else {
            0
        }
    }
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
        let ms = AssParser::ass_time_to_ms("1:02:03.50");
        assert_eq!(ms, (1 * 3600 + 2 * 60 + 3) * 1000 + 500);
    }
}
