use super::{decode_text_bytes, normalize_inline_ws};
use regex::Regex;
use std::collections::HashMap;
use std::io::{Read, Seek};
use std::path::{Component, Path, PathBuf};
use std::sync::LazyLock;
use zip::ZipArchive;

pub(super) const MAX_ZIP_ENTRY_BYTES: u64 = 25 * 1024 * 1024;

pub(super) static RE_COMMENT: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?s)<!--.*?-->").expect("valid comment regex"));

pub(super) static RE_DROP_BLOCK: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?is)<(script|style|head|rt|rp|svg|math)[^>]*>.*?</(script|style|head|rt|rp|svg|math)>",
    )
    .expect("valid drop block regex")
});

pub(super) static RE_HTML_TAG: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?s)<[^>]+>").expect("valid tag regex"));

pub(super) static RE_MULTI_WS: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"[ \t\r\f\v]+").expect("valid ws regex"));

pub(super) static RE_ATTR_DQ: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"([a-zA-Z_:][\w:.-]*)\s*=\s*"([^"]*)""#).expect("valid attr dq regex")
});

pub(super) static RE_ATTR_SQ: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"([a-zA-Z_:][\w:.-]*)\s*=\s*'([^']*)'").expect("valid attr sq regex")
});

pub(super) static RE_HTML_LINK: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?is)<a\b([^>]*)>(.*?)</a>").expect("valid html link regex"));

pub(super) static RE_HTML_BLOCK_BOUNDARY: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?is)<(/?)(h[1-6]|p|div|li|blockquote|pre)(?:\s[^>]*)?>")
        .expect("valid html block boundary regex")
});

pub(super) static RE_DOCX_PARA: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?is)<w:p(?:\s[^>]*)?>(.*?)</w:p>").expect("valid docx p regex"));

pub(super) static RE_DOCX_STYLE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(?is)<w:pStyle\b[^>]*w:val="([^"]+)""#).expect("valid docx style regex")
});

pub(super) static RE_DOCX_TEXT_TOKEN: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?is)<w:t(?:\s[^>]*)?>(.*?)</w:t>|<w:tab\s*/>|<w:br(?:\s[^>]*)?/>")
        .expect("valid docx text regex")
});

pub(super) static RE_SELF_CLOSING_TAG: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?is)<([a-zA-Z_:][\w:.-]*)\b([^>]*)/?>").expect("valid tag open regex")
});

pub(super) static RE_OPF_DC: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?is)<dc:(title|creator|language|publisher|description|date)(?:\s[^>]*)?>(.*?)</dc:(?:title|creator|language|publisher|description|date)>")
        .expect("valid dc regex")
});

pub(super) fn read_zip_entry_bytes_limited<R: Read + Seek>(
    archive: &mut ZipArchive<R>,
    name: &str,
    max_bytes: u64,
) -> Result<Vec<u8>, String> {
    let entry = archive
        .by_name(name)
        .map_err(|e| format!("Missing archive entry '{name}': {e}"))?;
    if entry.size() > max_bytes {
        return Err(format!("Archive entry '{name}' exceeds size limit"));
    }
    let mut buf = Vec::new();
    entry
        .take(max_bytes.saturating_add(1))
        .read_to_end(&mut buf)
        .map_err(|e| format!("Failed reading archive entry '{name}': {e}"))?;
    if buf.len() as u64 > max_bytes {
        return Err(format!("Archive entry '{name}' exceeds size limit"));
    }
    Ok(buf)
}

pub(super) fn read_zip_entry_bytes<R: Read + Seek>(
    archive: &mut ZipArchive<R>,
    name: &str,
) -> Result<Vec<u8>, String> {
    read_zip_entry_bytes_limited(archive, name, MAX_ZIP_ENTRY_BYTES)
}

pub(super) fn read_zip_entry_string<R: Read + Seek>(
    archive: &mut ZipArchive<R>,
    name: &str,
) -> Result<String, String> {
    let bytes = read_zip_entry_bytes(archive, name)?;
    Ok(decode_text_bytes(&bytes))
}

