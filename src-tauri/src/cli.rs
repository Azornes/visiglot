//! Headless CLI flags for scripting, benchmarking, and single-instance control:
//! - `-f` / `--transcribe-file <WAV>` : transcribe an audio file locally and exit
//! - `--model <ID>`                   : override model ref for `--transcribe-file`
//! - `--device-index <N>`             : override compute device index for `--transcribe-file`
//! - `--list-devices`                 : list compute devices via isolated subprocess probe
//! - `--list-models`                  : list configured `transcribe.cpp` models
//! - `--repeat <N>`                   : run transcription N times and report `best_ms`
//! - `--json`                         : emit machine-readable JSON output
//! - `--toggle-transcription`         : routed to running instance (or queued on cold start)
//! - `--toggle-post-process`          : routed to running instance with LLM post-processing (or queued on cold start)
//! - `--cancel`                       : routed via single-instance plugin to cancel active dictation

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Instant;

use serde::Serialize;

use crate::commands::runtime_commands::collect_transcribe_model_search_dirs;
use crate::config::SettingsManager;
use crate::portable;
use crate::runtime_models::native_inventory::{
    list_transcribe_cpp_catalog_entries, resolve_gguf_download_spec,
};
use crate::speech::SpeechManager;
use crate::speech::audio_decode::decode_audio_bytes_to_mono_pcm;
use crate::speech::transcribe_ffi::find_silero_vad_model;
use crate::speech::transcribe_worker::{BatchTranscribeRequest, get_transcribe_supervisor};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RemoteCliCommand {
    Cancel,
    ToggleTranscription,
    TogglePostProcess,
}

#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct CliArgs {
    pub help: bool,
    pub cancel: bool,
    pub toggle_transcription: bool,
    pub toggle_post_process: bool,
    pub transcribe_file: Option<PathBuf>,
    pub model: Option<String>,
    pub device_index: Option<usize>,
    pub list_devices: bool,
    pub list_models: bool,
    pub repeat: usize,
    pub json: bool,
}

impl CliArgs {
    pub fn parse(raw: &[String]) -> Self {
        let mut out = Self {
            repeat: 1,
            ..Self::default()
        };
        let mut i = 1;
        while i < raw.len() {
            match raw[i].as_str() {
                "-h" | "--help" => out.help = true,
                "--cancel" => out.cancel = true,
                "--toggle-transcription" => out.toggle_transcription = true,
                "--toggle-post-process" => out.toggle_post_process = true,
                "--list-devices" => out.list_devices = true,
                "--list-models" => out.list_models = true,
                "--json" => out.json = true,
                "-f" | "--transcribe-file" => {
                    if let Some(val) = raw.get(i + 1) {
                        out.transcribe_file = Some(PathBuf::from(val));
                        i += 1;
                    }
                }
                "--model" => {
                    if let Some(val) = raw.get(i + 1) {
                        out.model = Some(val.clone());
                        i += 1;
                    }
                }
                "--device-index" => {
                    if let Some(val) = raw.get(i + 1).and_then(|s| s.parse::<usize>().ok()) {
                        out.device_index = Some(val);
                        i += 1;
                    }
                }
                "--repeat" => {
                    if let Some(val) = raw.get(i + 1).and_then(|s| s.parse::<usize>().ok()) {
                        out.repeat = val.max(1);
                        i += 1;
                    }
                }
                other => {
                    if let Some(val) = other.strip_prefix("--transcribe-file=") {
                        out.transcribe_file = Some(PathBuf::from(val));
                    } else if let Some(val) = other.strip_prefix("--model=") {
                        out.model = Some(val.to_string());
                    } else if let Some(val) = other
                        .strip_prefix("--device-index=")
                        .and_then(|s| s.parse::<usize>().ok())
                    {
                        out.device_index = Some(val);
                    } else if let Some(val) = other
                        .strip_prefix("--repeat=")
                        .and_then(|s| s.parse::<usize>().ok())
                    {
                        out.repeat = val.max(1);
                    }
                }
            }
            i += 1;
        }
        out
    }

    pub fn is_headless(&self) -> bool {
        self.help || self.list_devices || self.list_models || self.transcribe_file.is_some()
    }

