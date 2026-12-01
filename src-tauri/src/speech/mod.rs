pub mod audio_capture;
pub mod audio_decode;
pub mod chunking;
pub mod gguf_meta;
pub mod hotkey_coordinator;
pub mod language_detection;
pub mod native_plugin;
pub mod post_process;
pub mod recordings_history;
pub mod trait_def;
pub mod transcribe_ffi;
pub mod transcribe_worker;
pub mod vad;

use std::path::{Path, PathBuf};
use std::sync::Arc;

use crate::audiocpp::AudioCppState;
use crate::commands::model_commands::types::resolve_engine_models_dir;
use crate::commands::runtime_commands::{stop_audiocpp_if_running, sync_audiocpp_paths};
use crate::config::settings::SpeechSettings;
use crate::config::SettingsManager;
use crate::runtime_models::{AsrBackend, WhisperVerifyRequest, WhisperVerifyResult};
use native_plugin::NativePluginSpeech;
use post_process::{post_process_text, run_llm_speech_post_process, PostProcessOptions};
use trait_def::SpeechProvider;
use transcribe_ffi::find_silero_vad_model;
use transcribe_worker::get_transcribe_supervisor;

pub struct SpeechManager {
    settings: Arc<SettingsManager>,
    audiocpp_backend: Option<AudioCppState>,
}

/// Metadata for a curated GGUF ASR or VAD model asset.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LocalGgufModelSpec {
    pub id: &'static str,
    pub filename: &'static str,
    pub url: &'static str,
    pub sha256: &'static str,
}

pub const SILERO_VAD_SPEC: LocalGgufModelSpec = LocalGgufModelSpec {
    id: "silero-vad-v6.2",
    filename: "silero-vad-v6.2-F32.gguf",
    url: "https://huggingface.co/handy-computer/silero-vad-v6.2-gguf/resolve/main/silero-vad-v6.2-F32.gguf",
    sha256: "0d871a800c420fdd5d1b17a3aea4296d1c39608f0ff4a9295eb76457eb1c88e6",
};

pub const VOXLINGUA_LANGID_SPEC: LocalGgufModelSpec = LocalGgufModelSpec {
    id: "lang-id-voxlingua107-ecapa",
    filename: "lang-id-voxlingua107-ecapa-Q8_0.gguf",
    url: "https://huggingface.co/handy-computer/lang-id-voxlingua107-ecapa-gguf/resolve/main/lang-id-voxlingua107-ecapa-Q8_0.gguf",
    sha256: "063e6cb0af3d53085fc7d68356dfde5ecee2ffa7bc79855f7e4ff930081bfe3a",
};