pub(super) fn find_zip_entry_case_insensitive<R: Read + Seek>(
    archive: &mut ZipArchive<R>,
    target: &str,
) -> Option<String> {
    let target_norm = target
        .replace('\\', "/")
        .trim_start_matches('/')
        .to_lowercase();
    for i in 0..archive.len() {
        if let Ok(file) = archive.by_index(i)
            && let Ok(raw_name) = file.name()
        {
            let name = raw_name.replace('\\', "/");
            if name.to_lowercase() == target_norm {
                return Some(raw_name.into_owned());
            }
        }
    }
    None
}

pub(super) fn parse_attrs(raw_attrs: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for caps in RE_ATTR_DQ.captures_iter(raw_attrs) {
        map.insert(caps[1].to_ascii_lowercase(), decode_xml_entities(&caps[2]));
    }
    for caps in RE_ATTR_SQ.captures_iter(raw_attrs) {
        map.entry(caps[1].to_ascii_lowercase())
            .or_insert_with(|| decode_xml_entities(&caps[2]));
    }
    map
}

pub(super) fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && i + 2 < bytes.len()
            && let (Some(h), Some(l)) = (from_hex(bytes[i + 1]), from_hex(bytes[i + 2]))
        {
            out.push((h << 4) | l);
            i += 3;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

pub(super) fn from_hex(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(10 + b - b'a'),
        b'A'..=b'F' => Some(10 + b - b'A'),
        _ => None,
    }
}

pub(super) fn resolve_zip_relative_path(base_file: &str, href: &str) -> String {
    let without_frag = href.split('#').next().unwrap_or(href);
    let without_query = without_frag.split('?').next().unwrap_or(without_frag);
    let decoded = percent_decode(without_query);
    if decoded.starts_with('/') {
        return decoded.trim_start_matches('/').to_string();
    }
    let base_dir = Path::new(base_file)
        .parent()
        .unwrap_or_else(|| Path::new(""));
    let mut normalized = PathBuf::new();
    for comp in base_dir.join(decoded).components() {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => {
                normalized.pop();
            }
            Component::Normal(seg) => normalized.push(seg),
            _ => {}
        }
    }
    normalized.to_string_lossy().replace('\\', "/")
}

pub(super) fn decode_xml_entities(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(amp_idx) = rest.find('&') {
        out.push_str(&rest[..amp_idx]);
        let after = &rest[amp_idx + 1..];
        if let Some(semi_idx) = after.find(';')
            && semi_idx <= 12
        {
            let entity = &after[..semi_idx];
            let replacement = match entity {
                "amp" => Some("&".to_string()),
                "lt" => Some("<".to_string()),
                "gt" => Some(">".to_string()),
                "quot" => Some("\"".to_string()),
                "apos" => Some("'".to_string()),
                "nbsp" => Some(" ".to_string()),
                "mdash" => Some("—".to_string()),
                "ndash" => Some("–".to_string()),
                "hellip" => Some("…".to_string()),
                "lsquo" => Some("‘".to_string()),
                "rsquo" => Some("’".to_string()),
                "ldquo" => Some("“".to_string()),
                "rdquo" => Some("”".to_string()),
                "laquo" => Some("«".to_string()),
                "raquo" => Some("»".to_string()),
                "bdquo" => Some("„".to_string()),
                _ if entity.starts_with("#x") || entity.starts_with("#X") => {
                    u32::from_str_radix(&entity[2..], 16)
                        .ok()
                        .and_then(char::from_u32)
                        .map(|c| c.to_string())
                }
                _ if entity.starts_with('#') => entity[1..]
                    .parse::<u32>()
                    .ok()
                    .and_then(char::from_u32)
                    .map(|c| c.to_string()),
                _ => None,
            };
            if let Some(decoded) = replacement {
                out.push_str(&decoded);
                rest = &after[semi_idx + 1..];
                continue;
            }
        }
        out.push('&');
        rest = after;
    }
    out.push_str(rest);
    out
}

