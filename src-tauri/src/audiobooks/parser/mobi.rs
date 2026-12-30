use std::io::Read;
use std::sync::LazyLock;

use encoding_rs::{WINDOWS_1250, WINDOWS_1252};
use regex::Regex;

use crate::audiobooks::models::AudiobookMetadata;

use super::xml_zip::extract_html_paragraphs_and_heading;
use super::{ParsedAudiobookDocument, RawChapter, parse_plain_text_document};

static RE_MBP_PAGEBREAK: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?is)<mbp:pagebreak\s*/?>").expect("valid mbp pagebreak regex"));

fn read_u16_be(bytes: &[u8], off: usize) -> Option<u16> {
    Some(u16::from_be_bytes(
        bytes.get(off..off + 2)?.try_into().ok()?,
    ))
}

fn read_u32_be(bytes: &[u8], off: usize) -> Option<u32> {
    Some(u32::from_be_bytes(
        bytes.get(off..off + 4)?.try_into().ok()?,
    ))
}

fn palmdoc_decompress(src: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(src.len().saturating_mul(2));
    let mut i = 0;
    while i < src.len() {
        let b = src[i];
        i += 1;
        match b {
            0x00 => out.push(0x00),
            0x01..=0x08 => {
                let count = b as usize;
                let end = (i + count).min(src.len());
                out.extend_from_slice(&src[i..end]);
                i = end;
            }
            0x09..=0x7F => out.push(b),
            0x80..=0xBF => {
                if i >= src.len() {
                    break;
                }
                let next = src[i];
                i += 1;
                let combined = ((b as usize) << 8) | (next as usize);
                let distance = (combined >> 3) & 0x07FF;
                let length = (combined & 0x07) + 3;
                if distance == 0 || distance > out.len() {
                    continue;
                }
                for _ in 0..length {
                    let idx = out.len() - distance;
                    let byte = out[idx];
                    out.push(byte);
                }
            }
            0xC0..=0xFF => {
                out.push(b' ');
                out.push(b ^ 0x80);
            }
        }
    }
    out
}

fn strip_mobi_trailing_bytes(record: &[u8], extra_flags: u16) -> &[u8] {
    let mut end = record.len();
    let mut flag_bits = extra_flags >> 1;
    while flag_bits != 0 && end > 0 {
        if (flag_bits & 1) != 0 {
            let mut size = 0usize;
            let mut shift = 0usize;
            let mut pos = end;
            while pos > 0 && shift < 28 {
                pos -= 1;
                let byte = record[pos];
                size |= ((byte & 0x7F) as usize) << shift;
                shift += 7;
                if (byte & 0x80) != 0 {
                    break;
                }
            }
            if size == 0 || size > end {
                break;
            }
            end -= size;
        }
        flag_bits >>= 1;
    }
    if (extra_flags & 1) != 0 && end > 0 {
        let trail = ((record[end - 1] & 0x03) + 1) as usize;
        if trail <= end {
            end -= trail;
        }
    }
    &record[..end]
}

fn decode_mobi_bytes(raw: &[u8], encoding_id: u32) -> String {
    match encoding_id {
        65001 => String::from_utf8_lossy(raw).into_owned(),
        1250 => WINDOWS_1250.decode(raw).0.into_owned(),
        1252 => WINDOWS_1252.decode(raw).0.into_owned(),
        _ => {
            if let Ok(s) = std::str::from_utf8(raw) {
                s.to_string()
            } else {
                WINDOWS_1252.decode(raw).0.into_owned()
            }
        }
    }
}

fn parse_exth_metadata(
    rec0: &[u8],
    mobi_header_len: u32,
    encoding_id: u32,
    meta: &mut AudiobookMetadata,
) {
    let exth_off = 16usize.saturating_add(mobi_header_len as usize);
    if rec0.get(exth_off..exth_off + 4) != Some(b"EXTH") {
        return;
    }
    let Some(record_count) = read_u32_be(rec0, exth_off + 8) else {
        return;
    };
    let mut cursor = exth_off + 12;
    for _ in 0..record_count.min(256) {
        let (Some(rec_type), Some(rec_len)) =
            (read_u32_be(rec0, cursor), read_u32_be(rec0, cursor + 4))
        else {
            break;
        };
        if rec_len < 8 || cursor + rec_len as usize > rec0.len() {
            break;
        }
        let val_bytes = &rec0[cursor + 8..cursor + rec_len as usize];
        let val = decode_mobi_bytes(val_bytes, encoding_id).trim().to_string();
        if !val.is_empty() {
            match rec_type {
                100 if meta.author.is_empty() => meta.author = val,
                101 if meta.publisher.is_empty() => meta.publisher = val,
                103 if meta.description.is_empty() => meta.description = val,
                503 => meta.title = val,
                524 if meta.language.is_empty() => meta.language = val,
                _ => {}
            }
        }
        cursor += rec_len as usize;
    }
}

