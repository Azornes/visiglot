mod docx;
mod epub;
mod extra_formats;
mod fb2;
mod mobi;
mod pdf;
mod xml_zip;

use super::models::{
    AUDIOBOOK_SCHEMA_VERSION, AudiobookChapter, AudiobookImportOptions, AudiobookMetadata,
    AudiobookProject, AudiobookSegment, DEFAULT_CHAPTER_PAUSE_MS, DEFAULT_MAX_SEGMENT_CHARS,
    DEFAULT_SEGMENT_PAUSE_MS,
};
use chrono::Utc;
use docx::parse_docx_reader;
use encoding_rs::{WINDOWS_1250, WINDOWS_1252};
use epub::parse_epub_reader;
use extra_formats::{parse_html_document, parse_rtf_document, parse_subtitle_book_document};
use fb2::parse_fb2_reader;
use mobi::parse_mobi_reader;
use pdf::extract_pdf_text;
pub(crate) use pdf::render_pdf_pages_for_ocr;
use regex::Regex;
use std::fs::{self, File};
use std::path::Path;
use std::sync::LazyLock;
use uuid::Uuid;
use xml_zip::RE_MULTI_WS;

const MIN_SEGMENT_CHARS: usize = 120;
const MAX_SEGMENT_CHARS: usize = 2500;
const MAX_DOCUMENT_BYTES: u64 = 150 * 1024 * 1024;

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
    if let Some(t) = options
        .title_override
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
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
    if let Some(a) = options
        .author_override
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        metadata.author = a.to_string();
    }
    if let Some(l) = options
        .language_override
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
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
                lora_path: None,
                lora_scale: None,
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
                audio_snr_db: None,
                audio_crest_db: None,
                audio_clipping_ratio: None,
                audio_hf_rolloff_ratio: None,
                audio_acoustic_score: None,
                asr_verification_score: None,
                speaker_similarity: None,
                asr_transcribed_text: None,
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
        series_id: None,
        character_roster: Vec::new(),
        pronunciation_rules: Vec::new(),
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
        "fb2" => {
            let file = File::open(path).map_err(|e| format!("Cannot open FB2 file: {e}"))?;
            parse_fb2_reader(file, fallback_title)?
        }
        "mobi" | "prc" => {
            let file = File::open(path).map_err(|e| format!("Cannot open MOBI file: {e}"))?;
            parse_mobi_reader(file, fallback_title)?
        }
        "pdf" => {
            let text = extract_pdf_text(path)?;
            parse_plain_text_document(&text, fallback_title, false, "pdf")
        }
        "html" | "htm" => {
            let bytes = fs::read(path).map_err(|e| format!("Cannot read HTML file: {e}"))?;
            let text = decode_text_bytes(&bytes);
            parse_html_document(&text, fallback_title)
        }
        "rtf" => {
            let bytes = fs::read(path).map_err(|e| format!("Cannot read RTF file: {e}"))?;
            let text = decode_text_bytes(&bytes);
            parse_rtf_document(&text, fallback_title)
        }
        "srt" | "vtt" => {
            let bytes = fs::read(path).map_err(|e| format!("Cannot read subtitle file: {e}"))?;
            let text = decode_text_bytes(&bytes);
            parse_subtitle_book_document(&text, &ext, fallback_title)?
        }
        other => {
            return Err(format!(
                "Unsupported audiobook source format '.{other}'. Supported: TXT, MD, EPUB, DOCX, FB2, MOBI, PDF, HTML, RTF, SRT, VTT."
            ));
        }
    };

    let cover = parsed.cover_bytes.clone();
    let source_str = path.to_string_lossy().to_string();
    let project = build_project_from_parsed(parsed, Some(source_str), options);
    let has_text = project.chapters.iter().any(|c| !c.segments.is_empty());
    if !has_text {
        return Err(format!(
            "No readable text found in audiobook source '{}'.",
            path.display()
        ));
    }
    Ok((project, cover))
}

