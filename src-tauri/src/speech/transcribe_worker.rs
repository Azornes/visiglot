//! Isolated subprocess worker + supervisor for `transcribe.dll` GGUF ASR models.
//! Protects the main Visiglot process from GPU/Vulkan driver crashes or hangs,
//! enforces device-aware deadlines, supports immediate in-flight cancellation,
//! captures worker stderr diagnostics, and transparently falls back to CPU-only
//! execution when GPU fails.

use std::collections::VecDeque;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, mpsc};
use std::time::Duration;

use crate::speech::chunking::{MAX_CHUNK_SAMPLES, chunk_audio, join_transcripts};
use crate::speech::language_detection::{
    detect_spoken_language_voxlingua, speech_head, unload_langid_cache,
};
use crate::speech::post_process::echoes_vocabulary;
use crate::speech::transcribe_ffi::{
    TranscribeDeviceInfo, find_runtime_dll, is_windows_x64_emulated_on_arm64,
    unload_silero_vad_cache,
};
use crate::speech::vad::SAMPLE_RATE;

#[path = "transcribe_worker/audio_io.rs"]
mod audio_io;
#[path = "transcribe_worker/protocol.rs"]
mod protocol;
#[cfg(test)]
#[path = "transcribe_worker/tests.rs"]
mod tests;

pub use audio_io::{
    ResamplerCache, decode_wav_to_mono_at_rate, decode_wav_to_mono_at_rate_with_cache,
    encode_16khz_mono_wav, resample_mono_to_rate, resample_mono_to_rate_with_cache,
};
pub(crate) use audio_io::{make_vad_scorer_factory, open_vad_scorer};
pub use protocol::run_worker_stdio_loop;
use protocol::{WorkerReq, WorkerResp, terminate_pid, write_json_line, write_pcm};

pub const WORKER_FLAG: &str = "--transcribe-worker";
pub const CPU_ONLY_FLAG: &str = "--transcribe-cpu-only";

const LOAD_TIMEOUT: Duration = Duration::from_secs(180);
const DEVICE_PROBE_TIMEOUT: Duration = Duration::from_secs(25);
const STDERR_TAIL_LINES: usize = 64;

#[derive(Debug, Clone, Copy)]
struct Deadlines {
    call_floor: Duration,
    run_floor: Duration,
    audio_factor: f64,
}

const GPU_DEADLINES: Deadlines = Deadlines {
    call_floor: Duration::from_secs(30),
    run_floor: Duration::from_secs(60),
    audio_factor: 10.0,
};

const CPU_DEADLINES: Deadlines = Deadlines {
    call_floor: Duration::from_secs(120),
    run_floor: Duration::from_secs(300),
    audio_factor: 20.0,
};

impl Deadlines {
    fn for_device(on_gpu: bool) -> Self {
        if on_gpu { GPU_DEADLINES } else { CPU_DEADLINES }
    }

    fn audio(&self, samples: usize) -> Duration {
        self.call_floor.max(Duration::from_secs_f64(
            samples as f64 / SAMPLE_RATE as f64 * self.audio_factor,
        ))
    }

    fn run(&self, samples: usize) -> Duration {
        self.run_floor.max(self.audio(samples))
    }
}

#[derive(Debug, Clone)]
pub struct LoadedModelCaps {
    pub supports_streaming: bool,
    pub supports_long_form: bool,
    pub supports_vocabulary: bool,
    pub supports_context_prompt: bool,
    pub supports_language_detect: bool,
    pub supports_translate: bool,
    pub languages: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct BatchTranscribeResult {
    pub text: String,
    pub vocabulary_prompted: bool,
}

pub struct StreamBeginRequest<'a> {
    pub runtime_dir: Option<&'a Path>,
    pub model_path: &'a Path,
    pub lang: &'a str,
    pub device_pref: &'a str,
    pub device_index: Option<usize>,
    pub vocabulary: &'a [String],
    pub prompt: &'a str,
}

pub struct BatchTranscribeRequest<'a> {
    pub runtime_dir: Option<&'a Path>,
    pub silero_path: Option<&'a Path>,
    pub model_path: &'a Path,
    pub pcm: &'a [f32],
    pub lang: &'a str,
    pub device_pref: &'a str,
    pub device_index: Option<usize>,
    pub vocabulary: &'a [String],
    pub preferred_languages: &'a [String],
    pub prompt: &'a str,
    pub long_form_chunking: bool,
    pub translate_to_english: bool,
}

pub struct ChunkTranscribeRequest<'a> {
    pub dll_path: &'a Path,
    pub model_path: &'a Path,
    pub pcm: &'a [f32],
    pub lang: &'a str,
    pub force_cpu: bool,
    pub device_index: Option<usize>,
    pub vocabulary: &'a [String],
    pub prompt: &'a str,
    pub translate_to_english: bool,
    pub mark: u64,
}

struct WorkerLoadTarget<'a> {
    dll_path: &'a Path,
    model_path: &'a Path,
    force_cpu: bool,
    device_index: Option<usize>,
    mark: u64,
}

#[derive(Debug)]
enum WorkerCallError {
    Cancelled,
    WorkerLost(String),
    Remote(String),
}

impl WorkerCallError {
    fn is_worker_lost(&self) -> bool {
        matches!(self, Self::WorkerLost(_))
    }

    fn into_message(self) -> String {
        match self {
            Self::Cancelled => "Transkrypcja została anulowana".to_string(),
            Self::WorkerLost(m) | Self::Remote(m) => m,
        }
    }
}

