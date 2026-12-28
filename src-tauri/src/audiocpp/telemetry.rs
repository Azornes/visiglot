use std::{
    collections::HashSet,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

const PROGRESS_EMIT_MIN_INTERVAL: Duration = Duration::from_millis(250);
const PROGRESS_EMIT_MIN_DELTA: f32 = 0.02;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AudioCppTarget {
    Audiobook {
        project_id: String,
        chapter_id: String,
        segment_id: String,
    },
    Dubbing {
        row: usize,
    },
}

#[derive(Debug, Clone)]
pub struct AudioCppActiveContext {
    pub model: String,
    pub voice: Option<String>,
    pub backend: String,
    pub target: AudioCppTarget,
}

#[derive(Debug, Clone)]
pub struct AudioCppPhaseUpdate {
    pub phase: String,
    pub model: String,
    pub progress: Option<f32>,
    pub model_loaded: Option<bool>,
    pub message: String,
    pub detail: Option<String>,
    pub context: Option<AudioCppActiveContext>,
}

pub type AudioCppPhaseListener = Arc<dyn Fn(AudioCppPhaseUpdate) + Send + Sync>;

#[derive(Debug, Clone, PartialEq)]
pub struct ParsedAudioCppLog {
    pub phase: &'static str,
    pub progress: Option<f32>,
    pub model_loaded: Option<bool>,
    pub clear_loaded: bool,
    pub message: String,
    pub detail: Option<String>,
}

#[derive(Default)]
struct TelemetryInner {
    listener: Option<AudioCppPhaseListener>,
    context: Option<AudioCppActiveContext>,
    context_gen: u64,
    loaded_models: HashSet<String>,
    active_model: Option<String>,
    last_phase: Option<String>,
    last_progress: Option<f32>,
    last_emit_at: Option<Instant>,
}

/// Thread-safe telemetry hub decoupled from the main `AudioCppServer` mutex so
/// stdout/stderr reader threads can report live model-load progress without blocking.
#[derive(Clone, Default)]
pub struct AudioCppTelemetry {
    inner: Arc<Mutex<TelemetryInner>>,
}

pub struct AudioCppContextGuard {
    telemetry: AudioCppTelemetry,
    context_gen: u64,
}

impl Drop for AudioCppContextGuard {
    fn drop(&mut self) {
        if let Ok(mut inner) = self.telemetry.inner.lock()
            && inner.context_gen == self.context_gen
        {
            inner.context = None;
        }
    }
}

impl AudioCppTelemetry {
    pub fn set_listener(&self, listener: AudioCppPhaseListener) {
        if let Ok(mut inner) = self.inner.lock() {
            inner.listener = Some(listener);
        }
    }

    pub fn set_context(&self, ctx: AudioCppActiveContext) -> AudioCppContextGuard {
        let context_gen = if let Ok(mut inner) = self.inner.lock() {
            inner.context_gen = inner.context_gen.wrapping_add(1);
            inner.active_model = Some(ctx.model.clone());
            inner.context = Some(ctx);
            inner.context_gen
        } else {
            0
        };
        AudioCppContextGuard {
            telemetry: self.clone(),
            context_gen,
        }
    }

    pub fn clear_loaded_models(&self) {
        if let Ok(mut inner) = self.inner.lock() {
            inner.loaded_models.clear();
            inner.last_phase = None;
            inner.last_progress = None;
            inner.last_emit_at = None;
        }
    }

    pub fn set_model_loaded(&self, model_id: &str, loaded: bool) {
        let key = model_id.trim().to_ascii_lowercase();
        if key.is_empty() {
            return;
        }
        if let Ok(mut inner) = self.inner.lock() {
            if loaded {
                inner.loaded_models.insert(key);
                inner.active_model = Some(model_id.trim().to_string());
            } else {
                inner.loaded_models.remove(&key);
            }
        }
    }

    pub fn is_model_loaded(&self, model_id: &str) -> bool {
        let key = model_id.trim().to_ascii_lowercase();
        self.inner
            .lock()
            .is_ok_and(|inner| inner.loaded_models.contains(&key))
    }

    pub fn loaded_models_snapshot(&self) -> Vec<String> {
        self.inner
            .lock()
            .map(|inner| {
                let mut list: Vec<String> = inner.loaded_models.iter().cloned().collect();
                list.sort();
                list
            })
            .unwrap_or_default()
    }

    pub fn emit_phase(
        &self,
        phase: &str,
        model: &str,
        progress: Option<f32>,
        model_loaded: Option<bool>,
        message: impl Into<String>,
        detail: Option<String>,
    ) {
        let (listener, update) = {
            let Ok(mut inner) = self.inner.lock() else {
                return;
            };
            let now = Instant::now();
            let same_phase = inner.last_phase.as_deref() == Some(phase);
            if same_phase && matches!(phase, "loading_model" | "warming_up" | "model_loaded") {
                let elapsed_ok = inner
                    .last_emit_at
                    .is_none_or(|t| now.duration_since(t) >= PROGRESS_EMIT_MIN_INTERVAL);
                let delta_ok = match (inner.last_progress, progress) {
                    (Some(prev), Some(curr)) => (curr - prev).abs() >= PROGRESS_EMIT_MIN_DELTA,
                    (None, Some(_)) => true,
                    _ => false,
                };
                if phase == "model_loaded" || !delta_ok && !elapsed_ok {
                    return;
                }
                if !delta_ok && matches!(phase, "loading_model") && progress.is_some() {
                    return;
                }
            }

            let effective_model = if model.trim().is_empty() {
                inner
                    .active_model
                    .clone()
                    .or_else(|| inner.context.as_ref().map(|c| c.model.clone()))
                    .unwrap_or_else(|| "audio.cpp".to_string())
            } else {
                model.trim().to_string()
            };

            inner.last_phase = Some(phase.to_string());
            inner.last_progress = progress;
            inner.last_emit_at = Some(now);
            if model_loaded == Some(true) {
                inner
                    .loaded_models
                    .insert(effective_model.to_ascii_lowercase());
            }

            let update = AudioCppPhaseUpdate {
                phase: phase.to_string(),
                model: effective_model,
                progress,
                model_loaded,
                message: message.into(),
                detail,
                context: inner.context.clone(),
            };
            (inner.listener.clone(), update)
        };

        if let Some(cb) = listener {
            cb(update);
        }
    }

    /// Parses an `audio.cpp` stdout/stderr log line, emits throttled telemetry updates when
    /// relevant, and returns `true` when the line should be logged at `INFO` level.
    pub fn ingest_log_line(&self, line: &str) -> bool {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            return false;
        }
        let lower = trimmed.to_ascii_lowercase();
        if lower.contains("cuda graph id") && lower.contains("reused") {
            return false;
        }

        if let Some(parsed) = parse_audiocpp_log_line(trimmed) {
            if parsed.clear_loaded {
                self.clear_loaded_models();
            }
            self.emit_phase(
                parsed.phase,
                "",
                parsed.progress,
                parsed.model_loaded,
                parsed.message,
                parsed.detail,
            );
            return true;
        }

        lower.contains("load_backend:")
            || lower.contains("runtime.load.")
            || lower.contains("server.load.")
            || lower.contains("weights.upload_progress")
            || lower.contains("[server]")
            || lower.contains("cuda graph warmup")
            || lower.contains("error")
            || lower.contains("failed")
    }
}

