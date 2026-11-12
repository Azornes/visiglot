use abi_stable::{
    export_root_module,
    prefix_type::PrefixTypeTrait,
    sabi_extern_fn,
    sabi_trait::TD_Opaque,
    std_types::{RBoxError, ROk, ROption, RResult, RStr, RString},
};
use base64::Engine;
use ocr_translator_sdk::*;
use serde::Deserialize;
use std::path::PathBuf;

#[derive(Default, Deserialize, Clone)]
#[allow(dead_code)]
struct PiperConfig {
    #[serde(default = "default_voice")]
    voice: String, // np. "pl_PL-gosia-medium", "pl_PL-darkman-medium", "en_US-lessac-medium"
    #[serde(default, alias = "models_dir", alias = "models_path", alias = "model_dir")]
    piper_models_dir: String,
    #[serde(default, alias = "piper_device", alias = "execution_device")]
    device: String,
    #[serde(default = "default_speed")]
    speed: f32, // 1.0 = normalna prędkość
}

fn default_voice() -> String {
    "pl_PL-gosia-medium".to_string()
}

fn default_speed() -> f32 {
    1.0
}

pub struct PiperTtsPlugin {
    config: PiperConfig,
}

impl Default for PiperTtsPlugin {
    fn default() -> Self {
        Self::new()
    }
}

impl PiperTtsPlugin {
    pub fn new() -> Self {
        Self {
            config: PiperConfig {
                voice: default_voice(),
                piper_models_dir: String::new(),
                device: String::new(),
                speed: 1.0,
            },
        }
    }

    fn resolve_models_dir(&self) -> PathBuf {
        if !self.config.piper_models_dir.trim().is_empty() {
            let p = PathBuf::from(self.config.piper_models_dir.trim());
            if p.exists() {
                return p;
            }
        }

        let candidates = [
            PathBuf::from("models/piper"),
            PathBuf::from("src-tauri/models/piper"),
            PathBuf::from("models/tts/piper"),
            PathBuf::from("plugins/piper"),
            PathBuf::from("../models/piper"),
            PathBuf::from("../../models/piper"),
            PathBuf::from("../../../models/piper"),
        ];

        for c in &candidates {
            if c.exists() {
                return c.clone();
            }
        }

        if let Some(local_data) = dirs::data_local_dir() {
            let p = local_data.join("visiglot").join("models").join("piper");
            if p.exists() {
                return p;
            }
        }

        PathBuf::from("models/piper")
    }

    fn find_voice_files(&self, voice_name: &str) -> (PathBuf, PathBuf) {
        let dir = self.resolve_models_dir();
        let onnx_path = dir.join(format!("{}.onnx", voice_name));
        let json_path = dir.join(format!("{}.onnx.json", voice_name));
        (onnx_path, json_path)
    }
}

