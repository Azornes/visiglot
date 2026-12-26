use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};

use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

use crate::runtime_utils::background_command;

#[cfg(test)]
use super::ffmpeg_builder::escape_concat_path;
use super::models::{AudiobookExportResult, AudiobookMetadata};

pub(crate) struct Epub3SegmentSpan {
    pub id: String,
    pub text: String,
    pub start_ms: u64,
    pub end_ms: u64,
}

pub(crate) struct Epub3ChapterInput<'a> {
    pub title: &'a str,
    pub segments: Vec<Epub3SegmentSpan>,
    pub concat_lines: Vec<String>,
    pub duration_ms: u64,
}

pub(crate) struct Epub3ExportParams<'a> {
    pub metadata: &'a AudiobookMetadata,
    pub chapters: Vec<Epub3ChapterInput<'a>>,
    pub work_dir: &'a Path,
    pub output_path: &'a Path,
    pub cover_path: Option<&'a Path>,
    pub sample_rate: u32,
    pub bitrate_kbps: u32,
    pub include_ai_disclosure: bool,
    pub total_segments: usize,
}

fn xml_escape(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for ch in raw.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            other => out.push(other),
        }
    }
    out
}

pub(crate) fn format_smil_clock(ms: u64) -> String {
    let millis = ms % 1000;
    let total_sec = ms / 1000;
    let s = total_sec % 60;
    let total_min = total_sec / 60;
    let m = total_min % 60;
    let h = total_min / 60;
    format!("{h}:{m:02}:{s:02}.{millis:03}")
}

pub(crate) fn build_chapter_xhtml(title: &str, segments: &[Epub3SegmentSpan]) -> String {
    let safe_title = xml_escape(title);
    let mut body = String::new();
    body.push_str(&format!("  <h1>{safe_title}</h1>\n"));
    for seg in segments {
        let safe_id = xml_escape(&seg.id);
        let safe_text = xml_escape(seg.text.trim());
        body.push_str(&format!(
            "  <p><span id=\"{safe_id}\">{safe_text}</span></p>\n"
        ));
    }
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
         <!DOCTYPE html>\n\
         <html xmlns=\"http://www.w3.org/1999/xhtml\" xmlns:epub=\"http://www.idpf.org/2007/ops\">\n\
         <head>\n\
           <meta charset=\"utf-8\"/>\n\
           <title>{safe_title}</title>\n\
           <link rel=\"stylesheet\" type=\"text/css\" href=\"../styles/readalong.css\"/>\n\
         </head>\n\
         <body>\n{body}</body>\n\
         </html>\n"
    )
}

pub(crate) fn build_chapter_smil(
    chapter_slug: &str,
    audio_filename: &str,
    segments: &[Epub3SegmentSpan],
) -> String {
    let mut body = String::new();
    for seg in segments {
        if seg.end_ms <= seg.start_ms {
            continue;
        }
        let safe_id = xml_escape(&seg.id);
        let begin = format_smil_clock(seg.start_ms);
        let end = format_smil_clock(seg.end_ms);
        body.push_str(&format!(
            "      <par id=\"par_{safe_id}\">\n\
               <text src=\"../text/{chapter_slug}.xhtml#{safe_id}\"/>\n\
               <audio src=\"../audio/{audio_filename}\" clipBegin=\"{begin}\" clipEnd=\"{end}\"/>\n\
             </par>\n"
        ));
    }
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
         <smil xmlns=\"http://www.w3.org/ns/SMIL\" xmlns:epub=\"http://www.idpf.org/2007/ops\" version=\"3.0\">\n\
           <body>\n\
             <seq id=\"seq_{chapter_slug}\" epub:textref=\"../text/{chapter_slug}.xhtml\">\n\
         {body}\
             </seq>\n\
           </body>\n\
         </smil>\n"
    )
}

