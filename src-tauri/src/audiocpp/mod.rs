use std::{
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::Duration,
};

use serde_json::json;

pub mod client;
pub mod process;
pub mod pth_converter;
pub mod telemetry;
pub mod text_matching;

pub use telemetry::{
    AudioCppActiveContext, AudioCppContextGuard, AudioCppPhaseListener, AudioCppPhaseUpdate,
    AudioCppTarget, AudioCppTelemetry,
};

use crate::runtime_models::{
    ForcedAlignRequest, ForcedAlignResult, WhisperVerifyRequest, WhisperVerifyResult,
};
use client::{AudioCppClient, AudioCppSpeechOptions};
use process::{
    ActiveAudioCppProcess, AudioCppSpawnOptions, collect_models_search_dirs,
    find_audiocpp_binary_with_app_data, find_free_port, is_audiocpp_installed,
    spawn_audiocpp_server_with_dirs_and_hf, wait_for_server_healthy,
};

pub struct AudioCppRuntimeOverrides<'a> {
    pub cpu_expert_layers: Option<u32>,
    pub backend_override: Option<&'a str>,
    pub drama_model_override: Option<&'a str>,
    pub device_id: Option<i32>,
}

pub struct AudioCppGenOptions<'a> {
    pub num_inference_steps: Option<u32>,
    pub guidance_scale: Option<f32>,
    pub backend_override: Option<&'a str>,
    pub device_id: Option<i32>,
}

pub type AudioCppState = Arc<Mutex<AudioCppServer>>;
pub type AudioCppSetupState = Arc<Mutex<process::AudioCppSetupProcess>>;

fn block_on_current_thread<F: std::future::Future>(fut: F) -> Result<F::Output, String> {
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|e| format!("Failed to create tokio runtime: {e}"))?;
    Ok(rt.block_on(fut))
}

pub fn new_state() -> AudioCppState {
    Arc::new(Mutex::new(AudioCppServer::default()))
}

pub fn new_setup_state() -> AudioCppSetupState {
    Arc::new(Mutex::new(process::AudioCppSetupProcess::default()))
}

#[derive(Default)]
pub struct AudioCppServer {
    app_data_dir: Option<PathBuf>,
    custom_models_dir: Option<PathBuf>,
    extra_models_dirs: Vec<PathBuf>,
    hf_cache_dir: Option<PathBuf>,
    active_process: Option<ActiveAudioCppProcess>,
    backend_type: Option<String>,
    cpu_expert_layers: Option<u32>,
    drama_model: Option<String>,
    device_id: Option<i32>,
    max_loaded_models: Option<u32>,
    idle_unload_ms: Option<u64>,
    active_lora_family: Option<String>,
    active_lora_path: Option<String>,
    active_lora_scale: Option<f32>,
    telemetry: AudioCppTelemetry,
}

impl AudioCppServer {
    pub fn telemetry(&self) -> AudioCppTelemetry {
        self.telemetry.clone()
    }

    pub fn set_paths(&mut self, app_data_dir: Option<PathBuf>, custom_models_dir: Option<PathBuf>) {
        self.app_data_dir = app_data_dir;
        self.custom_models_dir = custom_models_dir.filter(|p| !p.as_os_str().is_empty());
    }

    pub fn set_extra_models_dirs(&mut self, extra_models_dirs: Vec<PathBuf>) {
        self.extra_models_dirs = extra_models_dirs
            .into_iter()
            .filter(|p| !p.as_os_str().is_empty())
            .collect();
    }

    pub fn set_hf_cache_dir(&mut self, hf_cache_dir: Option<PathBuf>) {
        self.hf_cache_dir = hf_cache_dir.filter(|p| !p.as_os_str().is_empty());
    }

    pub fn set_server_limits(&mut self, max_loaded_models: u32, idle_unload_sec: u32) {
        let next_max = max_loaded_models.clamp(1, 4);
        let next_idle_ms = if idle_unload_sec == 0 {
            0
        } else {
            u64::from(idle_unload_sec.clamp(30, 1800)) * 1000
        };
        if self.max_loaded_models != Some(next_max) || self.idle_unload_ms != Some(next_idle_ms) {
            self.max_loaded_models = Some(next_max);
            self.idle_unload_ms = Some(next_idle_ms);
            // Force clean restart on next call so updated VRAM limits take effect.
            self.active_process = None;
            self.telemetry.clear_loaded_models();
        }
    }

