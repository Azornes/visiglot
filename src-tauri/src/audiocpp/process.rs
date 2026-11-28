use std::{
    fs,
    net::TcpListener,
    path::{Path, PathBuf},
    process::{Child, Stdio},
    time::{Duration, Instant},
};

use serde::Serialize;
use serde_json::json;

use crate::runtime_utils::{background_command, background_path_command};

pub fn find_audiocpp_binary_with_app_data(app_data_dir: Option<&Path>) -> Result<PathBuf, String> {
    for env_key in ["VISIGLOT_AUDIOCPP", "SUBTITLES_TO_DUBBING_AUDIOCPP"] {
        if let Ok(env_path) = std::env::var(env_key) {
            let path = PathBuf::from(env_path);
            if path.is_file() {
                return Ok(path);
            }
            let candidate = path.join("audiocpp_server.exe");
            if candidate.is_file() {
                return Ok(candidate);
            }
        }
    }

    let mut candidates = Vec::new();
    if let Some(dir) = app_data_dir {
        candidates.push(dir.join("bin/audio-cpp/audiocpp_server.exe"));
    }
    candidates.push(PathBuf::from("bin/audio-cpp/audiocpp_server.exe"));
    candidates.push(PathBuf::from("../bin/audio-cpp/audiocpp_server.exe"));

    for candidate in &candidates {
        if candidate.is_file() {
            if let Ok(canonical) = fs::canonicalize(candidate) {
                return Ok(canonical);
            }
            return Ok(candidate.clone());
        }
    }

    if let Ok(current_exe) = std::env::current_exe() {
        if let Some(parent) = current_exe.parent() {
            let candidate = parent.join("bin/audio-cpp/audiocpp_server.exe");
            if candidate.is_file() {
                return Ok(candidate);
            }
            let candidate2 = parent.join("audiocpp_server.exe");
            if candidate2.is_file() {
                return Ok(candidate2);
            }
        }
    }

    Err(
        "audiocpp_server executable not found. Run scripts\\setup-audiocpp.bat or click Setup in Model Center."
            .to_string(),
    )
}

pub fn is_audiocpp_installed(app_data_dir: Option<&Path>) -> bool {
    find_audiocpp_binary_with_app_data(app_data_dir).is_ok()
}