pub const CURATED_LOCAL_GGUF_MODELS: &[LocalGgufModelSpec] = &[
    LocalGgufModelSpec {
        id: "cohere-transcribe-03-2026",
        filename: "cohere-transcribe-03-2026-Q8_0.gguf",
        url: "https://huggingface.co/handy-computer/cohere-transcribe-03-2026-gguf/resolve/main/cohere-transcribe-03-2026-Q8_0.gguf",
        sha256: "931916663432fd895423a4291a8400221802b288967ca2d435fc5e3141c9e71e",
    },
    LocalGgufModelSpec {
        id: "parakeet-ultra",
        filename: "parakeet-ultra-Q8_0.gguf",
        url: "https://huggingface.co/handy-computer/parakeet-ultra-gguf/resolve/main/parakeet-ultra-Q8_0.gguf",
        sha256: "007a59761e9258779f189df396b50d12b83bb5b79e66df4b955c230d2f2a0a59",
    },
    LocalGgufModelSpec {
        id: "nemotron-3.5-asr-streaming-0.6b",
        filename: "nemotron-3.5-asr-streaming-0.6b-Q8_0.gguf",
        url: "https://huggingface.co/handy-computer/nemotron-3.5-asr-streaming-0.6b-gguf/resolve/main/nemotron-3.5-asr-streaming-0.6b-Q8_0.gguf",
        sha256: "b94545b313b3223fda7b2857a52681da813935c2127643d1e9ff0c23d988089c",
    },
    LocalGgufModelSpec {
        id: "parakeet-tdt-0.6b-v3",
        filename: "parakeet-tdt-0.6b-v3-Q8_0.gguf",
        url: "https://huggingface.co/handy-computer/parakeet-tdt-0.6b-v3-gguf/resolve/main/parakeet-tdt-0.6b-v3-Q8_0.gguf",
        sha256: "5859f77944efcd8eafa23a6350731960b2b55b2203df51f319665c807d802cc7",
    },
    LocalGgufModelSpec {
        id: "canary-1b-v2",
        filename: "canary-1b-v2-Q8_0.gguf",
        url: "https://huggingface.co/handy-computer/canary-1b-v2-gguf/resolve/main/canary-1b-v2-Q8_0.gguf",
        sha256: "224f83d1bc487b3303b495a7d6874912fdece93de19d1a04b550829c30a5d289",
    },
    LocalGgufModelSpec {
        id: "Voxtral-Mini-4B-Realtime-2602",
        filename: "Voxtral-Mini-4B-Realtime-2602-Q8_0.gguf",
        url: "https://huggingface.co/handy-computer/Voxtral-Mini-4B-Realtime-2602-gguf/resolve/main/Voxtral-Mini-4B-Realtime-2602-Q8_0.gguf",
        sha256: "6fb22249463c1e7a600d920ad732e2dd0a231510e9db59fb8061d3d1d48d0c67",
    },
    LocalGgufModelSpec {
        id: "Qwen3-ASR-0.6B",
        filename: "Qwen3-ASR-0.6B-Q8_0.gguf",
        url: "https://huggingface.co/handy-computer/Qwen3-ASR-0.6B-gguf/resolve/main/Qwen3-ASR-0.6B-Q8_0.gguf",
        sha256: "f081b2d5e23bd669d92cc331d722a8a0681943b8e6f34b48996fd5c319b5acd8",
    },
    LocalGgufModelSpec {
        id: "Qwen3-ASR-1.7B",
        filename: "Qwen3-ASR-1.7B-Q8_0.gguf",
        url: "https://huggingface.co/handy-computer/Qwen3-ASR-1.7B-gguf/resolve/main/Qwen3-ASR-1.7B-Q8_0.gguf",
        sha256: "9a0d81792dfea2d5f278b8a63deb3ea6e02139ce42c2301f32ea19c4f77526b7",
    },
    LocalGgufModelSpec {
        id: "whisper-large-v3-turbo",
        filename: "whisper-large-v3-turbo-Q8_0.gguf",
        url: "https://huggingface.co/handy-computer/whisper-large-v3-turbo-gguf/resolve/main/whisper-large-v3-turbo-Q8_0.gguf",
        sha256: "b2e30cc286bc9f3aba4db9099fc7403543497c05ce7100d0d83091ddfd25a183",
    },
    LocalGgufModelSpec {
        id: "whisper-small",
        filename: "whisper-small-Q8_0.gguf",
        url: "https://huggingface.co/handy-computer/whisper-small-gguf/resolve/main/whisper-small-Q8_0.gguf",
        sha256: "9b9c8811bbcc82a7766f0fb0925614bdacb0923b2cc630daeac17108b655b860",
    },
];

/// Resolves curated model metadata (filename, URL, SHA-256) for a logical local ASR model id.
pub fn resolve_local_gguf_spec(model_id: &str) -> &'static LocalGgufModelSpec {
    let norm = model_id.trim().to_ascii_lowercase();
    match norm.as_str() {
        "parakeet-ultra" | "parakeet_ultra" => &CURATED_LOCAL_GGUF_MODELS[1],
        "nemotron-3.5-asr-streaming-0.6b" | "nemotron" => &CURATED_LOCAL_GGUF_MODELS[2],
        "parakeet-tdt-0.6b-v3" | "parakeet" => &CURATED_LOCAL_GGUF_MODELS[3],
        "canary-1b-v2" | "canary" => &CURATED_LOCAL_GGUF_MODELS[4],
        "voxtral-mini-4b-realtime-2602" | "voxtral-mini-4b-realtime" | "voxtral" => {
            &CURATED_LOCAL_GGUF_MODELS[5]
        }
        "qwen3-asr-0.6b" | "qwen3-asr-0.6b-gguf" => &CURATED_LOCAL_GGUF_MODELS[6],
        "qwen3-asr-1.7b" | "qwen3-asr-1.7b-gguf" => &CURATED_LOCAL_GGUF_MODELS[7],
        "whisper-large-v3-turbo" | "large-v3-turbo" => &CURATED_LOCAL_GGUF_MODELS[8],
        "whisper-small" | "small" => &CURATED_LOCAL_GGUF_MODELS[9],
        _ => &CURATED_LOCAL_GGUF_MODELS[0],
    }
}

/// Curated GGUF model filename for a logical local ASR model id.
pub fn resolve_local_gguf_filename(model_id: &str) -> &'static str {
    resolve_local_gguf_spec(model_id).filename
}