fn extract_progress_fraction(text: &str) -> Option<f32> {
    let lower = text.to_ascii_lowercase();
    for key in [
        "progress=",
        "progress:",
        "\"progress\":",
        "pct=",
        "pct:",
        "percent=",
        "percent:",
        "ratio=",
        "ratio:",
        "server.load.progress=",
        "server.load.progress:",
        "server.load.progress ",
        "weights.upload_progress=",
        "weights.upload_progress:",
        "weights.upload_progress ",
    ] {
        if let Some(idx) = lower.find(key) {
            let rest = text[idx + key.len()..]
                .trim_start()
                .trim_start_matches(['"', ':']);
            let token: String = rest
                .chars()
                .take_while(|c| c.is_ascii_digit() || *c == '.')
                .collect();
            if let Ok(val) = token.parse::<f32>()
                && val.is_finite()
            {
                let normalized = if val > 1.0 && val <= 100.0 {
                    val / 100.0
                } else {
                    val
                };
                if (0.0..=1.0).contains(&normalized) {
                    return Some(normalized);
                }
            }
        }
    }

    // Fallback: look for an explicit percentage token like "42%" or "68.5%".
    let bytes = text.as_bytes();
    for (i, &b) in bytes.iter().enumerate() {
        if b == b'%' {
            let mut start = i;
            while start > 0 && (bytes[start - 1].is_ascii_digit() || bytes[start - 1] == b'.') {
                start -= 1;
            }
            if start < i
                && let Ok(val) = text[start..i].parse::<f32>()
                && (0.0..=100.0).contains(&val)
            {
                return Some(val / 100.0);
            }
        }
    }

    None
}