pub(crate) fn build_project_from_ocr_pdf(
    text: &str,
    source_path: &Path,
    options: &AudiobookImportOptions,
) -> Result<AudiobookProject, String> {
    if text.trim().is_empty() {
        return Err("OCR produced no readable text from the scanned PDF.".to_string());
    }
    let fallback_title = source_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Untitled Audiobook");
    let parsed = parse_plain_text_document(text, fallback_title, false, "pdf-ocr");
    Ok(build_project_from_parsed(
        parsed,
        Some(source_path.to_string_lossy().to_string()),
        options,
    ))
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
    if let Some(rest) = bytes.strip_prefix(&[0xFF, 0xFE]) {
        return encoding_rs::UTF_16LE.decode(rest).0.into_owned();
    }
    if let Some(rest) = bytes.strip_prefix(&[0xFE, 0xFF]) {
        return encoding_rs::UTF_16BE.decode(rest).0.into_owned();
    }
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

    let flush_chapter = |title: &mut String, paras: &mut Vec<String>, out: &mut Vec<RawChapter>| {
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

pub(super) fn detect_heading(trimmed: &str, is_markdown: bool) -> Option<String> {
    if is_markdown && let Some(caps) = RE_MD_HEADING.captures(trimmed) {
        let title = strip_inline_markdown(caps.get(1)?.as_str())
            .trim()
            .to_string();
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

pub(super) fn normalize_inline_ws(text: &str) -> String {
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
                && matches!(
                    chars[j + 1],
                    '.' | '!' | '?' | '…' | '"' | '”' | '»' | ')' | ']'
                )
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
            .map(|idx| {
                idx + window[idx..]
                    .chars()
                    .next()
                    .map(char::len_utf8)
                    .unwrap_or(1)
            })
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

#[cfg(test)]
mod tests {
    use super::pdf::extract_pdf_text_pure_rust;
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
    fn decodes_utf16_le_and_be_bom_bytes_cleanly() {
        let text = "Rozdział 1: Zażółć gęślą jaźń";
        let mut le = vec![0xFF, 0xFE];
        for unit in text.encode_utf16() {
            le.extend_from_slice(&unit.to_le_bytes());
        }
        assert_eq!(decode_text_bytes(&le), text);

        let mut be = vec![0xFE, 0xFF];
        for unit in text.encode_utf16() {
            be.extend_from_slice(&unit.to_be_bytes());
        }
        assert_eq!(decode_text_bytes(&be), text);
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
        assert!(
            parsed.chapters[0]
                .paragraphs
                .iter()
                .any(|p| p == "Hello & world!")
        );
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
        assert_eq!(
            parsed.chapters[0].paragraphs[0],
            "Body text with \"quotes\"."
        );
    }

    #[test]
    fn extracts_pdf_text_pure_rust_from_plain_and_flate_streams() {
        use flate2::{Compression, write::ZlibEncoder};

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
        use flate2::{Compression, write::ZlibEncoder};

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

    #[test]
    fn parses_minimal_fb2_document_with_cover() {
        let xml = r##"<?xml version="1.0" encoding="utf-8"?>
        <FictionBook xmlns:l="http://www.w3.org/1999/xlink">
          <description><title-info>
            <author><first-name>Jan</first-name><last-name>Nowak</last-name></author>
            <book-title>Moja Książka</book-title>
            <lang>pl</lang>
            <coverpage><image l:href="#cover.png"/></coverpage>
          </title-info></description>
          <body>
            <section><title><p>Rozdział 1</p></title><p>Pierwszy akapit.</p><p>Drugi akapit.</p></section>
          </body>
          <binary id="cover.png" content-type="image/png">iVBORw0K</binary>
        </FictionBook>"##;
        let parsed = fb2::parse_fb2_xml(xml, "Fallback").unwrap();
        assert_eq!(parsed.metadata.title, "Moja Książka");
        assert_eq!(parsed.metadata.author, "Jan Nowak");
        assert_eq!(parsed.metadata.language, "pl");
        assert_eq!(parsed.chapters.len(), 1);
        assert_eq!(parsed.chapters[0].title, "Rozdział 1");
        assert_eq!(parsed.chapters[0].paragraphs.len(), 2);
        assert!(parsed.cover_bytes.is_some());
    }

    #[test]
    fn rejects_empty_whitespace_txt_audiobook_file() {
        let dir = tempfile::tempdir().expect("temp dir");
        let empty_path = dir.path().join("empty.txt");
        fs::write(&empty_path, "   \n\t\r\n  ").expect("write empty txt");
        let err = import_audiobook_file(&empty_path, &AudiobookImportOptions::default())
            .expect_err("empty whitespace audiobook file must fail");
        assert!(
            err.contains("No readable text"),
            "unexpected empty book error: {err}"
        );
    }
}