struct LiveWorker {
    child: Child,
    stdin: ChildStdin,
    resp_rx: mpsc::Receiver<Result<String, String>>,
    stderr_tail: Arc<Mutex<VecDeque<String>>>,
    dll_path: PathBuf,
    model_path: PathBuf,
    backend: String,
    supports_streaming: bool,
    supports_long_form: bool,
    supports_vocabulary: bool,
    supports_context_prompt: bool,
    supports_language_detect: bool,
    supports_translate: bool,
    languages: Vec<String>,
    force_cpu: bool,
    device_index: Option<usize>,
}

impl LiveWorker {
    fn spawn(
        dll_path: &Path,
        model_path: &Path,
        force_cpu: bool,
        device_index: Option<usize>,
        cancel_epoch: &AtomicU64,
        mark: u64,
        active_pid: &AtomicU32,
    ) -> Result<Self, WorkerCallError> {
        let exe = std::env::current_exe().map_err(|e| {
            WorkerCallError::WorkerLost(format!("Nie można odczytać ścieżki aplikacji: {e}"))
        })?;
        let mut cmd = crate::runtime_utils::background_path_command(&exe);
        cmd.arg(WORKER_FLAG);
        if force_cpu {
            cmd.arg(CPU_ONLY_FLAG);
        }
        cmd.stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        let mut child = cmd.spawn().map_err(|e| {
            WorkerCallError::WorkerLost(format!("Nie udało się uruchomić workera STT: {e}"))
        })?;
        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| WorkerCallError::WorkerLost("Brak stdin workera STT".to_string()))?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| WorkerCallError::WorkerLost("Brak stdout workera STT".to_string()))?;
        let stderr = child.stderr.take();

        let (resp_tx, resp_rx) = mpsc::channel::<Result<String, String>>();
        std::thread::Builder::new()
            .name("transcribe-stdout".into())
            .spawn(move || {
                let mut reader = BufReader::new(stdout);
                let mut line = String::new();
                loop {
                    line.clear();
                    match reader.read_line(&mut line) {
                        Ok(0) => break,
                        Ok(_) => {
                            if resp_tx.send(Ok(line.clone())).is_err() {
                                break;
                            }
                        }
                        Err(e) => {
                            let _ =
                                resp_tx.send(Err(format!("Worker STT przerwał połączenie: {e}")));
                            break;
                        }
                    }
                }
            })
            .map_err(|e| {
                WorkerCallError::WorkerLost(format!("Nie udało się uruchomić wątku stdout: {e}"))
            })?;

        let stderr_tail = Arc::new(Mutex::new(VecDeque::with_capacity(STDERR_TAIL_LINES)));
        if let Some(stderr_pipe) = stderr {
            let tail_ref = Arc::clone(&stderr_tail);
            let _ = std::thread::Builder::new()
                .name("transcribe-stderr".into())
                .spawn(move || {
                    let reader = BufReader::new(stderr_pipe);
                    for line in reader.lines().map_while(Result::ok) {
                        let trimmed = line.trim();
                        if trimmed.is_empty() {
                            continue;
                        }
                        if let Ok(mut guard) = tail_ref.lock() {
                            if guard.len() >= STDERR_TAIL_LINES {
                                guard.pop_front();
                            }
                            guard.push_back(trimmed.to_string());
                        }
                    }
                });
        }

        let mut worker = Self {
            child,
            stdin,
            resp_rx,
            stderr_tail,
            dll_path: dll_path.to_path_buf(),
            model_path: model_path.to_path_buf(),
            backend: String::new(),
            supports_streaming: false,
            supports_long_form: false,
            supports_vocabulary: false,
            supports_context_prompt: false,
            supports_language_detect: false,
            supports_translate: false,
            languages: Vec::new(),
            force_cpu,
            device_index,
        };

        let resp = worker.request_with_deadline(
            &WorkerReq::Load {
                dll_path: dll_path.to_string_lossy().to_string(),
                model_path: model_path.to_string_lossy().to_string(),
                force_cpu,
                device_index,
            },
            None,
            LOAD_TIMEOUT,
            cancel_epoch,
            mark,
            active_pid,
        )?;
        match resp {
            WorkerResp::Loaded {
                backend,
                supports_streaming,
                supports_long_form,
                supports_vocabulary,
                supports_context_prompt,
                supports_language_detect,
                supports_translate,
                languages,
            } => {
                worker.backend = backend;
                worker.supports_streaming = supports_streaming;
                worker.supports_long_form = supports_long_form;
                worker.supports_vocabulary = supports_vocabulary;
                worker.supports_context_prompt = supports_context_prompt;
                worker.supports_language_detect = supports_language_detect;
                worker.supports_translate = supports_translate;
                worker.languages = languages;
                Ok(worker)
            }
            WorkerResp::Error { message } => Err(WorkerCallError::WorkerLost(message)),
            _ => Err(WorkerCallError::WorkerLost(
                "Nieoczekiwana odpowiedź podczas ładowania modelu ASR".to_string(),
            )),
        }
    }

    fn stderr_summary(&self) -> String {
        let Ok(guard) = self.stderr_tail.lock() else {
            return String::new();
        };
        if guard.is_empty() {
            return String::new();
        }
        let lines: Vec<&str> = guard
            .iter()
            .rev()
            .take(6)
            .rev()
            .map(|s| s.as_str())
            .collect();
        format!(" [stderr: {}]", lines.join(" | "))
    }

    fn request_with_deadline(
        &mut self,
        req: &WorkerReq,
        pcm: Option<&[f32]>,
        deadline: Duration,
        cancel_epoch: &AtomicU64,
        mark: u64,
        active_pid: &AtomicU32,
    ) -> Result<WorkerResp, WorkerCallError> {
        if cancel_epoch.load(Ordering::Acquire) != mark {
            return Err(WorkerCallError::Cancelled);
        }

        let pid = self.child.id();
        active_pid.store(pid, Ordering::Release);
        if cancel_epoch.load(Ordering::Acquire) != mark {
            active_pid.store(0, Ordering::Release);
            let _ = self.child.kill();
            return Err(WorkerCallError::Cancelled);
        }

        if let Err(e) = write_json_line(&mut self.stdin, req) {
            active_pid.store(0, Ordering::Release);
            return Err(WorkerCallError::WorkerLost(format!(
                "{e}{}",
                self.stderr_summary()
            )));
        }
        if let Some(samples) = pcm
            && let Err(e) = write_pcm(&mut self.stdin, samples)
        {
            active_pid.store(0, Ordering::Release);
            return Err(WorkerCallError::WorkerLost(format!(
                "{e}{}",
                self.stderr_summary()
            )));
        }

        let recv_res = self.resp_rx.recv_timeout(deadline);
        active_pid.store(0, Ordering::Release);

        if cancel_epoch.load(Ordering::Acquire) != mark {
            let _ = self.child.kill();
            return Err(WorkerCallError::Cancelled);
        }

        let line = match recv_res {
            Ok(Ok(line)) => line,
            Ok(Err(e)) => {
                return Err(WorkerCallError::WorkerLost(format!(
                    "{e}{}",
                    self.stderr_summary()
                )));
            }
            Err(mpsc::RecvTimeoutError::Timeout) => {
                let _ = self.child.kill();
                return Err(WorkerCallError::WorkerLost(format!(
                    "Worker STT przekroczył limit czasu ({:.1}s){}",
                    deadline.as_secs_f64(),
                    self.stderr_summary()
                )));
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => {
                return Err(WorkerCallError::WorkerLost(format!(
                    "Worker STT niespodziewanie zakończył działanie{}",
                    self.stderr_summary()
                )));
            }
        };

        serde_json::from_str::<WorkerResp>(line.trim()).map_err(|e| {
            WorkerCallError::WorkerLost(format!(
                "Błąd parsowania odpowiedzi workera STT: {e}{}",
                self.stderr_summary()
            ))
        })
    }

    fn matches(
        &self,
        dll_path: &Path,
        model_path: &Path,
        force_cpu: bool,
        device_index: Option<usize>,
    ) -> bool {
        self.dll_path == dll_path
            && self.model_path == model_path
            && self.force_cpu == force_cpu
            && self.device_index == device_index
    }
}

