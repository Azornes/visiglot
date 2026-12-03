use crate::audio::{decode_wav_to_s16le_mono, encode_pcm_s16le_wav_bytes, inspect_wav_info};
use crate::audiocpp::client::AudioCppSpeechOptions;
use crate::audiocpp::AudioCppState;
use crate::commands::runtime_commands::resolve_audiocpp_runtime_env;
use crate::config::{AppSettings, SettingsManager};
use crate::gemini_api::GeminiApiClient;
use crate::plugins::{get_native_plugin_manager, run_native_plugin_task};
use crate::runtime_models::{FishReferenceInput, TtsSynthesisOptions};
use crate::speech::transcribe_worker::get_transcribe_supervisor;
use abi_stable::std_types::RStr;
use base64::engine::general_purpose::STANDARD;
use base64::Engine;
pub use ocr_translator_sdk::tts::TtsAudioResponse;
use ocr_translator_sdk::{
    build_openai_tts_payload, resolve_http_tts_params, run_piper_cli_synthesis,
    HttpTtsEngineConfig, HttpTtsProviderKind, PiperCliSynthesisOutcome,
};
use serde_json::json;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

pub mod dubbing;
pub(crate) mod postprocess;
pub(crate) mod prompt;
pub(crate) mod segments;

struct NativePluginTtsRequest<'a> {
    plugin_id: &'a str,
    trimmed_text: &'a str,
    lang: &'a str,
    voice: &'a str,
    speed: f32,
    app_settings: &'a AppSettings,
    try_piper_cli_first: bool,
}

struct HttpTtsSynthesisRequest<'a> {
    endpoint: &'a str,
    api_key: Option<&'a str>,
    model: &'a str,
    text: &'a str,
    voice: &'a str,
    speed: f32,
    provider_label: &'a str,
    endpoint_label: Option<&'a str>,
}

pub fn try_synthesize_with_piper_cli(
    text: &str,
    voice: &str,
    piper_dir: &str,
) -> Option<TtsAudioResponse> {
    let PiperCliSynthesisOutcome::Synthesized(wav_bytes) =
        run_piper_cli_synthesis(text, voice, piper_dir, dirs::data_local_dir().as_deref())
    else {
        return None;
    };
    let b64 = STANDARD.encode(&wav_bytes);
    Some(TtsAudioResponse {
        audio_base64: b64,
        format: "wav".to_string(),
        sample_rate: 22050,
        channels: 1,
        message: None,
    })
}

fn parse_native_tts_output(raw: &str) -> TtsAudioResponse {
    serde_json::from_str::<TtsAudioResponse>(raw).unwrap_or_else(|_| TtsAudioResponse {
        audio_base64: raw.to_string(),
        format: "wav".to_string(),
        sample_rate: 22050,
        channels: 1,
        message: None,
    })
}

async fn try_piper_cli_fallback(
    plugin_key: &str,
    text: &str,
    voice: &str,
    piper_dir: &str,
) -> Option<TtsAudioResponse> {
    if plugin_key != "piper_tts" {
        return None;
    }
    let text = text.to_string();
    let voice = voice.to_string();
    let piper_dir = piper_dir.to_string();
    tokio::task::spawn_blocking(move || try_synthesize_with_piper_cli(&text, &voice, &piper_dir))
        .await
        .ok()
        .flatten()
}

pub struct TtsManager {
    settings_manager: Arc<SettingsManager>,
    http_client: reqwest::Client,
    audiocpp_backend: Option<AudioCppState>,
}

impl TtsManager {
    pub fn new(settings_manager: Arc<SettingsManager>) -> Self {
        let http_client = reqwest::Client::builder()
            .timeout(Duration::from_secs(30))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        Self {
            settings_manager,
            http_client,
            audiocpp_backend: None,
        }
    }

    pub fn with_runtime_states(mut self, audiocpp_backend: Option<AudioCppState>) -> Self {
        self.audiocpp_backend = audiocpp_backend;
        self
    }

    pub async fn synthesize(
        &self,
        text: &str,
        lang: &str,
        override_provider: Option<&str>,
        override_voice: Option<&str>,
        override_speed: Option<f32>,
    ) -> Result<TtsAudioResponse, String> {
        self.synthesize_with_options(
            text,
            lang,
            override_provider,
            override_voice,
            override_speed,
            None,
        )
        .await
    }

