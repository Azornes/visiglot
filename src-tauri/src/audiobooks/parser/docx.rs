use std::io::{Read, Seek};
use zip::ZipArchive;
use crate::audiobooks::models::AudiobookMetadata;
use super::{detect_heading, normalize_inline_ws, ParsedAudiobookDocument, RawChapter};
use super::xml_zip::*;

pub(super) fn parse_docx_reader<R: Read + Seek>(
    reader: R,
    fallback_title: &str,
) -> Result<ParsedAudiobookDocument, String> {
    let mut archive = ZipArchive::new(reader).map_err(|e| format!("Invalid DOCX archive: {e}"))?;

    let mut metadata = AudiobookMetadata {
        title: fallback_title.trim().to_string(),
        ..Default::default()
    };

    if let Some(core_name) = find_zip_entry_case_insensitive(&mut archive, "docProps/core.xml")
        && let Ok(core_xml) = read_zip_entry_string(&mut archive, &core_name)
    {
        for caps in RE_OPF_DC.captures_iter(&core_xml) {
            let key = caps[1].to_ascii_lowercase();
            let val = strip_html_tags(&caps[2]);
            if val.is_empty() {
                continue;
            }
            match key.as_str() {
                "title" => metadata.title = val,
                "creator" => metadata.author = val,
                "description" => metadata.description = val,
                _ => {}
            }
        }
    }

    let doc_name = find_zip_entry_case_insensitive(&mut archive, "word/document.xml")
        .ok_or_else(|| "DOCX is missing word/document.xml".to_string())?;
    let doc_xml = read_zip_entry_string(&mut archive, &doc_name)?;

    let mut chapters: Vec<RawChapter> = Vec::new();
    let mut current_title = String::new();
    let mut current_paragraphs: Vec<String> = Vec::new();

    for para_caps in RE_DOCX_PARA.captures_iter(&doc_xml) {
        let p_xml = &para_caps[1];
        let mut text = String::new();
        for tok in RE_DOCX_TEXT_TOKEN.captures_iter(p_xml) {
            if let Some(m) = tok.get(1) {
                text.push_str(&decode_xml_entities(m.as_str()));
            } else {
                text.push(' ');
            }
        }
        let cleaned = normalize_inline_ws(&text);
        if cleaned.is_empty() {
            continue;
        }

        let style_is_heading = RE_DOCX_STYLE.captures(p_xml).is_some_and(|s| {
            let v = s[1].to_ascii_lowercase();
            v.starts_with("heading")
                || v.starts_with("naglowek")
                || v.starts_with("nagwek")
                || v.starts_with("nag")
                || v == "title"
                || v == "tytul"
                || v == "subtitle"
        });

        let detected_heading = if style_is_heading && cleaned.chars().count() <= 140 {
            Some(cleaned.clone())
        } else {
            detect_heading(&cleaned, false)
        };

        if let Some(h) = detected_heading {
            if !current_paragraphs.is_empty() {
                let resolved_title = if current_title.trim().is_empty() {
                    format!("Chapter {}", chapters.len() + 1)
                } else {
                    current_title.trim().to_string()
                };
                chapters.push(RawChapter {
                    title: resolved_title,
                    paragraphs: std::mem::take(&mut current_paragraphs),
                });
            }
            current_title = h;
            continue;
        }

        current_paragraphs.push(cleaned);
    }

    if !current_paragraphs.is_empty() {
        let resolved_title = if current_title.trim().is_empty() {
            if chapters.is_empty() {
                fallback_title.trim().to_string()
            } else {
                format!("Chapter {}", chapters.len() + 1)
            }
        } else {
            current_title.trim().to_string()
        };
        chapters.push(RawChapter {
            title: resolved_title,
            paragraphs: current_paragraphs,
        });
    }

    if chapters.is_empty() {
        return Err("DOCX does not contain readable text".to_string());
    }

    Ok(metadata.into_parsed(chapters, None, "docx".to_string()))
}