pub(super) fn parse_mobi_bytes(
    bytes: &[u8],
    fallback_title: &str,
) -> Result<ParsedAudiobookDocument, String> {
    if bytes.len() < 80 {
        return Err("Invalid MOBI file (too small).".to_string());
    }
    let magic = &bytes[60..68];
    if magic != b"BOOKMOBI" && magic != b"TEXtREAd" {
        return Err("File is not a valid MOBI/PalmDOC ebook.".to_string());
    }

    let num_records = read_u16_be(bytes, 76)
        .ok_or_else(|| "Invalid MOBI record table count.".to_string())?
        as usize;
    if num_records < 2 {
        return Err("MOBI file contains no text records.".to_string());
    }

    let mut offsets = Vec::with_capacity(num_records.min(bytes.len() / 8));
    for idx in 0..num_records {
        let entry_off = 78 + idx * 8;
        let rec_off = read_u32_be(bytes, entry_off)
            .ok_or_else(|| "Truncated MOBI record offset table.".to_string())?
            as usize;
        offsets.push(rec_off);
    }

    let record_slice = |idx: usize| -> Option<&[u8]> {
        let start = *offsets.get(idx)?;
        let end = offsets.get(idx + 1).copied().unwrap_or(bytes.len());
        if start <= end && end <= bytes.len() {
            Some(&bytes[start..end])
        } else {
            None
        }
    };

    let rec0 = record_slice(0).ok_or_else(|| "Missing MOBI header record 0.".to_string())?;
    if rec0.len() < 16 {
        return Err("Truncated PalmDOC header in MOBI record 0.".to_string());
    }

    let compression = read_u16_be(rec0, 0).unwrap_or(0);
    let text_record_count = read_u16_be(rec0, 8).unwrap_or(0) as usize;
    let encryption = read_u16_be(rec0, 12).unwrap_or(0);

    if encryption != 0 {
        return Err(
            "DRM-encrypted MOBI files cannot be imported. Convert a DRM-free copy to EPUB or TXT."
                .to_string(),
        );
    }
    if compression != 1 && compression != 2 {
        return Err(format!(
            "Unsupported MOBI compression mode ({compression}). Only uncompressed and PalmDOC LZ77 MOBI files are supported; try converting to EPUB."
        ));
    }

    let mut metadata = AudiobookMetadata {
        title: fallback_title.trim().to_string(),
        ..Default::default()
    };

    let mut encoding_id = 65001u32;
    let mut extra_data_flags = 0u16;

    if rec0.get(16..20) == Some(b"MOBI") && rec0.len() >= 132 {
        let mobi_header_len = read_u32_be(rec0, 20).unwrap_or(0);
        encoding_id = read_u32_be(rec0, 28).unwrap_or(65001);
        if let (Some(name_off), Some(name_len)) = (read_u32_be(rec0, 84), read_u32_be(rec0, 88)) {
            let ns = name_off as usize;
            let ne = ns.saturating_add(name_len as usize);
            if ne <= rec0.len() && name_len > 0 {
                let decoded_title = decode_mobi_bytes(&rec0[ns..ne], encoding_id)
                    .trim()
                    .to_string();
                if !decoded_title.is_empty() {
                    metadata.title = decoded_title;
                }
            }
        }
        let exth_flags = read_u32_be(rec0, 128).unwrap_or(0);
        if (exth_flags & 0x40) != 0 {
            parse_exth_metadata(rec0, mobi_header_len, encoding_id, &mut metadata);
        }
        if mobi_header_len >= 228 && rec0.len() >= 244 {
            extra_data_flags = read_u16_be(rec0, 242).unwrap_or(0);
        }
    }

    let max_rec = text_record_count.min(num_records.saturating_sub(1));
    let mut raw_text = Vec::new();
    for idx in 1..=max_rec {
        let Some(rec) = record_slice(idx) else {
            continue;
        };
        let stripped = strip_mobi_trailing_bytes(rec, extra_data_flags);
        if compression == 1 {
            raw_text.extend_from_slice(stripped);
        } else {
            raw_text.extend_from_slice(&palmdoc_decompress(stripped));
        }
    }

    let decoded = decode_mobi_bytes(&raw_text, encoding_id);
    if decoded.trim().is_empty() {
        return Err("MOBI file contains no readable text.".to_string());
    }

    let has_html = decoded.contains("<p") || decoded.contains("<h1") || decoded.contains("<mbp:");
    if !has_html {
        let mut parsed = parse_plain_text_document(&decoded, &metadata.title, false, "mobi");
        parsed.metadata = metadata;
        return Ok(parsed);
    }

    let mut chapters = Vec::new();
    for chunk in RE_MBP_PAGEBREAK.split(&decoded) {
        let (heading, paragraphs) = extract_html_paragraphs_and_heading(chunk);
        if paragraphs.is_empty() {
            continue;
        }
        let title = heading.unwrap_or_else(|| format!("Chapter {}", chapters.len() + 1));
        chapters.push(RawChapter { title, paragraphs });
    }

    if chapters.is_empty() {
        let mut parsed = parse_plain_text_document(&decoded, &metadata.title, false, "mobi");
        parsed.metadata = metadata;
        return Ok(parsed);
    }

    Ok(ParsedAudiobookDocument {
        metadata,
        chapters,
        cover_bytes: None,
        source_format: "mobi".to_string(),
    })
}

