use std::path::{Path, PathBuf};

use crate::runtime_utils::background_command;

use super::models::AudiobookMetadata;

#[derive(Debug, Clone)]
pub(crate) struct ChapterMarker {
    pub title: String,
    pub start_ms: u64,
    pub end_ms: u64,
}

#[derive(Debug, Clone)]
pub(crate) struct ResolvedSfxCue {
    pub path: PathBuf,
    pub start_ms: u64,
    pub volume: f32,
}

pub(crate) struct FinalEncodeArgs<'a> {
    pub concat_path: &'a Path,
    pub metadata_path: &'a Path,
    pub cover_path: Option<&'a Path>,
    pub output_path: &'a Path,
    pub format: &'a str,
    pub bitrate_kbps: u32,
    pub sample_rate: u32,
    pub normalize_loudness: bool,
    pub target_lufs: f32,
    pub loudnorm_filter: Option<&'a str>,
    pub music_path: Option<&'a Path>,
    pub music_volume: f32,
    pub music_duck_pct: f32,
    pub sfx_cues: &'a [ResolvedSfxCue],
    pub ass_path: Option<&'a Path>,
    pub total_duration_sec: f32,
    pub mastering_preset: Option<&'a str>,
}

pub(crate) fn resolve_mastering_filter_chain(preset: Option<&str>) -> Option<&'static str> {
    match preset.unwrap_or("").trim().to_ascii_lowercase().as_str() {
        "voice-clean" => Some("highpass=f=80,deesser=i=0.4:m=0.5,alimiter=limit=0.95"),
        "voice-warm" => Some(
            "highpass=f=70,equalizer=f=180:t=q:w=1.2:g=2.5,equalizer=f=3500:t=q:w=1.5:g=1.5,acompressor=threshold=-20dB:ratio=2.5:attack=15:release=180,alimiter=limit=0.95",
        ),
        "broadcast" => Some(
            "highpass=f=85,deesser=i=0.5:m=0.5,acompressor=threshold=-18dB:ratio=3.5:attack=10:release=150:makeup=2,alimiter=limit=0.92",
        ),
        _ => None,
    }
}

pub(crate) fn escape_ffmetadata_value(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '=' | ';' | '#' | '\\' => {
                out.push('\\');
                out.push(ch);
            }
            '\r' => {}
            '\n' => out.push_str("\\\n"),
            other => out.push(other),
        }
    }
    out
}

pub(crate) fn escape_concat_path(path: &Path) -> String {
    path.to_string_lossy()
        .replace('\\', "/")
        .replace('\'', "'\\''")
}

pub(crate) fn escape_ffmpeg_filter_path(path: &Path) -> String {
    path.to_string_lossy()
        .replace('\\', "/")
        .replace(':', "\\:")
        .replace('\'', "\\'")
        .replace('[', "\\[")
        .replace(']', "\\]")
        .replace(';', "\\;")
        .replace(',', "\\,")
}

pub(crate) fn build_ffmetadata_with_options(
    meta: &AudiobookMetadata,
    chapters: &[ChapterMarker],
    include_chapters: bool,
    include_ai_disclosure: bool,
) -> String {
    let mut out = String::from(";FFMETADATA1\n");
    let push_tag = |buf: &mut String, key: &str, val: &str| {
        let trimmed = val.trim();
        if !trimmed.is_empty() {
            buf.push_str(key);
            buf.push('=');
            buf.push_str(&escape_ffmetadata_value(trimmed));
            buf.push('\n');
        }
    };

    push_tag(&mut out, "title", &meta.title);
    push_tag(&mut out, "album", &meta.title);
    push_tag(&mut out, "artist", &meta.author);
    push_tag(&mut out, "album_artist", &meta.author);
    push_tag(&mut out, "composer", &meta.narrator);
    push_tag(&mut out, "date", &meta.year);
    push_tag(&mut out, "genre", &meta.genre);
    if include_ai_disclosure {
        let note = "Generated with AI voice synthesis (Visiglot)";
        let combined = if meta.description.trim().is_empty() {
            note.to_string()
        } else if meta.description.contains(note) {
            meta.description.trim().to_string()
        } else {
            format!("{} | {note}", meta.description.trim())
        };
        push_tag(&mut out, "comment", &combined);
        push_tag(&mut out, "ai_generated", "true");
    } else {
        push_tag(&mut out, "comment", &meta.description);
    }
    push_tag(&mut out, "publisher", &meta.publisher);

    if include_chapters {
        for ch in chapters {
            if ch.end_ms <= ch.start_ms {
                continue;
            }
            out.push_str("\n[CHAPTER]\nTIMEBASE=1/1000\n");
            out.push_str(&format!("START={}\nEND={}\n", ch.start_ms, ch.end_ms));
            push_tag(&mut out, "title", &ch.title);
        }
    }

    out
}

