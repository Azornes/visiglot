//! Isolated subprocess worker + supervisor for `transcribe.dll` GGUF ASR models.
//! Protects the main Visiglot process from GPU/Vulkan driver crashes or hangs,
//! enforces device-aware deadlines, supports immediate in-flight cancellation,
//! captures worker stderr diagnostics, and transparently falls back to CPU-only
//! execution when GPU fails.

use std::collections::VecDeque;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::Duration;

use rubato::audioadapter_buffers::direct::InterleavedSlice;
use rubato::{Fft, FixedSync, Indexing, Resampler};
use serde::{Deserialize, Serialize};

use crate::speech::chunking::{chunk_audio, join_transcripts, MAX_CHUNK_SAMPLES};
use crate::speech::language_detection::{
    detect_spoken_language_voxlingua, speech_head, unload_langid_cache,
};
use crate::speech::post_process::echoes_vocabulary;
use crate::speech::transcribe_ffi::{
    find_runtime_dll, is_windows_x64_emulated_on_arm64, list_transcribe_devices,
    unload_silero_vad_cache, SileroVadLease, TranscribeDeviceInfo, TranscribeHandle,
};
use crate::speech::vad::{EarshotVad, SpeechScorer, SAMPLE_RATE};

pub const WORKER_FLAG: &str = "--transcribe-worker";
pub const CPU_ONLY_FLAG: &str = "--transcribe-cpu-only";

const LOAD_TIMEOUT: Duration = Duration::from_secs(180);
const STDERR_TAIL_LINES: usize = 64;
const RESAMPLER_CHUNK_FRAMES: usize = 1024;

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
        if on_gpu {
            GPU_DEADLINES
        } else {
            CPU_DEADLINES
        }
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
    pub languages: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct BatchTranscribeResult {
    pub text: String,
    pub vocabulary_prompted: bool,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "cmd", rename_all = "snake_case")]
enum WorkerReq {
    Load {
        dll_path: String,
        model_path: String,
        force_cpu: bool,
        #[serde(default)]
        device_index: Option<usize>,
    },
    TranscribeBatch {
        n_samples: usize,
        lang: String,
        vocabulary: Vec<String>,
        #[serde(default)]
        prompt: String,
    },
    StreamBegin {
        lang: String,
        vocabulary: Vec<String>,
        #[serde(default)]
        prompt: String,
    },
    StreamFeed {
        n_samples: usize,
    },
    StreamFinalize,
    StreamReset,
    Ping,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum WorkerResp {
    Loaded {
        backend: String,
        supports_streaming: bool,
        supports_long_form: bool,
        supports_vocabulary: bool,
        #[serde(default)]
        supports_context_prompt: bool,
        #[serde(default)]
        supports_language_detect: bool,
        #[serde(default)]
        languages: Vec<String>,
    },
    Transcript {
        text: String,
        detected_language: Option<String>,
    },
    StreamUpdate {
        committed: String,
        tentative: String,
    },
    Ok,
    Error {
        message: String,
    },
}

fn write_json_line<W: Write, T: Serialize>(w: &mut W, msg: &T) -> Result<(), String> {
    let json = serde_json::to_string(msg).map_err(|e| e.to_string())?;
    w.write_all(json.as_bytes()).map_err(|e| e.to_string())?;
    w.write_all(b"\n").map_err(|e| e.to_string())?;
    w.flush().map_err(|e| e.to_string())
}

fn write_pcm<W: Write>(w: &mut W, pcm: &[f32]) -> Result<(), String> {
    let bytes = unsafe {
        std::slice::from_raw_parts(pcm.as_ptr() as *const u8, std::mem::size_of_val(pcm))
    };
    w.write_all(bytes).map_err(|e| e.to_string())?;
    w.flush().map_err(|e| e.to_string())
}

fn read_pcm<R: Read>(r: &mut R, n_samples: usize) -> Result<Vec<f32>, String> {
    let mut bytes = vec![0u8; n_samples * 4];
    r.read_exact(&mut bytes).map_err(|e| e.to_string())?;
    let mut pcm = Vec::with_capacity(n_samples);
    for chunk in bytes.chunks_exact(4) {
        pcm.push(f32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]));
    }
    Ok(pcm)
}

