use super::normalize_inline_ws;
use super::xml_zip::from_hex;
use encoding_rs::WINDOWS_1252;
use regex::Regex;
use std::collections::HashMap;
use std::fs;
use std::io::Read;
use std::path::Path;
use std::sync::LazyLock;

pub(super) fn extract_pdf_text(path: &Path) -> Result<String, String> {
    if let Ok(text) = extract_pdf_text_via_cli(path) {
        return Ok(text);
    }
    let bytes = fs::read(path).map_err(|e| format!("Cannot read PDF file: {e}"))?;
    extract_pdf_text_pure_rust(&bytes)
}

fn extract_pdf_text_via_cli(path: &Path) -> Result<String, String> {
    let output = crate::runtime_utils::background_command("pdftotext")
        .arg("-layout")
        .arg("-enc")
        .arg("UTF-8")
        .arg(path)
        .arg("-")
        .output()
        .map_err(|_| "pdftotext unavailable".to_string())?;
    if !output.status.success() {
        return Err(format!(
            "pdftotext failed: {}",
            String::from_utf8_lossy(&output.stderr)
        ));
    }
    let text = String::from_utf8_lossy(&output.stdout).into_owned();
    if text.trim().is_empty() {
        return Err("pdftotext returned empty text".to_string());
    }
    Ok(text)
}

const MAX_PDF_DECOMPRESSED_STREAM_BYTES: u64 = 16 * 1024 * 1024;

fn find_subslice(haystack: &[u8], needle: &[u8], from: usize) -> Option<usize> {
    if needle.is_empty() || from + needle.len() > haystack.len() {
        return None;
    }
    haystack[from..]
        .windows(needle.len())
        .position(|w| w == needle)
        .map(|rel| from + rel)
}

fn decode_pdf_literal_string(bytes: &[u8], start_after_open: usize) -> (Vec<u8>, usize) {
    let mut out = Vec::new();
    let mut i = start_after_open;
    let mut depth = 1usize;

    while i < bytes.len() && depth > 0 {
        let b = bytes[i];
        if b == b'\\' && i + 1 < bytes.len() {
            i += 1;
            match bytes[i] {
                b'n' => out.push(b'\n'),
                b'r' => out.push(b'\r'),
                b't' => out.push(b'\t'),
                b'b' => out.push(0x08),
                b'f' => out.push(0x0c),
                b'\r' => {
                    if i + 1 < bytes.len() && bytes[i + 1] == b'\n' {
                        i += 1;
                    }
                }
                b'\n' => {}
                d @ b'0'..=b'7' => {
                    let mut val = (d - b'0') as u32;
                    let mut count = 1;
                    while count < 3 && i + 1 < bytes.len() && matches!(bytes[i + 1], b'0'..=b'7') {
                        i += 1;
                        val = (val << 3) + (bytes[i] - b'0') as u32;
                        count += 1;
                    }
                    out.push((val & 0xFF) as u8);
                }
                other => out.push(other),
            }
            i += 1;
            continue;
        }
        if b == b'(' {
            depth += 1;
            out.push(b);
            i += 1;
            continue;
        }
        if b == b')' {
            depth -= 1;
            if depth > 0 {
                out.push(b);
            }
            i += 1;
            continue;
        }
        out.push(b);
        i += 1;
    }

    (out, i)
}

fn decode_pdf_hex_string(bytes: &[u8], start_after_open: usize) -> (Vec<u8>, usize) {
    let mut nibbles = Vec::new();
    let mut i = start_after_open;
    while i < bytes.len() {
        let b = bytes[i];
        i += 1;
        if b == b'>' {
            break;
        }
        if let Some(n) = from_hex(b) {
            nibbles.push(n);
        }
    }
    if nibbles.len() % 2 == 1 {
        nibbles.push(0);
    }
    let mut out = Vec::with_capacity(nibbles.len() / 2);
    for pair in nibbles.as_chunks::<2>().0 {
        out.push((pair[0] << 4) | pair[1]);
    }
    (out, i)
}