#[cfg(test)]
pub(crate) fn build_ffmetadata(
    meta: &AudiobookMetadata,
    chapters: &[ChapterMarker],
    include_chapters: bool,
) -> String {
    build_ffmetadata_with_options(meta, chapters, include_chapters, false)
}

pub(crate) fn normalize_export_format_ext(raw: &str) -> Result<&'static str, String> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "m4b" => Ok("m4b"),
        "mp3" => Ok("mp3"),
        "opus" => Ok("opus"),
        "flac" => Ok("flac"),
        "wav" => Ok("wav"),
        "mp4" => Ok("mp4"),
        "epub" => Ok("epub"),
        "audacity" => Ok("audacity"),
        other => Err(format!(
            "Unsupported audiobook export format '{other}'. Supported: m4b, mp3, opus, flac, wav, mp4, epub, audacity."
        )),
    }
}

pub(crate) fn validate_target_lufs(raw: f32) -> Result<f32, String> {
    if !raw.is_finite() || !(-36.0..=-5.0).contains(&raw) {
        return Err("Target LUFS must be between -36.0 and -5.0".to_string());
    }
    Ok(raw)
}

pub(crate) fn parse_loudnorm_stats(
    stderr: &str,
) -> Option<(String, String, String, String, String)> {
    let start = stderr.rfind('{')?;
    let end = stderr[start..].find('}')? + start + 1;
    let json: serde_json::Value = serde_json::from_str(&stderr[start..end]).ok()?;
    let get = |k: &str| json.get(k).and_then(|v| v.as_str()).map(ToOwned::to_owned);
    Some((
        get("input_i")?,
        get("input_tp")?,
        get("input_lra")?,
        get("input_thresh")?,
        get("target_offset")?,
    ))
}

pub(crate) fn measure_two_pass_loudnorm(concat_path: &Path, target_lufs: f32) -> Option<String> {
    let first_pass = background_command("ffmpeg")
        .args([
            "-hide_banner",
            "-nostats",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
        ])
        .arg(concat_path)
        .args([
            "-af",
            &format!("loudnorm=I={target_lufs:.1}:TP=-1.5:LRA=11:print_format=json"),
            "-f",
            "null",
            "-",
        ])
        .output()
        .ok()?;
    if !first_pass.status.success() {
        return None;
    }
    let stderr = String::from_utf8_lossy(&first_pass.stderr);
    let (ii, itp, ilra, ithresh, offset) = parse_loudnorm_stats(&stderr)?;
    Some(format!(
        "loudnorm=I={target_lufs:.1}:TP=-1.5:LRA=11:measured_I={ii}:measured_TP={itp}:measured_LRA={ilra}:measured_thresh={ithresh}:offset={offset}:linear=true"
    ))
}

pub(crate) fn ass_timestamp(ms: u64) -> String {
    let total_cs = ms / 10;
    let cs = total_cs % 100;
    let total_s = total_cs / 100;
    let s = total_s % 60;
    let total_m = total_s / 60;
    let m = total_m % 60;
    let h = total_m / 60;
    format!("{h}:{m:02}:{s:02}.{cs:02}")
}

