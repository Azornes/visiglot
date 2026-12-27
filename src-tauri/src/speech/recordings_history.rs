//! Persistent dictation & audio file transcription history backed by SQLite (`rusqlite`, WAL mode)
//! with automatic one-time migration from legacy `history.json`, WAV storage, retention cleanup
//! (`3d` / `14d` / `30d` / `max_20` / `never`), re-transcription support, and `last_transcript` tracking.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use rusqlite::{Connection, OptionalExtension, params};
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
    #[serde(default)]
    pub saved: bool,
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

const SCHEMA_VERSION: i64 = 3;

fn apply_schema_migrations(conn: &mut Connection) -> rusqlite::Result<()> {
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;",
    )?;

    let current: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;

    if current < 1 {
        let tx = conn.transaction()?;
        tx.execute_batch(
            "CREATE TABLE IF NOT EXISTS recordings (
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
             );
             PRAGMA user_version = 1;",
        )?;
        tx.commit()?;
    }

    if current < 2 {
        let tx = conn.transaction()?;
        tx.execute_batch(
            "CREATE VIRTUAL TABLE IF NOT EXISTS recordings_fts USING fts5(
                 text,
                 provider,
                 language,
                 source_file,
                 content='recordings',
                 content_rowid='rowid',
                 tokenize='unicode61'
             );
             CREATE TRIGGER IF NOT EXISTS recordings_ai AFTER INSERT ON recordings BEGIN
                 INSERT INTO recordings_fts(rowid, text, provider, language, source_file)
                 VALUES (new.rowid, new.text, new.provider, new.language, COALESCE(new.source_file, ''));
             END;
             CREATE TRIGGER IF NOT EXISTS recordings_ad AFTER DELETE ON recordings BEGIN
                 INSERT INTO recordings_fts(recordings_fts, rowid, text, provider, language, source_file)
                 VALUES ('delete', old.rowid, old.text, old.provider, old.language, COALESCE(old.source_file, ''));
             END;
             CREATE TRIGGER IF NOT EXISTS recordings_au AFTER UPDATE ON recordings BEGIN
                 INSERT INTO recordings_fts(recordings_fts, rowid, text, provider, language, source_file)
                 VALUES ('delete', old.rowid, old.text, old.provider, old.language, COALESCE(old.source_file, ''));
                 INSERT INTO recordings_fts(rowid, text, provider, language, source_file)
                 VALUES (new.rowid, new.text, new.provider, new.language, COALESCE(new.source_file, ''));
             END;
             INSERT INTO recordings_fts(recordings_fts) VALUES('rebuild');
             INSERT OR REPLACE INTO meta (key, value) VALUES ('fts5_ready', '1');
             PRAGMA user_version = 2;",
        )?;
        tx.commit()?;
    }

    if current < 3 {
        let has_saved: bool = conn
            .prepare("PRAGMA table_info(recordings)")
            .and_then(|mut stmt| {
                let rows = stmt.query_map([], |r| r.get::<_, String>(1))?;
                Ok(rows.flatten().any(|name| name == "saved"))
            })
            .unwrap_or(false);
        let tx = conn.transaction()?;
        if !has_saved {
            tx.execute_batch(
                "ALTER TABLE recordings ADD COLUMN saved INTEGER NOT NULL DEFAULT 0;",
            )?;
        }
        tx.execute_batch("PRAGMA user_version = 3;")?;
        tx.commit()?;
    }

    debug_assert_eq!(SCHEMA_VERSION, 3);
    Ok(())
}

fn ensure_fts_rebuilt_once(conn: &Connection) {
    let ready: Option<String> = conn
        .query_row("SELECT value FROM meta WHERE key = 'fts5_ready'", [], |r| {
            r.get(0)
        })
        .optional()
        .ok()
        .flatten();
    if ready.as_deref() == Some("1") {
        return;
    }
    if conn
        .execute(
            "INSERT INTO recordings_fts(recordings_fts) VALUES('rebuild')",
            [],
        )
        .is_ok()
    {
        let _ = conn.execute(
            "INSERT OR REPLACE INTO meta (key, value) VALUES ('fts5_ready', '1')",
            [],
        );
    }
}

fn build_fts_match_query(raw: &str) -> Option<String> {
    let tokens: Vec<String> = raw
        .split_whitespace()
        .map(|tok| tok.replace('"', "\"\""))
        .filter(|tok| !tok.is_empty())
        .map(|tok| format!("\"{tok}\"*"))
        .collect();
    if tokens.is_empty() {
        None
    } else {
        Some(tokens.join(" AND "))
    }
}