    pub async fn synthesize_with_options(
        &self,
        text: &str,
        lang: &str,
        override_provider: Option<&str>,
        override_voice: Option<&str>,
        override_speed: Option<f32>,
        extra_options: Option<TtsSynthesisOptions>,
    ) -> Result<TtsAudioResponse, String> {
        let trimmed_text = text.trim();
        if trimmed_text.is_empty() {
            return Err("Tekst do syntezy mowy jest pusty".to_string());
        }

        let app_settings = self.settings_manager.get();
        let tts_cfg = &app_settings.tts;

        let provider_raw = override_provider
            .filter(|p| !p.trim().is_empty())
            .unwrap_or(tts_cfg.active_provider.as_str());

        let provider = Self::canonical_tts_provider(provider_raw);

        let voice = override_voice
            .filter(|v| !v.trim().is_empty())
            .unwrap_or(tts_cfg.voice.as_str());

        let speed = override_speed.unwrap_or(tts_cfg.speed);

        // 1. Web Speech API (WebView2 / JS execution)
        if provider == "web_speech" {
            return Ok(TtsAudioResponse {
                audio_base64: String::new(),
                format: "web_speech".to_string(),
                sample_rate: 24000,
                channels: 1,
                message: Some("Web Speech API jest odtwarzane bezpośrednio przez silnik mowy przeglądarki".to_string()),
            });
        }

        // 2. Runtime AI & Remote Dubbing Providers (per-request options, zero plugin re-init)
        if matches!(
            provider.as_str(),
            "dots-tts" | "fish-speech" | "voxcpm" | "audiocpp" | "gemini-tts"
        ) {
            return self
                .synthesize_runtime_or_gemini(
                    &provider,
                    trimmed_text,
                    lang,
                    voice,
                    &app_settings,
                    extra_options,
                )
                .await;
        }

        // 3. Jeśli dostępna jest natywna wtyczka C-ABI w folderze plugins/, uruchamiamy ją priorytetowo!
        let mgr = get_native_plugin_manager();
        if mgr.has_tts(&provider) {
            return self
                .synthesize_via_native_plugin(NativePluginTtsRequest {
                    plugin_id: &provider,
                    trimmed_text,
                    lang,
                    voice,
                    speed,
                    app_settings: &app_settings,
                    try_piper_cli_first: false,
                })
                .await;
        }

        // 4. Fallback awaryjny (gdyby biblioteki .dll w folderze plugins/ nie zostały skompilowane)
        match provider.as_str() {
            "openai" | "openai_tts" | "custom_http" | "custom_http_tts" => {
                let kind = if matches!(provider.as_str(), "openai" | "openai_tts") {
                    HttpTtsProviderKind::OpenAi
                } else {
                    HttpTtsProviderKind::Custom
                };
                let http_cfg = Self::build_http_tts_config(&app_settings, speed);
                let params =
                    resolve_http_tts_params(kind, &http_cfg, voice).map_err(|e| e.to_string())?;
                let endpoint_label = (kind == HttpTtsProviderKind::Custom)
                    .then_some(params.endpoint.as_str());

                self.synthesize_via_http(HttpTtsSynthesisRequest {
                    endpoint: &params.endpoint,
                    api_key: params.api_key.as_deref(),
                    model: &params.model,
                    text: trimmed_text,
                    voice: &params.voice,
                    speed,
                    provider_label: params.provider_label,
                    endpoint_label,
                })
                .await
            }
            plugin_id => {
                self.synthesize_via_native_plugin(NativePluginTtsRequest {
                    plugin_id,
                    trimmed_text,
                    lang,
                    voice,
                    speed,
                    app_settings: &app_settings,
                    try_piper_cli_first: true,
                })
                .await
            }
        }
    }

    pub(crate) fn canonical_tts_provider(raw: &str) -> String {
        let stripped = raw.trim().strip_prefix("plugin:").unwrap_or(raw.trim());
        match stripped.to_ascii_lowercase().as_str() {
            "web_speech" | "webspeech" | "system" => "web_speech".to_string(),
            "piper" | "piper_tts" => "piper_tts".to_string(),
            "pocket" | "pocket_tts" => "pocket_tts".to_string(),
            "openai" | "openai_tts" => "openai_tts".to_string(),
            "custom" | "custom_http" | "custom_http_tts" => "custom_http_tts".to_string(),
            "dots-tts" | "dots_tts" | "dots.tts" | "dots" => "dots-tts".to_string(),
            "fish-speech" | "fish_speech" | "fish-speech-s2-pro" | "fish" => "fish-speech".to_string(),
            "voxcpm" | "voxcpm2" => "voxcpm".to_string(),
            "audiocpp" | "audio.cpp" | "drama-3" | "drama3" | "fish_drama3" => "audiocpp".to_string(),
            "gemini-tts" | "gemini_tts" | "gemini-api" | "gemini" => "gemini-tts".to_string(),
            _ => stripped.to_string(),
        }
    }

