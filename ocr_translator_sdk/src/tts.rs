use crate::{TempFileGuard, apply_no_window_flag, unique_temp_file_path};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

/// Locates `piper.exe` inside `models_dir`, standard subdirectories, optional local app data, or `PATH`.
pub fn find_piper_exe(models_dir: &Path, local_data_dir: Option<&Path>) -> Option<PathBuf> {
    let mut candidates = vec![
        models_dir.join("piper.exe"),
        models_dir.join("piper").join("piper.exe"),
        models_dir.join("bin").join("piper.exe"),
        PathBuf::from("models/piper/piper.exe"),
        PathBuf::from("models/piper/piper/piper.exe"),
        PathBuf::from("plugins_bin/piper/piper.exe"),
        PathBuf::from("plugins_bin/piper.exe"),
    ];

    if let Some(local_data) = local_data_dir {
        let visiglot_piper = local_data.join("visiglot").join("models").join("piper");
        candidates.push(visiglot_piper.join("piper.exe"));
        candidates.push(visiglot_piper.join("piper").join("piper.exe"));
    }

    for candidate in &candidates {
        if candidate.is_file() {
            return Some(candidate.clone());
        }
    }

    crate::ocr_detection::find_exe_in_path("piper.exe")
}

/// Resolves the canonical Piper models directory from user override, relative project locations, or local app data.
pub fn resolve_piper_models_dir(configured_dir: &str, local_data_dir: Option<&Path>) -> PathBuf {
    let spec = crate::PluginModelDirSpec {
        configured_dir,
        model_subdir: "piper",
        rel_candidates: &[
            "models/piper",
            "src-tauri/models/piper",
            "models/tts/piper",
            "plugins/piper",
            "../models/piper",
            "../../models/piper",
            "../../../models/piper",
        ],
        ..Default::default()
    };
    crate::resolve_plugin_models_dir(&spec, local_data_dir)
}

/// Returns `(onnx_path, json_path)` inside `models_dir` for the given Piper `voice`.
pub fn resolve_piper_voice_files(models_dir: &Path, voice: &str) -> (PathBuf, PathBuf) {
    (
        models_dir.join(format!("{voice}.onnx")),
        models_dir.join(format!("{voice}.onnx.json")),
    )
}

/// Outcome of attempting Piper CLI synthesis from configured/standard directories.
pub enum PiperCliSynthesisOutcome {
    Synthesized(Vec<u8>),
    MissingVoiceModel {
        models_dir: PathBuf,
    },
    MissingPiperExe {
        models_dir: PathBuf,
    },
    Failed {
        models_dir: PathBuf,
        error: std::io::Error,
    },
}

/// Resolves the Piper voice files and executable and runs CLI synthesis when available.
pub fn run_piper_cli_synthesis(
    text: &str,
    voice: &str,
    configured_dir: &str,
    local_data_dir: Option<&Path>,
) -> PiperCliSynthesisOutcome {
    let models_dir = resolve_piper_models_dir(configured_dir, local_data_dir);
    let (onnx_path, json_path) = resolve_piper_voice_files(&models_dir, voice);
    if !onnx_path.is_file() {
        return PiperCliSynthesisOutcome::MissingVoiceModel { models_dir };
    }
    let Some(piper_exe) = find_piper_exe(&models_dir, local_data_dir) else {
        return PiperCliSynthesisOutcome::MissingPiperExe { models_dir };
    };
    match synthesize_piper_cli_to_wav_bytes(&piper_exe, &onnx_path, &json_path, text) {
        Ok(wav) => PiperCliSynthesisOutcome::Synthesized(wav),
        Err(error) => PiperCliSynthesisOutcome::Failed { models_dir, error },
    }
}

