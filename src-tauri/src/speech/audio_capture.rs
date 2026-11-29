//! Native Rust microphone capture (`handy-recorder`) with real VAD (`SileroVad` / `EarshotVad`),
//! smoothed pre-roll & hangover, `AlwaysOn` / `lazy_stream_close` microphone lifecycle,
//! device ID caching, `RecordingReadiness` first-sample notifications, optional system-audio mute,
//! VU level events, live streaming + live long-form chunking to `TranscribeSupervisor`, and
//! continuous VAD utterance emission.

use std::f32::consts::PI;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, Instant};

use base64::Engine;
use handy_recorder::{AudioChunk, Channels, EndReason, ErrorKind, Recorder, RecorderConfig, Sink};
use rustfft::{num_complex::Complex, Fft, FftPlanner};
use serde::{Deserialize, Serialize};
use tauri::{Emitter, Manager};

use crate::config::settings::SpeechSettings;
use crate::speech::chunking::{join_transcripts, Chunker};
use crate::speech::transcribe_ffi::{
    find_runtime_dll, find_silero_vad_model, SileroVadLease,
};
use crate::speech::transcribe_worker::{
    encode_16khz_mono_wav, get_transcribe_supervisor, TranscribeSupervisor,
};
use crate::speech::vad::{
    frames_for_duration_ms, EarshotVad, SmoothedVad, SpeechScorer, VadFrame,
    VoiceActivityDetector, SAMPLE_RATE, VAD_CONTINUOUS_SILENCE_MS, VAD_OFFLINE_HANGOVER_MS,
    VAD_ONSET_MS, VAD_PREFILL_MS, VAD_STREAMING_HANGOVER_MS,
};

const SILERO_VAD_DEFAULT_THRESHOLD: f32 = 0.30;
const EARSHOT_VAD_DEFAULT_THRESHOLD: f32 = 0.50;

fn resolve_silero_vad_threshold(configured: f32) -> f32 {
    // Legacy Web Audio RMS defaults (e.g. 0.015) are not speech probabilities.
    if configured > 0.05 && configured <= 0.95 {
        configured
    } else {
        SILERO_VAD_DEFAULT_THRESHOLD
    }
}

