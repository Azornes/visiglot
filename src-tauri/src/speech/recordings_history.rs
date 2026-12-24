//! Persistent dictation & audio file transcription history backed by SQLite (`rusqlite`, WAL mode)
//! with automatic one-time migration from legacy `history.json`, WAV storage, retention cleanup
//! (`3d` / `14d` / `30d` / `max_20` / `never`), re-transcription support, and `last_transcript` tracking.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpeechRecordingEntry {
    pub id: String,
    pub timestamp_ms: u64,
    pub wav_filename: Option<String>,
    pub source_file: Option<String>,
    pub duration_ms: u64,
    pub provider: String,
    pub model: String,
    pub language: String,
    pub text: String,
}

#[derive(Debug, Default, Deserialize)]
struct LegacyRecordingsIndex {
    #[serde(default)]
    entries: Vec<SpeechRecordingEntry>,
    #[serde(default)]
    last_transcript: Option<String>,
}

pub struct SpeechRecordingsManager {
    audio_dir: PathBuf,
    conn: Mutex<Connection>,
}

pub struct RecordSpeechEntryRequest<'a> {
    pub audio_bytes: Option<&'a [u8]>,
    pub audio_ext: &'a str,
    pub source_file: Option<String>,
    pub duration_ms: u64,
    pub provider: &'a str,
    pub model: &'a str,
    pub language: &'a str,
    pub text: &'a str,
    pub save_to_history: bool,
    pub retention: &'a str,
}

fn init_schema(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;
         CREATE TABLE IF NOT EXISTS recordings (
             id TEXT PRIMARY KEY,
             timestamp_ms INTEGER NOT NULL,
             wav_filename TEXT,
             source_file TEXT,
             duration_ms INTEGER NOT NULL,
             provider TEXT NOT NULL,
             model TEXT NOT NULL,
             language TEXT NOT NULL,
             text TEXT NOT NULL
         );
         CREATE INDEX IF NOT EXISTS idx_recordings_ts ON recordings (timestamp_ms DESC);
         CREATE TABLE IF NOT EXISTS meta (
             key TEXT PRIMARY KEY,
             value TEXT NOT NULL
         );",
    )
}

fn migrate_legacy_json_if_present(conn: &Connection, legacy_path: &Path) {
    if !legacy_path.is_file() {
        return;
    }
    let Ok(raw) = fs::read_to_string(legacy_path) else {
        return;
    };
    let Ok(legacy) = serde_json::from_str::<LegacyRecordingsIndex>(&raw) else {
        return;
    };
    let existing_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM recordings", [], |r| r.get(0))
        .unwrap_or(0);
    if existing_count == 0 {
        for e in legacy.entries {
            let _ = conn.execute(
                "INSERT OR IGNORE INTO recordings
                 (id, timestamp_ms, wav_filename, source_file, duration_ms, provider, model, language, text)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                params![
                    e.id,
                    e.timestamp_ms as i64,
                    e.wav_filename,
                    e.source_file,
                    e.duration_ms as i64,
                    e.provider,
                    e.model,
                    e.language,
                    e.text
                ],
            );
        }
        if let Some(last) = legacy.last_transcript
            && !last.trim().is_empty()
        {
            let _ = conn.execute(
                "INSERT OR REPLACE INTO meta (key, value) VALUES ('last_transcript', ?1)",
                params![last.trim()],
            );
        }
    }
    let backup = legacy_path.with_extension("json.migrated.bak");
    let _ = fs::rename(legacy_path, backup);
}

fn row_to_entry(row: &rusqlite::Row<'_>) -> rusqlite::Result<SpeechRecordingEntry> {
    Ok(SpeechRecordingEntry {
        id: row.get(0)?,
        timestamp_ms: row.get::<_, i64>(1)?.max(0) as u64,
        wav_filename: row.get(2)?,
        source_file: row.get(3)?,
        duration_ms: row.get::<_, i64>(4)?.max(0) as u64,
        provider: row.get(5)?,
        model: row.get(6)?,
        language: row.get(7)?,
        text: row.get(8)?,
    })
}

