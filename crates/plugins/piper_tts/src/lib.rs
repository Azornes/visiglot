use abi_stable::std_types::{RBoxError, ROk, RResult, RStr, RString};
use ocr_translator_sdk::*;
use serde::Deserialize;
#[cfg(test)]
use std::path::PathBuf;

#[derive(Default, Deserialize, Clone)]
#[allow(dead_code)]
struct PiperConfig {
    #[serde(default = "default_voice")]
    voice: String, // np. "pl_PL-gosia-medium", "pl_PL-darkman-medium", "en_US-lessac-medium"
    #[serde(
        default,
        alias = "models_dir",
        alias = "models_path",
        alias = "model_dir"
    )]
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

    #[cfg(test)]
    fn resolve_models_dir(&self) -> PathBuf {
        let local_data = dirs::data_local_dir();
        resolve_piper_models_dir(&self.config.piper_models_dir, local_data.as_deref())
    }
}

impl TtsEngine for PiperTtsPlugin {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        init_json_config(&mut self.config, config_json)
    }

    fn synthesize(
        &self,
        text: RStr<'_>,
        lang: RStr<'_>,
        voice: RStr<'_>,
    ) -> RResult<RString, RBoxError> {
        let text_str = text.as_str().trim();
        if text_str.is_empty() {
            return RResult::RErr(sdk_io_err(
                std::io::ErrorKind::InvalidInput,
                "Tekst do syntezy jest pusty",
            ));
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

        let local_data = dirs::data_local_dir();
        match run_piper_cli_synthesis(
            text_str,
            &voice_to_use,
            &self.config.piper_models_dir,
            local_data.as_deref(),
        ) {
            PiperCliSynthesisOutcome::Synthesized(wav_bytes) => ROk(RString::from(
                TtsAudioResponse::from_wav_bytes_json(&wav_bytes, 22050),
            )),
            PiperCliSynthesisOutcome::MissingVoiceModel { models_dir } => {
                let guide = format!(
                    "[Piper TTS] Głos '{}' nie został odnaleziony w katalogu '{}'.\n\
                    Wymagane pliki: '{}.onnx' (63 MB) oraz '{}.onnx.json'.\n\
                    Pobierz oficjalny model VITS z Ustawień aplikacji (1 kliknięcie) lub z Hugging Face:\n\
                    https://huggingface.co/rhasspy/piper-voices",
                    voice_to_use,
                    models_dir.display(),
                    voice_to_use,
                    voice_to_use
                );
                ROk(RString::from(TtsAudioResponse::guidance_json(22050, guide)))
            }
            PiperCliSynthesisOutcome::MissingPiperExe { models_dir }
            | PiperCliSynthesisOutcome::Failed { models_dir, .. } => {
                let guide = format!(
                    "[Piper TTS] Model głosu '{}' jest dostępny, ale nie odnaleziono silnika 'piper.exe' w katalogu '{}'.\n\
                    Pobierz model w Ustawieniach aplikacji (aplikacja pobierze i rozpakuje piper_windows_amd64.zip automatycznie) lub umieść plik 'piper.exe' w folderze 'models/piper/'.",
                    voice_to_use,
                    models_dir.display()
                );
                ROk(RString::from(TtsAudioResponse::guidance_json(22050, guide)))
            }
        }
    }
}

export_visiglot_plugin!(name: "piper_tts", tts: PiperTtsPlugin::new());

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

        let res = plugin.synthesize(
            RStr::from("Test syntezy mowy"),
            RStr::from("pl"),
            RStr::from("pl_PL-gosia-medium"),
        );
        assert!(res.is_ok(), "Piper synthesize failed: {:?}", res.err());
        let json_str = res.unwrap().to_string();
        let resp: TtsAudioResponse = serde_json::from_str(&json_str).unwrap();
        assert!(
            !resp.audio_base64.is_empty(),
            "Audio base64 should not be empty, message: {:?}",
            resp.message
        );
        assert_eq!(resp.format, "wav");
    }

    #[test]
    fn test_piper_empty_text_error() {
        let plugin = PiperTtsPlugin::new();
        let res = plugin.synthesize(RStr::from("   "), RStr::from("pl"), RStr::from(""));
        assert!(res.is_err());
    }

    #[test]
    fn test_piper_missing_model_returns_guidance_message() {
        let tmp_dir =
            std::env::temp_dir().join(format!("visiglot_piper_plugin_miss_{}", std::process::id()));
        let _ = std::fs::create_dir_all(&tmp_dir);
        let mut plugin = PiperTtsPlugin::new();
        let cfg = serde_json::json!({
            "piper_models_dir": tmp_dir.to_string_lossy(),
            "voice": "missing_voice_xyz"
        })
        .to_string();
        plugin.init(RStr::from(cfg.as_str())).unwrap();

        let res = plugin
            .synthesize(
                RStr::from("Hello"),
                RStr::from("en"),
                RStr::from("missing_voice_xyz"),
            )
            .expect("missing model should return JSON guidance");
        let parsed: TtsAudioResponse = serde_json::from_str(res.as_str()).unwrap();
        assert!(parsed.audio_base64.is_empty());
        assert!(
            parsed
                .message
                .as_deref()
                .unwrap_or_default()
                .contains("[Piper TTS]")
        );

        let _ = std::fs::remove_dir_all(&tmp_dir);
    }

    #[test]
    fn test_resolve_models_dir_prefers_configured_dir() {
        let tmp = std::env::temp_dir().join(format!("visiglot_piper_dir_{}", std::process::id()));
        std::fs::create_dir_all(&tmp).unwrap();
        let mut plugin = PiperTtsPlugin::new();
        plugin.config.piper_models_dir = tmp.to_string_lossy().to_string();
        assert_eq!(plugin.resolve_models_dir(), tmp);
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn test_piper_missing_exe_returns_guidance_when_voice_exists() {
        let tmp_dir =
            std::env::temp_dir().join(format!("visiglot_piper_no_exe_{}", std::process::id()));
        let _ = std::fs::create_dir_all(&tmp_dir);
        std::fs::write(tmp_dir.join("custom_voice.onnx"), b"dummy-onnx").unwrap();
        std::fs::write(tmp_dir.join("custom_voice.onnx.json"), b"{}").unwrap();

        let mut plugin = PiperTtsPlugin::new();
        let cfg = serde_json::json!({
            "piper_models_dir": tmp_dir.to_string_lossy(),
            "voice": "custom_voice"
        })
        .to_string();
        plugin.init(RStr::from(cfg.as_str())).unwrap();

        let res = plugin
            .synthesize(
                RStr::from("Hello"),
                RStr::from("en"),
                RStr::from("custom_voice"),
            )
            .expect("missing piper.exe should return guidance JSON");
        let parsed: TtsAudioResponse = serde_json::from_str(res.as_str()).unwrap();
        assert!(parsed.audio_base64.is_empty());
        assert!(
            parsed
                .message
                .as_deref()
                .unwrap_or_default()
                .contains("piper.exe")
        );

        let _ = std::fs::remove_dir_all(&tmp_dir);
    }
}