impl Drop for LiveWorker {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// Manages the persistent isolated STT worker with deadlines, immediate cancel,
/// GPU->CPU fallback, and idle unload.
pub struct TranscribeSupervisor {
    worker: Mutex<Option<LiveWorker>>,
    gpu_unavailable: AtomicBool,
    gpu_backend_error_seen: AtomicBool,
    last_activity_ms: AtomicU64,
    cancel_epoch: AtomicU64,
    active_pid: AtomicU32,
}

impl Default for TranscribeSupervisor {
    fn default() -> Self {
        Self::new()
    }
}

impl TranscribeSupervisor {
    pub fn new() -> Self {
        Self {
            worker: Mutex::new(None),
            gpu_unavailable: AtomicBool::new(false),
            gpu_backend_error_seen: AtomicBool::new(false),
            last_activity_ms: AtomicU64::new(crate::runtime_utils::unix_timestamp_ms()),
            cancel_epoch: AtomicU64::new(0),
            active_pid: AtomicU32::new(0),
        }
    }

    pub fn touch(&self) {
        self.last_activity_ms
            .store(crate::runtime_utils::unix_timestamp_ms(), Ordering::Relaxed);
    }

    pub fn retry_gpu(&self) {
        self.gpu_unavailable.store(false, Ordering::Release);
        self.gpu_backend_error_seen.store(false, Ordering::Release);
    }

    pub fn cancel_mark(&self) -> u64 {
        self.cancel_epoch.load(Ordering::Acquire)
    }

    pub fn is_cancelled_since(&self, mark: u64) -> bool {
        self.cancel_epoch.load(Ordering::Acquire) != mark
    }

    /// Cancels any in-flight or queued transcription by bumping `cancel_epoch`
    /// and immediately terminating any active worker subprocess.
    pub fn cancel(&self) {
        self.cancel_epoch.fetch_add(1, Ordering::AcqRel);
        let pid = self.active_pid.swap(0, Ordering::AcqRel);
        if pid != 0 {
            log::info!("[TranscribeSupervisor] Cancelling in-flight STT worker (pid={pid})");
            terminate_pid(pid);
        }
    }

    pub fn unload_if_idle(&self, max_idle: Duration) {
        let idle = crate::runtime_utils::unix_timestamp_ms()
            .saturating_sub(self.last_activity_ms.load(Ordering::Relaxed));
        if idle > max_idle.as_millis() as u64 {
            let mut guard = self.worker.lock().unwrap();
            if guard.is_some() {
                log::info!(
                    "[TranscribeSupervisor] Unloading idle local ASR worker after {}s",
                    idle / 1000
                );
                *guard = None;
                unload_langid_cache();
                unload_silero_vad_cache();
            }
        }
    }