pub fn resolve_local_gguf_model_path(
    settings_manager: &SettingsManager,
    speech: &SpeechSettings,
) -> Option<PathBuf> {
    let dir = resolve_engine_models_dir("transcribe", settings_manager);
    let fname = resolve_local_gguf_filename(&speech.local_asr_model);
    let mut candidates = vec![dir.join(fname)];
    if !speech.local_asr_models_dir.trim().is_empty() {
        let custom = PathBuf::from(speech.local_asr_models_dir.trim());
        candidates.push(custom.join(fname));
    }
    candidates.push(PathBuf::from("models/transcribe").join(fname));
    if let Some(local_data) = dirs::data_local_dir() {
        candidates.push(
            local_data
                .join("visiglot")
                .join("models")
                .join("transcribe")
                .join(fname),
        );
    }
    candidates.into_iter().find(|p| p.is_file())
}

pub fn apply_speech_post_processing(text: &str, lang: &str, speech: &SpeechSettings) -> String {
    apply_speech_post_processing_with_prompted(text, lang, speech, false)
}

pub fn apply_speech_post_processing_with_prompted(
    text: &str,
    lang: &str,
    speech: &SpeechSettings,
    custom_words_already_prompted: bool,
) -> String {
    let opts = PostProcessOptions {
        lang,
        custom_words: &speech.custom_words,
        word_correction_threshold: speech.word_correction_threshold as f64,
        custom_words_already_prompted,
        filler_word_removal_enabled: speech.filler_word_removal_enabled,
        collapse_stutters_enabled: speech.collapse_stutters_enabled,
    };
    let processed = post_process_text(text, &opts);
    post_process::apply_chinese_script(&processed, lang, &speech.chinese_script_mode)
}

impl SpeechManager {
    pub fn new(settings: Arc<SettingsManager>) -> Self {
        Self {
            settings,
            audiocpp_backend: None,
        }
    }

    pub fn with_runtime_states(mut self, audiocpp_backend: Option<AudioCppState>) -> Self {
        self.audiocpp_backend = audiocpp_backend;
        self
    }

    pub fn runtime_asr_backend(provider_name: &str) -> Option<AsrBackend> {
        let lower = provider_name.trim().strip_prefix("plugin:").unwrap_or(provider_name.trim()).to_ascii_lowercase();
        match lower.as_str() {
            "whisper" | "faster-whisper" | "faster_whisper" => Some(AsrBackend::Whisper),
            "qwen3-asr" | "qwen3_asr" | "qwen3" => Some(AsrBackend::Qwen3Asr),
            "crisperwhisper" => Some(AsrBackend::CrisperWhisper),
            "cohere-transcribe" | "cohere_transcribe" | "cohere" => Some(AsrBackend::CohereTranscribe),
            "parakeet" | "parakeet-ultra" | "parakeet-tdt-0.6b-v3" => Some(AsrBackend::Parakeet),
            "canary" | "canary-1b-v2" => Some(AsrBackend::Canary),
            "nemotron-asr" | "nemotron_asr" | "nemotron" | "nemotron-3.5-asr-streaming-0.6b" => {
                Some(AsrBackend::NemotronAsr)
            }
            "voxtral" | "voxtral-mini-4b-realtime-2602" => Some(AsrBackend::Voxtral),
            _ => None,
        }
    }