    pub fn effective_hf_hub_root(&self) -> Option<PathBuf> {
        crate::runtime_models::native_inventory::resolve_hf_hub_cache_root(
            self.hf_cache_dir.as_deref(),
        )
    }

    pub fn effective_search_dirs(&self) -> Vec<PathBuf> {
        let project_root = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
        collect_models_search_dirs(
            self.app_data_dir.as_deref(),
            self.custom_models_dir.as_deref(),
            &self.extra_models_dirs,
            &project_root,
        )
    }

    pub fn is_installed(&self) -> bool {
        is_audiocpp_installed(self.app_data_dir.as_deref())
    }

    pub fn is_running(&mut self) -> bool {
        if let Some(proc) = self.active_process.as_mut()
            && let Ok(None) = proc.child.try_wait()
        {
            return true;
        }
        false
    }

    pub fn stop(&mut self) -> bool {
        let was_running = self.active_process.take().is_some();
        if was_running {
            self.backend_type = None;
        }
        self.telemetry.clear_loaded_models();
        was_running
    }

    pub fn ensure_started(
        &mut self,
        backend: Option<&str>,
        cpu_expert_layers: Option<u32>,
    ) -> Result<u16, String> {
        self.ensure_started_full(backend, cpu_expert_layers, None, None)
    }

    pub fn ensure_started_full(
        &mut self,
        backend: Option<&str>,
        cpu_expert_layers: Option<u32>,
        drama_model: Option<&str>,
        device_id: Option<i32>,
    ) -> Result<u16, String> {
        let (port, _cold) = self.ensure_started_with_status(
            backend,
            cpu_expert_layers,
            drama_model,
            device_id,
            None,
            None,
            None,
        )?;
        Ok(port)
    }

