use abi_stable::{
    export_root_module,
    prefix_type::PrefixTypeTrait,
    sabi_extern_fn,
    sabi_trait::TD_Opaque,
    std_types::{RBoxError, ROk, ROption, RResult, RStr, RString},
};
use base64::Engine;
use ocr_translator_sdk::*;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Default, Deserialize, Clone)]
#[allow(dead_code)]
struct PocketTtsConfig {
    #[serde(default = "default_tier", alias = "tier")]
    model_tier: String, // "18.2m", "7.8m", "6.9m", "3.8m", "1.9m"
    #[serde(default, alias = "models_dir", alias = "models_path", alias = "model_dir")]
    pocket_models_dir: String,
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

#[derive(Serialize, Deserialize, Debug)]
pub struct PocketTtsResponse {
    pub format: String,
    pub sample_rate: u32,
    pub channels: u16,
    pub audio_base64: String,
    #[serde(default)]
    pub message: Option<String>,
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
                sample_rate: default_sample_rate(),
            },
        }
    }

    fn resolve_models_dir(&self) -> PathBuf {
        if !self.config.pocket_models_dir.trim().is_empty() {
            let p = PathBuf::from(self.config.pocket_models_dir.trim());
            if p.exists() {
                return p;
            }
        }

        let candidates = [
            PathBuf::from("models/pocket_tts"),
            PathBuf::from("src-tauri/models/pocket_tts"),
            PathBuf::from("models/pocket"),
            PathBuf::from("plugins/pocket_tts"),
            PathBuf::from("../models/pocket_tts"),
            PathBuf::from("../../models/pocket_tts"),
            PathBuf::from("../../../models/pocket_tts"),
        ];

        for c in &candidates {
            if c.exists() {
                return c.clone();
            }
        }

        if let Some(local_data) = dirs::data_local_dir() {
            let p = local_data.join("visiglot").join("models").join("pocket_tts");
            if p.exists() {
                return p;
            }
        }

        PathBuf::from("models/pocket_tts")
    }

    fn get_model_filename(&self) -> String {
        match self.config.model_tier.to_lowercase().as_str() {
            "1.9m" => "pocket_1.9m.safetensors".to_string(),
            "3.8m" => "pocket_3.8m.safetensors".to_string(),
            "6.9m" => "pocket_6.9m.safetensors".to_string(),
            "7.8m" => "pocket_7.8m.safetensors".to_string(),
            _ => "pocket_18.2m.safetensors".to_string(),
        }
    }

    /// Generuje poprawny nagłówek RIFF WAVE dla wyjścia audio PCM 16-bit
    pub fn create_wav_buffer(pcm_samples: &[i16], sample_rate: u32) -> Vec<u8> {
        let channels: u16 = 1;
        let bits_per_sample: u16 = 16;
        let byte_rate = sample_rate * channels as u32 * (bits_per_sample as u32 / 8);
        let block_align = channels * (bits_per_sample / 8);
        let data_size = (pcm_samples.len() * 2) as u32;
        let chunk_size = 36 + data_size;

        let mut wav = Vec::with_capacity(44 + data_size as usize);
        wav.extend_from_slice(b"RIFF");
        wav.extend_from_slice(&chunk_size.to_le_bytes());
        wav.extend_from_slice(b"WAVE");
        wav.extend_from_slice(b"fmt ");
        wav.extend_from_slice(&16u32.to_le_bytes());
        wav.extend_from_slice(&1u16.to_le_bytes());
        wav.extend_from_slice(&channels.to_le_bytes());
        wav.extend_from_slice(&sample_rate.to_le_bytes());
        wav.extend_from_slice(&byte_rate.to_le_bytes());
        wav.extend_from_slice(&block_align.to_le_bytes());
        wav.extend_from_slice(&bits_per_sample.to_le_bytes());
        wav.extend_from_slice(b"data");
        wav.extend_from_slice(&data_size.to_le_bytes());

        for &sample in pcm_samples {
            wav.extend_from_slice(&sample.to_le_bytes());
        }

        wav
    }
}

