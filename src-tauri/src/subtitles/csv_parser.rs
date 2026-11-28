use std::fs::File;
use std::io::{BufWriter, Write};
use std::path::Path;

use crate::subtitles::models::SubtitleEntry;

pub struct CsvParser;

fn csv_escape(field: &str) -> String {
    let needs_quotes = field.contains([',', '"', '\n', '\r']);
    if !needs_quotes {
        return field.to_string();
    }
    let escaped = field.replace('"', "\"\"");
    format!("\"{escaped}\"")
}

fn write_csv_row<W: Write>(writer: &mut W, columns: &[&str]) -> Result<(), String> {
    let line = columns
        .iter()
        .map(|col| csv_escape(col))
        .collect::<Vec<_>>()
        .join(",");
    writeln!(writer, "{line}").map_err(|e| format!("Failed writing CSV row: {e}"))
}

impl CsvParser {
    /// Exports subtitle & dubbing metadata rows as an UTF-8 RFC-4180 CSV file.
    pub fn write_csv<P: AsRef<Path>>(
        path: P,
        entries: &[SubtitleEntry],
        use_translated: bool,
    ) -> Result<(), String> {
        let file = File::create(path.as_ref())
            .map_err(|e| format!("Cannot create CSV file: {e}"))?;
        let mut writer = BufWriter::new(file);

        write_csv_row(
            &mut writer,
            &[
                "Index",
                "Start",
                "End",
                "Original",
                "Translation",
                "ActiveText",
                "Speaker",
                "Voice",
                "Status",
                "Audio",
                "AudioDuration",
                "TimingQuality",
                "Lufs",
                "AsrScore",
            ],
        )?;

        for entry in entries {
            let active_text = if use_translated && entry.is_translated && !entry.translated_text.trim().is_empty() {
                entry.translated_text.as_str()
            } else {
                entry.original_text.as_str()
            };
            let idx = entry.index.to_string();
            let dur = entry
                .audio_duration
                .map(|d| format!("{d:.3}"))
                .unwrap_or_default();
            let lufs = entry
                .audio_lufs
                .map(|v| format!("{v:.1}"))
                .unwrap_or_default();
            let asr = entry
                .verification_score
                .map(|v| format!("{:.1}%", v * 100.0))
                .unwrap_or_default();

            write_csv_row(
                &mut writer,
                &[
                    &idx,
                    &entry.start_time,
                    &entry.end_time,
                    &entry.original_text,
                    &entry.translated_text,
                    active_text,
                    entry.speaker.as_deref().unwrap_or(""),
                    entry.voice_name.as_deref().unwrap_or(""),
                    entry.dub_status.as_deref().unwrap_or(""),
                    entry.audio_file.as_deref().unwrap_or(""),
                    &dur,
                    entry.timing_quality.as_deref().unwrap_or(""),
                    &lufs,
                    &asr,
                ],
            )?;
        }

        writer
            .flush()
            .map_err(|e| format!("Failed flushing CSV file: {e}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_rfc4180_csv_with_quotes_and_dubbing_columns() {
        let dir = tempfile::tempdir().expect("temp csv dir");
        let path = dir.path().join("dubbing.csv");
        let mut entry = SubtitleEntry::new(
            1,
            "00:00:01,000".into(),
            "00:00:03,000".into(),
            1000,
            3000,
            "Hello, \"world\"".into(),
        );
        entry.translated_text = "Witaj, \"świecie\"".into();
        entry.is_translated = true;
        entry.speaker = Some("Narrator".into());
        entry.voice_name = Some("Kore".into());
        entry.dub_status = Some("completed".into());
        entry.audio_duration = Some(1.75);
        entry.timing_quality = Some("fits".into());
        entry.audio_lufs = Some(-16.2);
        entry.verification_score = Some(0.95);

        CsvParser::write_csv(&path, &[entry], true).expect("write csv");
        let csv = std::fs::read_to_string(&path).expect("read csv");
        assert!(csv.starts_with("Index,Start,End,Original,Translation,ActiveText,Speaker,Voice"));
        assert!(csv.contains("\"Hello, \"\"world\"\"\""));
        assert!(csv.contains("\"Witaj, \"\"świecie\"\"\""));
        assert!(csv.contains("Narrator,Kore,completed,,1.750,fits,-16.2,95.0%"));
    }
}