impl SpeechRecordingsManager {
    pub fn new(app_data_dir: &Path) -> Self {
        let base_dir = app_data_dir.join("speech_recordings");
        let audio_dir = base_dir.join("audio");
        let db_path = base_dir.join("history.db");
        let legacy_json = base_dir.join("history.json");
        let _ = fs::create_dir_all(&audio_dir);

        let conn = Connection::open(&db_path).unwrap_or_else(|err| {
            log::warn!("[SpeechHistory] Failed opening SQLite DB ({err}); using in-memory fallback");
            Connection::open_in_memory().expect("in-memory sqlite")
        });
        if let Err(err) = init_schema(&conn) {
            log::warn!("[SpeechHistory] Failed initializing schema: {err}");
        }
        migrate_legacy_json_if_present(&conn, &legacy_json);

        Self {
            audio_dir,
            conn: Mutex::new(conn),
        }
    }

    fn delete_audio_file(&self, filename: Option<&str>) {
        if let Some(name) = filename {
            let trimmed = name.trim();
            if !trimmed.is_empty() {
                let _ = fs::remove_file(self.audio_dir.join(trimmed));
            }
        }
    }

    fn set_last_transcript_locked(conn: &Connection, text: &str) {
        let trimmed = text.trim();
        if trimmed.is_empty() {
            return;
        }
        let _ = conn.execute(
            "INSERT OR REPLACE INTO meta (key, value) VALUES ('last_transcript', ?1)",
            params![trimmed],
        );
    }

