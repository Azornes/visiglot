use abi_stable::{
    export_root_module,
    prefix_type::PrefixTypeTrait,
    sabi_extern_fn,
    sabi_trait::TD_Opaque,
    std_types::{RBoxError, ROk, ROption, RResult, RStr, RString},
};
use base64::Engine;
use ocr_translator_sdk::*;
use pocket_tts::{ModelState, TTSModel};
use serde::Deserialize;
use std::collections::HashMap;
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

const WEIGHTS_FILENAME: &str = "tts_b6369a24.safetensors";
const TOKENIZER_MODEL_FILENAME: &str = "tokenizer.model";
const TOKENIZER_JSON_FILENAME: &str = "tokenizer.json";
const DEFAULT_VOICE_NAME: &str = "alba";

const B6369A24_CONFIG_YAML: &str = r#"# sig: b6369a24
flow_lm:
  dtype: float32
  flow:
    depth: 6
    dim: 512
  transformer:
    d_model: 1024
    hidden_scale: 4
    max_period: 10000
    num_heads: 16
    num_layers: 6
  lookup_table:
    dim: 1024
    n_bins: 4000
    tokenizer: sentencepiece
    tokenizer_path: tokenizer.model

mimi:
  dtype: float32
  sample_rate: 24000
  channels: 1
  frame_rate: 12.5
  seanet:
    dimension: 512
    channels: 1
    n_filters: 64
    n_residual_layers: 1
    ratios:
    - 6
    - 5
    - 4
    kernel_size: 7
    residual_kernel_size: 3
    last_kernel_size: 3
    dilation_base: 2
    pad_mode: constant
    compress: 2
  transformer:
    d_model: 512
    num_heads: 8
    num_layers: 2
    layer_scale: 0.01
    context: 250
    dim_feedforward: 2048
    input_dimension: 512
    output_dimensions:
    - 512
  quantizer:
    dimension: 32
    output_dimension: 512
"#;

struct CachedPocketRuntime {
    weights_path: PathBuf,
    tokenizer_path: PathBuf,
    model: TTSModel,
    voice_states: HashMap<PathBuf, ModelState>,
}

static POCKET_RUNTIME: OnceLock<Mutex<Option<CachedPocketRuntime>>> = OnceLock::new();

fn runtime_slot() -> &'static Mutex<Option<CachedPocketRuntime>> {
    POCKET_RUNTIME.get_or_init(|| Mutex::new(None))
}

#[derive(Default, Deserialize, Clone)]
#[allow(dead_code)]
struct PocketTtsConfig {
    #[serde(default = "default_tier", alias = "tier")]
    model_tier: String,
    #[serde(default, alias = "models_dir", alias = "models_path", alias = "model_dir")]
    pocket_models_dir: String,
    #[serde(default)]
    voice: String,
    #[serde(default, alias = "pocket_device", alias = "execution_device")]
    device: String,
    #[serde(default = "default_sample_rate")]
    sample_rate: u32,
}

fn default_tier() -> String {
    "18.2m".to_string()
}

fn default_sample_rate() -> u32 {
    24000
}

pub struct PocketTtsPlugin {
    config: PocketTtsConfig,
}

impl Default for PocketTtsPlugin {
    fn default() -> Self {
        Self::new()
    }
}

impl PocketTtsPlugin {
    pub fn new() -> Self {
        Self {
            config: PocketTtsConfig {
                model_tier: default_tier(),
                pocket_models_dir: String::new(),
                voice: String::new(),
                device: String::new(),
                sample_rate: default_sample_rate(),
            },
        }
    }

    fn resolve_models_dir(&self) -> PathBuf {
        let spec = PluginModelDirSpec {
            configured_dir: &self.config.pocket_models_dir,
            model_subdir: "pocket_tts",
            rel_candidates: &[
                "models/pocket_tts",
                "src-tauri/models/pocket_tts",
                "models/pocket",
                "plugins/pocket_tts",
                "../models/pocket_tts",
                "../../models/pocket_tts",
                "../../../models/pocket_tts",
            ],
            fallback_to_configured_dir: true,
            ..Default::default()
        };
        let local_data = dirs::data_local_dir();
        resolve_plugin_models_dir_with(&spec, local_data.as_deref(), |dir| {
            usize::from(dir.join(WEIGHTS_FILENAME).is_file())
        })
    }

    fn resolve_tokenizer_path(dir: &Path) -> Option<PathBuf> {
        let json_path = dir.join(TOKENIZER_JSON_FILENAME);
        if json_path.is_file() {
            return Some(json_path);
        }
        let sp_path = dir.join(TOKENIZER_MODEL_FILENAME);
        if sp_path.is_file() {
            return Some(sp_path);
        }
        None
    }