    pub fn remote_control_command(&self) -> Option<RemoteCliCommand> {
        if self.cancel {
            Some(RemoteCliCommand::Cancel)
        } else if self.toggle_post_process {
            Some(RemoteCliCommand::TogglePostProcess)
        } else if self.toggle_transcription {
            Some(RemoteCliCommand::ToggleTranscription)
        } else {
            None
        }
    }
}

pub fn has_cancel_flag(raw: &[String]) -> bool {
    CliArgs::parse(raw).cancel
}

pub fn parse_remote_control_command(raw: &[String]) -> Option<RemoteCliCommand> {
    CliArgs::parse(raw).remote_control_command()
}

pub fn is_headless_request(raw: &[String]) -> bool {
    CliArgs::parse(raw).is_headless()
}

#[cfg(windows)]
fn attach_parent_console_if_needed() {
    use windows::Win32::System::Console::{ATTACH_PARENT_PROCESS, AttachConsole};
    unsafe {
        let _ = AttachConsole(ATTACH_PARENT_PROCESS);
    }
}

#[cfg(not(windows))]
fn attach_parent_console_if_needed() {}

fn default_app_data_dir() -> PathBuf {
    if let Some(portable_dir) = portable::data_dir() {
        return portable_dir.clone();
    }
    if let Some(cfg) = dirs::config_dir() {
        let candidate = cfg.join("com.azornes.visiglot");
        if candidate.is_dir() {
            return candidate;
        }
    }
    if let Some(data) = dirs::data_dir() {
        let candidate = data.join("com.azornes.visiglot");
        if candidate.is_dir() {
            return candidate;
        }
    }
    dirs::config_dir()
        .or_else(dirs::data_dir)
        .unwrap_or_else(std::env::temp_dir)
        .join("com.azornes.visiglot")
}

#[derive(Serialize)]
struct CliModelInfo {
    backend: String,
    id: String,
    filename: String,
    installed: bool,
    path: Option<String>,
}

#[derive(Serialize)]
struct CliTranscribeOutput {
    text: String,
    model: String,
    model_path: String,
    runs: usize,
    elapsed_ms: f64,
    best_ms: f64,
    device_index: Option<usize>,
}

fn print_help() {
    println!(
        "Visiglot CLI\n\
         Usage:\n\
           visiglot [OPTIONS]\n\n\
         Options:\n\
           -f, --transcribe-file <WAV>  Transcribe an audio file headlessly and exit\n\
               --model <ID>             Model ref for --transcribe-file (e.g. cohere-transcribe-2.0)\n\
               --device-index <N>       Select compute device index (see --list-devices)\n\
               --list-devices           List transcribe.cpp compute devices (isolated probe)\n\
               --list-models            List transcribe.cpp catalog models and install status\n\
               --repeat <N>             Repeat transcription N times and report best_ms\n\
               --json                   Emit machine-readable JSON output\n\
               --toggle-transcription   Toggle dictation on/off in the running instance (or on startup)\n\
               --toggle-post-process    Toggle dictation with LLM post-processing (or on startup)\n\
               --cancel                 Cancel active dictation in the running Visiglot instance\n\
           -h, --help                   Show this help message"
    );
}

fn run_list_models(settings_manager: &SettingsManager, json: bool) -> i32 {
    let search_dirs = collect_transcribe_model_search_dirs(settings_manager);
    let items: Vec<CliModelInfo> = list_transcribe_cpp_catalog_entries()
        .into_iter()
        .map(|(backend, id, filename)| {
            let found_path = resolve_gguf_download_spec(&backend, &id).and_then(|spec| {
                search_dirs.iter().find_map(|d| {
                    let p = d.join(&spec.target_dir_name).join(&spec.local_filename);
                    if p.is_file() {
                        return Some(p.to_string_lossy().to_string());
                    }
                    let direct = d.join(&spec.local_filename);
                    direct
                        .is_file()
                        .then(|| direct.to_string_lossy().to_string())
                })
            });
            CliModelInfo {
                backend,
                id,
                filename,
                installed: found_path.is_some(),
                path: found_path,
            }
        })
        .collect();

    if json {
        match serde_json::to_string_pretty(&items) {
            Ok(out) => println!("{out}"),
            Err(e) => {
                eprintln!("JSON error: {e}");
                return 1;
            }
        }
    } else {
        for item in &items {
            let status = if item.installed {
                "installed"
            } else {
                "missing"
            };
            println!("{:<20} {:<34} [{}]", item.backend, item.id, status);
        }
    }
    0
}