fn decode_pdf_text_bytes(raw: &[u8]) -> String {
    if raw.len() >= 2 && raw[0] == 0xFE && raw[1] == 0xFF {
        let units: Vec<u16> = raw[2..]
            .as_chunks::<2>()
            .0
            .iter()
            .map(|c| u16::from_be_bytes(*c))
            .collect();
        return String::from_utf16_lossy(&units);
    }
    if let Ok(s) = std::str::from_utf8(raw) {
        return s.to_string();
    }
    let (decoded, _, _) = WINDOWS_1252.decode(raw);
    decoded.into_owned()
}

fn decode_pdf_hex_to_utf16(hex_str: &str) -> String {
    let nibbles: Vec<u8> = hex_str.bytes().filter_map(from_hex).collect();
    if nibbles.is_empty() {
        return String::new();
    }
    let mut raw = Vec::with_capacity(nibbles.len().div_ceil(2));
    for chunk in nibbles.chunks(2) {
        let hi = chunk[0];
        let lo = chunk.get(1).copied().unwrap_or(0);
        raw.push((hi << 4) | lo);
    }
    if raw.len() % 2 == 0 {
        let units: Vec<u16> = raw
            .as_chunks::<2>()
            .0
            .iter()
            .map(|c| u16::from_be_bytes(*c))
            .collect();
        String::from_utf16_lossy(&units)
    } else {
        decode_pdf_text_bytes(&raw)
    }
}

fn parse_hex_u32(hex_str: &str) -> Option<(u32, usize)> {
    let clean: Vec<u8> = hex_str.bytes().filter(|b| b.is_ascii_hexdigit()).collect();
    if clean.is_empty() || clean.len() > 8 {
        return None;
    }
    let s = std::str::from_utf8(&clean).ok()?;
    let val = u32::from_str_radix(s, 16).ok()?;
    Some((val, clean.len().div_ceil(2)))
}

fn parse_tounicode_cmap(stream_bytes: &[u8], out_map: &mut HashMap<(usize, u32), String>) {
    let Ok(text) = std::str::from_utf8(stream_bytes) else {
        return;
    };
    if !text.contains("beginbfchar") && !text.contains("beginbfrange") {
        return;
    }
    static RE_BFCHAR_BLOCK: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"(?s)beginbfchar(.*?)endbfchar").expect("bfchar block"));
    static RE_BFCHAR_PAIR: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"<([0-9A-Fa-f\s]+)>\s*<([0-9A-Fa-f\s]+)>").expect("bfchar pair")
    });
    static RE_BFRANGE_BLOCK: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"(?s)beginbfrange(.*?)endbfrange").expect("bfrange block"));
    static RE_BFRANGE_LINE: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(
            r"(?s)<([0-9A-Fa-f\s]+)>\s*<([0-9A-Fa-f\s]+)>\s*(?:<([0-9A-Fa-f\s]+)>|\[(.*?)\])",
        )
        .expect("bfrange line")
    });
    static RE_HEX_TOKEN: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"<([0-9A-Fa-f\s]+)>").expect("hex token"));

    for block in RE_BFCHAR_BLOCK.captures_iter(text) {
        for pair in RE_BFCHAR_PAIR.captures_iter(&block[1]) {
            if let Some((code, byte_len)) = parse_hex_u32(&pair[1]) {
                let mapped = decode_pdf_hex_to_utf16(&pair[2]);
                if !mapped.is_empty() {
                    out_map.insert((byte_len, code), mapped);
                }
            }
        }
    }

    for block in RE_BFRANGE_BLOCK.captures_iter(text) {
        for line in RE_BFRANGE_LINE.captures_iter(&block[1]) {
            let (Some((start, byte_len)), Some((end, _))) =
                (parse_hex_u32(&line[1]), parse_hex_u32(&line[2]))
            else {
                continue;
            };
            if end < start || end - start > 4096 {
                continue;
            }
            if let Some(dst_start_match) = line.get(3) {
                let dst_hex: Vec<u8> = dst_start_match
                    .as_str()
                    .bytes()
                    .filter(|b| b.is_ascii_hexdigit())
                    .collect();
                if dst_hex.len() == 4
                    && let Ok(dst_str) = std::str::from_utf8(&dst_hex)
                    && let Ok(dst_base) = u32::from_str_radix(dst_str, 16)
                {
                    for offset in 0..=(end - start) {
                        if let Some(ch) = char::from_u32(dst_base + offset) {
                            out_map.insert((byte_len, start + offset), ch.to_string());
                        }
                    }
                }
            } else if let Some(arr_match) = line.get(4) {
                for (offset, tok) in RE_HEX_TOKEN.captures_iter(arr_match.as_str()).enumerate() {
                    let idx = offset as u32;
                    if start + idx > end {
                        break;
                    }
                    let mapped = decode_pdf_hex_to_utf16(&tok[1]);
                    if !mapped.is_empty() {
                        out_map.insert((byte_len, start + idx), mapped);
                    }
                }
            }
        }
    }
}

