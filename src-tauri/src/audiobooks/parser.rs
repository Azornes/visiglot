use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{Read, Seek};
use std::path::{Component, Path, PathBuf};
use std::sync::LazyLock;

use chrono::Utc;
use encoding_rs::{WINDOWS_1250, WINDOWS_1252};
use regex::Regex;
use uuid::Uuid;
use zip::ZipArchive;

use super::models::{
    AudiobookChapter, AudiobookImportOptions, AudiobookMetadata, AudiobookProject,
    AudiobookSegment, AUDIOBOOK_SCHEMA_VERSION, DEFAULT_CHAPTER_PAUSE_MS,
    DEFAULT_MAX_SEGMENT_CHARS, DEFAULT_SEGMENT_PAUSE_MS,
};

const MIN_SEGMENT_CHARS: usize = 120;
const MAX_SEGMENT_CHARS: usize = 2500;
const MAX_DOCUMENT_BYTES: u64 = 150 * 1024 * 1024;
const MAX_ZIP_ENTRY_BYTES: u64 = 25 * 1024 * 1024;

static RE_CHAPTER_HEADING: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(concat!(
        r"(?i)^(?:",
        r"(?:rozdzia[łl]|cz[ęe][śs][ćc]|ksi[ęe]ga|tom|akt|epizod|rozdz\.?)\s+(?:\d+|[IVXLCDM]+)\b[^\n]*",
        r"|(?:chapter|part|book|volume|section|act|kapitel|teil|abschnitt|chapitre)\s+(?:\d+|[IVXLCDM]+)\b[^\n]*",
        r"|(?:prolog(?:ue)?|epilog(?:ue)?|wst[ęe]p|przedmowa|pos[łl]owie|zako[ńn]czenie|spis\s+tre[śs]ci|intro(?:duction)?|conclusion|afterword|foreword|preface|einleitung|vorwort|nachwort)\s*[:.\-—–]?\s*$",
        r"|(?:prolog(?:ue)?|epilog(?:ue)?|wst[ęe]p|przedmowa|pos[łl]owie|zako[ńn]czenie|introduction|conclusion|afterword|foreword|preface)\s*[:\-—–]\s+.+$",
        r"|(?:[IVXLCDM]{1,6})\s*$",
        r")"
    ))
    .expect("valid chapter regex")
});

static RE_MD_HEADING: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^#{1,3}\s+(.+?)\s*#*$").expect("valid md heading regex"));

static RE_COMMENT: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?s)<!--.*?-->").expect("valid comment regex"));

static RE_DROP_BLOCK: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?is)<(script|style|head|rt|rp|svg|math)[^>]*>.*?</(script|style|head|rt|rp|svg|math)>")
        .expect("valid drop block regex")
});

static RE_HTML_TAG: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?s)<[^>]+>").expect("valid tag regex"));

static RE_MULTI_WS: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"[ \t\r\f\v]+").expect("valid ws regex"));

static RE_ATTR_DQ: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"([a-zA-Z_:][\w:.-]*)\s*=\s*"([^"]*)""#).expect("valid attr dq regex"));

static RE_ATTR_SQ: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"([a-zA-Z_:][\w:.-]*)\s*=\s*'([^']*)'").expect("valid attr sq regex"));

static RE_HTML_LINK: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?is)<a\b([^>]*)>(.*?)</a>").expect("valid html link regex"));

static RE_HTML_BLOCK_TOKEN: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?is)<(h[1-6]|p|div|li|blockquote|pre)[^>]*>(.*?)</(h[1-6]|p|div|li|blockquote|pre)>")
        .expect("valid html block regex")
});

static RE_DOCX_PARA: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?is)<w:p(?:\s[^>]*)?>(.*?)</w:p>").expect("valid docx p regex"));

static RE_DOCX_STYLE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"(?is)<w:pStyle\b[^>]*w:val="([^"]+)""#).expect("valid docx style regex"));

static RE_DOCX_TEXT_TOKEN: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?is)<w:t(?:\s[^>]*)?>(.*?)</w:t>|<w:tab\s*/>|<w:br(?:\s[^>]*)?/>")
        .expect("valid docx text regex")
});

static RE_SELF_CLOSING_TAG: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?is)<([a-zA-Z_:][\w:.-]*)\b([^>]*)/?>").expect("valid tag open regex")
});