    pub fn unload(&self) {
        self.cancel();
        *self.worker.lock().unwrap() = None;
        unload_langid_cache();
        unload_silero_vad_cache();
    }

    pub fn loaded_worker_summary(&self) -> Option<(String, bool, i32)> {
        let guard = self.worker.lock().ok()?;
        let w = guard.as_ref()?;
        Some((
            w.model_path.to_string_lossy().into_owned(),
            !w.force_cpu,
            w.device_index.map(|i| i as i32).unwrap_or(0),
        ))
    }

    pub fn loaded_model_supports_translate(&self) -> bool {
        let Ok(guard) = self.worker.lock() else {
            return false;
        };
        guard.as_ref().is_some_and(|w| w.supports_translate)
    }

    pub fn loaded_model_languages(&self) -> Vec<String> {
        let Ok(guard) = self.worker.lock() else {
            return Vec::new();
        };
        guard
            .as_ref()
            .map(|w| w.languages.clone())
            .unwrap_or_default()
    }

    pub fn active_worker_pid(&self) -> Option<u32> {
        let active = self.active_pid.load(Ordering::Acquire);
        if active != 0 {
            return Some(active);
        }
        let guard = self.worker.lock().ok()?;
        guard.as_ref().map(|w| w.child.id())
    }

    fn resolve_force_cpu(&self, cpu_only: bool) -> bool {
        cpu_only
            || self.gpu_unavailable.load(Ordering::Acquire)
            || is_windows_x64_emulated_on_arm64()
    }

