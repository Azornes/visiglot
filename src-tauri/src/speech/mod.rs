pub mod audio_capture;
pub mod audio_decode;
pub mod chunking;
pub mod gguf_meta;
pub mod hotkey_coordinator;
pub mod language_detection;
pub mod native_plugin;
pub mod native_sound;
pub mod notices;
pub mod post_process;
pub mod recordings_history;
pub mod trait_def;
pub mod transcribe_ffi;
pub mod transcribe_worker;
pub mod transcription_hook;
pub mod transcription_jobs;
pub mod vad;

use std::path::{Path, PathBuf};
use std::sync::Arc;

use crate::audiocpp::AudioCppState;
use crate::commands::model_commands::types::resolve_engine_models_dir;
use crate::commands::runtime_commands::{
    collect_transcribe_model_search_dirs, resolve_audiocpp_runtime_env, stop_audiocpp_if_running,
};
use crate::config::SettingsManager;
use crate::config::settings::SpeechSettings;
use crate::runtime_models::{AsrBackend, WhisperVerifyRequest, WhisperVerifyResult};
use native_plugin::NativePluginSpeech;
use post_process::{PostProcessOptions, post_process_text, run_llm_speech_post_process};
use trait_def::SpeechProvider;
use transcribe_ffi::find_silero_vad_model;
use transcribe_worker::{BatchTranscribeRequest, get_transcribe_supervisor};

pub struct SpeechManager {
    settings: Arc<SettingsManager>,
    audiocpp_backend: Option<AudioCppState>,
}

/// Metadata for an auxiliary native GGUF runtime asset (Silero VAD / VoxLingua LangID).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RuntimeAssetSpec {
    pub id: &'static str,
    pub filename: &'static str,
    pub url: &'static str,
    pub sha256: &'static str,
}

pub const SILERO_VAD_SPEC: RuntimeAssetSpec = RuntimeAssetSpec {
    id: "silero-vad-v6.2",
    filename: "silero-vad-v6.2-F32.gguf",
    url: "https://huggingface.co/handy-computer/silero-vad-v6.2-gguf/resolve/main/silero-vad-v6.2-F32.gguf",
    sha256: "0d871a800c420fdd5d1b17a3aea4296d1c39608f0ff4a9295eb76457eb1c88e6",
};

pub const VOXLINGUA_LANGID_SPEC: RuntimeAssetSpec = RuntimeAssetSpec {
    id: "lang-id-voxlingua107-ecapa",
    filename: "lang-id-voxlingua107-ecapa-Q8_0.gguf",
    url: "https://huggingface.co/handy-computer/lang-id-voxlingua107-ecapa-gguf/resolve/main/lang-id-voxlingua107-ecapa-Q8_0.gguf",
    sha256: "063e6cb0af3d53085fc7d68356dfde5ecee2ffa7bc79855f7e4ff930081bfe3a",
};

/// Returns `true` for empty strings and Whisper/ASR silence punctuation artifacts (`.`, `..`, `...`, `…`).
pub fn is_silence_punctuation_artifact(text: &str) -> bool {
    let trimmed = text.trim();
    trimmed.is_empty() || matches!(trimmed, "." | ".." | "..." | "…")
}

pub(crate) fn unwrap_json_transcript_if_needed(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.starts_with('{')
        && let Ok(val) = serde_json::from_str::<serde_json::Value>(trimmed)
        && let Some(text) = val.get("text").and_then(|v| v.as_str())
    {
        return text.trim().to_string();
    }
    trimmed.to_string()
}

pub fn apply_speech_post_processing_with_prompted(
    text: &str,
    lang: &str,
    speech: &SpeechSettings,
    custom_words_already_prompted: bool,
) -> String {
    apply_speech_post_processing_with_languages(
        text,
        lang,
        speech,
        custom_words_already_prompted,
        &[],
    )
}

