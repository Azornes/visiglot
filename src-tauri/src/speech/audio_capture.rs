//! Native Rust microphone capture (`handy-recorder`) with real VAD (`SileroVad` / `EarshotVad`),
//! smoothed pre-roll & hangover, optional system-audio mute while recording, VU level events,
//! live streaming feed to `TranscribeSupervisor`, and continuous VAD utterance emission.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, Instant};

use base64::Engine;
use handy_recorder::{AudioChunk, Channels, EndReason, Recorder, RecorderConfig, Sink};
use serde::{Deserialize, Serialize};
use tauri::Emitter;

use crate::config::settings::SpeechSettings;
use crate::speech::transcribe_ffi::{find_runtime_dll, find_silero_vad_model, SileroVad};
use crate::speech::transcribe_worker::{encode_16khz_mono_wav, get_transcribe_supervisor};
use crate::speech::vad::{
    frames_for_duration_ms, EarshotVad, SmoothedVad, VadFrame, VoiceActivityDetector, SAMPLE_RATE,
    VAD_CONTINUOUS_SILENCE_MS, VAD_OFFLINE_HANGOVER_MS, VAD_ONSET_MS, VAD_PREFILL_MS,
    VAD_STREAMING_HANGOVER_MS,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NativeAudioDevice {
    pub id: String,
    pub name: String,
    pub is_default: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NativeMicLevelEvent {
    pub rms: f32,
    pub peak: f32,
    pub bands: Vec<f32>,
    pub speech: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NativeRecordingResult {
    pub wav_base64: String,
    pub duration_ms: u64,
    pub sample_count: usize,
    pub vad_backend: String,
    pub input_silent: bool,
    pub stream_text: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NativeStreamTextEvent {
    pub committed: String,
    pub tentative: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NativeVadUtteranceEvent {
    pub wav_base64: String,
    pub duration_ms: u64,
    pub sample_count: usize,
    pub vad_backend: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CaptureSessionKind {
    Dictation,
    MicTest,
    ContinuousVad,
}

#[derive(Debug, Default, Clone, Copy)]
struct MuteState {
    did_mute: bool,
    prev_muted: Option<bool>,
}

#[cfg(target_os = "windows")]
fn win_set_system_mute(mute: bool) -> Option<bool> {
    use windows::Win32::{
        Media::Audio::{
            eMultimedia, eRender, Endpoints::IAudioEndpointVolume, IMMDeviceEnumerator,
            MMDeviceEnumerator,
        },
        System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED},
    };
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let enumerator: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).ok()?;
        let device = enumerator
            .GetDefaultAudioEndpoint(eRender, eMultimedia)
            .ok()?;
        let vol: IAudioEndpointVolume = device.Activate(CLSCTX_ALL, None).ok()?;
        let prev = vol.GetMute().ok().map(|b| b.as_bool());
        let _ = vol.SetMute(mute, std::ptr::null());
        prev
    }
}

#[cfg(not(target_os = "windows"))]
fn win_set_system_mute(_mute: bool) -> Option<bool> {
    None
}

fn compute_bands_and_levels(samples: &[f32]) -> (f32, f32, Vec<f32>) {
    if samples.is_empty() {
        return (0.0, 0.0, vec![0.0; 12]);
    }
    let mut sum_sq = 0.0f32;
    let mut peak = 0.0f32;
    for &s in samples {
        let a = s.abs();
        sum_sq += s * s;
        if a > peak {
            peak = a;
        }
    }
    let rms = (sum_sq / samples.len() as f32).sqrt();

    let buckets = 12usize;
    let mut bands = Vec::with_capacity(buckets);
    let step = (samples.len() / buckets).max(1);
    for b in 0..buckets {
        let start = b * step;
        let end = ((b + 1) * step).min(samples.len());
        if start >= end {
            bands.push(0.0);
        } else {
            let slice = &samples[start..end];
            let s_rms = (slice.iter().map(|x| x * x).sum::<f32>() / slice.len() as f32).sqrt();
            bands.push((s_rms * 6.0).clamp(0.0, 1.0));
        }
    }
    (rms.clamp(0.0, 1.0), peak.clamp(0.0, 1.0), bands)
}

fn build_smoothed_vad(
    settings: &SpeechSettings,
    hangover_ms: u64,
    continuous_mode: bool,
) -> (SmoothedVad, &'static str) {
    let explicit_dir = if !settings.local_asr_models_dir.trim().is_empty() {
        Some(PathBuf::from(settings.local_asr_models_dir.trim()))
    } else {
        None
    };

    let backend_pref = settings.vad_backend.trim().to_ascii_lowercase();
    let want_silero = backend_pref != "earshot";

    if want_silero {
        if let (Some(dll_path), Some(model_path)) = (
            find_runtime_dll(explicit_dir.as_deref()),
            find_silero_vad_model(explicit_dir.as_deref()),
        ) {
            let threshold = if settings.vad_threshold > 0.05 && settings.vad_threshold <= 0.95 {
                settings.vad_threshold
            } else {
                0.3
            };
            match SileroVad::new(&dll_path, &model_path, threshold) {
                Ok(silero) => {
                    let frame_samples = silero.frame_samples();
                    let smoothed = SmoothedVad::new(
                        Box::new(silero),
                        frames_for_duration_ms(VAD_PREFILL_MS, frame_samples),
                        frames_for_duration_ms(hangover_ms, frame_samples),
                        frames_for_duration_ms(
                            if continuous_mode { 96 } else { VAD_ONSET_MS },
                            frame_samples,
                        ),
                    );
                    return (smoothed, "silero");
                }
                Err(err) => {
                    log::warn!(
                        "[NativeAudio] SileroVad init failed, falling back to EarshotVad: {err}"
                    );
                }
            }
        }
    }

    let earshot = EarshotVad::new(0.5);
    let frame_samples = earshot.frame_samples();
    let smoothed = SmoothedVad::new(
        Box::new(earshot),
        frames_for_duration_ms(VAD_PREFILL_MS, frame_samples),
        frames_for_duration_ms(hangover_ms, frame_samples),
        frames_for_duration_ms(
            if continuous_mode { 96 } else { VAD_ONSET_MS },
            frame_samples,
        ),
    );
    (smoothed, "earshot")
}

struct LiveStreamBridge {
    result_rx: Mutex<Option<mpsc::Receiver<Result<String, String>>>>,
    stop_flag: Arc<AtomicBool>,
}

impl LiveStreamBridge {
    /// Called AFTER `CaptureSink` has been dropped so the channel closes cleanly.
    fn finalize(self) -> Option<String> {
        self.stop_flag.store(true, Ordering::Release);
        let rx = self.result_rx.lock().unwrap().take()?;
        match rx.recv_timeout(Duration::from_secs(12)) {
            Ok(Ok(text)) => Some(text),
            Ok(Err(err)) => {
                log::warn!("[NativeAudio] Live stream finalize error: {err}");
                None
            }
            Err(_) => {
                log::warn!("[NativeAudio] Live stream finalize timed out");
                None
            }
        }
    }
}

struct CaptureSink {
    vad: Option<SmoothedVad>,
    vad_enabled: bool,
    samples: Vec<f32>,
    heard_sound: bool,
    continuous_mode: bool,
    mic_test_only: bool,
    in_utterance: bool,
    utterance_buf: Vec<f32>,
    app_handle: tauri::AppHandle,
    vad_backend_name: &'static str,
    last_level_emit: Instant,
    stream_tx: Option<mpsc::SyncSender<Vec<f32>>>,
    had_any_chunk: bool,
}

impl CaptureSink {
    #[allow(clippy::too_many_arguments)]
    fn new(
        vad: Option<SmoothedVad>,
        vad_enabled: bool,
        vad_backend_name: &'static str,
        continuous_mode: bool,
        mic_test_only: bool,
        app_handle: tauri::AppHandle,
        stream_tx: Option<mpsc::SyncSender<Vec<f32>>>,
    ) -> Self {
        Self {
            vad,
            vad_enabled,
            samples: Vec::new(),
            heard_sound: false,
            continuous_mode,
            mic_test_only,
            in_utterance: false,
            utterance_buf: Vec::new(),
            app_handle,
            vad_backend_name,
            last_level_emit: Instant::now() - Duration::from_secs(1),
            stream_tx,
            had_any_chunk: false,
        }
    }

    fn flush_continuous_utterance(&mut self) {
        let pcm = std::mem::take(&mut self.utterance_buf);
        self.in_utterance = false;
        // Ignore ultra-short clicks/pops under 240 ms
        if pcm.len() < (SAMPLE_RATE * 240 / 1000) {
            return;
        }
        let duration_ms = ((pcm.len() as u64) * 1000) / SAMPLE_RATE as u64;
        let sample_count = pcm.len();
        let backend = self.vad_backend_name.to_string();
        let app = self.app_handle.clone();
        std::thread::spawn(move || match encode_16khz_mono_wav(&pcm) {
            Ok(wav) => {
                let b64 = base64::engine::general_purpose::STANDARD.encode(&wav);
                let _ = app.emit(
                    "native-vad-utterance",
                    NativeVadUtteranceEvent {
                        wav_base64: b64,
                        duration_ms,
                        sample_count,
                        vad_backend: backend,
                    },
                );
            }
            Err(e) => {
                log::warn!("[NativeAudio] Continuous VAD WAV encode error: {e}");
            }
        });
    }
}

impl Sink for CaptureSink {
    fn process_chunk(&mut self, chunk: AudioChunk<'_>) {
        self.had_any_chunk = true;
        if !self.heard_sound && !chunk.is_digital_silence() {
            self.heard_sound = true;
        }
        let valid = &chunk.samples[..chunk.valid_frames];

        let mut is_speech = !self.vad_enabled;
        let mut flush_utterance = false;
        let mut reset_vad = false;

        if let Some(vad) = self.vad.as_mut() {
            if self.vad_enabled {
                match vad.push_frame(chunk.samples) {
                    Ok(VadFrame::Speech(frames)) => {
                        is_speech = true;
                        if self.continuous_mode {
                            self.in_utterance = true;
                            self.utterance_buf.extend_from_slice(frames);
                            if self.utterance_buf.len() >= SAMPLE_RATE * 60 {
                                flush_utterance = true;
                                reset_vad = true;
                            }
                        } else if !self.mic_test_only {
                            self.samples.extend_from_slice(frames);
                            if let Some(tx) = &self.stream_tx {
                                let _ = tx.try_send(frames.to_vec());
                            }
                        }
                    }
                    Ok(VadFrame::Noise) => {
                        is_speech = false;
                        if self.continuous_mode && self.in_utterance {
                            flush_utterance = true;
                        }
                    }
                    Err(_) => {
                        is_speech = true;
                        if !self.mic_test_only && !self.continuous_mode {
                            self.samples.extend_from_slice(valid);
                            if let Some(tx) = &self.stream_tx {
                                let _ = tx.try_send(valid.to_vec());
                            }
                        }
                    }
                }
            } else if !self.mic_test_only && !self.continuous_mode {
                self.samples.extend_from_slice(valid);
                if let Some(tx) = &self.stream_tx {
                    let _ = tx.try_send(valid.to_vec());
                }
            }
        } else if !self.mic_test_only && !self.continuous_mode {
            self.samples.extend_from_slice(valid);
            if let Some(tx) = &self.stream_tx {
                let _ = tx.try_send(valid.to_vec());
            }
        }

        if flush_utterance {
            self.flush_continuous_utterance();
        }
        if reset_vad && let Some(vad) = self.vad.as_mut() {
            vad.reset();
        }

        // Throttle mic level UI events to ~28 Hz
        if self.last_level_emit.elapsed() >= Duration::from_millis(35) {
            self.last_level_emit = Instant::now();
            let (rms, peak, bands) = compute_bands_and_levels(valid);
            let _ = self.app_handle.emit(
                "native-mic-level",
                NativeMicLevelEvent {
                    rms,
                    peak,
                    bands,
                    speech: is_speech,
                },
            );
        }
    }
}

struct ActiveCapture {
    recorder: Recorder<CaptureSink>,
    kind: CaptureSessionKind,
    vad_backend: &'static str,
    started_at: Instant,
    stream_bridge: Option<LiveStreamBridge>,
}

pub struct NativeAudioManager {
    active: Mutex<Option<ActiveCapture>>,
    mute_state: Mutex<MuteState>,
    recording_flag: AtomicBool,
    continuous_flag: AtomicBool,
    session_counter: AtomicU64,
}

impl Default for NativeAudioManager {
    fn default() -> Self {
        Self::new()
    }
}

impl NativeAudioManager {
    pub fn new() -> Self {
        Self {
            active: Mutex::new(None),
            mute_state: Mutex::new(MuteState::default()),
            recording_flag: AtomicBool::new(false),
            continuous_flag: AtomicBool::new(false),
            session_counter: AtomicU64::new(0),
        }
    }

    pub fn is_recording(&self) -> bool {
        self.recording_flag.load(Ordering::Acquire)
    }

    pub fn is_continuous_active(&self) -> bool {
        self.continuous_flag.load(Ordering::Acquire)
    }

    pub fn list_devices() -> Result<Vec<NativeAudioDevice>, String> {
        let list = handy_recorder::list_input_devices()
            .map_err(|e| format!("Błąd listowania mikrofonów: {e}"))?;
        let mut out: Vec<NativeAudioDevice> = list
            .into_iter()
            .map(|d| NativeAudioDevice {
                id: d.id,
                name: d.name,
                is_default: d.is_default,
            })
            .collect();
        out.sort_by(|a, b| b.is_default.cmp(&a.is_default).then_with(|| a.name.cmp(&b.name)));
        Ok(out)
    }

    fn resolve_device_id(selected_name_or_id: &str) -> Option<String> {
        let trimmed = selected_name_or_id.trim();
        if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("default") {
            return None;
        }
        if let Ok(devices) = handy_recorder::list_input_devices() {
            if let Some(d) = devices
                .iter()
                .find(|d| d.id == trimmed || d.name.eq_ignore_ascii_case(trimmed))
            {
                return Some(d.id.clone());
            }
        }
        None
    }

    fn apply_mute_if_needed(&self, enabled: bool) {
        if !enabled {
            return;
        }
        let mut guard = self.mute_state.lock().unwrap();
        if !guard.did_mute {
            guard.prev_muted = win_set_system_mute(true);
            guard.did_mute = true;
        }
    }

    fn restore_mute_if_needed(&self) {
        let mut guard = self.mute_state.lock().unwrap();
        if guard.did_mute {
            if guard.prev_muted != Some(true) {
                let _ = win_set_system_mute(false);
            }
            guard.did_mute = false;
            guard.prev_muted = None;
        }
    }

    fn maybe_start_stream_bridge(
        app_handle: &tauri::AppHandle,
        settings: &SpeechSettings,
        lang: &str,
        streaming_model_path: Option<PathBuf>,
    ) -> (Option<mpsc::SyncSender<Vec<f32>>>, Option<LiveStreamBridge>) {
        let Some(model_path) = streaming_model_path else {
            return (None, None);
        };
        let explicit_dir = if !settings.local_asr_models_dir.trim().is_empty() {
            Some(PathBuf::from(settings.local_asr_models_dir.trim()))
        } else {
            None
        };
        let supervisor = get_transcribe_supervisor();
        if !supervisor.model_supports_streaming(
            explicit_dir.as_deref(),
            &model_path,
            &settings.local_asr_device,
        ) {
            return (None, None);
        }
        match supervisor.stream_begin(
            explicit_dir.as_deref(),
            &model_path,
            lang,
            &settings.local_asr_device,
            &settings.custom_words,
        ) {
            Ok(true) => {}
            _ => return (None, None),
        }

        let (tx, rx) = mpsc::sync_channel::<Vec<f32>>(256);
        let (res_tx, res_rx) = mpsc::sync_channel::<Result<String, String>>(1);
        let stop_flag = Arc::new(AtomicBool::new(false));
        let stop_clone = Arc::clone(&stop_flag);
        let app_clone = app_handle.clone();
        let supervisor = Arc::clone(supervisor);

        std::thread::spawn(move || {
            let mut batch: Vec<f32> = Vec::with_capacity(SAMPLE_RATE / 2);
            while let Ok(chunk) = rx.recv() {
                batch.extend_from_slice(&chunk);
                // Feed in ~320 ms increments to keep CPU/GPU overhead tiny
                if batch.len() >= 5120 || stop_clone.load(Ordering::Acquire) {
                    let feed = std::mem::take(&mut batch);
                    if let Ok(Some((committed, tentative))) = supervisor.stream_feed(&feed) {
                        let full = if committed.is_empty() {
                            tentative.clone()
                        } else if tentative.is_empty() {
                            committed.clone()
                        } else {
                            format!("{committed} {tentative}")
                        };
                        let _ = app_clone.emit(
                            "native-stt-stream-text",
                            NativeStreamTextEvent {
                                committed,
                                tentative,
                                text: full,
                            },
                        );
                    }
                }
            }
            if !batch.is_empty() {
                let _ = supervisor.stream_feed(&batch);
            }
            let final_res = supervisor.stream_finalize().map(|(text, _lang)| text);
            let _ = res_tx.send(final_res);
        });

        (
            Some(tx),
            Some(LiveStreamBridge {
                result_rx: Mutex::new(Some(res_rx)),
                stop_flag,
            }),
        )
    }

    pub fn start_session(
        &self,
        app_handle: &tauri::AppHandle,
        settings: &SpeechSettings,
        kind: CaptureSessionKind,
        lang: &str,
        streaming_model_path: Option<PathBuf>,
    ) -> Result<&'static str, String> {
        // Stop any prior session cleanly first
        if self.active.lock().unwrap().is_some() {
            let _ = self.stop_internal(false);
        }

        let continuous_mode = matches!(kind, CaptureSessionKind::ContinuousVad);
        let mic_test_only = matches!(kind, CaptureSessionKind::MicTest);
        let vad_enabled = if continuous_mode {
            true
        } else {
            settings.vad_enabled
        };

        let (stream_tx, stream_bridge) = if matches!(kind, CaptureSessionKind::Dictation) {
            Self::maybe_start_stream_bridge(app_handle, settings, lang, streaming_model_path)
        } else {
            (None, None)
        };

        let hangover_ms = if continuous_mode {
            VAD_CONTINUOUS_SILENCE_MS
        } else if stream_bridge.is_some() {
            VAD_STREAMING_HANGOVER_MS
        } else {
            VAD_OFFLINE_HANGOVER_MS
        };

        let (vad, vad_backend) = build_smoothed_vad(settings, hangover_ms, continuous_mode);
        let frames_per_chunk = vad.frame_samples();

        let device_id = Self::resolve_device_id(&settings.microphone_device_id);
        let config = RecorderConfig {
            device: device_id,
            channels: Channels::MixToMono,
            frames_per_chunk: Some(frames_per_chunk),
            ..RecorderConfig::speech()
        };

        let recorder = Recorder::open_with_failure_handler(config, |err| {
            log::warn!("[NativeAudio] Recorder failure callback: {err}");
        })
        .map_err(|e| format!("Nie udało się otworzyć mikrofonu: {e}"))?;

        let sink = CaptureSink::new(
            Some(vad),
            vad_enabled,
            vad_backend,
            continuous_mode,
            mic_test_only,
            app_handle.clone(),
            stream_tx,
        );

        if let Err(err) = recorder.start(sink) {
            let _ = recorder.close();
            if stream_bridge.is_some() {
                get_transcribe_supervisor().stream_reset();
            }
            return Err(format!("Nie udało się uruchomić nagrywania: {}", err.error));
        }

        if matches!(kind, CaptureSessionKind::Dictation) {
            self.apply_mute_if_needed(settings.mute_while_recording);
            self.recording_flag.store(true, Ordering::Release);
            self.continuous_flag.store(false, Ordering::Release);
        } else if continuous_mode {
            self.recording_flag.store(false, Ordering::Release);
            self.continuous_flag.store(true, Ordering::Release);
        } else {
            self.recording_flag.store(false, Ordering::Release);
            self.continuous_flag.store(false, Ordering::Release);
        }

        self.session_counter.fetch_add(1, Ordering::AcqRel);
        *self.active.lock().unwrap() = Some(ActiveCapture {
            recorder,
            kind,
            vad_backend,
            started_at: Instant::now(),
            stream_bridge,
        });

        Ok(vad_backend)
    }

    fn stop_internal(&self, encode_wav: bool) -> Result<Option<NativeRecordingResult>, String> {
        let capture = self.active.lock().unwrap().take();
        self.recording_flag.store(false, Ordering::Release);
        self.continuous_flag.store(false, Ordering::Release);
        self.restore_mute_if_needed();

        let Some(capture) = capture else {
            return Ok(None);
        };

        let stopped = match capture.recorder.stop() {
            Ok(s) => s,
            Err(e) => {
                let _ = capture.recorder.close();
                if capture.stream_bridge.is_some() {
                    get_transcribe_supervisor().stream_reset();
                }
                return Err(format!("Błąd zatrzymywania mikrofonu: {e}"));
            }
        };

        match &stopped.end_reason {
            EndReason::StopCalled => {}
            EndReason::RecorderFailed(e) => {
                log::warn!("[NativeAudio] Recording ended with device error: {e}");
            }
            EndReason::SinkPanicked(msg) => {
                log::error!("[NativeAudio] Recording sink panicked: {msg}");
            }
        }

        let mut sink = stopped.sink;
        if capture.kind == CaptureSessionKind::ContinuousVad && sink.in_utterance && encode_wav {
            sink.flush_continuous_utterance();
        }
        let samples = std::mem::take(&mut sink.samples);
        let input_silent = sink.had_any_chunk && !sink.heard_sound;
        // Drop sink (closes stream_tx sender so streaming thread drains cleanly)
        drop(sink);
        let _ = capture.recorder.close();

        let stream_text = if encode_wav {
            capture.stream_bridge.and_then(|b| b.finalize())
        } else {
            if capture.stream_bridge.is_some() {
                get_transcribe_supervisor().stream_reset();
            }
            None
        };

        if !encode_wav {
            return Ok(None);
        }

        let duration_ms = ((samples.len() as u64) * 1000) / SAMPLE_RATE as u64;
        let sample_count = samples.len();

        // Pad very short non-empty clips so whisper/canary/parakeet don't reject tiny slices
        let padded = if !samples.is_empty() && samples.len() < SAMPLE_RATE {
            let mut buf = samples;
            buf.resize(SAMPLE_RATE * 5 / 4, 0.0);
            buf
        } else {
            samples
        };

        let wav = encode_16khz_mono_wav(&padded)?;
        let wav_base64 = base64::engine::general_purpose::STANDARD.encode(&wav);

        log::debug!(
            "[NativeAudio] Stopped {:?} in {:?}: {} samples ({} ms, vad={}, silent={})",
            capture.kind,
            capture.started_at.elapsed(),
            sample_count,
            duration_ms,
            capture.vad_backend,
            input_silent
        );

        Ok(Some(NativeRecordingResult {
            wav_base64,
            duration_ms,
            sample_count,
            vad_backend: capture.vad_backend.to_string(),
            input_silent,
            stream_text,
        }))
    }

    pub fn stop_recording(&self) -> Result<NativeRecordingResult, String> {
        self.stop_internal(true)?
            .ok_or_else(|| "Brak aktywnego nagrania".to_string())
    }

    pub fn cancel_recording(&self) {
        if let Err(e) = self.stop_internal(false) {
            log::debug!("[NativeAudio] Cancel cleanup note: {e}");
        }
    }
}
