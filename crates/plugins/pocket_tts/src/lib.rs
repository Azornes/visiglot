use abi_stable::std_types::{RBoxError, ROk, RResult, RStr, RString};
use ocr_translator_sdk::*;
use serde::Deserialize;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

const POCKET_TTS_EXE_NAME: &str = "pocket-tts.exe";

const KNOWN_LANGUAGE_KEYS: &[&str] = &[
    "english",
    "english_2026-01",
    "english_2026-04",
    "english_2026-09",
    "english_2026-09_2",
    "english_2026-10",
    "english_2026-10_wer_rl",
    "english_drifting_26-09",
    "english_18m_2026-10",
    "english_18m_refl_2026-10",
    "english_7m_2026-10",
    "english_7m_refl_2026-10",
    "english_2m_2026-10",
    "english_2m_refl_2026-10",
    "french",
    "french_24l",
    "german",
    "german_24l",
    "portuguese",
    "portuguese_24l",
    "italian",
    "italian_24l",
    "spanish",
    "spanish_24l",
    "dutch",
    "dutch_24l",
];

#[derive(Default, Deserialize, Clone)]
#[allow(dead_code)]
struct PocketTtsConfig {
    #[serde(default = "default_tier", alias = "tier")]
    model_tier: String,
    #[serde(
        default,
        alias = "models_dir",
        alias = "models_path",
        alias = "model_dir"
    )]
    pocket_models_dir: String,
    #[serde(default)]
    voice: String,
    #[serde(default, alias = "pocket_device", alias = "execution_device")]
    device: String,
    #[serde(default = "default_sample_rate")]
    sample_rate: u32,
    #[serde(default)]
    quantize: bool,
}

fn default_tier() -> String {
    "18.2m".to_string()
}

fn default_sample_rate() -> u32 {
    24000
}

fn find_pocket_tts_exe_in_dir(dir: &Path) -> Option<PathBuf> {
    for rel in [
        dir.join(POCKET_TTS_EXE_NAME),
        dir.join("bin").join(POCKET_TTS_EXE_NAME),
    ] {
        if rel.is_file() {
            return Some(rel);
        }
    }
    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                let nested = p.join(POCKET_TTS_EXE_NAME);
                if nested.is_file() {
                    return Some(nested);
                }
            }
        }
    }
    None
}

fn find_pocket_tts_exe(models_dir: &Path, local_data_dir: Option<&Path>) -> Option<PathBuf> {
    if let Some(found) = find_pocket_tts_exe_in_dir(models_dir) {
        return Some(found);
    }

    for rel in [
        Path::new("models/pocket_tts"),
        Path::new("src-tauri/models/pocket_tts"),
        Path::new("models/tts/pocket_tts"),
        Path::new("plugins_bin/pocket_tts"),
    ] {
        if let Some(found) = find_pocket_tts_exe_in_dir(rel) {
            return Some(found);
        }
    }

    if let Some(local_data) = local_data_dir {
        let appdata_dir = local_data
            .join("visiglot")
            .join("models")
            .join("pocket_tts");
        if let Some(found) = find_pocket_tts_exe_in_dir(&appdata_dir) {
            return Some(found);
        }
    }

    ocr_translator_sdk::ocr_detection::find_exe_in_path(POCKET_TTS_EXE_NAME)
}

fn map_iso_to_pocket_language(lang: &str) -> Option<&'static str> {
    let norm = lang.trim().to_ascii_lowercase();
    let prefix = norm.split(['-', '_']).next().unwrap_or("");
    match prefix {
        "en" | "english" => Some("english"),
        "fr" | "french" => Some("french"),
        "de" | "german" => Some("german"),
        "pt" | "portuguese" => Some("portuguese"),
        "it" | "italian" => Some("italian"),
        "es" | "spanish" => Some("spanish"),
        "nl" | "dutch" => Some("dutch"),
        _ => None,
    }
}

fn resolve_pocket_language(tier: &str, lang: &str) -> String {
    let clean_tier = tier.trim().to_ascii_lowercase();
    if let Some(&known) = KNOWN_LANGUAGE_KEYS.iter().find(|&&k| k == clean_tier) {
        return known.to_string();
    }

    if let Some(mapped_lang) = map_iso_to_pocket_language(lang)
        && mapped_lang != "english"
        && matches!(
            clean_tier.as_str(),
            "" | "default" | "18.2m" | "18m" | "100m"
        )
    {
        return mapped_lang.to_string();
    }

    match clean_tier.as_str() {
        "18.2m" | "18m" => "english_18m_2026-10".to_string(),
        "7m" => "english_7m_2026-10".to_string(),
        "2m" => "english_2m_2026-10".to_string(),
        _ => map_iso_to_pocket_language(lang)
            .unwrap_or("english")
            .to_string(),
    }
}

