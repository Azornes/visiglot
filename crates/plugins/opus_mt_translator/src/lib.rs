use abi_stable::{
    export_root_module,
    prefix_type::PrefixTypeTrait,
    sabi_extern_fn,
    sabi_trait::TD_Opaque,
    std_types::{RBoxError, ROk, ROption, RResult, RStr, RString},
};
use ocr_translator_sdk::*;
use ort::session::builder::GraphOptimizationLevel;
use ort::session::Session;
use ort::value::TensorRef;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

#[derive(Default, Deserialize, Clone)]
#[allow(dead_code)]
struct OpusMtConfig {
    #[serde(default, alias = "models_dir", alias = "models_path", alias = "model_dir")]
    opus_models_dir: String,
    #[serde(default)]
    default_from: String,
    #[serde(default)]
    default_to: String,
    #[serde(default)]
    beam_size: Option<usize>,
    #[serde(default, alias = "opus_device", alias = "execution_device")]
    device: String,
}

#[derive(Serialize, Deserialize, Debug)]
pub struct OpusTranslationResult {
    pub translated_text: String,
    pub source_lang: String,
    pub target_lang: String,
    #[serde(default)]
    pub message: Option<String>,
}

struct CachedOpusEngine {
    key: String,
    device: String,
    tokenizer: tokenizers::Tokenizer,
    encoder: Session,
    decoder: Session,
    eos_token_id: i64,
    decoder_start_token_id: i64,
}

static CACHED_ENGINE: Mutex<Option<CachedOpusEngine>> = Mutex::new(None);

pub struct OpusMtTranslatorPlugin {
    config: OpusMtConfig,
}

impl Default for OpusMtTranslatorPlugin {
    fn default() -> Self {
        Self::new()
    }
}

impl OpusMtTranslatorPlugin {
    pub fn new() -> Self {
        Self {
            config: OpusMtConfig {
                opus_models_dir: String::new(),
                default_from: "pl".to_string(),
                default_to: "en".to_string(),
                beam_size: Some(4),
                device: "cpu".to_string(),
            },
        }
    }

    fn resolve_models_dir(&self) -> PathBuf {
        if !self.config.opus_models_dir.trim().is_empty() {
            let p = PathBuf::from(self.config.opus_models_dir.trim());
            if p.exists() {
                return p;
            }
        }

        let candidates = [
            PathBuf::from("models/opus_mt"),
            PathBuf::from("src-tauri/models/opus_mt"),
            PathBuf::from("models/translations/opus_mt"),
            PathBuf::from("plugins/opus_mt"),
            PathBuf::from("../models/opus_mt"),
            PathBuf::from("../../models/opus_mt"),
            PathBuf::from("../../../models/opus_mt"),
        ];

        for c in &candidates {
            if c.exists() {
                return c.clone();
            }
        }

        if let Some(local_data) = dirs::data_local_dir() {
            let p = local_data.join("visiglot").join("models").join("opus_mt");
            if p.exists() {
                return p;
            }
        }

        PathBuf::from("models/opus_mt")
    }

    /// Normalizuje kody języków (np. "pol", "pl_PL" -> "pl", "eng", "en_US" -> "en")
    pub fn normalize_lang(code: &str) -> String {
        let clean = code.trim().to_lowercase();
        if clean.starts_with("pl") || clean == "pol" {
            "pl".to_string()
        } else if clean.starts_with("en") || clean == "eng" {
            "en".to_string()
        } else if clean.starts_with("de") || clean == "ger" {
            "de".to_string()
        } else if clean.starts_with("fr") || clean == "fra" {
            "fr".to_string()
        } else if clean.starts_with("es") || clean == "spa" {
            "es".to_string()
        } else if clean.starts_with("zh") || clean == "chi" {
            "zh".to_string()
        } else if clean.starts_with("ja") || clean == "jpn" {
            "ja".to_string()
        } else {
            clean
        }
    }