impl TtsEngine for PiperTtsPlugin {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        if !config_json.is_empty() {
            if let Ok(cfg) = serde_json::from_str::<PiperConfig>(config_json.as_str()) {
                self.config = cfg;
            }
        }
        ROk(())
    }

    fn synthesize(
        &self,
        text: RStr<'_>,
        lang: RStr<'_>,
        voice: RStr<'_>,
    ) -> RResult<RString, RBoxError> {
        let text_str = text.as_str().trim();
        if text_str.is_empty() {
            return RResult::RErr(RBoxError::new(std::io::Error::new(
                std::io::ErrorKind::InvalidInput,
                "Tekst do syntezy jest pusty",
            )));
        }

        let voice_to_use = if !voice.as_str().trim().is_empty() {
            voice.as_str().trim().to_string()
        } else if !self.config.voice.trim().is_empty() {
            self.config.voice.clone()
        } else if !lang.as_str().trim().is_empty() && lang.as_str().starts_with("en") {
            "en_US-lessac-medium".to_string()
        } else {
            "pl_PL-gosia-medium".to_string()
        };

        let (onnx_path, json_path) = self.find_voice_files(&voice_to_use);

        if !onnx_path.exists() {
            let guide = format!(
                "[Piper TTS] Głos '{}' nie został odnaleziony w katalogu '{}'.\n\
                Wymagane pliki: '{}.onnx' (63 MB) oraz '{}.onnx.json'.\n\
                Pobierz oficjalny model VITS z Ustawień aplikacji (1 kliknięcie) lub z Hugging Face:\n\
                https://huggingface.co/rhasspy/piper-voices",
                voice_to_use,
                self.resolve_models_dir().display(),
                voice_to_use,
                voice_to_use
            );

            let resp = TtsAudioResponse {
                format: "wav".to_string(),
                sample_rate: 22050,
                channels: 1,
                audio_base64: String::new(),
                message: Some(guide),
            };

            let json = serde_json::to_string(&resp).unwrap_or_default();
            return ROk(RString::from(json));
        }

        // Sprawdź czy dostępny jest plik wykonywalny piper.exe
        let models_dir = self.resolve_models_dir();
        let mut piper_exe_candidates = vec![
            models_dir.join("piper.exe"),
            models_dir.join("piper").join("piper.exe"),
            models_dir.join("bin").join("piper.exe"),
            PathBuf::from("models/piper/piper.exe"),
            PathBuf::from("models/piper/piper/piper.exe"),
            PathBuf::from("plugins_bin/piper/piper.exe"),
            PathBuf::from("plugins_bin/piper.exe"),
        ];
        if let Some(local_data) = dirs::data_local_dir() {
            let visiglot_piper = local_data.join("visiglot").join("models").join("piper");
            piper_exe_candidates.push(visiglot_piper.join("piper.exe"));
            piper_exe_candidates.push(visiglot_piper.join("piper").join("piper.exe"));
        }

        let found_piper_exe = piper_exe_candidates.iter().find(|p| p.is_file()).cloned();

        if let Some(piper_exe) = found_piper_exe {
            let temp_wav = std::env::temp_dir().join(format!("visiglot_piper_{}.wav", std::process::id()));
            let mut cmd = std::process::Command::new(&piper_exe);
            cmd.args(&[
                "-m",
                onnx_path.to_str().unwrap_or_default(),
                "-c",
                json_path.to_str().unwrap_or_default(),
                "-f",
                temp_wav.to_str().unwrap_or_default(),
            ]);

            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
            }

            cmd.stdin(std::process::Stdio::piped())
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::piped());

            if let Ok(mut child) = cmd.spawn() {
                if let Some(mut stdin) = child.stdin.take() {
                    use std::io::Write;
                    let _ = stdin.write_all(text_str.as_bytes());
                }

                if let Ok(output) = child.wait_with_output() {
                    if output.status.success() && temp_wav.is_file() {
                        if let Ok(wav_bytes) = std::fs::read(&temp_wav) {
                            let _ = std::fs::remove_file(&temp_wav);
                            let b64 = base64::engine::general_purpose::STANDARD.encode(&wav_bytes);
                            let resp = TtsAudioResponse {
                                format: "wav".to_string(),
                                sample_rate: 22050,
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
        }

        let guide = format!(
            "[Piper TTS] Model głosu '{}' jest dostępny, ale nie odnaleziono silnika 'piper.exe' w katalogu '{}'.\n\
            Pobierz model w Ustawieniach aplikacji (aplikacja pobierze i rozpakuje piper_windows_amd64.zip automatycznie) lub umieść plik 'piper.exe' w folderze 'models/piper/'.",
            voice_to_use,
            models_dir.display()
        );

        let resp = TtsAudioResponse {
            format: "wav".to_string(),
            sample_rate: 22050,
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
    RStr::from("piper_tts")
}

#[sabi_extern_fn]
pub fn create_tts() -> ROption<TtsEngineBox> {
    ROption::RSome(TtsEngineBox::from_value(
        PiperTtsPlugin::new(),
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
    fn test_create_wav_buffer_valid_riff_header() {
        let samples = vec![0i16, 1000, -1000, 500, -500];
        let wav = create_wav_pcm16_mono(&samples, 22050);

        // Nagłówek WAV to dokładnie 44 bajty
        assert_eq!(wav.len(), 44 + samples.len() * 2);
        assert_eq!(&wav[0..4], b"RIFF");
        assert_eq!(&wav[8..12], b"WAVE");
        assert_eq!(&wav[12..16], b"fmt ");
        assert_eq!(&wav[36..40], b"data");
    }

    #[test]
    fn test_piper_plugin_init() {
        let mut plugin = PiperTtsPlugin::new();
        let cfg = r#"{"voice":"pl_PL-darkman-medium","speed":1.2}"#;
        assert!(plugin.init(RStr::from(cfg)).is_ok());
        assert_eq!(plugin.config.voice, "pl_PL-darkman-medium");
        assert_eq!(plugin.config.speed, 1.2);
    }

    #[test]
    fn test_piper_synthesis_if_model_present() {
        let plugin = PiperTtsPlugin::new();
        let models_dir = plugin.resolve_models_dir();
        if !models_dir.join("pl_PL-gosia-medium.onnx").exists() {
            return;
        }

        let res = plugin.synthesize(RStr::from("Test syntezy mowy"), RStr::from("pl"), RStr::from("pl_PL-gosia-medium"));
        assert!(res.is_ok(), "Piper synthesize failed: {:?}", res.err());
        let json_str = res.unwrap().to_string();
        let resp: TtsAudioResponse = serde_json::from_str(&json_str).unwrap();
        assert!(!resp.audio_base64.is_empty(), "Audio base64 should not be empty, message: {:?}", resp.message);
        assert_eq!(resp.format, "wav");
    }

    #[test]
    fn test_piper_empty_text_error() {
        let plugin = PiperTtsPlugin::new();
        let res = plugin.synthesize(RStr::from("   "), RStr::from("pl"), RStr::from(""));
        assert!(res.is_err());
    }
}