    fn resolve_voice_prompt_path(dir: &Path, voice_arg: &str) -> Option<PathBuf> {
        let trimmed = voice_arg.trim();
        if !trimmed.is_empty() && !trimmed.eq_ignore_ascii_case("default") {
            let direct = PathBuf::from(trimmed);
            if direct.is_file() {
                return Some(direct);
            }

            let safe_name = trimmed
                .strip_suffix(".safetensors")
                .unwrap_or(trimmed);
            let named_candidates = [
                dir.join("embeddings").join(format!("{}.safetensors", safe_name)),
                dir.join(format!("{}.safetensors", safe_name)),
                dir.join("voices").join(format!("{}.safetensors", safe_name)),
                dir.join(format!("{}.wav", trimmed)),
                dir.join("voices").join(format!("{}.wav", trimmed)),
            ];
            for cand in &named_candidates {
                if cand.is_file() {
                    return Some(cand.clone());
                }
            }
        }

        let defaults = [
            dir.join("embeddings")
                .join(format!("{}.safetensors", DEFAULT_VOICE_NAME)),
            dir.join(format!("{}.safetensors", DEFAULT_VOICE_NAME)),
            dir.join("voices")
                .join(format!("{}.safetensors", DEFAULT_VOICE_NAME)),
        ];
        for cand in &defaults {
            if cand.is_file() {
                return Some(cand.clone());
            }
        }

        if let Ok(entries) = std::fs::read_dir(dir.join("embeddings")) {
            for entry in entries.flatten() {
                let p = entry.path();
                if p.is_file()
                    && p.extension()
                        .and_then(|e| e.to_str())
                        .is_some_and(|e| e.eq_ignore_ascii_case("safetensors"))
                {
                    return Some(p);
                }
            }
        }

        None
    }

    fn synthesize_native(
        &self,
        text_str: &str,
        voice_arg: &str,
    ) -> Result<TtsAudioResponse, String> {
        let dir = self.resolve_models_dir();
        let weights_path = dir.join(WEIGHTS_FILENAME);
        let tokenizer_path = Self::resolve_tokenizer_path(&dir);
        let voice_path = Self::resolve_voice_prompt_path(&dir, voice_arg);

        if !weights_path.is_file() || tokenizer_path.is_none() || voice_path.is_none() {
            let mut missing = Vec::new();
            if !weights_path.is_file() {
                missing.push(WEIGHTS_FILENAME.to_string());
            }
            if tokenizer_path.is_none() {
                missing.push(TOKENIZER_MODEL_FILENAME.to_string());
            }
            if voice_path.is_none() {
                missing.push(format!("embeddings/{}.safetensors", DEFAULT_VOICE_NAME));
            }
            let guide = format!(
                "[Pocket TTS] Brak wymaganych plików modelu w katalogu '{}': {}.\n\
                Kliknij „Pobierz model” w ustawieniach wtyczki Pocket TTS, aby pobrać wagi i domyślny profil głosu (100% lokalny silnik Rust/Candle, bez Pythona).",
                dir.display(),
                missing.join(", ")
            );
            return Ok(TtsAudioResponse {
                format: "wav".to_string(),
                sample_rate: self.config.sample_rate,
                channels: 1,
                audio_base64: String::new(),
                message: Some(guide),
            });
        }

        let tokenizer_path = tokenizer_path.unwrap();
        let voice_path = voice_path.unwrap();

        let mut guard = runtime_slot()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());

        let needs_reload = match guard.as_ref() {
            Some(rt) => rt.weights_path != weights_path || rt.tokenizer_path != tokenizer_path,
            None => true,
        };

        if needs_reload {
            let weights_bytes = std::fs::read(&weights_path).map_err(|e| {
                format!(
                    "Nie udało się odczytać wag Pocket TTS '{}': {}",
                    weights_path.display(),
                    e
                )
            })?;
            let tokenizer_bytes = std::fs::read(&tokenizer_path).map_err(|e| {
                format!(
                    "Nie udało się odczytać tokenizera Pocket TTS '{}': {}",
                    tokenizer_path.display(),
                    e
                )
            })?;

            let model = TTSModel::load_from_bytes(
                B6369A24_CONFIG_YAML.as_bytes(),
                &weights_bytes,
                &tokenizer_bytes,
            )
            .map_err(|e| format!("Błąd inicjalizacji modelu Pocket TTS (Candle): {}", e))?;

            *guard = Some(CachedPocketRuntime {
                weights_path,
                tokenizer_path,
                model,
                voice_states: HashMap::new(),
            });
        }

        let runtime = guard
            .as_mut()
            .ok_or_else(|| "Błąd wewnętrzny: brak zainicjalizowanego runtime Pocket TTS".to_string())?;

        if !runtime.voice_states.contains_key(&voice_path) {
            let is_wav = voice_path
                .extension()
                .and_then(|e| e.to_str())
                .is_some_and(|e| e.eq_ignore_ascii_case("wav"));
            let state = if is_wav {
                runtime.model.get_voice_state(&voice_path)
            } else {
                runtime.model.get_voice_state_from_prompt_file(&voice_path)
            }
            .map_err(|e| {
                format!(
                    "Nie udało się załadować profilu głosu '{}': {}",
                    voice_path.display(),
                    e
                )
            })?;
            runtime.voice_states.insert(voice_path.clone(), state);
        }