static RE_OPF_DC: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?is)<dc:(title|creator|language|publisher|description|date)(?:\s[^>]*)?>(.*?)</dc:(?:title|creator|language|publisher|description|date)>")
        .expect("valid dc regex")
});

#[derive(Debug, Clone)]
pub(crate) struct RawChapter {
    pub title: String,
    pub paragraphs: Vec<String>,
}

pub(crate) type CoverAsset = (Vec<u8>, String);

#[derive(Debug, Clone)]
pub(crate) struct ParsedAudiobookDocument {
    pub metadata: AudiobookMetadata,
    pub chapters: Vec<RawChapter>,
    pub cover_bytes: Option<CoverAsset>,
    pub source_format: String,
}

fn clamp_max_segment_chars(value: Option<usize>) -> usize {
    value
        .unwrap_or(DEFAULT_MAX_SEGMENT_CHARS)
        .clamp(MIN_SEGMENT_CHARS, MAX_SEGMENT_CHARS)
}

fn make_id(prefix: &str) -> String {
    format!("{prefix}-{}", Uuid::new_v4().simple())
}

fn build_project_from_parsed(
    parsed: ParsedAudiobookDocument,
    source_file: Option<String>,
    options: &AudiobookImportOptions,
) -> AudiobookProject {
    let max_chars = clamp_max_segment_chars(options.max_segment_chars);
    let default_pause = options.default_pause_ms.unwrap_or(DEFAULT_SEGMENT_PAUSE_MS);
    let chapter_pause = options.chapter_pause_ms.unwrap_or(DEFAULT_CHAPTER_PAUSE_MS);

    let mut metadata = parsed.metadata;
    if let Some(t) = options.title_override.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        metadata.title = t.to_string();
    }
    if metadata.title.trim().is_empty() {
        metadata.title = source_file
            .as_deref()
            .and_then(|p| Path::new(p).file_stem().and_then(|s| s.to_str()))
            .filter(|s| !s.trim().is_empty())
            .unwrap_or("Untitled Audiobook")
            .to_string();
    }
    if let Some(a) = options.author_override.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        metadata.author = a.to_string();
    }
    if let Some(l) = options.language_override.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        metadata.language = l.to_string();
    }

    let mut chapters = Vec::new();
    for raw_ch in parsed.chapters {
        let chunks = segment_paragraphs(&raw_ch.paragraphs, max_chars);
        if chunks.is_empty() {
            continue;
        }
        let segments: Vec<AudiobookSegment> = chunks
            .into_iter()
            .enumerate()
            .map(|(idx, text)| AudiobookSegment {
                id: make_id("seg"),
                index: idx,
                text,
                spoken_text_override: None,
                speaker: None,
                voice_profile_id: None,
                voice_name: None,
                reference_audio_path: None,
                reference_text: None,
                style_prompt: None,
                pause_after_ms: default_pause,
                audio_file: None,
                audio_duration: None,
                audio_quality: None,
                audio_quality_issues: Vec::new(),
                audio_peak_db: None,
                audio_mean_db: None,
                audio_silence_ratio: None,
                audio_lufs: None,
                audio_true_peak_db: None,
                status: "pending".to_string(),
                error: None,
                generation_fingerprint: None,
                takes: Vec::new(),
            })
            .collect();

        let title = if raw_ch.title.trim().is_empty() {
            format!("Chapter {}", chapters.len() + 1)
        } else {
            raw_ch.title.trim().to_string()
        };

        chapters.push(AudiobookChapter {
            id: make_id("ch"),
            title,
            included: true,
            pause_after_ms: chapter_pause,
            voice_profile_id: None,
            segments,
        });
    }

    if chapters.is_empty() {
        chapters.push(AudiobookChapter {
            id: make_id("ch"),
            title: "Chapter 1".to_string(),
            included: true,
            pause_after_ms: chapter_pause,
            voice_profile_id: None,
            segments: Vec::new(),
        });
    }

    let now = Utc::now().to_rfc3339();
    AudiobookProject {
        schema_version: AUDIOBOOK_SCHEMA_VERSION,
        id: make_id("book"),
        source_file,
        source_format: parsed.source_format,
        created_at: now.clone(),
        updated_at: now,
        metadata,
        default_pause_ms: default_pause,
        chapter_pause_ms: chapter_pause,
        max_segment_chars: max_chars,
        normalize_polish_text: true,
        clean_text_for_speech: true,
        trim_audio_silence: false,
        remote_concurrency: 1,
        default_voice_profile_id: None,
        export_prefs: None,
        chapters,
    }
}