    fn find_model_pair_dir(&self, from: &str, to: &str) -> Option<PathBuf> {
        let dir = self.resolve_models_dir();
        let candidates = [
            dir.join(format!("opus-mt-{}-{}", from, to)),
            dir.join(format!("opus-mt-{}", from)),
            dir.join(format!("{}-{}", from, to)),
        ];

        for c in candidates {
            if c.is_dir() {
                return Some(c);
            }
        }

        None
    }

    fn locate_file_in_dir(dir: &Path, names: &[&str]) -> Option<PathBuf> {
        for name in names {
            let p1 = dir.join(name);
            if p1.is_file() {
                return Some(p1);
            }
            let p2 = dir.join("onnx").join(name);
            if p2.is_file() {
                return Some(p2);
            }
        }
        None
    }

    fn translate_inner(&self, text_str: &str, from_norm: &str, to_norm: &str) -> Result<String, String> {
        let pair_dir_opt = self.find_model_pair_dir(from_norm, to_norm);

        if pair_dir_opt.is_none() {
            let guide = format!(
                "[OPUS-MT (Marian Offline)] Brak lokalnego modelu tłumaczeniowego dla pary {from}->{to}.\n\
                Wymagany pakiet: 'opus-mt-{from}-{to}' (~45 MB INT8 ONNX).\n\
                Pobierz model w Ustawieniach aplikacji (1 kliknięcie) lub z Hugging Face:\n\
                https://huggingface.co/onnx-community/opus-mt-{from}-{to} lub https://huggingface.co/Xenova/opus-mt-{from}-{to}\n\
                i umieść w katalogu '{}'.",
                self.resolve_models_dir().display(),
                from = from_norm,
                to = to_norm
            );

            return Ok(guide);
        }

        let pair_dir = pair_dir_opt.unwrap();
        let tok_path = pair_dir.join("tokenizer.json");
        let enc_path = Self::locate_file_in_dir(
            &pair_dir,
            &[
                "encoder_model_quantized.onnx",
                "encoder_model.onnx",
                "encoder.onnx",
            ],
        );
        let dec_path = Self::locate_file_in_dir(
            &pair_dir,
            &[
                "decoder_model_merged_quantized.onnx",
                "decoder_model_merged.onnx",
                "decoder_model_quantized.onnx",
                "decoder_model.onnx",
                "decoder.onnx",
            ],
        );

        if !tok_path.is_file() || enc_path.is_none() || dec_path.is_none() {
            let missing = format!(
                "[OPUS-MT] Katalog pary '{}' nie zawiera wszystkich wymaganych plików (tokenizer.json, encoder_model, decoder_model).\n\
                Pobierz model ponownie w Ustawieniach aplikacji.",
                pair_dir.display()
            );
            return Ok(missing);
        }

        let enc_path = enc_path.unwrap();
        let dec_path = dec_path.unwrap();
        let cache_key = format!("{}:{}:{}", pair_dir.display(), enc_path.display(), dec_path.display());

        let mut lock = CACHED_ENGINE.lock().map_err(|e| e.to_string())?;
        let use_gpu = self.config.device.trim().eq_ignore_ascii_case("gpu")
            || self.config.device.trim().eq_ignore_ascii_case("directml");
        let device_str = if use_gpu { "gpu".to_string() } else { "cpu".to_string() };

        let needs_reload = match lock.as_ref() {
            Some(cached) => cached.key != cache_key || cached.device != device_str,
            None => true,
        };

        if needs_reload {
            let tok_str = std::fs::read_to_string(&tok_path)
                .map_err(|e| format!("Błąd odczytu tokenizera {}: {}", tok_path.display(), e))?;
            // Naprawa błędu serializacji Hugging Face Transformers.js (Precompiled normalizer z null precompiled_charsmap)
            let cleaned_tok_str = tok_str
                .replace(r#""normalizer":{"precompiled_charsmap":null,"type":"Precompiled"}"#, r#""normalizer":null"#)
                .replace(r#""normalizer":{"type":"Precompiled","precompiled_charsmap":null}"#, r#""normalizer":null"#);
            let tokenizer = tokenizers::Tokenizer::from_bytes(cleaned_tok_str.as_bytes())
                .map_err(|e| format!("Błąd ładowania tokenizera {}: {}", tok_path.display(), e))?;

            let build_sess = |path: &Path| -> Result<Session, String> {
                let mut b = Session::builder().map_err(|e| e.to_string())?;
                b = b.with_optimization_level(GraphOptimizationLevel::Level3).map_err(|e| e.to_string())?;
                b = b.with_intra_threads(4).map_err(|e| e.to_string())?;
                if use_gpu {
                    match b.with_execution_providers([ort::ep::DirectML::default().build()]) {
                        Ok(mut gb) => {
                            match gb.commit_from_file(path) {
                                Ok(s) => return Ok(s),
                                Err(err) => eprintln!("[Opus-MT] DirectML GPU load failed ({:?}), falling back to CPU", err),
                            }
                        }
                        Err(err) => eprintln!("[Opus-MT] DirectML GPU EP init failed ({:?}), falling back to CPU", err),
                    }
                    let mut cb = Session::builder().map_err(|e| e.to_string())?;
                    cb = cb.with_optimization_level(GraphOptimizationLevel::Level3).map_err(|e| e.to_string())?;
                    cb = cb.with_intra_threads(4).map_err(|e| e.to_string())?;
                    return cb.commit_from_file(path).map_err(|e| e.to_string());
                }
                b.commit_from_file(path).map_err(|e| e.to_string())
            };

            let encoder = build_sess(&enc_path)
                .map_err(|e| format!("Błąd ładowania enkodera ONNX: {}", e))?;
            let decoder = build_sess(&dec_path)
                .map_err(|e| format!("Błąd ładowania dekodera ONNX: {}", e))?;

            let cfg_path = pair_dir.join("config.json");
            let mut eos_token_id = 0i64;
            let mut decoder_start_token_id = 59513i64;

            if let Ok(cfg_data) = std::fs::read_to_string(&cfg_path) {
                if let Ok(json_cfg) = serde_json::from_str::<serde_json::Value>(&cfg_data) {
                    if let Some(eos) = json_cfg.get("eos_token_id").and_then(|v| v.as_i64()) {
                        eos_token_id = eos;
                    }
                    if let Some(start) = json_cfg.get("decoder_start_token_id").and_then(|v| v.as_i64()) {
                        decoder_start_token_id = start;
                    } else if let Some(pad) = json_cfg.get("pad_token_id").and_then(|v| v.as_i64()) {
                        decoder_start_token_id = pad;
                    }
                }
            }

            *lock = Some(CachedOpusEngine {
                key: cache_key,
                device: device_str,
                tokenizer,
                encoder,
                decoder,
                eos_token_id,
                decoder_start_token_id,
            });
        }

        let cached = lock.as_mut().unwrap();

        // 1. Tokenizacja wejścia
        let encoding = cached.tokenizer.encode(text_str, true)
            .map_err(|e| format!("Błąd tokenizacji tekstu: {}", e))?;

        let in_ids: Vec<i64> = encoding.get_ids().iter().map(|&x| x as i64).collect();
        let att_mask: Vec<i64> = encoding.get_attention_mask().iter().map(|&x| x as i64).collect();
        let seq_len = in_ids.len();

        let in_ids_tensor = TensorRef::from_array_view(([1, seq_len], &in_ids[..]))
            .map_err(|e| e.to_string())?;
        let att_mask_tensor = TensorRef::from_array_view(([1, seq_len], &att_mask[..]))
            .map_err(|e| e.to_string())?;

        // 2. Inferencja Enkodera
        let enc_inputs = ort::inputs![
            "input_ids" => in_ids_tensor,
            "attention_mask" => att_mask_tensor,
        ];

        let enc_outputs = cached.encoder.run(enc_inputs)
            .map_err(|e| format!("Błąd inferencji enkodera: {}", e))?;

        let (enc_shape, enc_data) = enc_outputs[0]
            .try_extract_tensor::<f32>()
            .map_err(|e| e.to_string())?;

        // 3. Autoregresyjna generacja Dekodera
        let mut generated_ids: Vec<u32> = vec![cached.decoder_start_token_id as u32];
        let max_new_tokens = 256;

        for _ in 0..max_new_tokens {
            let cur_len = generated_ids.len();
            let dec_in_ids: Vec<i64> = generated_ids.iter().map(|&x| x as i64).collect();

            let dec_in_tensor = TensorRef::from_array_view(([1, cur_len], &dec_in_ids[..]))
                .map_err(|e| e.to_string())?;
            let enc_tensor = TensorRef::from_array_view((enc_shape.clone(), enc_data))
                .map_err(|e| e.to_string())?;
            let use_cache_tensor = TensorRef::from_array_view(([1], &[false][..]))
                .map_err(|e| e.to_string())?;

            let has_cache_branch = cached.decoder.inputs().iter().any(|inp| inp.name() == "use_cache_branch");
            let has_enc_mask = cached.decoder.inputs().iter().any(|inp| inp.name() == "encoder_attention_mask");
            let dec_att_mask_tensor = TensorRef::from_array_view(([1, seq_len], &att_mask[..]))
                .map_err(|e| e.to_string())?;

            let dec_outputs = match (has_cache_branch, has_enc_mask) {
                (true, true) => cached.decoder.run(ort::inputs![
                    "input_ids" => dec_in_tensor,
                    "encoder_hidden_states" => enc_tensor,
                    "encoder_attention_mask" => dec_att_mask_tensor,
                    "use_cache_branch" => use_cache_tensor,
                ]),
                (true, false) => cached.decoder.run(ort::inputs![
                    "input_ids" => dec_in_tensor,
                    "encoder_hidden_states" => enc_tensor,
                    "use_cache_branch" => use_cache_tensor,
                ]),
                (false, true) => cached.decoder.run(ort::inputs![
                    "input_ids" => dec_in_tensor,
                    "encoder_hidden_states" => enc_tensor,
                    "encoder_attention_mask" => dec_att_mask_tensor,
                ]),
                (false, false) => cached.decoder.run(ort::inputs![
                    "input_ids" => dec_in_tensor,
                    "encoder_hidden_states" => enc_tensor,
                ]),
            }
            .map_err(|e| format!("Błąd inferencji dekodera: {}", e))?;

            let (logits_shape, logits_slice) = dec_outputs[0]
                .try_extract_tensor::<f32>()
                .map_err(|e| e.to_string())?;

            let vocab_size = logits_shape[logits_shape.len() - 1] as usize;

            // Wycinek dla ostatniego wygenerowanego tokenu
            let mut best_id = 0;
            let mut best_val = f32::NEG_INFINITY;
            let offset = (cur_len - 1) * vocab_size;
            if offset + vocab_size <= logits_slice.len() {
                for (idx, &val) in logits_slice[offset..offset + vocab_size].iter().enumerate() {
                    if val > best_val {
                        best_val = val;
                        best_id = idx;
                    }
                }
            }

            if best_id as i64 == cached.eos_token_id {
                break;
            }
            generated_ids.push(best_id as u32);
        }

        let tokens_to_decode = if generated_ids.len() > 1 {
            &generated_ids[1..]
        } else {
            &generated_ids[..]
        };

        let translated = cached.tokenizer.decode(tokens_to_decode, true)
            .map_err(|e| format!("Błąd dekodowania tokenów: {}", e))?;

        Ok(translated)
    }
}

impl TranslatorEngine for OpusMtTranslatorPlugin {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        if !config_json.is_empty() {
            if let Ok(cfg) = serde_json::from_str::<OpusMtConfig>(config_json.as_str()) {
                self.config = cfg;
            }
        }
        ROk(())
    }

    fn translate(&self, text: RStr<'_>, from: RStr<'_>, to: RStr<'_>) -> RResult<RString, RBoxError> {
        let text_str = text.as_str().trim();
        if text_str.is_empty() {
            return ROk(RString::from(""));
        }

        let from_norm = if !from.as_str().trim().is_empty() {
            Self::normalize_lang(from.as_str())
        } else {
            self.config.default_from.clone()
        };

        let to_norm = if !to.as_str().trim().is_empty() {
            Self::normalize_lang(to.as_str())
        } else {
            self.config.default_to.clone()
        };

        match self.translate_inner(text_str, &from_norm, &to_norm) {
            Ok(translated) => ROk(RString::from(translated)),
            Err(e) => RResult::RErr(RBoxError::new(std::io::Error::new(
                std::io::ErrorKind::Other,
                e,
            ))),
        }
    }
}

#[sabi_extern_fn]
pub fn plugin_name() -> RStr<'static> {
    RStr::from("opus_mt_translator")
}