pub fn apply_speech_post_processing_with_languages(
    text: &str,
    lang: &str,
    speech: &SpeechSettings,
    custom_words_already_prompted: bool,
    model_languages: &[String],
) -> String {
    let opts = PostProcessOptions {
        lang,
        model_languages,
        custom_words: &speech.custom_words,
        word_correction_threshold: speech.word_correction_threshold as f64,
        custom_words_already_prompted,
        filler_word_removal_enabled: speech.filler_word_removal_enabled,
        custom_filler_words: speech.custom_filler_words.as_deref(),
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
        let lower = provider_name
            .trim()
            .strip_prefix("plugin:")
            .unwrap_or(provider_name.trim())
            .to_ascii_lowercase();
        match lower.as_str() {
            "whisper" | "faster-whisper" | "faster_whisper" => Some(AsrBackend::Whisper),
            "qwen3-asr" | "qwen3_asr" | "qwen3" => Some(AsrBackend::Qwen3Asr),
            "crisperwhisper" => Some(AsrBackend::CrisperWhisper),
            "cohere-transcribe" | "cohere_transcribe" | "cohere" => {
                Some(AsrBackend::CohereTranscribe)
            }
            "parakeet" | "parakeet-ultra" | "parakeet-tdt-0.6b-v3" => Some(AsrBackend::Parakeet),
            "canary" | "canary-1b-v2" => Some(AsrBackend::Canary),
            "nemotron-asr" | "nemotron_asr" | "nemotron" | "nemotron-3.5-asr-streaming-0.6b" => {
                Some(AsrBackend::NemotronAsr)
            }
            "voxtral" | "voxtral-mini-4b-realtime-2602" | "voxtral-mini-3b-2507" => {
                Some(AsrBackend::Voxtral)
            }
            "sensevoice" | "sensevoicesmall" => Some(AsrBackend::SenseVoice),
            "gigaam" | "gigaam-v3-e2e-ctc" | "gigaam-v3-e2e-rnnt" => Some(AsrBackend::GigaAm),
            "granite-speech"
            | "granite_speech"
            | "granite"
            | "granite-speech-5.0-470m-turboctc"
            | "granite-speech-4.1-2b" => Some(AsrBackend::GraniteSpeech),
            "moonshine" => Some(AsrBackend::Moonshine),
            "funasr-nano" | "funasr_nano" | "funasr" => Some(AsrBackend::FunAsrNano),
            "medasr" => Some(AsrBackend::MedAsr),
            _ => None,
        }
    }

    pub fn canonical_provider_for_gguf_model(model_id: &str) -> &'static str {
        let norm = model_id.trim().to_ascii_lowercase();
        if norm.contains("cohere") {
            "cohere-transcribe"
        } else if norm.contains("parakeet")
            || norm.contains("nemotron-labs")
            || norm.contains("nemotron-speech")
        {
            "parakeet"
        } else if norm.contains("canary") {
            "canary"
        } else if norm.contains("nemotron") {
            "nemotron-asr"
        } else if norm.contains("voxtral") {
            "voxtral"
        } else if norm.contains("sensevoice") {
            "sensevoice"
        } else if norm.contains("gigaam") {
            "gigaam"
        } else if norm.contains("granite") {
            "granite-speech"
        } else if norm.contains("moonshine") {
            "moonshine"
        } else if norm.contains("fun-asr") || norm.contains("funasr") {
            "funasr-nano"
        } else if norm.contains("medasr") {
            "medasr"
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
        let asr_backend = Self::runtime_asr_backend(&speech.active_provider)?;
        if !asr_backend.is_transcribe_cpp() {
            return None;
        }
        let preferred_ref = if !speech.runtime_model.trim().is_empty() {
            speech.runtime_model.trim()
        } else if asr_backend == AsrBackend::Whisper {
            speech.whisper_model_tier.trim()
        } else {
            asr_backend.default_model_ref()
        };
        Self::resolve_runtime_gguf_for_asr(settings_manager, asr_backend, preferred_ref)
            .ok()
            .map(|(_, path)| path)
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
            "whistle_speech" | "whistle_stt" | "whistle" => {
                let resolved_dir = resolve_engine_models_dir("whistle_stt", &self.settings);
                if !speech.whistle_models_dir.trim().is_empty() {
                    map.insert(
                        "models_dir".to_string(),
                        serde_json::Value::String(speech.whistle_models_dir.clone()),
                    );
                } else if resolved_dir.is_dir() {
                    map.insert(
                        "models_dir".to_string(),
                        serde_json::Value::String(resolved_dir.to_string_lossy().to_string()),
                    );
                }
                if !speech.whistle_model_path.trim().is_empty() {
                    map.insert(
                        "model_path".to_string(),
                        serde_json::Value::String(speech.whistle_model_path.clone()),
                    );
                } else {
                    for candidate in ["whistle.cact", "whistle.safetensors"] {
                        let p = resolved_dir.join(candidate);
                        if p.is_file() {
                            map.insert(
                                "model_path".to_string(),
                                serde_json::Value::String(p.to_string_lossy().to_string()),
                            );
                            break;
                        }
                    }
                }
                if !speech.whistle_dll_path.trim().is_empty() {
                    map.insert(
                        "dll_path".to_string(),
                        serde_json::Value::String(speech.whistle_dll_path.clone()),
                    );
                } else {
                    let dll = resolved_dir.join("libcactus.dll");
                    if dll.is_file() {
                        map.insert(
                            "dll_path".to_string(),
                            serde_json::Value::String(dll.to_string_lossy().to_string()),
                        );
                    }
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

        for (k, v) in app.resolve_plugin_config_map(plugin_id, false) {
            map.insert(k, v);
        }

        serde_json::Value::Object(map).to_string()
    }

    pub fn get_provider(&self, provider_name: &str) -> Result<Box<dyn SpeechProvider>, String> {
        let stripped = provider_name
            .trim()
            .strip_prefix("plugin:")
            .unwrap_or(provider_name.trim());
        let plugin_id = match stripped {
            "GroqWhisper" | "groq_whisper" => "groq_whisper",
            "OpenAIWhisper" | "openai_whisper" => "openai_whisper",
            "CustomWhisper" | "custom_whisper" => "custom_whisper",
            "EdgeSpeech" | "WebSpeech" | "chrome_speech" => "chrome_speech",
            "whistle_speech" | "whistle_stt" | "whistle" => "whistle_stt",
            other => other,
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
        self.transcribe_with_options(audio_bytes, format, lang, provider_override, None)
            .await
    }

    pub async fn transcribe_with_options(
        &self,
        audio_bytes: &[u8],
        format: &str,
        lang: &str,
        provider_override: Option<&str>,
        force_llm_post_process: Option<bool>,
    ) -> Result<String, String> {
        let speech_settings = self.settings.get().speech;
        let provider_name = provider_override
            .map(|s| s.to_string())
            .unwrap_or_else(|| speech_settings.active_provider.clone());

        let (raw_text, model_languages, translated_to_en) = if let Some(asr_backend) =
            Self::runtime_asr_backend(&provider_name)
        {
            let text = self
                .transcribe_via_runtime_asr(audio_bytes, lang, asr_backend, &speech_settings)
                .await?;
            let (langs, translated) = if asr_backend.is_transcribe_cpp() {
                let sup = get_transcribe_supervisor();
                (
                    sup.loaded_model_languages(),
                    speech_settings.translate_to_english && sup.loaded_model_supports_translate(),
                )
            } else {
                (Vec::new(), false)
            };
            (text, langs, translated)
        } else {
            let provider = self.get_provider(&provider_name)?;
            let raw = provider.transcribe(audio_bytes, format, lang).await?;
            (unwrap_json_transcript_if_needed(&raw), Vec::new(), false)
        };

        let post_lang = if translated_to_en { "en" } else { lang };
        Ok(Self::finalize_transcript_with_options(
            &self.settings,
            &raw_text,
            post_lang,
            false,
            &model_languages,
            force_llm_post_process,
        )
        .await)
    }

    pub async fn finalize_transcript(
        settings_manager: &SettingsManager,
        raw_text: &str,
        lang: &str,
        vocabulary_prompted: bool,
    ) -> String {
        Self::finalize_transcript_with_languages(
            settings_manager,
            raw_text,
            lang,
            vocabulary_prompted,
            &[],
        )
        .await
    }

    pub async fn finalize_transcript_with_languages(
        settings_manager: &SettingsManager,
        raw_text: &str,
        lang: &str,
        vocabulary_prompted: bool,
        model_languages: &[String],
    ) -> String {
        Self::finalize_transcript_with_options(
            settings_manager,
            raw_text,
            lang,
            vocabulary_prompted,
            model_languages,
            None,
        )
        .await
    }

    pub async fn finalize_transcript_with_options(
        settings_manager: &SettingsManager,
        raw_text: &str,
        lang: &str,
        vocabulary_prompted: bool,
        model_languages: &[String],
        force_llm_post_process: Option<bool>,
    ) -> String {
        let all_settings = settings_manager.get();
        let speech = &all_settings.speech;
        let cleaned = apply_speech_post_processing_with_languages(
            raw_text,
            lang,
            speech,
            vocabulary_prompted,
            model_languages,
        );
        if is_silence_punctuation_artifact(&cleaned) {
            return String::new();
        }
        let run_llm = force_llm_post_process.unwrap_or(speech.llm_post_process_enabled);
        let processed = if run_llm && !cleaned.is_empty() {
            run_llm_speech_post_process(
                &all_settings.llm,
                &cleaned,
                &speech.llm_post_process_prompt,
            )
            .await
        } else {
            cleaned
        };
        if is_silence_punctuation_artifact(&processed) {
            return String::new();
        }
        transcription_hook::apply(&settings_manager.app_data_dir(), processed).await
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

        if !asr_backend.is_transcribe_cpp() {
            return Err(format!(
                "{} wymaga zainstalowanego runtime audio.cpp oraz pobranego modelu.",
                asr_backend.model_name()
            ));
        }

        let norm = model_ref.trim().to_ascii_lowercase();
        let mut fallback_refs: Vec<&str> = Vec::new();
        match asr_backend {
            AsrBackend::Whisper => {
                if norm.contains("turbo") || norm.contains("large") {
                    fallback_refs.extend([
                        "large-v3-turbo",
                        "large-v3",
                        "large-v2",
                        "small",
                        "base",
                        "medium",
                        "tiny",
                    ]);
                } else {
                    fallback_refs.extend([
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
                    ]);
                }
            }
            AsrBackend::CohereTranscribe => fallback_refs.extend([
                "cohere-transcribe-2.0",
                "cohere-transcribe-2.0-nano",
                "cohere-transcribe-arabic-07-2026",
                "cohere-transcribe-03-2026",
            ]),
            AsrBackend::Parakeet => {
                if norm.contains("unified") {
                    fallback_refs.extend([
                        "parakeet-unified-en-0.6b",
                        "parakeet-ultra",
                        "parakeet-tdt-0.6b-v3",
                    ]);
                } else if norm.contains("tdt_ctc") || norm.contains("110m") {
                    fallback_refs.extend([
                        "parakeet-tdt_ctc-110m",
                        "parakeet-tdt-0.6b-v3",
                        "parakeet-ultra",
                    ]);
                } else if norm.contains("v2") {
                    fallback_refs.extend([
                        "parakeet-tdt-0.6b-v2",
                        "parakeet-tdt-0.6b-v3",
                        "parakeet-ultra",
                    ]);
                } else if norm.contains("tdt") || norm.contains("0.6b") {
                    fallback_refs.extend(["parakeet-tdt-0.6b-v3", "parakeet-ultra"]);
                } else {
                    fallback_refs.extend(["parakeet-ultra", "parakeet-tdt-0.6b-v3"]);
                }
            }
            AsrBackend::Canary => {
                fallback_refs.extend(["canary-1b-v2", "canary-qwen-2.5b", "canary-180m-flash"])
            }
            AsrBackend::NemotronAsr => fallback_refs.push("nemotron-3.5-asr-streaming-0.6b"),
            AsrBackend::Voxtral => {
                fallback_refs.extend(["Voxtral-Mini-4B-Realtime-2602", "Voxtral-Mini-3B-2507"])
            }
            AsrBackend::SenseVoice => fallback_refs.push("SenseVoiceSmall"),
            AsrBackend::GigaAm => fallback_refs.extend(["gigaam-v3-e2e-ctc", "gigaam-v3-e2e-rnnt"]),
            AsrBackend::GraniteSpeech => {
                fallback_refs.extend(["granite-speech-5.0-470m-turboctc", "granite-speech-4.1-2b"])
            }
            AsrBackend::Moonshine => fallback_refs.extend([
                "moonshine-base",
                "moonshine-tiny",
                "moonshine-streaming-small",
                "moonshine-streaming-medium",
                "moonshine-streaming-tiny",
            ]),
            AsrBackend::FunAsrNano => {
                fallback_refs.extend(["Fun-ASR-MLT-Nano-2512", "Fun-ASR-Nano-2512"])
            }
            AsrBackend::MedAsr => fallback_refs.push("medasr"),
            AsrBackend::Qwen3Asr
            | AsrBackend::CrisperWhisper
            | AsrBackend::MossTranscribeDiarize => unreachable!(),
        }

        let search_dirs = collect_transcribe_model_search_dirs(settings_manager);

        let mut candidate_filenames: Vec<String> = Vec::new();
        for (_, fname) in crate::runtime_models::native_inventory::list_gguf_candidate_filenames(
            asr_backend.model_name(),
            model_ref,
        ) {
            if !candidate_filenames.contains(&fname) {
                candidate_filenames.push(fname);
            }
        }
        for ref_id in &fallback_refs {
            for (_, fname) in crate::runtime_models::native_inventory::list_gguf_candidate_filenames(
                asr_backend.model_name(),
                ref_id,
            ) {
                if !candidate_filenames.contains(&fname) {
                    candidate_filenames.push(fname);
                }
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

        let expected = candidate_filenames
            .first()
            .map(String::as_str)
            .unwrap_or_else(|| asr_backend.default_model_ref());
        Err(format!(
            "Brak modelu GGUF '{expected}' dla transcribe.cpp. Pobierz go w Centrum Modeli."
        ))
    }

    /// Resolves an installed `transcribe.cpp` auxiliary role GGUF (`"diarize"` or `"turn-detection"`).
    pub fn resolve_runtime_gguf_for_role(
        settings_manager: &SettingsManager,
        backend: &str,
        model_ref: Option<&str>,
    ) -> Result<(Option<PathBuf>, PathBuf), String> {
        let runtime_dir = Self::resolve_transcribe_runtime_dir(settings_manager);
        let fallback_refs: &[&str] = match backend {
            "diarize" => &[
                "Nemotron-3-Diarization",
                "diar_streaming_sortformer_4spk-v2.1",
            ],
            "turn-detection" => &["smart-turn-v3.2", "sava"],
            other => {
                return Err(format!(
                    "Nieobsługiwana rola runtime transcribe.cpp: {other}"
                ));
            }
        };

        let search_dirs = collect_transcribe_model_search_dirs(settings_manager);
        let mut candidate_filenames: Vec<String> = Vec::new();
        if let Some(m) = model_ref.map(str::trim).filter(|s| !s.is_empty()) {
            for (_, fname) in
                crate::runtime_models::native_inventory::list_gguf_candidate_filenames(backend, m)
            {
                if !candidate_filenames.contains(&fname) {
                    candidate_filenames.push(fname);
                }
            }
        }
        for ref_id in fallback_refs {
            for (_, fname) in crate::runtime_models::native_inventory::list_gguf_candidate_filenames(
                backend, ref_id,
            ) {
                if !candidate_filenames.contains(&fname) {
                    candidate_filenames.push(fname);
                }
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

        let expected = candidate_filenames
            .first()
            .map(String::as_str)
            .unwrap_or(fallback_refs[0]);
        Err(format!(
            "Brak modelu GGUF '{expected}' dla roli {backend}. Pobierz go w Centrum Modeli."
        ))
    }

    pub async fn verify_with_runtime_asr(
        settings_manager: &Arc<SettingsManager>,
        audiocpp_backend: Option<&AudioCppState>,
        request: WhisperVerifyRequest,
    ) -> Result<WhisperVerifyResult, String> {
        // When transcribing a reference voice sample without expected text and the user
        // explicitly selected a file-capable STT plugin (e.g. Whistle, Groq, OpenAI, Custom),
        // run that selected STT engine directly rather than requiring Whisper GGUF.
        if request.expected_text.trim().is_empty()
            && request
                .preferred_stt_provider
                .as_deref()
                .is_some_and(|p| !p.trim().is_empty())
            && let Some(plugin_res) =
                Self::try_configured_stt_plugin_transcription(settings_manager, &request).await?
        {
            return Ok(plugin_res);
        }

        let try_audiocpp = matches!(
            request.asr_backend,
            AsrBackend::Qwen3Asr | AsrBackend::CrisperWhisper | AsrBackend::MossTranscribeDiarize
        );

        if try_audiocpp {
            if let Some(audiocpp) = audiocpp_backend {
                let env = resolve_audiocpp_runtime_env(audiocpp, settings_manager);
                if env.is_installed
                    && crate::audiocpp::process::has_local_asr_model_in_dirs_with_hf(
                        request.asr_backend.model_name(),
                        &env.search_dirs,
                        env.hf_hub_root.as_deref(),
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
            if request.asr_backend == AsrBackend::MossTranscribeDiarize {
                return Err(
                    "MOSS Transcribe-Diarize wymaga zainstalowanego runtime audio.cpp oraz lokalnego modelu MOSS-Transcribe-Diarize-GGUF."
                        .to_string(),
                );
            }
        }

        // Native transcribe.cpp execution (Whisper GGUF, or Qwen3-ASR GGUF fallback)
        if request.use_gpu
            && request.auto_release_models
            && let Some(ac) = audiocpp_backend
        {
            stop_audiocpp_if_running(ac);
        }

        let (runtime_dir, model_path) = match Self::resolve_runtime_gguf_for_asr(
            settings_manager,
            request.asr_backend,
            &request.model_path,
        ) {
            Ok(found) => found,
            Err(gguf_err) => {
                if request.expected_text.trim().is_empty()
                    && let Some(fallback_res) = Self::try_fallback_reference_transcription(
                        settings_manager,
                        audiocpp_backend,
                        &request,
                    )
                    .await?
                {
                    return Ok(fallback_res);
                }
                return Err(gguf_err);
            }
        };
        let speech = settings_manager.get().speech;
        let audio_bytes = tokio::fs::read(&request.audio_path)
            .await
            .map_err(|e| format!("Failed to read audio file for verification: {e}"))?;
        let ext = Path::new(&request.audio_path)
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("wav")
            .to_string();
        let pcm = audio_decode::decode_audio_bytes_to_mono_pcm(&audio_bytes, &ext, 16_000)?;

        let supervisor = Arc::clone(get_transcribe_supervisor());
        let lang = request
            .language
            .clone()
            .unwrap_or_else(|| "auto".to_string());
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
            supervisor.transcribe_pcm_with_options(BatchTranscribeRequest {
                runtime_dir: runtime_dir.as_deref(),
                silero_path: silero_path.as_deref(),
                model_path: &model_path,
                pcm: &pcm,
                lang: &lang,
                device_pref: &device,
                device_index,
                vocabulary: &custom_words,
                preferred_languages: &preferred_languages,
                prompt: &prompt,
                long_form_chunking: speech.long_form_chunking,
                translate_to_english: speech.translate_to_english,
            })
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
            preferred_stt_provider: None,
        };

        let verified =
            Self::verify_with_runtime_asr(&self.settings, self.audiocpp_backend.as_ref(), request)
                .await?;
        Ok(verified.transcribed_text)
    }

    async fn try_configured_stt_plugin_transcription(
        settings_manager: &Arc<SettingsManager>,
        request: &WhisperVerifyRequest,
    ) -> Result<Option<WhisperVerifyResult>, String> {
        let app_settings = settings_manager.get();
        let speech = &app_settings.speech;
        let raw_provider = request
            .preferred_stt_provider
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| speech.active_provider.trim());
        let stripped = raw_provider
            .strip_prefix("plugin:")
            .unwrap_or(raw_provider)
            .to_ascii_lowercase();

        let (canonical_provider, is_ready) = match stripped.as_str() {
            "groq_whisper" | "groqwhisper" => {
                ("groq_whisper", !speech.groq_api_key.trim().is_empty())
            }
            "openai_whisper" | "openaiwhisper" => (
                "openai_whisper",
                !speech.openai_api_key.trim().is_empty()
                    || !app_settings.llm.api_key.trim().is_empty(),
            ),
            "custom_whisper" | "customwhisper" => {
                ("custom_whisper", !speech.custom_endpoint.trim().is_empty())
            }
            "whistle_speech" | "whistle_stt" | "whistle" => {
                let model_installed = crate::commands::model_commands::check_model_status_impl(
                    "whistle_stt".to_string(),
                    String::new(),
                    settings_manager,
                )
                .is_ok_and(|s| s.installed);
                let has_explicit_path = !speech.whistle_model_path.trim().is_empty()
                    || !speech.whistle_models_dir.trim().is_empty();
                let plugin_loaded =
                    crate::plugins::get_native_plugin_manager().has_speech("whistle_stt");
                (
                    "whistle_stt",
                    plugin_loaded && (model_installed || has_explicit_path),
                )
            }
            _ => return Ok(None),
        };

        if !is_ready {
            return Ok(None);
        }

        let raw_bytes = tokio::fs::read(&request.audio_path)
            .await
            .map_err(|e| format!("Failed to read audio file for ASR: {e}"))?;
        let raw_ext = Path::new(&request.audio_path)
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("wav")
            .to_ascii_lowercase();

        let (audio_bytes, format_str): (Vec<u8>, &str) = if canonical_provider == "whistle_stt" {
            let pcm_f32 =
                audio_decode::decode_audio_bytes_to_mono_pcm(&raw_bytes, &raw_ext, 16_000)?;
            let wav = transcribe_worker::encode_16khz_mono_wav(&pcm_f32)?;
            (wav, "wav")
        } else {
            (raw_bytes, raw_ext.as_str())
        };

        let lang = request.language.as_deref().unwrap_or("auto");
        let manager = SpeechManager::new(settings_manager.clone());
        let provider = manager.get_provider(canonical_provider)?;
        let raw_transcript = provider.transcribe(&audio_bytes, format_str, lang).await?;
        let transcribed_text = unwrap_json_transcript_if_needed(&raw_transcript);

        Ok(Some(WhisperVerifyResult {
            available: true,
            transcribed_text,
            similarity: 0.0,
            confidence: 0.0,
            best_match_start_offset: None,
            best_match_end_offset: None,
            best_match_similarity: None,
            best_match_text: None,
            backend: canonical_provider.to_string(),
        }))
    }

    async fn try_fallback_reference_transcription(
        settings_manager: &Arc<SettingsManager>,
        audiocpp_backend: Option<&AudioCppState>,
        request: &WhisperVerifyRequest,
    ) -> Result<Option<WhisperVerifyResult>, String> {
        if let Some(plugin_res) =
            Self::try_configured_stt_plugin_transcription(settings_manager, request).await?
        {
            return Ok(Some(plugin_res));
        }

        if request.asr_backend == AsrBackend::Whisper {
            if let Some(audiocpp) = audiocpp_backend {
                let env = resolve_audiocpp_runtime_env(audiocpp, settings_manager);
                if env.is_installed
                    && crate::audiocpp::process::has_local_asr_model_in_dirs_with_hf(
                        AsrBackend::Qwen3Asr.model_name(),
                        &env.search_dirs,
                        env.hf_hub_root.as_deref(),
                    )
                {
                    let mut qwen_req = request.clone();
                    qwen_req.asr_backend = AsrBackend::Qwen3Asr;
                    qwen_req.model_path = AsrBackend::Qwen3Asr.default_model_ref().to_string();
                    let ac_clone = audiocpp.clone();
                    if let Ok(Ok(res)) = tokio::task::spawn_blocking(move || {
                        ac_clone
                            .lock()
                            .map_err(|_| "audio.cpp mutex poisoned".to_string())?
                            .verify(qwen_req)
                    })
                    .await
                    {
                        return Ok(Some(res));
                    }
                }
            }

            for alt_backend in [
                AsrBackend::Parakeet,
                AsrBackend::CohereTranscribe,
                AsrBackend::Canary,
                AsrBackend::NemotronAsr,
                AsrBackend::Voxtral,
            ] {
                if Self::resolve_runtime_gguf_for_asr(
                    settings_manager,
                    alt_backend,
                    alt_backend.default_model_ref(),
                )
                .is_ok()
                {
                    let mut alt_req = request.clone();
                    alt_req.asr_backend = alt_backend;
                    alt_req.model_path = alt_backend.default_model_ref().to_string();
                    return Box::pin(Self::verify_with_runtime_asr(
                        settings_manager,
                        audiocpp_backend,
                        alt_req,
                    ))
                    .await
                    .map(Some);
                }
            }
        }

        Ok(None)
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
        assert_eq!(
            SpeechManager::canonical_provider_for_gguf_model("nemotron-labs-unified-asr-0.6b"),
            "parakeet"
        );
        assert_eq!(
            SpeechManager::canonical_provider_for_gguf_model("nemotron-speech-streaming-en-0.6b"),
            "parakeet"
        );
        assert_eq!(
            SpeechManager::canonical_provider_for_gguf_model("nemotron-3.5-asr-streaming-0.6b"),
            "nemotron-asr"
        );
        assert_eq!(SpeechManager::runtime_asr_backend("local_gguf"), None);
    }

    #[test]
    fn post_processing_respects_custom_words_already_prompted_flag() {
        let speech = SpeechSettings {
            custom_words: vec!["Visiglot".to_string()],
            word_correction_threshold: 0.45,
            filler_word_removal_enabled: true,
            ..Default::default()
        };

        let skipped_fuzzy =
            apply_speech_post_processing_with_prompted("uhm visi glot works", "en", &speech, true);
        assert_eq!(skipped_fuzzy, "visi glot works");

        let applied_fuzzy =
            apply_speech_post_processing_with_prompted("uhm visi glot works", "en", &speech, false);
        assert_eq!(applied_fuzzy, "Visiglot works");
    }

    #[test]
    fn resolve_runtime_gguf_for_asr_finds_model_in_local_asr_dir() {
        let temp = tempfile::tempdir().expect("temp dir");
        let asr_dir = temp.path().join("custom_asr");
        std::fs::create_dir_all(&asr_dir).expect("create custom_asr");
        let model_file = asr_dir.join("whisper-base-Q8_0.gguf");
        std::fs::write(&model_file, b"gguf").expect("write dummy model");

        let sm = SettingsManager::new(temp.path().to_path_buf());
        let mut cfg = sm.get();
        cfg.speech.local_asr_models_dir = asr_dir.to_string_lossy().to_string();
        sm.save(cfg).expect("save settings");

        let (_runtime, resolved) =
            SpeechManager::resolve_runtime_gguf_for_asr(&sm, AsrBackend::Whisper, "base")
                .expect("should resolve whisper-base-Q8_0.gguf");
        assert_eq!(resolved, model_file);
    }

    #[test]
    fn resolve_runtime_gguf_for_asr_finds_model_in_extra_models_dir() {
        let temp = tempfile::tempdir().expect("temp dir");
        let extra_dir = temp.path().join("shared_models");
        let transcribe_sub = extra_dir.join("transcribe");
        std::fs::create_dir_all(&transcribe_sub).expect("create shared_models/transcribe");
        let model_file = transcribe_sub.join("whisper-base-Q8_0.gguf");
        std::fs::write(&model_file, b"gguf").expect("write dummy model");

        let sm = SettingsManager::new(temp.path().to_path_buf());
        let mut cfg = sm.get();
        cfg.extra_models_dirs = vec![extra_dir.to_string_lossy().to_string()];
        sm.save(cfg).expect("save settings");

        let (_runtime, resolved) =
            SpeechManager::resolve_runtime_gguf_for_asr(&sm, AsrBackend::Whisper, "base")
                .expect("should resolve whisper-base-Q8_0.gguf from extra_models_dirs");
        let canonical_expected = std::fs::canonicalize(&model_file).unwrap_or(model_file);
        let canonical_actual = std::fs::canonicalize(&resolved).unwrap_or(resolved);
        assert_eq!(canonical_actual, canonical_expected);
    }

    #[test]
    fn resolve_runtime_gguf_for_asr_accepts_alternate_quant_and_new_backends() {
        let temp = tempfile::tempdir().expect("temp dir");
        let asr_dir = temp.path().join("custom_asr");
        std::fs::create_dir_all(&asr_dir).expect("create custom_asr");
        let q4_file = asr_dir.join("cohere-transcribe-2.0-Q4_K_M.gguf");
        std::fs::write(&q4_file, b"gguf").expect("write q4 model");

        let sm = SettingsManager::new(temp.path().to_path_buf());
        let mut cfg = sm.get();
        cfg.speech.local_asr_models_dir = asr_dir.to_string_lossy().to_string();
        sm.save(cfg).expect("save settings");

        let (_runtime, resolved) = SpeechManager::resolve_runtime_gguf_for_asr(
            &sm,
            AsrBackend::CohereTranscribe,
            "cohere-transcribe-2.0",
        )
        .expect("should resolve Q4_K_M variant for cohere-transcribe-2.0");
        assert_eq!(resolved, q4_file);

        assert_eq!(
            SpeechManager::runtime_asr_backend("moonshine"),
            Some(AsrBackend::Moonshine)
        );
        assert_eq!(
            SpeechManager::runtime_asr_backend("funasr-nano"),
            Some(AsrBackend::FunAsrNano)
        );
        assert_eq!(
            SpeechManager::runtime_asr_backend("medasr"),
            Some(AsrBackend::MedAsr)
        );
        assert_eq!(
            SpeechManager::canonical_provider_for_gguf_model("moonshine-base"),
            "moonshine"
        );
        assert_eq!(
            SpeechManager::canonical_provider_for_gguf_model("Fun-ASR-MLT-Nano-2512"),
            "funasr-nano"
        );
        assert_eq!(
            SpeechManager::canonical_provider_for_gguf_model("medasr"),
            "medasr"
        );
    }

    #[tokio::test]
    async fn finalize_transcript_applies_post_processing_and_llm_guard() {
        let temp = tempfile::tempdir().expect("temp dir");
        let sm = SettingsManager::new(temp.path().to_path_buf());
        let mut cfg = sm.get();
        cfg.speech.custom_words = vec!["Visiglot".to_string()];
        cfg.speech.word_correction_threshold = 0.45;
        cfg.speech.filler_word_removal_enabled = true;
        cfg.speech.llm_post_process_enabled = false;
        sm.save(cfg.clone()).expect("save settings");

        let plain =
            SpeechManager::finalize_transcript(&sm, "uhm visi glot works", "en", false).await;
        assert_eq!(plain, "Visiglot works");

        let prompted =
            SpeechManager::finalize_transcript(&sm, "uhm visi glot works", "en", true).await;
        assert_eq!(prompted, "visi glot works");

        cfg.speech.llm_post_process_enabled = true;
        cfg.llm.api_url = "https://api.openai.com/v1".to_string();
        cfg.llm.api_key = String::new();
        sm.save(cfg).expect("save settings");
        let fallback_llm = SpeechManager::finalize_transcript(&sm, "   ", "en", false).await;
        assert_eq!(fallback_llm, "");
        let fallback_missing_key =
            SpeechManager::finalize_transcript(&sm, "uhm visi glot works", "en", false).await;
        assert_eq!(fallback_missing_key, "Visiglot works");
    }

    #[test]
    fn silence_punctuation_artifact_filters_lone_dots_only() {
        assert!(is_silence_punctuation_artifact(""));
        assert!(is_silence_punctuation_artifact("   "));
        assert!(is_silence_punctuation_artifact("."));
        assert!(is_silence_punctuation_artifact(" ... "));
        assert!(is_silence_punctuation_artifact("…"));
        assert!(!is_silence_punctuation_artifact("ok."));
        assert!(!is_silence_punctuation_artifact("a"));
        assert!(!is_silence_punctuation_artifact("Cześć."));
    }

    #[test]
    fn resolve_runtime_gguf_for_role_finds_installed_diarize_and_turn_models() {
        let temp = tempfile::tempdir().expect("temp dir");
        let sm = SettingsManager::new(temp.path().to_path_buf());
        let models_dir = temp.path().join("models");
        std::fs::create_dir_all(&models_dir).expect("mkdir");
        let mut cfg = sm.get();
        cfg.speech.local_asr_models_dir = models_dir.to_string_lossy().to_string();
        sm.save(cfg).expect("save");

        let diar_spec = crate::runtime_models::native_inventory::list_gguf_candidate_filenames(
            "diarize",
            "diar_streaming_sortformer_4spk-v2.1",
        );
        assert!(!diar_spec.is_empty());
        let diar_file = models_dir.join(&diar_spec[0].1);
        std::fs::write(&diar_file, b"gguf").expect("write");
        let (_, resolved) = SpeechManager::resolve_runtime_gguf_for_role(
            &sm,
            "diarize",
            Some("diar_streaming_sortformer_4spk-v2.1"),
        )
        .expect("resolve diarize");
        assert_eq!(resolved, diar_file);
    }

    #[test]
    fn unwrap_json_transcript_extracts_text_payload() {
        let json_payload = r#"{"text":"Dziękuję bardzo.","language":"pl","words":[{"word":"Dziękuję","start":14.96,"end":15.12,"probability":0.934}]}"#;
        assert_eq!(
            unwrap_json_transcript_if_needed(json_payload),
            "Dziękuję bardzo."
        );
        assert_eq!(
            unwrap_json_transcript_if_needed("  Plain transcript  "),
            "Plain transcript"
        );
    }
}
