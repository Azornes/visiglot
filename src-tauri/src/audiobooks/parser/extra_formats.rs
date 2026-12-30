use std::sync::LazyLock;

use encoding_rs::WINDOWS_1250;
use regex::Regex;

use super::super::models::AudiobookMetadata;
use super::xml_zip::{extract_html_paragraphs_and_heading, strip_html_tags};
use super::{ParsedAudiobookDocument, RawChapter, parse_plain_text_document};
use crate::subtitles::{srt_parser::SrtParser, vtt_parser::VttParser};

static RE_HTML_TITLE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?is)<title\b[^>]*>(.*?)</title>").expect("valid html title regex")
});
static RE_HTML_SECTION_SPLIT: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?is)<h[12]\b").expect("valid html section split regex"));
static RE_RTF_SKIP_GROUP: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?is)\{\\(?:fonttbl|colortbl|stylesheet|info|pict|object|themedata|datastore|listtable|listoverridetable)\b[^{}]*(?:\{[^{}]*\}[^{}]*)*\}")
        .expect("valid rtf skip regex")
});
static RE_SUB_TAGS: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?s)\{[^}]*\}|<[^>]+>").expect("valid subtitle tag regex"));

pub(super) fn parse_html_document(raw_html: &str, fallback_title: &str) -> ParsedAudiobookDocument {
    let mut title = fallback_title.trim().to_string();
    if let Some(cap) = RE_HTML_TITLE.captures(raw_html) {
        let extracted = strip_html_tags(&cap[1]);
        if !extracted.is_empty() {
            title = extracted;
        }
    }

    let mut starts: Vec<usize> = vec![0];
    for m in RE_HTML_SECTION_SPLIT.find_iter(raw_html) {
        if m.start() > *starts.last().unwrap_or(&0) {
            starts.push(m.start());
        }
    }
    starts.push(raw_html.len());

    let mut chapters = Vec::new();
    for pair in starts.windows(2) {
        let chunk = &raw_html[pair[0]..pair[1]];
        let (heading, paragraphs) = extract_html_paragraphs_and_heading(chunk);
        if paragraphs.is_empty() {
            continue;
        }
        let ch_title = heading.unwrap_or_else(|| {
            if chapters.is_empty() && !title.is_empty() {
                title.clone()
            } else {
                format!("Chapter {}", chapters.len() + 1)
            }
        });
        chapters.push(RawChapter {
            title: ch_title,
            paragraphs,
        });
    }

    if chapters.is_empty() {
        let (heading, paragraphs) = extract_html_paragraphs_and_heading(raw_html);
        if !paragraphs.is_empty() {
            chapters.push(RawChapter {
                title: heading.unwrap_or_else(|| title.clone()),
                paragraphs,
            });
        }
    }

    ParsedAudiobookDocument {
        metadata: AudiobookMetadata {
            title,
            ..Default::default()
        },
        chapters,
        cover_bytes: None,
        source_format: "html".to_string(),
    }
}

fn advance_one_char(s: &str, idx: usize) -> usize {
    s.get(idx..)
        .and_then(|tail| tail.chars().next())
        .map_or(s.len(), |ch| idx + ch.len_utf8())
}

fn rtf_to_plain_text(raw: &str) -> String {
    // Preserve group boundaries with `{}` so preceding control words (e.g. `\ansi`)
    // do not merge with letters immediately following a skipped group.
    let stripped = RE_RTF_SKIP_GROUP.replace_all(raw, "{}");
    let bytes = stripped.as_bytes();
    let mut out = String::with_capacity(bytes.len() / 2);
    let mut i = 0;

    while i < bytes.len() {
        match bytes[i] {
            b'{' | b'}' => i += 1,
            b'\r' | b'\n' => i += 1,
            b'\\' => {
                i += 1;
                if i >= bytes.len() {
                    break;
                }
                match bytes[i] {
                    b'\\' | b'{' | b'}' => {
                        out.push(bytes[i] as char);
                        i += 1;
                    }
                    b'\'' => {
                        if i + 2 < bytes.len()
                            && let Ok(hex) = std::str::from_utf8(&bytes[i + 1..i + 3])
                            && let Ok(byte_val) = u8::from_str_radix(hex, 16)
                        {
                            let single = [byte_val];
                            let (cow, _, _) = WINDOWS_1250.decode(&single);
                            out.push_str(&cow);
                            i += 3;
                            continue;
                        }
                        i = advance_one_char(&stripped, i);
                    }
                    b'~' => {
                        out.push(' ');
                        i += 1;
                    }
                    b'-' | b'_' => {
                        i += 1;
                    }
                    c if c.is_ascii_alphabetic() => {
                        let start = i;
                        while i < bytes.len() && bytes[i].is_ascii_alphabetic() {
                            i += 1;
                        }
                        let word = std::str::from_utf8(&bytes[start..i]).unwrap_or("");
                        let num_start = i;
                        if i < bytes.len() && (bytes[i] == b'-' || bytes[i].is_ascii_digit()) {
                            i += 1;
                            while i < bytes.len() && bytes[i].is_ascii_digit() {
                                i += 1;
                            }
                        }
                        let num_str = std::str::from_utf8(&bytes[num_start..i]).unwrap_or("");
                        if i < bytes.len() && bytes[i] == b' ' {
                            i += 1;
                        }
                        match word {
                            "par" | "sect" => out.push_str("\n\n"),
                            "line" => out.push('\n'),
                            "tab" => out.push('\t'),
                            "emdash" => out.push('—'),
                            "endash" => out.push('–'),
                            "lquote" => out.push('‘'),
                            "rquote" => out.push('’'),
                            "ldblquote" => out.push('“'),
                            "rdblquote" => out.push('”'),
                            "u" => {
                                if let Ok(code) = num_str.parse::<i32>() {
                                    let ucode = if code < 0 {
                                        (code + 65_536) as u32
                                    } else {
                                        code as u32
                                    };
                                    if let Some(ch) = char::from_u32(ucode) {
                                        out.push(ch);
                                        // Skip single fallback character after \uN (UTF-8 aware).
                                        if i < bytes.len()
                                            && bytes[i] != b'\\'
                                            && bytes[i] != b'{'
                                            && bytes[i] != b'}'
                                        {
                                            i = advance_one_char(&stripped, i);
                                        }
                                    }
                                }
                            }
                            _ => {}
                        }
                    }
                    _ => i = advance_one_char(&stripped, i),
                }
            }
            b => {
                // Preserve valid UTF-8 sequences if present, else step safely by char.
                if b < 0x80 {
                    out.push(b as char);
                    i += 1;
                } else {
                    match stripped.get(i..).and_then(|s| s.chars().next()) {
                        Some(ch) => {
                            out.push(ch);
                            i += ch.len_utf8();
                        }
                        None => i = stripped.len(),
                    }
                }
            }
        }
    }
    out
}