fn decode_pdf_text_with_cmap(raw: &[u8], cmap: &HashMap<(usize, u32), String>) -> String {
    if raw.len() >= 2 && raw[0] == 0xFE && raw[1] == 0xFF {
        return decode_pdf_text_bytes(raw);
    }
    if cmap.is_empty() {
        return decode_pdf_text_bytes(raw);
    }
    let has_two_byte = cmap.keys().any(|(len, _)| *len == 2);
    let has_one_byte = cmap.keys().any(|(len, _)| *len == 1);
    let mut out = String::new();
    let mut i = 0usize;
    let mut matched_any = false;

    while i < raw.len() {
        if has_two_byte && i + 1 < raw.len() {
            let code = u16::from_be_bytes([raw[i], raw[i + 1]]) as u32;
            if let Some(mapped) = cmap.get(&(2, code)) {
                out.push_str(mapped);
                matched_any = true;
                i += 2;
                continue;
            }
        }
        if has_one_byte && let Some(mapped) = cmap.get(&(1, raw[i] as u32)) {
            out.push_str(mapped);
            matched_any = true;
            i += 1;
            continue;
        }
        if raw[i].is_ascii() {
            out.push(raw[i] as char);
        }
        i += 1;
    }
    if matched_any {
        out
    } else {
        decode_pdf_text_bytes(raw)
    }
}

fn find_pdf_et_outside_strings(stream: &[u8], from: usize) -> Option<usize> {
    let mut i = from;
    let mut paren_depth = 0usize;
    let mut in_hex = false;
    while i < stream.len() {
        let b = stream[i];
        if paren_depth > 0 {
            if b == b'\\' && i + 1 < stream.len() {
                i += 2;
                continue;
            }
            if b == b'(' {
                paren_depth += 1;
            } else if b == b')' {
                paren_depth -= 1;
            }
            i += 1;
            continue;
        }
        if in_hex {
            if b == b'>' {
                in_hex = false;
            }
            i += 1;
            continue;
        }
        match b {
            b'%' => {
                while i < stream.len() && stream[i] != b'\n' && stream[i] != b'\r' {
                    i += 1;
                }
            }
            b'(' => {
                paren_depth = 1;
                i += 1;
            }
            b'<' if i + 1 < stream.len() && stream[i + 1] == b'<' => {
                i += 2;
            }
            b'<' => {
                in_hex = true;
                i += 1;
            }
            b'E' if i + 1 < stream.len() && stream[i + 1] == b'T' => {
                let prev_ok = i == 0 || !stream[i - 1].is_ascii_alphanumeric();
                let next_ok = i + 2 >= stream.len() || !stream[i + 2].is_ascii_alphanumeric();
                if prev_ok && next_ok {
                    return Some(i);
                }
                i += 2;
            }
            _ => i += 1,
        }
    }
    None
}