    pub fn canonical_provider_for_gguf_model(model_id: &str) -> &'static str {
        let norm = model_id.trim().to_ascii_lowercase();
        if norm.contains("cohere") {
            "cohere-transcribe"
        } else if norm.contains("parakeet") {
            "parakeet"
        } else if norm.contains("canary") {
            "canary"
        } else if norm.contains("nemotron") {
            "nemotron-asr"
        } else if norm.contains("voxtral") {
            "voxtral"
        } else if norm.contains("qwen3") {
            "qwen3-asr"
        } else {
            "whisper"
        }
    }

    pub fn resolve_streaming_gguf_model_path(
        settings_manager: &SettingsManager,
        speech: &SpeechSettings,
    ) -> Option<PathBuf> {
        if let Some(asr_backend) = Self::runtime_asr_backend(&speech.active_provider)
            && asr_backend.is_transcribe_cpp()
        {
            let preferred_ref = if !speech.runtime_model.trim().is_empty() {
                speech.runtime_model.trim()
            } else if asr_backend == AsrBackend::Whisper {
                speech.whisper_model_tier.trim()
            } else {
                asr_backend.default_model_ref()
            };
            if let Ok((_, path)) =
                Self::resolve_runtime_gguf_for_asr(settings_manager, asr_backend, preferred_ref)
            {
                return Some(path);
            }
        }
        if Self::is_local_gguf_provider(&speech.active_provider) {
            return resolve_local_gguf_model_path(settings_manager, speech);
        }
        None
    }

    pub fn is_local_gguf_provider(provider_name: &str) -> bool {
        let lower = provider_name.trim().to_ascii_lowercase();
        matches!(
            lower.as_str(),
            "local_gguf" | "localgguf" | "transcribe_cpp" | "transcribecpp" | "plugin:local_gguf"
        )
    }

    fn build_plugin_config_json(&self, plugin_id: &str) -> String {
        let app = self.settings.get();
        let speech = &app.speech;
        let mut map = serde_json::Map::new();

        match plugin_id {
            "groq_whisper" if !speech.groq_api_key.trim().is_empty() => {
                map.insert(
                    "api_key".to_string(),
                    serde_json::Value::String(speech.groq_api_key.clone()),
                );
            }
            "openai_whisper" => {
                let key = if !speech.openai_api_key.trim().is_empty() {
                    &speech.openai_api_key
                } else {
                    &app.llm.api_key
                };
                if !key.trim().is_empty() {
                    map.insert(
                        "api_key".to_string(),
                        serde_json::Value::String(key.clone()),
                    );
                }
            }
            "custom_whisper" => {
                map.insert(
                    "endpoint".to_string(),
                    serde_json::Value::String(speech.custom_endpoint.clone()),
                );
                map.insert(
                    "model".to_string(),
                    serde_json::Value::String(speech.custom_model.clone()),
                );
                if !speech.openai_api_key.trim().is_empty() {
                    map.insert(
                        "api_key".to_string(),
                        serde_json::Value::String(speech.openai_api_key.clone()),
                    );
                }
            }
            "whistle_speech" => {
                if !speech.whistle_models_dir.trim().is_empty() {
                    map.insert(
                        "models_dir".to_string(),
                        serde_json::Value::String(speech.whistle_models_dir.clone()),
                    );
                }
                if !speech.whistle_model_path.trim().is_empty() {
                    map.insert(
                        "model_path".to_string(),
                        serde_json::Value::String(speech.whistle_model_path.clone()),
                    );
                }
                if !speech.whistle_dll_path.trim().is_empty() {
                    map.insert(
                        "dll_path".to_string(),
                        serde_json::Value::String(speech.whistle_dll_path.clone()),
                    );
                }
                map.insert(
                    "tier".to_string(),
                    serde_json::Value::String(speech.whisper_model_tier.clone()),
                );
                map.insert(
                    "device".to_string(),
                    serde_json::Value::String(speech.whisper_device.clone()),
                );
            }
            _ => {}
        }

        if let Some(serde_json::Value::Object(override_map)) = app.plugin_configs.get(plugin_id) {
            for (k, v) in override_map {
                map.insert(k.clone(), v.clone());
            }
        }

        serde_json::Value::Object(map).to_string()
    }

    pub fn get_provider(&self, provider_name: &str) -> Result<Box<dyn SpeechProvider>, String> {
        let plugin_id = match provider_name {
            "GroqWhisper" | "groq_whisper" => "groq_whisper",
            "OpenAIWhisper" | "openai_whisper" => "openai_whisper",
            "CustomWhisper" | "custom_whisper" => "custom_whisper",
            "EdgeSpeech" | "WebSpeech" | "chrome_speech" => "chrome_speech",
            other => other.strip_prefix("plugin:").unwrap_or(other),
        };

        let config_json = self.build_plugin_config_json(plugin_id);
        Ok(Box::new(NativePluginSpeech::new(plugin_id, config_json)))
    }

    pub async fn transcribe(
        &self,
        audio_bytes: &[u8],
        format: &str,
        lang: &str,
        provider_override: Option<&str>,
    ) -> Result<String, String> {
        let speech_settings = self.settings.get().speech;
        let provider_name = provider_override
            .map(|s| s.to_string())
            .unwrap_or_else(|| speech_settings.active_provider.clone());

        let mut custom_words_already_prompted = false;
        let raw_text = if let Some(asr_backend) = Self::runtime_asr_backend(&provider_name) {
            self.transcribe_via_runtime_asr(audio_bytes, lang, asr_backend, &speech_settings)
                .await?
        } else if Self::is_local_gguf_provider(&provider_name) {
            let model_path = resolve_local_gguf_model_path(&self.settings, &speech_settings)
                .ok_or_else(|| {
                    format!(
                        "Model lokalny GGUF '{}' nie został jeszcze pobrany. Pobierz go w Ustawieniach -> Mowa.",
                        speech_settings.local_asr_model
                    )
                })?;
            let runtime_dir: Option<PathBuf> = {
                let d = resolve_engine_models_dir("transcribe", &self.settings);
                if d.exists() {
                    Some(d)
                } else if !speech_settings.local_asr_models_dir.trim().is_empty() {
                    Some(PathBuf::from(speech_settings.local_asr_models_dir.trim()))
                } else {
                    None
                }
            };

            let pcm = audio_decode::decode_audio_bytes_to_16khz_mono(audio_bytes, format)?;
            let supervisor = Arc::clone(get_transcribe_supervisor());
            let lang_clone = lang.to_string();
            let device = speech_settings.local_asr_device.clone();
            let device_index = speech_settings.local_asr_device_index;
            let custom_words = speech_settings.custom_words.clone();
            let preferred_languages = speech_settings.preferred_languages.clone();
            let prompt = speech_settings.whisper_initial_prompt.clone();
            let silero_path = if speech_settings.vad_backend.eq_ignore_ascii_case("earshot") {
                None
            } else {
                find_silero_vad_model(runtime_dir.as_deref())
            };

            let res = tokio::task::spawn_blocking(move || {
                supervisor.transcribe_pcm_with_options(
                    runtime_dir.as_deref().map(Path::new),
                    silero_path.as_deref(),
                    &model_path,
                    &pcm,
                    &lang_clone,
                    &device,
                    device_index,
                    &custom_words,
                    &preferred_languages,
                    &prompt,
                )
            })
            .await
            .map_err(|e| format!("Błąd wątku lokalnej transkrypcji: {e}"))??;
            custom_words_already_prompted = res.vocabulary_prompted;
            res.text
        } else {
            let provider = self.get_provider(&provider_name)?;
            provider.transcribe(audio_bytes, format, lang).await?
        };

        let cleaned = apply_speech_post_processing_with_prompted(
            &raw_text,
            lang,
            &speech_settings,
            custom_words_already_prompted,
        );
        if speech_settings.llm_post_process_enabled {
            let llm_settings = self.settings.get().llm;
            return Ok(run_llm_speech_post_process(
                &llm_settings,
                &cleaned,
                &speech_settings.llm_post_process_prompt,
            )
            .await);
        }
        Ok(cleaned)
    }

    pub fn resolve_transcribe_runtime_dir(settings_manager: &SettingsManager) -> Option<PathBuf> {
        let d = resolve_engine_models_dir("transcribe", settings_manager);
        if d.exists() {
            return Some(d);
        }
        let custom = settings_manager.get().speech.local_asr_models_dir;
        if !custom.trim().is_empty() {
            return Some(PathBuf::from(custom.trim()));
        }
        None
    }

    pub fn resolve_runtime_gguf_for_asr(
        settings_manager: &SettingsManager,
        asr_backend: AsrBackend,
        model_ref: &str,
    ) -> Result<(Option<PathBuf>, PathBuf), String> {
        let runtime_dir = Self::resolve_transcribe_runtime_dir(settings_manager);
        let speech = settings_manager.get().speech;

        let mut candidates_ids: Vec<&str> = Vec::new();
        let norm = model_ref.trim().to_ascii_lowercase();
        match asr_backend {
            AsrBackend::Whisper => {
                if norm.contains("turbo") || norm.contains("large") {
                    candidates_ids.push("whisper-large-v3-turbo");
                    candidates_ids.push("whisper-small");
                } else {
                    candidates_ids.push("whisper-small");
                    candidates_ids.push("whisper-large-v3-turbo");
                }
            }
            AsrBackend::CohereTranscribe => {
                candidates_ids.push("cohere-transcribe-03-2026");
            }
            AsrBackend::Parakeet => {
                if norm.contains("tdt") || norm.contains("0.6b") {
                    candidates_ids.push("parakeet-tdt-0.6b-v3");
                    candidates_ids.push("parakeet-ultra");
                } else {
                    candidates_ids.push("parakeet-ultra");
                    candidates_ids.push("parakeet-tdt-0.6b-v3");
                }
            }
            AsrBackend::Canary => {
                candidates_ids.push("canary-1b-v2");
            }
            AsrBackend::NemotronAsr => {
                candidates_ids.push("nemotron-3.5-asr-streaming-0.6b");
            }
            AsrBackend::Voxtral => {
                candidates_ids.push("Voxtral-Mini-4B-Realtime-2602");
            }
            AsrBackend::Qwen3Asr => {
                if norm.contains("1.7b") {
                    candidates_ids.push("Qwen3-ASR-1.7B");
                    candidates_ids.push("Qwen3-ASR-0.6B");
                } else {
                    candidates_ids.push("Qwen3-ASR-0.6B");
                    candidates_ids.push("Qwen3-ASR-1.7B");
                }
            }
            AsrBackend::CrisperWhisper => {
                return Err(
                    "CrisperWhisper wymaga runtime audio.cpp oraz pobranego modelu CrisperWhisper."
                        .to_string(),
                );
            }
        }

        let mut search_dirs: Vec<PathBuf> = Vec::new();
        search_dirs.push(resolve_engine_models_dir("transcribe", settings_manager));
        if !speech.local_asr_models_dir.trim().is_empty() {
            search_dirs.push(PathBuf::from(speech.local_asr_models_dir.trim()));
        }
        search_dirs.push(PathBuf::from("models/transcribe"));
        if let Some(local_data) = dirs::data_local_dir() {
            search_dirs.push(local_data.join("visiglot").join("models").join("transcribe"));
        }

        let mut candidate_filenames: Vec<String> = Vec::new();
        if let Some(spec) = crate::runtime_models::native_inventory::resolve_gguf_download_spec(
            asr_backend.model_name(),
            model_ref,
        ) {
            candidate_filenames.push(spec.local_filename);
        }
        if asr_backend == AsrBackend::Whisper {
            let speech_ref = speech.local_asr_model.trim();
            if !speech_ref.is_empty() {
                if let Some(spec) =
                    crate::runtime_models::native_inventory::resolve_gguf_download_spec(
                        "whisper",
                        speech_ref,
                    )
                {
                    if !candidate_filenames.contains(&spec.local_filename) {
                        candidate_filenames.push(spec.local_filename);
                    }
                }
            }
            for fallback in [
                "base",
                "small",
                "medium",
                "large-v3-turbo",
                "large-v3",
                "large-v2",
                "tiny",
                "base.en",
                "small.en",
                "medium.en",
                "tiny.en",
            ] {
                if let Some(spec) =
                    crate::runtime_models::native_inventory::resolve_gguf_download_spec(
                        "whisper",
                        fallback,
                    )
                {
                    if !candidate_filenames.contains(&spec.local_filename) {
                        candidate_filenames.push(spec.local_filename);
                    }
                }
            }
        }
        for id in &candidates_ids {
            let fname = resolve_local_gguf_filename(id).to_string();
            if !candidate_filenames.contains(&fname) {
                candidate_filenames.push(fname);
            }
        }

        for fname in &candidate_filenames {
            for dir in &search_dirs {
                let candidate = dir.join(fname);
                if candidate.is_file() {
                    return Ok((runtime_dir, candidate));
                }
            }
        }

        if asr_backend == AsrBackend::Whisper
            && let Some(path) = resolve_local_gguf_model_path(settings_manager, &speech)
        {
            return Ok((runtime_dir, path));
        }

        let expected = resolve_local_gguf_filename(candidates_ids[0]);
        Err(format!(
            "Brak modelu GGUF '{expected}' dla transcribe.cpp. Pobierz go w Ustawieniach -> Mowa lub w Centrum Modeli."
        ))
    }

    pub async fn verify_with_runtime_asr(
        settings_manager: &Arc<SettingsManager>,
        audiocpp_backend: Option<&AudioCppState>,
        request: WhisperVerifyRequest,
    ) -> Result<WhisperVerifyResult, String> {
        let try_audiocpp = matches!(
            request.asr_backend,
            AsrBackend::Qwen3Asr | AsrBackend::CrisperWhisper
        );

        if try_audiocpp {
            if let Some(audiocpp) = audiocpp_backend {
                let (is_installed, search_dirs, hf_hub_root) = audiocpp
                    .lock()
                    .map(|mut s| {
                        sync_audiocpp_paths(&mut s, settings_manager);
                        (
                            s.is_installed(),
                            s.effective_search_dirs(),
                            s.effective_hf_hub_root(),
                        )
                    })
                    .unwrap_or_else(|_| {
                        (
                            false,
                            vec![settings_manager.app_data_dir().join("models")],
                            crate::runtime_models::native_inventory::resolve_hf_hub_cache_root(None),
                        )
                    });
                if is_installed
                    && crate::audiocpp::process::has_local_asr_model_in_dirs_with_hf(
                        request.asr_backend.model_name(),
                        &search_dirs,
                        hf_hub_root.as_deref(),
                    )
                {
                    if request.use_gpu && request.auto_release_models {
                        get_transcribe_supervisor().unload();
                    }
                    let req_clone = request.clone();
                    let ac_clone = audiocpp.clone();
                    let ac_res = tokio::task::spawn_blocking(move || {
                        ac_clone
                            .lock()
                            .map_err(|_| "audio.cpp mutex poisoned".to_string())?
                            .verify(req_clone)
                    })
                    .await;
                    match ac_res {
                        Ok(Ok(res)) => return Ok(res),
                        Ok(Err(err)) => log::warn!("audio.cpp ASR verify failed: {err}"),
                        Err(err) => log::warn!("audio.cpp ASR verify task panicked: {err}"),
                    }
                }
            }

            if request.asr_backend == AsrBackend::CrisperWhisper {
                return Err(
                    "CrisperWhisper wymaga zainstalowanego runtime audio.cpp oraz lokalnego modelu CrisperWhisper."
                        .to_string(),
                );
            }
        }

        // Native transcribe.cpp execution (Whisper GGUF, or Qwen3-ASR GGUF fallback)
        if request.use_gpu && request.auto_release_models {
            if let Some(ac) = audiocpp_backend {
                stop_audiocpp_if_running(ac);
            }
        }

        let (runtime_dir, model_path) = Self::resolve_runtime_gguf_for_asr(
            settings_manager,
            request.asr_backend,
            &request.model_path,
        )?;
        let speech = settings_manager.get().speech;
        let audio_bytes = tokio::fs::read(&request.audio_path)
            .await
            .map_err(|e| format!("Failed to read audio file for verification: {e}"))?;
        let ext = Path::new(&request.audio_path)
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("wav")
            .to_string();
        let pcm = audio_decode::decode_audio_bytes_to_16khz_mono(&audio_bytes, &ext)?;

        let supervisor = Arc::clone(get_transcribe_supervisor());
        let lang = request.language.clone().unwrap_or_else(|| "auto".to_string());
        let device = if request.use_gpu { "auto" } else { "cpu" }.to_string();
        let device_index = request.gpu_device.and_then(|i| usize::try_from(i).ok());
        let custom_words = speech.custom_words.clone();
        let preferred_languages = speech.preferred_languages.clone();
        let prompt = request
            .whisper_initial_prompt
            .clone()
            .unwrap_or_else(|| speech.whisper_initial_prompt.clone());
        let silero_path = if speech.vad_backend.eq_ignore_ascii_case("earshot")
            || !request.whisper_vad_filter.unwrap_or(true)
        {
            None
        } else {
            find_silero_vad_model(runtime_dir.as_deref())
        };

        let res = tokio::task::spawn_blocking(move || {
            supervisor.transcribe_pcm_with_options(
                runtime_dir.as_deref(),
                silero_path.as_deref(),
                &model_path,
                &pcm,
                &lang,
                &device,
                device_index,
                &custom_words,
                &preferred_languages,
                &prompt,
            )
        })
        .await
        .map_err(|e| format!("Native ASR verification thread failed: {e}"))??;

        let neighbor_json: Vec<serde_json::Value> = request
            .neighbor_texts
            .iter()
            .map(|n| serde_json::json!({ "offset": n.offset, "text": n.text }))
            .collect();
        let (expected_sim, best) = crate::audiocpp::text_matching::best_match(
            &request.expected_text,
            &res.text,
            &neighbor_json,
        );

        Ok(WhisperVerifyResult {
            available: true,
            transcribed_text: res.text,
            similarity: expected_sim,
            confidence: best.similarity,
            best_match_start_offset: Some(best.start_offset),
            best_match_end_offset: Some(best.end_offset),
            best_match_similarity: Some(best.similarity),
            best_match_text: Some(best.text),
            backend: format!("transcribe.cpp ({})", request.asr_backend.model_name()),
        })
    }

    async fn transcribe_via_runtime_asr(
        &self,
        audio_bytes: &[u8],
        lang: &str,
        asr_backend: AsrBackend,
        speech: &SpeechSettings,
    ) -> Result<String, String> {
        let mut temp_wav = tempfile::Builder::new()
            .prefix("visiglot_asr_")
            .suffix(".wav")
            .tempfile()
            .map_err(|e| format!("Failed to create temporary WAV file: {e}"))?;
        std::io::Write::write_all(&mut temp_wav, audio_bytes)
            .map_err(|e| format!("Failed to write temporary WAV file: {e}"))?;
        let wav_path = temp_wav.path().to_string_lossy().to_string();

        let normalized_lang =
            (!lang.trim().is_empty() && lang != "auto").then(|| lang.trim().to_string());
        let model_path = if !speech.runtime_model.trim().is_empty() {
            speech.runtime_model.trim().to_string()
        } else if asr_backend == AsrBackend::Whisper {
            speech.whisper_model_tier.clone()
        } else {
            asr_backend.default_model_ref().to_string()
        };

        let request = WhisperVerifyRequest {
            audio_path: wav_path,
            expected_text: String::new(),
            neighbor_texts: Vec::new(),
            asr_backend,
            model_path: model_path.clone(),
            qwen_model_path: matches!(asr_backend, AsrBackend::Qwen3Asr).then_some(model_path),
            language: normalized_lang,
            use_gpu: speech.use_gpu,
            gpu_device: speech.gpu_device,
            transcription_mode: Some(speech.transcription_mode.clone()),
            whisper_compute_type: Some(speech.whisper_compute_type.clone()),
            whisper_vad_filter: Some(speech.whisper_vad_filter),
            whisper_initial_prompt: (!speech.whisper_initial_prompt.trim().is_empty())
                .then(|| speech.whisper_initial_prompt.trim().to_string()),
            auto_release_models: speech.auto_release_models,
        };

        let verified =
            Self::verify_with_runtime_asr(&self.settings, self.audiocpp_backend.as_ref(), request)
                .await?;
        Ok(verified.transcribed_text)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn runtime_asr_backend_maps_supported_aliases() {
        assert_eq!(
            SpeechManager::runtime_asr_backend("whisper"),
            Some(AsrBackend::Whisper)
        );
        assert_eq!(
            SpeechManager::runtime_asr_backend("faster-whisper"),
            Some(AsrBackend::Whisper)
        );
        assert_eq!(
            SpeechManager::runtime_asr_backend("plugin:qwen3-asr"),
            Some(AsrBackend::Qwen3Asr)
        );
        assert_eq!(
            SpeechManager::runtime_asr_backend("crisperwhisper"),
            Some(AsrBackend::CrisperWhisper)
        );
        assert_eq!(
            SpeechManager::runtime_asr_backend("parakeet"),
            Some(AsrBackend::Parakeet)
        );
        assert_eq!(
            SpeechManager::runtime_asr_backend("cohere-transcribe"),
            Some(AsrBackend::CohereTranscribe)
        );
        assert_eq!(
            SpeechManager::runtime_asr_backend("canary"),
            Some(AsrBackend::Canary)
        );
        assert_eq!(
            SpeechManager::runtime_asr_backend("nemotron-asr"),
            Some(AsrBackend::NemotronAsr)
        );
        assert_eq!(
            SpeechManager::runtime_asr_backend("voxtral"),
            Some(AsrBackend::Voxtral)
        );
        assert_eq!(
            SpeechManager::canonical_provider_for_gguf_model("parakeet-ultra"),
            "parakeet"
        );
        assert_eq!(
            SpeechManager::canonical_provider_for_gguf_model("cohere-transcribe-03-2026"),
            "cohere-transcribe"
        );
        assert_eq!(SpeechManager::runtime_asr_backend("local_gguf"), None);
    }

    #[test]
    fn resolves_curated_gguf_models_with_valid_sha256() {
        for id in [
            "cohere-transcribe-03-2026",
            "parakeet-ultra",
            "nemotron-3.5-asr-streaming-0.6b",
            "parakeet-tdt-0.6b-v3",
            "canary-1b-v2",
            "Voxtral-Mini-4B-Realtime-2602",
            "Qwen3-ASR-0.6B",
            "Qwen3-ASR-1.7B",
            "whisper-large-v3-turbo",
            "whisper-small",
        ] {
            let spec = resolve_local_gguf_spec(id);
            assert_eq!(spec.sha256.len(), 64, "invalid sha256 len for {id}");
            assert!(
                spec.sha256.chars().all(|c| c.is_ascii_hexdigit()),
                "non-hex sha256 for {id}"
            );
            assert!(spec.filename.ends_with(".gguf"));
        }
        assert_eq!(
            resolve_local_gguf_filename("parakeet-ultra"),
            "parakeet-ultra-Q8_0.gguf"
        );
        assert_eq!(
            resolve_local_gguf_filename("Voxtral-Mini-4B-Realtime-2602"),
            "Voxtral-Mini-4B-Realtime-2602-Q8_0.gguf"
        );
        assert_eq!(
            resolve_local_gguf_filename("Qwen3-ASR-1.7B"),
            "Qwen3-ASR-1.7B-Q8_0.gguf"
        );
    }

    #[test]
    fn post_processing_respects_custom_words_already_prompted_flag() {
        let mut speech = SpeechSettings::default();
        speech.custom_words = vec!["Visiglot".to_string()];
        speech.word_correction_threshold = 0.45;
        speech.filler_word_removal_enabled = true;

        let skipped_fuzzy =
            apply_speech_post_processing_with_prompted("uhm visi glot works", "en", &speech, true);
        assert_eq!(skipped_fuzzy, "visi glot works");

        let applied_fuzzy =
            apply_speech_post_processing_with_prompted("uhm visi glot works", "en", &speech, false);
        assert_eq!(applied_fuzzy, "Visiglot works");
    }
}