        let voice_state = runtime
            .voice_states
            .get(&voice_path)
            .ok_or_else(|| "Nie znaleziono stanu głosu Pocket TTS".to_string())?;

        let audio = runtime
            .model
            .generate_with_pauses(text_str, voice_state)
            .map_err(|e| format!("Błąd generowania mowy Pocket TTS: {}", e))?;

        let sample_rate = runtime.model.sample_rate as u32;
        let mut wav_cursor = Cursor::new(Vec::new());
        pocket_tts::audio::write_wav_to_writer(&mut wav_cursor, &audio, sample_rate)
            .map_err(|e| format!("Błąd zapisu bufora WAV: {}", e))?;

        let wav_bytes = wav_cursor.into_inner();
        let b64 = base64::engine::general_purpose::STANDARD.encode(&wav_bytes);

        Ok(TtsAudioResponse {
            format: "wav".to_string(),
            sample_rate,
            channels: 1,
            audio_base64: b64,
            message: None,
        })
    }
}

impl TtsEngine for PocketTtsPlugin {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        if !config_json.is_empty()
            && let Ok(cfg) = serde_json::from_str::<PocketTtsConfig>(config_json.as_str())
        {
            self.config = cfg;
        }
        ROk(())
    }

    fn synthesize(
        &self,
        text: RStr<'_>,
        _lang: RStr<'_>,
        voice: RStr<'_>,
    ) -> RResult<RString, RBoxError> {
        let text_str = text.as_str().trim();
        if text_str.is_empty() {
            return RResult::RErr(RBoxError::new(std::io::Error::new(
                std::io::ErrorKind::InvalidInput,
                "Tekst do syntezy jest pusty",
            )));
        }

        let effective_voice = if !voice.as_str().trim().is_empty() {
            voice.as_str()
        } else {
            self.config.voice.as_str()
        };

        match self.synthesize_native(text_str, effective_voice) {
            Ok(resp) => {
                let json = serde_json::to_string(&resp).unwrap_or_default();
                ROk(RString::from(json))
            }
            Err(err) => RResult::RErr(RBoxError::new(std::io::Error::other(err))),
        }
    }
}

#[sabi_extern_fn]
pub fn plugin_name() -> RStr<'static> {
    RStr::from("pocket_tts")
}

#[sabi_extern_fn]
pub fn create_tts() -> ROption<TtsEngineBox> {
    ROption::RSome(TtsEngineBox::from_value(
        PocketTtsPlugin::new(),
        TD_Opaque,
    ))
}

#[export_root_module]
pub fn get_library() -> PluginModule_Ref {
    PluginModule {
        plugin_name,
        create_ocr: default_create_ocr,
        create_translator: default_create_translator,
        create_speech: default_create_speech,
        create_text_hook: default_create_text_hook,
        create_tts,
    }
    .leak_into_prefix()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_embedded_config_parses_cleanly() {
        let cfg: pocket_tts::config::Config =
            serde_yaml::from_str(B6369A24_CONFIG_YAML).expect("valid embedded b6369a24 config");
        assert_eq!(cfg.flow_lm.transformer.d_model, 1024);
        assert_eq!(cfg.flow_lm.transformer.num_heads, 16);
        assert_eq!(cfg.flow_lm.lookup_table.n_bins, 4000);
        assert_eq!(cfg.mimi.sample_rate, 24000);
    }

    #[test]
    fn test_missing_model_returns_rust_guide_without_python() {
        let mut plugin = PocketTtsPlugin::new();
        plugin.config.pocket_models_dir =
            std::env::temp_dir().join("visiglot_nonexistent_pocket_test").to_string_lossy().to_string();
        let resp = plugin.synthesize_native("Hello world", "alba").expect("returns Ok guide");
        assert!(resp.audio_base64.is_empty());
        let msg = resp.message.expect("diagnostic message present");
        assert!(!msg.contains("pip install"));
        assert!(msg.contains("Rust/Candle"));
    }

    #[test]
    fn test_resolve_models_dir_prefers_dir_with_weights() {
        let tmp = std::env::temp_dir().join(format!("visiglot_pocket_dir_{}", std::process::id()));
        std::fs::create_dir_all(&tmp).unwrap();
        std::fs::write(tmp.join(WEIGHTS_FILENAME), b"weights").unwrap();
        let mut plugin = PocketTtsPlugin::new();
        plugin.config.pocket_models_dir = tmp.to_string_lossy().to_string();
        assert_eq!(plugin.resolve_models_dir(), tmp);
        let _ = std::fs::remove_dir_all(&tmp);
    }
}
