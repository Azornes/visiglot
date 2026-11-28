pub mod audio_capture;
pub mod chunking;
pub mod hotkey_coordinator;
pub mod native_plugin;
pub mod post_process;
pub mod trait_def;
pub mod transcribe_ffi;
pub mod transcribe_worker;
pub mod vad;

use std::path::{Path, PathBuf};
use std::sync::Arc;

use crate::audiocpp::AudioCppState;
use crate::commands::model_commands::types::resolve_engine_models_dir;
use crate::commands::runtime_commands::{
    release_python_gpu_if_running, stop_audiocpp_if_running, sync_audiocpp_paths, sync_python_paths,
};
use crate::config::settings::SpeechSettings;
use crate::config::SettingsManager;
use crate::python_backend::{AsrBackend, PythonBackendState, WhisperVerifyRequest};
use native_plugin::NativePluginSpeech;
use post_process::{post_process_text, PostProcessOptions};
use trait_def::SpeechProvider;
use transcribe_ffi::find_silero_vad_model;
use transcribe_worker::{decode_wav_to_16khz_mono, get_transcribe_supervisor};

pub struct SpeechManager {
    settings: Arc<SettingsManager>,
    python_backend: Option<PythonBackendState>,
    audiocpp_backend: Option<AudioCppState>,
}

/// Curated GGUF model filename for a logical local ASR model id.
pub fn resolve_local_gguf_filename(model_id: &str) -> &'static str {
    match model_id.trim().to_ascii_lowercase().as_str() {
        "nemotron-3.5-asr-streaming-0.6b" | "nemotron" => {
            "nemotron-3.5-asr-streaming-0.6b-Q8_0.gguf"
        }
        "parakeet-tdt-0.6b-v3" | "parakeet" => "parakeet-tdt-0.6b-v3-Q8_0.gguf",
        "canary-1b-v2" | "canary" => "canary-1b-v2-Q8_0.gguf",
        "whisper-large-v3-turbo" | "large-v3-turbo" => "whisper-large-v3-turbo-Q8_0.gguf",
        "whisper-small" | "small" => "whisper-small-Q8_0.gguf",
        _ => "cohere-transcribe-03-2026-Q8_0.gguf",
    }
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
    let opts = PostProcessOptions {
        lang,
        custom_words: &speech.custom_words,
        word_correction_threshold: speech.word_correction_threshold as f64,
        custom_words_already_prompted: false,
        filler_word_removal_enabled: speech.filler_word_removal_enabled,
        collapse_stutters_enabled: speech.collapse_stutters_enabled,
    };
    post_process_text(text, &opts)
}

impl SpeechManager {
    pub fn new(settings: Arc<SettingsManager>) -> Self {
        Self {
            settings,
            python_backend: None,
            audiocpp_backend: None,
        }
    }

    pub fn with_runtime_states(
        mut self,
        python_backend: Option<PythonBackendState>,
        audiocpp_backend: Option<AudioCppState>,
    ) -> Self {
        self.python_backend = python_backend;
        self.audiocpp_backend = audiocpp_backend;
        self
    }

    pub fn runtime_asr_backend(provider_name: &str) -> Option<AsrBackend> {
        let lower = provider_name.trim().strip_prefix("plugin:").unwrap_or(provider_name.trim()).to_ascii_lowercase();
        match lower.as_str() {
            "whisper" | "faster-whisper" | "faster_whisper" => Some(AsrBackend::Whisper),
            "qwen3-asr" | "qwen3_asr" | "qwen3" => Some(AsrBackend::Qwen3Asr),
            "crisperwhisper" => Some(AsrBackend::CrisperWhisper),
            _ => None,
        }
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

            let fmt_lower = format.trim().to_ascii_lowercase();
            if fmt_lower != "wav" && !audio_bytes.starts_with(b"RIFF") {
                return Err(format!(
                    "Lokalny silnik GGUF wymaga formatu WAV PCM (otrzymano: '{}'). Włącz natywne nagrywanie w Ustawieniach mowy.",
                    format
                ));
            }

            let pcm = decode_wav_to_16khz_mono(audio_bytes)?;
            let supervisor = Arc::clone(get_transcribe_supervisor());
            let lang_clone = lang.to_string();
            let device = speech_settings.local_asr_device.clone();
            let custom_words = speech_settings.custom_words.clone();
            let silero_path = if speech_settings.vad_backend.eq_ignore_ascii_case("earshot") {
                None
            } else {
                find_silero_vad_model(runtime_dir.as_deref())
            };

            tokio::task::spawn_blocking(move || {
                supervisor.transcribe_pcm(
                    runtime_dir.as_deref().map(Path::new),
                    silero_path.as_deref(),
                    &model_path,
                    &pcm,
                    &lang_clone,
                    &device,
                    &custom_words,
                )
            })
            .await
            .map_err(|e| format!("Błąd wątku lokalnej transkrypcji: {e}"))??
        } else {
            let provider = self.get_provider(&provider_name)?;
            provider.transcribe(audio_bytes, format, lang).await?
        };

        Ok(apply_speech_post_processing(
            &raw_text,
            lang,
            &speech_settings,
        ))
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

        let normalized_lang = (!lang.trim().is_empty() && lang != "auto")
            .then(|| lang.trim().to_string());
        let model_path = if !speech.runtime_model.trim().is_empty() {
            speech.runtime_model.trim().to_string()
        } else {
            match asr_backend {
                AsrBackend::Whisper => speech.whisper_model_tier.clone(),
                AsrBackend::Qwen3Asr => "Qwen/Qwen3-ASR-0.6B".to_string(),
                AsrBackend::CrisperWhisper => "crisperwhisper".to_string(),
            }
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

        if let Some(audiocpp) = &self.audiocpp_backend {
            let (is_installed, search_dirs) = audiocpp
                .lock()
                .map(|mut s| {
                    sync_audiocpp_paths(&mut s, &self.settings);
                    (s.is_installed(), s.effective_search_dirs())
                })
                .unwrap_or_else(|_| (false, vec![self.settings.app_data_dir().join("models")]));
            if is_installed
                && matches!(asr_backend, AsrBackend::Qwen3Asr | AsrBackend::CrisperWhisper)
                && crate::audiocpp::process::has_local_asr_model_in_dirs(
                    asr_backend.model_name(),
                    &search_dirs,
                )
            {
                if request.use_gpu && request.auto_release_models {
                    if let Some(pb) = &self.python_backend {
                        release_python_gpu_if_running(pb).await;
                    }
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
                if let Ok(Ok(res)) = ac_res {
                    return Ok(res.transcribed_text);
                }
            }
        }

        if request.use_gpu && request.auto_release_models {
            if let Some(ac) = &self.audiocpp_backend {
                stop_audiocpp_if_running(ac);
            }
        }

        let pb = self
            .python_backend
            .clone()
            .ok_or_else(|| "Python model backend is unavailable for runtime ASR".to_string())?;
        let sm = self.settings.clone();
        let verified = tokio::task::spawn_blocking(move || {
            let mut backend = pb.lock().map_err(|_| "Python backend mutex poisoned".to_string())?;
            sync_python_paths(&mut backend, &sm);
            backend.verify(request)
        })
        .await
        .map_err(|e| format!("Runtime ASR thread failed: {e}"))??;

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
        assert_eq!(SpeechManager::runtime_asr_backend("local_gguf"), None);
    }
}