#[cfg(windows)]
fn terminate_pid(pid: u32) {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{OpenProcess, TerminateProcess, PROCESS_TERMINATE};
    if pid == 0 {
        return;
    }
    unsafe {
        if let Ok(handle) = OpenProcess(PROCESS_TERMINATE, false, pid) {
            let _ = TerminateProcess(handle, 1);
            let _ = CloseHandle(handle);
        }
    }
}

#[cfg(not(windows))]
fn terminate_pid(pid: u32) {
    if pid == 0 {
        return;
    }
    let _ = Command::new("kill").args(["-9", &pid.to_string()]).output();
}

/// Entrypoint when `Visiglot.exe --transcribe-worker` is spawned.
pub fn run_worker_stdio_loop() -> i32 {
    let cpu_only = std::env::args().any(|a| a == CPU_ONLY_FLAG);
    let stdin = std::io::stdin();
    let stdout = std::io::stdout();
    let mut reader = BufReader::new(stdin.lock());
    let mut writer = stdout.lock();

    let mut handle: Option<TranscribeHandle> = None;
    let mut line = String::new();

    loop {
        line.clear();
        match reader.read_line(&mut line) {
            Ok(0) => break,
            Ok(_) => {}
            Err(_) => break,
        }
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let req: WorkerReq = match serde_json::from_str(trimmed) {
            Ok(r) => r,
            Err(e) => {
                let _ = write_json_line(
                    &mut writer,
                    &WorkerResp::Error {
                        message: format!("Nieprawidłowe żądanie workera: {e}"),
                    },
                );
                continue;
            }
        };

        let resp = match req {
            WorkerReq::Ping => WorkerResp::Ok,
            WorkerReq::Load {
                dll_path,
                model_path,
                force_cpu,
                device_index,
            } => {
                handle = None;
                match TranscribeHandle::load_with_device(
                    Path::new(&dll_path),
                    Path::new(&model_path),
                    force_cpu || cpu_only,
                    device_index,
                ) {
                    Ok(h) => {
                        let meta = h.meta.clone();
                        handle = Some(h);
                        WorkerResp::Loaded {
                            backend: meta.backend,
                            supports_streaming: meta.supports_streaming,
                            supports_long_form: meta.supports_long_form,
                            supports_vocabulary: meta.supports_vocabulary,
                            supports_context_prompt: meta.supports_context_prompt,
                            supports_language_detect: meta.supports_language_detect,
                            languages: meta.languages,
                        }
                    }
                    Err(message) => WorkerResp::Error { message },
                }
            }
            WorkerReq::TranscribeBatch {
                n_samples,
                lang,
                vocabulary,
                prompt,
            } => match read_pcm(&mut reader, n_samples) {
                Err(e) => WorkerResp::Error {
                    message: format!("Błąd odczytu PCM: {e}"),
                },
                Ok(pcm) => match handle.as_mut() {
                    Some(h) => match h.run_batch(&pcm, &lang, &vocabulary, &prompt) {
                        Ok((text, detected_language)) => WorkerResp::Transcript {
                            text,
                            detected_language,
                        },
                        Err(message) => WorkerResp::Error { message },
                    },
                    None => WorkerResp::Error {
                        message: "Model ASR nie jest załadowany".to_string(),
                    },
                },
            },
            WorkerReq::StreamBegin {
                lang,
                vocabulary,
                prompt,
            } => match handle.as_mut() {
                Some(h) => match h.stream_begin(&lang, &vocabulary, &prompt) {
                    Ok(()) => WorkerResp::Ok,
                    Err(message) => WorkerResp::Error { message },
                },
                None => WorkerResp::Error {
                    message: "Model ASR nie jest załadowany".to_string(),
                },
            },
            WorkerReq::StreamFeed { n_samples } => match read_pcm(&mut reader, n_samples) {
                Err(e) => WorkerResp::Error {
                    message: format!("Błąd odczytu PCM stream: {e}"),
                },
                Ok(pcm) => match handle.as_mut() {
                    Some(h) => match h.stream_feed(&pcm) {
                        Ok(Some((committed, tentative))) => {
                            WorkerResp::StreamUpdate { committed, tentative }
                        }
                        Ok(None) => WorkerResp::Ok,
                        Err(message) => WorkerResp::Error { message },
                    },
                    None => WorkerResp::Error {
                        message: "Model ASR nie jest załadowany".to_string(),
                    },
                },
            },
            WorkerReq::StreamFinalize => match handle.as_mut() {
                Some(h) => match h.stream_finalize() {
                    Ok((text, detected_language)) => WorkerResp::Transcript {
                        text,
                        detected_language,
                    },
                    Err(message) => WorkerResp::Error { message },
                },
                None => WorkerResp::Error {
                    message: "Model ASR nie jest załadowany".to_string(),
                },
            },
            WorkerReq::StreamReset => {
                if let Some(h) = handle.as_mut() {
                    h.stream_reset();
                }
                WorkerResp::Ok
            }
        };

        if write_json_line(&mut writer, &resp).is_err() {
            break;
        }
    }

    0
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
        let mut cmd = Command::new(&exe);
        cmd.arg(WORKER_FLAG);
        if force_cpu {
            cmd.arg(CPU_ONLY_FLAG);
        }
        cmd.stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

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
                            let _ = resp_tx.send(Err(format!("Worker STT przerwał połączenie: {e}")));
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
                languages,
            } => {
                worker.backend = backend;
                worker.supports_streaming = supports_streaming;
                worker.supports_long_form = supports_long_form;
                worker.supports_vocabulary = supports_vocabulary;
                worker.supports_context_prompt = supports_context_prompt;
                worker.supports_language_detect = supports_language_detect;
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
        let lines: Vec<&str> = guard.iter().rev().take(6).rev().map(|s| s.as_str()).collect();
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
        if let Some(samples) = pcm {
            if let Err(e) = write_pcm(&mut self.stdin, samples) {
                active_pid.store(0, Ordering::Release);
                return Err(WorkerCallError::WorkerLost(format!(
                    "{e}{}",
                    self.stderr_summary()
                )));
            }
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
            last_activity_ms: AtomicU64::new(Self::now_ms()),
            cancel_epoch: AtomicU64::new(0),
            active_pid: AtomicU32::new(0),
        }
    }

    fn now_ms() -> u64 {
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0)
    }

    pub fn touch(&self) {
        self.last_activity_ms.store(Self::now_ms(), Ordering::Relaxed);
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
        let idle = Self::now_ms().saturating_sub(self.last_activity_ms.load(Ordering::Relaxed));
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

    pub fn active_worker_pid(&self) -> Option<u32> {
        let active = self.active_pid.load(Ordering::Acquire);
        if active != 0 {
            return Some(active);
        }
        let guard = self.worker.lock().ok()?;
        guard.as_ref().map(|w| w.child.id())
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
        let force_cpu = device_pref.eq_ignore_ascii_case("cpu")
            || self.gpu_unavailable.load(Ordering::Acquire)
            || is_windows_x64_emulated_on_arm64();
        let mark = self.cancel_mark();
        let mut guard = self.worker.lock().unwrap();
        self.ensure_worker(&mut guard, &dll_path, model_path, force_cpu, device_index, mark)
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
            Some(w) if w.matches(dll_path, model_path, effective_force_cpu, effective_device_idx) => {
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

    pub fn list_devices(
        &self,
        runtime_dir: Option<&Path>,
        cpu_only: bool,
    ) -> Result<Vec<TranscribeDeviceInfo>, String> {
        let dll_path = find_runtime_dll(runtime_dir).ok_or_else(|| {
            "Brak biblioteki runtime transcribe.dll — pobierz ją w Ustawieniach mowy.".to_string()
        })?;
        let force_cpu = cpu_only
            || self.gpu_unavailable.load(Ordering::Acquire)
            || is_windows_x64_emulated_on_arm64();
        list_transcribe_devices(&dll_path, force_cpu)
    }

    pub fn model_capabilities(
        &self,
        runtime_dir: Option<&Path>,
        model_path: &Path,
        device_pref: &str,
    ) -> Option<LoadedModelCaps> {
        self.model_capabilities_with_device(runtime_dir, model_path, device_pref, None)
    }

    pub fn model_capabilities_with_device(
        &self,
        runtime_dir: Option<&Path>,
        model_path: &Path,
        device_pref: &str,
        device_index: Option<usize>,
    ) -> Option<LoadedModelCaps> {
        let dll_path = find_runtime_dll(runtime_dir)?;
        let force_cpu = device_pref.eq_ignore_ascii_case("cpu")
            || self.gpu_unavailable.load(Ordering::Acquire)
            || is_windows_x64_emulated_on_arm64();
        let mark = self.cancel_mark();
        let mut guard = self.worker.lock().unwrap();
        let to_caps = |w: &LiveWorker| LoadedModelCaps {
            supports_streaming: w.supports_streaming,
            supports_long_form: w.supports_long_form,
            supports_vocabulary: w.supports_vocabulary,
            supports_context_prompt: w.supports_context_prompt,
            supports_language_detect: w.supports_language_detect,
            languages: w.languages.clone(),
        };
        match self.ensure_worker(&mut guard, &dll_path, model_path, force_cpu, device_index, mark) {
            Ok(w) => Some(to_caps(w)),
            Err(err) if !force_cpu && err.is_worker_lost() => {
                log::warn!(
                    "[TranscribeSupervisor] GPU load failed during capability probe ({}), retrying on CPU",
                    err.into_message()
                );
                self.gpu_unavailable.store(true, Ordering::Release);
                *guard = None;
                self.ensure_worker(&mut guard, &dll_path, model_path, true, None, mark)
                    .ok()
                    .map(|w| to_caps(w))
            }
            Err(_) => None,
        }
    }

    pub fn model_supports_streaming(
        &self,
        runtime_dir: Option<&Path>,
        model_path: &Path,
        device_pref: &str,
    ) -> bool {
        self.model_capabilities(runtime_dir, model_path, device_pref)
            .is_some_and(|c| c.supports_streaming)
    }

    pub fn stream_begin(
        &self,
        runtime_dir: Option<&Path>,
        model_path: &Path,
        lang: &str,
        device_pref: &str,
        vocabulary: &[String],
    ) -> Result<bool, String> {
        self.stream_begin_with_device(
            runtime_dir,
            model_path,
            lang,
            device_pref,
            None,
            vocabulary,
            "",
        )
    }

    #[allow(clippy::too_many_arguments)]
    pub fn stream_begin_with_device(
        &self,
        runtime_dir: Option<&Path>,
        model_path: &Path,
        lang: &str,
        device_pref: &str,
        device_index: Option<usize>,
        vocabulary: &[String],
        prompt: &str,
    ) -> Result<bool, String> {
        self.touch();
        let dll_path = find_runtime_dll(runtime_dir).ok_or_else(|| {
            "Brak biblioteki runtime transcribe.dll — pobierz ją w Ustawieniach mowy.".to_string()
        })?;
        let force_cpu = device_pref.eq_ignore_ascii_case("cpu")
            || self.gpu_unavailable.load(Ordering::Acquire)
            || is_windows_x64_emulated_on_arm64();
        let mark = self.cancel_mark();

        let mut guard = self.worker.lock().unwrap();
        let worker = match self.ensure_worker(
            &mut guard,
            &dll_path,
            model_path,
            force_cpu,
            device_index,
            mark,
        ) {
            Ok(w) => w,
            Err(err) if !force_cpu && err.is_worker_lost() => {
                log::warn!(
                    "[TranscribeSupervisor] GPU load failed ({}), retrying on CPU",
                    err.into_message()
                );
                self.gpu_unavailable.store(true, Ordering::Release);
                *guard = None;
                self.ensure_worker(&mut guard, &dll_path, model_path, true, None, mark)
                    .map_err(WorkerCallError::into_message)?
            }
            Err(err) => return Err(err.into_message()),
        };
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

    /// Runs batch transcription (with automatic VAD-guided long-form chunking and GPU->CPU fallback).
    #[allow(clippy::too_many_arguments)]
    pub fn transcribe_pcm(
        &self,
        runtime_dir: Option<&Path>,
        silero_path: Option<&Path>,
        model_path: &Path,
        pcm: &[f32],
        lang: &str,
        device_pref: &str,
        vocabulary: &[String],
    ) -> Result<String, String> {
        self.transcribe_pcm_with_meta(
            runtime_dir,
            silero_path,
            model_path,
            pcm,
            lang,
            device_pref,
            vocabulary,
        )
        .map(|res| res.text)
    }

    /// Runs batch transcription and reports whether the model received native vocabulary prompts.
    #[allow(clippy::too_many_arguments)]
    pub fn transcribe_pcm_with_meta(
        &self,
        runtime_dir: Option<&Path>,
        silero_path: Option<&Path>,
        model_path: &Path,
        pcm: &[f32],
        lang: &str,
        device_pref: &str,
        vocabulary: &[String],
    ) -> Result<BatchTranscribeResult, String> {
        self.transcribe_pcm_with_options(
            runtime_dir,
            silero_path,
            model_path,
            pcm,
            lang,
            device_pref,
            None,
            vocabulary,
            &[],
            "",
        )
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

        if matching_prefs.len() == 1
            && !caps.is_some_and(|c| c.supports_language_detect)
        {
            return matching_prefs[0].clone();
        }

        if !caps.is_some_and(|c| c.supports_language_detect) || !matching_prefs.is_empty() {
            let dll_opt = find_runtime_dll(runtime_dir);
            let speech_slice = {
                let target = SAMPLE_RATE * 5;
                let mut collected = if let (Some(dll), Some(sp)) = (dll_opt.as_deref(), silero_path)
                    && let Ok(mut vad) = SileroVadLease::borrow(dll, sp, 0.3)
                {
                    speech_head(&mut vad, pcm, target).unwrap_or_default()
                } else {
                    let mut vad = EarshotVad::new(0.5);
                    speech_head(&mut vad, pcm, target).unwrap_or_default()
                };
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
    #[allow(clippy::too_many_arguments)]
    pub fn transcribe_pcm_with_options(
        &self,
        runtime_dir: Option<&Path>,
        silero_path: Option<&Path>,
        model_path: &Path,
        pcm: &[f32],
        lang: &str,
        device_pref: &str,
        device_index: Option<usize>,
        vocabulary: &[String],
        preferred_languages: &[String],
        prompt: &str,
    ) -> Result<BatchTranscribeResult, String> {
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
        let force_cpu = device_pref.eq_ignore_ascii_case("cpu")
            || self.gpu_unavailable.load(Ordering::Acquire)
            || is_windows_x64_emulated_on_arm64();

        let caps =
            self.model_capabilities_with_device(runtime_dir, model_path, device_pref, device_index);
        let skip_chunking = caps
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
            let dll_clone = dll_path.clone();
            let silero_clone = silero_path.map(|p| p.to_path_buf());
            chunk_audio(
                pcm.to_vec(),
                Box::new(move || {
                    if let Some(sp) = silero_clone.as_deref()
                        && let Ok(vad) = SileroVadLease::borrow(&dll_clone, sp, 0.3)
                    {
                        return Ok(Box::new(vad) as Box<dyn SpeechScorer>);
                    }
                    Ok(Box::new(EarshotVad::new(0.5)) as Box<dyn SpeechScorer>)
                }),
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
            let chunk_res = self.transcribe_chunk_with_device_and_mark(
                &dll_path,
                model_path,
                &chunk,
                &effective_lang,
                force_cpu,
                device_index,
                vocabulary,
                prompt,
                mark,
            )?;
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

    #[allow(clippy::too_many_arguments)]
    pub fn transcribe_chunk_with_mark(
        &self,
        dll_path: &Path,
        model_path: &Path,
        pcm: &[f32],
        lang: &str,
        force_cpu: bool,
        vocabulary: &[String],
        mark: u64,
    ) -> Result<BatchTranscribeResult, String> {
        self.transcribe_chunk_with_device_and_mark(
            dll_path,
            model_path,
            pcm,
            lang,
            force_cpu,
            None,
            vocabulary,
            "",
            mark,
        )
    }

    #[allow(clippy::too_many_arguments)]
    pub fn transcribe_chunk_with_device_and_mark(
        &self,
        dll_path: &Path,
        model_path: &Path,
        pcm: &[f32],
        lang: &str,
        force_cpu: bool,
        device_index: Option<usize>,
        vocabulary: &[String],
        prompt: &str,
        mark: u64,
    ) -> Result<BatchTranscribeResult, String> {
        let attempt = |cpu_flag: bool| -> Result<(BatchTranscribeResult, bool), (WorkerCallError, bool)> {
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

/// Resamples mono f32 PCM from `sample_rate` to 16 kHz using `rubato` FFT.
pub fn resample_mono_to_16khz(mono: &[f32], sample_rate: u32) -> Result<Vec<f32>, String> {
    if sample_rate as usize == SAMPLE_RATE || mono.is_empty() {
        return Ok(mono.to_vec());
    }
    if sample_rate == 0 {
        return Err("Nieprawidłowa częstotliwość próbkowania WAV: 0 Hz".to_string());
    }

    let mut resampler = Fft::<f32>::new(
        sample_rate as usize,
        SAMPLE_RATE,
        RESAMPLER_CHUNK_FRAMES,
        1,
        FixedSync::Input,
    )
    .map_err(|e| format!("Błąd inicjalizacji resamplera FFT ({sample_rate} Hz): {e}"))?;

    let expected_len = (resampler.resample_ratio() * mono.len() as f64).ceil() as usize;
    let mut pending: Vec<f32> = Vec::with_capacity(2 * resampler.input_frames_max());
    let mut scratch: Vec<f32> = vec![0.0; resampler.output_frames_max()];
    let mut delay_left = resampler.output_delay();
    let mut output: Vec<f32> = Vec::with_capacity(expected_len);

    let step_slice = |pending: &[f32],
                      scratch: &mut [f32],
                      resampler: &mut Fft<f32>,
                      delay_left: &mut usize,
                      offset: usize,
                      partial: Option<usize>,
                      out_vec: &mut Vec<f32>|
     -> Result<usize, String> {
        let input = InterleavedSlice::new(pending, 1, pending.len())
            .map_err(|e| format!("Błąd bufora wejściowego resamplera: {e}"))?;
        let scratch_len = scratch.len();
        let mut out = InterleavedSlice::new_mut(scratch, 1, scratch_len)
            .map_err(|e| format!("Błąd bufora wyjściowego resamplera: {e}"))?;
        let mut indexing = Indexing::new().input_offset(offset);
        indexing.partial_len = partial;
        let (taken, produced) = resampler
            .process_into_buffer(&input, &mut out, Some(&indexing))
            .map_err(|e| format!("Błąd resamplingu FFT: {e}"))?;
        let dropped = (*delay_left).min(produced);
        *delay_left -= dropped;
        out_vec.extend_from_slice(&scratch[dropped..produced]);
        Ok(taken)
    };

    for packet in mono.chunks(4096) {
        pending.extend_from_slice(packet);
        let mut taken = 0usize;
        while pending.len() - taken >= resampler.input_frames_next() {
            taken += step_slice(
                &pending,
                &mut scratch,
                &mut resampler,
                &mut delay_left,
                taken,
                None,
                &mut output,
            )?;
        }
        pending.drain(..taken);
    }

    if !pending.is_empty() {
        let left = pending.len();
        step_slice(
            &pending,
            &mut scratch,
            &mut resampler,
            &mut delay_left,
            0,
            Some(left),
            &mut output,
        )?;
    }

    while output.len() < expected_len {
        step_slice(
            &[],
            &mut scratch,
            &mut resampler,
            &mut delay_left,
            0,
            Some(0),
            &mut output,
        )?;
    }

    output.truncate(expected_len);
    Ok(output)
}

/// Decodes a PCM/float WAV buffer into mono 16 kHz f32 samples using `hound` and `rubato`.
pub fn decode_wav_to_16khz_mono(wav_bytes: &[u8]) -> Result<Vec<f32>, String> {
    let cursor = std::io::Cursor::new(wav_bytes);
    let mut reader =
        hound::WavReader::new(cursor).map_err(|e| format!("Błąd odczytu WAV: {e}"))?;
    let spec = reader.spec();
    let channels = spec.channels.max(1) as usize;

    let raw_samples: Vec<f32> = match spec.sample_format {
        hound::SampleFormat::Int => {
            let max_val = (1i64 << (spec.bits_per_sample.saturating_sub(1))) as f32;
            reader
                .samples::<i32>()
                .map(|s| s.map(|v| v as f32 / max_val))
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| format!("Błąd dekodowania próbek PCM: {e}"))?
        }
        hound::SampleFormat::Float => reader
            .samples::<f32>()
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| format!("Błąd dekodowania próbek float: {e}"))?,
    };

    let mono: Vec<f32> = if channels == 1 {
        raw_samples
    } else {
        raw_samples
            .chunks_exact(channels)
            .map(|frame| frame.iter().sum::<f32>() / channels as f32)
            .collect()
    };

    resample_mono_to_16khz(&mono, spec.sample_rate)
}

/// Encodes mono 16 kHz f32 PCM samples into a 16-bit WAV byte buffer.
pub fn encode_16khz_mono_wav(pcm: &[f32]) -> Result<Vec<u8>, String> {
    let mut buf = std::io::Cursor::new(Vec::new());
    let spec = hound::WavSpec {
        channels: 1,
        sample_rate: SAMPLE_RATE as u32,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    {
        let mut writer = hound::WavWriter::new(&mut buf, spec)
            .map_err(|e| format!("Błąd inicjalizacji WAV: {e}"))?;
        for &s in pcm {
            let clamped = (s.clamp(-1.0, 1.0) * 32767.0) as i16;
            writer
                .write_sample(clamped)
                .map_err(|e| format!("Błąd zapisu próbki WAV: {e}"))?;
        }
        writer
            .finalize()
            .map_err(|e| format!("Błąd finalizacji WAV: {e}"))?;
    }
    Ok(buf.into_inner())
}

static GLOBAL_SUPERVISOR: std::sync::OnceLock<Arc<TranscribeSupervisor>> =
    std::sync::OnceLock::new();

pub fn get_transcribe_supervisor() -> &'static Arc<TranscribeSupervisor> {
    GLOBAL_SUPERVISOR.get_or_init(|| Arc::new(TranscribeSupervisor::new()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wav_roundtrip_preserves_sample_count() {
        let input: Vec<f32> = (0..1600).map(|i| (i as f32 * 0.05).sin() * 0.5).collect();
        let wav = encode_16khz_mono_wav(&input).unwrap();
        let decoded = decode_wav_to_16khz_mono(&wav).unwrap();
        assert_eq!(decoded.len(), input.len());
    }

    #[test]
    fn rubato_resamples_stereo_44k_to_16k_mono_accurately() {
        let rate = 44_100u32;
        let frames = 44_100usize;
        let mut buf = std::io::Cursor::new(Vec::new());
        let spec = hound::WavSpec {
            channels: 2,
            sample_rate: rate,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        };
        {
            let mut writer = hound::WavWriter::new(&mut buf, spec).unwrap();
            for i in 0..frames {
                let s = ((i as f32 / rate as f32) * 440.0 * std::f32::consts::TAU).sin() * 0.5;
                let sample = (s * i16::MAX as f32) as i16;
                writer.write_sample(sample).unwrap();
                writer.write_sample(sample).unwrap();
            }
            writer.finalize().unwrap();
        }

        let resampled = decode_wav_to_16khz_mono(buf.get_ref()).unwrap();
        assert_eq!(resampled.len(), 16_000);
        let peak = resampled.iter().fold(0.0f32, |m, s| m.max(s.abs()));
        assert!((0.4..0.6).contains(&peak), "unexpected peak: {peak}");
    }

    #[test]
    fn deadlines_scale_with_audio_duration() {
        let gpu = Deadlines::for_device(true);
        let cpu = Deadlines::for_device(false);
        assert_eq!(gpu.audio(16_000), Duration::from_secs(30));
        assert_eq!(gpu.run(16_000), Duration::from_secs(60));
        assert_eq!(gpu.run(16_000 * 30), Duration::from_secs(300));
        assert_eq!(cpu.run(16_000 * 30), Duration::from_secs(600));
    }

    #[test]
    fn resolves_streaming_language_from_caps_and_preferences() {
        let multi = LoadedModelCaps {
            supports_streaming: true,
            supports_long_form: false,
            supports_vocabulary: false,
            supports_context_prompt: false,
            supports_language_detect: true,
            languages: vec!["en-US".into(), "pl-PL".into(), "de-DE".into()],
        };
        assert_eq!(
            TranscribeSupervisor::resolve_streaming_language(&multi, "auto", &["pl".into()]),
            "pl"
        );
        assert_eq!(
            TranscribeSupervisor::resolve_streaming_language(
                &multi,
                "auto",
                &["pl".into(), "en".into()]
            ),
            "auto"
        );
        assert_eq!(
            TranscribeSupervisor::resolve_streaming_language(&multi, "de", &["pl".into()]),
            "de"
        );

        let mono = LoadedModelCaps {
            supports_streaming: true,
            supports_long_form: false,
            supports_vocabulary: false,
            supports_context_prompt: false,
            supports_language_detect: false,
            languages: vec!["en".into()],
        };
        assert_eq!(
            TranscribeSupervisor::resolve_streaming_language(&mono, "auto", &["pl".into()]),
            "en"
        );
    }
}