impl TtsEngine for PocketTtsPlugin {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        if !config_json.is_empty() {
            if let Ok(cfg) = serde_json::from_str::<PocketTtsConfig>(config_json.as_str()) {
                self.config = cfg;
            }
        }
        ROk(())
    }

    fn synthesize(
        &self,
        text: RStr<'_>,
        _lang: RStr<'_>,
        _voice: RStr<'_>,
    ) -> RResult<RString, RBoxError> {
        let text_str = text.as_str().trim();
        if text_str.is_empty() {
            return RResult::RErr(RBoxError::new(std::io::Error::new(
                std::io::ErrorKind::InvalidInput,
                "Tekst do syntezy jest pusty",
            )));
        }

        let dir = self.resolve_models_dir();
        let filename = self.get_model_filename();
        let model_path = dir.join(&filename);

        if !model_path.exists() {
            let guide = format!(
                "[Pocket TTS {}] Model nie został odnaleziony w katalogu '{}'.\n\
                Wymagany plik: '{}'.\n\
                Pobierz wagi modelu Kyutai Labs (MIT) z oficjalnego repozytorium:\n\
                https://github.com/kyutai-labs/pocket-tts",
                self.config.model_tier.to_uppercase(),
                dir.display(),
                filename
            );

            let resp = PocketTtsResponse {
                format: "wav".to_string(),
                sample_rate: self.config.sample_rate,
                channels: 1,
                audio_base64: String::new(),
                message: Some(guide),
            };

            let json = serde_json::to_string(&resp).unwrap_or_default();
            return ROk(RString::from(json));
        }

        // Próba uruchomienia syntezy przez narzędzie CLI pocket-tts (jeśli zainstalowane w systemie lub venv)
        let temp_wav = std::env::temp_dir().join(format!("visiglot_pocket_{}.wav", std::process::id()));
        let mut cmd = std::process::Command::new("pocket-tts");
        cmd.args(&[
            "generate",
            "--model",
            model_path.to_str().unwrap_or_default(),
            "--text",
            text_str,
            "--output",
            temp_wav.to_str().unwrap_or_default(),
        ]);

        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
        }

        if let Ok(mut child) = cmd.spawn() {
            if let Ok(output) = child.wait() {
                if output.success() && temp_wav.is_file() {
                    if let Ok(wav_bytes) = std::fs::read(&temp_wav) {
                        let _ = std::fs::remove_file(&temp_wav);
                        let b64 = base64::engine::general_purpose::STANDARD.encode(&wav_bytes);
                        let resp = PocketTtsResponse {
                            format: "wav".to_string(),
                            sample_rate: self.config.sample_rate,
                            channels: 1,
                            audio_base64: b64,
                            message: None,
                        };
                        let json = serde_json::to_string(&resp).unwrap_or_default();
                        return ROk(RString::from(json));
                    }
                }
            }
        }
        let _ = std::fs::remove_file(&temp_wav);

        let guide = format!(
            "[Pocket TTS] Wagi modelu '{}' są obecne na dysku.\n\
            Do uruchomienia inferencji Kyutai Pocket TTS wymagane jest środowisko CLI: zainstaluj 'pip install pocket-tts' w systemie lub wybierz rekomendowany w pełni offline silnik 'Piper TTS' w Ustawieniach.",
            filename
        );

        let resp = PocketTtsResponse {
            format: "wav".to_string(),
            sample_rate: self.config.sample_rate,
            channels: 1,
            audio_base64: String::new(),
            message: Some(guide),
        };

        let json = serde_json::to_string(&resp).unwrap_or_default();
        ROk(RString::from(json))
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
    fn test_pocket_tts_tier_filenames() {
        let mut plugin = PocketTtsPlugin::new();
        assert_eq!(plugin.get_model_filename(), "pocket_18.2m.safetensors");

        plugin.config.model_tier = "6.9m".to_string();
        assert_eq!(plugin.get_model_filename(), "pocket_6.9m.safetensors");

        plugin.config.model_tier = "1.9m".to_string();
        assert_eq!(plugin.get_model_filename(), "pocket_1.9m.safetensors");
    }

    #[test]
    fn test_create_wav_buffer_at_24khz() {
        let samples = vec![100i16, 200, 300, 400];
        let wav = PocketTtsPlugin::create_wav_buffer(&samples, 24000);
        assert_eq!(wav.len(), 44 + samples.len() * 2);
        assert_eq!(&wav[0..4], b"RIFF");
        assert_eq!(&wav[8..12], b"WAVE");
    }
}