/// Runs `piper.exe` CLI with an isolated temporary WAV file and returns the generated WAV bytes.
pub fn synthesize_piper_cli_to_wav_bytes(
    piper_exe: &Path,
    onnx_path: &Path,
    json_path: &Path,
    text: &str,
) -> Result<Vec<u8>, std::io::Error> {
    use std::io::Write;

    let onnx_str = onnx_path.to_str().ok_or_else(|| {
        std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "Invalid non-UTF8 Piper ONNX model path",
        )
    })?;
    let json_str = json_path.to_str().ok_or_else(|| {
        std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "Invalid non-UTF8 Piper JSON config path",
        )
    })?;

    let temp_wav = unique_temp_file_path("visiglot_piper", "wav");
    let _temp_guard = TempFileGuard(temp_wav.clone());
    let temp_wav_str = temp_wav.to_str().ok_or_else(|| {
        std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "Invalid non-UTF8 temporary WAV path",
        )
    })?;

    let mut cmd = std::process::Command::new(piper_exe);
    cmd.args(["-m", onnx_str, "-c", json_str, "-f", temp_wav_str]);
    apply_no_window_flag(&mut cmd);

    cmd.stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::piped());

    let mut child = cmd.spawn()?;
    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(text.as_bytes());
    }

    let output = child.wait_with_output()?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(std::io::Error::other(format!(
            "Piper CLI exited with status {}: {}",
            output.status,
            stderr.trim()
        )));
    }
    if !temp_wav.is_file() {
        return Err(std::io::Error::new(
            std::io::ErrorKind::NotFound,
            "Piper CLI succeeded without producing a WAV file",
        ));
    }

    std::fs::read(&temp_wav)
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct TtsAudioResponse {
    pub format: String,
    pub sample_rate: u32,
    pub channels: u16,
    pub audio_base64: String,
    #[serde(default)]
    pub message: Option<String>,
}

impl TtsAudioResponse {
    pub fn guidance(sample_rate: u32, message: impl Into<String>) -> Self {
        Self {
            format: "wav".to_string(),
            sample_rate,
            channels: 1,
            audio_base64: String::new(),
            message: Some(message.into()),
        }
    }

    pub fn guidance_json(sample_rate: u32, message: impl Into<String>) -> String {
        serde_json::to_string(&Self::guidance(sample_rate, message)).unwrap_or_default()
    }

    #[cfg(feature = "tts_wav_response")]
    pub fn from_wav_bytes(wav_bytes: &[u8], sample_rate: u32) -> Self {
        use base64::{Engine as _, engine::general_purpose::STANDARD};
        Self {
            format: "wav".to_string(),
            sample_rate,
            channels: 1,
            audio_base64: STANDARD.encode(wav_bytes),
            message: None,
        }
    }

    #[cfg(feature = "tts_wav_response")]
    pub fn from_wav_bytes_json(wav_bytes: &[u8], sample_rate: u32) -> String {
        serde_json::to_string(&Self::from_wav_bytes(wav_bytes, sample_rate)).unwrap_or_default()
    }
}

/// Tworzy standardowy 44-bajtowy nagłówek WAV RIFF + próbki 16-bit PCM mono.
pub fn create_wav_pcm16_mono(pcm_samples: &[i16], sample_rate: u32) -> Vec<u8> {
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
    wav.extend_from_slice(&16u32.to_le_bytes()); // subchunk1 size (16 for PCM)
    wav.extend_from_slice(&1u16.to_le_bytes()); // audio format (1 = PCM)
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

/// Buduje ujednolicony payload JSON zgodny z OpenAI Audio Speech API (MP3).
pub fn build_openai_tts_payload(
    model: &str,
    text: &str,
    voice: &str,
    speed: f32,
) -> serde_json::Value {
    serde_json::json!({
        "model": model,
        "input": text,
        "voice": voice,
        "response_format": "mp3",
        "speed": speed.clamp(0.25, 4.0),
    })
}

#[cfg(feature = "tts_client")]
pub struct OpenAiTtsRequest<'a> {
    pub endpoint: &'a str,
    pub api_key: Option<&'a str>,
    pub model: &'a str,
    pub text: &'a str,
    pub voice: &'a str,
    pub speed: f32,
    pub provider_label: &'a str,
}

#[cfg(feature = "tts_client")]
pub fn execute_openai_tts(
    client: &reqwest::blocking::Client,
    req: OpenAiTtsRequest<'_>,
) -> Result<TtsAudioResponse, std::io::Error> {
    use base64::{Engine, engine::general_purpose::STANDARD};

    let trimmed_text = req.text.trim();
    if trimmed_text.is_empty() {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "Tekst do syntezy jest pusty",
        ));
    }

    let payload = build_openai_tts_payload(req.model, trimmed_text, req.voice, req.speed);
    let mut http_req = client
        .post(req.endpoint)
        .header("Content-Type", "application/json");

    if let Some(key) = req.api_key.map(str::trim).filter(|k| !k.is_empty()) {
        http_req = http_req.header("Authorization", format!("Bearer {}", key));
    }

    let response = http_req.json(&payload).send().map_err(|e| {
        std::io::Error::new(
            std::io::ErrorKind::ConnectionRefused,
            format!(
                "Błąd połączenia z {} ({}): {}",
                req.provider_label, req.endpoint, e
            ),
        )
    })?;

    let status = response.status();
    if !status.is_success() {
        let err_body = response.text().unwrap_or_default();
        return Err(std::io::Error::other(format!(
            "{} zwróciło błąd (HTTP {}): {}",
            req.provider_label, status, err_body
        )));
    }

    let bytes = response.bytes().map_err(|e| {
        std::io::Error::new(
            std::io::ErrorKind::BrokenPipe,
            format!(
                "Błąd odczytu strumienia audio z {}: {}",
                req.provider_label, e
            ),
        )
    })?;

    Ok(TtsAudioResponse {
        format: "mp3".to_string(),
        sample_rate: 24000,
        channels: 1,
        audio_base64: STANDARD.encode(&bytes),
        message: None,
    })
}