fn resolve_pocket_voice(dir: &Path, voice_arg: &str) -> Option<String> {
    let trimmed = voice_arg.trim();
    if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("default") {
        return None;
    }

    let direct = PathBuf::from(trimmed);
    if direct.is_file() {
        return Some(direct.to_string_lossy().to_string());
    }

    let safe_name = trimmed.strip_suffix(".safetensors").unwrap_or(trimmed);
    let local_candidates = [
        dir.join("embeddings")
            .join(format!("{safe_name}.safetensors")),
        dir.join(format!("{safe_name}.safetensors")),
        dir.join("voices").join(format!("{safe_name}.safetensors")),
        dir.join(format!("{trimmed}.wav")),
        dir.join("voices").join(format!("{trimmed}.wav")),
    ];
    for cand in &local_candidates {
        if cand.is_file() {
            return Some(cand.to_string_lossy().to_string());
        }
    }

    Some(trimmed.to_string())
}

fn build_cli_args(
    output_wav: &Path,
    language: &str,
    voice: Option<&str>,
    quantize: bool,
) -> Vec<String> {
    let mut args = vec![
        "generate".to_string(),
        "--quiet".to_string(),
        "--text".to_string(),
        "-".to_string(),
        "--language".to_string(),
        language.to_string(),
        "--output-path".to_string(),
        output_wav.to_string_lossy().to_string(),
    ];
    if let Some(v) = voice {
        args.push("--voice".to_string());
        args.push(v.to_string());
    }
    if quantize {
        args.push("--quantize".to_string());
    }
    args
}

fn read_wav_sample_rate(wav_bytes: &[u8], fallback: u32) -> u32 {
    if wav_bytes.len() >= 28 && &wav_bytes[0..4] == b"RIFF" && &wav_bytes[8..12] == b"WAVE" {
        let sr = u32::from_le_bytes([wav_bytes[24], wav_bytes[25], wav_bytes[26], wav_bytes[27]]);
        if sr >= 8000 {
            return sr;
        }
    }
    fallback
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
                quantize: false,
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
            usize::from(find_pocket_tts_exe_in_dir(dir).is_some())
        })
    }

    fn synthesize_cli(
        &self,
        text_str: &str,
        lang_str: &str,
        voice_arg: &str,
    ) -> Result<TtsAudioResponse, String> {
        let dir = self.resolve_models_dir();
        let local_data = dirs::data_local_dir();
        let Some(exe_path) = find_pocket_tts_exe(&dir, local_data.as_deref()) else {
            let guide = format!(
                "[Pocket TTS] Nie znaleziono oficjalnego pliku binarnego '{}' w katalogu '{}'.\n\
                Kliknij „Pobierz model” w ustawieniach wtyczki Pocket TTS, aby automatycznie pobrać oficjalny runtime kyutai-labs/pocket-tts (bez Pythona).",
                POCKET_TTS_EXE_NAME,
                dir.display()
            );
            return Ok(TtsAudioResponse::guidance(self.config.sample_rate, guide));
        };

        let language = resolve_pocket_language(&self.config.model_tier, lang_str);
        let voice = resolve_pocket_voice(&dir, voice_arg);

        let temp_wav = unique_temp_file_path("visiglot_pocket_tts", "wav");
        let _temp_guard = TempFileGuard(temp_wav.clone());

        let args = build_cli_args(&temp_wav, &language, voice.as_deref(), self.config.quantize);
        let mut cmd = Command::new(&exe_path);
        cmd.args(&args)
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::piped());
        apply_no_window_flag(&mut cmd);

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Nie udało się uruchomić '{}': {}", exe_path.display(), e))?;

        if let Some(mut stdin) = child.stdin.take() {
            stdin.write_all(text_str.as_bytes()).map_err(|e| {
                format!("Nie udało się przekazać tekstu do Pocket TTS (stdin): {e}")
            })?;
        }

        let output = child
            .wait_with_output()
            .map_err(|e| format!("Błąd oczekiwania na proces Pocket TTS: {e}"))?;

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(format!(
                "Pocket TTS CLI zakończył się błędem ({}): {}",
                output.status,
                stderr.trim()
            ));
        }

        let wav_bytes = std::fs::read(&temp_wav).map_err(|e| {
            format!(
                "Nie udało się odczytać wygenerowanego pliku WAV '{}': {e}",
                temp_wav.display()
            )
        })?;
        let sample_rate = read_wav_sample_rate(&wav_bytes, self.config.sample_rate);
        Ok(TtsAudioResponse::from_wav_bytes(&wav_bytes, sample_rate))
    }
}