pub fn find_free_port() -> Result<u16, String> {
    let listener = TcpListener::bind("127.0.0.1:0")
        .map_err(|e| format!("Failed to find free port for audio.cpp: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("Failed to get local port: {e}"))?
        .port();
    drop(listener);
    Ok(port)
}

pub struct ActiveAudioCppProcess {
    pub child: Child,
    pub port: u16,
    pub config_path: PathBuf,
}

impl Drop for ActiveAudioCppProcess {
    fn drop(&mut self) {
        log::info!("Terminating audio.cpp server on port {}", self.port);
        let _ = self.child.kill();
        let _ = self.child.wait();
        let _ = fs::remove_file(&self.config_path);
    }
}

/// Resolve a writable models directory, preferring user-configured `custom_models_dir`
/// or `app_data_dir/models` so packaged Windows installs under Program Files never fail.
pub fn resolve_writable_models_dir(
    app_data_dir: Option<&Path>,
    custom_models_dir: Option<&Path>,
    project_root: &Path,
) -> PathBuf {
    if let Some(custom) = custom_models_dir.filter(|p| !p.as_os_str().is_empty()) {
        return custom.to_path_buf();
    }
    if let Some(dir) = app_data_dir {
        return dir.join("models");
    }
    project_root.join("models")
}

pub fn collect_models_search_dirs(
    app_data_dir: Option<&Path>,
    custom_models_dir: Option<&Path>,
    extra_models_dirs: &[PathBuf],
    project_root: &Path,
) -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    let mut push_unique = |candidate: PathBuf| {
        if candidate.as_os_str().is_empty() {
            return;
        }
        let resolved = if candidate.is_dir() {
            fs::canonicalize(&candidate).unwrap_or(candidate)
        } else {
            candidate
        };
        if !dirs.iter().any(|existing| existing == &resolved) {
            dirs.push(resolved);
        }
    };

    if let Some(custom) = custom_models_dir.filter(|p| !p.as_os_str().is_empty() && p.is_dir()) {
        push_unique(custom.to_path_buf());
    }
    for env_key in ["VISIGLOT_MODELS_DIR", "SUBTITLES_TO_DUBBING_MODELS"] {
        if let Ok(env_models) = std::env::var(env_key) {
            let path = PathBuf::from(env_models);
            if path.is_dir() {
                push_unique(path);
            }
        }
    }
    for extra in extra_models_dirs {
        if extra.as_os_str().is_empty() {
            continue;
        }
        if extra.is_dir() {
            push_unique(extra.clone());
            let nested = extra.join("models");
            if nested.is_dir() {
                push_unique(nested);
            }
        }
    }
    if let Some(dir) = app_data_dir {
        let app_models = dir.join("models");
        if app_models.is_dir() {
            push_unique(app_models);
        }
    }
    for candidate in [
        project_root.join("models"),
        project_root.join("../models"),
        project_root.join("../../models"),
    ] {
        if candidate.is_dir() {
            push_unique(candidate);
        }
    }
    if let Ok(proj_root) = crate::python_backend::find_project_root() {
        let candidate = proj_root.join("models");
        if candidate.is_dir() {
            push_unique(candidate);
        }
    }
    if dirs.is_empty() {
        dirs.push(resolve_writable_models_dir(
            app_data_dir,
            custom_models_dir,
            project_root,
        ));
    }
    dirs
}

pub fn find_models_dir_with_context(
    app_data_dir: Option<&Path>,
    custom_models_dir: Option<&Path>,
    project_root: &Path,
) -> PathBuf {
    collect_models_search_dirs(app_data_dir, custom_models_dir, &[], project_root)
        .into_iter()
        .next()
        .unwrap_or_else(|| resolve_writable_models_dir(app_data_dir, custom_models_dir, project_root))
}

pub fn find_models_dir(project_root: &Path) -> PathBuf {
    find_models_dir_with_context(None, None, project_root)
}

pub fn format_config_path(path: &Path) -> String {
    let lossy = path.to_string_lossy();
    let s = lossy.strip_prefix(r"\\?\").unwrap_or(&lossy);
    s.replace('\\', "/")
}

#[cfg(test)]
pub fn build_server_config(port: u16, backend: &str, project_root: &Path) -> serde_json::Value {
    build_server_config_with_options(port, backend, project_root, None)
}

fn find_first_gguf(dir: &Path) -> Option<PathBuf> {
    if !dir.is_dir() {
        return None;
    }
    let entries = fs::read_dir(dir).ok()?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|ext| ext.to_str()) == Some("gguf") {
            return Some(path);
        }
    }
    None
}

fn resolve_local_audiocpp_tts_path(backend_id: &str, models_dir: &Path) -> Option<PathBuf> {
    match backend_id {
        "dots-tts" => {
            let dir = models_dir.join("dots.tts-mf");
            if dir.exists() {
                return Some(dir);
            }
            find_first_gguf(&models_dir.join("DotTTS-SOAR-GGUF"))
                .or_else(|| find_first_gguf(&models_dir.join("DotTTS-MeanFlow-GGUF")))
        }
        "fish-speech" => {
            let dir = models_dir.join("fishaudio-s2-pro");
            if dir.exists() {
                return Some(dir);
            }
            find_first_gguf(&models_dir.join("Fish-Audio-S2-Pro-GGUF"))
        }
        "voxcpm" => {
            let dir = models_dir.join("VoxCPM2");
            if dir.exists() {
                return Some(dir);
            }
            find_first_gguf(&models_dir.join("VoxCPM2-GGUF"))
        }
        "audiocpp" | "drama-3" => find_first_gguf(&models_dir.join("Drama-3-GGUF")),
        _ => None,
    }
}

pub fn has_local_tts_model_in_dirs(
    backend_id: &str,
    model_ref: &str,
    search_dirs: &[PathBuf],
) -> bool {
    if matches!(
        backend_id,
        "audiocpp" | "drama-3" | "fish_drama3" | "fishaudio/drama-3"
    ) {
        return true;
    }
    let trimmed = model_ref.trim();
    if !trimmed.is_empty() {
        let candidate = Path::new(trimmed);
        if candidate.extension().and_then(|ext| ext.to_str()) == Some("gguf") && candidate.is_file()
        {
            return true;
        }
    }
    search_dirs
        .iter()
        .any(|dir| resolve_local_audiocpp_tts_path(backend_id, dir).is_some())
}