    async fn synthesize_runtime_or_gemini(
        &self,
        backend_name: &str,
        text: &str,
        lang: &str,
        voice: &str,
        app_settings: &AppSettings,
        extra_options: Option<TtsSynthesisOptions>,
    ) -> Result<TtsAudioResponse, String> {
        let tts_cfg = &app_settings.tts;
        let mut opts = extra_options.unwrap_or_default();

        if opts.reference_audio_path.as_deref().is_none_or(|s| s.trim().is_empty())
            && !tts_cfg.reference_audio_path.trim().is_empty()
        {
            opts.reference_audio_path = Some(tts_cfg.reference_audio_path.trim().to_string());
        }
        if opts.prompt_audio_path.as_deref().is_none_or(|s| s.trim().is_empty()) {
            opts.prompt_audio_path = opts.reference_audio_path.clone();
        }
        if opts.prompt_text.as_deref().is_none_or(|s| s.trim().is_empty())
            && !tts_cfg.reference_text.trim().is_empty()
        {
            opts.prompt_text = Some(tts_cfg.reference_text.trim().to_string());
        }
        if opts.style_prompt.as_deref().is_none_or(|s| s.trim().is_empty())
            && !tts_cfg.style_prompt.trim().is_empty()
        {
            opts.style_prompt = Some(tts_cfg.style_prompt.trim().to_string());
        }
        if opts.language.as_deref().is_none_or(|s| s.trim().is_empty()) && !lang.trim().is_empty() {
            opts.language = Some(lang.trim().to_string());
        }
        if opts.use_gpu.is_none() {
            opts.use_gpu = Some(tts_cfg.use_gpu);
        }
        if opts.gpu_device.is_none() {
            opts.gpu_device = tts_cfg.gpu_device;
        }
        if opts.seed.is_none() {
            opts.seed = tts_cfg.seed;
        }
        if opts.temperature.is_none() {
            opts.temperature = Some(tts_cfg.temperature);
        }
        if opts.top_p.is_none() {
            opts.top_p = Some(tts_cfg.top_p);
        }
        if opts.cpu_expert_layers.is_none() && tts_cfg.cpu_expert_layers > 0 {
            opts.cpu_expert_layers = Some(tts_cfg.cpu_expert_layers);
        }
        if opts.audiocpp_backend.is_none() && !tts_cfg.audiocpp_backend.trim().is_empty() {
            opts.audiocpp_backend = Some(tts_cfg.audiocpp_backend.trim().to_string());
        }
        if opts.top_k.is_none() {
            opts.top_k = Some(tts_cfg.top_k);
        }
        if opts.torch_compile.is_none() && tts_cfg.use_torch_compile {
            opts.torch_compile = Some(true);
        }
        if opts.language_code.as_deref().is_none_or(|s| s.trim().is_empty())
            && !tts_cfg.gemini_language_code.trim().is_empty()
        {
            opts.language_code = Some(tts_cfg.gemini_language_code.trim().to_string());
        }
        match backend_name {
            "dots-tts" => {
                if opts.num_steps.is_none() {
                    opts.num_steps = Some(tts_cfg.dots_num_steps);
                }
                if opts.guidance_scale.is_none() {
                    opts.guidance_scale = Some(tts_cfg.dots_guidance_scale);
                }
                if opts.speaker_scale.is_none() {
                    opts.speaker_scale = Some(tts_cfg.dots_speaker_scale);
                }
                if opts.ode_method.is_none() && !tts_cfg.dots_ode_method.trim().is_empty() {
                    opts.ode_method = Some(tts_cfg.dots_ode_method.trim().to_string());
                }
                if opts.template_name.is_none() && !tts_cfg.dots_template_name.trim().is_empty() {
                    opts.template_name = Some(tts_cfg.dots_template_name.trim().to_string());
                }
                if opts.normalize_text.is_none() {
                    opts.normalize_text = Some(tts_cfg.dots_normalize_text);
                }
                if !tts_cfg.dots_language.trim().is_empty() {
                    opts.language = Some(tts_cfg.dots_language.trim().to_string());
                }
            }
            "fish-speech" => {
                if opts.use_local.is_none() {
                    opts.use_local = Some(tts_cfg.fish_use_local);
                }
                if opts.reference_id.is_none() && !tts_cfg.fish_reference_id.trim().is_empty() {
                    opts.reference_id = Some(tts_cfg.fish_reference_id.trim().to_string());
                }
                if opts.latency.is_none() && !tts_cfg.fish_latency.trim().is_empty() {
                    opts.latency = Some(tts_cfg.fish_latency.trim().to_string());
                }
                if opts.chunk_length.is_none() {
                    opts.chunk_length = Some(tts_cfg.fish_chunk_length);
                }
                if opts.max_new_tokens.is_none() {
                    opts.max_new_tokens = Some(tts_cfg.fish_max_new_tokens);
                }
                if opts.repetition_penalty.is_none() {
                    opts.repetition_penalty = Some(tts_cfg.fish_repetition_penalty);
                }
                if opts.use_memory_cache.is_none() && tts_cfg.fish_use_memory_cache {
                    opts.use_memory_cache = Some(true);
                }
                if opts.extra_references.is_none() && !tts_cfg.fish_extra_references.is_empty() {
                    let mapped: Vec<FishReferenceInput> = tts_cfg
                        .fish_extra_references
                        .iter()
                        .filter(|r| !r.audio_path.trim().is_empty())
                        .map(|r| FishReferenceInput {
                            audio_path: r.audio_path.trim().to_string(),
                            prompt_text: r.prompt_text.trim().to_string(),
                        })
                        .collect();
                    if !mapped.is_empty() {
                        opts.extra_references = Some(mapped);
                    }
                }
            }
            "voxcpm" => {
                if opts.cfg_value.is_none() {
                    opts.cfg_value = Some(tts_cfg.voxcpm_cfg_value);
                }
                if opts.inference_timesteps.is_none() {
                    opts.inference_timesteps = Some(tts_cfg.voxcpm_inference_timesteps);
                }
                if opts.denoise.is_none() {
                    opts.denoise = Some(tts_cfg.voxcpm_denoise);
                }
                if opts.retry_badcase.is_none() {
                    opts.retry_badcase = Some(tts_cfg.voxcpm_retry_badcase);
                }
                if opts.normalize_text.is_none() {
                    opts.normalize_text = Some(tts_cfg.voxcpm_normalize_text);
                }
            }
            _ => {}
        }

        if backend_name == "gemini-tts" {
            let gem = resolve_gemini_tts_config(app_settings, None, None, None, Some(voice), true);

            let (pcm_bytes, sample_rate) = synthesize_gemini_tts_audio(
                &gem.api_url,
                &gem.api_key,
                &gem.model,
                &gem.voice,
                text,
                opts.language_code.as_deref(),
                opts.temperature,
            )
            .await?;
            let wav_bytes = encode_pcm_s16le_wav_bytes(&pcm_bytes, sample_rate)?;
            return Ok(TtsAudioResponse {
                audio_base64: STANDARD.encode(&wav_bytes),
                format: "wav".to_string(),
                sample_rate,
                channels: 1,
                message: None,
            });
        }

        let model_ref = if !tts_cfg.model.trim().is_empty() {
            tts_cfg.model.trim().to_string()
        } else {
            match backend_name {
                "dots-tts" => "dots-studio/dots.tts-mf".to_string(),
                "fish-speech" => "fishaudio/s2-pro".to_string(),
                "voxcpm" => "openbmb/VoxCPM2".to_string(),
                "audiocpp" => "drama-3".to_string(),
                _ => String::new(),
            }
        };

        let use_gpu = opts.use_gpu.unwrap_or(true);
        let auto_release = tts_cfg.auto_release_models;

        // External Fish Speech HTTP server when `use_local == false`
        if backend_name == "fish-speech" && opts.use_local == Some(false) {
            return self
                .synthesize_fish_http(text, tts_cfg.fish_api_url.trim(), "", &opts)
                .await;
        }

        let audiocpp = self
            .audiocpp_backend
            .as_ref()
            .ok_or_else(|| "audio.cpp runtime state is unavailable".to_string())?;
        let env = resolve_audiocpp_runtime_env(audiocpp, &self.settings_manager);

        if !env.is_installed {
            return Err(
                "audio.cpp runtime is not installed. Configure it in Settings -> Model Center."
                    .to_string(),
            );
        }

        if backend_name != "audiocpp"
            && !crate::audiocpp::process::has_local_tts_model_in_dirs_with_hf(
                backend_name,
                &model_ref,
                &env.search_dirs,
                env.hf_hub_root.as_deref(),
            )
        {
            if let Some(diagnostic) = crate::audiocpp::process::diagnose_unready_audiocpp_hf_snapshot(
                backend_name,
                &model_ref,
                &env.search_dirs,
                env.hf_hub_root.as_deref(),
            ) {
                return Err(diagnostic);
            }
            return Err(format!(
                "Local model '{model_ref}' for backend '{backend_name}' was not found in configured models directories or Hugging Face cache for audio.cpp."
            ));
        }

        if backend_name == "fish-speech"
            && opts.extra_references.as_ref().is_some_and(|r| !r.is_empty())
        {
            log::debug!("audio.cpp uses primary reference audio; additional references are ignored locally.");
        }
        if backend_name == "voxcpm" && opts.denoise == Some(true) {
            log::debug!("audio.cpp VoxCPM 2 ignores Python denoise toggle and synthesizes natively.");
        }

        let model_id = if backend_name == "audiocpp" {
            "drama-3".to_string()
        } else {
            backend_name.to_string()
        };
        if auto_release && use_gpu {
            get_transcribe_supervisor().unload();
        }

        let voice_ref_arg = opts
            .reference_audio_path
            .as_deref()
            .or(opts.prompt_audio_path.as_deref())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned);
        if let Some(ref p) = voice_ref_arg
            && !Path::new(p).is_file() {
                return Err(format!("Configured reference audio file does not exist: {p}"));
            }
        let ref_text_arg = opts
            .prompt_text
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned);
        let backend_type = opts
            .audiocpp_backend
            .as_deref()
            .map(str::trim)
            .filter(|s| matches!(*s, "cuda" | "vulkan" | "cpu"))
            .unwrap_or(if use_gpu { "cuda" } else { "cpu" })
            .to_string();
        let drama_override =
            (model_id == "drama-3" && model_ref.to_ascii_lowercase().ends_with(".gguf"))
                .then(|| model_ref.clone());

        let audiocpp_clone = audiocpp.clone();
        let text_owned = text.to_string();
        let language_owned = opts.language.clone();
        let temperature = opts.temperature;
        let top_p = opts.top_p;
        let top_k = opts.top_k;
        let seed = opts.seed;
        let num_steps = opts.num_steps;
        let guidance_scale = opts.guidance_scale;
        let speaker_scale = opts.speaker_scale;
        let cfg_value = opts.cfg_value;
        let inference_timesteps = opts.inference_timesteps;
        let cpu_expert_layers = opts.cpu_expert_layers;
        let gpu_device = opts.gpu_device;

        let (pcm, sample_rate) = tokio::task::spawn_blocking(move || {
            let speech_options = AudioCppSpeechOptions {
                voice: None,
                voice_ref: voice_ref_arg.as_deref(),
                reference_text: ref_text_arg.as_deref(),
                temperature,
                top_p,
                top_k,
                seed,
                language: language_owned.as_deref(),
                num_steps,
                guidance_scale,
                speaker_scale,
                cfg_value,
                inference_timesteps,
            };
            audiocpp_clone
                .lock()
                .map_err(|_| "audio.cpp mutex poisoned".to_string())?
                .synthesize_with_options(
                    &model_id,
                    &text_owned,
                    &speech_options,
                    crate::audiocpp::AudioCppRuntimeOverrides {
                        cpu_expert_layers,
                        backend_override: Some(&backend_type),
                        drama_model_override: drama_override.as_deref(),
                        device_id: gpu_device,
                    },
                )
        })
        .await
        .map_err(|e| format!("audio.cpp task error: {e}"))??;

        let wav = encode_pcm_s16le_wav_bytes(&pcm, sample_rate)?;
        Ok(TtsAudioResponse {
            audio_base64: STANDARD.encode(&wav),
            format: "wav".to_string(),
            sample_rate,
            channels: 1,
            message: None,
        })
    }

    async fn synthesize_fish_http(
        &self,
        text: &str,
        api_url: &str,
        api_key: &str,
        opts: &TtsSynthesisOptions,
    ) -> Result<TtsAudioResponse, String> {
        let base_url = if api_url.trim().is_empty() {
            "http://127.0.0.1:8080"
        } else {
            api_url.trim().trim_end_matches('/')
        };

        let mut references: Vec<serde_json::Value> = Vec::new();
        let primary_ref = opts
            .reference_audio_path
            .as_deref()
            .or(opts.prompt_audio_path.as_deref())
            .map(str::trim)
            .filter(|s| !s.is_empty());
        if let Some(ref_path) = primary_ref {
            let bytes = tokio::fs::read(ref_path)
                .await
                .map_err(|e| format!("Failed reading Fish Speech reference audio '{ref_path}': {e}"))?;
            references.push(json!({
                "audio": STANDARD.encode(&bytes),
                "text": opts.prompt_text.as_deref().unwrap_or("")
            }));
        }
        if let Some(extra) = &opts.extra_references {
            for item in extra {
                let p = item.audio_path.trim();
                if p.is_empty() {
                    continue;
                }
                let bytes = tokio::fs::read(p)
                    .await
                    .map_err(|e| format!("Failed reading Fish Speech extra reference audio '{p}': {e}"))?;
                references.push(json!({
                    "audio": STANDARD.encode(&bytes),
                    "text": item.prompt_text
                }));
            }
        }

        let mut payload = json!({
            "text": text,
            "format": "wav",
            "chunk_length": opts.chunk_length.unwrap_or(200),
            "top_p": opts.top_p.unwrap_or(0.8),
            "repetition_penalty": opts.repetition_penalty.unwrap_or(1.1),
            "max_new_tokens": opts.max_new_tokens.unwrap_or(1024),
            "temperature": opts.temperature.unwrap_or(0.8),
            "references": references,
        });
        if let Some(ref_id) = opts.reference_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            payload["reference_id"] = json!(ref_id);
        }
        if let Some(latency) = opts.latency.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            payload["latency"] = json!(latency);
        }
        if let Some(seed) = opts.seed {
            payload["seed"] = json!(seed);
        }

        let endpoint = format!("{base_url}/v1/tts");
        let mut req = self
            .http_client
            .post(&endpoint)
            .timeout(Duration::from_secs(180))
            .json(&payload);
        if !api_key.trim().is_empty() {
            req = req.bearer_auth(api_key.trim());
        }

        let resp = req
            .send()
            .await
            .map_err(|e| format!("Fish Speech HTTP request failed ({endpoint}): {e}"))?;
        if !resp.status().is_success() {
            let status = resp.status();
            let err_body = resp.text().await.unwrap_or_default();
            return Err(format!(
                "Fish Speech server returned {status}: {}",
                err_body.chars().take(400).collect::<String>()
            ));
        }

        let bytes = resp
            .bytes()
            .await
            .map_err(|e| format!("Failed reading Fish Speech response bytes: {e}"))?;
        let sample_rate = if bytes.starts_with(b"RIFF") {
            inspect_wav_info(&bytes)
                .map(|info| info.sample_rate.max(8_000))
                .unwrap_or(44_100)
        } else {
            44_100
        };
        let wav = if bytes.starts_with(b"RIFF") {
            bytes.to_vec()
        } else {
            encode_pcm_s16le_wav_bytes(&bytes, sample_rate)?
        };
        Ok(TtsAudioResponse {
            audio_base64: STANDARD.encode(&wav),
            format: "wav".to_string(),
            sample_rate,
            channels: 1,
            message: None,
        })
    }

    fn resolve_openai_api_key(app_settings: &AppSettings) -> &str {
        if !app_settings.tts.openai_api_key.trim().is_empty() {
            &app_settings.tts.openai_api_key
        } else if !app_settings.llm.api_key.trim().is_empty() {
            &app_settings.llm.api_key
        } else {
            &app_settings.translation.openai_api_key
        }
    }

    fn resolve_openai_model(app_settings: &AppSettings) -> &str {
        if !app_settings.tts.openai_model.is_empty() {
            &app_settings.tts.openai_model
        } else if !app_settings.llm.tts_model.is_empty() {
            &app_settings.llm.tts_model
        } else {
            "tts-1"
        }
    }

    fn build_http_tts_config(app_settings: &AppSettings, speed: f32) -> HttpTtsEngineConfig {
        let tts_cfg = &app_settings.tts;
        HttpTtsEngineConfig {
            openai_api_key: Self::resolve_openai_api_key(app_settings).to_string(),
            openai_model: Self::resolve_openai_model(app_settings).to_string(),
            openai_voice: if !tts_cfg.openai_voice.trim().is_empty() {
                tts_cfg.openai_voice.clone()
            } else {
                "alloy".to_string()
            },
            custom_endpoint: tts_cfg.custom_endpoint.clone(),
            custom_model: if !tts_cfg.custom_model.trim().is_empty() {
                tts_cfg.custom_model.clone()
            } else {
                "kokoro".to_string()
            },
            speed,
        }
    }

    async fn synthesize_via_native_plugin(
        &self,
        req: NativePluginTtsRequest<'_>,
    ) -> Result<TtsAudioResponse, String> {
        let NativePluginTtsRequest {
            plugin_id,
            trimmed_text,
            lang,
            voice,
            speed,
            app_settings,
            try_piper_cli_first,
        } = req;
        let tts_cfg = &app_settings.tts;
        let text_owned = trimmed_text.to_string();
        let lang_owned = lang.to_string();
        let http_cfg = Self::build_http_tts_config(app_settings, speed);
        let voice_owned = if voice != "default" && !voice.trim().is_empty() {
            voice.to_string()
        } else if plugin_id == "piper_tts" {
            if !tts_cfg.piper_voice.trim().is_empty() {
                tts_cfg.piper_voice.clone()
            } else {
                "pl_PL-gosia-medium".to_string()
            }
        } else if plugin_id == "openai_tts" {
            http_cfg.openai_voice.clone()
        } else {
            String::new()
        };

        let plugin_key = plugin_id.to_string();
        let piper_dir = tts_cfg.piper_models_dir.clone();
        let pocket_tier = tts_cfg.pocket_tier.clone();
        let pocket_dir = if !tts_cfg.pocket_models_dir.trim().is_empty() {
            tts_cfg.pocket_models_dir.clone()
        } else {
            crate::commands::model_commands::resolve_engine_models_dir(
                "pocket_tts",
                &self.settings_manager,
            )
            .to_string_lossy()
            .to_string()
        };

        if try_piper_cli_first
            && let Some(cli_res) =
                try_piper_cli_fallback(&plugin_key, &text_owned, &voice_owned, &piper_dir).await
            {
                return Ok(cli_res);
            }

        let config_json = serde_json::json!({
            "voice": voice_owned,
            "speed": speed,
            "piper_models_dir": piper_dir,
            "model_tier": pocket_tier,
            "pocket_models_dir": pocket_dir,
            "openai_api_key": http_cfg.openai_api_key,
            "openai_model": http_cfg.openai_model,
            "openai_voice": http_cfg.openai_voice,
            "custom_endpoint": http_cfg.custom_endpoint,
            "custom_model": http_cfg.custom_model,
        })
        .to_string();

        let (t_exec, l_exec, v_exec) = (text_owned.clone(), lang_owned, voice_owned.clone());
        let not_found_prefix = "Nie znaleziono wtyczki syntezy mowy (TTS)";
        match run_native_plugin_task(
            plugin_key.clone(),
            config_json,
            not_found_prefix,
            "Błąd zadania syntezy mowy",
            |mgr, id| mgr.create_tts(id),
            |engine, cfg| engine.init(cfg),
            move |engine| {
                Ok(engine.synthesize(
                    RStr::from(t_exec.as_str()),
                    RStr::from(l_exec.as_str()),
                    RStr::from(v_exec.as_str()),
                ))
            },
        )
        .await
        {
            Ok(json_str) => {
                let resp = parse_native_tts_output(&json_str);
                if resp.audio_base64.trim().is_empty()
                    && let Some(cli_res) =
                        try_piper_cli_fallback(&plugin_key, &text_owned, &voice_owned, &piper_dir)
                            .await
                    {
                        return Ok(cli_res);
                    }
                Ok(resp)
            }
            Err(err) => {
                if err.starts_with(not_found_prefix) {
                    return Err(format!(
                        "Wtyczka syntezy mowy (TTS) '{}' nie została znaleziona w folderze plugins/",
                        plugin_key
                    ));
                }
                if let Some(cli_res) =
                    try_piper_cli_fallback(&plugin_key, &text_owned, &voice_owned, &piper_dir)
                        .await
                {
                    return Ok(cli_res);
                }
                Err(format!("Błąd syntezy mowy wtyczki '{}': {}", plugin_key, err))
            }
        }
    }

    async fn synthesize_via_http(
        &self,
        req: HttpTtsSynthesisRequest<'_>,
    ) -> Result<TtsAudioResponse, String> {
        let HttpTtsSynthesisRequest {
            endpoint,
            api_key,
            model,
            text,
            voice,
            speed,
            provider_label,
            endpoint_label,
        } = req;
        let request_payload = build_openai_tts_payload(model, text, voice, speed);
        let mut req = self
            .http_client
            .post(endpoint)
            .header("Content-Type", "application/json");

        if let Some(key) = api_key {
            req = req.header("Authorization", format!("Bearer {}", key));
        }

        let response = req.json(&request_payload).send().await.map_err(|e| {
            if let Some(ep) = endpoint_label {
                format!("Błąd połączenia z {} ({}): {}", provider_label, ep, e)
            } else {
                format!("Błąd połączenia z {}: {}", provider_label, e)
            }
        })?;

        let status = response.status();
        if !status.is_success() {
            let err_body = response.text().await.unwrap_or_default();
            return Err(format!(
                "{} zwróciło błąd (HTTP {}): {}",
                provider_label, status, err_body
            ));
        }

        let bytes = response
            .bytes()
            .await
            .map_err(|e| format!("Błąd odczytu strumienia audio ({}): {}", provider_label, e))?;

        Ok(TtsAudioResponse {
            audio_base64: STANDARD.encode(&bytes),
            format: "mp3".to_string(),
            sample_rate: 24000,
            channels: 1,
            message: None,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_web_speech_returns_client_indicator() {
        let temp_dir = std::env::temp_dir().join(format!("visiglot_tts_test_{}", uuid::Uuid::new_v4()));
        let sm = Arc::new(SettingsManager::new(temp_dir.clone()));
        let manager = TtsManager::new(sm);

        let res = manager
            .synthesize("Witaj świecie", "pl", Some("web_speech"), None, None)
            .await
            .expect("web_speech synthesis");

        assert_eq!(res.format, "web_speech");
        assert!(res.message.is_some());

        let _ = std::fs::remove_dir_all(temp_dir);
    }

    #[tokio::test]
    async fn test_empty_text_returns_error() {
        let temp_dir = std::env::temp_dir().join(format!("visiglot_tts_test_{}", uuid::Uuid::new_v4()));
        let sm = Arc::new(SettingsManager::new(temp_dir.clone()));
        let manager = TtsManager::new(sm);

        let res = manager
            .synthesize("   ", "pl", Some("web_speech"), None, None)
            .await;

        assert!(res.is_err());
        assert_eq!(res.unwrap_err(), "Tekst do syntezy mowy jest pusty");

        let _ = std::fs::remove_dir_all(temp_dir);
    }

    #[tokio::test]
    async fn test_http_tts_validation_and_loopback_synthesis() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        use tokio::net::TcpListener;

        let temp_dir = std::env::temp_dir().join(format!("visiglot_tts_http_test_{}", uuid::Uuid::new_v4()));
        let sm = Arc::new(SettingsManager::new(temp_dir.clone()));
        let manager = TtsManager::new(sm.clone());

        let err_key = manager
            .synthesize("Hello", "en", Some("openai"), None, None)
            .await
            .unwrap_err();
        assert!(err_key.contains("Brak klucza API"));

        let default_custom_cfg = TtsManager::build_http_tts_config(&sm.get(), 1.0);
        let custom_defaults =
            resolve_http_tts_params(HttpTtsProviderKind::Custom, &default_custom_cfg, "")
                .expect("custom defaults should resolve");
        assert_eq!(custom_defaults.endpoint, "http://localhost:8880/v1/audio/speech");
        assert_eq!(custom_defaults.model, "kokoro");
        assert_eq!(custom_defaults.voice, "alloy");

        let err_missing_plugin = manager
            .synthesize("Hello", "en", Some("nonexistent_tts_plugin"), None, None)
            .await
            .unwrap_err();
        assert!(err_missing_plugin.contains("nonexistent_tts_plugin"));

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let srv = tokio::spawn(async move {
            let (mut sock, _) = listener.accept().await.unwrap();
            let mut buf = vec![0u8; 4096];
            let n = sock.read(&mut buf).await.unwrap();
            let req = String::from_utf8_lossy(&buf[..n]).to_string();
            let body = req.split("\r\n\r\n").nth(1).unwrap_or("").to_string();
            let payload = b"MP3_BYTES";
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                payload.len()
            );
            sock.write_all(resp.as_bytes()).await.unwrap();
            sock.write_all(payload).await.unwrap();
            (req, body)
        });

        let mut cfg = sm.get();
        cfg.tts.custom_endpoint = format!("http://{}/v1/audio/speech", addr);
        cfg.tts.custom_model = "kokoro-v1".to_string();
        cfg.tts.openai_api_key = "tok-123".to_string();
        sm.save(cfg).unwrap();

        let res = manager
            .synthesize("Test TTS", "en", Some("custom_http"), Some("echo"), Some(8.0))
            .await
            .unwrap();
        let (req, body) = srv.await.unwrap();
        assert!(req.to_lowercase().contains("authorization: bearer tok-123"));
        let sent: serde_json::Value = serde_json::from_str(&body).unwrap();
        assert_eq!(sent["model"], "kokoro-v1");
        assert_eq!(sent["input"], "Test TTS");
        assert_eq!(sent["voice"], "echo");
        assert_eq!(sent["response_format"], "mp3");
        assert_eq!(sent["speed"], 4.0);
        assert_eq!(res.format, "mp3");
        assert_eq!(res.sample_rate, 24000);
        assert_eq!(res.channels, 1);
        assert_eq!(STANDARD.decode(&res.audio_base64).unwrap(), b"MP3_BYTES");

        let _ = std::fs::remove_dir_all(temp_dir);
    }

    #[test]
    fn canonical_tts_provider_maps_runtime_and_gemini_aliases() {
        assert_eq!(TtsManager::canonical_tts_provider("drama-3"), "audiocpp");
        assert_eq!(TtsManager::canonical_tts_provider("audio.cpp"), "audiocpp");
        assert_eq!(TtsManager::canonical_tts_provider("fish-speech-s2-pro"), "fish-speech");
        assert_eq!(TtsManager::canonical_tts_provider("dots.tts"), "dots-tts");
        assert_eq!(TtsManager::canonical_tts_provider("voxcpm2"), "voxcpm");
        assert_eq!(TtsManager::canonical_tts_provider("gemini"), "gemini-tts");
        assert_eq!(TtsManager::canonical_tts_provider("openai"), "openai_tts");
    }

    #[test]
    fn build_gemini_tts_payload_includes_optional_language_and_temperature() {
        let payload = super::build_gemini_tts_payload("Hello", "Kore", Some("pl-PL"), Some(0.6));
        assert_eq!(payload["contents"][0]["role"], "user");
        assert_eq!(payload["contents"][0]["parts"][0]["text"], "Hello");
        assert_eq!(
            payload["generationConfig"]["speechConfig"]["voiceConfig"]["prebuiltVoiceConfig"]["voiceName"],
            "Kore"
        );
        assert_eq!(payload["generationConfig"]["speechConfig"]["languageCode"], "pl-PL");
        let temp = payload["generationConfig"]["temperature"].as_f64().unwrap();
        assert!((temp - 0.6).abs() < 1e-4);

        let minimal = super::build_gemini_tts_payload("Hi", "Puck", Some(" "), Some(f32::NAN));
        assert!(minimal["generationConfig"]["speechConfig"].get("languageCode").is_none());
        assert!(minimal["generationConfig"].get("temperature").is_none());
    }

    #[test]
    fn try_synthesize_with_piper_cli_returns_none_when_model_missing() {
        let tmp_dir = std::env::temp_dir().join(format!("visiglot_piper_cli_miss_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp_dir).unwrap();
        let res = try_synthesize_with_piper_cli(
            "Hello",
            "missing_voice",
            &tmp_dir.to_string_lossy(),
        );
        assert!(res.is_none());
        let _ = std::fs::remove_dir_all(&tmp_dir);
    }

    #[test]
    fn parse_native_tts_output_supports_json_and_raw_base64_fallback() {
        let json_payload = r#"{"format":"mp3","sample_rate":24000,"channels":1,"audio_base64":"QUJD","message":"ok"}"#;
        let parsed = super::parse_native_tts_output(json_payload);
        assert_eq!(parsed.format, "mp3");
        assert_eq!(parsed.sample_rate, 24000);
        assert_eq!(parsed.channels, 1);
        assert_eq!(parsed.audio_base64, "QUJD");
        assert_eq!(parsed.message.as_deref(), Some("ok"));

        let raw_b64 = super::parse_native_tts_output("UklGRg==");
        assert_eq!(raw_b64.format, "wav");
        assert_eq!(raw_b64.sample_rate, 22050);
        assert_eq!(raw_b64.channels, 1);
        assert_eq!(raw_b64.audio_base64, "UklGRg==");
        assert!(raw_b64.message.is_none());
    }

    #[tokio::test]
    async fn test_gemini_tts_resolves_llm_key_fallback_model_prefix_and_voice() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        use tokio::net::TcpListener;

        let temp_dir = std::env::temp_dir().join(format!("visiglot_tts_gemini_test_{}", uuid::Uuid::new_v4()));
        let sm = Arc::new(SettingsManager::new(temp_dir.clone()));
        let manager = TtsManager::new(sm.clone());

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let srv = tokio::spawn(async move {
            let (mut sock, _) = listener.accept().await.unwrap();
            let mut buf = vec![0u8; 8192];
            let n = sock.read(&mut buf).await.unwrap();
            let req = String::from_utf8_lossy(&buf[..n]).to_string();
            let body = req.split("\r\n\r\n").nth(1).unwrap_or("").to_string();
            let pcm = [0u8, 1u8, 2u8, 3u8];
            let resp_json = serde_json::json!({
                "candidates": [{
                    "content": {
                        "parts": [{
                            "inlineData": { "data": STANDARD.encode(pcm) }
                        }]
                    }
                }]
            })
            .to_string();
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                resp_json.len(),
                resp_json
            );
            sock.write_all(resp.as_bytes()).await.unwrap();
            (req, body)
        });

        let mut cfg = sm.get();
        cfg.tts.gemini_api_url = format!("http://{addr}");
        cfg.tts.gemini_api_key = String::new();
        cfg.tts.gemini_model = "models/gemini-2.5-pro-tts".to_string();
        cfg.tts.gemini_voice = "Puck".to_string();
        cfg.llm.provider_preset = "gemini".to_string();
        cfg.llm.api_key = "llm-gem-key".to_string();
        sm.save(cfg).unwrap();

        let res = manager
            .synthesize("Hello Gemini", "en", Some("gemini"), Some("default"), None)
            .await
            .unwrap();
        let (req, body) = srv.await.unwrap();
        assert!(req.starts_with("POST /v1beta/models/gemini-2.5-pro-tts:generateContent "));
        assert!(req.to_lowercase().contains("authorization: bearer llm-gem-key"));
        let sent: serde_json::Value = serde_json::from_str(&body).unwrap();
        assert_eq!(
            sent["generationConfig"]["speechConfig"]["voiceConfig"]["prebuiltVoiceConfig"]["voiceName"],
            "Puck"
        );
        assert_eq!(res.format, "wav");
        assert_eq!(res.sample_rate, 24000);

        let _ = std::fs::remove_dir_all(temp_dir);
    }

    #[test]
    fn resolve_gemini_tts_config_handles_overrides_empty_strings_and_fallbacks() {
        let mut settings = AppSettings::default();
        settings.tts.gemini_api_url = "  ".to_string();
        settings.tts.gemini_api_key = "".to_string();
        settings.tts.gemini_model = "models/gemini-2.5-pro-preview-tts".to_string();
        settings.tts.gemini_voice = "Aoede".to_string();
        settings.llm.provider_preset = "Gemini AI Studio".to_string();
        settings.llm.api_key = " llm-key ".to_string();

        let resolved = resolve_gemini_tts_config(&settings, None, None, None, Some("default"), true);
        assert_eq!(resolved.api_url, "https://generativelanguage.googleapis.com");
        assert_eq!(resolved.api_key, "llm-key");
        assert_eq!(resolved.model, "gemini-2.5-pro-preview-tts");
        assert_eq!(resolved.voice, "Aoede");

        let no_llm_fallback = resolve_gemini_tts_config(
            &settings,
            Some(" https://proxy.example.com "),
            Some(" override-key "),
            Some("models/gemini-2.5-flash-tts"),
            Some("Charon"),
            false,
        );
        assert_eq!(no_llm_fallback.api_url, "https://proxy.example.com");
        assert_eq!(no_llm_fallback.api_key, "override-key");
        assert_eq!(no_llm_fallback.model, "gemini-2.5-flash-tts");
        assert_eq!(no_llm_fallback.voice, "Charon");

        settings.tts.gemini_voice = "  ".to_string();
        let default_voice = resolve_gemini_tts_config(&settings, None, None, None, Some(""), false);
        assert_eq!(default_voice.api_key, "");
        assert_eq!(default_voice.voice, "Kore");
    }
}