fn build_nav_xhtml(title: &str, chapter_entries: &[(String, String)]) -> String {
    let safe_title = xml_escape(title);
    let mut items = String::new();
    for (slug, ch_title) in chapter_entries {
        items.push_str(&format!(
            "      <li><a href=\"text/{slug}.xhtml\">{}</a></li>\n",
            xml_escape(ch_title)
        ));
    }
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
         <!DOCTYPE html>\n\
         <html xmlns=\"http://www.w3.org/1999/xhtml\" xmlns:epub=\"http://www.idpf.org/2007/ops\">\n\
         <head><meta charset=\"utf-8\"/><title>{safe_title}</title></head>\n\
         <body>\n\
           <nav epub:type=\"toc\" id=\"toc\">\n\
             <h1>{safe_title}</h1>\n\
             <ol>\n{items}    </ol>\n\
           </nav>\n\
         </body>\n\
         </html>\n"
    )
}

fn build_content_opf(
    meta: &AudiobookMetadata,
    chapter_entries: &[(String, String, u64)],
    cover_entry: Option<(&str, &str)>,
    total_duration_ms: u64,
    include_ai_disclosure: bool,
) -> String {
    let title = if meta.title.trim().is_empty() {
        "Untitled Audiobook"
    } else {
        meta.title.trim()
    };
    let lang = if meta.language.trim().is_empty() {
        "en"
    } else {
        meta.language.trim()
    };

    let mut metadata_xml = format!(
        "    <dc:identifier id=\"bookid\">urn:uuid:{}</dc:identifier>\n\
         \x20   <dc:title>{}</dc:title>\n\
         \x20   <dc:language>{}</dc:language>\n\
         \x20   <meta property=\"media:duration\">{}</meta>\n\
         \x20   <meta property=\"media:active-class\">-epub-media-overlay-active</meta>\n",
        uuid::Uuid::new_v4(),
        xml_escape(title),
        xml_escape(lang),
        format_smil_clock(total_duration_ms),
    );
    if !meta.author.trim().is_empty() {
        metadata_xml.push_str(&format!(
            "    <dc:creator>{}</dc:creator>\n",
            xml_escape(meta.author.trim())
        ));
    }
    if !meta.publisher.trim().is_empty() {
        metadata_xml.push_str(&format!(
            "    <dc:publisher>{}</dc:publisher>\n",
            xml_escape(meta.publisher.trim())
        ));
    }
    if include_ai_disclosure {
        let note = "Generated with AI voice synthesis (Visiglot)";
        let desc = if meta.description.trim().is_empty() {
            note.to_string()
        } else {
            format!("{} | {note}", meta.description.trim())
        };
        metadata_xml.push_str(&format!(
            "    <dc:description>{}</dc:description>\n\
             \x20   <meta property=\"visiglot:ai-generated\">true</meta>\n",
            xml_escape(&desc)
        ));
    } else if !meta.description.trim().is_empty() {
        metadata_xml.push_str(&format!(
            "    <dc:description>{}</dc:description>\n",
            xml_escape(meta.description.trim())
        ));
    }

    let mut manifest = String::from(
        "    <item id=\"nav\" href=\"nav.xhtml\" media-type=\"application/xhtml+xml\" properties=\"nav\"/>\n\
         \x20   <item id=\"css\" href=\"styles/readalong.css\" media-type=\"text/css\"/>\n",
    );
    if let Some((cover_file, cover_mime)) = cover_entry {
        manifest.push_str(&format!(
            "    <item id=\"cover-img\" href=\"images/{cover_file}\" media-type=\"{cover_mime}\" properties=\"cover-image\"/>\n"
        ));
    }
    let mut spine = String::new();
    for (slug, audio_file, dur_ms) in chapter_entries {
        metadata_xml.push_str(&format!(
            "    <meta property=\"media:duration\" refines=\"#smil_{slug}\">{}</meta>\n",
            format_smil_clock(*dur_ms)
        ));
        manifest.push_str(&format!(
            "    <item id=\"text_{slug}\" href=\"text/{slug}.xhtml\" media-type=\"application/xhtml+xml\" media-overlay=\"smil_{slug}\"/>\n\
             \x20   <item id=\"smil_{slug}\" href=\"smil/{slug}.smil\" media-type=\"application/smil+xml\"/>\n\
             \x20   <item id=\"audio_{slug}\" href=\"audio/{audio_file}\" media-type=\"audio/mpeg\"/>\n"
        ));
        spine.push_str(&format!("    <itemref idref=\"text_{slug}\"/>\n"));
    }

    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
         <package xmlns=\"http://www.idpf.org/2007/opf\" version=\"3.0\" unique-identifier=\"bookid\">\n\
           <metadata xmlns:dc=\"http://purl.org/dc/elements/1.1/\">\n{metadata_xml}  </metadata>\n\
           <manifest>\n{manifest}  </manifest>\n\
           <spine>\n{spine}  </spine>\n\
         </package>\n"
    )
}