pub fn has_local_tts_model(
    backend_id: &str,
    model_ref: &str,
    models_dir: &Path,
) -> bool {
    has_local_tts_model_in_dirs(backend_id, model_ref, &[models_dir.to_path_buf()])
}

pub fn has_local_asr_model_in_dirs(backend_id: &str, search_dirs: &[PathBuf]) -> bool {
    match backend_id {
        "qwen3-asr" | "qwen3-forced-aligner" => true,
        "crisperwhisper" => search_dirs.iter().any(|models_dir| {
            models_dir.join("CrisperWhisper").is_dir()
                || find_first_gguf(&models_dir.join("CrisperWhisper-GGUF")).is_some()
                || find_first_gguf(&models_dir.join("CrisperWhisper2.0-GGUF")).is_some()
        }),
        _ => false,
    }
}

pub fn has_local_asr_model(backend_id: &str, models_dir: &Path) -> bool {
    has_local_asr_model_in_dirs(backend_id, &[models_dir.to_path_buf()])
}

pub fn list_whisper_cpp_bin_models_in_dirs(search_dirs: &[PathBuf]) -> Vec<String> {
    let mut files: Vec<String> = Vec::new();
    for models_dir in search_dirs {
        if !models_dir.is_dir() {
            continue;
        }
        for entry in fs::read_dir(models_dir).ok().into_iter().flatten().flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                let lower = name.to_ascii_lowercase();
                if lower.starts_with("ggml-") && lower.ends_with(".bin") {
                    let s = name.to_string();
                    if !files.contains(&s) {
                        files.push(s);
                    }
                }
            }
        }
    }
    files.sort();
    files
}

