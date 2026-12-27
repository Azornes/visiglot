//! Background transcription job queue for audio files and history re-transcriptions.
//!
//! Runs a single dedicated worker thread that:
//! - prioritizes history re-transcriptions ahead of batch file jobs,
//! - yields between chunks whenever live microphone dictation is active,
//! - supports per-job cancellation via `AtomicBool`,
//! - emits `speech-transcription-job` status events (`queued`, `running`, `finished`, `cancelled`, `failed`).

use std::collections::{HashMap, VecDeque};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex, PoisonError};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

use crate::config::SettingsManager;
use crate::speech::SpeechManager;
use crate::speech::audio_capture::NativeAudioManager;
use crate::speech::audio_decode::decode_audio_bytes_to_mono_pcm;
use crate::speech::chunking::{MAX_CHUNK_SAMPLES, chunk_audio, join_transcripts};
use crate::speech::recordings_history::{
    RecordSpeechEntryRequest, SpeechRecordingEntry, SpeechRecordingsManager,
};
use crate::speech::transcribe_ffi::{find_runtime_dll, find_silero_vad_model};
use crate::speech::transcribe_worker::{
    ChunkTranscribeRequest, get_transcribe_supervisor, make_vad_scorer_factory,
};

const DICTATION_POLL: Duration = Duration::from_millis(200);
const MAX_CHUNK_ATTEMPTS: usize = 3;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SpeechJobKind {
    File,
    Retranscribe,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum SpeechJobStatus {
    Queued,
    Running { percent: u8 },
    Finished { text: String },
    Cancelled,
    Failed { error: String },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpeechTranscriptionJob {
    pub job_id: String,
    pub kind: SpeechJobKind,
    pub label: String,
    pub recording_id: Option<String>,
    pub status: SpeechJobStatus,
}

struct JobTask {
    job_id: String,
    kind: SpeechJobKind,
    label: String,
    file_path: Option<PathBuf>,
    recording_id: Option<String>,
    lang: String,
    provider: Option<String>,
    model_override: Option<String>,
    cancel: Arc<AtomicBool>,
}

#[derive(Default)]
struct QueueState {
    retranscribe_queue: VecDeque<JobTask>,
    file_queue: VecDeque<JobTask>,
    jobs: HashMap<String, SpeechTranscriptionJob>,
    cancels: HashMap<String, Arc<AtomicBool>>,
    started: bool,
}

pub struct SpeechJobQueue {
    state: Arc<(Mutex<QueueState>, Condvar)>,
    next_id: AtomicU64,
}

impl Default for SpeechJobQueue {
    fn default() -> Self {
        Self::new()
    }
}

impl SpeechJobQueue {
    pub fn new() -> Self {
        Self {
            state: Arc::new((Mutex::new(QueueState::default()), Condvar::new())),
            next_id: AtomicU64::new(1),
        }
    }

    fn ensure_worker(&self, app: &AppHandle) {
        let (lock, _) = &*self.state;
        let mut st = lock.lock().unwrap_or_else(PoisonError::into_inner);
        if st.started {
            return;
        }
        st.started = true;
        drop(st);

        let state_ref = Arc::clone(&self.state);
        let app_ref = app.clone();
        let _ = std::thread::Builder::new()
            .name("speech-transcription-jobs".into())
            .spawn(move || worker_loop(app_ref, state_ref));
    }

    fn enqueue(&self, app: &AppHandle, task: JobTask) -> SpeechTranscriptionJob {
        self.ensure_worker(app);
        let job = SpeechTranscriptionJob {
            job_id: task.job_id.clone(),
            kind: task.kind.clone(),
            label: task.label.clone(),
            recording_id: task.recording_id.clone(),
            status: SpeechJobStatus::Queued,
        };
        {
            let (lock, cv) = &*self.state;
            let mut st = lock.lock().unwrap_or_else(PoisonError::into_inner);
            st.cancels
                .insert(task.job_id.clone(), Arc::clone(&task.cancel));
            st.jobs.insert(task.job_id.clone(), job.clone());
            match task.kind {
                SpeechJobKind::Retranscribe => st.retranscribe_queue.push_back(task),
                SpeechJobKind::File => st.file_queue.push_back(task),
            }
            cv.notify_one();
        }
        let _ = app.emit("speech-transcription-job", &job);
        job
    }

    pub fn enqueue_file(
        &self,
        app: &AppHandle,
        file_path: PathBuf,
        lang: String,
        provider: Option<String>,
        model_override: Option<String>,
    ) -> SpeechTranscriptionJob {
        let id = format!("stt-job-{}", self.next_id.fetch_add(1, Ordering::Relaxed));
        let label = file_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("audio")
            .to_string();
        self.enqueue(
            app,
            JobTask {
                job_id: id,
                kind: SpeechJobKind::File,
                label,
                file_path: Some(file_path),
                recording_id: None,
                lang,
                provider,
                model_override,
                cancel: Arc::new(AtomicBool::new(false)),
            },
        )
    }

    pub fn enqueue_retranscribe(
        &self,
        app: &AppHandle,
        recording_id: String,
        label: String,
        lang: String,
        provider: Option<String>,
        model_override: Option<String>,
    ) -> SpeechTranscriptionJob {
        let id = format!("stt-job-{}", self.next_id.fetch_add(1, Ordering::Relaxed));
        self.enqueue(
            app,
            JobTask {
                job_id: id,
                kind: SpeechJobKind::Retranscribe,
                label,
                file_path: None,
                recording_id: Some(recording_id),
                lang,
                provider,
                model_override,
                cancel: Arc::new(AtomicBool::new(false)),
            },
        )
    }

    pub fn cancel(&self, app: &AppHandle, job_id: &str) -> bool {
        let (lock, _) = &*self.state;
        let mut st = lock.lock().unwrap_or_else(PoisonError::into_inner);
        let flag = st.cancels.get(job_id).cloned();
        let Some(flag) = flag else {
            return false;
        };
        flag.store(true, Ordering::Release);
        st.retranscribe_queue.retain(|t| t.job_id != job_id);
        st.file_queue.retain(|t| t.job_id != job_id);
        if let Some(job) = st.jobs.get_mut(job_id) {
            job.status = SpeechJobStatus::Cancelled;
            let snapshot = job.clone();
            drop(st);
            let _ = app.emit("speech-transcription-job", &snapshot);
        }
        true
    }

    pub fn list(&self) -> Vec<SpeechTranscriptionJob> {
        let (lock, _) = &*self.state;
        let st = lock.lock().unwrap_or_else(PoisonError::into_inner);
        let mut out: Vec<_> = st.jobs.values().cloned().collect();
        out.sort_by(|a, b| a.job_id.cmp(&b.job_id));
        out
    }
}

fn update_status(
    app: &AppHandle,
    state: &Arc<(Mutex<QueueState>, Condvar)>,
    job_id: &str,
    status: SpeechJobStatus,
) {
    let (lock, _) = &**state;
    let snapshot = {
        let mut st = lock.lock().unwrap_or_else(PoisonError::into_inner);
        let job = st.jobs.get_mut(job_id);
        if let Some(j) = job {
            j.status = status;
            Some(j.clone())
        } else {
            None
        }
    };
    if let Some(snap) = snapshot {
        let _ = app.emit("speech-transcription-job", &snap);
    }
}

fn wait_for_dictation_idle(app: &AppHandle, cancel: &AtomicBool) -> bool {
    while !cancel.load(Ordering::Acquire) {
        let busy = app
            .try_state::<Arc<NativeAudioManager>>()
            .is_some_and(|m| m.is_recording());
        if !busy {
            return true;
        }
        std::thread::sleep(DICTATION_POLL);
    }
    false
}

fn worker_loop(app: AppHandle, state: Arc<(Mutex<QueueState>, Condvar)>) {
    loop {
        let task = {
            let (lock, cv) = &*state;
            let mut st = lock.lock().unwrap_or_else(PoisonError::into_inner);
            loop {
                if let Some(t) = st.retranscribe_queue.pop_front() {
                    break t;
                }
                if let Some(t) = st.file_queue.pop_front() {
                    break t;
                }
                st = cv.wait(st).unwrap_or_else(PoisonError::into_inner);
            }
        };

        if task.cancel.load(Ordering::Acquire) {
            update_status(&app, &state, &task.job_id, SpeechJobStatus::Cancelled);
            continue;
        }

        update_status(
            &app,
            &state,
            &task.job_id,
            SpeechJobStatus::Running { percent: 0 },
        );
        let outcome = execute_job(&app, &state, &task);
        match outcome {
            Ok(Some(text)) => {
                update_status(
                    &app,
                    &state,
                    &task.job_id,
                    SpeechJobStatus::Finished { text },
                );
            }
            Ok(None) => {
                update_status(&app, &state, &task.job_id, SpeechJobStatus::Cancelled);
            }
            Err(error) => {
                update_status(
                    &app,
                    &state,
                    &task.job_id,
                    SpeechJobStatus::Failed { error },
                );
            }
        }
        let (lock, _) = &*state;
        lock.lock()
            .unwrap_or_else(PoisonError::into_inner)
            .cancels
            .remove(&task.job_id);
    }
}

fn execute_job(
    app: &AppHandle,
    state: &Arc<(Mutex<QueueState>, Condvar)>,
    task: &JobTask,
) -> Result<Option<String>, String> {
    let sm = app
        .try_state::<Arc<SettingsManager>>()
        .ok_or_else(|| "SettingsManager unavailable".to_string())?;
    let rec_mgr = app.try_state::<Arc<SpeechRecordingsManager>>();
    let mut speech = sm.get().speech;
    if let Some(ref p) = task.provider
        && !p.trim().is_empty()
    {
        speech.active_provider = p.trim().to_string();
    }
    if let Some(ref m) = task.model_override
        && !m.trim().is_empty()
    {
        speech.runtime_model = m.trim().to_string();
    }

    let (audio_bytes, ext, source_file) = if let Some(ref path) = task.file_path {
        let bytes = std::fs::read(path).map_err(|e| format!("Błąd odczytu pliku audio: {e}"))?;
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("wav")
            .to_ascii_lowercase();
        (bytes, ext, Some(path.to_string_lossy().to_string()))
    } else if let Some(ref rec_id) = task.recording_id {
        let rm = rec_mgr
            .as_ref()
            .ok_or_else(|| "SpeechRecordingsManager unavailable".to_string())?;
        let (bytes, ext) = rm.read_audio_bytes(rec_id)?;
        (bytes, ext, None)
    } else {
        return Err("Brak źródła audio w zadaniu transkrypcji".to_string());
    };

    if task.cancel.load(Ordering::Acquire) {
        return Ok(None);
    }

    let used_provider = speech.active_provider.clone();
    let final_text = if let Some(asr_backend) = SpeechManager::runtime_asr_backend(&used_provider)
        && asr_backend.is_transcribe_cpp()
    {
        let pcm = decode_audio_bytes_to_mono_pcm(&audio_bytes, &ext, 16_000)?;
        let model_ref = if !speech.runtime_model.trim().is_empty() {
            speech.runtime_model.trim().to_string()
        } else if asr_backend == crate::runtime_models::AsrBackend::Whisper {
            speech.whisper_model_tier.clone()
        } else {
            asr_backend.default_model_ref().to_string()
        };
        let (runtime_dir, model_path) =
            SpeechManager::resolve_runtime_gguf_for_asr(&sm, asr_backend, &model_ref)?;
        let dll_path = find_runtime_dll(runtime_dir.as_deref()).ok_or_else(|| {
            "Brak biblioteki runtime transcribe.dll — pobierz ją w Ustawieniach mowy.".to_string()
        })?;
        let silero_path = if speech.vad_backend.eq_ignore_ascii_case("earshot") {
            None
        } else {
            find_silero_vad_model(runtime_dir.as_deref())
        };
        let supervisor = get_transcribe_supervisor();
        let force_cpu = speech.local_asr_device.eq_ignore_ascii_case("cpu");
        let caps = supervisor.model_capabilities_with_device(
            runtime_dir.as_deref(),
            &model_path,
            &speech.local_asr_device,
            speech.local_asr_device_index,
        );
        let skip_chunking = !speech.long_form_chunking
            || caps
                .as_ref()
                .is_some_and(|c| c.supports_long_form || c.supports_streaming);
        let chunks = if !skip_chunking && pcm.len() > MAX_CHUNK_SAMPLES {
            chunk_audio(
                pcm,
                make_vad_scorer_factory(Some(dll_path.clone()), silero_path.clone(), 0.3, 0.5),
            )
        } else {
            vec![pcm]
        };

        let total = chunks.len().max(1);
        let mut parts = Vec::with_capacity(total);
        let mut any_vocab_prompted = false;
        for (idx, chunk) in chunks.into_iter().enumerate() {
            let mut chunk_res = None;
            for attempt in 1..=MAX_CHUNK_ATTEMPTS {
                if !wait_for_dictation_idle(app, &task.cancel) {
                    return Ok(None);
                }
                let effective_lang = supervisor.resolve_effective_language(
                    runtime_dir.as_deref(),
                    silero_path.as_deref(),
                    caps.as_ref(),
                    &chunk,
                    &task.lang,
                    &speech.preferred_languages,
                );
                let mark = supervisor.cancel_mark();
                match supervisor.transcribe_chunk_with_device_and_mark(ChunkTranscribeRequest {
                    dll_path: &dll_path,
                    model_path: &model_path,
                    pcm: &chunk,
                    lang: &effective_lang,
                    force_cpu,
                    device_index: speech.local_asr_device_index,
                    vocabulary: &speech.custom_words,
                    prompt: &speech.whisper_initial_prompt,
                    translate_to_english: speech.translate_to_english,
                    mark,
                }) {
                    Ok(res) => {
                        chunk_res = Some(res);
                        break;
                    }
                    Err(err)
                        if !task.cancel.load(Ordering::Acquire)
                            && attempt < MAX_CHUNK_ATTEMPTS
                            && err.to_ascii_lowercase().contains("anulowan") =>
                    {
                        log::debug!(
                            "[SpeechJobQueue] Chunk {}/{} interrupted by dictation cancel; retrying ({}/{MAX_CHUNK_ATTEMPTS})",
                            idx + 1,
                            total,
                            attempt
                        );
                        continue;
                    }
                    Err(err) => return Err(err),
                }
            }
            let Some(res) = chunk_res else {
                return Ok(None);
            };
            any_vocab_prompted |= res.vocabulary_prompted;
            if !res.text.trim().is_empty() {
                parts.push(res.text);
            }
            let percent = (((idx + 1) * 100) / total).min(99) as u8;
            update_status(
                app,
                state,
                &task.job_id,
                SpeechJobStatus::Running { percent },
            );
        }

        let refs: Vec<&str> = parts.iter().map(String::as_str).collect();
        let joined = join_transcripts(&refs);
        let langs = supervisor.loaded_model_languages();
        tauri::async_runtime::block_on(SpeechManager::finalize_transcript_with_languages(
            &sm,
            &joined,
            &task.lang,
            any_vocab_prompted,
            &langs,
        ))
    } else {
        if !wait_for_dictation_idle(app, &task.cancel) {
            return Ok(None);
        }
        let manager = SpeechManager::new(sm.inner().clone());
        tauri::async_runtime::block_on(manager.transcribe(
            &audio_bytes,
            &ext,
            &task.lang,
            Some(&used_provider),
        ))?
    };

    if task.cancel.load(Ordering::Acquire) {
        return Ok(None);
    }

    if let Some(rm) = rec_mgr.as_ref() {
        let used_model = if !speech.runtime_model.trim().is_empty() {
            speech.runtime_model.clone()
        } else {
            speech.whisper_model_tier.clone()
        };
        if let Some(ref rec_id) = task.recording_id {
            let _: Result<SpeechRecordingEntry, String> =
                rm.update_entry_text(rec_id, &final_text, &used_provider, &used_model, &task.lang);
        } else if !final_text.trim().is_empty() {
            let duration_ms = crate::audio::wav_duration_ms(&audio_bytes);
            let _ = rm.record_entry(RecordSpeechEntryRequest {
                audio_bytes: None,
                audio_ext: &ext,
                source_file,
                duration_ms,
                provider: &used_provider,
                model: &used_model,
                language: &task.lang,
                text: &final_text,
                save_to_history: speech.save_recordings_history,
                retention: &speech.recording_retention,
            });
        }
        crate::tray::refresh_tray(app);
    }

    Ok(Some(final_text))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn queue_prioritizes_retranscribe_ahead_of_files() {
        let state = QueueState::default();
        let make = |id: &str, kind: SpeechJobKind| JobTask {
            job_id: id.to_string(),
            kind,
            label: id.to_string(),
            file_path: None,
            recording_id: None,
            lang: "auto".to_string(),
            provider: None,
            model_override: None,
            cancel: Arc::new(AtomicBool::new(false)),
        };
        let mut st = state;
        st.file_queue.push_back(make("f1", SpeechJobKind::File));
        st.retranscribe_queue
            .push_back(make("r1", SpeechJobKind::Retranscribe));
        let first = st
            .retranscribe_queue
            .pop_front()
            .or_else(|| st.file_queue.pop_front())
            .unwrap();
        assert_eq!(first.job_id, "r1");
        let second = st
            .retranscribe_queue
            .pop_front()
            .or_else(|| st.file_queue.pop_front())
            .unwrap();
        assert_eq!(second.job_id, "f1");
    }
}