fn run_list_devices(settings_manager: &SettingsManager, json: bool) -> i32 {
    let speech = settings_manager.get().speech;
    let runtime_dir = SpeechManager::resolve_transcribe_runtime_dir(settings_manager);
    let cpu_only = speech.local_asr_device.eq_ignore_ascii_case("cpu");
    match get_transcribe_supervisor().list_devices(runtime_dir.as_deref(), cpu_only) {
        Ok(devices) => {
            if json {
                match serde_json::to_string_pretty(&devices) {
                    Ok(out) => println!("{out}"),
                    Err(e) => {
                        eprintln!("JSON error: {e}");
                        return 1;
                    }
                }
            } else {
                for dev in &devices {
                    println!(
                        "[{}] {} ({}, {} MB) - {}",
                        dev.index, dev.name, dev.kind, dev.memory_total_mb, dev.description
                    );
                }
            }
            0
        }
        Err(err) => {
            eprintln!("{err}");
            1
        }
    }
}

fn run_transcribe_file(args: &CliArgs, settings_manager: &Arc<SettingsManager>) -> i32 {
    let Some(audio_path) = args.transcribe_file.as_ref() else {
        return 1;
    };
    let audio_bytes = match std::fs::read(audio_path) {
        Ok(b) => b,
        Err(e) => {
            eprintln!("Failed to read '{}': {e}", audio_path.display());
            return 1;
        }
    };
    let ext = audio_path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("wav");
    let pcm = match decode_audio_bytes_to_mono_pcm(&audio_bytes, ext, 16_000) {
        Ok(p) => p,
        Err(e) => {
            eprintln!("Failed to decode '{}': {e}", audio_path.display());
            return 1;
        }
    };

    let speech = settings_manager.get().speech;
    let model_ref = args
        .model
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| {
            if !speech.runtime_model.trim().is_empty() {
                speech.runtime_model.trim().to_string()
            } else {
                speech.whisper_model_tier.clone()
            }
        });
    let canonical_provider = SpeechManager::canonical_provider_for_gguf_model(&model_ref);
    let Some(asr_backend) = SpeechManager::runtime_asr_backend(canonical_provider) else {
        eprintln!("Unsupported model backend for '{model_ref}'");
        return 1;
    };

    let (runtime_dir, model_path) = match SpeechManager::resolve_runtime_gguf_for_asr(
        settings_manager,
        asr_backend,
        &model_ref,
    ) {
        Ok(found) => found,
        Err(e) => {
            eprintln!("{e}");
            return 1;
        }
    };

    let silero_path = if speech.vad_backend.eq_ignore_ascii_case("earshot") {
        None
    } else {
        find_silero_vad_model(runtime_dir.as_deref())
    };
    let device_pref = if args.device_index.is_some() {
        "auto"
    } else {
        speech.local_asr_device.as_str()
    };
    let device_index = args.device_index.or(speech.local_asr_device_index);

    let supervisor = get_transcribe_supervisor();
    let mut last_text = String::new();
    let mut vocab_prompted = false;
    let mut total_ms = 0.0f64;
    let mut best_ms = f64::MAX;

    for _ in 0..args.repeat {
        let t0 = Instant::now();
        let res = match supervisor.transcribe_pcm_with_options(BatchTranscribeRequest {
            runtime_dir: runtime_dir.as_deref(),
            silero_path: silero_path.as_deref(),
            model_path: &model_path,
            pcm: &pcm,
            lang: &speech.language,
            device_pref,
            device_index,
            vocabulary: &speech.custom_words,
            preferred_languages: &speech.preferred_languages,
            prompt: &speech.whisper_initial_prompt,
            long_form_chunking: speech.long_form_chunking,
            translate_to_english: speech.translate_to_english,
        }) {
            Ok(r) => r,
            Err(e) => {
                eprintln!("{e}");
                return 1;
            }
        };
        let elapsed = t0.elapsed().as_secs_f64() * 1000.0;
        total_ms += elapsed;
        if elapsed < best_ms {
            best_ms = elapsed;
        }
        last_text = res.text;
        vocab_prompted = res.vocabulary_prompted;
    }

    let model_languages = supervisor.loaded_model_languages();
    let post_lang = if speech.translate_to_english && supervisor.loaded_model_supports_translate() {
        "en"
    } else {
        speech.language.as_str()
    };
    let final_text = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .ok()
        .map(|rt| {
            rt.block_on(SpeechManager::finalize_transcript_with_languages(
                settings_manager,
                &last_text,
                post_lang,
                vocab_prompted,
                &model_languages,
            ))
        })
        .unwrap_or(last_text);

    if args.json {
        let out = CliTranscribeOutput {
            text: final_text,
            model: model_ref,
            model_path: model_path.to_string_lossy().to_string(),
            runs: args.repeat,
            elapsed_ms: total_ms,
            best_ms,
            device_index,
        };
        match serde_json::to_string_pretty(&out) {
            Ok(s) => println!("{s}"),
            Err(e) => {
                eprintln!("JSON error: {e}");
                return 1;
            }
        }
    } else {
        println!("{final_text}");
    }
    0
}