pub fn list_whisper_cpp_bin_models(models_dir: &Path) -> Vec<String> {
    list_whisper_cpp_bin_models_in_dirs(&[models_dir.to_path_buf()])
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioCppGgufEntry {
    pub file_name: String,
    pub path: String,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioCppAsrEntry {
    pub model_id: String,
    pub display_name: String,
    pub local_ready: bool,
    pub resolved_path: String,
}

fn find_first_existing_subdir(search_dirs: &[PathBuf], subdir: &str) -> Option<PathBuf> {
    search_dirs
        .iter()
        .map(|dir| dir.join(subdir))
        .find(|candidate| candidate.exists())
}

pub fn inspect_audiocpp_asr_models_in_dirs(search_dirs: &[PathBuf]) -> Vec<AudioCppAsrEntry> {
    let qwen_path = find_first_existing_subdir(search_dirs, "Qwen3-ASR-0.6B");
    let qwen17b_path = find_first_existing_subdir(search_dirs, "Qwen3-ASR-1.7B");
    let crisper_path = search_dirs.iter().find_map(|models_dir| {
        models_dir
            .join("CrisperWhisper")
            .exists()
            .then(|| models_dir.join("CrisperWhisper"))
            .or_else(|| find_first_gguf(&models_dir.join("CrisperWhisper-GGUF")))
            .or_else(|| find_first_gguf(&models_dir.join("CrisperWhisper2.0-GGUF")))
    });
    let align_path = find_first_existing_subdir(search_dirs, "Qwen3-ForcedAligner-0.6B");

    vec![
        AudioCppAsrEntry {
            model_id: "qwen3-asr".to_string(),
            display_name: "Qwen3-ASR 0.6B".to_string(),
            local_ready: qwen_path.is_some(),
            resolved_path: qwen_path
                .map(|p| format_config_path(&p))
                .unwrap_or_else(|| "Qwen/Qwen3-ASR-0.6B (HF auto)".to_string()),
        },
        AudioCppAsrEntry {
            model_id: "qwen3-asr-1.7b".to_string(),
            display_name: "Qwen3-ASR 1.7B".to_string(),
            local_ready: qwen17b_path.is_some(),
            resolved_path: qwen17b_path
                .map(|p| format_config_path(&p))
                .unwrap_or_else(|| "Qwen/Qwen3-ASR-1.7B (HF auto)".to_string()),
        },
        AudioCppAsrEntry {
            model_id: "qwen3-forced-aligner".to_string(),
            display_name: "Qwen3-ForcedAligner 0.6B".to_string(),
            local_ready: align_path.is_some(),
            resolved_path: align_path
                .map(|p| format_config_path(&p))
                .unwrap_or_else(|| "Qwen/Qwen3-ForcedAligner-0.6B (HF auto)".to_string()),
        },
        AudioCppAsrEntry {
            model_id: "crisperwhisper".to_string(),
            display_name: "CrisperWhisper (local)".to_string(),
            local_ready: crisper_path.is_some(),
            resolved_path: crisper_path
                .map(|p| format_config_path(&p))
                .unwrap_or_else(|| "models/CrisperWhisper or CrisperWhisper-GGUF".to_string()),
        },
    ]
}

pub fn inspect_audiocpp_asr_models(models_dir: &Path) -> Vec<AudioCppAsrEntry> {
    inspect_audiocpp_asr_models_in_dirs(&[models_dir.to_path_buf()])
}

#[derive(Debug, Default)]
pub struct AudioCppSetupProcess {
    app_data_dir: Option<PathBuf>,
    child: Option<Child>,
    log_path: Option<PathBuf>,
    command: Option<String>,
    last_exit_code: Option<i32>,
}

impl AudioCppSetupProcess {
    pub fn set_app_data_dir(&mut self, app_data_dir: PathBuf) {
        self.app_data_dir = Some(app_data_dir);
    }

    pub fn start(
        &mut self,
        backend: Option<&str>,
        force: bool,
    ) -> Result<crate::python_backend::PythonSetupStatus, String> {
        let current = self.status()?;
        if current.running {
            return Ok(current);
        }

        let root = crate::python_backend::find_project_root()?;
        let script = root.join("scripts").join("setup-audiocpp.bat");
        if !script.is_file() {
            return Err(format!(
                "audio.cpp setup script was not found: {}",
                script.display()
            ));
        }
        if !cfg!(windows) {
            return Err(
                "Automatic audio.cpp setup is currently supported on Windows only.".to_string(),
            );
        }

        let selected_backend = backend
            .map(str::trim)
            .filter(|value| matches!(*value, "cuda" | "vulkan" | "cpu"));

        let log_dir = self
            .app_data_dir
            .as_ref()
            .map(|dir| dir.join("logs"))
            .unwrap_or_else(std::env::temp_dir);
        let _ = fs::create_dir_all(&log_dir);
        let log_path = log_dir.join("visiglot-audiocpp-setup.log");
        let log_file = fs::OpenOptions::new()
            .create(true)
            .truncate(true)
            .write(true)
            .open(&log_path)
            .map_err(|error| format!("Could not create audio.cpp setup log: {error}"))?;
        let error_file = log_file
            .try_clone()
            .map_err(|error| format!("Could not prepare audio.cpp setup log: {error}"))?;

        let mut command = background_command("cmd.exe");
        command
            .arg("/D")
            .arg("/C")
            .arg(&script)
            .current_dir(&root)
            .stdout(Stdio::from(log_file))
            .stderr(Stdio::from(error_file));
        if let Some(app_data) = &self.app_data_dir {
            command.env("AUDIOCPP_TARGET_DIR", app_data.join("bin").join("audio-cpp"));
            command.env("AUDIOCPP_TEMP_DIR", std::env::temp_dir().join("visiglot-audiocpp-tmp"));
        }
        if let Some(backend_arg) = selected_backend {
            command.arg(backend_arg);
        }
        if force {
            command.arg("--force");
        }
        let child = command
            .spawn()
            .map_err(|error| format!("Could not start audio.cpp setup: {error}"))?;

        self.child = Some(child);
        self.log_path = Some(log_path);
        let suffix = selected_backend
            .map(|b| format!(" {b}"))
            .unwrap_or_default();
        let force_suffix = if force { " --force" } else { "" };
        self.command = Some(format!("{}{suffix}{force_suffix}", script.display()));
        self.last_exit_code = None;
        self.status()
    }

    pub fn status(&mut self) -> Result<crate::python_backend::PythonSetupStatus, String> {
        let mut running = false;
        if let Some(child) = self.child.as_mut() {
            match child.try_wait() {
                Ok(None) => running = true,
                Ok(Some(status)) => {
                    self.last_exit_code = status.code().or(Some(-1));
                    self.child = None;
                }
                Err(error) => {
                    return Err(format!("Could not inspect audio.cpp setup: {error}"));
                }
            }
        }

        let log = self
            .log_path
            .as_ref()
            .and_then(|path| fs::read_to_string(path).ok())
            .map(|value| crate::python_backend::tail_text(&value, 12_000))
            .unwrap_or_default();
        Ok(crate::python_backend::PythonSetupStatus {
            running,
            exit_code: self.last_exit_code,
            log,
            log_path: self
                .log_path
                .as_ref()
                .map(|path| path.to_string_lossy().into_owned()),
            command: self.command.clone(),
        })
    }
}

pub fn inspect_drama3_gguf_models_in_dirs(search_dirs: &[PathBuf]) -> Vec<AudioCppGgufEntry> {
    let mut entries: Vec<AudioCppGgufEntry> = Vec::new();
    let mut seen_names = std::collections::HashSet::new();
    for models_dir in search_dirs {
        let drama_dir = models_dir.join("Drama-3-GGUF");
        if !drama_dir.is_dir() {
            continue;
        }
        for entry in fs::read_dir(&drama_dir).ok().into_iter().flatten().flatten() {
            let path = entry.path();
            if path.extension().and_then(|ext| ext.to_str()) == Some("gguf") && path.is_file() {
                let Some(file_name) = path.file_name().and_then(|n| n.to_str()) else {
                    continue;
                };
                if !seen_names.insert(file_name.to_lowercase()) {
                    continue;
                }
                let size_bytes = entry.metadata().map(|m| m.len()).unwrap_or(0);
                entries.push(AudioCppGgufEntry {
                    file_name: file_name.to_string(),
                    path: format_config_path(&path),
                    size_bytes,
                });
            }
        }
    }
    entries.sort_by(|a, b| a.file_name.cmp(&b.file_name));
    entries
}

pub fn inspect_drama3_gguf_models(models_dir: &Path) -> Vec<AudioCppGgufEntry> {
    inspect_drama3_gguf_models_in_dirs(&[models_dir.to_path_buf()])
}

pub fn list_drama3_gguf_models_in_dirs(search_dirs: &[PathBuf]) -> Vec<String> {
    inspect_drama3_gguf_models_in_dirs(search_dirs)
        .into_iter()
        .map(|entry| entry.file_name)
        .collect()
}

pub fn list_drama3_gguf_models(models_dir: &Path) -> Vec<String> {
    list_drama3_gguf_models_in_dirs(&[models_dir.to_path_buf()])
}

fn resolve_drama3_path_in_dirs(search_dirs: &[PathBuf], selected: Option<&str>) -> Option<PathBuf> {
    if let Some(raw) = selected.map(str::trim).filter(|s| !s.is_empty()) {
        let candidate = Path::new(raw);
        if candidate.is_file() {
            return Some(candidate.to_path_buf());
        }
        for models_dir in search_dirs {
            let in_drama_dir = models_dir.join("Drama-3-GGUF").join(raw);
            if in_drama_dir.is_file() {
                return Some(in_drama_dir);
            }
        }
    }
    search_dirs
        .iter()
        .find_map(|models_dir| resolve_local_audiocpp_tts_path("drama-3", models_dir))
}

#[cfg(test)]
pub fn build_server_config_with_options(
    port: u16,
    backend: &str,
    project_root: &Path,
    cpu_expert_layers: Option<u32>,
) -> serde_json::Value {
    build_server_config_for_models(
        port,
        backend,
        &find_models_dir(project_root),
        cpu_expert_layers,
        None,
    )
}

pub fn build_server_config_for_models(
    port: u16,
    backend: &str,
    models_dir: &Path,
    cpu_expert_layers: Option<u32>,
    drama_model: Option<&str>,
) -> serde_json::Value {
    build_server_config_for_search_dirs(
        port,
        backend,
        &[models_dir.to_path_buf()],
        cpu_expert_layers,
        drama_model,
    )
}

pub fn build_server_config_for_search_dirs(
    port: u16,
    backend: &str,
    search_dirs: &[PathBuf],
    cpu_expert_layers: Option<u32>,
    drama_model: Option<&str>,
) -> serde_json::Value {
    if let Some(first) = search_dirs.first() {
        log::info!(
            "audio.cpp using models search dirs (primary: {})",
            first.display()
        );
    }
    let mut model_entries = Vec::new();

    let qwen_path = find_first_existing_subdir(search_dirs, "Qwen3-ASR-0.6B");
    model_entries.push(json!({
        "id": "qwen3-asr",
        "family": "qwen3_asr",
        "path": qwen_path.as_deref().map(format_config_path).unwrap_or_else(|| "Qwen/Qwen3-ASR-0.6B".to_string()),
        "task": "asr",
        "mode": "offline"
    }));
    let qwen_17b_path = find_first_existing_subdir(search_dirs, "Qwen3-ASR-1.7B");
    model_entries.push(json!({
        "id": "qwen3-asr-1.7b",
        "family": "qwen3_asr",
        "path": qwen_17b_path.as_deref().map(format_config_path).unwrap_or_else(|| "Qwen/Qwen3-ASR-1.7B".to_string()),
        "task": "asr",
        "mode": "offline"
    }));

    let crisper_path = search_dirs.iter().find_map(|models_dir| {
        models_dir
            .join("CrisperWhisper")
            .exists()
            .then(|| models_dir.join("CrisperWhisper"))
            .or_else(|| find_first_gguf(&models_dir.join("CrisperWhisper-GGUF")))
            .or_else(|| find_first_gguf(&models_dir.join("CrisperWhisper2.0-GGUF")))
    });
    if let Some(crisper_path) = crisper_path {
        model_entries.push(json!({
            "id": "crisperwhisper",
            "family": "crisperwhisper",
            "path": format_config_path(&crisper_path),
            "task": "asr",
            "mode": "offline"
        }));
    }

    let align_path = find_first_existing_subdir(search_dirs, "Qwen3-ForcedAligner-0.6B");
    if let Some(align_path) = align_path {
        model_entries.push(json!({
            "id": "qwen3-forced-aligner",
            "family": "qwen3_forced_aligner",
            "path": format_config_path(&align_path),
            "task": "align",
            "mode": "offline"
        }));
    } else {
        model_entries.push(json!({
            "id": "qwen3-forced-aligner",
            "family": "qwen3_forced_aligner",
            "path": "Qwen/Qwen3-ForcedAligner-0.6B",
            "task": "align",
            "mode": "offline"
        }));
    }

    if let Some(dots_path) = search_dirs
        .iter()
        .find_map(|d| resolve_local_audiocpp_tts_path("dots-tts", d))
    {
        model_entries.push(json!({
            "id": "dots-tts",
            "family": "dots_tts",
            "path": format_config_path(&dots_path),
            "task": "tts",
            "mode": "offline"
        }));
    } else {
        model_entries.push(json!({
            "id": "dots-tts",
            "family": "dots_tts",
            "path": "dots-studio/dots.tts-mf",
            "task": "tts",
            "mode": "offline"
        }));
    }

    if let Some(fish_path) = search_dirs
        .iter()
        .find_map(|d| resolve_local_audiocpp_tts_path("fish-speech", d))
    {
        model_entries.push(json!({
            "id": "fish-speech",
            "family": "fish_audio",
            "path": format_config_path(&fish_path),
            "task": "tts",
            "mode": "offline"
        }));
    }

    if let Some(vox_path) = search_dirs
        .iter()
        .find_map(|d| resolve_local_audiocpp_tts_path("voxcpm", d))
    {
        model_entries.push(json!({
            "id": "voxcpm",
            "family": "voxcpm2",
            "path": format_config_path(&vox_path),
            "task": "tts",
            "mode": "offline"
        }));
    }

    let threads = std::thread::available_parallelism()
        .map(|n| n.get().clamp(4, 16))
        .unwrap_or(8);

    if let Some(drama_path) = resolve_drama3_path_in_dirs(search_dirs, drama_model) {
        let mut drama_entry = json!({
            "id": "drama-3",
            "family": "fish_drama3",
            "path": format_config_path(&drama_path),
            "task": "tts",
            "mode": "offline",
            "threads": threads
        });
        if backend == "cuda" {
            drama_entry["options"] = json!({
                "cpu_expert_layers": cpu_expert_layers.unwrap_or(0).min(40)
            });
        }
        model_entries.push(drama_entry);
    }

    json!({
        "host": "127.0.0.1",
        "port": port,
        "backend": backend,
        "threads": threads,
        "lazy_load": true,
        "max_loaded_models": 2,
        "models": model_entries
    })
}

pub fn spawn_audiocpp_server_with_dirs(
    binary_path: &Path,
    port: u16,
    backend: &str,
    search_dirs: &[PathBuf],
    cpu_expert_layers: Option<u32>,
    drama_model: Option<&str>,
    device_id: Option<i32>,
) -> Result<ActiveAudioCppProcess, String> {
    let temp_dir = std::env::temp_dir();
    let config_path = temp_dir.join(format!("audiocpp-server-{port}.json"));

    let config_json = build_server_config_for_search_dirs(
        port,
        backend,
        search_dirs,
        cpu_expert_layers,
        drama_model,
    );
    fs::write(&config_path, config_json.to_string())
        .map_err(|e| format!("Failed to write audio.cpp server config: {e}"))?;

    let bin_dir = binary_path.parent().unwrap_or(Path::new("."));
    let threads = std::thread::available_parallelism()
        .map(|n| n.get().clamp(4, 16))
        .unwrap_or(8);

    log::info!(
        "Starting audio.cpp server: {} --config {} --backend {} --threads {} --no-ui --log --load-progress 1",
        binary_path.display(),
        config_path.display(),
        backend,
        threads
    );

    let mut command = background_path_command(binary_path);
    command
        .arg("--config")
        .arg(&config_path)
        .arg("--backend")
        .arg(backend)
        .arg("--threads")
        .arg(threads.to_string())
        .arg("--idle-unload-ms")
        .arg("300000")
        .arg("--no-ui")
        .arg("--log")
        .arg("--load-progress")
        .arg("1");
    if backend != "cpu" {
        if let Some(dev) = device_id.filter(|d| *d >= 0) {
            command.arg("--device").arg(dev.to_string());
        }
    }
    let mut child = command
        .current_dir(bin_dir)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Failed to spawn audio.cpp server process: {e}"))?;

    if let Some(stdout) = child.stdout.take() {
        std::thread::spawn(move || {
            use std::io::{BufRead, BufReader};
            let reader = BufReader::new(stdout);
            for line in reader.lines().flatten() {
                log::debug!("[audiocpp] {}", line);
            }
        });
    }

    if let Some(stderr) = child.stderr.take() {
        std::thread::spawn(move || {
            use std::io::{BufRead, BufReader};
            let reader = BufReader::new(stderr);
            for line in reader.lines().flatten() {
                log::info!("[audiocpp] {}", line);
            }
        });
    }

    Ok(ActiveAudioCppProcess {
        child,
        port,
        config_path,
    })
}

pub async fn wait_for_server_healthy(port: u16, timeout: Duration) -> Result<(), String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_millis(500))
        .build()
        .map_err(|e| e.to_string())?;

    let health_url = format!("http://127.0.0.1:{port}/health");
    let start = Instant::now();

    while start.elapsed() < timeout {
        if let Ok(resp) = client.get(&health_url).send().await {
            if resp.status().is_success() {
                log::info!("audio.cpp server is healthy on port {port}");
                return Ok(());
            }
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }

    Err(format!(
        "Timed out waiting for audio.cpp server to become healthy on port {port}"
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_build_server_config_applies_cuda_cpu_expert_layers() {
        let temp = tempfile::tempdir().expect("temp dir");
        let drama_dir = temp.path().join("Drama-3-GGUF");
        fs::create_dir_all(&drama_dir).expect("create drama dir");
        fs::write(drama_dir.join("drama-3-q2.gguf"), b"GGUF").expect("write gguf");

        let config = build_server_config_for_models(59999, "cuda", temp.path(), Some(24), None);
        let models = config["models"].as_array().expect("models should be array");
        let drama = models.iter().find(|m| m["id"] == "drama-3").expect("drama-3");
        assert_eq!(drama["options"]["cpu_expert_layers"], 24);
    }

    #[test]
    fn test_has_local_tts_model_detects_gguf_and_model_dirs() {
        let temp = tempfile::tempdir().expect("temp project");
        let models_dir = temp.path();
        assert!(has_local_tts_model("audiocpp", "drama-3", models_dir));
        assert!(!has_local_tts_model("dots-tts", "dots-studio/dots.tts-mf", models_dir));
        assert!(!has_local_tts_model("fish-speech", "fishaudio/s2-pro", models_dir));
        assert!(!has_local_tts_model("voxcpm", "openbmb/VoxCPM2", models_dir));

        let gguf = models_dir.join("custom-dots.gguf");
        fs::write(&gguf, b"GGUF").expect("write gguf marker");
        assert!(has_local_tts_model("dots-tts", &gguf.to_string_lossy(), models_dir));

        fs::create_dir_all(models_dir.join("VoxCPM2")).expect("create VoxCPM2 dir");
        assert!(has_local_tts_model("voxcpm", "openbmb/VoxCPM2", models_dir));
        let fish_gguf_dir = models_dir.join("Fish-Audio-S2-Pro-GGUF");
        fs::create_dir_all(&fish_gguf_dir).expect("create fish gguf dir");
        fs::write(fish_gguf_dir.join("s2-pro-q8_0.gguf"), b"GGUF").expect("write fish gguf");
        assert!(has_local_tts_model("fish-speech", "fishaudio/s2-pro", models_dir));

        let drama_dir = models_dir.join("Drama-3-GGUF");
        fs::create_dir_all(&drama_dir).expect("create drama dir");
        fs::write(drama_dir.join("drama-3-q4_k_m.gguf"), b"GGUF").expect("write q4");
        fs::write(drama_dir.join("drama-3-q8_0.gguf"), b"GGUF").expect("write q8");
        assert_eq!(
            list_drama3_gguf_models(models_dir),
            vec!["drama-3-q4_k_m.gguf".to_string(), "drama-3-q8_0.gguf".to_string()]
        );

        let custom_config =
            build_server_config_for_models(59999, "vulkan", models_dir, None, Some("drama-3-q8_0.gguf"));
        assert_eq!(custom_config["backend"], "vulkan");
        let drama_entry = custom_config["models"]
            .as_array()
            .unwrap()
            .iter()
            .find(|m| m["id"] == "drama-3")
            .expect("drama-3 entry");
        assert!(drama_entry["path"].as_str().unwrap().ends_with("drama-3-q8_0.gguf"));
    }

    #[test]
    fn test_has_local_asr_model_checks_crisperwhisper_and_whisper() {
        let temp = tempfile::tempdir().expect("temp models");
        let models = temp.path();

        assert!(has_local_asr_model("qwen3-asr", models));
        assert!(!has_local_asr_model("whisper", models));
        assert!(!has_local_asr_model("crisperwhisper", models));

        fs::write(models.join("ggml-base.bin"), b"ggml").expect("write incompatible whisper ggml");
        assert!(!has_local_asr_model("whisper", models));

        fs::create_dir_all(models.join("CrisperWhisper")).expect("create crisper dir");
        assert!(has_local_asr_model("crisperwhisper", models));

        let config = build_server_config_for_models(59999, "cuda", models, None, None);
        let registered = config["models"].as_array().expect("models array");
        assert!(registered.iter().any(|m| m["id"] == "crisperwhisper"));
        assert!(has_local_asr_model("qwen3-forced-aligner", models));
        assert_eq!(list_whisper_cpp_bin_models(models), vec!["ggml-base.bin".to_string()]);
    }

    #[test]
    fn test_collect_models_search_dirs_aggregates_extra_folders() {
        let primary = tempfile::tempdir().expect("primary dir");
        let extra = tempfile::tempdir().expect("extra dir");
        let drama_dir = extra.path().join("Drama-3-GGUF");
        fs::create_dir_all(&drama_dir).expect("create extra drama dir");
        fs::write(drama_dir.join("drama-3-q2.gguf"), b"GGUF").expect("write gguf");

        let qwen_dir = extra.path().join("Qwen3-ASR-0.6B");
        fs::create_dir_all(&qwen_dir).expect("create extra qwen dir");

        let dirs = collect_models_search_dirs(
            None,
            Some(primary.path()),
            &[extra.path().to_path_buf()],
            primary.path(),
        );
        assert!(dirs.len() >= 2);
        assert_eq!(
            list_drama3_gguf_models_in_dirs(&dirs),
            vec!["drama-3-q2.gguf".to_string()]
        );
        let asr = inspect_audiocpp_asr_models_in_dirs(&dirs);
        let qwen = asr.iter().find(|e| e.model_id == "qwen3-asr").expect("qwen3-asr");
        assert!(qwen.local_ready);
    }
}