pub(crate) struct GeminiTtsConfig {
    pub api_url: String,
    pub api_key: String,
    pub model: String,
    pub voice: String,
}

pub(crate) fn resolve_gemini_tts_config(
    app_settings: &AppSettings,
    override_url: Option<&str>,
    override_key: Option<&str>,
    override_model: Option<&str>,
    override_voice: Option<&str>,
    allow_llm_gemini_key_fallback: bool,
) -> GeminiTtsConfig {
    let tts_cfg = &app_settings.tts;
    let first_non_empty = |primary: Option<&str>, fallback: &str| -> Option<String> {
        primary
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .or_else(|| {
                let f = fallback.trim();
                (!f.is_empty()).then(|| f.to_string())
            })
    };

    let api_url = first_non_empty(override_url, &tts_cfg.gemini_api_url)
        .unwrap_or_else(|| "https://generativelanguage.googleapis.com".to_string());

    let api_key = first_non_empty(override_key, &tts_cfg.gemini_api_key)
        .or_else(|| {
            if allow_llm_gemini_key_fallback
                && !app_settings.llm.api_key.trim().is_empty()
                && app_settings
                    .llm
                    .provider_preset
                    .to_ascii_lowercase()
                    .contains("gemini")
            {
                Some(app_settings.llm.api_key.trim().to_string())
            } else {
                None
            }
        })
        .unwrap_or_default();

    let model = first_non_empty(override_model, &tts_cfg.gemini_model)
        .unwrap_or_else(|| "gemini-2.5-flash-preview-tts".to_string())
        .trim_start_matches("models/")
        .to_string();

    let voice = override_voice
        .map(str::trim)
        .filter(|v| !v.is_empty() && *v != "default")
        .map(str::to_string)
        .or_else(|| {
            let v = tts_cfg.gemini_voice.trim();
            (!v.is_empty()).then(|| v.to_string())
        })
        .unwrap_or_else(|| "Kore".to_string());

    GeminiTtsConfig {
        api_url,
        api_key,
        model,
        voice,
    }
}

