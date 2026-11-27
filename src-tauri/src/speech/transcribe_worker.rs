//! Isolated subprocess worker + supervisor for `transcribe.dll` GGUF ASR models.
//! Protects the main Visiglot process from GPU/Vulkan driver crashes or hangs
//! and transparently falls back to CPU-only execution when GPU fails.

use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::speech::chunking::{chunk_audio, join_transcripts, MAX_CHUNK_SAMPLES};
use crate::speech::post_process::echoes_vocabulary;
use crate::speech::transcribe_ffi::{find_runtime_dll, SileroVad, TranscribeHandle};
use crate::speech::vad::{EarshotVad, SpeechScorer, SAMPLE_RATE};

pub const WORKER_FLAG: &str = "--transcribe-worker";
pub const CPU_ONLY_FLAG: &str = "--transcribe-cpu-only";

#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "cmd", rename_all = "snake_case")]
enum WorkerReq {
    Load {
        dll_path: String,
        model_path: String,
        force_cpu: bool,
    },
    TranscribeBatch {
        n_samples: usize,
        lang: String,
        vocabulary: Vec<String>,
    },
    StreamBegin {
        lang: String,
        vocabulary: Vec<String>,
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
            } => {
                handle = None;
                match TranscribeHandle::load(
                    Path::new(&dll_path),
                    Path::new(&model_path),
                    force_cpu || cpu_only,
                ) {
                    Ok(h) => {
                        let meta = h.meta.clone();
                        handle = Some(h);
                        WorkerResp::Loaded {
                            backend: meta.backend,
                            supports_streaming: meta.supports_streaming,
                            supports_long_form: meta.supports_long_form,
                            supports_vocabulary: meta.supports_vocabulary,
                        }
                    }
                    Err(message) => WorkerResp::Error { message },
                }
            }
            WorkerReq::TranscribeBatch {
                n_samples,
                lang,
                vocabulary,
            } => match read_pcm(&mut reader, n_samples) {
                Err(e) => WorkerResp::Error {
                    message: format!("Błąd odczytu PCM: {e}"),
                },
                Ok(pcm) => match handle.as_mut() {
                    Some(h) => match h.run_batch(&pcm, &lang, &vocabulary) {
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
            WorkerReq::StreamBegin { lang, vocabulary } => match handle.as_mut() {
                Some(h) => match h.stream_begin(&lang, &vocabulary) {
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

struct LiveWorker {
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
    dll_path: PathBuf,
    model_path: PathBuf,
    backend: String,
    supports_streaming: bool,
    supports_long_form: bool,
    supports_vocabulary: bool,
    force_cpu: bool,
}

impl LiveWorker {
    fn spawn(dll_path: &Path, model_path: &Path, force_cpu: bool) -> Result<Self, String> {
        let exe = std::env::current_exe()
            .map_err(|e| format!("Nie można odczytać ścieżki aplikacji: {e}"))?;
        let mut cmd = Command::new(&exe);
        cmd.arg(WORKER_FLAG);
        if force_cpu {
            cmd.arg(CPU_ONLY_FLAG);
        }
        cmd.stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());

        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Nie udało się uruchomić workera STT: {e}"))?;
        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| "Brak stdin workera STT".to_string())?;
        let stdout = BufReader::new(
            child
                .stdout
                .take()
                .ok_or_else(|| "Brak stdout workera STT".to_string())?,
        );

        let mut worker = Self {
            child,
            stdin,
            stdout,
            dll_path: dll_path.to_path_buf(),
            model_path: model_path.to_path_buf(),
            backend: String::new(),
            supports_streaming: false,
            supports_long_form: false,
            supports_vocabulary: false,
            force_cpu,
        };

        let resp = worker.request(
            &WorkerReq::Load {
                dll_path: dll_path.to_string_lossy().to_string(),
                model_path: model_path.to_string_lossy().to_string(),
                force_cpu,
            },
            None,
        )?;
        match resp {
            WorkerResp::Loaded {
                backend,
                supports_streaming,
                supports_long_form,
                supports_vocabulary,
            } => {
                worker.backend = backend;
                worker.supports_streaming = supports_streaming;
                worker.supports_long_form = supports_long_form;
                worker.supports_vocabulary = supports_vocabulary;
                Ok(worker)
            }
            WorkerResp::Error { message } => Err(message),
            _ => Err("Nieoczekiwana odpowiedź podczas ładowania modelu ASR".to_string()),
        }
    }

    fn request(&mut self, req: &WorkerReq, pcm: Option<&[f32]>) -> Result<WorkerResp, String> {
        write_json_line(&mut self.stdin, req)?;
        if let Some(samples) = pcm {
            write_pcm(&mut self.stdin, samples)?;
        }
        let mut line = String::new();
        let n = self
            .stdout
            .read_line(&mut line)
            .map_err(|e| format!("Worker STT przerwał połączenie: {e}"))?;
        if n == 0 {
            return Err("Worker STT niespodziewanie zakończył działanie".to_string());
        }
        serde_json::from_str::<WorkerResp>(line.trim())
            .map_err(|e| format!("Błąd parsowania odpowiedzi workera STT: {e}"))
    }

    fn matches(&self, dll_path: &Path, model_path: &Path, force_cpu: bool) -> bool {
        self.dll_path == dll_path && self.model_path == model_path && self.force_cpu == force_cpu
    }
}

impl Drop for LiveWorker {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// Manages the persistent isolated STT worker with GPU->CPU fallback and idle unload.
pub struct TranscribeSupervisor {
    worker: Mutex<Option<LiveWorker>>,
    gpu_unavailable: AtomicBool,
    last_activity_ms: AtomicU64,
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
            last_activity_ms: AtomicU64::new(Self::now_ms()),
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
    }

    pub fn unload_if_idle(&self, max_idle: Duration) {
        let idle = Self::now_ms().saturating_sub(self.last_activity_ms.load(Ordering::Relaxed));
        if idle > max_idle.as_millis() as u64 {
            let mut guard = self.worker.lock().unwrap();
            if guard.is_some() {
                log::info!("[TranscribeSupervisor] Unloading idle local ASR worker after {}s", idle / 1000);
                *guard = None;
            }
        }
    }

    pub fn unload(&self) {
        *self.worker.lock().unwrap() = None;
    }

    fn ensure_worker<'a>(
        guard: &'a mut Option<LiveWorker>,
        dll_path: &Path,
        model_path: &Path,
        force_cpu: bool,
    ) -> Result<&'a mut LiveWorker, String> {
        let needs_respawn = match guard.as_mut() {
            Some(w) if w.matches(dll_path, model_path, force_cpu) => {
                matches!(w.child.try_wait(), Ok(Some(_)) | Err(_))
            }
            _ => true,
        };
        if needs_respawn {
            *guard = None;
            let spawned = LiveWorker::spawn(dll_path, model_path, force_cpu)?;
            log::info!(
                "[TranscribeSupervisor] Loaded '{}' on backend '{}' (streaming={}, long_form={})",
                model_path.display(),
                spawned.backend,
                spawned.supports_streaming,
                spawned.supports_long_form
            );
            *guard = Some(spawned);
        }
        Ok(guard.as_mut().unwrap())
    }

    pub fn model_supports_streaming(
        &self,
        runtime_dir: Option<&Path>,
        model_path: &Path,
        device_pref: &str,
    ) -> bool {
        let Some(dll_path) = find_runtime_dll(runtime_dir) else {
            return false;
        };
        let force_cpu = device_pref.eq_ignore_ascii_case("cpu")
            || self.gpu_unavailable.load(Ordering::Acquire);
        let mut guard = self.worker.lock().unwrap();
        match Self::ensure_worker(&mut guard, &dll_path, model_path, force_cpu) {
            Ok(w) => w.supports_streaming,
            Err(_) => false,
        }
    }

    pub fn stream_begin(
        &self,
        runtime_dir: Option<&Path>,
        model_path: &Path,
        lang: &str,
        device_pref: &str,
        vocabulary: &[String],
    ) -> Result<bool, String> {
        self.touch();
        let dll_path = find_runtime_dll(runtime_dir).ok_or_else(|| {
            "Brak biblioteki runtime transcribe.dll — pobierz ją w Ustawieniach mowy.".to_string()
        })?;
        let force_cpu = device_pref.eq_ignore_ascii_case("cpu")
            || self.gpu_unavailable.load(Ordering::Acquire);

        let mut guard = self.worker.lock().unwrap();
        let worker = match Self::ensure_worker(&mut guard, &dll_path, model_path, force_cpu) {
            Ok(w) => w,
            Err(err) if !force_cpu => {
                log::warn!("[TranscribeSupervisor] GPU load failed ({err}), retrying on CPU");
                self.gpu_unavailable.store(true, Ordering::Release);
                Self::ensure_worker(&mut guard, &dll_path, model_path, true)?
            }
            Err(err) => return Err(err),
        };
        if !worker.supports_streaming {
            return Ok(false);
        }
        match worker.request(
            &WorkerReq::StreamBegin {
                lang: lang.to_string(),
                vocabulary: vocabulary.to_vec(),
            },
            None,
        )? {
            WorkerResp::Ok => Ok(true),
            WorkerResp::Error { message } => Err(message),
            _ => Err("Nieoczekiwana odpowiedź stream_begin".to_string()),
        }
    }

    pub fn stream_feed(&self, pcm: &[f32]) -> Result<Option<(String, String)>, String> {
        self.touch();
        let mut guard = self.worker.lock().unwrap();
        let Some(worker) = guard.as_mut() else {
            return Ok(None);
        };
        match worker.request(&WorkerReq::StreamFeed { n_samples: pcm.len() }, Some(pcm))? {
            WorkerResp::StreamUpdate {
                committed,
                tentative,
            } => Ok(Some((committed, tentative))),
            WorkerResp::Ok => Ok(None),
            WorkerResp::Error { message } => Err(message),
            _ => Ok(None),
        }
    }

    pub fn stream_finalize(&self) -> Result<(String, Option<String>), String> {
        self.touch();
        let mut guard = self.worker.lock().unwrap();
        let Some(worker) = guard.as_mut() else {
            return Err("Worker streamingu nie jest aktywny".to_string());
        };
        match worker.request(&WorkerReq::StreamFinalize, None)? {
            WorkerResp::Transcript {
                text,
                detected_language,
            } => Ok((text, detected_language)),
            WorkerResp::Error { message } => Err(message),
            _ => Err("Nieoczekiwana odpowiedź stream_finalize".to_string()),
        }
    }

    pub fn stream_reset(&self) {
        if let Ok(mut guard) = self.worker.lock()
            && let Some(worker) = guard.as_mut()
        {
            let _ = worker.request(&WorkerReq::StreamReset, None);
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
        self.touch();
        if pcm.is_empty() {
            return Ok(String::new());
        }
        let dll_path = find_runtime_dll(runtime_dir).ok_or_else(|| {
            "Brak biblioteki runtime transcribe.dll — pobierz ją w Ustawieniach mowy.".to_string()
        })?;
        let force_cpu = device_pref.eq_ignore_ascii_case("cpu")
            || self.gpu_unavailable.load(Ordering::Acquire);

        let chunks: Vec<Vec<f32>> = if pcm.len() > MAX_CHUNK_SAMPLES {
            let dll_clone = dll_path.clone();
            let silero_clone = silero_path.map(|p| p.to_path_buf());
            chunk_audio(
                pcm.to_vec(),
                Box::new(move || {
                    if let Some(sp) = silero_clone.as_deref()
                        && let Ok(vad) = SileroVad::new(&dll_clone, sp, 0.3)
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
        for chunk in chunks {
            let text = self.transcribe_single_chunk(
                &dll_path,
                model_path,
                &chunk,
                lang,
                force_cpu,
                vocabulary,
            )?;
            if !text.trim().is_empty() {
                parts.push(text);
            }
        }
        let refs: Vec<&str> = parts.iter().map(|s| s.as_str()).collect();
        Ok(join_transcripts(&refs))
    }

    fn transcribe_single_chunk(
        &self,
        dll_path: &Path,
        model_path: &Path,
        pcm: &[f32],
        lang: &str,
        force_cpu: bool,
        vocabulary: &[String],
    ) -> Result<String, String> {
        let attempt = |cpu_flag: bool| -> Result<String, String> {
            let mut guard = self.worker.lock().unwrap();
            let worker = Self::ensure_worker(&mut guard, dll_path, model_path, cpu_flag)?;
            let uses_vocab = worker.supports_vocabulary;
            let resp = worker.request(
                &WorkerReq::TranscribeBatch {
                    n_samples: pcm.len(),
                    lang: lang.to_string(),
                    vocabulary: if uses_vocab {
                        vocabulary.to_vec()
                    } else {
                        Vec::new()
                    },
                },
                Some(pcm),
            )?;
            match resp {
                WorkerResp::Transcript { text, .. } => {
                    if uses_vocab && echoes_vocabulary(&text, vocabulary) {
                        Ok(String::new())
                    } else {
                        Ok(text)
                    }
                }
                WorkerResp::Error { message } => Err(message),
                _ => Err("Nieoczekiwana odpowiedź transkrypcji".to_string()),
            }
        };

        match attempt(force_cpu) {
            Ok(t) => Ok(t),
            Err(err) if !force_cpu => {
                log::warn!("[TranscribeSupervisor] GPU attempt failed ({err}); falling back to CPU");
                self.gpu_unavailable.store(true, Ordering::Release);
                *self.worker.lock().unwrap() = None;
                attempt(true)
            }
            Err(err) => Err(err),
        }
    }
}

/// Decodes a 16-bit PCM WAV buffer into mono 16 kHz f32 samples using `hound`.
pub fn decode_wav_to_16khz_mono(wav_bytes: &[u8]) -> Result<Vec<f32>, String> {
    let cursor = std::io::Cursor::new(wav_bytes);
    let mut reader = hound::WavReader::new(cursor)
        .map_err(|e| format!("Błąd odczytu WAV: {e}"))?;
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

    if spec.sample_rate as usize == SAMPLE_RATE || mono.is_empty() {
        return Ok(mono);
    }

    // Simple linear resampler to 16 kHz if caller passed e.g. 44.1/48 kHz WAV
    let ratio = spec.sample_rate as f64 / SAMPLE_RATE as f64;
    let out_len = ((mono.len() as f64) / ratio).round() as usize;
    let mut out = Vec::with_capacity(out_len);
    for i in 0..out_len {
        let pos = i as f64 * ratio;
        let idx = pos.floor() as usize;
        let frac = (pos - idx as f64) as f32;
        let s0 = mono.get(idx).copied().unwrap_or(0.0);
        let s1 = mono.get(idx + 1).copied().unwrap_or(s0);
        out.push(s0 + (s1 - s0) * frac);
    }
    Ok(out)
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
}