#[cfg(feature = "tts_client")]
use crate::TtsEngine;
#[cfg(feature = "tts_client")]
use abi_stable::std_types::{RBoxError, ROk, RResult, RStr, RString};
#[cfg(feature = "tts_client")]
use std::time::Duration;

fn default_tts_model() -> String {
    "tts-1".to_string()
}

fn default_tts_voice() -> String {
    "alloy".to_string()
}

fn default_custom_tts_model() -> String {
    "kokoro".to_string()
}

fn default_tts_speed() -> f32 {
    1.0
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum HttpTtsProviderKind {
    OpenAi,
    Custom,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct HttpTtsEngineConfig {
    #[serde(default)]
    pub openai_api_key: String,
    #[serde(default = "default_tts_model")]
    pub openai_model: String,
    #[serde(default = "default_tts_voice")]
    pub openai_voice: String,
    #[serde(default)]
    pub custom_endpoint: String,
    #[serde(default = "default_custom_tts_model")]
    pub custom_model: String,
    #[serde(default = "default_tts_speed")]
    pub speed: f32,
}

impl Default for HttpTtsEngineConfig {
    fn default() -> Self {
        Self {
            openai_api_key: String::new(),
            openai_model: default_tts_model(),
            openai_voice: default_tts_voice(),
            custom_endpoint: String::new(),
            custom_model: default_custom_tts_model(),
            speed: default_tts_speed(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ResolvedHttpTtsParams {
    pub endpoint: String,
    pub api_key: Option<String>,
    pub model: String,
    pub voice: String,
    pub provider_label: &'static str,
}

/// Resolves endpoint, API key, model, voice, and display label consistently across plugins and host fallback.
pub fn resolve_http_tts_params(
    kind: HttpTtsProviderKind,
    config: &HttpTtsEngineConfig,
    voice_override: &str,
) -> Result<ResolvedHttpTtsParams, std::io::Error> {
    let trimmed_override = voice_override.trim();
    let has_voice_override = !trimmed_override.is_empty() && trimmed_override != "default";

    match kind {
        HttpTtsProviderKind::OpenAi => {
            let key = config.openai_api_key.trim();
            if key.is_empty() {
                return Err(std::io::Error::new(
                    std::io::ErrorKind::NotFound,
                    "Brak klucza API dla OpenAI TTS w konfiguracji",
                ));
            }

            let voice_val = if has_voice_override {
                trimmed_override
            } else if !config.openai_voice.trim().is_empty() {
                config.openai_voice.trim()
            } else {
                "alloy"
            };

            let model_val = if !config.openai_model.trim().is_empty() {
                config.openai_model.trim()
            } else {
                "tts-1"
            };

            Ok(ResolvedHttpTtsParams {
                endpoint: "https://api.openai.com/v1/audio/speech".to_string(),
                api_key: Some(key.to_string()),
                model: model_val.to_string(),
                voice: voice_val.to_string(),
                provider_label: "OpenAI TTS",
            })
        }
        HttpTtsProviderKind::Custom => {
            let endpoint = if !config.custom_endpoint.trim().is_empty() {
                config.custom_endpoint.trim()
            } else {
                "http://localhost:8880/v1/audio/speech"
            };

            let voice_val = if has_voice_override {
                trimmed_override
            } else {
                "alloy"
            };

            let model_val = if !config.custom_model.trim().is_empty() {
                config.custom_model.trim()
            } else {
                "kokoro"
            };

            let api_key = Some(config.openai_api_key.trim())
                .filter(|k| !k.is_empty())
                .map(str::to_string);

            Ok(ResolvedHttpTtsParams {
                endpoint: endpoint.to_string(),
                api_key,
                model: model_val.to_string(),
                voice: voice_val.to_string(),
                provider_label: "Serwer TTS",
            })
        }
    }
}

#[cfg(feature = "tts_client")]
pub struct GenericHttpTtsEngine {
    client: reqwest::blocking::Client,
    config: HttpTtsEngineConfig,
    kind: HttpTtsProviderKind,
}

#[cfg(feature = "tts_client")]
impl Default for GenericHttpTtsEngine {
    fn default() -> Self {
        Self::new(HttpTtsProviderKind::OpenAi)
    }
}

#[cfg(feature = "tts_client")]
impl GenericHttpTtsEngine {
    pub fn new(kind: HttpTtsProviderKind) -> Self {
        let client = reqwest::blocking::Client::builder()
            .timeout(Duration::from_secs(30))
            .build()
            .unwrap_or_else(|_| reqwest::blocking::Client::new());

        Self {
            client,
            config: HttpTtsEngineConfig::default(),
            kind,
        }
    }

    pub fn openai() -> Self {
        Self::new(HttpTtsProviderKind::OpenAi)
    }

    pub fn custom() -> Self {
        Self::new(HttpTtsProviderKind::Custom)
    }

    pub fn config(&self) -> &HttpTtsEngineConfig {
        &self.config
    }

    pub fn kind(&self) -> HttpTtsProviderKind {
        self.kind
    }
}

#[cfg(feature = "tts_client")]
impl TtsEngine for GenericHttpTtsEngine {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        crate::init_json_config(&mut self.config, config_json)
    }

    fn synthesize(
        &self,
        text: RStr<'_>,
        _lang: RStr<'_>,
        voice: RStr<'_>,
    ) -> RResult<RString, RBoxError> {
        let trimmed_text = text.as_str().trim();
        if trimmed_text.is_empty() {
            return RResult::RErr(RBoxError::new(std::io::Error::new(
                std::io::ErrorKind::InvalidInput,
                "Tekst do syntezy jest pusty",
            )));
        }

        let params = match resolve_http_tts_params(self.kind, &self.config, voice.as_str()) {
            Ok(p) => p,
            Err(e) => return RResult::RErr(RBoxError::new(e)),
        };

        let resp = match execute_openai_tts(
            &self.client,
            OpenAiTtsRequest {
                endpoint: &params.endpoint,
                api_key: params.api_key.as_deref(),
                model: &params.model,
                text: trimmed_text,
                voice: &params.voice,
                speed: self.config.speed,
                provider_label: params.provider_label,
            },
        ) {
            Ok(r) => r,
            Err(e) => return RResult::RErr(RBoxError::new(e)),
        };

        let json = serde_json::to_string(&resp).unwrap_or_default();
        ROk(RString::from(json))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_create_wav_pcm16_mono_header() {
        let samples = [0i16, 1000, -1000];
        let wav = create_wav_pcm16_mono(&samples, 22050);
        assert_eq!(wav.len(), 44 + samples.len() * 2);
        assert_eq!(&wav[0..4], b"RIFF");
        assert_eq!(&wav[8..12], b"WAVE");
        assert_eq!(&wav[12..16], b"fmt ");
        assert_eq!(&wav[36..40], b"data");
        assert_eq!(u32::from_le_bytes(wav[24..28].try_into().unwrap()), 22050);
    }

    #[test]
    fn test_build_openai_tts_payload_clamps_speed() {
        let low = build_openai_tts_payload("tts-1", "hi", "alloy", 0.01);
        assert_eq!(low["speed"], 0.25);
        let high = build_openai_tts_payload("tts-1", "hi", "alloy", 10.0);
        assert_eq!(high["speed"], 4.0);
        assert_eq!(high["response_format"], "mp3");
    }

    #[cfg(feature = "tts_client")]
    #[test]
    fn test_generic_http_tts_engine_validation() {
        let mut openai_engine = GenericHttpTtsEngine::openai();
        assert_eq!(openai_engine.kind(), HttpTtsProviderKind::OpenAi);
        // Empty text error
        let empty_err =
            openai_engine.synthesize(RStr::from("   "), RStr::from("en"), RStr::from("alloy"));
        assert!(empty_err.is_err());
        assert!(
            empty_err
                .unwrap_err()
                .to_string()
                .contains("Tekst do syntezy jest pusty")
        );

        // Missing API key error
        let no_key_err = openai_engine.synthesize(
            RStr::from("Hello world"),
            RStr::from("en"),
            RStr::from("alloy"),
        );
        assert!(no_key_err.is_err());
        assert!(
            no_key_err
                .unwrap_err()
                .to_string()
                .contains("Brak klucza API dla OpenAI TTS w konfiguracji")
        );

        let cfg = r#"{"openai_api_key":"sk-tts-test","openai_model":"tts-1-hd","openai_voice":"echo","speed":1.2}"#;
        assert!(openai_engine.init(RStr::from(cfg)).is_ok());
        assert_eq!(openai_engine.config().openai_api_key, "sk-tts-test");
        assert_eq!(openai_engine.config().openai_model, "tts-1-hd");
        assert_eq!(openai_engine.config().openai_voice, "echo");
        assert_eq!(openai_engine.config().speed, 1.2);

        let mut custom_engine = GenericHttpTtsEngine::custom();
        assert_eq!(custom_engine.kind(), HttpTtsProviderKind::Custom);
        let custom_cfg = r#"{"custom_endpoint":"http://localhost:9000/v1/audio/speech","custom_model":"my-kokoro"}"#;
        assert!(custom_engine.init(RStr::from(custom_cfg)).is_ok());
        assert_eq!(
            custom_engine.config().custom_endpoint,
            "http://localhost:9000/v1/audio/speech"
        );
        assert_eq!(custom_engine.config().custom_model, "my-kokoro");

        let custom_defaults = resolve_http_tts_params(
            HttpTtsProviderKind::Custom,
            &HttpTtsEngineConfig::default(),
            "",
        )
        .unwrap();
        assert_eq!(
            custom_defaults.endpoint,
            "http://localhost:8880/v1/audio/speech"
        );
        assert_eq!(custom_defaults.model, "kokoro");
        assert_eq!(custom_defaults.voice, "alloy");
    }

    #[test]
    fn test_unique_piper_temp_wav_path_never_collides() {
        let p1 = unique_temp_file_path("visiglot_piper", "wav");
        let p2 = unique_temp_file_path("visiglot_piper", "wav");
        assert_ne!(p1, p2);
        assert_eq!(p1.extension().and_then(|s| s.to_str()), Some("wav"));
    }

    #[test]
    fn test_find_piper_exe_checks_models_and_local_data() {
        let root = unique_temp_file_path("visiglot_sdk_piper_find", "dir");
        let models_dir = root.join("models");
        let local_data = root.join("local_data");
        let local_piper = local_data.join("visiglot").join("models").join("piper");
        std::fs::create_dir_all(models_dir.join("bin")).unwrap();
        std::fs::create_dir_all(&local_piper).unwrap();

        let local_exe = local_piper.join("piper.exe");
        std::fs::write(&local_exe, b"MZ").unwrap();
        assert_eq!(
            find_piper_exe(&models_dir, Some(&local_data)).as_deref(),
            Some(local_exe.as_path())
        );

        let bin_exe = models_dir.join("bin").join("piper.exe");
        std::fs::write(&bin_exe, b"MZ").unwrap();
        assert_eq!(
            find_piper_exe(&models_dir, Some(&local_data)).as_deref(),
            Some(bin_exe.as_path())
        );

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn test_synthesize_piper_cli_to_wav_bytes_errors_on_missing_exe() {
        let res = synthesize_piper_cli_to_wav_bytes(
            Path::new("nonexistent_piper_binary_12345.exe"),
            Path::new("voice.onnx"),
            Path::new("voice.onnx.json"),
            "hello",
        );
        assert!(res.is_err());
    }

    #[test]
    fn test_tts_audio_response_guidance_json() {
        let json = TtsAudioResponse::guidance_json(22050, "Brak modelu");
        let parsed: TtsAudioResponse = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed.format, "wav");
        assert_eq!(parsed.sample_rate, 22050);
        assert_eq!(parsed.channels, 1);
        assert!(parsed.audio_base64.is_empty());
        assert_eq!(parsed.message.as_deref(), Some("Brak modelu"));
    }

    #[cfg(feature = "tts_wav_response")]
    #[test]
    fn test_tts_audio_response_from_wav_bytes_json() {
        let wav = create_wav_pcm16_mono(&[0, 100], 24000);
        let json = TtsAudioResponse::from_wav_bytes_json(&wav, 24000);
        let parsed: TtsAudioResponse = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed.format, "wav");
        assert_eq!(parsed.sample_rate, 24000);
        assert!(!parsed.audio_base64.is_empty());
        assert!(parsed.message.is_none());
    }
}