pub(crate) fn import_audiobook_file(
    path: &Path,
    options: &AudiobookImportOptions,
) -> Result<(AudiobookProject, Option<CoverAsset>), String> {
    if !path.is_file() {
        return Err(format!("File does not exist: {}", path.display()));
    }
    let meta = fs::metadata(path).map_err(|e| format!("Cannot stat file: {e}"))?;
    if meta.len() > MAX_DOCUMENT_BYTES {
        return Err(format!(
            "File is too large ({:.1} MB, max {} MB)",
            meta.len() as f64 / (1024.0 * 1024.0),
            MAX_DOCUMENT_BYTES / (1024 * 1024)
        ));
    }

    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();

    let fallback_title = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Untitled Audiobook");

    let parsed = match ext.as_str() {
        "txt" | "text" | "log" => {
            let bytes = fs::read(path).map_err(|e| format!("Cannot read text file: {e}"))?;
            let text = decode_text_bytes(&bytes);
            parse_plain_text_document(&text, fallback_title, false, "txt")
        }
        "md" | "markdown" => {
            let bytes = fs::read(path).map_err(|e| format!("Cannot read markdown file: {e}"))?;
            let text = decode_text_bytes(&bytes);
            parse_plain_text_document(&text, fallback_title, true, "md")
        }
        "epub" => {
            let file = File::open(path).map_err(|e| format!("Cannot open EPUB file: {e}"))?;
            parse_epub_reader(file, fallback_title)?
        }
        "docx" => {
            let file = File::open(path).map_err(|e| format!("Cannot open DOCX file: {e}"))?;
            parse_docx_reader(file, fallback_title)?
        }
        "pdf" => {
            let text = extract_pdf_text(path)?;
            parse_plain_text_document(&text, fallback_title, false, "pdf")
        }
        other => {
            return Err(format!(
                "Unsupported audiobook source format '.{other}'. Supported: TXT, MD, EPUB, DOCX, PDF."
            ));
        }
    };

    let cover = parsed.cover_bytes.clone();
    let source_str = path.to_string_lossy().to_string();
    let project = build_project_from_parsed(parsed, Some(source_str), options);
    Ok((project, cover))
}

pub(crate) fn parse_pasted_audiobook_text(
    text: &str,
    options: &AudiobookImportOptions,
) -> Result<AudiobookProject, String> {
    if text.trim().is_empty() {
        return Err("Text is empty".to_string());
    }
    let title = options
        .title_override
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Untitled Audiobook");
    let has_md = text.lines().any(|line| RE_MD_HEADING.is_match(line.trim()));
    let parsed = parse_plain_text_document(text, title, has_md, "paste");
    Ok(build_project_from_parsed(parsed, None, options))
}

pub(crate) fn decode_text_bytes(bytes: &[u8]) -> String {
    if let Some(rest) = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]) {
        return String::from_utf8_lossy(rest).into_owned();
    }
    if let Ok(utf8) = std::str::from_utf8(bytes) {
        return utf8.to_string();
    }
    let (decoded_1250, _, had_errors_1250) = WINDOWS_1250.decode(bytes);
    if !had_errors_1250 {
        return decoded_1250.into_owned();
    }
    let (decoded_1252, _, _) = WINDOWS_1252.decode(bytes);
    decoded_1252.into_owned()
}