pub(crate) fn escape_ass_text(raw: &str) -> String {
    raw.replace('\r', "")
        .replace('\n', "\\N")
        .replace('{', "(")
        .replace('}', ")")
}

pub(crate) fn build_video_book_ass(title: &str, entries: &[(u64, u64, String, String)]) -> String {
    let mut out = String::from(
        "[Script Info]\nScriptType: v4.00+\nPlayResX: 1280\nPlayResY: 720\nWrapStyle: 0\n\n\
         [V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n\
         Style: Body,Arial,36,&H00F2F4F8,&H000000FF,&H00121620,&H96000000,0,0,0,0,100,100,0,0,1,2,2,5,80,80,70,1\n\
         Style: Chapter,Arial,22,&H0093C5FD,&H000000FF,&H00121620,&H96000000,1,0,0,0,100,100,0,0,1,1,1,8,60,60,36,1\n\n\
         [Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n",
    );
    let safe_title = escape_ass_text(title);
    for (start_ms, end_ms, ch_title, text) in entries {
        if *end_ms <= *start_ms {
            continue;
        }
        let s = ass_timestamp(*start_ms);
        let e = ass_timestamp(*end_ms);
        let header = if ch_title.trim().is_empty() {
            safe_title.clone()
        } else {
            escape_ass_text(ch_title)
        };
        out.push_str(&format!("Dialogue: 0,{s},{e},Chapter,,0,0,0,,{header}\n"));
        out.push_str(&format!(
            "Dialogue: 0,{s},{e},Body,,0,0,0,,{}\n",
            escape_ass_text(text)
        ));
    }
    out
}