fn extract_text_from_pdf_stream(stream: &[u8], cmap: &HashMap<(usize, u32), String>) -> String {
    let mut out = String::new();
    let mut pos = 0usize;

    while let Some(bt_rel) = find_subslice(stream, b"BT", pos) {
        // Ensure BT is a standalone operator token
        let prev_ok = bt_rel == 0 || !stream[bt_rel - 1].is_ascii_alphanumeric();
        let next_ok = bt_rel + 2 >= stream.len() || !stream[bt_rel + 2].is_ascii_alphanumeric();
        if !prev_ok || !next_ok {
            pos = bt_rel + 2;
            continue;
        }
        let Some(et_pos) = find_pdf_et_outside_strings(stream, bt_rel + 2) else {
            break;
        };
        let block = &stream[bt_rel + 2..et_pos];
        pos = et_pos + 2;

        let mut i = 0usize;
        let mut last_bytes: Option<Vec<u8>> = None;
        while i < block.len() {
            match block[i] {
                b'(' => {
                    let (decoded, next) = decode_pdf_literal_string(block, i + 1);
                    last_bytes = Some(decoded);
                    i = next;
                }
                b'<' if i + 1 < block.len() && block[i + 1] != b'<' => {
                    let (decoded, next) = decode_pdf_hex_string(block, i + 1);
                    last_bytes = Some(decoded);
                    i = next;
                }
                b'[' => {
                    // TJ array: combine strings with large negative kerning mapped to spaces
                    i += 1;
                    let mut buf = String::new();
                    while i < block.len() && block[i] != b']' {
                        match block[i] {
                            b'(' => {
                                let (decoded, next) = decode_pdf_literal_string(block, i + 1);
                                buf.push_str(&decode_pdf_text_with_cmap(&decoded, cmap));
                                i = next;
                            }
                            b'<' if i + 1 < block.len() && block[i + 1] != b'<' => {
                                let (decoded, next) = decode_pdf_hex_string(block, i + 1);
                                buf.push_str(&decode_pdf_text_with_cmap(&decoded, cmap));
                                i = next;
                            }
                            b'-' | b'0'..=b'9' => {
                                let num_start = i;
                                i += 1;
                                while i < block.len()
                                    && (block[i].is_ascii_digit() || block[i] == b'.')
                                {
                                    i += 1;
                                }
                                if let Ok(s) = std::str::from_utf8(&block[num_start..i])
                                    && let Ok(kern) = s.parse::<f32>()
                                    && kern <= -180.0
                                    && !buf.ends_with(' ')
                                {
                                    buf.push(' ');
                                }
                            }
                            _ => i += 1,
                        }
                    }
                    if i < block.len() && block[i] == b']' {
                        i += 1;
                    }
                    if !buf.trim().is_empty() {
                        out.push_str(&buf);
                        if !out.ends_with([' ', '\n']) {
                            out.push(' ');
                        }
                    }
                }
                b'T' if i + 1 < block.len() => {
                    let op = block[i + 1];
                    if op == b'j' {
                        if let Some(raw) = last_bytes.take() {
                            let s = decode_pdf_text_with_cmap(&raw, cmap);
                            if !s.is_empty() {
                                out.push_str(&s);
                            }
                        }
                        i += 2;
                    } else if matches!(op, b'd' | b'D' | b'*') {
                        if !out.is_empty() && !out.ends_with('\n') {
                            out.push('\n');
                        }
                        i += 2;
                    } else {
                        i += 1;
                    }
                }
                b'\'' | b'"' => {
                    if let Some(raw) = last_bytes.take() {
                        if !out.is_empty() && !out.ends_with('\n') {
                            out.push('\n');
                        }
                        out.push_str(&decode_pdf_text_with_cmap(&raw, cmap));
                    }
                    i += 1;
                }
                _ => i += 1,
            }
        }
        if !out.is_empty() && !out.ends_with('\n') {
            out.push('\n');
        }
    }

    out
}