pub(crate) fn parse_plain_text_document(
    raw: &str,
    fallback_title: &str,
    is_markdown: bool,
    source_format: &str,
) -> ParsedAudiobookDocument {
    let normalized = raw.replace("\r\n", "\n").replace('\r', "\n");
    let mut chapters: Vec<RawChapter> = Vec::new();
    let mut current_title = String::new();
    let mut current_paragraphs: Vec<String> = Vec::new();
    let mut para_buf: Vec<String> = Vec::new();

    let flush_para = |buf: &mut Vec<String>, paras: &mut Vec<String>| {
        if buf.is_empty() {
            return;
        }
        let joined = buf.join(" ");
        let cleaned = normalize_inline_ws(&joined);
        if !cleaned.is_empty() {
            paras.push(cleaned);
        }
        buf.clear();
    };

    let flush_chapter = |title: &mut String,
                         paras: &mut Vec<String>,
                         out: &mut Vec<RawChapter>| {
        if paras.is_empty() {
            title.clear();
            return;
        }
        let resolved_title = if title.trim().is_empty() {
            format!("Chapter {}", out.len() + 1)
        } else {
            title.trim().to_string()
        };
        out.push(RawChapter {
            title: resolved_title,
            paragraphs: std::mem::take(paras),
        });
        title.clear();
    };

    for line in normalized.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            flush_para(&mut para_buf, &mut current_paragraphs);
            continue;
        }

        let heading = detect_heading(trimmed, is_markdown);
        if let Some(next_title) = heading {
            flush_para(&mut para_buf, &mut current_paragraphs);
            if !current_paragraphs.is_empty() {
                flush_chapter(&mut current_title, &mut current_paragraphs, &mut chapters);
            }
            current_title = next_title;
            continue;
        }

        let text_line = if is_markdown {
            strip_inline_markdown(trimmed)
        } else {
            trimmed.to_string()
        };
        if !text_line.is_empty() {
            para_buf.push(text_line);
        }
    }

    flush_para(&mut para_buf, &mut current_paragraphs);
    flush_chapter(&mut current_title, &mut current_paragraphs, &mut chapters);

    if chapters.len() == 1 && chapters[0].title == "Chapter 1" && !fallback_title.trim().is_empty()
    {
        chapters[0].title = fallback_title.trim().to_string();
    }

    AudiobookMetadata {
        title: fallback_title.trim().to_string(),
        ..Default::default()
    }
    .into_parsed(chapters, None, source_format.to_string())
}

impl AudiobookMetadata {
    fn into_parsed(
        self,
        chapters: Vec<RawChapter>,
        cover_bytes: Option<(Vec<u8>, String)>,
        source_format: String,
    ) -> ParsedAudiobookDocument {
        ParsedAudiobookDocument {
            metadata: self,
            chapters,
            cover_bytes,
            source_format,
        }
    }
}

fn detect_heading(trimmed: &str, is_markdown: bool) -> Option<String> {
    if is_markdown && let Some(caps) = RE_MD_HEADING.captures(trimmed) {
        let title = strip_inline_markdown(caps.get(1)?.as_str()).trim().to_string();
        if !title.is_empty() && title.chars().count() <= 140 {
            return Some(title);
        }
    }
    if trimmed.chars().count() <= 100 && RE_CHAPTER_HEADING.is_match(trimmed) {
        let cleaned = trimmed.trim_end_matches(':').trim().to_string();
        if !cleaned.is_empty() {
            return Some(cleaned);
        }
    }
    None
}

fn strip_inline_markdown(text: &str) -> String {
    let mut out = text.to_string();
    for marker in ["***", "**", "__", "~~", "`"] {
        out = out.replace(marker, "");
    }
    if out.starts_with("> ") {
        out = out[2..].to_string();
    }
    if out.starts_with("- ") || out.starts_with("* ") {
        out = out[2..].to_string();
    }
    normalize_inline_ws(&out)
}

fn normalize_inline_ws(text: &str) -> String {
    RE_MULTI_WS.replace_all(text.trim(), " ").into_owned()
}

pub(crate) fn segment_paragraphs(paragraphs: &[String], max_chars: usize) -> Vec<String> {
    let limit = max_chars.clamp(MIN_SEGMENT_CHARS, MAX_SEGMENT_CHARS);
    let mut segments = Vec::new();
    let mut buffer = String::new();

    for raw_para in paragraphs {
        let para = normalize_inline_ws(raw_para);
        if para.is_empty() {
            continue;
        }
        let para_len = para.chars().count();
        if para_len > limit {
            if !buffer.is_empty() {
                segments.push(std::mem::take(&mut buffer));
            }
            for piece in split_long_paragraph(&para, limit) {
                segments.push(piece);
            }
            continue;
        }

        let projected = if buffer.is_empty() {
            para_len
        } else {
            buffer.chars().count() + 1 + para_len
        };
        if projected <= limit {
            if !buffer.is_empty() {
                buffer.push(' ');
            }
            buffer.push_str(&para);
        } else {
            segments.push(std::mem::take(&mut buffer));
            buffer.push_str(&para);
        }
    }

    if !buffer.is_empty() {
        segments.push(buffer);
    }
    segments
}