pub(super) fn strip_html_tags(input: &str) -> String {
    let no_comments = RE_COMMENT.replace_all(input, "");
    let no_blocks = RE_DROP_BLOCK.replace_all(&no_comments, "");
    let replaced = no_blocks
        .replace("<br/>", " ")
        .replace("<br />", " ")
        .replace("<br>", " ");
    let no_tags = RE_HTML_TAG.replace_all(&replaced, "");
    normalize_inline_ws(&decode_xml_entities(&no_tags))
}

pub(super) fn extract_html_paragraphs_and_heading(html: &str) -> (Option<String>, Vec<String>) {
    let no_comments = RE_COMMENT.replace_all(html, "");
    let cleaned = RE_DROP_BLOCK.replace_all(&no_comments, "");
    let mut heading: Option<String> = None;
    let mut paragraphs = Vec::new();
    // Walk matching open/close block tags so wrapper <div> elements never steal
    // child closing tags like </h1> or </p> and drop headings.
    let mut stack: Vec<(String, usize, bool)> = Vec::new(); // (tag, content_start, has_child_block)

    for caps in RE_HTML_BLOCK_BOUNDARY.captures_iter(&cleaned) {
        let Some(full_match) = caps.get(0) else {
            continue;
        };
        let is_close = !caps[1].is_empty();
        let tag = caps[2].to_ascii_lowercase();
        let is_self_closing = !is_close && full_match.as_str().trim_end().ends_with("/>");
        if is_self_closing {
            continue;
        }
        if !is_close {
            if let Some(parent) = stack.last_mut() {
                parent.2 = true;
            }
            stack.push((tag, full_match.end(), false));
        } else if let Some(pos) = stack.iter().rposition(|(open_tag, _, _)| *open_tag == tag) {
            let (_, content_start, has_child_block) = stack.remove(pos);
            stack.truncate(pos);
            if tag == "div" && has_child_block {
                continue;
            }
            let inner = &cleaned[content_start..full_match.start()];
            let text = strip_html_tags(inner);
            if text.is_empty() {
                continue;
            }
            if tag.starts_with('h') && heading.is_none() && text.chars().count() <= 140 {
                heading = Some(text.clone());
            }
            paragraphs.push(text);
        }
    }

    if paragraphs.is_empty() {
        let fallback = strip_html_tags(&cleaned);
        if !fallback.is_empty() {
            paragraphs.push(fallback);
        }
    }

    (heading, paragraphs)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Cursor, Write};
    use zip::write::SimpleFileOptions;

    #[test]
    fn read_zip_entry_bytes_limited_rejects_oversized_entry() {
        let mut cursor = Cursor::new(Vec::<u8>::new());
        {
            let mut writer = zip::ZipWriter::new(&mut cursor);
            writer
                .start_file("big.txt", SimpleFileOptions::default())
                .unwrap();
            writer.write_all(&[b'A'; 64]).unwrap();
            writer.finish().unwrap();
        }
        cursor.set_position(0);
        let mut archive = ZipArchive::new(cursor).unwrap();
        let err = read_zip_entry_bytes_limited(&mut archive, "big.txt", 32).unwrap_err();
        assert!(err.contains("exceeds size limit"), "unexpected err: {err}");
        let ok = read_zip_entry_bytes_limited(&mut archive, "big.txt", 64).unwrap();
        assert_eq!(ok.len(), 64);
    }

    #[test]
    fn extract_html_preserves_heading_inside_wrapper_div() {
        let html = r#"<div class="chapter"><h1>Rozdział 1: Początek</h1><p>Pierwszy akapit.</p><p>Drugi akapit.</p></div>"#;
        let (heading, paras) = extract_html_paragraphs_and_heading(html);
        assert_eq!(heading.as_deref(), Some("Rozdział 1: Początek"));
        assert_eq!(
            paras,
            vec!["Rozdział 1: Początek", "Pierwszy akapit.", "Drugi akapit."]
        );
    }

    #[test]
    fn extract_html_keeps_leaf_div_text_without_duplicates() {
        let html = r#"<div class="outer"><div class="inner"><p>Deep paragraph</p></div></div><div class="leaf">Standalone note</div>"#;
        let (heading, paras) = extract_html_paragraphs_and_heading(html);
        assert_eq!(heading, None);
        assert_eq!(paras, vec!["Deep paragraph", "Standalone note"]);
    }
}