fn format_srt_ts(ms: u64) -> String {
    let hours = ms / 3_600_000;
    let mins = (ms % 3_600_000) / 60_000;
    let secs = (ms % 60_000) / 1000;
    let millis = ms % 1000;
    format!("{hours:02}:{mins:02}:{secs:02},{millis:03}")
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
        saved: row.get::<_, i64>(9).unwrap_or(0) != 0,
    })
}

impl SpeechRecordingsManager {
    pub fn new(app_data_dir: &Path) -> Self {
        let base_dir = app_data_dir.join("speech_recordings");
        let audio_dir = base_dir.join("audio");
        let db_path = base_dir.join("history.db");
        let legacy_json = base_dir.join("history.json");
        let _ = fs::create_dir_all(&audio_dir);

        let mut conn = Connection::open(&db_path).unwrap_or_else(|err| {
            log::warn!(
                "[SpeechHistory] Failed opening SQLite DB ({err}); using in-memory fallback"
            );
            Connection::open_in_memory().expect("in-memory sqlite")
        });
        if let Err(err) = apply_schema_migrations(&mut conn) {
            log::warn!("[SpeechHistory] Failed initializing schema: {err}");
        }
        migrate_legacy_json_if_present(&conn, &legacy_json);
        ensure_fts_rebuilt_once(&conn);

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
            if let Ok(mut stmt) = conn.prepare(
                "SELECT wav_filename FROM recordings WHERE saved = 0 AND timestamp_ms < ?1",
            ) && let Ok(rows) =
                stmt.query_map(params![cutoff], |r| r.get::<_, Option<String>>(0))
            {
                for f in rows.flatten().flatten() {
                    removed_files.push(f);
                }
            }
            let _ = conn.execute(
                "DELETE FROM recordings WHERE saved = 0 AND timestamp_ms < ?1",
                params![cutoff],
            );
        }

        if let Ok(mut stmt) = conn.prepare(
            "SELECT id, wav_filename FROM recordings WHERE saved = 0 ORDER BY timestamp_ms DESC LIMIT -1 OFFSET ?1",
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
        let conn = self.conn.lock().unwrap_or_else(PoisonError::into_inner);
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
            saved: false,
        };