    #[allow(clippy::too_many_arguments)]
    fn ensure_started_with_status(
        &mut self,
        backend: Option<&str>,
        cpu_expert_layers: Option<u32>,
        drama_model: Option<&str>,
        device_id: Option<i32>,
        lora_family: Option<&str>,
        lora_path: Option<&str>,
        lora_scale: Option<f32>,
    ) -> Result<(u16, bool), String> {
        let requested_backend = backend.unwrap_or("cuda");
        let requested_expert_layers = cpu_expert_layers.map(|v| v.min(40));
        let requested_drama_model = drama_model
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned);
        let requested_device = device_id.filter(|d| *d >= 0);
        let requested_lora_path = lora_path
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned);
        let requested_lora_family = requested_lora_path
            .as_ref()
            .and_then(|_| lora_family.map(str::trim).filter(|s| !s.is_empty()))
            .map(ToOwned::to_owned);
        let requested_lora_scale = requested_lora_path
            .as_ref()
            .and_then(|_| lora_scale.filter(|v| v.is_finite() && *v > 0.0));
        let lora_changed = requested_lora_path != self.active_lora_path
            || requested_lora_family != self.active_lora_family
            || requested_lora_scale != self.active_lora_scale;

        if let Some(proc) = self.active_process.as_mut()
            && let Ok(None) = proc.child.try_wait()
            && self.backend_type.as_deref() == Some(requested_backend)
            && (requested_expert_layers.is_none()
                || self.cpu_expert_layers == requested_expert_layers)
            && (requested_drama_model.is_none() || self.drama_model == requested_drama_model)
            && (requested_device.is_none() || self.device_id == requested_device)
            && !lora_changed
        {
            return Ok((proc.port, false));
        }

        self.active_process = None;
        self.telemetry.clear_loaded_models();
        self.telemetry.emit_phase(
            "starting_server",
            "",
            None,
            Some(false),
            "Starting audio.cpp server...",
            Some(requested_backend.to_string()),
        );

        let binary_path = find_audiocpp_binary_with_app_data(self.app_data_dir.as_deref())?;
        let port = find_free_port()?;
        let search_dirs = self.effective_search_dirs();
        let hf_hub_root = self.effective_hf_hub_root();
        let effective_drama_model = requested_drama_model
            .as_deref()
            .or(self.drama_model.as_deref());
        let effective_device = requested_device.or(self.device_id);

        let process = spawn_audiocpp_server_with_dirs_and_hf(AudioCppSpawnOptions {
            binary_path: &binary_path,
            port,
            backend: requested_backend,
            search_dirs: &search_dirs,
            hf_hub_root: hf_hub_root.as_deref(),
            cpu_expert_layers: requested_expert_layers.or(self.cpu_expert_layers),
            drama_model: effective_drama_model,
            device_id: effective_device,
            max_loaded_models: self.max_loaded_models,
            idle_unload_ms: self.idle_unload_ms,
            lora_family: requested_lora_family.as_deref(),
            lora_path: requested_lora_path.as_deref(),
            lora_scale: requested_lora_scale,
            telemetry: Some(self.telemetry.clone()),
        })?;

        block_on_current_thread(wait_for_server_healthy(port, Duration::from_secs(10)))??;

        self.active_process = Some(process);
        self.backend_type = Some(requested_backend.to_string());
        if requested_expert_layers.is_some() {
            self.cpu_expert_layers = requested_expert_layers;
        }
        if requested_drama_model.is_some() {
            self.drama_model = requested_drama_model;
        }
        if requested_device.is_some() {
            self.device_id = requested_device;
        }
        self.active_lora_family = requested_lora_family;
        self.active_lora_path = requested_lora_path;
        self.active_lora_scale = requested_lora_scale;

        Ok((port, true))
    }

    pub fn synthesize_with_options(
        &mut self,
        model_id: &str,
        text: &str,
        speech_options: &AudioCppSpeechOptions<'_>,
        runtime: AudioCppRuntimeOverrides<'_>,
    ) -> Result<(Vec<u8>, u32), String> {
        let lora_path = speech_options
            .lora_path
            .map(str::trim)
            .filter(|s| !s.is_empty());
        let lora_family = lora_path.map(|_| client::lora_option_prefix(model_id));
        let (port, was_cold_start) = self.ensure_started_with_status(
            runtime.backend_override,
            runtime.cpu_expert_layers,
            runtime.drama_model_override,
            runtime.device_id,
            lora_family,
            lora_path,
            speech_options.lora_scale,
        )?;
        let client = AudioCppClient::new(port);

        let loaded_flag = block_on_current_thread(client.is_model_loaded(model_id))
            .ok()
            .flatten();
        let is_loaded =
            loaded_flag.unwrap_or(!was_cold_start && self.telemetry.is_model_loaded(model_id));
        self.telemetry.set_model_loaded(model_id, is_loaded);

        if is_loaded {
            self.telemetry.emit_phase(
                "synthesizing",
                model_id,
                Some(0.4),
                Some(true),
                "Synthesizing audio...",
                None,
            );
        } else {
            self.telemetry.emit_phase(
                "loading_model",
                model_id,
                None,
                Some(false),
                format!("Loading model {model_id}..."),
                Some(model_id.to_string()),
            );
        }

        let result = block_on_current_thread(client.synthesize(model_id, text, speech_options))?;
        if result.is_ok() {
            self.telemetry.set_model_loaded(model_id, true);
        }
        result
    }

    pub fn generate_audio(
        &mut self,
        model_id: &str,
        prompt: &str,
        duration_seconds: f32,
        options: AudioCppGenOptions<'_>,
    ) -> Result<Vec<u8>, String> {
        let port =
            self.ensure_started_full(options.backend_override, None, None, options.device_id)?;
        let client = AudioCppClient::new(port);

        block_on_current_thread(client.generate_audio(
            model_id,
            prompt,
            duration_seconds,
            options.num_inference_steps,
            options.guidance_scale,
        ))?
    }

    pub fn enhance_audio(
        &mut self,
        model_id: &str,
        wav_bytes: &[u8],
        backend_override: Option<&str>,
        device_id: Option<i32>,
    ) -> Result<Vec<u8>, String> {
        let port = self.ensure_started_full(backend_override, None, None, device_id)?;
        let client = AudioCppClient::new(port);
        block_on_current_thread(client.enhance_audio(model_id, wav_bytes))?
    }

    pub fn separate_audio(
        &mut self,
        model_id: &str,
        wav_bytes: &[u8],
        backend_override: Option<&str>,
        device_id: Option<i32>,
    ) -> Result<Vec<client::NamedAudioOutput>, String> {
        let port = self.ensure_started_full(backend_override, None, None, device_id)?;
        let client = AudioCppClient::new(port);
        block_on_current_thread(client.separate_audio(model_id, wav_bytes))?
    }

    pub fn speaker_embedding(
        &mut self,
        model_id: &str,
        wav_bytes: &[u8],
        backend_override: Option<&str>,
        device_id: Option<i32>,
    ) -> Result<Vec<f32>, String> {
        let port = self.ensure_started_full(backend_override, None, None, device_id)?;
        let client = AudioCppClient::new(port);
        block_on_current_thread(client.extract_speaker_embedding(model_id, wav_bytes))?
    }

    pub fn transcribe(
        &mut self,
        audio_path: &Path,
        model_id: &str,
        language: Option<&str>,
        transcription_mode: Option<&str>,
        backend_override: Option<&str>,
        device_id: Option<i32>,
    ) -> Result<String, String> {
        let port = self.ensure_started_full(backend_override, None, None, device_id)?;
        let client = AudioCppClient::new(port);

        block_on_current_thread(client.transcribe(
            audio_path,
            model_id,
            language,
            transcription_mode,
        ))?
    }

    pub fn verify(&mut self, request: WhisperVerifyRequest) -> Result<WhisperVerifyResult, String> {
        let audio_path = Path::new(&request.audio_path);
        let qwen_ref = request
            .qwen_model_path
            .as_deref()
            .unwrap_or(&request.model_path);
        let model_id = match request.asr_backend {
            crate::runtime_models::AsrBackend::Qwen3Asr
                if qwen_ref.to_ascii_lowercase().contains("1.7b") =>
            {
                "qwen3-asr-1.7b"
            }
            crate::runtime_models::AsrBackend::CrisperWhisper => "crisperwhisper",
            crate::runtime_models::AsrBackend::MossTranscribeDiarize => "moss-transcribe-diarize",
            _ => "qwen3-asr",
        };
        let transcription_mode = if matches!(
            request.asr_backend,
            crate::runtime_models::AsrBackend::CrisperWhisper
        ) {
            request.transcription_mode.as_deref()
        } else {
            None
        };

        let backend = if request.use_gpu { "cuda" } else { "cpu" };
        let transcription = self.transcribe(
            audio_path,
            model_id,
            request.language.as_deref(),
            transcription_mode,
            Some(backend),
            request.gpu_device,
        )?;

        let neighbor_json: Vec<serde_json::Value> = request
            .neighbor_texts
            .iter()
            .map(|n| json!({ "offset": n.offset, "text": n.text }))
            .collect();

        let (expected_sim, best) =
            text_matching::best_match(&request.expected_text, &transcription, &neighbor_json);

        Ok(WhisperVerifyResult {
            available: true,
            transcribed_text: transcription,
            similarity: expected_sim,
            confidence: best.similarity,
            best_match_start_offset: Some(best.start_offset),
            best_match_end_offset: Some(best.end_offset),
            best_match_similarity: Some(best.similarity),
            best_match_text: Some(best.text),
            backend: format!("audio.cpp ({model_id})"),
        })
    }

    pub fn align(&mut self, request: ForcedAlignRequest) -> Result<ForcedAlignResult, String> {
        let audio_path = Path::new(&request.audio_path);
        let model_id = match request.backend.trim() {
            "crisperwhisper" => "crisperwhisper",
            _ => "qwen3-forced-aligner",
        };
        let backend = if request.use_gpu { "cuda" } else { "cpu" };

        let port = self.ensure_started(Some(backend), None)?;
        let client = AudioCppClient::new(port);

        block_on_current_thread(client.align(
            audio_path,
            &request.text,
            model_id,
            request.language.as_deref(),
        ))?
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn block_on_current_thread_executes_async_future() {
        let val = super::block_on_current_thread(async { 40 + 2 }).expect("runtime should build");
        assert_eq!(val, 42);
    }
}