    fn ensure_worker_with_cpu_fallback<'a>(
        &self,
        guard: &'a mut Option<LiveWorker>,
        target: WorkerLoadTarget<'_>,
        context_label: &str,
    ) -> Result<&'a mut LiveWorker, WorkerCallError> {
        let WorkerLoadTarget {
            dll_path,
            model_path,
            force_cpu,
            device_index,
            mark,
        } = target;
        let err =
            match self.ensure_worker(guard, dll_path, model_path, force_cpu, device_index, mark) {
                Ok(_) => return Ok(guard.as_mut().unwrap()),
                Err(e) => e,
            };
        if !force_cpu && err.is_worker_lost() {
            log::warn!(
                "[TranscribeSupervisor] GPU load failed{context_label} ({}), retrying on CPU",
                err.into_message()
            );
            self.gpu_unavailable.store(true, Ordering::Release);
            *guard = None;
            self.ensure_worker(guard, dll_path, model_path, true, None, mark)
        } else {
            Err(err)
        }
    }

    pub fn preload_model(
        &self,
        runtime_dir: Option<&Path>,
        model_path: &Path,
        device_pref: &str,
        device_index: Option<usize>,
    ) -> Result<(), String> {
        let dll_path = find_runtime_dll(runtime_dir).ok_or_else(|| {
            "Brak biblioteki runtime transcribe.dll — pobierz ją w Ustawieniach mowy.".to_string()
        })?;
        let force_cpu = self.resolve_force_cpu(device_pref.eq_ignore_ascii_case("cpu"));
        let mark = self.cancel_mark();
        let mut guard = self.worker.lock().unwrap();
        self.ensure_worker(
            &mut guard,
            &dll_path,
            model_path,
            force_cpu,
            device_index,
            mark,
        )
        .map(|_| ())
        .map_err(|err| err.into_message())
    }

    fn ensure_worker<'a>(
        &self,
        guard: &'a mut Option<LiveWorker>,
        dll_path: &Path,
        model_path: &Path,
        force_cpu: bool,
        device_index: Option<usize>,
        mark: u64,
    ) -> Result<&'a mut LiveWorker, WorkerCallError> {
        if self.is_cancelled_since(mark) {
            return Err(WorkerCallError::Cancelled);
        }
        let effective_force_cpu = force_cpu || is_windows_x64_emulated_on_arm64();
        let effective_device_idx = if effective_force_cpu {
            None
        } else {
            device_index
        };
        let needs_respawn = match guard.as_mut() {
            Some(w)
                if w.matches(
                    dll_path,
                    model_path,
                    effective_force_cpu,
                    effective_device_idx,
                ) =>
            {
                matches!(w.child.try_wait(), Ok(Some(_)) | Err(_))
            }
            _ => true,
        };
        if needs_respawn {
            *guard = None;
            let spawned = LiveWorker::spawn(
                dll_path,
                model_path,
                effective_force_cpu,
                effective_device_idx,
                &self.cancel_epoch,
                mark,
                &self.active_pid,
            )?;
            log::info!(
                "[TranscribeSupervisor] Loaded '{}' on backend '{}' (streaming={}, long_form={}, vocab={}, lang_detect={})",
                model_path.display(),
                spawned.backend,
                spawned.supports_streaming,
                spawned.supports_long_form,
                spawned.supports_vocabulary,
                spawned.supports_language_detect
            );
            *guard = Some(spawned);
        }
        Ok(guard.as_mut().unwrap())
    }

    /// Probes available compute devices inside a short-lived, model-less worker
    /// subprocess so a hung or crashing GPU/Vulkan driver cannot stall or crash
    /// the main Visiglot process or block queued dictation.
    pub fn list_devices(
        &self,
        runtime_dir: Option<&Path>,
        cpu_only: bool,
    ) -> Result<Vec<TranscribeDeviceInfo>, String> {
        let dll_path = find_runtime_dll(runtime_dir).ok_or_else(|| {
            "Brak biblioteki runtime transcribe.dll — pobierz ją w Ustawieniach mowy.".to_string()
        })?;
        let force_cpu = self.resolve_force_cpu(cpu_only);
        run_isolated_device_probe(&dll_path, force_cpu, DEVICE_PROBE_TIMEOUT)
    }

    pub fn model_capabilities_with_device(
        &self,
        runtime_dir: Option<&Path>,
        model_path: &Path,
        device_pref: &str,
        device_index: Option<usize>,
    ) -> Option<LoadedModelCaps> {
        let dll_path = find_runtime_dll(runtime_dir)?;
        let force_cpu = self.resolve_force_cpu(device_pref.eq_ignore_ascii_case("cpu"));
        let mark = self.cancel_mark();
        let mut guard = self.worker.lock().unwrap();
        let to_caps = |w: &LiveWorker| LoadedModelCaps {
            supports_streaming: w.supports_streaming,
            supports_long_form: w.supports_long_form,
            supports_vocabulary: w.supports_vocabulary,
            supports_context_prompt: w.supports_context_prompt,
            supports_language_detect: w.supports_language_detect,
            supports_translate: w.supports_translate,
            languages: w.languages.clone(),
        };
        self.ensure_worker_with_cpu_fallback(
            &mut guard,
            WorkerLoadTarget {
                dll_path: &dll_path,
                model_path,
                force_cpu,
                device_index,
                mark,
            },
            " during capability probe",
        )
        .ok()
        .map(|w| to_caps(w))
    }

    pub fn stream_begin(
        &self,
        runtime_dir: Option<&Path>,
        model_path: &Path,
        lang: &str,
        device_pref: &str,
        vocabulary: &[String],
    ) -> Result<bool, String> {
        self.stream_begin_with_device(StreamBeginRequest {
            runtime_dir,
            model_path,
            lang,
            device_pref,
            device_index: None,
            vocabulary,
            prompt: "",
        })
    }

    pub fn stream_begin_with_device(&self, req: StreamBeginRequest<'_>) -> Result<bool, String> {
        let StreamBeginRequest {
            runtime_dir,
            model_path,
            lang,
            device_pref,
            device_index,
            vocabulary,
            prompt,
        } = req;
        self.touch();
        let dll_path = find_runtime_dll(runtime_dir).ok_or_else(|| {
            "Brak biblioteki runtime transcribe.dll — pobierz ją w Ustawieniach mowy.".to_string()
        })?;
        let force_cpu = self.resolve_force_cpu(device_pref.eq_ignore_ascii_case("cpu"));
        let mark = self.cancel_mark();

        let mut guard = self.worker.lock().unwrap();
        let worker = self
            .ensure_worker_with_cpu_fallback(
                &mut guard,
                WorkerLoadTarget {
                    dll_path: &dll_path,
                    model_path,
                    force_cpu,
                    device_index,
                    mark,
                },
                "",
            )
            .map_err(WorkerCallError::into_message)?;
        if !worker.supports_streaming {
            return Ok(false);
        }
        let deadline = Deadlines::for_device(!worker.force_cpu).call_floor;
        let resp = worker
            .request_with_deadline(
                &WorkerReq::StreamBegin {
                    lang: lang.to_string(),
                    vocabulary: if worker.supports_vocabulary {
                        vocabulary.to_vec()
                    } else {
                        Vec::new()
                    },
                    prompt: if worker.supports_context_prompt {
                        prompt.trim().to_string()
                    } else {
                        String::new()
                    },
                },
                None,
                deadline,
                &self.cancel_epoch,
                mark,
                &self.active_pid,
            )
            .map_err(WorkerCallError::into_message)?;
        match resp {
            WorkerResp::Ok => Ok(true),
            WorkerResp::Error { message } => Err(message),
            _ => Err("Nieoczekiwana odpowiedź stream_begin".to_string()),
        }
    }

    pub fn stream_feed(&self, pcm: &[f32]) -> Result<Option<(String, String)>, String> {
        self.touch();
        let mark = self.cancel_mark();
        let mut guard = self.worker.lock().unwrap();
        let Some(worker) = guard.as_mut() else {
            return Ok(None);
        };
        let deadline = Deadlines::for_device(!worker.force_cpu).audio(pcm.len());
        let resp = worker
            .request_with_deadline(
                &WorkerReq::StreamFeed {
                    n_samples: pcm.len(),
                },
                Some(pcm),
                deadline,
                &self.cancel_epoch,
                mark,
                &self.active_pid,
            )
            .map_err(WorkerCallError::into_message)?;
        match resp {
            WorkerResp::StreamUpdate {
                committed,
                tentative,
            } => Ok(Some((committed, tentative))),
            WorkerResp::Ok => Ok(None),
            WorkerResp::Error { message } => Err(message),
            _ => Ok(None),
        }
    }

    pub fn stream_finalize(&self) -> Result<(String, Option<String>, bool), String> {
        self.touch();
        let mark = self.cancel_mark();
        let mut guard = self.worker.lock().unwrap();
        let Some(worker) = guard.as_mut() else {
            return Err("Worker streamingu nie jest aktywny".to_string());
        };
        let vocab_supported = worker.supports_vocabulary;
        let deadline = Deadlines::for_device(!worker.force_cpu).call_floor;
        let resp = worker
            .request_with_deadline(
                &WorkerReq::StreamFinalize,
                None,
                deadline,
                &self.cancel_epoch,
                mark,
                &self.active_pid,
            )
            .map_err(WorkerCallError::into_message)?;
        match resp {
            WorkerResp::Transcript {
                text,
                detected_language,
            } => Ok((text, detected_language, vocab_supported)),
            WorkerResp::Error { message } => Err(message),
            _ => Err("Nieoczekiwana odpowiedź stream_finalize".to_string()),
        }
    }

    pub fn stream_reset(&self) {
        if let Ok(mut guard) = self.worker.lock()
            && let Some(worker) = guard.as_mut()
        {
            let mark = self.cancel_mark();
            let _ = worker.request_with_deadline(
                &WorkerReq::StreamReset,
                None,
                Duration::from_secs(5),
                &self.cancel_epoch,
                mark,
                &self.active_pid,
            );
        }
    }

    fn canonical_lang_key(code: &str) -> &str {
        let base = code.trim().split(['-', '_']).next().unwrap_or("");
        if base.eq_ignore_ascii_case("iw") {
            "he"
        } else {
            base
        }
    }

    fn language_supported(caps: Option<&LoadedModelCaps>, code: &str) -> bool {
        let Some(c) = caps else {
            return true;
        };
        if c.languages.is_empty() {
            return true;
        }
        let key = Self::canonical_lang_key(code);
        c.languages.iter().any(|l| {
            l.eq_ignore_ascii_case(code) || Self::canonical_lang_key(l).eq_ignore_ascii_case(key)
        })
    }

    /// Resolves the language hint before a live streaming session starts (no audio yet).
    pub fn resolve_streaming_language(
        caps: &LoadedModelCaps,
        lang: &str,
        preferred_languages: &[String],
    ) -> String {
        let trimmed = lang.trim();
        if !trimmed.is_empty() && !trimmed.eq_ignore_ascii_case("auto") {
            return trimmed.to_string();
        }
        if caps.languages.len() == 1 {
            return caps.languages[0].clone();
        }
        let matching: Vec<&String> = preferred_languages
            .iter()
            .filter(|p| !p.trim().is_empty() && Self::language_supported(Some(caps), p))
            .collect();
        if matching.len() == 1 {
            return matching[0].clone();
        }
        if !caps.supports_language_detect
            && let Some(first) = matching.first()
        {
            return (*first).clone();
        }
        "auto".to_string()
    }

    /// Resolves spoken language for `auto` runs using cached Silero VAD + VoxLingua107
    /// constrained by `preferred_languages` and the loaded model's supported languages.
    pub fn resolve_effective_language(
        &self,
        runtime_dir: Option<&Path>,
        silero_path: Option<&Path>,
        caps: Option<&LoadedModelCaps>,
        pcm: &[f32],
        lang: &str,
        preferred_languages: &[String],
    ) -> String {
        let trimmed = lang.trim();
        let is_auto = trimmed.is_empty() || trimmed.eq_ignore_ascii_case("auto");
        if !is_auto {
            return trimmed.to_string();
        }

        if let Some(c) = caps
            && c.languages.len() == 1
        {
            return c.languages[0].clone();
        }

        let matching_prefs: Vec<String> = preferred_languages
            .iter()
            .filter(|p| !p.trim().is_empty() && Self::language_supported(caps, p))
            .cloned()
            .collect();

        if matching_prefs.len() == 1 && !caps.is_some_and(|c| c.supports_language_detect) {
            return matching_prefs[0].clone();
        }

        if !caps.is_some_and(|c| c.supports_language_detect) || !matching_prefs.is_empty() {
            let dll_opt = find_runtime_dll(runtime_dir);
            let speech_slice = {
                let target = SAMPLE_RATE * 5;
                let (mut vad, _) = open_vad_scorer(dll_opt.as_deref(), silero_path, 0.3, 0.5);
                let mut collected = speech_head(&mut *vad, pcm, target).unwrap_or_default();
                if collected.len() < SAMPLE_RATE / 2 && !pcm.is_empty() {
                    collected = pcm[..pcm.len().min(target)].to_vec();
                }
                collected
            };

            let allowed: Vec<String> = matching_prefs
                .iter()
                .map(|p| {
                    let base = Self::canonical_lang_key(p);
                    if base.eq_ignore_ascii_case("he") {
                        "iw".to_string()
                    } else {
                        p.clone()
                    }
                })
                .collect();

            if let Some((det_code, _prob)) =
                detect_spoken_language_voxlingua(runtime_dir, &speech_slice, &allowed)
            {
                let normalized = if det_code.eq_ignore_ascii_case("iw") {
                    "he".to_string()
                } else {
                    det_code
                };
                if Self::language_supported(caps, &normalized) {
                    return normalized;
                }
            } else if matching_prefs.len() == 1 {
                return matching_prefs[0].clone();
            } else if let Some(first) = matching_prefs.first()
                && !caps.is_some_and(|c| c.supports_language_detect)
            {
                return first.clone();
            }
        }

        "auto".to_string()
    }

    /// Runs batch transcription with optional GPU device index, VoxLingua107 auto language
    /// detection (constrained by `preferred_languages`), context prompt, and VAD-guided chunking.
    pub fn transcribe_pcm_with_options(
        &self,
        req: BatchTranscribeRequest<'_>,
    ) -> Result<BatchTranscribeResult, String> {
        let BatchTranscribeRequest {
            runtime_dir,
            silero_path,
            model_path,
            pcm,
            lang,
            device_pref,
            device_index,
            vocabulary,
            preferred_languages,
            prompt,
            long_form_chunking,
            translate_to_english,
        } = req;
        self.touch();
        if pcm.is_empty() {
            return Ok(BatchTranscribeResult {
                text: String::new(),
                vocabulary_prompted: false,
            });
        }
        let mark = self.cancel_mark();
        let dll_path = find_runtime_dll(runtime_dir).ok_or_else(|| {
            "Brak biblioteki runtime transcribe.dll — pobierz ją w Ustawieniach mowy.".to_string()
        })?;
        let force_cpu = self.resolve_force_cpu(device_pref.eq_ignore_ascii_case("cpu"));

        let caps =
            self.model_capabilities_with_device(runtime_dir, model_path, device_pref, device_index);
        let skip_chunking = !long_form_chunking
            || caps
                .as_ref()
                .is_some_and(|c| c.supports_long_form || c.supports_streaming);

        let effective_lang = self.resolve_effective_language(
            runtime_dir,
            silero_path,
            caps.as_ref(),
            pcm,
            lang,
            preferred_languages,
        );

        let chunks: Vec<Vec<f32>> = if !skip_chunking && pcm.len() > MAX_CHUNK_SAMPLES {
            chunk_audio(
                pcm.to_vec(),
                make_vad_scorer_factory(
                    Some(dll_path.clone()),
                    silero_path.map(|p| p.to_path_buf()),
                    0.3,
                    0.5,
                ),
            )
        } else {
            vec![pcm.to_vec()]
        };

        let mut parts = Vec::with_capacity(chunks.len());
        let mut any_vocab_prompted = false;
        for chunk in chunks {
            if self.is_cancelled_since(mark) {
                return Err("Transkrypcja została anulowana".to_string());
            }
            let chunk_res = self.transcribe_chunk_with_device_and_mark(ChunkTranscribeRequest {
                dll_path: &dll_path,
                model_path,
                pcm: &chunk,
                lang: &effective_lang,
                force_cpu,
                device_index,
                vocabulary,
                prompt,
                translate_to_english,
                mark,
            })?;
            any_vocab_prompted |= chunk_res.vocabulary_prompted;
            if !chunk_res.text.trim().is_empty() {
                parts.push(chunk_res.text);
            }
        }
        let refs: Vec<&str> = parts.iter().map(|s| s.as_str()).collect();
        Ok(BatchTranscribeResult {
            text: join_transcripts(&refs),
            vocabulary_prompted: any_vocab_prompted,
        })
    }

    pub fn transcribe_chunk_with_device_and_mark(
        &self,
        req: ChunkTranscribeRequest<'_>,
    ) -> Result<BatchTranscribeResult, String> {
        let ChunkTranscribeRequest {
            dll_path,
            model_path,
            pcm,
            lang,
            force_cpu,
            device_index,
            vocabulary,
            prompt,
            translate_to_english,
            mark,
        } = req;
        let attempt =
            |cpu_flag: bool| -> Result<(BatchTranscribeResult, bool), (WorkerCallError, bool)> {
                let mut guard = self.worker.lock().unwrap();
                let worker_was_alive = guard.is_some();
                let eff_dev = if cpu_flag { None } else { device_index };
                let worker = self
                    .ensure_worker(&mut guard, dll_path, model_path, cpu_flag, eff_dev, mark)
                    .map_err(|e| (e, false))?;
                let uses_vocab = worker.supports_vocabulary && !vocabulary.is_empty();
                let eff_prompt = if worker.supports_context_prompt {
                    prompt.trim().to_string()
                } else {
                    String::new()
                };
                let deadline = Deadlines::for_device(!worker.force_cpu).run(pcm.len());
                let resp = worker
                    .request_with_deadline(
                        &WorkerReq::TranscribeBatch {
                            n_samples: pcm.len(),
                            lang: lang.to_string(),
                            vocabulary: if uses_vocab {
                                vocabulary.to_vec()
                            } else {
                                Vec::new()
                            },
                            prompt: eff_prompt,
                            translate_to_english: translate_to_english && worker.supports_translate,
                        },
                        Some(pcm),
                        deadline,
                        &self.cancel_epoch,
                        mark,
                        &self.active_pid,
                    )
                    .map_err(|e| (e, worker_was_alive))?;
                match resp {
                    WorkerResp::Transcript { text, .. } => {
                        let final_text = if uses_vocab && echoes_vocabulary(&text, vocabulary) {
                            String::new()
                        } else {
                            text
                        };
                        Ok((
                            BatchTranscribeResult {
                                text: final_text,
                                vocabulary_prompted: uses_vocab,
                            },
                            !worker.force_cpu,
                        ))
                    }
                    WorkerResp::Error { message } => Err((WorkerCallError::Remote(message), false)),
                    _ => Err((
                        WorkerCallError::WorkerLost(
                            "Nieoczekiwana odpowiedź transkrypcji".to_string(),
                        ),
                        worker_was_alive,
                    )),
                }
            };

        match attempt(force_cpu) {
            Ok((res, ran_on_gpu)) => {
                if ran_on_gpu {
                    self.gpu_backend_error_seen.store(false, Ordering::Release);
                }
                Ok(res)
            }
            Err((err, was_alive)) if !force_cpu && err.is_worker_lost() => {
                // First runtime failure on GPU may be a transient driver reset; restart GPU worker once
                // before marking GPU unavailable and falling back to CPU.
                if was_alive && !self.gpu_backend_error_seen.swap(true, Ordering::AcqRel) {
                    log::warn!(
                        "[TranscribeSupervisor] Transient GPU worker failure ({}); retrying once on GPU",
                        err.into_message()
                    );
                    *self.worker.lock().unwrap() = None;
                    match attempt(false) {
                        Ok((res, ran_on_gpu)) => {
                            if ran_on_gpu {
                                self.gpu_backend_error_seen.store(false, Ordering::Release);
                            }
                            return Ok(res);
                        }
                        Err((retry_err, _)) if retry_err.is_worker_lost() => {
                            log::warn!(
                                "[TranscribeSupervisor] Second GPU attempt failed ({}); falling back to CPU",
                                retry_err.into_message()
                            );
                        }
                        Err((retry_err, _)) => return Err(retry_err.into_message()),
                    }
                } else {
                    log::warn!(
                        "[TranscribeSupervisor] GPU attempt failed ({}); falling back to CPU",
                        err.into_message()
                    );
                }
                self.gpu_unavailable.store(true, Ordering::Release);
                *self.worker.lock().unwrap() = None;
                attempt(true)
                    .map(|(res, _)| res)
                    .map_err(|(e, _)| e.into_message())
            }
            Err((err, _)) => Err(err.into_message()),
        }
    }
}