fn split_long_paragraph(text: &str, max_chars: usize) -> Vec<String> {
    let sentences = split_into_sentences(text);
    let mut result = Vec::new();
    let mut current = String::new();

    for sentence in sentences {
        let sent_len = sentence.chars().count();
        if sent_len > max_chars {
            if !current.is_empty() {
                result.push(std::mem::take(&mut current));
            }
            result.extend(split_overlong_sentence(&sentence, max_chars));
            continue;
        }
        let projected = if current.is_empty() {
            sent_len
        } else {
            current.chars().count() + 1 + sent_len
        };
        if projected <= max_chars {
            if !current.is_empty() {
                current.push(' ');
            }
            current.push_str(&sentence);
        } else {
            result.push(std::mem::take(&mut current));
            current.push_str(&sentence);
        }
    }
    if !current.is_empty() {
        result.push(current);
    }
    result
}

fn is_common_abbreviation(before_dot: &str) -> bool {
    let last_word = before_dot
        .split_whitespace()
        .last()
        .unwrap_or("")
        .trim_matches(|c: char| !c.is_alphabetic())
        .to_lowercase();
    matches!(
        last_word.as_str(),
        "dr" | "prof"
            | "mr"
            | "mrs"
            | "ms"
            | "st"
            | "vs"
            | "np"
            | "itd"
            | "itp"
            | "tzn"
            | "tj"
            | "mgr"
            | "inż"
            | "gen"
            | "płk"
            | "ul"
            | "al"
            | "pl"
            | "r"
            | "w"
            | "nr"
            | "str"
            | "ok"
            | "etc"
            | "approx"
            | "z"
            | "b"
            | "d"
            | "h"
    )
}

fn split_into_sentences(text: &str) -> Vec<String> {
    let chars: Vec<char> = text.chars().collect();
    let mut sentences = Vec::new();
    let mut start = 0usize;
    let mut i = 0usize;

    while i < chars.len() {
        let ch = chars[i];
        let is_end = matches!(ch, '.' | '!' | '?' | '…');
        if is_end {
            let mut j = i;
            while j + 1 < chars.len()
                && matches!(chars[j + 1], '.' | '!' | '?' | '…' | '"' | '”' | '»' | ')' | ']')
            {
                j += 1;
            }
            let at_boundary = j + 1 >= chars.len() || chars[j + 1].is_whitespace();
            if at_boundary {
                let before: String = chars[start..i].iter().collect();
                if ch == '.' && j == i && is_common_abbreviation(&before) {
                    i += 1;
                    continue;
                }
                let piece: String = chars[start..=j].iter().collect();
                let trimmed = piece.trim().to_string();
                if !trimmed.is_empty() {
                    sentences.push(trimmed);
                }
                start = j + 1;
                i = start;
                continue;
            }
        }
        i += 1;
    }

    if start < chars.len() {
        let tail: String = chars[start..].iter().collect();
        let trimmed = tail.trim().to_string();
        if !trimmed.is_empty() {
            sentences.push(trimmed);
        }
    }
    sentences
}

fn split_overlong_sentence(sentence: &str, max_chars: usize) -> Vec<String> {
    let mut out = Vec::new();
    let mut remaining = sentence.trim();

    while remaining.chars().count() > max_chars {
        let slice_end = remaining
            .char_indices()
            .nth(max_chars)
            .map(|(idx, _)| idx)
            .unwrap_or(remaining.len());
        let window = &remaining[..slice_end];

        let split_at = window
            .rfind([';', ':', ',', '—', '–'])
            .filter(|idx| *idx > slice_end / 3)
            .map(|idx| idx + window[idx..].chars().next().map(char::len_utf8).unwrap_or(1))
            .or_else(|| window.rfind(char::is_whitespace).filter(|idx| *idx > 0))
            .unwrap_or(slice_end);

        let chunk = remaining[..split_at].trim();
        if !chunk.is_empty() {
            out.push(chunk.to_string());
        }
        remaining = remaining[split_at..].trim();
    }

    if !remaining.is_empty() {
        out.push(remaining.to_string());
    }
    out
}