fn inflate_pdf_stream(data: &[u8]) -> Option<Vec<u8>> {
    let mut zlib_out = Vec::new();
    let mut zlib = flate2::read::ZlibDecoder::new(data).take(MAX_PDF_DECOMPRESSED_STREAM_BYTES);
    if zlib.read_to_end(&mut zlib_out).is_ok() && !zlib_out.is_empty() {
        return Some(zlib_out);
    }
    let mut raw_out = Vec::new();
    let mut raw = flate2::read::DeflateDecoder::new(data).take(MAX_PDF_DECOMPRESSED_STREAM_BYTES);
    if raw.read_to_end(&mut raw_out).is_ok() && !raw_out.is_empty() {
        return Some(raw_out);
    }
    None
}

pub(crate) fn extract_pdf_text_pure_rust(bytes: &[u8]) -> Result<String, String> {
    if !bytes.starts_with(b"%PDF") {
        return Err("File is not a valid PDF document.".to_string());
    }

    let mut decoded_streams: Vec<Vec<u8>> = Vec::new();
    let mut cmap: HashMap<(usize, u32), String> = HashMap::new();
    let mut cursor = 0usize;

    while let Some(stream_kw) = find_subslice(bytes, b"stream", cursor) {
        if stream_kw > 0
            && (bytes[stream_kw - 1].is_ascii_alphanumeric() || bytes[stream_kw - 1] == b'/')
        {
            cursor = stream_kw + 6;
            continue;
        }
        let dict_window_start = stream_kw.saturating_sub(512);
        let raw_window = &bytes[dict_window_start..stream_kw];
        let dict_start = find_subslice(raw_window, b"<<", 0)
            .and_then(|_| raw_window.windows(2).rposition(|w| w == b"<<"))
            .unwrap_or(0);
        let dict_slice = &raw_window[dict_start..];
        let dict_text = String::from_utf8_lossy(dict_slice);

        // Must be followed by CRLF or LF (PDF spec)
        let data_start = if stream_kw + 8 <= bytes.len()
            && bytes[stream_kw + 6] == b'\r'
            && bytes[stream_kw + 7] == b'\n'
        {
            stream_kw + 8
        } else if stream_kw + 7 <= bytes.len() && bytes[stream_kw + 6] == b'\n' {
            stream_kw + 7
        } else {
            cursor = stream_kw + 6;
            continue;
        };

        let Some(end_kw) = find_subslice(bytes, b"endstream", data_start) else {
            break;
        };
        let mut data_end = end_kw;
        while data_end > data_start && matches!(bytes[data_end - 1], b'\r' | b'\n') {
            data_end -= 1;
        }
        cursor = end_kw + 9;

        if dict_text.contains("/Subtype /Image") || dict_text.contains("/Subtype/Image") {
            continue;
        }
        let raw_stream = &bytes[data_start..data_end];
        let decoded = if dict_text.contains("/FlateDecode") {
            inflate_pdf_stream(raw_stream)
        } else if !dict_text.contains("/Filter") {
            Some(raw_stream.to_vec())
        } else {
            None
        };

        if let Some(content) = decoded {
            parse_tounicode_cmap(&content, &mut cmap);
            decoded_streams.push(content);
        }
    }

    let mut extracted = String::new();
    for content in &decoded_streams {
        let chunk = extract_text_from_pdf_stream(content, &cmap);
        if !chunk.trim().is_empty() {
            if !extracted.is_empty() && !extracted.ends_with('\n') {
                extracted.push('\n');
            }
            extracted.push_str(&chunk);
        }
    }

    let cleaned_lines: Vec<String> = extracted
        .lines()
        .map(normalize_inline_ws)
        .filter(|line| !line.is_empty())
        .collect();
    let result = cleaned_lines.join("\n\n");
    let has_alnum = result.chars().any(char::is_alphanumeric);
    if !has_alnum {
        return Err(
            "PDF contains no extractable text (it may be a scanned image PDF or use unsupported font encoding). Install 'pdftotext' (Poppler), run OCR, or convert to EPUB/TXT."
                .to_string(),
        );
    }
    Ok(result)
}