pub(super) fn parse_mobi_reader<R: Read>(
    mut reader: R,
    fallback_title: &str,
) -> Result<ParsedAudiobookDocument, String> {
    let mut bytes = Vec::new();
    reader
        .read_to_end(&mut bytes)
        .map_err(|e| format!("Failed reading MOBI file: {e}"))?;
    parse_mobi_bytes(&bytes, fallback_title)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn build_synthetic_mobi(compression: u16, encryption: u16, body: &[u8]) -> Vec<u8> {
        let mut rec0 = vec![0u8; 256];
        rec0[0..2].copy_from_slice(&compression.to_be_bytes());
        rec0[8..10].copy_from_slice(&1u16.to_be_bytes()); // 1 text record
        rec0[12..14].copy_from_slice(&encryption.to_be_bytes());
        rec0[16..20].copy_from_slice(b"MOBI");
        rec0[20..24].copy_from_slice(&132u32.to_be_bytes()); // mobi_header_len
        rec0[28..32].copy_from_slice(&65001u32.to_be_bytes()); // UTF-8
        rec0[84..88].copy_from_slice(&200u32.to_be_bytes()); // full name offset
        rec0[88..92].copy_from_slice(&9u32.to_be_bytes()); // full name len
        rec0[128..132].copy_from_slice(&0x40u32.to_be_bytes()); // has EXTH
        rec0[200..209].copy_from_slice(b"Test Book");

        // EXTH at 16 + 132 = 148
        rec0[148..152].copy_from_slice(b"EXTH");
        rec0[152..156].copy_from_slice(&28u32.to_be_bytes());
        rec0[156..160].copy_from_slice(&1u32.to_be_bytes()); // 1 record
        rec0[160..164].copy_from_slice(&100u32.to_be_bytes()); // author
        rec0[164..168].copy_from_slice(&16u32.to_be_bytes()); // len = 8 + 8
        rec0[168..176].copy_from_slice(b"Jan Test");

        let header_size = 78 + 2 * 8;
        let rec0_off = header_size;
        let rec1_off = rec0_off + rec0.len();

        let mut buf = vec![0u8; header_size];
        buf[60..68].copy_from_slice(b"BOOKMOBI");
        buf[76..78].copy_from_slice(&2u16.to_be_bytes());
        buf[78..82].copy_from_slice(&(rec0_off as u32).to_be_bytes());
        buf[86..90].copy_from_slice(&(rec1_off as u32).to_be_bytes());
        buf.extend_from_slice(&rec0);
        buf.extend_from_slice(body);
        buf
    }

    #[test]
    fn parses_uncompressed_mobi_with_exth_metadata_and_pagebreak() {
        let html = b"<h1>Prolog</h1><p>First line.</p><mbp:pagebreak/><h1>Chapter 2</h1><p>Second line.</p>";
        let bytes = build_synthetic_mobi(1, 0, html);
        let parsed = parse_mobi_bytes(&bytes, "Fallback").unwrap();
        assert_eq!(parsed.source_format, "mobi");
        assert_eq!(parsed.metadata.title, "Test Book");
        assert_eq!(parsed.metadata.author, "Jan Test");
        assert_eq!(parsed.chapters.len(), 2);
        assert_eq!(parsed.chapters[0].title, "Prolog");
        assert_eq!(parsed.chapters[1].title, "Chapter 2");
    }

    #[test]
    fn decompresses_palmdoc_lz77_and_rejects_drm() {
        // Space-pair encoding: 0xE1 -> ' ' + 'a'; literal run: 0x03 'b' 'c' 'd'
        let compressed = [0xE1u8, 0x03, b'b', b'c', b'd'];
        assert_eq!(palmdoc_decompress(&compressed), b" abcd");

        let drm_bytes = build_synthetic_mobi(1, 2, b"<p>Secret</p>");
        let err = parse_mobi_bytes(&drm_bytes, "Locked").unwrap_err();
        assert!(err.contains("DRM"));
    }
}