fn read_zip_entry_bytes<R: Read + Seek>(
    archive: &mut ZipArchive<R>,
    name: &str,
) -> Result<Vec<u8>, String> {
    let mut entry = archive
        .by_name(name)
        .map_err(|e| format!("Missing archive entry '{name}': {e}"))?;
    if entry.size() > MAX_ZIP_ENTRY_BYTES {
        return Err(format!("Archive entry '{name}' exceeds size limit"));
    }
    let mut buf = Vec::new();
    entry
        .read_to_end(&mut buf)
        .map_err(|e| format!("Failed reading archive entry '{name}': {e}"))?;
    Ok(buf)
}

fn read_zip_entry_string<R: Read + Seek>(
    archive: &mut ZipArchive<R>,
    name: &str,
) -> Result<String, String> {
    let bytes = read_zip_entry_bytes(archive, name)?;
    Ok(decode_text_bytes(&bytes))
}

fn find_zip_entry_case_insensitive<R: Read + Seek>(
    archive: &mut ZipArchive<R>,
    target: &str,
) -> Option<String> {
    let target_norm = target.replace('\\', "/").trim_start_matches('/').to_lowercase();
    for i in 0..archive.len() {
        if let Ok(file) = archive.by_index(i) {
            let name = file.name().replace('\\', "/");
            if name.to_lowercase() == target_norm {
                return Some(file.name().to_string());
            }
        }
    }
    None
}