#[sabi_extern_fn]
pub fn create_translator() -> ROption<TranslatorEngineBox> {
    ROption::RSome(TranslatorEngineBox::from_value(
        OpusMtTranslatorPlugin::new(),
        TD_Opaque,
    ))
}

#[export_root_module]
pub fn get_library() -> PluginModule_Ref {
    PluginModule {
        plugin_name,
        create_ocr: default_create_ocr,
        create_translator,
        create_speech: default_create_speech,
        create_text_hook: default_create_text_hook,
        create_tts: default_create_tts,
    }
    .leak_into_prefix()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_normalize_lang_codes() {
        assert_eq!(OpusMtTranslatorPlugin::normalize_lang("pl_PL"), "pl");
        assert_eq!(OpusMtTranslatorPlugin::normalize_lang("POL"), "pl");
        assert_eq!(OpusMtTranslatorPlugin::normalize_lang("en-US"), "en");
        assert_eq!(OpusMtTranslatorPlugin::normalize_lang("eng"), "en");
        assert_eq!(OpusMtTranslatorPlugin::normalize_lang("de_DE"), "de");
    }

    #[test]
    fn test_opus_mt_plugin_init() {
        let mut plugin = OpusMtTranslatorPlugin::new();
        let cfg = r#"{"default_from":"en","default_to":"pl","beam_size":6}"#;
        assert!(plugin.init(RStr::from(cfg)).is_ok());
        assert_eq!(plugin.config.default_from, "en");
        assert_eq!(plugin.config.default_to, "pl");
        assert_eq!(plugin.config.beam_size, Some(6));
    }

    #[test]
    fn test_translate_empty_text_returns_empty() {
        let plugin = OpusMtTranslatorPlugin::new();
        let res = plugin.translate(RStr::from(""), RStr::from("pl"), RStr::from("en"));
        assert!(res.is_ok());
        assert_eq!(res.unwrap().as_str(), "");
    }

    #[test]
    fn test_translate_real_model_if_present() {
        let manifest_dir = Path::new(env!("CARGO_MANIFEST_DIR"));
        let models_dir = manifest_dir.join("../../..").join("models").join("opus_mt");
        eprintln!("Models dir: {:?}, exists: {}", models_dir, models_dir.exists());
        if !models_dir.join("opus-mt-pl-en").exists() {
            eprintln!("Pair dir does not exist: {:?}", models_dir.join("opus-mt-pl-en"));
            return;
        }

        let mut plugin = OpusMtTranslatorPlugin::new();
        let cfg = serde_json::json!({
            "models_dir": models_dir.to_string_lossy(),
            "default_from": "pl",
            "default_to": "en",
        })
        .to_string();
        plugin.init(RStr::from(cfg.as_str())).unwrap();

        let res = plugin.translate(RStr::from("Witaj świecie"), RStr::from("pl"), RStr::from("en"));
        assert!(res.is_ok(), "Translation failed: {:?}", res.err());
        let translated = res.unwrap().to_string();
        eprintln!("Opus-MT translated: {:?}", translated);
        assert!(!translated.trim().is_empty(), "Translation should not be empty");
        assert!(!translated.contains("Brak lokalnego modelu"), "Model should be loaded: {}", translated);
    }
}