        conn.execute(
            "INSERT INTO recordings
             (id, timestamp_ms, wav_filename, source_file, duration_ms, provider, model, language, text, saved)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 0)",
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
        let conn = self.conn.lock().unwrap_or_else(PoisonError::into_inner);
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
            "SELECT id, timestamp_ms, wav_filename, source_file, duration_ms, provider, model, language, text, saved
             FROM recordings WHERE id = ?1",
            params![id],
            row_to_entry,
        )
        .map_err(|e| format!("Błąd odczytu zaktualizowanego nagrania: {e}"))
    }

    pub fn toggle_saved(&self, id: &str) -> Result<bool, String> {
        let conn = self.conn.lock().unwrap_or_else(PoisonError::into_inner);
        let current: Option<i64> = conn
            .query_row(
                "SELECT saved FROM recordings WHERE id = ?1",
                params![id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| format!("Błąd odczytu statusu nagrania: {e}"))?;
        let Some(cur) = current else {
            return Err("Nie znaleziono nagrania w historii".to_string());
        };
        let next = if cur == 0 { 1i64 } else { 0i64 };
        conn.execute(
            "UPDATE recordings SET saved = ?1 WHERE id = ?2",
            params![next, id],
        )
        .map_err(|e| format!("Błąd zmiany statusu przypięcia nagrania: {e}"))?;
        Ok(next != 0)
    }

    pub fn list_entries(&self) -> Vec<SpeechRecordingEntry> {
        let conn = self.conn.lock().unwrap_or_else(PoisonError::into_inner);
        let Ok(mut stmt) = conn.prepare(
            "SELECT id, timestamp_ms, wav_filename, source_file, duration_ms, provider, model, language, text, saved
             FROM recordings ORDER BY saved DESC, timestamp_ms DESC, rowid DESC",
        ) else {
            return Vec::new();
        };
        let Ok(rows) = stmt.query_map([], row_to_entry) else {
            return Vec::new();
        };
        rows.flatten().collect()
    }

    pub fn search_entries(&self, query: &str) -> Vec<SpeechRecordingEntry> {
        let trimmed = query.trim();
        if trimmed.is_empty() {
            return self.list_entries();
        }
        let conn = self.conn.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(fts_query) = build_fts_match_query(trimmed)
            && let Ok(mut stmt) = conn.prepare(
                "SELECT r.id, r.timestamp_ms, r.wav_filename, r.source_file, r.duration_ms,
                        r.provider, r.model, r.language, r.text, r.saved
                 FROM recordings_fts f
                 JOIN recordings r ON r.rowid = f.rowid
                 WHERE recordings_fts MATCH ?1
                 ORDER BY r.saved DESC, r.timestamp_ms DESC",
            )
            && let Ok(rows) = stmt.query_map(params![fts_query], row_to_entry)
        {
            return rows.flatten().collect();
        }
        let like = format!("%{}%", trimmed.to_lowercase());
        let Ok(mut stmt) = conn.prepare(
            "SELECT id, timestamp_ms, wav_filename, source_file, duration_ms, provider, model, language, text, saved
             FROM recordings
             WHERE LOWER(text) LIKE ?1
                OR LOWER(provider) LIKE ?1
                OR LOWER(language) LIKE ?1
                OR LOWER(COALESCE(source_file, '')) LIKE ?1
             ORDER BY saved DESC, timestamp_ms DESC",
        ) else {
            return Vec::new();
        };
        let Ok(rows) = stmt.query_map(params![like], row_to_entry) else {
            return Vec::new();
        };
        rows.flatten().collect()
    }

    pub fn export_entries(&self, format: &str) -> String {
        let mut entries = self.list_entries();
        entries.reverse();
        let fmt = format.trim().to_ascii_lowercase();
        if fmt == "srt" {
            let mut cursor_ms: u64 = 0;
            let mut out = Vec::with_capacity(entries.len());
            for (idx, e) in entries.iter().enumerate() {
                let dur = e.duration_ms.max(1000);
                let start = format_srt_ts(cursor_ms);
                let end = format_srt_ts(cursor_ms + dur);
                cursor_ms += dur + 200;
                out.push(format!(
                    "{}\n{} --> {}\n{}\n",
                    idx + 1,
                    start,
                    end,
                    e.text.trim()
                ));
            }
            return out.join("\n");
        }
        entries
            .iter()
            .map(|e| {
                let dur_s = (e.duration_ms as f64) / 1000.0;
                let src = e
                    .source_file
                    .as_deref()
                    .filter(|s| !s.trim().is_empty())
                    .map(|s| format!(" | {s}"))
                    .unwrap_or_default();
                format!(
                    "[{} | {} | {} | {:.1}s{}]\n{}\n",
                    e.timestamp_ms,
                    e.provider,
                    e.language,
                    dur_s,
                    src,
                    e.text.trim()
                )
            })
            .collect::<Vec<_>>()
            .join("\n")
    }

    pub fn get_entry(&self, id: &str) -> Option<SpeechRecordingEntry> {
        let conn = self.conn.lock().unwrap_or_else(PoisonError::into_inner);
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

    pub fn resolve_audio_path(&self, id: &str) -> Result<PathBuf, String> {
        let entry = self
            .get_entry(id)
            .ok_or_else(|| "Nie znaleziono nagrania".to_string())?;
        if let Some(fname) = &entry.wav_filename {
            let p = self.audio_dir.join(fname);
            if p.is_file() {
                return Ok(p);
            }
        }
        if let Some(src) = &entry.source_file {
            let p = PathBuf::from(src);
            if p.is_file() {
                return Ok(p);
            }
        }
        Err("Brak zapisanego pliku audio dla tego wpisu".to_string())
    }

    pub fn read_audio_bytes(&self, id: &str) -> Result<(Vec<u8>, String), String> {
        let p = self.resolve_audio_path(id)?;
        let bytes = fs::read(&p).map_err(|e| format!("Błąd odczytu pliku audio: {e}"))?;
        let ext = p
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("wav")
            .to_ascii_lowercase();
        Ok((bytes, ext))
    }

    pub fn delete_entry(&self, id: &str) -> Result<(), String> {
        let conn = self.conn.lock().unwrap_or_else(PoisonError::into_inner);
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
        let conn = self.conn.lock().unwrap_or_else(PoisonError::into_inner);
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
        let conn = self.conn.lock().unwrap_or_else(PoisonError::into_inner);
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
        assert_eq!(
            mgr.get_last_transcript().as_deref(),
            Some("Migrated from JSON")
        );
        assert!(!legacy_path.exists());
        assert!(base.join("history.json.migrated.bak").is_file());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn fts5_search_and_export_work_for_migrated_and_new_entries() {
        let dir = std::env::temp_dir().join(format!("visiglot_rec_fts_{}", Uuid::new_v4()));
        let mgr = SpeechRecordingsManager::new(&dir);

        mgr.record_entry(RecordSpeechEntryRequest {
            audio_bytes: None,
            audio_ext: "wav",
            source_file: Some("meeting_notes.wav".to_string()),
            duration_ms: 2500,
            provider: "cohere-transcribe",
            model: "cohere-2",
            language: "pl",
            text: "Zażółć gęślą jaźń w notatkach ze spotkania",
            save_to_history: true,
            retention: "30d",
        })
        .unwrap();
        mgr.record_entry(RecordSpeechEntryRequest {
            audio_bytes: None,
            audio_ext: "wav",
            source_file: None,
            duration_ms: 1500,
            provider: "whisper",
            model: "large-v3",
            language: "en",
            text: "Quick benchmark check for FTS5 indexing",
            save_to_history: true,
            retention: "30d",
        })
        .unwrap();

        let pl_hits = mgr.search_entries("gęślą");
        assert_eq!(pl_hits.len(), 1);
        assert_eq!(pl_hits[0].language, "pl");

        let src_hits = mgr.search_entries("meeting_notes");
        assert_eq!(src_hits.len(), 1);

        let prefix_hits = mgr.search_entries("bench");
        assert_eq!(prefix_hits.len(), 1);
        assert_eq!(prefix_hits[0].provider, "whisper");

        let srt = mgr.export_entries("srt");
        assert!(srt.contains("00:00:00,000 --> 00:00:02,500"));
        assert!(srt.contains("1\n"));
        assert!(srt.contains("2\n"));

        let txt = mgr.export_entries("txt");
        assert!(txt.contains("meeting_notes.wav"));
        assert!(txt.contains("Quick benchmark check"));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn migrates_legacy_v0_schema_to_current_user_version_and_rebuilds_fts() {
        let dir = std::env::temp_dir().join(format!("visiglot_rec_mig_{}", Uuid::new_v4()));
        let base = dir.join("speech_recordings");
        fs::create_dir_all(&base).unwrap();
        let db_path = base.join("history.db");

        {
            let legacy = Connection::open(&db_path).unwrap();
            legacy
                .execute_batch(
                    "CREATE TABLE recordings (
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
                     INSERT INTO recordings VALUES (
                         'legacy-1', 1000, NULL, 'old.wav', 1200, 'whisper', 'base', 'en', 'migrated legacy transcript'
                     );",
                )
                .unwrap();
        }

        let mgr = SpeechRecordingsManager::new(&dir);
        let ver: i64 = mgr
            .conn
            .lock()
            .unwrap()
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .unwrap();
        assert_eq!(ver, SCHEMA_VERSION);

        let hits = mgr.search_entries("migrated");
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].id, "legacy-1");
        assert!(!hits[0].saved);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn saved_entries_are_protected_from_retention_cleanup_and_sort_first() {
        let dir = std::env::temp_dir().join(format!("visiglot_rec_saved_{}", Uuid::new_v4()));
        let mgr = SpeechRecordingsManager::new(&dir);

        let pinned = mgr
            .record_entry(RecordSpeechEntryRequest {
                audio_bytes: Some(b"PINNED"),
                audio_ext: "wav",
                source_file: None,
                duration_ms: 1000,
                provider: "whisper",
                model: "base",
                language: "pl",
                text: "Ważne przypięte nagranie",
                save_to_history: true,
                retention: "max_20",
            })
            .unwrap()
            .unwrap();
        assert!(mgr.toggle_saved(&pinned.id).unwrap());

        for i in 0..25 {
            mgr.record_entry(RecordSpeechEntryRequest {
                audio_bytes: None,
                audio_ext: "wav",
                source_file: None,
                duration_ms: 500,
                provider: "whisper",
                model: "base",
                language: "pl",
                text: &format!("Regular #{i}"),
                save_to_history: true,
                retention: "max_20",
            })
            .unwrap();
        }

        let list = mgr.list_entries();
        assert_eq!(list.len(), 21);
        assert_eq!(list[0].id, pinned.id);
        assert!(list[0].saved);
        assert!(!mgr.toggle_saved(&pinned.id).unwrap());

        let _ = fs::remove_dir_all(&dir);
    }
}