pub(super) fn parse_rtf_document(raw_rtf: &str, fallback_title: &str) -> ParsedAudiobookDocument {
    let plain = rtf_to_plain_text(raw_rtf);
    parse_plain_text_document(&plain, fallback_title, false, "rtf")
}

pub(super) fn parse_subtitle_book_document(
    content: &str,
    ext: &str,
    fallback_title: &str,
) -> Result<ParsedAudiobookDocument, String> {
    let entries = if ext == "vtt" {
        VttParser::parse_str(content)?
    } else {
        SrtParser::parse_str(content)?
    };
    let mut paragraphs = Vec::new();
    for entry in entries {
        let cleaned = RE_SUB_TAGS
            .replace_all(&entry.original_text, "")
            .replace("\\N", " ")
            .replace(['\r', '\n'], " ");
        let trimmed = cleaned.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Some(speaker) = entry
            .speaker
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            paragraphs.push(format!("{speaker}: {trimmed}"));
        } else {
            paragraphs.push(trimmed.to_string());
        }
    }
    if paragraphs.is_empty() {
        return Err(format!(
            "{} file contains no readable subtitle text.",
            ext.to_ascii_uppercase()
        ));
    }
    Ok(ParsedAudiobookDocument {
        metadata: AudiobookMetadata {
            title: fallback_title.trim().to_string(),
            ..Default::default()
        },
        chapters: vec![RawChapter {
            title: fallback_title.trim().to_string(),
            paragraphs,
        }],
        cover_bytes: None,
        source_format: ext.to_ascii_lowercase(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_html_title_and_heading_sections() {
        let html = r#"<html><head><title>My &amp; <b>Polish</b> &#322;ódź</title></head><body>
            <h1>Intro</h1><p>First paragraph of the intro section.</p>
            <h2>Details</h2><p>Second paragraph with more info.</p>
        </body></html>"#;
        let doc = parse_html_document(html, "fallback");
        assert_eq!(doc.source_format, "html");
        assert_eq!(doc.metadata.title, "My & Polish łódź");
        assert_eq!(doc.chapters.len(), 2);
        assert_eq!(doc.chapters[0].title, "Intro");
        assert_eq!(doc.chapters[1].title, "Details");
    }

    #[test]
    fn parses_rtf_skipping_tables_and_decoding_polish_unicode() {
        let rtf = r#"{\rtf1\ansi{\fonttbl{\f0 Arial;}}{\colortbl;\red0\green0\blue0;}Cze\u347?\'e6 \par Drugi akapit.}"#;
        let doc = parse_rtf_document(rtf, "Note");
        assert_eq!(doc.source_format, "rtf");
        assert_eq!(doc.chapters.len(), 1);
        let joined = doc.chapters[0].paragraphs.join(" ");
        assert!(joined.contains("Cześć"), "got: {joined}");
        assert!(joined.contains("Drugi akapit."), "got: {joined}");
        assert!(!joined.contains("Arial"));
    }

    #[test]
    fn parses_srt_and_vtt_into_audiobook_chapters() {
        let srt = "1\n00:00:01,000 --> 00:00:03,000\n<i>Hello</i> world!\n\n2\n00:00:04,000 --> 00:00:06,000\n{\\an8}Second line.\n";
        let doc = parse_subtitle_book_document(srt, "srt", "Episode 1").unwrap();
        assert_eq!(doc.source_format, "srt");
        assert_eq!(
            doc.chapters[0].paragraphs,
            vec!["Hello world!", "Second line."]
        );

        let vtt = "WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nFirst cue.\n";
        let vdoc = parse_subtitle_book_document(vtt, "vtt", "Clip").unwrap();
        assert_eq!(vdoc.source_format, "vtt");
        assert_eq!(vdoc.chapters[0].paragraphs, vec!["First cue."]);
    }

    proptest::proptest! {
        #![proptest_config(proptest::prelude::ProptestConfig::with_cases(256))]

        #[test]
        fn html_rtf_and_subtitle_parsers_never_panic_on_arbitrary_utf8(input in "\\PC{0,240}") {
            let _ = parse_html_document(&input, "fallback");
            let _ = rtf_to_plain_text(&input);
            let _ = parse_subtitle_book_document(&input, "srt", "fallback");
            let _ = parse_subtitle_book_document(&input, "vtt", "fallback");
        }

        #[test]
        fn rtf_escape_edge_sequences_never_panic(tail in "[ -~éżł]{0,20}") {
            let sample = format!("{{\\rtf1\\u347{tail}\\'{tail}}}");
            let _ = rtf_to_plain_text(&sample);
        }
    }
}
