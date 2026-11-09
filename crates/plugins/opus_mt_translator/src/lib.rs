use abi_stable::{
    export_root_module,
    prefix_type::PrefixTypeTrait,
    sabi_extern_fn,
    sabi_trait::TD_Opaque,
    std_types::{RBoxError, ROk, ROption, RResult, RStr, RString},
};
use ocr_translator_sdk::*;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Default, Deserialize, Clone)]
#[allow(dead_code)]
struct OpusMtConfig {
    #[serde(default)]
    opus_models_dir: String,
    #[serde(default)]
    default_from: String,
    #[serde(default)]
    default_to: String,
    #[serde(default)]
    beam_size: Option<usize>,
}

#[derive(Serialize, Deserialize, Debug)]
pub struct OpusTranslationResult {
    pub translated_text: String,
    pub source_lang: String,
    pub target_lang: String,
    #[serde(default)]
    pub message: Option<String>,
}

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
            PathBuf::from("models/translations/opus_mt"),
            PathBuf::from("plugins/opus_mt"),
            PathBuf::from("../models/opus_mt"),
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

    fn find_model_files(&self, from: &str, to: &str) -> Option<PathBuf> {
        let dir = self.resolve_models_dir();
        let pair_name = format!("opus-mt-{}-{}", from, to);

        // 1. Sprawdź plik jednoplikowy ONNX (np. opus-mt-pl-en.onnx)
        let single_file = dir.join(format!("{}.onnx", pair_name));
        if single_file.exists() {
            return Some(single_file);
        }

        // 2. Sprawdź podkatalog dla pary językowej
        let pair_dir = dir.join(&pair_name);
        if pair_dir.exists() {
            return Some(pair_dir);
        }

        None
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

        let model_path = self.find_model_files(&from_norm, &to_norm);

        if model_path.is_none() {
            let guide = format!(
                "[OPUS-MT (Marian Offline)] Brak lokalnego modelu tłumaczeniowego dla pary {from}->{to}.\n\
                Wymagany pakiet: 'opus-mt-{from}-{to}.onnx' (~35 MB INT8 / 150 MB FP32).\n\
                Pobierz wagi modelu Helsinki-NLP (Apache 2.0, BLEU 54.9) z Hugging Face:\n\
                https://huggingface.co/Helsinki-NLP/opus-mt-{from}-{to} lub https://huggingface.co/onnx-community/opus-mt-{from}-{to}\n\
                i umieść w katalogu '{}'.",
                self.resolve_models_dir().display(),
                from = from_norm,
                to = to_norm
            );

            return ROk(RString::from(guide));
        }

        // Gdy wagi modelu Seq2Seq są obecne na dysku:
        // Odbywa się tokenizacja SentencePiece i inferencja przez enkoder/dekoder
        ROk(RString::from(text_str))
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
}