pub(crate) fn build_final_ffmpeg_args(spec: &FinalEncodeArgs<'_>) -> Vec<String> {
    let is_video_book = spec.format == "mp4";
    let mut args = vec![
        "-y".to_string(),
        "-hide_banner".to_string(),
        "-loglevel".to_string(),
        "error".to_string(),
        "-f".to_string(),
        "concat".to_string(),
        "-safe".to_string(),
        "0".to_string(),
        "-i".to_string(),
        spec.concat_path.to_string_lossy().to_string(),
        "-i".to_string(),
        spec.metadata_path.to_string_lossy().to_string(),
    ];

    let supports_attached_cover = matches!(spec.format, "m4b" | "mp3" | "flac");
    let attached_cover = if supports_attached_cover {
        spec.cover_path
    } else {
        None
    };
    let mut next_input_idx = 2usize;

    let cover_input_idx = attached_cover.map(|cover| {
        let idx = next_input_idx;
        args.push("-i".to_string());
        args.push(cover.to_string_lossy().to_string());
        next_input_idx += 1;
        idx
    });

    let music_input_idx = spec.music_path.map(|music| {
        let idx = next_input_idx;
        args.push("-stream_loop".to_string());
        args.push("-1".to_string());
        args.push("-i".to_string());
        args.push(music.to_string_lossy().to_string());
        next_input_idx += 1;
        idx
    });

    let mut sfx_input_indices: Vec<(usize, u64, f32)> = Vec::new();
    for cue in spec.sfx_cues {
        let idx = next_input_idx;
        args.push("-i".to_string());
        args.push(cue.path.to_string_lossy().to_string());
        sfx_input_indices.push((idx, cue.start_ms, cue.volume.clamp(0.0, 2.0)));
        next_input_idx += 1;
    }

    let video_bg_cover = is_video_book.then_some(spec.cover_path).flatten();
    let video_bg_idx = if is_video_book {
        let idx = next_input_idx;
        let dur = (spec.total_duration_sec + 1.0).max(1.5);
        if let Some(cover) = video_bg_cover {
            args.extend([
                "-loop".to_string(),
                "1".to_string(),
                "-framerate".to_string(),
                "2".to_string(),
                "-t".to_string(),
                format!("{dur:.2}"),
                "-i".to_string(),
                cover.to_string_lossy().to_string(),
            ]);
        } else {
            args.extend([
                "-f".to_string(),
                "lavfi".to_string(),
                "-i".to_string(),
                format!("color=c=0x0f141e:s=1280x720:r=2:d={dur:.2}"),
            ]);
        }
        idx
    } else {
        0
    };

    let mut voice_stages: Vec<String> = Vec::new();
    if let Some(mastering) = resolve_mastering_filter_chain(spec.mastering_preset) {
        voice_stages.push(mastering.to_string());
    }
    if spec.normalize_loudness {
        voice_stages.push(
            spec.loudnorm_filter
                .map(ToOwned::to_owned)
                .unwrap_or_else(|| format!("loudnorm=I={:.1}:TP=-1.5:LRA=11", spec.target_lufs)),
        );
    }
    let voice_filter = (!voice_stages.is_empty()).then(|| voice_stages.join(","));

    let use_complex_audio = music_input_idx.is_some() || !sfx_input_indices.is_empty();
    let mut filter_parts: Vec<String> = Vec::new();

    if use_complex_audio {
        let mut current_voice = if let Some(ref vf) = voice_filter {
            filter_parts.push(format!("[0:a]{vf}[vnorm]"));
            "[vnorm]".to_string()
        } else {
            "[0:a]".to_string()
        };

        if let Some(m_idx) = music_input_idx {
            let vol = spec.music_volume.clamp(0.0, 1.5);
            let duck_ratio =
                (1.0 + (spec.music_duck_pct.clamp(0.0, 95.0) / 100.0) * 9.0).clamp(1.0, 10.0);
            let fade_out_start = (spec.total_duration_sec - 2.0).max(0.0);
            filter_parts.push(format!("{current_voice}asplit=2[vmain][vsc]"));
            filter_parts.push(format!(
                "[{m_idx}:a]volume={vol:.3},afade=t=in:st=0:d=1.0,afade=t=out:st={fade_out_start:.2}:d=2.0[bgraw]"
            ));
            filter_parts.push(format!(
                "[bgraw][vsc]sidechaincompress=threshold=0.03:ratio={duck_ratio:.2}:attack=120:release=600[bgduck]"
            ));
            filter_parts
                .push("[vmain][bgduck]amix=inputs=2:duration=first:normalize=0[vbgm]".to_string());
            current_voice = "[vbgm]".to_string();
        }

        if !sfx_input_indices.is_empty() {
            let mut mix_inputs = vec![current_voice];
            for (n, (s_idx, start_ms, vol)) in sfx_input_indices.iter().enumerate() {
                let tag = format!("[sfx{n}]");
                filter_parts.push(format!(
                    "[{s_idx}:a]volume={vol:.3},adelay={start_ms}|{start_ms}{tag}"
                ));
                mix_inputs.push(tag);
            }
            let count = mix_inputs.len();
            filter_parts.push(format!(
                "{}amix=inputs={count}:duration=first:normalize=0[aout]",
                mix_inputs.join("")
            ));
        } else {
            let last = filter_parts.pop().unwrap_or_default();
            filter_parts.push(last.replace("[vbgm]", "[aout]"));
        }
    }

    let video_chain = if is_video_book {
        let mut vfilters: Vec<String> = Vec::new();
        if video_bg_cover.is_some() {
            vfilters.push(
                "scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,gblur=sigma=8,eq=brightness=-0.28:saturation=0.75".to_string(),
            );
        }
        if let Some(ass) = spec.ass_path {
            vfilters.push(format!("subtitles='{}'", escape_ffmpeg_filter_path(ass)));
        }
        (!vfilters.is_empty()).then(|| vfilters.join(","))
    } else {
        None
    };

    let use_complex_video = use_complex_audio && is_video_book && video_chain.is_some();
    if use_complex_video && let Some(ref vc) = video_chain {
        filter_parts.push(format!("[{video_bg_idx}:v]{vc}[vout]"));
    }

    if !filter_parts.is_empty() {
        args.push("-filter_complex".to_string());
        args.push(filter_parts.join(";"));
    }

    if use_complex_audio {
        args.push("-map".to_string());
        args.push("[aout]".to_string());
    } else {
        args.push("-map".to_string());
        args.push("0:a".to_string());
        if let Some(vf) = voice_filter {
            args.push("-af".to_string());
            args.push(vf);
        }
    }

    args.push("-map_metadata".to_string());
    args.push("1".to_string());
    if matches!(spec.format, "m4b" | "mp3" | "opus" | "flac" | "mp4") {
        args.push("-map_chapters".to_string());
        args.push("1".to_string());
    }

    if let (Some(c_idx), Some(cover)) = (cover_input_idx, attached_cover) {
        let ext = cover
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("jpg")
            .to_ascii_lowercase();
        let vcodec = if ext == "png" { "png" } else { "mjpeg" };
        args.push("-map".to_string());
        args.push(format!("{c_idx}:v"));
        args.push("-c:v".to_string());
        args.push(vcodec.to_string());
        args.push("-disposition:v:0".to_string());
        args.push("attached_pic".to_string());
    }

    if is_video_book {
        args.push("-map".to_string());
        if use_complex_video {
            args.push("[vout]".to_string());
        } else {
            args.push(format!("{video_bg_idx}:v"));
            if let Some(ref vc) = video_chain {
                args.push("-vf".to_string());
                args.push(vc.clone());
            }
        }
        args.extend([
            "-c:v".to_string(),
            "libx264".to_string(),
            "-preset".to_string(),
            "veryfast".to_string(),
            "-tune".to_string(),
            "stillimage".to_string(),
            "-pix_fmt".to_string(),
            "yuv420p".to_string(),
            "-shortest".to_string(),
        ]);
    }

    args.push("-ar".to_string());
    args.push(spec.sample_rate.to_string());

    match spec.format {
        "m4b" => {
            args.extend([
                "-c:a".to_string(),
                "aac".to_string(),
                "-b:a".to_string(),
                format!("{}k", spec.bitrate_kbps),
                "-movflags".to_string(),
                "+faststart".to_string(),
                "-f".to_string(),
                "ipod".to_string(),
            ]);
        }
        "mp4" => {
            args.extend([
                "-c:a".to_string(),
                "aac".to_string(),
                "-b:a".to_string(),
                format!("{}k", spec.bitrate_kbps),
                "-movflags".to_string(),
                "+faststart".to_string(),
            ]);
        }
        "mp3" => {
            args.extend([
                "-c:a".to_string(),
                "libmp3lame".to_string(),
                "-b:a".to_string(),
                format!("{}k", spec.bitrate_kbps),
                "-id3v2_version".to_string(),
                "3".to_string(),
            ]);
        }
        "opus" => {
            args.extend([
                "-c:a".to_string(),
                "libopus".to_string(),
                "-b:a".to_string(),
                format!("{}k", spec.bitrate_kbps),
            ]);
        }
        "flac" => {
            args.extend(["-c:a".to_string(), "flac".to_string()]);
        }
        "wav" => {
            args.extend(["-c:a".to_string(), "pcm_s16le".to_string()]);
        }
        _ => {}
    }

    args.push(spec.output_path.to_string_lossy().to_string());
    args
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn build_final_ffmpeg_args_never_uses_deprecated_filter_complex_script() {
        let concat = Path::new("/tmp/book's dir/concat list.txt");
        let meta = Path::new("/tmp/book's dir/meta.txt");
        let cover = Path::new("/tmp/book's dir/cover.jpg");
        let music = Path::new("/tmp/book's dir/bg music.mp3");
        let ass = Path::new("/tmp/book's dir/captions:v1.ass");
        let sfx = [ResolvedSfxCue {
            path: PathBuf::from("/tmp/book's dir/sfx.wav"),
            start_ms: 1500,
            volume: 0.8,
        }];

        for fmt in ["m4b", "mp3", "opus", "flac", "wav", "mp4"] {
            let out = PathBuf::from(format!("/tmp/out.{fmt}"));
            let args = build_final_ffmpeg_args(&FinalEncodeArgs {
                concat_path: concat,
                metadata_path: meta,
                cover_path: Some(cover),
                output_path: &out,
                format: fmt,
                bitrate_kbps: 128,
                sample_rate: 48_000,
                normalize_loudness: true,
                target_lufs: -16.0,
                loudnorm_filter: None,
                music_path: Some(music),
                music_volume: 0.25,
                music_duck_pct: 65.0,
                sfx_cues: &sfx,
                ass_path: (fmt == "mp4").then_some(ass),
                total_duration_sec: 12.0,
                mastering_preset: Some("voice-warm"),
            });
            assert!(
                !args.iter().any(|a| a == "-filter_complex_script"),
                "deprecated -filter_complex_script must never be emitted for {fmt}"
            );
            let fc_pos = args
                .iter()
                .position(|a| a == "-filter_complex")
                .expect("expected inline -filter_complex");
            let fc = &args[fc_pos + 1];
            assert!(
                fc.contains("sidechaincompress="),
                "expected music ducking in filter_complex for {fmt}: {fc}"
            );
            assert!(
                fc.contains("adelay=1500|1500"),
                "expected SFX delay in filter_complex for {fmt}: {fc}"
            );
            assert!(
                fc.contains("loudnorm=I=-16.0"),
                "expected loudnorm in filter_complex for {fmt}: {fc}"
            );
            assert!(
                !fc.contains("PTS-STARTPTSloudnorm"),
                "filters must remain separated for {fmt}: {fc}"
            );
            if fmt == "mp4" {
                assert!(
                    fc.contains("subtitles='/tmp/book\\'s dir/captions\\:v1.ass'"),
                    "ASS subtitle path must escape quotes and colons: {fc}"
                );
            }
            assert_eq!(args.last().unwrap(), &out.to_string_lossy().to_string());
        }
    }

    #[test]
    fn escapes_ffmetadata_concat_and_ass_values() {
        assert_eq!(
            escape_ffmetadata_value("a=b;c#d\\e\r\nf"),
            "a\\=b\\;c\\#d\\\\e\\\nf"
        );
        assert_eq!(
            escape_concat_path(Path::new(r"C:\tmp\it's ok.wav")),
            "C:/tmp/it'\\''s ok.wav"
        );
        assert_eq!(
            escape_ffmpeg_filter_path(Path::new(r"C:\sub\a:b'c.ass")),
            r"C\:/sub/a\:b\'c.ass"
        );
        assert_eq!(
            escape_ffmpeg_filter_path(Path::new(r"D:\Books\[2026], a;b.ass")),
            r"D\:/Books/\[2026\]\, a\;b.ass"
        );
        assert_eq!(escape_ass_text("Hi\r\n{\\b1}yo"), "Hi\\N(\\b1)yo");
    }

    #[test]
    fn parses_loudnorm_stats_and_validates_bounds() {
        let stderr = r#"noise before {"input_i":"-18.4","input_tp":"-1.2","input_lra":"6.5","input_thresh":"-28.9","target_offset":"0.4"}"#;
        assert_eq!(
            parse_loudnorm_stats(stderr),
            Some((
                "-18.4".into(),
                "-1.2".into(),
                "6.5".into(),
                "-28.9".into(),
                "0.4".into()
            ))
        );
        assert!(parse_loudnorm_stats("no json here").is_none());
        assert!(validate_target_lufs(-16.0).is_ok());
        assert!(validate_target_lufs(f32::NAN).is_err());
        assert!(validate_target_lufs(-45.0).is_err());
        assert!(normalize_export_format_ext("M4B").is_ok());
        assert!(normalize_export_format_ext("exe").is_err());
    }
}
