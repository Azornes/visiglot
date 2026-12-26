use super::xml_zip::*;
use super::{ParsedAudiobookDocument, RawChapter};
use crate::audiobooks::models::AudiobookMetadata;
use regex::Regex;
use std::collections::HashMap;
use std::io::{Read, Seek};
use std::path::Path;
use zip::ZipArchive;

pub(super) fn parse_epub_reader<R: Read + Seek>(
    reader: R,
    fallback_title: &str,
) -> Result<ParsedAudiobookDocument, String> {
    let mut archive = ZipArchive::new(reader).map_err(|e| format!("Invalid EPUB archive: {e}"))?;

    let container_name = find_zip_entry_case_insensitive(&mut archive, "META-INF/container.xml")
        .ok_or_else(|| "EPUB is missing META-INF/container.xml".to_string())?;
    let container_xml = read_zip_entry_string(&mut archive, &container_name)?;

    let mut opf_path = None;
    for caps in RE_SELF_CLOSING_TAG.captures_iter(&container_xml) {
        if caps[1].to_ascii_lowercase().ends_with("rootfile") {
            let attrs = parse_attrs(&caps[2]);
            if let Some(full_path) = attrs.get("full-path") {
                opf_path = Some(percent_decode(full_path));
                break;
            }
        }
    }
    let opf_path = opf_path.ok_or_else(|| "EPUB container.xml has no rootfile".to_string())?;
    let opf_entry_name = find_zip_entry_case_insensitive(&mut archive, &opf_path)
        .ok_or_else(|| format!("EPUB OPF package not found: {opf_path}"))?;
    let opf_xml = read_zip_entry_string(&mut archive, &opf_entry_name)?;

    let mut metadata = AudiobookMetadata {
        title: fallback_title.trim().to_string(),
        ..Default::default()
    };
    let mut meta_cover_id: Option<String> = None;

    for caps in RE_OPF_DC.captures_iter(&opf_xml) {
        let key = caps[1].to_ascii_lowercase();
        let val = strip_html_tags(&caps[2]);
        if val.is_empty() {
            continue;
        }
        match key.as_str() {
            "title" if metadata.title == fallback_title.trim() || metadata.title.is_empty() => {
                metadata.title = val;
            }
            "creator" if metadata.author.is_empty() => metadata.author = val,
            "language" if metadata.language.is_empty() => metadata.language = val,
            "publisher" if metadata.publisher.is_empty() => metadata.publisher = val,
            "description" if metadata.description.is_empty() => metadata.description = val,
            "date" if metadata.year.is_empty() => {
                metadata.year = val.chars().take(4).collect();
            }
            _ => {}
        }
    }

    struct ManifestItem {
        href: String,
        media_type: String,
        properties: String,
    }
    let mut manifest: HashMap<String, ManifestItem> = HashMap::new();
    let mut spine_ids: Vec<String> = Vec::new();
    let mut nav_href: Option<String> = None;
    let mut ncx_href: Option<String> = None;
    let mut cover_href: Option<String> = None;

    for caps in RE_SELF_CLOSING_TAG.captures_iter(&opf_xml) {
        let tag = caps[1].to_ascii_lowercase();
        let attrs = parse_attrs(&caps[2]);
        if tag.ends_with("meta")
            && attrs
                .get("name")
                .is_some_and(|n| n.eq_ignore_ascii_case("cover"))
            && let Some(content) = attrs.get("content")
        {
            meta_cover_id = Some(content.clone());
        } else if tag.ends_with("item") {
            if let (Some(id), Some(href)) = (attrs.get("id"), attrs.get("href")) {
                let media_type = attrs.get("media-type").cloned().unwrap_or_default();
                let properties = attrs.get("properties").cloned().unwrap_or_default();
                if properties.split_whitespace().any(|p| p == "nav") {
                    nav_href = Some(href.clone());
                }
                if properties.split_whitespace().any(|p| p == "cover-image") {
                    cover_href = Some(href.clone());
                }
                if media_type.eq_ignore_ascii_case("application/x-dtbncx+xml") {
                    ncx_href = Some(href.clone());
                }
                manifest.insert(
                    id.clone(),
                    ManifestItem {
                        href: href.clone(),
                        media_type,
                        properties,
                    },
                );
            }
        } else if tag.ends_with("itemref")
            && let Some(idref) = attrs.get("idref")
        {
            spine_ids.push(idref.clone());
        }
    }

    if cover_href.is_none()
        && let Some(cid) = meta_cover_id
        && let Some(item) = manifest.get(&cid)
        && item.media_type.starts_with("image/")
    {
        cover_href = Some(item.href.clone());
    }

    let cover_bytes = cover_href.and_then(|href| {
        let resolved = resolve_zip_relative_path(&opf_entry_name, &href);
        let entry_name = find_zip_entry_case_insensitive(&mut archive, &resolved)?;
        let bytes = read_zip_entry_bytes(&mut archive, &entry_name).ok()?;
        let ext = Path::new(&entry_name)
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("jpg")
            .to_ascii_lowercase();
        let safe_ext = match ext.as_str() {
            "png" | "jpg" | "jpeg" | "webp" => ext,
            _ => "jpg".to_string(),
        };
        Some((bytes, safe_ext))
    });

    // Build href -> TOC title lookup from EPUB3 nav or EPUB2 NCX
    let mut toc_titles: HashMap<String, String> = HashMap::new();
    if let Some(href) = nav_href {
        let nav_path = resolve_zip_relative_path(&opf_entry_name, &href);
        if let Some(entry_name) = find_zip_entry_case_insensitive(&mut archive, &nav_path)
            && let Ok(nav_xml) = read_zip_entry_string(&mut archive, &entry_name)
        {
            for caps in RE_HTML_LINK.captures_iter(&nav_xml) {
                let attrs = parse_attrs(&caps[1]);
                if let Some(link) = attrs.get("href") {
                    let resolved = resolve_zip_relative_path(&entry_name, link);
                    let label = strip_html_tags(&caps[2]);
                    if !label.is_empty() {
                        toc_titles.entry(resolved.to_lowercase()).or_insert(label);
                    }
                }
            }
        }
    }
    if toc_titles.is_empty()
        && let Some(href) = ncx_href
    {
        let ncx_path = resolve_zip_relative_path(&opf_entry_name, &href);
        if let Some(entry_name) = find_zip_entry_case_insensitive(&mut archive, &ncx_path)
            && let Ok(ncx_xml) = read_zip_entry_string(&mut archive, &entry_name)
        {
            let re_nav_point =
                Regex::new(r"(?is)<navPoint\b[^>]*>.*?<text>(.*?)</text>.*?<content\b[^>]*src=['\x22]([^'\x22]+)['\x22]")
                    .ok();
            if let Some(re) = re_nav_point {
                for caps in re.captures_iter(&ncx_xml) {
                    let label = strip_html_tags(&caps[1]);
                    let resolved = resolve_zip_relative_path(&entry_name, &caps[2]);
                    if !label.is_empty() {
                        toc_titles.entry(resolved.to_lowercase()).or_insert(label);
                    }
                }
            }
        }
    }

    let mut chapters = Vec::new();
    for idref in spine_ids {
        let Some(item) = manifest.get(&idref) else {
            continue;
        };
        if item.properties.split_whitespace().any(|p| p == "nav") {
            continue;
        }
        let resolved = resolve_zip_relative_path(&opf_entry_name, &item.href);
        let Some(entry_name) = find_zip_entry_case_insensitive(&mut archive, &resolved) else {
            continue;
        };
        let Ok(html) = read_zip_entry_string(&mut archive, &entry_name) else {
            continue;
        };
        let (html_heading, paragraphs) = extract_html_paragraphs_and_heading(&html);
        if paragraphs.is_empty() {
            continue;
        }
        let total_chars: usize = paragraphs.iter().map(|p| p.chars().count()).sum();
        if total_chars == 0 {
            continue;
        }
        let title = toc_titles
            .get(&resolved.to_lowercase())
            .cloned()
            .or(html_heading)
            .unwrap_or_else(|| format!("Chapter {}", chapters.len() + 1));

        chapters.push(RawChapter { title, paragraphs });
    }

    if chapters.is_empty() {
        return Err("EPUB does not contain readable text chapters".to_string());
    }

    Ok(metadata.into_parsed(chapters, cover_bytes, "epub".to_string()))
}