/// Renders scanned PDF pages to temporary PNG files using Poppler `pdftoppm` for OCR fallback.
pub(crate) fn render_pdf_pages_for_ocr(
    path: &Path,
    temp_dir: &Path,
    max_pages: usize,
) -> Result<Vec<std::path::PathBuf>, String> {
    let prefix = temp_dir.join("page");
    let output = crate::runtime_utils::background_command("pdftoppm")
        .arg("-png")
        .arg("-r")
        .arg("200")
        .arg("-l")
        .arg(max_pages.max(1).to_string())
        .arg(path)
        .arg(&prefix)
        .output()
        .map_err(|_| {
            "Scanned PDF OCR fallback requires 'pdftoppm' (Poppler) installed on PATH.".to_string()
        })?;
    if !output.status.success() {
        return Err(format!(
            "pdftoppm failed: {}",
            String::from_utf8_lossy(&output.stderr)
        ));
    }
    let mut pages: Vec<std::path::PathBuf> = fs::read_dir(temp_dir)
        .map_err(|e| format!("Cannot read rendered PDF pages dir: {e}"))?
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            p.is_file()
                && p.extension()
                    .and_then(|ext| ext.to_str())
                    .is_some_and(|ext| ext.eq_ignore_ascii_case("png"))
        })
        .collect();
    pages.sort_by_key(|p| parse_trailing_page_number(p));
    if pages.is_empty() {
        return Err("pdftoppm produced no page images for OCR.".to_string());
    }
    Ok(pages)
}

fn parse_trailing_page_number(path: &Path) -> (usize, String) {
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or_default();
    let num = stem
        .rsplit('-')
        .next()
        .and_then(|part| part.parse::<usize>().ok())
        .unwrap_or(usize::MAX);
    (num, stem.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sorts_pdftoppm_pages_numerically() {
        let mut pages = vec![
            std::path::PathBuf::from("page-10.png"),
            std::path::PathBuf::from("page-2.png"),
            std::path::PathBuf::from("page-1.png"),
        ];
        pages.sort_by_key(|p| parse_trailing_page_number(p));
        assert_eq!(
            pages,
            vec![
                std::path::PathBuf::from("page-1.png"),
                std::path::PathBuf::from("page-2.png"),
                std::path::PathBuf::from("page-10.png"),
            ]
        );
    }

    #[test]
    fn extract_pdf_preserves_et_inside_literal_strings() {
        let pdf = b"%PDF-1.4\n1 0 obj\n<< /Length 74 >>\nstream\nBT /F1 12 Tf (GET) Tj ( Hello) Tj (BET\\)ET) Tj ( Final Line) Tj ET\nendstream\nendobj\n%%EOF";
        let text = extract_pdf_text_pure_rust(pdf).expect("valid minimal PDF");
        assert!(text.contains("GET"), "missing GET: {text:?}");
        assert!(text.contains("Hello"), "missing Hello: {text:?}");
        assert!(text.contains("BET)ET"), "missing BET)ET: {text:?}");
        assert!(text.contains("Final Line"), "missing Final Line: {text:?}");
    }

    #[test]
    fn extract_pdf_ignores_bitstream_and_endstream_false_matches() {
        let pdf = b"%PDF-1.4\n/Bitstream\n1 0 obj\n<< /Length 36 >>\nstream\nBT /F1 12 Tf (downstream text) Tj ET\nendstream\nendobj\n%%EOF";
        let text = extract_pdf_text_pure_rust(pdf).expect("valid PDF with /Bitstream");
        assert!(
            text.contains("downstream text"),
            "unexpected text: {text:?}"
        );
    }
}