fn parse_attrs(raw_attrs: &str) -> HashMap<String, String> {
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

fn percent_decode(input: &str) -> String {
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

fn from_hex(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(10 + b - b'a'),
        b'A'..=b'F' => Some(10 + b - b'A'),
        _ => None,
    }
}

fn resolve_zip_relative_path(base_file: &str, href: &str) -> String {
    let without_frag = href.split('#').next().unwrap_or(href);
    let without_query = without_frag.split('?').next().unwrap_or(without_frag);
    let decoded = percent_decode(without_query);
    if decoded.starts_with('/') {
        return decoded.trim_start_matches('/').to_string();
    }
    let base_dir = Path::new(base_file).parent().unwrap_or_else(|| Path::new(""));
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

fn decode_xml_entities(input: &str) -> String {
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

fn strip_html_tags(input: &str) -> String {
    let no_comments = RE_COMMENT.replace_all(input, "");
    let no_blocks = RE_DROP_BLOCK.replace_all(&no_comments, "");
    let replaced = no_blocks
        .replace("<br/>", " ")
        .replace("<br />", " ")
        .replace("<br>", " ");
    let no_tags = RE_HTML_TAG.replace_all(&replaced, "");
    normalize_inline_ws(&decode_xml_entities(&no_tags))
}

fn extract_html_paragraphs_and_heading(html: &str) -> (Option<String>, Vec<String>) {
    let no_comments = RE_COMMENT.replace_all(html, "");
    let cleaned = RE_DROP_BLOCK.replace_all(&no_comments, "");
    let mut heading: Option<String> = None;
    let mut paragraphs = Vec::new();

    for caps in RE_HTML_BLOCK_TOKEN.captures_iter(&cleaned) {
        let tag = caps[1].to_ascii_lowercase();
        let inner = &caps[2];
        // Skip wrapper divs that contain nested block elements to avoid duplicating child text
        if tag == "div" && RE_HTML_BLOCK_TOKEN.is_match(inner) {
            continue;
        }
        let text = strip_html_tags(inner);
        if text.is_empty() {
            continue;
        }
        if tag.starts_with('h') && heading.is_none() && text.chars().count() <= 140 {
            heading = Some(text.clone());
        }
        paragraphs.push(text);
    }

    if paragraphs.is_empty() {
        let fallback = strip_html_tags(&cleaned);
        if !fallback.is_empty() {
            paragraphs.push(fallback);
        }
    }

    (heading, paragraphs)
}

fn parse_epub_reader<R: Read + Seek>(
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
            && attrs.get("name").is_some_and(|n| n.eq_ignore_ascii_case("cover"))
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

fn parse_docx_reader<R: Read + Seek>(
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

fn extract_pdf_text(path: &Path) -> Result<String, String> {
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
    for pair in nibbles.chunks_exact(2) {
        out.push((pair[0] << 4) | pair[1]);
    }
    (out, i)
}

fn decode_pdf_text_bytes(raw: &[u8]) -> String {
    if raw.len() >= 2 && raw[0] == 0xFE && raw[1] == 0xFF {
        let units: Vec<u16> = raw[2..]
            .chunks_exact(2)
            .map(|c| u16::from_be_bytes([c[0], c[1]]))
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
            .chunks_exact(2)
            .map(|c| u16::from_be_bytes([c[0], c[1]]))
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
    static RE_BFCHAR_PAIR: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"<([0-9A-Fa-f\s]+)>\s*<([0-9A-Fa-f\s]+)>").expect("bfchar pair"));
    static RE_BFRANGE_BLOCK: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"(?s)beginbfrange(.*?)endbfrange").expect("bfrange block"));
    static RE_BFRANGE_LINE: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"(?s)<([0-9A-Fa-f\s]+)>\s*<([0-9A-Fa-f\s]+)>\s*(?:<([0-9A-Fa-f\s]+)>|\[(.*?)\])")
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
        if has_one_byte
            && let Some(mapped) = cmap.get(&(1, raw[i] as u32))
        {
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
        let Some(et_pos) = find_subslice(stream, b"ET", bt_rel + 2) else {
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

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::write::SimpleFileOptions;

    #[test]
    fn parses_polish_and_markdown_chapters() {
        let raw = "# Prolog\nPierwszy akapit z polskimi znakami ąężćńóśł.\n\nRozdział 1: Początek\nTo jest zdanie pierwsze. To jest zdanie drugie!";
        let parsed = parse_plain_text_document(raw, "TestBook", true, "md");
        assert_eq!(parsed.chapters.len(), 2);
        assert_eq!(parsed.chapters[0].title, "Prolog");
        assert_eq!(parsed.chapters[1].title, "Rozdział 1: Początek");
        assert!(parsed.chapters[0].paragraphs[0].contains("ąężćńóśł"));
    }

    #[test]
    fn segments_long_paragraphs_on_sentence_boundaries() {
        let text = "Dr. Kowalski wyszedł z domu. Było bardzo zimno i wiał silny wiatr od północy! Czy wróci przed zmrokiem? Nikt tego nie wiedział, ale wszyscy czekali przy kominku w ciepłej chacie na skraju lasu.";
        let segments = segment_paragraphs(&[text.to_string()], 120);
        assert!(segments.len() >= 2);
        assert!(segments.iter().all(|s| s.chars().count() <= 120));
        assert!(segments[0].starts_with("Dr. Kowalski"));
    }

    #[test]
    fn decodes_windows_1250_bytes_cleanly() {
        let (encoded, _, _) = WINDOWS_1250.encode("Rozdział 1: Łódź i żółć");
        let decoded = decode_text_bytes(&encoded);
        assert_eq!(decoded, "Rozdział 1: Łódź i żółć");
    }

    #[test]
    fn parses_minimal_epub_archive() {
        let cursor = std::io::Cursor::new(Vec::new());
        let mut writer = zip::ZipWriter::new(cursor);
        let opts = SimpleFileOptions::default();

        writer.start_file("META-INF/container.xml", opts).unwrap();
        writer
            .write_all(br#"<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>"#)
            .unwrap();

        writer.start_file("OEBPS/content.opf", opts).unwrap();
        writer
            .write_all(
                br#"<package>
                    <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
                        <dc:title>My EPUB</dc:title>
                        <dc:creator>Jan Kowalski</dc:creator>
                        <dc:language>pl</dc:language>
                    </metadata>
                    <manifest>
                        <item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
                    </manifest>
                    <spine><itemref idref="ch1"/></spine>
                </package>"#,
            )
            .unwrap();

        writer.start_file("OEBPS/ch1.xhtml", opts).unwrap();
        writer
            .write_all(br#"<html><head><title>Ignored</title></head><body><h1>Wprowadzenie</h1><p>Hello &amp; world!</p></body></html>"#)
            .unwrap();

        let bytes = writer.finish().unwrap().into_inner();
        let parsed = parse_epub_reader(std::io::Cursor::new(bytes), "Fallback").unwrap();
        assert_eq!(parsed.metadata.title, "My EPUB");
        assert_eq!(parsed.metadata.author, "Jan Kowalski");
        assert_eq!(parsed.chapters.len(), 1);
        assert_eq!(parsed.chapters[0].title, "Wprowadzenie");
        assert!(parsed.chapters[0].paragraphs.iter().any(|p| p == "Hello & world!"));
    }

    #[test]
    fn parses_minimal_docx_archive() {
        let cursor = std::io::Cursor::new(Vec::new());
        let mut writer = zip::ZipWriter::new(cursor);
        let opts = SimpleFileOptions::default();

        writer.start_file("docProps/core.xml", opts).unwrap();
        writer
            .write_all(br#"<cp:coreProperties xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Doc Title</dc:title><dc:creator>Anna Nowak</dc:creator></cp:coreProperties>"#)
            .unwrap();

        writer.start_file("word/document.xml", opts).unwrap();
        writer
            .write_all(
                br#"<w:document><w:body>
                    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>First Chapter</w:t></w:r></w:p>
                    <w:p><w:r><w:t>Body text with &quot;quotes&quot;.</w:t></w:r></w:p>
                </w:body></w:document>"#,
            )
            .unwrap();

        let bytes = writer.finish().unwrap().into_inner();
        let parsed = parse_docx_reader(std::io::Cursor::new(bytes), "Fallback").unwrap();
        assert_eq!(parsed.metadata.title, "Doc Title");
        assert_eq!(parsed.metadata.author, "Anna Nowak");
        assert_eq!(parsed.chapters.len(), 1);
        assert_eq!(parsed.chapters[0].title, "First Chapter");
        assert_eq!(parsed.chapters[0].paragraphs[0], "Body text with \"quotes\".");
    }

    #[test]
    fn extracts_pdf_text_pure_rust_from_plain_and_flate_streams() {
        use flate2::{write::ZlibEncoder, Compression};

        let plain_content = b"BT (Chapter 1) Tj 0 -16 Td [(Hello) -250 (world!)] TJ ET";
        let flate_content = b"BT <FEFF014100F30064017A> Tj ( (ok)) Tj ET";
        let mut enc = ZlibEncoder::new(Vec::new(), Compression::default());
        enc.write_all(flate_content).unwrap();
        let compressed = enc.finish().unwrap();

        let mut pdf = Vec::new();
        pdf.extend_from_slice(b"%PDF-1.4\n");
        pdf.extend_from_slice(b"1 0 obj\n<< /Length 50 >>\nstream\n");
        pdf.extend_from_slice(plain_content);
        pdf.extend_from_slice(b"\nendstream\nendobj\n");
        pdf.extend_from_slice(b"2 0 obj\n<< /Filter /FlateDecode /Length 40 >>\nstream\n");
        pdf.extend_from_slice(&compressed);
        pdf.extend_from_slice(b"\nendstream\nendobj\n%%EOF");

        let text = extract_pdf_text_pure_rust(&pdf).unwrap();
        assert!(text.contains("Chapter 1"), "Got: {text}");
        assert!(text.contains("Hello world!"), "Got: {text}");
        assert!(text.contains("Łódź (ok)"), "Got: {text}");
    }

    #[test]
    fn extracts_polish_diacritics_via_tounicode_cmap_bfchar_and_bfrange() {
        use flate2::{write::ZlibEncoder, Compression};

        let cmap_stream = b"/CIDInit /ProcSet findresource begin\n\
            1 beginbfchar\n<0001> <0141>\nendbfchar\n\
            1 beginbfrange\n<0002> <0004> [<00F3> <0064> <017A>]\nendbfrange\n\
            1 beginbfrange\n<0010> <0011> <0104>\nendbfrange\n\
            endcmap";
        let mut enc = ZlibEncoder::new(Vec::new(), Compression::default());
        enc.write_all(cmap_stream).unwrap();
        let cmap_z = enc.finish().unwrap();

        let content = b"BT <0001000200030004> Tj ( ) Tj <00100011> Tj ET";
        let mut pdf = Vec::new();
        pdf.extend_from_slice(b"%PDF-1.4\n1 0 obj\n<< /Filter /FlateDecode >>\nstream\n");
        pdf.extend_from_slice(&cmap_z);
        pdf.extend_from_slice(b"\nendstream\nendobj\n2 0 obj\n<< /Length 40 >>\nstream\n");
        pdf.extend_from_slice(content);
        pdf.extend_from_slice(b"\nendstream\nendobj\n%%EOF");

        let text = extract_pdf_text_pure_rust(&pdf).unwrap();
        assert!(text.contains("Łódź"), "Expected Łódź in: {text}");
        assert!(text.contains("Ąą"), "Expected Ąą in: {text}");
    }
}
