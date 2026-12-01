//! Persistent dictation & audio file transcription history with WAV storage,
//! automatic retention cleanup (`3d` / `14d` / `30d` / `max_20` / `never`),
//! re-transcription support, and in-memory tracking of the latest transcript for instant repaste.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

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

#[derive(Debug, Default, Serialize, Deserialize)]
struct RecordingsIndex {
    entries: Vec<SpeechRecordingEntry>,
    last_transcript: Option<String>,
}

pub struct SpeechRecordingsManager {
    base_dir: PathBuf,
    audio_dir: PathBuf,
    index_path: PathBuf,
    state: Mutex<RecordingsIndex>,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

impl SpeechRecordingsManager {
    pub fn new(app_data_dir: &Path) -> Self {
        let base_dir = app_data_dir.join("speech_recordings");
        let audio_dir = base_dir.join("audio");
        let index_path = base_dir.join("history.json");
        let _ = fs::create_dir_all(&audio_dir);

        let index: RecordingsIndex = fs::read_to_string(&index_path)
            .ok()
            .and_then(|raw| serde_json::from_str(&raw).ok())
            .unwrap_or_default();

        Self {
            base_dir,
            audio_dir,
            index_path,
            state: Mutex::new(index),
        }
    }

    fn persist_locked(&self, idx: &RecordingsIndex) -> Result<(), String> {
        fs::create_dir_all(&self.base_dir).map_err(|e| format!("Błąd tworzenia katalogu: {e}"))?;
        let tmp = self.index_path.with_extension("json.tmp");
        let json = serde_json::to_string_pretty(idx).map_err(|e| e.to_string())?;
        fs::write(&tmp, json).map_err(|e| format!("Błąd zapisu historii nagrań: {e}"))?;
        if self.index_path.exists() {
            let _ = fs::remove_file(&self.index_path);
        }
        fs::rename(&tmp, &self.index_path).map_err(|e| format!("Błąd zapisu indeksu: {e}"))?;
        Ok(())
    }

    fn delete_audio_file(&self, filename: Option<&str>) {
        if let Some(name) = filename {
            let trimmed = name.trim();
            if !trimmed.is_empty() {
                let _ = fs::remove_file(self.audio_dir.join(trimmed));
            }
        }
    }

    fn apply_retention_locked(&self, idx: &mut RecordingsIndex, retention: &str) {
        let rule = retention.trim().to_ascii_lowercase();
        let now = now_ms();
        let cutoff_ms: Option<u64> = match rule.as_str() {
            "3d" => Some(now.saturating_sub(3 * 24 * 3600 * 1000)),
            "14d" => Some(now.saturating_sub(14 * 24 * 3600 * 1000)),
            "30d" => Some(now.saturating_sub(30 * 24 * 3600 * 1000)),
            _ => None,
        };

        let max_count: usize = if rule == "max_20" { 20 } else { 200 };

        let mut removed = Vec::new();
        idx.entries.retain(|entry| {
            let keep = cutoff_ms.is_none_or(|c| entry.timestamp_ms >= c);
            if !keep {
                removed.push(entry.wav_filename.clone());
            }
            keep
        });

        while idx.entries.len() > max_count {
            if let Some(old) = idx.entries.pop() {
                removed.push(old.wav_filename);
            }
        }

        for fname in removed.into_iter().flatten() {
            self.delete_audio_file(Some(&fname));
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn record_entry(
        &self,
        audio_bytes: Option<&[u8]>,
        audio_ext: &str,
        source_file: Option<String>,
        duration_ms: u64,
        provider: &str,
        model: &str,
        language: &str,
        text: &str,
        save_to_history: bool,
        retention: &str,
    ) -> Result<Option<SpeechRecordingEntry>, String> {
        let mut guard = self.state.lock().unwrap();
        if !text.trim().is_empty() {
            guard.last_transcript = Some(text.trim().to_string());
        }

        if !save_to_history {
            let _ = self.persist_locked(&guard);
            return Ok(None);
        }

        let id = Uuid::new_v4().to_string();
        let ts = now_ms();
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

        guard.entries.insert(0, entry.clone());
        self.apply_retention_locked(&mut guard, retention);
        self.persist_locked(&guard)?;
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
        let mut guard = self.state.lock().unwrap();
        if !new_text.trim().is_empty() {
            guard.last_transcript = Some(new_text.trim().to_string());
        }
        let entry = guard
            .entries
            .iter_mut()
            .find(|e| e.id == id)
            .ok_or_else(|| "Nie znaleziono nagrania w historii".to_string())?;
        entry.text = new_text.to_string();
        entry.provider = provider.to_string();
        entry.model = model.to_string();
        entry.language = language.to_string();
        let cloned = entry.clone();
        self.persist_locked(&guard)?;
        Ok(cloned)
    }

    pub fn list_entries(&self) -> Vec<SpeechRecordingEntry> {
        self.state.lock().unwrap().entries.clone()
    }

    pub fn get_entry(&self, id: &str) -> Option<SpeechRecordingEntry> {
        self.state
            .lock()
            .unwrap()
            .entries
            .iter()
            .find(|e| e.id == id)
            .cloned()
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
        let mut guard = self.state.lock().unwrap();
        let mut removed_fname = None;
        guard.entries.retain(|e| {
            if e.id == id {
                removed_fname = e.wav_filename.clone();
                false
            } else {
                true
            }
        });
        self.delete_audio_file(removed_fname.as_deref());
        self.persist_locked(&guard)
    }

    pub fn clear_all(&self) -> Result<(), String> {
        let mut guard = self.state.lock().unwrap();
        let files: Vec<Option<String>> =
            guard.entries.iter().map(|e| e.wav_filename.clone()).collect();
        guard.entries.clear();
        for f in files.into_iter().flatten() {
            self.delete_audio_file(Some(&f));
        }
        self.persist_locked(&guard)
    }

    pub fn get_last_transcript(&self) -> Option<String> {
        let guard = self.state.lock().unwrap();
        guard
            .last_transcript
            .clone()
            .filter(|s| !s.trim().is_empty())
            .or_else(|| {
                guard
                    .entries
                    .iter()
                    .find(|e| !e.text.trim().is_empty())
                    .map(|e| e.text.trim().to_string())
            })
    }

    pub fn set_last_transcript(&self, text: &str) {
        if text.trim().is_empty() {
            return;
        }
        let mut guard = self.state.lock().unwrap();
        guard.last_transcript = Some(text.trim().to_string());
        let _ = self.persist_locked(&guard);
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
                .record_entry(
                    Some(dummy_wav),
                    "wav",
                    None,
                    1200,
                    "cohere-transcribe",
                    "cohere-transcribe-03-2026",
                    "pl",
                    &format!("Wpis #{i}"),
                    true,
                    "max_20",
                )
                .unwrap();
            assert!(res.is_some());
        }

        let entries = mgr.list_entries();
        assert_eq!(entries.len(), 20);
        assert_eq!(entries[0].text, "Wpis #22");
        assert_eq!(mgr.get_last_transcript().as_deref(), Some("Wpis #22"));

        let (bytes, ext) = mgr.read_audio_bytes(&entries[0].id).unwrap();
        assert_eq!(bytes, dummy_wav);
        assert_eq!(ext, "wav");

        mgr.delete_entry(&entries[0].id).unwrap();
        assert_eq!(mgr.list_entries().len(), 19);

        mgr.clear_all().unwrap();
        assert!(mgr.list_entries().is_empty());
        let _ = fs::remove_dir_all(&dir);
    }
}