fn extract_key_token<'a>(text: &'a str, key: &str) -> Option<&'a str> {
    let lower = text.to_ascii_lowercase();
    let idx = lower.find(key)?;
    let rest = text[idx + key.len()..].trim_start();
    let rest = rest
        .strip_prefix('=')
        .or_else(|| rest.strip_prefix(':'))
        .unwrap_or(rest)
        .trim_start()
        .trim_start_matches('"');
    let end = rest
        .find(|c: char| c.is_whitespace() || matches!(c, ',' | ';' | '"' | '}' | ']'))
        .unwrap_or(rest.len());
    let token = rest[..end].trim();
    (!token.is_empty()).then_some(token)
}

/// Parses structured `--load-progress 1` keys and runtime lifecycle lines emitted by `audiocpp_server`.
pub fn parse_audiocpp_log_line(line: &str) -> Option<ParsedAudioCppLog> {
    let trimmed = line.trim();
    let lower = trimmed.to_ascii_lowercase();

    if lower.contains("[server] idle") && lower.contains("unloaded") {
        return Some(ParsedAudioCppLog {
            phase: "unloaded",
            progress: None,
            model_loaded: Some(false),
            clear_loaded: true,
            message: "Model unloaded after idle timeout".to_string(),
            detail: Some(trimmed.to_string()),
        });
    }

    if lower.contains("load_backend:") && lower.contains("loaded ") {
        let backend_hint = if lower.contains("cuda") {
            "CUDA"
        } else if lower.contains("vulkan") {
            "Vulkan"
        } else if lower.contains("cpu") {
            "CPU"
        } else {
            "backend"
        };
        return Some(ParsedAudioCppLog {
            phase: "starting_server",
            progress: None,
            model_loaded: None,
            clear_loaded: false,
            message: format!("Initialized {backend_hint} backend"),
            detail: Some(backend_hint.to_string()),
        });
    }

    if lower.contains("cuda graph warmup complete") {
        return Some(ParsedAudioCppLog {
            phase: "model_loaded",
            progress: Some(1.0),
            model_loaded: Some(true),
            clear_loaded: false,
            message: "Model loaded and warmed up".to_string(),
            detail: Some("CUDA warmup".to_string()),
        });
    }

    if lower.contains("cuda graph warmup") || lower.contains("warming up") {
        return Some(ParsedAudioCppLog {
            phase: "warming_up",
            progress: extract_progress_fraction(trimmed),
            model_loaded: Some(false),
            clear_loaded: false,
            message: "Warming up CUDA graphs...".to_string(),
            detail: Some("CUDA warmup".to_string()),
        });
    }

    if lower.contains("weights.upload_progress") || lower.contains("server.load.progress") {
        let progress = extract_progress_fraction(trimmed);
        let pct_label = progress.map(|p| format!("{}%", (p * 100.0).round() as u32));
        let done = progress.is_some_and(|p| p >= 0.999);
        return Some(ParsedAudioCppLog {
            phase: if done { "warming_up" } else { "loading_model" },
            progress,
            model_loaded: Some(false),
            clear_loaded: false,
            message: match &pct_label {
                Some(pct) => format!("Loading model weights ({pct})..."),
                None => "Loading model weights...".to_string(),
            },
            detail: pct_label,
        });
    }

    if lower.contains("runtime.load.phase") {
        let raw_phase = extract_key_token(trimmed, "runtime.load.phase")
            .unwrap_or("loading")
            .to_string();
        let phase_lower = raw_phase.to_ascii_lowercase();
        let progress = extract_progress_fraction(trimmed);
        let (phase, model_loaded, message) = if phase_lower.contains("ready")
            || phase_lower.contains("loaded")
            || phase_lower == "done"
        {
            ("model_loaded", Some(true), "Model loaded".to_string())
        } else if phase_lower.contains("warm") || phase_lower.contains("graph") {
            ("warming_up", Some(false), "Warming up model...".to_string())
        } else {
            (
                "loading_model",
                Some(false),
                format!("Loading model ({raw_phase})..."),
            )
        };
        return Some(ParsedAudioCppLog {
            phase,
            progress,
            model_loaded,
            clear_loaded: false,
            message,
            detail: Some(raw_phase),
        });
    }

    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex as StdMutex;

    #[test]
    fn parses_weights_upload_and_server_load_progress_formats() {
        let upload = parse_audiocpp_log_line("drama.weights.upload_progress=0.42")
            .expect("should parse upload progress");
        assert_eq!(upload.phase, "loading_model");
        assert!((upload.progress.unwrap() - 0.42).abs() < 1e-4);
        assert_eq!(upload.detail.as_deref(), Some("42%"));

        let server_pct =
            parse_audiocpp_log_line("server.load.progress: 75%").expect("should parse percentage");
        assert_eq!(server_pct.phase, "loading_model");
        assert!((server_pct.progress.unwrap() - 0.75).abs() < 1e-4);

        let server_done = parse_audiocpp_log_line("server.load.progress=1.0")
            .expect("should parse complete load");
        assert_eq!(server_done.phase, "warming_up");
        assert!((server_done.progress.unwrap() - 1.0).abs() < 1e-4);
    }

    #[test]
    fn parses_runtime_load_phase_cuda_warmup_backend_and_idle_unload() {
        let phase = parse_audiocpp_log_line("runtime.load.phase=uploading_weights progress=0.5")
            .expect("should parse load phase");
        assert_eq!(phase.phase, "loading_model");
        assert_eq!(phase.detail.as_deref(), Some("uploading_weights"));
        assert!((phase.progress.unwrap() - 0.5).abs() < 1e-4);

        let backend = parse_audiocpp_log_line(
            "load_backend: loaded CUDA backend from C:\\bin\\ggml-cuda.dll",
        )
        .expect("should parse backend");
        assert_eq!(backend.phase, "starting_server");
        assert_eq!(backend.detail.as_deref(), Some("CUDA"));

        let warmed =
            parse_audiocpp_log_line("ggml_backend_cuda_graph_compute: CUDA graph warmup complete")
                .expect("should parse warmup complete");
        assert_eq!(warmed.phase, "model_loaded");
        assert_eq!(warmed.model_loaded, Some(true));

        let idle = parse_audiocpp_log_line("[server] idle 300000 ms: unloaded 1 model(s)")
            .expect("should parse idle unload");
        assert_eq!(idle.phase, "unloaded");
        assert!(idle.clear_loaded);
        assert_eq!(idle.model_loaded, Some(false));
    }

    #[test]
    fn ignores_reused_cuda_graph_spam_and_tracks_context_guard() {
        let telemetry = AudioCppTelemetry::default();
        let captured = Arc::new(StdMutex::new(Vec::<AudioCppPhaseUpdate>::new()));
        let captured_cb = captured.clone();
        telemetry.set_listener(Arc::new(move |u| {
            captured_cb.lock().unwrap().push(u);
        }));

        assert!(!telemetry.ingest_log_line("CUDA Graph id 2 reused"));
        assert!(captured.lock().unwrap().is_empty());

        {
            let _guard = telemetry.set_context(AudioCppActiveContext {
                model: "drama-3".to_string(),
                voice: Some("default".to_string()),
                backend: "audiocpp".to_string(),
                target: AudioCppTarget::Audiobook {
                    project_id: "p1".to_string(),
                    chapter_id: "c1".to_string(),
                    segment_id: "s1".to_string(),
                },
            });
            assert!(telemetry.ingest_log_line("drama.weights.upload_progress=0.33"));
            assert!(
                telemetry
                    .ingest_log_line("ggml_backend_cuda_graph_compute: CUDA graph warmup complete")
            );
            // Repeated warmup complete line is throttled.
            assert!(
                telemetry
                    .ingest_log_line("ggml_backend_cuda_graph_compute: CUDA graph warmup complete")
            );
            assert!(telemetry.is_model_loaded("drama-3"));
        }

        let events = captured.lock().unwrap();
        assert_eq!(events.len(), 2);
        assert_eq!(events[0].phase, "loading_model");
        assert_eq!(events[0].model, "drama-3");
        assert!(events[0].context.is_some());
        assert_eq!(events[1].phase, "model_loaded");
        assert_eq!(events[1].model_loaded, Some(true));
        drop(events);

        // After guard drop, context is cleared cleanly.
        telemetry.emit_phase("unloaded", "drama-3", None, Some(false), "unloaded", None);
        assert!(captured.lock().unwrap().last().unwrap().context.is_none());
    }
}
