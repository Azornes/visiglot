use std::collections::HashMap;
use std::io::Read;
use std::sync::LazyLock;

use base64::{Engine as _, engine::general_purpose};
use regex::Regex;

use crate::audiobooks::models::AudiobookMetadata;

use super::xml_zip::{decode_xml_entities, parse_attrs, strip_html_tags};
use super::{
    CoverAsset, ParsedAudiobookDocument, RawChapter, decode_text_bytes, normalize_inline_ws,
};

static RE_FB2_TITLE_INFO: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?is)<title-info\b[^>]*>(.*?)</title-info>").expect("fb2 ti"));
static RE_FB2_BOOK_TITLE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?is)<book-title\b[^>]*>(.*?)</book-title>").expect("fb2 bt"));
static RE_FB2_AUTHOR: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?is)<author\b[^>]*>(.*?)</author>").expect("fb2 author"));
static RE_FB2_AUTHOR_PART: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?is)<(first-name|middle-name|last-name|nickname)\b[^>]*>(.*?)</(?:first-name|middle-name|last-name|nickname)>")
        .expect("fb2 author part")
});
static RE_FB2_LANG: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?is)<lang\b[^>]*>(.*?)</lang>").expect("fb2 lang"));
static RE_FB2_ANNOTATION: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?is)<annotation\b[^>]*>(.*?)</annotation>").expect("fb2 ann"));
static RE_FB2_COVER_IMG: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?is)<coverpage\b[^>]*>.*?<image\b([^>]*)").expect("fb2 cover"));
static RE_FB2_BODY: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?is)<body\b[^>]*>(.*?)</body>").expect("fb2 body"));
static RE_FB2_SECTION: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?is)<section\b[^>]*>(.*?)</section>").expect("fb2 section"));
static RE_FB2_TITLE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?is)<title\b[^>]*>(.*?)</title>").expect("fb2 title"));
static RE_FB2_P: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?is)<(?:p|v|subtitle)\b[^>]*>(.*?)</(?:p|v|subtitle)>").expect("fb2 p")
});
static RE_FB2_BINARY: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?is)<binary\b([^>]*)>(.*?)</binary>").expect("fb2 bin"));

pub(super) fn parse_fb2_reader<R: Read>(
    mut reader: R,
    fallback_title: &str,
) -> Result<ParsedAudiobookDocument, String> {
    let mut bytes = Vec::new();
    reader
        .read_to_end(&mut bytes)
        .map_err(|e| format!("Failed reading FB2 file: {e}"))?;
    let xml = decode_text_bytes(&bytes);
    parse_fb2_xml(&xml, fallback_title)
}

pub(super) fn parse_fb2_xml(
    xml: &str,
    fallback_title: &str,
) -> Result<ParsedAudiobookDocument, String> {
    let mut metadata = AudiobookMetadata {
        title: fallback_title.trim().to_string(),
        ..Default::default()
    };

    let mut cover_ref: Option<String> = None;

    if let Some(ti_caps) = RE_FB2_TITLE_INFO.captures(xml) {
        let ti = &ti_caps[1];
        if let Some(bt) = RE_FB2_BOOK_TITLE.captures(ti) {
            let t = strip_html_tags(&bt[1]);
            if !t.is_empty() {
                metadata.title = t;
            }
        }
        if let Some(auth) = RE_FB2_AUTHOR.captures(ti) {
            let parts: Vec<String> = RE_FB2_AUTHOR_PART
                .captures_iter(&auth[1])
                .map(|c| strip_html_tags(&c[2]))
                .filter(|s| !s.is_empty())
                .collect();
            if !parts.is_empty() {
                metadata.author = parts.join(" ");
            }
        }
        if let Some(lang) = RE_FB2_LANG.captures(ti) {
            let l = strip_html_tags(&lang[1]);
            if !l.is_empty() {
                metadata.language = l;
            }
        }
        if let Some(ann) = RE_FB2_ANNOTATION.captures(ti) {
            let d = strip_html_tags(&ann[1]);
            if !d.is_empty() {
                metadata.description = d;
            }
        }
        if let Some(cov) = RE_FB2_COVER_IMG.captures(ti) {
            let attrs = parse_attrs(&cov[1]);
            for (k, v) in attrs {
                if k.ends_with("href") {
                    cover_ref = Some(v.trim_start_matches('#').to_string());
                    break;
                }
            }
        }
    }

    let mut cover_bytes: Option<CoverAsset> = None;
    if let Some(target_id) = cover_ref {
        let mut binaries: HashMap<String, (String, String)> = HashMap::new();
        for caps in RE_FB2_BINARY.captures_iter(xml) {
            let attrs = parse_attrs(&caps[1]);
            if let Some(id) = attrs.get("id") {
                let ct = attrs
                    .get("content-type")
                    .cloned()
                    .unwrap_or_else(|| "image/jpeg".to_string());
                binaries.insert(id.clone(), (ct, caps[2].to_string()));
            }
        }
        if let Some((ct, raw_b64)) = binaries.get(&target_id) {
            let clean_b64: String = raw_b64.chars().filter(|c| !c.is_whitespace()).collect();
            if let Ok(decoded) = general_purpose::STANDARD.decode(&clean_b64) {
                let ext = if ct.contains("png") {
                    "png"
                } else if ct.contains("webp") {
                    "webp"
                } else {
                    "jpg"
                };
                cover_bytes = Some((decoded, ext.to_string()));
            }
        }
    }

    let mut chapters: Vec<RawChapter> = Vec::new();
    let body_xml = RE_FB2_BODY
        .captures(xml)
        .map(|c| c[1].to_string())
        .unwrap_or_else(|| xml.to_string());

    for sec_caps in RE_FB2_SECTION.captures_iter(&body_xml) {
        let sec = &sec_caps[1];
        let title = RE_FB2_TITLE
            .captures(sec)
            .map(|c| normalize_inline_ws(&decode_xml_entities(&strip_html_tags(&c[1]))))
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| format!("Chapter {}", chapters.len() + 1));

        let body_no_title = RE_FB2_TITLE.replace(sec, "");
        let paragraphs: Vec<String> = RE_FB2_P
            .captures_iter(&body_no_title)
            .map(|c| normalize_inline_ws(&decode_xml_entities(&strip_html_tags(&c[1]))))
            .filter(|s| !s.is_empty())
            .collect();

        if !paragraphs.is_empty() {
            chapters.push(RawChapter { title, paragraphs });
        }
    }

    if chapters.is_empty() {
        let paragraphs: Vec<String> = RE_FB2_P
            .captures_iter(&body_xml)
            .map(|c| normalize_inline_ws(&decode_xml_entities(&strip_html_tags(&c[1]))))
            .filter(|s| !s.is_empty())
            .collect();
        if !paragraphs.is_empty() {
            chapters.push(RawChapter {
                title: fallback_title.trim().to_string(),
                paragraphs,
            });
        }
    }

    if chapters.is_empty() {
        return Err("FB2 does not contain readable text chapters".to_string());
    }

    Ok(metadata.into_parsed(chapters, cover_bytes, "fb2".to_string()))
}