fn run_isolated_device_probe(
    dll_path: &Path,
    force_cpu: bool,
    timeout: Duration,
) -> Result<Vec<TranscribeDeviceInfo>, String> {
    struct ProbeGuard(Child);
    impl Drop for ProbeGuard {
        fn drop(&mut self) {
            let _ = self.0.kill();
            let _ = self.0.wait();
        }
    }

    let exe = std::env::current_exe()
        .map_err(|e| format!("Nie można odczytać ścieżki aplikacji: {e}"))?;
    let mut cmd = crate::runtime_utils::background_path_command(&exe);
    cmd.arg(WORKER_FLAG);
    if force_cpu {
        cmd.arg(CPU_ONLY_FLAG);
    }
    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Nie udało się uruchomić workera sondowania urządzeń ASR: {e}"))?;
    let mut stdin = child
        .stdin
        .take()
        .ok_or_else(|| "Brak stdin workera sondowania urządzeń ASR".to_string())?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Brak stdout workera sondowania urządzeń ASR".to_string())?;
    let stderr = child.stderr.take();
    let _guard = ProbeGuard(child);

    let (resp_tx, resp_rx) = mpsc::channel::<Result<String, String>>();
    let _ = std::thread::Builder::new()
        .name("transcribe-probe-stdout".into())
        .spawn(move || {
            let mut reader = BufReader::new(stdout);
            let mut line = String::new();
            match reader.read_line(&mut line) {
                Ok(0) => {}
                Ok(_) => {
                    let _ = resp_tx.send(Ok(line));
                }
                Err(e) => {
                    let _ = resp_tx.send(Err(format!("Błąd odczytu stdout sondy ASR: {e}")));
                }
            }
        });

    let stderr_tail = Arc::new(Mutex::new(VecDeque::<String>::with_capacity(16)));
    if let Some(stderr_pipe) = stderr {
        let tail_ref = Arc::clone(&stderr_tail);
        let _ = std::thread::Builder::new()
            .name("transcribe-probe-stderr".into())
            .spawn(move || {
                let reader = BufReader::new(stderr_pipe);
                for line in reader.lines().map_while(Result::ok) {
                    let trimmed = line.trim();
                    if trimmed.is_empty() {
                        continue;
                    }
                    if let Ok(mut guard) = tail_ref.lock() {
                        if guard.len() >= 16 {
                            guard.pop_front();
                        }
                        guard.push_back(trimmed.to_string());
                    }
                }
            });
    }

    let stderr_note = || -> String {
        let Ok(guard) = stderr_tail.lock() else {
            return String::new();
        };
        if guard.is_empty() {
            String::new()
        } else {
            let lines: Vec<&str> = guard
                .iter()
                .rev()
                .take(4)
                .rev()
                .map(String::as_str)
                .collect();
            format!(" [stderr: {}]", lines.join(" | "))
        }
    };

    write_json_line(
        &mut stdin,
        &WorkerReq::ListDevices {
            dll_path: dll_path.to_string_lossy().to_string(),
            force_cpu,
        },
    )
    .map_err(|e| format!("{e}{}", stderr_note()))?;
    drop(stdin);

    let line = match resp_rx.recv_timeout(timeout) {
        Ok(Ok(l)) => l,
        Ok(Err(e)) => return Err(format!("{e}{}", stderr_note())),
        Err(mpsc::RecvTimeoutError::Timeout) => {
            return Err(format!(
                "Sondowanie urządzeń ASR przekroczyło limit czasu ({:.1}s){}",
                timeout.as_secs_f64(),
                stderr_note()
            ));
        }
        Err(mpsc::RecvTimeoutError::Disconnected) => {
            return Err(format!(
                "Worker sondowania urządzeń ASR niespodziewanie zakończył działanie{}",
                stderr_note()
            ));
        }
    };

    let resp: WorkerResp = serde_json::from_str(line.trim()).map_err(|e| {
        format!(
            "Błąd parsowania odpowiedzi sondowania urządzeń ASR: {e}{}",
            stderr_note()
        )
    })?;
    match resp {
        WorkerResp::Devices { devices } => Ok(devices),
        WorkerResp::Error { message } => Err(message),
        _ => Err("Nieoczekiwana odpowiedź sondowania urządzeń ASR".to_string()),
    }
}

static GLOBAL_SUPERVISOR: std::sync::OnceLock<Arc<TranscribeSupervisor>> =
    std::sync::OnceLock::new();

pub fn get_transcribe_supervisor() -> &'static Arc<TranscribeSupervisor> {
    GLOBAL_SUPERVISOR.get_or_init(|| Arc::new(TranscribeSupervisor::new()))
}