    fn apply_retention_locked(&self, conn: &Connection, retention: &str) {
        let rule = retention.trim().to_ascii_lowercase();
        let now = crate::runtime_utils::unix_timestamp_ms();
        let cutoff_ms: Option<i64> = match rule.as_str() {
            "3d" => Some(now.saturating_sub(3 * 24 * 3600 * 1000) as i64),
            "14d" => Some(now.saturating_sub(14 * 24 * 3600 * 1000) as i64),
            "30d" => Some(now.saturating_sub(30 * 24 * 3600 * 1000) as i64),
            _ => None,
        };

        let max_count: i64 = if rule == "max_20" { 20 } else { 200 };
        let mut removed_files: Vec<String> = Vec::new();

        if let Some(cutoff) = cutoff_ms {
            if let Ok(mut stmt) =
                conn.prepare("SELECT wav_filename FROM recordings WHERE timestamp_ms < ?1")
                && let Ok(rows) = stmt.query_map(params![cutoff], |r| r.get::<_, Option<String>>(0))
            {
                for f in rows.flatten().flatten() {
                    removed_files.push(f);
                }
            }
            let _ = conn.execute(
                "DELETE FROM recordings WHERE timestamp_ms < ?1",
                params![cutoff],
            );
        }

        if let Ok(mut stmt) = conn.prepare(
            "SELECT id, wav_filename FROM recordings ORDER BY timestamp_ms DESC LIMIT -1 OFFSET ?1",
        ) && let Ok(rows) = stmt.query_map(params![max_count], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?))
        }) {
            let victims: Vec<(String, Option<String>)> = rows.flatten().collect();
            for (vid, fname) in victims {
                if let Some(f) = fname {
                    removed_files.push(f);
                }
                let _ = conn.execute("DELETE FROM recordings WHERE id = ?1", params![vid]);
            }
        }

        for fname in removed_files {
            self.delete_audio_file(Some(&fname));
        }
    }

    pub fn record_entry(
        &self,
        req: RecordSpeechEntryRequest<'_>,
    ) -> Result<Option<SpeechRecordingEntry>, String> {
        let RecordSpeechEntryRequest {
            audio_bytes,
            audio_ext,
            source_file,
            duration_ms,
            provider,
            model,
            language,
            text,
            save_to_history,
            retention,
        } = req;
        let conn = self.conn.lock().unwrap();
        Self::set_last_transcript_locked(&conn, text);

        if !save_to_history {
            return Ok(None);
        }

        let id = Uuid::new_v4().to_string();
        let ts = crate::runtime_utils::unix_timestamp_ms();
        let ext = audio_ext.trim().trim_start_matches('.');
        let safe_ext = if ext.is_empty() { "wav" } else { ext };

        let wav_filename = if let Some(bytes) = audio_bytes
            && !bytes.is_empty()
        {
            fs::create_dir_all(&self.audio_dir).ok();
            let fname = format!("rec_{ts}_{}.{safe_ext}", &id[..8]);
            if fs::write(self.audio_dir.join(&fname), bytes).is_ok() {
                Some(fname)
            } else {
                None
            }
        } else {
            None
        };

        let entry = SpeechRecordingEntry {
            id,
            timestamp_ms: ts,
            wav_filename,
            source_file,
            duration_ms,
            provider: provider.to_string(),
            model: model.to_string(),
            language: language.to_string(),
            text: text.to_string(),
        };

        conn.execute(
            "INSERT INTO recordings
             (id, timestamp_ms, wav_filename, source_file, duration_ms, provider, model, language, text)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                entry.id,
                entry.timestamp_ms as i64,
                entry.wav_filename,
                entry.source_file,
                entry.duration_ms as i64,
                entry.provider,
                entry.model,
                entry.language,
                entry.text
            ],
        )
        .map_err(|e| format!("Błąd zapisu historii nagrań (SQLite): {e}"))?;

        self.apply_retention_locked(&conn, retention);
        Ok(Some(entry))
    }

    pub fn update_entry_text(
        &self,
        id: &str,
        new_text: &str,
        provider: &str,
        model: &str,
        language: &str,
    ) -> Result<SpeechRecordingEntry, String> {
        let conn = self.conn.lock().unwrap();
        Self::set_last_transcript_locked(&conn, new_text);
        let changed = conn
            .execute(
                "UPDATE recordings SET text = ?1, provider = ?2, model = ?3, language = ?4 WHERE id = ?5",
                params![new_text, provider, model, language, id],
            )
            .map_err(|e| format!("Błąd aktualizacji nagrania: {e}"))?;
        if changed == 0 {
            return Err("Nie znaleziono nagrania w historii".to_string());
        }
        conn.query_row(
            "SELECT id, timestamp_ms, wav_filename, source_file, duration_ms, provider, model, language, text
             FROM recordings WHERE id = ?1",
            params![id],
            row_to_entry,
        )
        .map_err(|e| format!("Błąd odczytu zaktualizowanego nagrania: {e}"))
    }

    pub fn list_entries(&self) -> Vec<SpeechRecordingEntry> {
        let conn = self.conn.lock().unwrap();
        let Ok(mut stmt) = conn.prepare(
            "SELECT id, timestamp_ms, wav_filename, source_file, duration_ms, provider, model, language, text
             FROM recordings ORDER BY timestamp_ms DESC",
        ) else {
            return Vec::new();
        };
        let Ok(rows) = stmt.query_map([], row_to_entry) else {
            return Vec::new();
        };
        rows.flatten().collect()
    }

    pub fn get_entry(&self, id: &str) -> Option<SpeechRecordingEntry> {
        let conn = self.conn.lock().unwrap();
        conn.query_row(
            "SELECT id, timestamp_ms, wav_filename, source_file, duration_ms, provider, model, language, text
             FROM recordings WHERE id = ?1",
            params![id],
            row_to_entry,
        )
        .optional()
        .ok()
        .flatten()
    }

    pub fn read_audio_bytes(&self, id: &str) -> Result<(Vec<u8>, String), String> {
        let entry = self
            .get_entry(id)
            .ok_or_else(|| "Nie znaleziono nagrania".to_string())?;
        if let Some(fname) = &entry.wav_filename {
            let p = self.audio_dir.join(fname);
            if p.is_file() {
                let bytes = fs::read(&p).map_err(|e| format!("Błąd odczytu pliku audio: {e}"))?;
                let ext = p
                    .extension()
                    .and_then(|e| e.to_str())
                    .unwrap_or("wav")
                    .to_ascii_lowercase();
                return Ok((bytes, ext));
            }
        }
        if let Some(src) = &entry.source_file {
            let p = PathBuf::from(src);
            if p.is_file() {
                let bytes = fs::read(&p).map_err(|e| format!("Błąd odczytu pliku audio: {e}"))?;
                let ext = p
                    .extension()
                    .and_then(|e| e.to_str())
                    .unwrap_or("wav")
                    .to_ascii_lowercase();
                return Ok((bytes, ext));
            }
        }
        Err("Brak zapisanego pliku audio dla tego wpisu".to_string())
    }

    pub fn delete_entry(&self, id: &str) -> Result<(), String> {
        let conn = self.conn.lock().unwrap();
        let fname: Option<String> = conn
            .query_row(
                "SELECT wav_filename FROM recordings WHERE id = ?1",
                params![id],
                |r| r.get::<_, Option<String>>(0),
            )
            .optional()
            .ok()
            .flatten()
            .flatten();
        conn.execute("DELETE FROM recordings WHERE id = ?1", params![id])
            .map_err(|e| format!("Błąd usuwania nagrania: {e}"))?;
        self.delete_audio_file(fname.as_deref());
        Ok(())
    }

    pub fn clear_all(&self) -> Result<(), String> {
        let conn = self.conn.lock().unwrap();
        if let Ok(mut stmt) = conn.prepare("SELECT wav_filename FROM recordings")
            && let Ok(rows) = stmt.query_map([], |r| r.get::<_, Option<String>>(0))
        {
            for f in rows.flatten().flatten() {
                self.delete_audio_file(Some(&f));
            }
        }
        conn.execute("DELETE FROM recordings", [])
            .map_err(|e| format!("Błąd czyszczenia historii nagrań: {e}"))?;
        Ok(())
    }

    pub fn get_last_transcript(&self) -> Option<String> {
        let conn = self.conn.lock().unwrap();
        let from_meta: Option<String> = conn
            .query_row(
                "SELECT value FROM meta WHERE key = 'last_transcript'",
                [],
                |r| r.get(0),
            )
            .optional()
            .ok()
            .flatten();
        if let Some(s) = from_meta.filter(|s| !s.trim().is_empty()) {
            return Some(s);
        }
        conn.query_row(
            "SELECT text FROM recordings WHERE TRIM(text) != '' ORDER BY timestamp_ms DESC LIMIT 1",
            [],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn records_reads_and_cleans_up_audio_with_retention() {
        let dir = std::env::temp_dir().join(format!("visiglot_rec_test_{}", Uuid::new_v4()));
        let mgr = SpeechRecordingsManager::new(&dir);
        let dummy_wav = b"RIFF....WAVEfmt ";

        for i in 0..23 {
            let res = mgr
                .record_entry(RecordSpeechEntryRequest {
                    audio_bytes: Some(dummy_wav),
                    audio_ext: "wav",
                    source_file: None,
                    duration_ms: 1200,
                    provider: "cohere-transcribe",
                    model: "cohere-transcribe-2.0",
                    language: "pl",
                    text: &format!("Wpis #{i}"),
                    save_to_history: true,
                    retention: "max_20",
                })
                .unwrap();
            assert!(res.is_some());
        }

        let entries = mgr.list_entries();
        assert_eq!(entries.len(), 20);
        let (bytes, ext) = mgr.read_audio_bytes(&entries[0].id).unwrap();
        assert_eq!(bytes, dummy_wav);
        assert_eq!(ext, "wav");
        assert_eq!(mgr.get_last_transcript().as_deref(), Some("Wpis #22"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn migrates_legacy_history_json_into_sqlite() {
        let dir = std::env::temp_dir().join(format!("visiglot_rec_mig_{}", Uuid::new_v4()));
        let base = dir.join("speech_recordings");
        fs::create_dir_all(&base).unwrap();
        let legacy = serde_json::json!({
            "entries": [{
                "id": "legacy-1",
                "timestamp_ms": 1700000000000u64,
                "wav_filename": null,
                "source_file": "sample.wav",
                "duration_ms": 2500,
                "provider": "whisper",
                "model": "base",
                "language": "pl",
                "text": "Migrated from JSON"
            }],
            "last_transcript": "Migrated from JSON"
        });
        let legacy_path = base.join("history.json");
        fs::write(&legacy_path, serde_json::to_string(&legacy).unwrap()).unwrap();

        let mgr = SpeechRecordingsManager::new(&dir);
        let list = mgr.list_entries();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].id, "legacy-1");
        assert_eq!(mgr.get_last_transcript().as_deref(), Some("Migrated from JSON"));
        assert!(!legacy_path.exists());
        assert!(base.join("history.json.migrated.bak").is_file());
        let _ = fs::remove_dir_all(&dir);
    }
}