pub fn run_headless_from_args(raw: &[String]) -> i32 {
    attach_parent_console_if_needed();
    let args = CliArgs::parse(raw);
    if args.help {
        print_help();
        return 0;
    }

    let settings_manager = Arc::new(SettingsManager::new(default_app_data_dir()));
    if args.list_models {
        return run_list_models(&settings_manager, args.json);
    }
    if args.list_devices {
        return run_list_devices(&settings_manager, args.json);
    }
    if args.transcribe_file.is_some() {
        return run_transcribe_file(&args, &settings_manager);
    }
    0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_all_supported_cli_flags() {
        let raw: Vec<String> = [
            "visiglot",
            "-f",
            "sample.wav",
            "--model",
            "cohere-transcribe-2.0",
            "--device-index=1",
            "--repeat",
            "3",
            "--json",
            "--cancel",
        ]
        .into_iter()
        .map(String::from)
        .collect();

        let args = CliArgs::parse(&raw);
        assert_eq!(args.transcribe_file, Some(PathBuf::from("sample.wav")));
        assert_eq!(args.model.as_deref(), Some("cohere-transcribe-2.0"));
        assert_eq!(args.device_index, Some(1));
        assert_eq!(args.repeat, 3);
        assert!(args.json);
        assert!(args.cancel);
        assert!(args.is_headless());
        assert!(has_cancel_flag(&raw));
    }

    #[test]
    fn repeat_defaults_to_one_and_clamps_zero() {
        let raw = vec![
            "visiglot".to_string(),
            "--repeat".to_string(),
            "0".to_string(),
        ];
        assert_eq!(CliArgs::parse(&raw).repeat, 1);
        assert!(!CliArgs::parse(&raw).is_headless());
    }

    #[test]
    fn parses_remote_toggle_flags_with_expected_precedence() {
        let toggle: Vec<String> = ["visiglot", "--toggle-transcription"]
            .into_iter()
            .map(String::from)
            .collect();
        let parsed = CliArgs::parse(&toggle);
        assert!(parsed.toggle_transcription);
        assert!(!parsed.toggle_post_process);
        assert!(!parsed.is_headless());
        assert_eq!(
            parse_remote_control_command(&toggle),
            Some(RemoteCliCommand::ToggleTranscription)
        );

        let pp: Vec<String> = [
            "visiglot",
            "--toggle-transcription",
            "--toggle-post-process",
        ]
        .into_iter()
        .map(String::from)
        .collect();
        assert_eq!(
            parse_remote_control_command(&pp),
            Some(RemoteCliCommand::TogglePostProcess)
        );

        let cancel: Vec<String> = [
            "visiglot",
            "--toggle-transcription",
            "--toggle-post-process",
            "--cancel",
        ]
        .into_iter()
        .map(String::from)
        .collect();
        assert_eq!(
            parse_remote_control_command(&cancel),
            Some(RemoteCliCommand::Cancel)
        );
    }
}