pub(crate) fn build_gemini_tts_payload(
    text: &str,
    voice: &str,
    language_code: Option<&str>,
    temperature: Option<f32>,
) -> serde_json::Value {
    let mut speech_config = json!({
        "voiceConfig": {
            "prebuiltVoiceConfig": { "voiceName": voice }
        }
    });
    if let Some(code) = language_code.map(str::trim).filter(|s| !s.is_empty()) {
        speech_config["languageCode"] = json!(code);
    }
    let mut generation_config = json!({
        "responseModalities": ["AUDIO"],
        "speechConfig": speech_config
    });
    if let Some(temp) = temperature.filter(|v| v.is_finite()) {
        generation_config["temperature"] = json!(temp);
    }
    json!({
        "contents": [{
            "role": "user",
            "parts": [{ "text": text }]
        }],
        "generationConfig": generation_config
    })
}

/// Shared Gemini TTS synthesis returning decoded PCM s16le bytes and sample rate.
pub(crate) async fn synthesize_gemini_tts_audio(
    api_url: &str,
    api_key: &str,
    model: &str,
    voice: &str,
    text: &str,
    language_code: Option<&str>,
    temperature: Option<f32>,
) -> Result<(Vec<u8>, u32), String> {
    let clean_url = if api_url.trim().is_empty() {
        "https://generativelanguage.googleapis.com".to_string()
    } else {
        api_url.trim().to_string()
    };
    let clean_key = api_key.trim().to_string();
    if clean_key.is_empty() && clean_url.contains("googleapis.com") {
        return Err("Missing Gemini TTS API key in TTS Settings.".to_string());
    }
    let clean_model = model.trim().trim_start_matches("models/");
    let payload = build_gemini_tts_payload(text, voice, language_code, temperature);
    let path = format!("v1beta/models/{clean_model}:generateContent");
    let data = GeminiApiClient::new(clean_url, clean_key)
        .post_json(&path, &payload, Duration::from_secs(120), "Gemini TTS API error")
        .await
        .map_err(|e| e.to_string())?;
    let audio_b64 = data["candidates"][0]["content"]["parts"][0]["inlineData"]["data"]
        .as_str()
        .ok_or_else(|| "Unexpected Gemini TTS response: missing inlineData.data".to_string())?;
    let raw_bytes = STANDARD
        .decode(audio_b64)
        .map_err(|e| format!("Invalid Gemini base64 audio payload: {e}"))?;
    if raw_bytes.starts_with(b"RIFF") {
        decode_wav_to_s16le_mono(&raw_bytes)
    } else {
        Ok((raw_bytes, 24_000))
    }
}