fn encode_chapter_mp3(
    concat_lines: &[String],
    work_dir: &Path,
    slug: &str,
    sample_rate: u32,
    bitrate_kbps: u32,
) -> Result<PathBuf, String> {
    let concat_path = work_dir.join(format!("{slug}_concat.txt"));
    fs::write(&concat_path, concat_lines.join("\n"))
        .map_err(|e| format!("Failed writing chapter concat file: {e}"))?;
    let mp3_path = work_dir.join(format!("{slug}.mp3"));

    let output = background_command("ffmpeg")
        .args([
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
        ])
        .arg(&concat_path)
        .args([
            "-ar",
            &sample_rate.to_string(),
            "-c:a",
            "libmp3lame",
            "-b:a",
            &format!("{bitrate_kbps}k"),
        ])
        .arg(&mp3_path)
        .output()
        .map_err(|e| format!("Failed invoking ffmpeg for EPUB3 chapter audio: {e}"))?;

    if !output.status.success() {
        return Err(format!(
            "FFmpeg failed encoding EPUB3 chapter {slug}: {}",
            String::from_utf8_lossy(&output.stderr)
        ));
    }
    Ok(mp3_path)
}

pub(crate) fn export_epub3_readalong<F>(
    params: Epub3ExportParams<'_>,
    mut on_progress: F,
) -> Result<AudiobookExportResult, String>
where
    F: FnMut(&str, usize, usize, f32, &str),
{
    let total_chapters = params.chapters.len();
    let mut encoded_chapters: Vec<(String, String, PathBuf, Vec<Epub3SegmentSpan>, u64)> =
        Vec::with_capacity(total_chapters);
    let mut total_duration_ms = 0u64;

    for (idx, chapter) in params.chapters.into_iter().enumerate() {
        let slug = format!("ch_{:03}", idx + 1);
        let pct = 0.65 + (0.25 * (idx as f32 / total_chapters.max(1) as f32));
        on_progress(
            "encoding",
            idx + 1,
            total_chapters,
            pct,
            &format!("Encoding EPUB3 chapter {}/{total_chapters}...", idx + 1),
        );
        let mp3_path = encode_chapter_mp3(
            &chapter.concat_lines,
            params.work_dir,
            &slug,
            params.sample_rate,
            params.bitrate_kbps,
        )?;
        total_duration_ms += chapter.duration_ms;
        encoded_chapters.push((
            slug,
            chapter.title.to_string(),
            mp3_path,
            chapter.segments,
            chapter.duration_ms,
        ));
    }

    let file = File::create(params.output_path)
        .map_err(|e| format!("Cannot create EPUB3 output file: {e}"))?;
    let mut zip = ZipWriter::new(file);

    // EPUB3 requires `mimetype` as the very first uncompressed archive entry.
    let stored = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    zip.start_file("mimetype", stored)
        .map_err(|e| format!("EPUB3 zip error (mimetype): {e}"))?;
    zip.write_all(b"application/epub+zip")
        .map_err(|e| format!("EPUB3 write error (mimetype): {e}"))?;

    let deflated = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    zip.start_file("META-INF/container.xml", deflated)
        .map_err(|e| format!("EPUB3 zip error (container.xml): {e}"))?;
    zip.write_all(
        br#"<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
"#,
    )
    .map_err(|e| format!("EPUB3 write error (container.xml): {e}"))?;

    zip.start_file("OEBPS/styles/readalong.css", deflated)
        .map_err(|e| format!("EPUB3 zip error (css): {e}"))?;
    zip.write_all(
        b"body { font-family: sans-serif; line-height: 1.6; margin: 1.2em; }\n\
          .-epub-media-overlay-active { background-color: rgba(255, 224, 102, 0.35); border-radius: 3px; }\n",
    )
    .map_err(|e| format!("EPUB3 write error (css): {e}"))?;

    let mut cover_entry: Option<(String, &'static str)> = None;
    if let Some(cover) = params.cover_path
        && cover.is_file()
        && let Ok(bytes) = fs::read(cover)
    {
        let ext = cover
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("jpg")
            .to_ascii_lowercase();
        let (safe_ext, mime) = match ext.as_str() {
            "png" => ("png", "image/png"),
            "webp" => ("webp", "image/webp"),
            _ => ("jpg", "image/jpeg"),
        };
        let cover_name = format!("cover.{safe_ext}");
        zip.start_file(format!("OEBPS/images/{cover_name}"), deflated)
            .map_err(|e| format!("EPUB3 zip error (cover): {e}"))?;
        zip.write_all(&bytes)
            .map_err(|e| format!("EPUB3 write error (cover): {e}"))?;
        cover_entry = Some((cover_name, mime));
    }

    let mut opf_chapters = Vec::with_capacity(encoded_chapters.len());
    let mut nav_chapters = Vec::with_capacity(encoded_chapters.len());

    for (slug, title, mp3_path, segments, dur_ms) in &encoded_chapters {
        let audio_file = format!("{slug}.mp3");
        let xhtml = build_chapter_xhtml(title, segments);
        let smil = build_chapter_smil(slug, &audio_file, segments);
        let mp3_bytes = fs::read(mp3_path)
            .map_err(|e| format!("Failed reading encoded EPUB3 chapter audio: {e}"))?;

        zip.start_file(format!("OEBPS/text/{slug}.xhtml"), deflated)
            .map_err(|e| format!("EPUB3 zip error (xhtml): {e}"))?;
        zip.write_all(xhtml.as_bytes())
            .map_err(|e| format!("EPUB3 write error (xhtml): {e}"))?;

        zip.start_file(format!("OEBPS/smil/{slug}.smil"), deflated)
            .map_err(|e| format!("EPUB3 zip error (smil): {e}"))?;
        zip.write_all(smil.as_bytes())
            .map_err(|e| format!("EPUB3 write error (smil): {e}"))?;

        zip.start_file(format!("OEBPS/audio/{audio_file}"), stored)
            .map_err(|e| format!("EPUB3 zip error (audio): {e}"))?;
        zip.write_all(&mp3_bytes)
            .map_err(|e| format!("EPUB3 write error (audio): {e}"))?;

        opf_chapters.push((slug.clone(), audio_file, *dur_ms));
        nav_chapters.push((slug.clone(), title.clone()));
    }

    let nav = build_nav_xhtml(&params.metadata.title, &nav_chapters);
    zip.start_file("OEBPS/nav.xhtml", deflated)
        .map_err(|e| format!("EPUB3 zip error (nav): {e}"))?;
    zip.write_all(nav.as_bytes())
        .map_err(|e| format!("EPUB3 write error (nav): {e}"))?;

    let opf = build_content_opf(
        params.metadata,
        &opf_chapters,
        cover_entry.as_ref().map(|(f, m)| (f.as_str(), *m)),
        total_duration_ms,
        params.include_ai_disclosure,
    );
    zip.start_file("OEBPS/content.opf", deflated)
        .map_err(|e| format!("EPUB3 zip error (content.opf): {e}"))?;
    zip.write_all(opf.as_bytes())
        .map_err(|e| format!("EPUB3 write error (content.opf): {e}"))?;

    zip.finish()
        .map_err(|e| format!("Failed finalizing EPUB3 archive: {e}"))?;

    let file_size_bytes = fs::metadata(params.output_path)
        .map(|m| m.len())
        .unwrap_or(0);

    on_progress(
        "completed",
        params.total_segments,
        params.total_segments,
        1.0,
        "EPUB3 Read-Along export completed",
    );

    Ok(AudiobookExportResult {
        output_path: params.output_path.to_string_lossy().to_string(),
        format: "epub".to_string(),
        chapter_count: encoded_chapters.len(),
        segment_count: params.total_segments,
        total_duration_seconds: total_duration_ms as f32 / 1000.0,
        file_size_bytes,
    })
}

#[cfg(test)]
fn concat_file_line(wav_path: &Path) -> String {
    format!("file '{}'", escape_concat_path(wav_path))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    #[test]
    fn builds_valid_smil_and_xhtml_with_escaped_text() {
        let segs = vec![Epub3SegmentSpan {
            id: "seg_0001".to_string(),
            text: "Tom & Jerry <3".to_string(),
            start_ms: 0,
            end_ms: 2_345,
        }];
        let xhtml = build_chapter_xhtml("Ch <1>", &segs);
        assert!(xhtml.contains("<span id=\"seg_0001\">Tom &amp; Jerry &lt;3</span>"));
        let smil = build_chapter_smil("ch_001", "ch_001.mp3", &segs);
        assert!(smil.contains("clipBegin=\"0:00:00.000\" clipEnd=\"0:00:02.345\""));
        assert!(smil.contains("../text/ch_001.xhtml#seg_0001"));
        assert!(smil.contains("../audio/ch_001.mp3"));

        let opf = build_content_opf(
            &AudiobookMetadata {
                title: "Read Along".to_string(),
                author: "Visiglot".to_string(),
                language: "pl".to_string(),
                ..Default::default()
            },
            &[("ch_001".to_string(), "ch_001.mp3".to_string(), 2_345)],
            None,
            2_345,
            true,
        );
        assert!(opf.contains("media-overlay=\"smil_ch_001\""));
        assert!(opf.contains("visiglot:ai-generated"));
    }

    #[test]
    fn exports_epub3_readalong_archive_with_stored_mimetype() {
        let has_ffmpeg = background_command("ffmpeg")
            .arg("-version")
            .output()
            .is_ok_and(|o| o.status.success());
        if !has_ffmpeg {
            return;
        }
        let dir = tempfile::tempdir().unwrap();
        let wav = dir.path().join("seg.wav");
        let spec = hound::WavSpec {
            channels: 1,
            sample_rate: 24_000,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        };
        let mut w = hound::WavWriter::create(&wav, spec).unwrap();
        for i in 0..12_000 {
            let s = ((2.0 * std::f32::consts::PI * 440.0 * i as f32 / 24_000.0).sin() * 10_000.0)
                as i16;
            w.write_sample(s).unwrap();
        }
        w.finalize().unwrap();

        let out_epub = dir.path().join("book.epub");
        let res = export_epub3_readalong(
            Epub3ExportParams {
                metadata: &AudiobookMetadata {
                    title: "EPUB3 Smoke".to_string(),
                    author: "Tester".to_string(),
                    language: "en".to_string(),
                    ..Default::default()
                },
                chapters: vec![Epub3ChapterInput {
                    title: "Chapter 1",
                    segments: vec![Epub3SegmentSpan {
                        id: "seg_0001".to_string(),
                        text: "Hello read-along world.".to_string(),
                        start_ms: 0,
                        end_ms: 500,
                    }],
                    concat_lines: vec![concat_file_line(&wav)],
                    duration_ms: 500,
                }],
                work_dir: dir.path(),
                output_path: &out_epub,
                cover_path: None,
                sample_rate: 24_000,
                bitrate_kbps: 64,
                include_ai_disclosure: true,
                total_segments: 1,
            },
            |_, _, _, _, _| {},
        )
        .unwrap();

        assert_eq!(res.format, "epub");
        assert!(out_epub.is_file());
        let mut archive = zip::ZipArchive::new(File::open(&out_epub).unwrap()).unwrap();
        let first = archive.by_index(0).unwrap();
        assert_eq!(first.name().unwrap().as_ref(), "mimetype");
        assert_eq!(first.compression(), CompressionMethod::Stored);
        drop(first);

        let mut smil_text = String::new();
        archive
            .by_name("OEBPS/smil/ch_001.smil")
            .unwrap()
            .read_to_string(&mut smil_text)
            .unwrap();
        assert!(smil_text.contains("clipBegin=\"0:00:00.000\""));
    }
}