impl TtsEngine for PocketTtsPlugin {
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

        let effective_voice = if !voice.as_str().trim().is_empty() {
            voice.as_str()
        } else {
            self.config.voice.as_str()
        };

        match self.synthesize_cli(text_str, lang.as_str(), effective_voice) {
            Ok(resp) => {
                let json = serde_json::to_string(&resp).unwrap_or_default();
                ROk(RString::from(json))
            }
            Err(err) => RResult::RErr(sdk_err(err)),
        }
    }
}

export_visiglot_plugin!(name: "pocket_tts", tts: PocketTtsPlugin::new());

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_missing_binary_returns_official_guide_without_python() {
        let mut plugin = PocketTtsPlugin::new();
        plugin.config.pocket_models_dir = std::env::temp_dir()
            .join("visiglot_nonexistent_pocket_test")
            .to_string_lossy()
            .to_string();
        let resp = plugin
            .synthesize_cli("Hello world", "en", "alba")
            .expect("returns Ok guide");
        assert!(resp.audio_base64.is_empty());
        let msg = resp.message.expect("diagnostic message present");
        assert!(!msg.contains("pip install"));
        assert!(msg.contains("kyutai-labs/pocket-tts"));
        assert!(msg.contains(POCKET_TTS_EXE_NAME));
    }

    #[test]
    fn test_resolve_models_dir_prefers_dir_with_exe() {
        let tmp = std::env::temp_dir().join(format!("visiglot_pocket_dir_{}", std::process::id()));
        let nested = tmp.join("pocket-tts-3.3.0-x86_64-pc-windows-msvc");
        std::fs::create_dir_all(&nested).unwrap();
        std::fs::write(nested.join(POCKET_TTS_EXE_NAME), b"MZ").unwrap();

        let mut plugin = PocketTtsPlugin::new();
        plugin.config.pocket_models_dir = tmp.to_string_lossy().to_string();
        assert_eq!(plugin.resolve_models_dir(), tmp);
        assert!(find_pocket_tts_exe_in_dir(&tmp).is_some());

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn test_resolve_pocket_language_mapping() {
        assert_eq!(
            resolve_pocket_language("18.2m", "en"),
            "english_18m_2026-10"
        );
        assert_eq!(resolve_pocket_language("18.2m", "de"), "german");
        assert_eq!(resolve_pocket_language("100m", "fr-FR"), "french");
        assert_eq!(resolve_pocket_language("7m", "en"), "english_7m_2026-10");
        assert_eq!(resolve_pocket_language("2m", "en"), "english_2m_2026-10");
        assert_eq!(resolve_pocket_language("spanish_24l", "en"), "spanish_24l");
        assert_eq!(resolve_pocket_language("100m", "pl"), "english");
    }

    #[test]
    fn test_resolve_pocket_voice_local_and_builtin() {
        let tmp =
            std::env::temp_dir().join(format!("visiglot_pocket_voice_{}", std::process::id()));
        let emb = tmp.join("embeddings");
        std::fs::create_dir_all(&emb).unwrap();
        let local_voice = emb.join("alba.safetensors");
        std::fs::write(&local_voice, b"prompt").unwrap();

        assert_eq!(resolve_pocket_voice(&tmp, ""), None);
        assert_eq!(resolve_pocket_voice(&tmp, "default"), None);
        assert_eq!(
            resolve_pocket_voice(&tmp, "alba"),
            Some(local_voice.to_string_lossy().to_string())
        );
        assert_eq!(
            resolve_pocket_voice(&tmp, "estelle"),
            Some("estelle".to_string())
        );

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn test_build_cli_args_uses_stdin_and_optional_flags() {
        let args = build_cli_args(Path::new("out.wav"), "german", Some("juergen"), true);
        assert_eq!(
            args,
            vec![
                "generate",
                "--quiet",
                "--text",
                "-",
                "--language",
                "german",
                "--output-path",
                "out.wav",
                "--voice",
                "juergen",
                "--quantize",
            ]
        );
    }
}