const STREAM_IDLE_TIMEOUT: Duration = Duration::from_secs(30);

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
pub struct NativeRecordingReadyEvent {
    pub session_id: u64,
    pub vad_backend: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NativeRecordingResult {
    pub wav_base64: String,
    pub duration_ms: u64,
    pub sample_count: usize,
    pub vad_backend: String,
    pub input_silent: bool,
    pub stream_text: Option<String>,
    #[serde(default)]
    pub stream_vocabulary_prompted: bool,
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

const FFT_WINDOW_SIZE: usize = 512;
const FFT_BUCKETS: usize = 12;

struct AudioVisualiser {
    fft: Arc<dyn Fft<f32>>,
    hann_window: Vec<f32>,
    fft_input: Vec<Complex<f32>>,
    fft_scratch: Vec<Complex<f32>>,
    sample_buf: Vec<f32>,
    noise_floor: [f32; FFT_BUCKETS],
    bucket_ranges: [(usize, usize); FFT_BUCKETS],
}

impl AudioVisualiser {
    fn new() -> Self {
        let mut planner = FftPlanner::<f32>::new();
        let fft = planner.plan_fft_forward(FFT_WINDOW_SIZE);
        let scratch_len = fft.get_inplace_scratch_len();
        let hann_window: Vec<f32> = (0..FFT_WINDOW_SIZE)
            .map(|i| 0.5 * (1.0 - (2.0 * PI * i as f32 / (FFT_WINDOW_SIZE - 1) as f32).cos()))
            .collect();

        // Log-spaced bins across ~125 Hz .. 6000 Hz at 16 kHz sample rate
        let freq_min = 125.0f32;
        let freq_max = 6000.0f32;
        let bin_hz = SAMPLE_RATE as f32 / FFT_WINDOW_SIZE as f32;
        let max_bin = FFT_WINDOW_SIZE / 2;
        let mut bucket_ranges = [(1usize, 2usize); FFT_BUCKETS];
        for (i, slot) in bucket_ranges.iter_mut().enumerate() {
            let f_lo = freq_min * (freq_max / freq_min).powf(i as f32 / FFT_BUCKETS as f32);
            let f_hi = freq_min * (freq_max / freq_min).powf((i + 1) as f32 / FFT_BUCKETS as f32);
            let b_lo = ((f_lo / bin_hz).floor() as usize).clamp(1, max_bin - 1);
            let b_hi = ((f_hi / bin_hz).ceil() as usize).clamp(b_lo + 1, max_bin);
            *slot = (b_lo, b_hi);
        }

        Self {
            fft,
            hann_window,
            fft_input: vec![Complex::new(0.0, 0.0); FFT_WINDOW_SIZE],
            fft_scratch: vec![Complex::new(0.0, 0.0); scratch_len],
            sample_buf: Vec::with_capacity(FFT_WINDOW_SIZE * 2),
            noise_floor: [-68.0; FFT_BUCKETS],
            bucket_ranges,
        }
    }

    fn feed(&mut self, samples: &[f32]) {
        self.sample_buf.extend_from_slice(samples);
        if self.sample_buf.len() > FFT_WINDOW_SIZE * 2 {
            let drain = self.sample_buf.len() - FFT_WINDOW_SIZE;
            self.sample_buf.drain(..drain);
        }
    }

    fn compute_bands_and_levels(&mut self, latest: &[f32]) -> (f32, f32, Vec<f32>) {
        if latest.is_empty() {
            return (0.0, 0.0, vec![0.0; FFT_BUCKETS]);
        }
        let mut sum_sq = 0.0f32;
        let mut peak = 0.0f32;
        for &s in latest {
            let a = s.abs();
            sum_sq += s * s;
            if a > peak {
                peak = a;
            }
        }
        let rms = (sum_sq / latest.len() as f32).sqrt();

        for slot in &mut self.fft_input {
            *slot = Complex::new(0.0, 0.0);
        }
        let available = self.sample_buf.len().min(FFT_WINDOW_SIZE);
        let offset = FFT_WINDOW_SIZE - available;
        let src_start = self.sample_buf.len() - available;
        for (i, &sample) in self.sample_buf[src_start..].iter().enumerate() {
            let idx = offset + i;
            self.fft_input[idx] = Complex::new(sample * self.hann_window[idx], 0.0);
        }

        self.fft
            .process_with_scratch(&mut self.fft_input, &mut self.fft_scratch);

        let db_min = -68.0f32;
        let db_max = -30.0f32;
        let mut bands = Vec::with_capacity(FFT_BUCKETS);
        for (b, &(b_lo, b_hi)) in self.bucket_ranges.iter().enumerate() {
            let mut max_mag = 0.0f32;
            for c in &self.fft_input[b_lo..b_hi] {
                let mag = c.norm() / FFT_WINDOW_SIZE as f32;
                if mag > max_mag {
                    max_mag = mag;
                }
            }
            let db = 20.0 * (max_mag + 1e-7).log10();
            if db < self.noise_floor[b] {
                self.noise_floor[b] = self.noise_floor[b] * 0.85 + db * 0.15;
            } else {
                self.noise_floor[b] = (self.noise_floor[b] * 0.995 + db * 0.005).min(-45.0);
            }
            let effective_floor = self.noise_floor[b].clamp(db_min, -42.0);
            let norm =
                ((db - effective_floor) / (db_max - effective_floor).max(6.0)).clamp(0.0, 1.0);
            bands.push(norm.powf(0.85));
        }

        (rms.clamp(0.0, 1.0), peak.clamp(0.0, 1.0), bands)
    }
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
            let threshold = resolve_silero_vad_threshold(settings.vad_threshold);
            match SileroVadLease::borrow(&dll_path, &model_path, threshold) {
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

    let earshot = EarshotVad::new(EARSHOT_VAD_DEFAULT_THRESHOLD);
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

struct LiveFinalizeResult {
    text: String,
    vocabulary_prompted: bool,
}

enum LiveBridgeKind {
    Streaming,
    Chunked,
}

struct LiveStreamBridge {
    kind: LiveBridgeKind,
    result_rx: Mutex<Option<mpsc::Receiver<Result<Option<LiveFinalizeResult>, String>>>>,
    stop_flag: Arc<AtomicBool>,
}

impl LiveStreamBridge {
    /// Called AFTER `CaptureSink` has been dropped so the channel closes cleanly.
    fn finalize(self) -> Option<(String, bool)> {
        self.stop_flag.store(true, Ordering::Release);
        let rx = self.result_rx.lock().unwrap().take()?;
        let timeout = match self.kind {
            LiveBridgeKind::Streaming => Duration::from_secs(15),
            LiveBridgeKind::Chunked => Duration::from_secs(90),
        };
        match rx.recv_timeout(timeout) {
            Ok(Ok(Some(res))) => Some((res.text, res.vocabulary_prompted)),
            Ok(Ok(None)) => None,
            Ok(Err(err)) => {
                log::warn!("[NativeAudio] Live bridge finalize error: {err}");
                None
            }
            Err(_) => {
                log::warn!("[NativeAudio] Live bridge finalize timed out");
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
    first_sample_tx: Option<mpsc::SyncSender<()>>,
    visualiser: AudioVisualiser,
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
        first_sample_tx: Option<mpsc::SyncSender<()>>,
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
            first_sample_tx,
            visualiser: AudioVisualiser::new(),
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
        if let Some(tx) = self.first_sample_tx.take() {
            let _ = tx.try_send(());
        }
        self.had_any_chunk = true;
        if !self.heard_sound && !chunk.is_digital_silence() {
            self.heard_sound = true;
        }
        let valid = &chunk.samples[..chunk.valid_frames];
        self.visualiser.feed(valid);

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
            let (rms, peak, bands) = self.visualiser.compute_bands_and_levels(valid);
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

struct OpenMicrophone {
    recorder: Recorder<CaptureSink>,
    failed: Arc<AtomicBool>,
    device_pref: String,
    channel: Option<u16>,
    frame_samples: usize,
}

impl OpenMicrophone {
    fn is_reusable(&self, device_pref: &str, channel: Option<u16>, frame_samples: usize) -> bool {
        !self.failed.load(Ordering::Acquire)
            && self.device_pref == device_pref
            && self.channel == channel
            && self.frame_samples == frame_samples
    }
}

struct ActiveCapture {
    mic: OpenMicrophone,
    kind: CaptureSessionKind,
    vad_backend: &'static str,
    started_at: Instant,
    stream_bridge: Option<LiveStreamBridge>,
}

struct DeviceResolution {
    id: Option<String>,
    from_cache: bool,
}

pub struct NativeAudioManager {
    active: Mutex<Option<ActiveCapture>>,
    open_mic: Mutex<Option<OpenMicrophone>>,
    app_handle: Mutex<Option<tauri::AppHandle>>,
    mute_state: Arc<Mutex<MuteState>>,
    recording_flag: Arc<AtomicBool>,
    continuous_flag: Arc<AtomicBool>,
    always_on: AtomicBool,
    lazy_stream_close: AtomicBool,
    close_generation: Arc<AtomicU64>,
    session_counter: Arc<ArcU64Alias>,
    cached_device: Mutex<Option<(String, String)>>,
}

type ArcU64Alias = AtomicU64;

impl Default for NativeAudioManager {
    fn default() -> Self {
        Self::new()
    }
}

impl NativeAudioManager {
    pub fn new() -> Self {
        Self {
            active: Mutex::new(None),
            open_mic: Mutex::new(None),
            app_handle: Mutex::new(None),
            mute_state: Arc::new(Mutex::new(MuteState::default())),
            recording_flag: Arc::new(AtomicBool::new(false)),
            continuous_flag: Arc::new(AtomicBool::new(false)),
            always_on: AtomicBool::new(false),
            lazy_stream_close: AtomicBool::new(true),
            close_generation: Arc::new(AtomicU64::new(0)),
            session_counter: Arc::new(AtomicU64::new(0)),
            cached_device: Mutex::new(None),
        }
    }

    pub fn is_recording(&self) -> bool {
        self.recording_flag.load(Ordering::Acquire)
    }

    pub fn is_continuous_active(&self) -> bool {
        self.continuous_flag.load(Ordering::Acquire)
    }

    pub fn invalidate_device_cache(&self) {
        *self.cached_device.lock().unwrap() = None;
    }

    pub fn sync_from_settings(&self, app_handle: &tauri::AppHandle, speech: &SpeechSettings) {
        *self.app_handle.lock().unwrap() = Some(app_handle.clone());
        let prev_always_on = self.always_on.swap(speech.always_on_microphone, Ordering::AcqRel);
        self.lazy_stream_close
            .store(speech.lazy_stream_close, Ordering::Release);

        let pref = speech.microphone_device_id.trim().to_string();
        let should_drop_cached = self
            .cached_device
            .lock()
            .unwrap()
            .as_ref()
            .is_some_and(|(cached_pref, _)| cached_pref != &pref);
        if should_drop_cached {
            self.invalidate_device_cache();
        }

        // If an idle stream is open on a different device or AlwaysOn was turned off, drop it.
        if !speech.always_on_microphone && prev_always_on {
            self.close_idle_stream();
            return;
        }
        {
            let mut idle_guard = self.open_mic.lock().unwrap();
            if let Some(mic) = idle_guard.as_ref() {
                if mic.device_pref != pref
                    || mic.channel != speech.microphone_channel
                    || mic.failed.load(Ordering::Acquire)
                {
                    if let Some(old) = idle_guard.take() {
                        let _ = old.recorder.close();
                    }
                }
            }
        }

        if speech.always_on_microphone
            && !self.is_recording()
            && !self.is_continuous_active()
            && self.open_mic.lock().unwrap().is_none()
        {
            let speech_clone = speech.clone();
            let app_clone = app_handle.clone();
            std::thread::Builder::new()
                .name("native-mic-prewarm".into())
                .spawn(move || {
                    if let Some(mgr) = app_clone.try_state::<Arc<NativeAudioManager>>() {
                        mgr.prewarm_stream(&speech_clone);
                    }
                })
                .ok();
        }
    }

    fn prewarm_stream(&self, speech: &SpeechSettings) {
        if self.active.lock().unwrap().is_some() || self.open_mic.lock().unwrap().is_some() {
            return;
        }
        let (vad, _vad_backend) = build_smoothed_vad(speech, VAD_OFFLINE_HANGOVER_MS, false);
        let frames_per_chunk = vad.frame_samples();
        let pref = speech.microphone_device_id.trim().to_string();
        match self.open_recorder_with_cache(&pref, speech.microphone_channel, frames_per_chunk) {
            Ok(mic) => {
                let mut guard = self.open_mic.lock().unwrap();
                if guard.is_none() && self.active.lock().unwrap().is_none() {
                    *guard = Some(mic);
                    log::info!("[NativeAudio] Pre-warmed AlwaysOn microphone stream");
                } else {
                    let _ = mic.recorder.close();
                }
            }
            Err(err) => {
                log::debug!("[NativeAudio] AlwaysOn pre-warm skipped: {err}");
            }
        }
    }

    pub fn close_idle_stream(&self) {
        if let Some(old) = self.open_mic.lock().unwrap().take() {
            let _ = old.recorder.close();
            log::debug!("[NativeAudio] Closed idle microphone stream");
        }
    }

    fn schedule_lazy_close(&self, app_handle: Option<tauri::AppHandle>) {
        let Some(app) = app_handle else {
            self.close_idle_stream();
            return;
        };
        let target_gen = self.close_generation.fetch_add(1, Ordering::SeqCst) + 1;
        let close_gen = Arc::clone(&self.close_generation);
        let _ = std::thread::Builder::new()
            .name("native-mic-lazy-close".into())
            .spawn(move || {
                std::thread::sleep(STREAM_IDLE_TIMEOUT);
                if close_gen.load(Ordering::SeqCst) != target_gen {
                    return;
                }
                if let Some(mgr) = app.try_state::<Arc<NativeAudioManager>>() {
                    if close_gen.load(Ordering::SeqCst) == target_gen
                        && !mgr.always_on.load(Ordering::Acquire)
                        && mgr.active.lock().unwrap().is_none()
                    {
                        log::debug!(
                            "[NativeAudio] Closing idle microphone stream after {:?}",
                            STREAM_IDLE_TIMEOUT
                        );
                        mgr.close_idle_stream();
                    }
                }
            });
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

    fn resolve_device_id(&self, selected_name_or_id: &str) -> DeviceResolution {
        let trimmed = selected_name_or_id.trim();
        if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("default") {
            return DeviceResolution {
                id: None,
                from_cache: false,
            };
        }

        if let Some((cached_pref, cached_id)) = self.cached_device.lock().unwrap().as_ref() {
            if cached_pref == trimmed {
                return DeviceResolution {
                    id: Some(cached_id.clone()),
                    from_cache: true,
                };
            }
        }

        if let Ok(devices) = handy_recorder::list_input_devices() {
            if let Some(d) = devices
                .iter()
                .find(|d| d.id == trimmed || d.name.eq_ignore_ascii_case(trimmed))
            {
                *self.cached_device.lock().unwrap() = Some((trimmed.to_string(), d.id.clone()));
                return DeviceResolution {
                    id: Some(d.id.clone()),
                    from_cache: false,
                };
            }
        }

        DeviceResolution {
            id: None,
            from_cache: false,
        }
    }

    fn open_recorder_with_cache(
        &self,
        device_pref: &str,
        channel: Option<u16>,
        frames_per_chunk: usize,
    ) -> Result<OpenMicrophone, String> {
        let resolution = self.resolve_device_id(device_pref);
        match Self::open_raw_recorder(resolution.id.clone(), device_pref, channel, frames_per_chunk)
        {
            Ok(mic) => Ok(mic),
            Err(err) if resolution.from_cache => {
                log::warn!("[NativeAudio] Cached device open failed ({err}); refreshing devices");
                self.invalidate_device_cache();
                let fresh = self.resolve_device_id(device_pref);
                Self::open_raw_recorder(fresh.id, device_pref, channel, frames_per_chunk)
            }
            Err(err) => Err(err),
        }
    }

    fn open_raw_recorder(
        device_id: Option<String>,
        device_pref: &str,
        channel: Option<u16>,
        frames_per_chunk: usize,
    ) -> Result<OpenMicrophone, String> {
        let try_open = |ch_mode: Channels| -> Result<OpenMicrophone, (ErrorKind, String)> {
            let failed = Arc::new(AtomicBool::new(false));
            let failed_cb = Arc::clone(&failed);
            let config = RecorderConfig {
                device: device_id.clone(),
                channels: ch_mode,
                frames_per_chunk: Some(frames_per_chunk),
                ..RecorderConfig::speech()
            };

            let recorder = Recorder::open_with_failure_handler(config, move |err| {
                log::warn!("[NativeAudio] Recorder failure callback: {err}");
                failed_cb.store(true, Ordering::Release);
            })
            .map_err(|e| {
                let kind = e.kind();
                let msg = match kind {
                    ErrorKind::PermissionDenied => format!("Brak uprawnień do mikrofonu: {e}"),
                    ErrorKind::DeviceUnavailable => format!("Brak dostępnego mikrofonu: {e}"),
                    _ => format!("Nie udało się otworzyć mikrofonu: {e}"),
                };
                (kind, msg)
            })?;

            Ok(OpenMicrophone {
                recorder,
                failed,
                device_pref: device_pref.to_string(),
                channel,
                frame_samples: frames_per_chunk,
            })
        };

        if let Some(ch) = channel {
            match try_open(Channels::Only(ch)) {
                Ok(mic) => return Ok(mic),
                Err((ErrorKind::InvalidChannel, err_msg)) => {
                    log::warn!(
                        "[NativeAudio] Requested channel {} invalid for device ({}); falling back to MixToMono",
                        ch,
                        err_msg
                    );
                }
                Err((_, err_msg)) => return Err(err_msg),
            }
        }

        try_open(Channels::MixToMono).map_err(|(_, msg)| msg)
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
        let Some(caps) = supervisor.model_capabilities_with_device(
            explicit_dir.as_deref(),
            &model_path,
            &settings.local_asr_device,
            settings.local_asr_device_index,
        ) else {
            return (None, None);
        };

        // 1. Native token streaming (e.g. Nemotron 3.5, Voxtral Realtime)
        if caps.supports_streaming {
            let effective_stream_lang = TranscribeSupervisor::resolve_streaming_language(
                &caps,
                lang,
                &settings.preferred_languages,
            );
            if !matches!(
                supervisor.stream_begin_with_device(
                    explicit_dir.as_deref(),
                    &model_path,
                    &effective_stream_lang,
                    &settings.local_asr_device,
                    settings.local_asr_device_index,
                    &settings.custom_words,
                    &settings.whisper_initial_prompt,
                ),
                Ok(true)
            ) {
                return (None, None);
            }

            let (tx, rx) = mpsc::sync_channel::<Vec<f32>>(256);
            let (res_tx, res_rx) =
                mpsc::sync_channel::<Result<Option<LiveFinalizeResult>, String>>(1);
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
                let final_res = supervisor.stream_finalize().map(|(text, _lang, vocab_used)| {
                    if text.trim().is_empty() {
                        None
                    } else {
                        Some(LiveFinalizeResult {
                            text,
                            vocabulary_prompted: vocab_used,
                        })
                    }
                });
                let _ = res_tx.send(final_res);
            });

            return (
                Some(tx),
                Some(LiveStreamBridge {
                    kind: LiveBridgeKind::Streaming,
                    result_rx: Mutex::new(Some(res_rx)),
                    stop_flag,
                }),
            );
        }

        // 2. Live long-form chunking during recording (for non-streaming, finite-window models)
        if !caps.supports_long_form {
            let Some(dll_path) = find_runtime_dll(explicit_dir.as_deref()) else {
                return (None, None);
            };
            let silero_path = if settings.vad_backend.eq_ignore_ascii_case("earshot") {
                None
            } else {
                find_silero_vad_model(explicit_dir.as_deref())
            };
            let vad_threshold = resolve_silero_vad_threshold(settings.vad_threshold);
            let (tx, rx) = mpsc::sync_channel::<Vec<f32>>(256);
            let (res_tx, res_rx) =
                mpsc::sync_channel::<Result<Option<LiveFinalizeResult>, String>>(1);
            let stop_flag = Arc::new(AtomicBool::new(false));
            let app_clone = app_handle.clone();
            let supervisor = Arc::clone(supervisor);
            let lang_owned = lang.to_string();
            let preferred_languages = settings.preferred_languages.clone();
            let prompt = settings.whisper_initial_prompt.clone();
            let force_cpu = settings.local_asr_device.eq_ignore_ascii_case("cpu");
            let device_index = settings.local_asr_device_index;
            let custom_words = settings.custom_words.clone();
            let mark = supervisor.cancel_mark();

            std::thread::spawn(move || {
                let dll_for_vad = dll_path.clone();
                let silero_for_vad = silero_path.clone();
                let mut chunker = Chunker::new(Box::new(move || {
                    if let Some(sp) = silero_for_vad.as_deref()
                        && let Ok(vad) = SileroVadLease::borrow(&dll_for_vad, sp, vad_threshold)
                    {
                        return Ok(Box::new(vad) as Box<dyn SpeechScorer>);
                    }
                    Ok(Box::new(EarshotVad::new(EARSHOT_VAD_DEFAULT_THRESHOLD))
                        as Box<dyn SpeechScorer>)
                }));

                let mut parts: Vec<String> = Vec::new();
                let mut decoded_while_recording = 0usize;
                let mut any_vocab_prompted = false;
                let mut resolved_lang: Option<String> = None;

                while let Ok(frame) = rx.recv() {
                    if supervisor.is_cancelled_since(mark) {
                        let _ = res_tx.send(Ok(None));
                        return;
                    }
                    for chunk in chunker.push(frame) {
                        let eff_lang = resolved_lang.get_or_insert_with(|| {
                            supervisor.resolve_effective_language(
                                explicit_dir.as_deref(),
                                silero_path.as_deref(),
                                Some(&caps),
                                &chunk,
                                &lang_owned,
                                &preferred_languages,
                            )
                        });
                        match supervisor.transcribe_chunk_with_device_and_mark(
                            &dll_path,
                            &model_path,
                            &chunk,
                            eff_lang,
                            force_cpu,
                            device_index,
                            &custom_words,
                            &prompt,
                            mark,
                        ) {
                            Ok(res) => {
                                decoded_while_recording += 1;
                                any_vocab_prompted |= res.vocabulary_prompted;
                                if !res.text.trim().is_empty() {
                                    parts.push(res.text);
                                    let refs: Vec<&str> = parts.iter().map(|s| s.as_str()).collect();
                                    let committed = join_transcripts(&refs);
                                    let _ = app_clone.emit(
                                        "native-stt-stream-text",
                                        NativeStreamTextEvent {
                                            committed: committed.clone(),
                                            tentative: String::new(),
                                            text: committed,
                                        },
                                    );
                                }
                            }
                            Err(err) => {
                                let _ = res_tx.send(Err(err));
                                return;
                            }
                        }
                    }
                }

                // Only finish tail chunks via bridge if recording actually crossed >40s live boundary;
                // short clips (<40s) return None so standard batch transcription runs with full UX.
                if decoded_while_recording == 0 || supervisor.is_cancelled_since(mark) {
                    let _ = res_tx.send(Ok(None));
                    return;
                }

                for chunk in chunker.finish() {
                    let eff_lang = resolved_lang.get_or_insert_with(|| {
                        supervisor.resolve_effective_language(
                            explicit_dir.as_deref(),
                            silero_path.as_deref(),
                            Some(&caps),
                            &chunk,
                            &lang_owned,
                            &preferred_languages,
                        )
                    });
                    match supervisor.transcribe_chunk_with_device_and_mark(
                        &dll_path,
                        &model_path,
                        &chunk,
                        eff_lang,
                        force_cpu,
                        device_index,
                        &custom_words,
                        &prompt,
                        mark,
                    ) {
                        Ok(res) => {
                            any_vocab_prompted |= res.vocabulary_prompted;
                            if !res.text.trim().is_empty() {
                                parts.push(res.text);
                            }
                        }
                        Err(err) => {
                            let _ = res_tx.send(Err(err));
                            return;
                        }
                    }
                }

                let refs: Vec<&str> = parts.iter().map(|s| s.as_str()).collect();
                let full = join_transcripts(&refs);
                log::info!(
                    "[NativeAudio] Live chunked decode completed: {} chunks while recording + tail",
                    decoded_while_recording
                );
                let _ = res_tx.send(Ok(Some(LiveFinalizeResult {
                    text: full,
                    vocabulary_prompted: any_vocab_prompted,
                })));
            });

            return (
                Some(tx),
                Some(LiveStreamBridge {
                    kind: LiveBridgeKind::Chunked,
                    result_rx: Mutex::new(Some(res_rx)),
                    stop_flag,
                }),
            );
        }

        (None, None)
    }

    pub fn start_session(
        &self,
        app_handle: &tauri::AppHandle,
        settings: &SpeechSettings,
        kind: CaptureSessionKind,
        lang: &str,
        streaming_model_path: Option<PathBuf>,
    ) -> Result<&'static str, String> {
        *self.app_handle.lock().unwrap() = Some(app_handle.clone());
        self.always_on
            .store(settings.always_on_microphone, Ordering::Release);
        self.lazy_stream_close
            .store(settings.lazy_stream_close, Ordering::Release);
        self.close_generation.fetch_add(1, Ordering::SeqCst);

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
        } else if matches!(
            stream_bridge.as_ref().map(|b| &b.kind),
            Some(LiveBridgeKind::Streaming)
        ) {
            VAD_STREAMING_HANGOVER_MS
        } else {
            VAD_OFFLINE_HANGOVER_MS
        };

        let (vad, vad_backend) = build_smoothed_vad(settings, hangover_ms, continuous_mode);
        let frames_per_chunk = vad.frame_samples();
        let device_pref = settings.microphone_device_id.trim().to_string();
        let mic_channel = settings.microphone_channel;

        // Reuse pre-warmed AlwaysOn/lazy-closed microphone stream if compatible
        let cached_open = {
            let mut guard = self.open_mic.lock().unwrap();
            match guard.take() {
                Some(mic) if mic.is_reusable(&device_pref, mic_channel, frames_per_chunk) => {
                    Some(mic)
                }
                Some(old) => {
                    let _ = old.recorder.close();
                    None
                }
                None => None,
            }
        };

        let mic = match cached_open {
            Some(m) => m,
            None => self.open_recorder_with_cache(&device_pref, mic_channel, frames_per_chunk)?,
        };

        let (ready_tx, ready_rx) = mpsc::sync_channel::<()>(1);
        let sink = CaptureSink::new(
            Some(vad),
            vad_enabled,
            vad_backend,
            continuous_mode,
            mic_test_only,
            app_handle.clone(),
            stream_tx,
            Some(ready_tx),
        );

        let mic = match mic.recorder.start(sink) {
            Ok(()) => mic,
            Err(err) => {
                let _ = mic.recorder.close();
                // Retry once with a freshly opened recorder in case a cached/warm stream became stale
                let fresh =
                    self.open_recorder_with_cache(&device_pref, mic_channel, frames_per_chunk);
                match fresh {
                    Ok(fresh_mic) => {
                        let (retry_tx, _retry_rx) = mpsc::sync_channel::<()>(1);
                        let retry_vad = build_smoothed_vad(settings, hangover_ms, continuous_mode).0;
                        let retry_sink = CaptureSink::new(
                            Some(retry_vad),
                            vad_enabled,
                            vad_backend,
                            continuous_mode,
                            mic_test_only,
                            app_handle.clone(),
                            None,
                            Some(retry_tx),
                        );
                        if let Err(retry_err) = fresh_mic.recorder.start(retry_sink) {
                            let _ = fresh_mic.recorder.close();
                            if stream_bridge.is_some() {
                                get_transcribe_supervisor().cancel();
                            }
                            return Err(format!(
                                "Nie udało się uruchomić nagrywania: {}",
                                retry_err.error
                            ));
                        }
                        fresh_mic
                    }
                    Err(_) => {
                        if stream_bridge.is_some() {
                            get_transcribe_supervisor().cancel();
                        }
                        return Err(format!("Nie udało się uruchomić nagrywania: {}", err.error));
                    }
                }
            }
        };

        if matches!(kind, CaptureSessionKind::Dictation) {
            self.recording_flag.store(true, Ordering::Release);
            self.continuous_flag.store(false, Ordering::Release);
        } else if continuous_mode {
            self.recording_flag.store(false, Ordering::Release);
            self.continuous_flag.store(true, Ordering::Release);
        } else {
            self.recording_flag.store(false, Ordering::Release);
            self.continuous_flag.store(false, Ordering::Release);
        }

        let session_id = self.session_counter.fetch_add(1, Ordering::AcqRel) + 1;
        *self.active.lock().unwrap() = Some(ActiveCapture {
            mic,
            kind,
            vad_backend,
            started_at: Instant::now(),
            stream_bridge,
        });

        // Emit readiness event & apply mute only once real audio samples arrive
        if !mic_test_only {
            let app_clone = app_handle.clone();
            let sess_counter = Arc::clone(&self.session_counter);
            let rec_flag = Arc::clone(&self.recording_flag);
            let cont_flag = Arc::clone(&self.continuous_flag);
            let mute_state = Arc::clone(&self.mute_state);
            let want_mute = matches!(kind, CaptureSessionKind::Dictation) && settings.mute_while_recording;
            let _ = std::thread::Builder::new()
                .name("native-mic-readiness".into())
                .spawn(move || {
                    if ready_rx.recv_timeout(Duration::from_secs(5)).is_err() {
                        return;
                    }
                    let still_active = sess_counter.load(Ordering::Acquire) == session_id
                        && (rec_flag.load(Ordering::Acquire) || cont_flag.load(Ordering::Acquire));
                    if !still_active {
                        return;
                    }
                    let _ = app_clone.emit(
                        "native-recording-ready",
                        NativeRecordingReadyEvent {
                            session_id,
                            vad_backend: vad_backend.to_string(),
                        },
                    );
                    if want_mute {
                        let mut guard = mute_state.lock().unwrap();
                        if !guard.did_mute
                            && sess_counter.load(Ordering::Acquire) == session_id
                            && rec_flag.load(Ordering::Acquire)
                        {
                            guard.prev_muted = win_set_system_mute(true);
                            guard.did_mute = true;
                        }
                    }
                });
        }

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

        let stopped = match capture.mic.recorder.stop() {
            Ok(s) => s,
            Err(e) => {
                let _ = capture.mic.recorder.close();
                if capture.stream_bridge.is_some() {
                    get_transcribe_supervisor().cancel();
                }
                return Err(format!("Błąd zatrzymywania mikrofonu: {e}"));
            }
        };

        match &stopped.end_reason {
            EndReason::StopCalled => {}
            EndReason::RecorderFailed(e) => {
                log::warn!("[NativeAudio] Recording ended with device error: {e}");
                capture.mic.failed.store(true, Ordering::Release);
            }
            EndReason::SinkPanicked(msg) => {
                log::error!("[NativeAudio] Recording sink panicked: {msg}");
                capture.mic.failed.store(true, Ordering::Release);
            }
        }

        let mut sink = stopped.sink;
        if capture.kind == CaptureSessionKind::ContinuousVad && sink.in_utterance && encode_wav {
            sink.flush_continuous_utterance();
        }
        let samples = std::mem::take(&mut sink.samples);
        let input_silent = sink.had_any_chunk && !sink.heard_sound;
        // Drop sink (closes stream_tx sender so streaming/chunked thread drains cleanly)
        drop(sink);

        let keep_warm = !capture.mic.failed.load(Ordering::Acquire)
            && (self.always_on.load(Ordering::Acquire)
                || self.lazy_stream_close.load(Ordering::Acquire));

        if keep_warm {
            let mut idle_guard = self.open_mic.lock().unwrap();
            if let Some(old) = idle_guard.replace(capture.mic) {
                let _ = old.recorder.close();
            }
            drop(idle_guard);
            if !self.always_on.load(Ordering::Acquire) {
                let app = self.app_handle.lock().unwrap().clone();
                self.schedule_lazy_close(app);
            }
        } else {
            let _ = capture.mic.recorder.close();
        }

        let (stream_text, stream_vocabulary_prompted) = if encode_wav {
            match capture.stream_bridge.and_then(|b| b.finalize()) {
                Some((txt, vocab_used)) => (Some(txt), vocab_used),
                None => (None, false),
            }
        } else {
            if capture.stream_bridge.is_some() {
                get_transcribe_supervisor().cancel();
            }
            (None, false)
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
            stream_vocabulary_prompted,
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
        get_transcribe_supervisor().cancel();
    }
}
