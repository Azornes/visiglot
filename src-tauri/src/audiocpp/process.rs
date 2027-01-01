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

    if let Ok(current_exe) = std::env::current_exe()
        && let Some(parent) = current_exe.parent()
    {
        let candidate = parent.join("bin/audio-cpp/audiocpp_server.exe");
        if candidate.is_file() {
            return Ok(candidate);
        }
        let candidate2 = parent.join("audiocpp_server.exe");
        if candidate2.is_file() {
            return Ok(candidate2);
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
    if let Ok(proj_root) = crate::runtime_models::find_project_root() {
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

pub fn format_config_path(path: &Path) -> String {
    let lossy = path.to_string_lossy();
    let s = crate::runtime_utils::strip_verbatim_path_prefix(&lossy);
    s.replace('\\', "/")
}

fn resolve_hf_snapshot_in_cache(
    repo_id: &str,
    search_dirs: &[PathBuf],
    hf_hub_root: Option<&Path>,
) -> Option<PathBuf> {
    let trimmed = repo_id.trim();
    if trimmed.is_empty() || !trimmed.contains('/') {
        return None;
    }
    let hf_entries =
        crate::runtime_models::native_inventory::scan_hf_cache_entries(hf_hub_root, search_dirs);
    let entry = hf_entries
        .into_iter()
        .find(|item| item.downloaded && item.repo_id.eq_ignore_ascii_case(trimmed))?;

    let snapshots_root = entry.location.join("snapshots");
    if !snapshots_root.is_dir() {
        return None;
    }

    if let Some(rev) = entry
        .revision
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let preferred = snapshots_root.join(rev);
        if preferred.is_dir()
            && crate::runtime_models::native_inventory::snapshot_has_files(&preferred)
        {
            return Some(preferred);
        }
    }

    let mut candidates: Vec<PathBuf> = fs::read_dir(&snapshots_root)
        .ok()?
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.is_dir() && crate::runtime_models::native_inventory::snapshot_has_files(p))
        .collect();
    candidates.sort();
    candidates.pop()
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

pub struct AudioCppModelSpec {
    pub id: &'static str,
    pub family: &'static str,
    pub gguf_dir: &'static str,
    pub task: &'static str,
}

pub const AUDIOCPP_EXTRA_TTS_MODELS: &[AudioCppModelSpec] = &[
    AudioCppModelSpec {
        id: "kokoro-82m-multilingual",
        family: "kokoro_tts",
        gguf_dir: "Kokoro-82M-GGUF",
        task: "tts",
    },
    AudioCppModelSpec {
        id: "qwen3-tts-0.6b-base",
        family: "qwen3_tts",
        gguf_dir: "Qwen3-TTS-12Hz-0.6B-Base-GGUF",
        task: "tts",
    },
    AudioCppModelSpec {
        id: "qwen3-tts-1.7b-base",
        family: "qwen3_tts",
        gguf_dir: "Qwen3-TTS-12Hz-1.7B-Base-GGUF",
        task: "tts",
    },
    AudioCppModelSpec {
        id: "qwen3-tts-1.7b-voicedesign",
        family: "qwen3_tts",
        gguf_dir: "Qwen3-TTS-12Hz-1.7B-VoiceDesign-GGUF",
        task: "tts",
    },
    AudioCppModelSpec {
        id: "chatterbox",
        family: "chatterbox",
        gguf_dir: "Chatterbox-GGUF",
        task: "tts",
    },
    AudioCppModelSpec {
        id: "omnivoice",
        family: "omnivoice",
        gguf_dir: "OmniVoice-GGUF",
        task: "tts",
    },
    AudioCppModelSpec {
        id: "kugelaudio-0-open",
        family: "kugelaudio",
        gguf_dir: "KugelAudio-0-Open-GGUF",
        task: "tts",
    },
    AudioCppModelSpec {
        id: "moss-tts-local-v1.5",
        family: "moss_tts_local",
        gguf_dir: "MOSS-TTS-Local-v1.5-GGUF",
        task: "tts",
    },
    AudioCppModelSpec {
        id: "zonos3-mini",
        family: "zonos3",
        gguf_dir: "ZONOS3-Mini-GGUF",
        task: "tts",
    },
    AudioCppModelSpec {
        id: "cosyvoice3",
        family: "cosyvoice3",
        gguf_dir: "CosyVoice3-GGUF",
        task: "tts",
    },
    AudioCppModelSpec {
        id: "voxcpm1",
        family: "voxcpm1",
        gguf_dir: "VoxCPM1-GGUF",
        task: "tts",
    },
    AudioCppModelSpec {
        id: "f5-tts",
        family: "f5_tts",
        gguf_dir: "F5-TTS-GGUF",
        task: "tts",
    },
    AudioCppModelSpec {
        id: "outetts-1.0",
        family: "outetts",
        gguf_dir: "OuteTTS-1.0-GGUF",
        task: "tts",
    },
    AudioCppModelSpec {
        id: "vibevoice",
        family: "vibevoice",
        gguf_dir: "VibeVoice-GGUF",
        task: "tts",
    },
    AudioCppModelSpec {
        id: "irodori-tts-v5",
        family: "irodori_tts_v5",
        gguf_dir: "Irodori-TTS-v5-GGUF",
        task: "tts",
    },
    AudioCppModelSpec {
        id: "audio8-tts",
        family: "audio8_tts",
        gguf_dir: "Audio8-TTS-Realistic-0.6B-GGUF",
        task: "tts",
    },
    AudioCppModelSpec {
        id: "moss-tts-nano",
        family: "moss_tts_nano",
        gguf_dir: "MOSS-TTS-Nano-100M-GGUF",
        task: "tts",
    },
    AudioCppModelSpec {
        id: "fireredtts3",
        family: "fireredtts3",
        gguf_dir: "FireRedTTS3-Base-GGUF",
        task: "clon",
    },
    AudioCppModelSpec {
        id: "fireredtts3-instruct",
        family: "fireredtts3",
        gguf_dir: "FireRedTTS3-Instruct-GGUF",
        task: "tts",
    },
];

pub const AUDIOCPP_GEN_MODELS: &[AudioCppModelSpec] = &[
    AudioCppModelSpec {
        id: "stable-audio-3-small-sfx",
        family: "stable_audio",
        gguf_dir: "Stable-Audio-3-Small-SFX-GGUF",
        task: "gen",
    },
    AudioCppModelSpec {
        id: "stable-audio-3-small-music",
        family: "stable_audio",
        gguf_dir: "Stable-Audio-3-Small-Music-GGUF",
        task: "gen",
    },
    AudioCppModelSpec {
        id: "ace-step-1.5",
        family: "ace_step",
        gguf_dir: "ACE-Step-GGUF",
        task: "gen",
    },
    AudioCppModelSpec {
        id: "ace-music-v1-flash",
        family: "ace_music",
        gguf_dir: "ACE-Music-V1-Flash-GGUF",
        task: "gen",
    },
    AudioCppModelSpec {
        id: "yue2",
        family: "yue2",
        gguf_dir: "YuE2-3B-GGUF",
        task: "gen",
    },
];

pub struct AudioCppExactFileSpec {
    pub id: &'static str,
    pub family: &'static str,
    pub gguf_dir: &'static str,
    pub filename: &'static str,
    pub task: &'static str,
}

pub const AUDIOCPP_ENHANCE_MODELS: &[AudioCppExactFileSpec] = &[
    AudioCppExactFileSpec {
        id: "mossformer2-se-48k",
        family: "mossformer2",
        gguf_dir: "MossFormer2-GGUF",
        filename: "mossformer2-se-48k-f32.gguf",
        task: "s2s",
    },
    AudioCppExactFileSpec {
        id: "mossformer2-sr-48k",
        family: "mossformer2",
        gguf_dir: "MossFormer2-GGUF",
        filename: "mossformer2-sr-48k-f16.gguf",
        task: "s2s",
    },
    AudioCppExactFileSpec {
        id: "mossformer2-ss-16k",
        family: "mossformer2",
        gguf_dir: "MossFormer2-GGUF",
        filename: "mossformer2-ss-16k-f16.gguf",
        task: "sep",
    },
    AudioCppExactFileSpec {
        id: "dbs-tiger-dnr",
        family: "dbs",
        gguf_dir: "DBS-GGUF",
        filename: "dbs-tiger-dnr-f32.gguf",
        task: "sep",
    },
    AudioCppExactFileSpec {
        id: "dbs-bsrnn-dnr",
        family: "dbs",
        gguf_dir: "DBS-GGUF",
        filename: "dbs-bsrnn-dnr-f32.gguf",
        task: "sep",
    },
    AudioCppExactFileSpec {
        id: "bs-roformer-ep368",
        family: "bs_roformer",
        gguf_dir: "BS-RoFormer-ep368-GGUF",
        filename: "bs-roformer-ep368-q8_0.gguf",
        task: "sep",
    },
    AudioCppExactFileSpec {
        id: "mel-band-roformer",
        family: "mel_band_roformer",
        gguf_dir: "Mel-Band-RoFormer-GGUF",
        filename: "mel-band-roformer-q8_0.gguf",
        task: "sep",
    },
    AudioCppExactFileSpec {
        id: "dialogue-sidon2",
        family: "dialogue_sidon2",
        gguf_dir: "DialogueSidon2-GGUF",
        filename: "dialogue-sidon2-q8_0.gguf",
        task: "sep",
    },
    AudioCppExactFileSpec {
        id: "overtone-base",
        family: "overtone",
        gguf_dir: "Overtone-GGUF",
        filename: "overtone-base-f16.gguf",
        task: "s2s",
    },
    AudioCppExactFileSpec {
        id: "overtone-small",
        family: "overtone",
        gguf_dir: "Overtone-GGUF",
        filename: "overtone-small-f16.gguf",
        task: "s2s",
    },
    AudioCppExactFileSpec {
        id: "wespeaker-resnet34-lm",
        family: "wespeaker",
        gguf_dir: "WeSpeaker-ResNet34-LM-GGUF",
        filename: "wespeaker-resnet34-lm-f32.gguf",
        task: "spk",
    },
    AudioCppExactFileSpec {
        id: "redimnet2-plus-lmft",
        family: "redimnet",
        gguf_dir: "ReDimNet2-Plus-LMFT-GGUF",
        filename: "redimnet2-plus-lmft-f32.gguf",
        task: "spk",
    },
];

fn resolve_local_audiocpp_enhance_path(
    spec: &AudioCppExactFileSpec,
    models_dir: &Path,
) -> Option<PathBuf> {
    let candidate = models_dir.join(spec.gguf_dir).join(spec.filename);
    candidate.is_file().then_some(candidate)
}

pub fn resolve_audiocpp_extra_tts_id(model_ref: &str) -> Option<&'static str> {
    let norm = model_ref.trim().to_ascii_lowercase();
    if norm.is_empty() {
        return None;
    }
    match norm.as_str() {
        "kokoro-82m-multilingual" | "hexgrad/kokoro-82m" | "kokoro" => {
            Some("kokoro-82m-multilingual")
        }
        "qwen3-tts-0.6b-base" | "qwen/qwen3-tts-12hz-0.6b-base" => Some("qwen3-tts-0.6b-base"),
        "qwen3-tts-1.7b-base" | "qwen/qwen3-tts-12hz-1.7b-base" => Some("qwen3-tts-1.7b-base"),
        "qwen3-tts-1.7b-voicedesign" | "qwen/qwen3-tts-12hz-1.7b-voicedesign" => {
            Some("qwen3-tts-1.7b-voicedesign")
        }
        "chatterbox" | "resembleai/chatterbox" => Some("chatterbox"),
        "omnivoice" | "k2-fsa/omnivoice" => Some("omnivoice"),
        "kugelaudio-0-open" | "kugelaudio/kugelaudio-0-open" | "kugelaudio" => {
            Some("kugelaudio-0-open")
        }
        "moss-tts-local-v1.5"
        | "openmoss-team/moss-tts-local-transformer-v1.5"
        | "moss-tts-local" => Some("moss-tts-local-v1.5"),
        "zonos3-mini" | "zyphra/zonos3-mini" | "zonos3" => Some("zonos3-mini"),
        "cosyvoice3" | "fun-cosyvoice3" | "funaudiollm/fun-cosyvoice3-0.5b-2512" => {
            Some("cosyvoice3")
        }
        "voxcpm1" | "voxcpm-0.5b" | "openbmb/voxcpm-0.5b" => Some("voxcpm1"),
        "f5-tts" | "f5_tts" | "swivid/f5-tts" => Some("f5-tts"),
        "outetts-1.0" | "outetts" | "edwko/outetts" | "llama-outetts-1.0" => Some("outetts-1.0"),
        "vibevoice" | "microsoft/vibevoice" => Some("vibevoice"),
        "irodori-tts-v5" | "irodori_tts_v5" | "aratako/irodori-tts" => Some("irodori-tts-v5"),
        "audio8-tts"
        | "audio8_tts"
        | "edge0/audio8-tts-realistic-air"
        | "edge0/audio8-tts-preview-0.6b" => Some("audio8-tts"),
        "moss-tts-nano" | "moss_tts_nano" | "openmoss-team/moss-tts-nano-100m" => {
            Some("moss-tts-nano")
        }
        "fireredtts3"
        | "fireredtts3-base"
        | "fireredteam/fireredtts3"
        | "fireredteam/fireredtts3-base" => Some("fireredtts3"),
        "fireredtts3-instruct" | "fireredteam/fireredtts3-instruct" => {
            Some("fireredtts3-instruct")
        }
        "ace-step-1.5" | "ace_step" | "ace-step" => Some("ace-step-1.5"),
        "ace-music-v1-flash" | "ace_music" | "ace-music" => Some("ace-music-v1-flash"),
        "yue2" | "yue-2" => Some("yue2"),
        _ => None,
    }
}

/// Resolves a direct raw F5-TTS `model_*.safetensors` checkpoint and optional sibling
/// `vocos.safetensors`. `audio.cpp` rejects a directory path for raw F5-TTS safetensors
/// (`F5 checkpoint has no ema_model.transformer.* tensors`) and expects the checkpoint file itself.
pub(crate) fn resolve_f5_tts_safetensors_and_vocos(
    models_dir: &Path,
) -> Option<(PathBuf, Option<PathBuf>)> {
    let base_dir = models_dir.join("F5-TTS");
    let candidates = [base_dir.join("F5TTS_v1_Base"), base_dir.clone()];
    for dir in candidates {
        if !dir.is_dir() {
            continue;
        }
        let mut ckpts: Vec<PathBuf> = fs::read_dir(&dir)
            .ok()?
            .filter_map(Result::ok)
            .map(|e| e.path())
            .filter(|p| {
                p.is_file()
                    && p.extension()
                        .and_then(|e| e.to_str())
                        .is_some_and(|e| e.eq_ignore_ascii_case("safetensors"))
                    && p.file_name()
                        .and_then(|n| n.to_str())
                        .is_some_and(|n| {
                            let lower = n.to_ascii_lowercase();
                            lower.starts_with("model_") && lower != "vocos.safetensors"
                        })
            })
            .collect();
        ckpts.sort_by(|a, b| b.file_name().cmp(&a.file_name()));
        if let Some(ckpt) = ckpts.into_iter().next() {
            let vocos = [
                dir.join("vocos.safetensors"),
                base_dir.join("vocos.safetensors"),
            ]
            .into_iter()
            .find(|p| p.is_file());
            return Some((ckpt, vocos));
        }
    }
    None
}

fn resolve_local_audiocpp_tts_path(backend_id: &str, models_dir: &Path) -> Option<PathBuf> {
    if let Some(spec) = AUDIOCPP_EXTRA_TTS_MODELS
        .iter()
        .chain(AUDIOCPP_GEN_MODELS.iter())
        .find(|s| s.id == backend_id)
    {
        if spec.id == "zonos3-mini" {
            let backbone = models_dir.join(spec.gguf_dir).join("backbone-ptq.gguf");
            return backbone.is_file().then_some(backbone);
        }
        if spec.id == "f5-tts" {
            return find_first_gguf(&models_dir.join(spec.gguf_dir))
                .or_else(|| resolve_f5_tts_safetensors_and_vocos(models_dir).map(|(p, _)| p));
        }
        return find_first_gguf(&models_dir.join(spec.gguf_dir));
    }
    match backend_id {
        "dots-tts" => {
            let dir = models_dir.join("dots.tts-mf");
            if dir.exists() {
                return Some(dir);
            }
            find_first_gguf(&models_dir.join("DotTTS-SOAR-GGUF"))
                .or_else(|| find_first_gguf(&models_dir.join("DotTTS-MeanFlow-GGUF")))
                .or_else(|| find_first_gguf(&models_dir.join("DotTTS-MF-GGUF")))
                .or_else(|| find_first_gguf(&models_dir.join("DotTTS-Edit-GGUF")))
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

fn resolve_audiocpp_tts_path_with_hf(
    backend_id: &str,
    model_ref: &str,
    search_dirs: &[PathBuf],
    hf_hub_root: Option<&Path>,
) -> Option<PathBuf> {
    let trimmed = model_ref.trim();
    if !trimmed.is_empty() {
        let candidate = Path::new(trimmed);
        if candidate.extension().and_then(|ext| ext.to_str()) == Some("gguf") && candidate.is_file()
        {
            return Some(candidate.to_path_buf());
        }
        if candidate.is_dir()
            && crate::runtime_models::native_inventory::snapshot_has_files(candidate)
        {
            return Some(candidate.to_path_buf());
        }
    }

    if let Some(found) = search_dirs
        .iter()
        .find_map(|dir| resolve_local_audiocpp_tts_path(backend_id, dir))
    {
        return Some(found);
    }

    match backend_id {
        "voxcpm" => {
            let candidates: Vec<&str> = if trimmed.contains('/') {
                vec![trimmed, "openbmb/VoxCPM2"]
            } else {
                vec!["openbmb/VoxCPM2"]
            };
            for repo in candidates {
                if let Some(snap) = resolve_hf_snapshot_in_cache(repo, search_dirs, hf_hub_root) {
                    if let Some(gguf) = find_first_gguf(&snap) {
                        return Some(gguf);
                    }
                    let has_main = snap.join("model.safetensors").is_file();
                    let has_vae = snap.join("audiovae.safetensors").is_file()
                        || snap.join("audiovae.pth").is_file();
                    if has_main && has_vae {
                        return Some(snap);
                    }
                }
            }
            None
        }
        "dots-tts" => {
            let mut candidates: Vec<&str> = Vec::new();
            if trimmed.contains('/') {
                candidates.push(trimmed);
            }
            for default_repo in [
                "dots-studio/dots.tts-mf",
                "dots-studio/dots.tts-soar",
                "dots-studio/dots.tts-base",
            ] {
                if !candidates
                    .iter()
                    .any(|r| r.eq_ignore_ascii_case(default_repo))
                {
                    candidates.push(default_repo);
                }
            }
            for repo in candidates {
                if let Some(snap) = resolve_hf_snapshot_in_cache(repo, search_dirs, hf_hub_root) {
                    if let Some(gguf) = find_first_gguf(&snap) {
                        return Some(gguf);
                    }
                    let has_weights = snap.join("model.safetensors").is_file()
                        && snap.join("vocoder.safetensors").is_file()
                        && snap.join("speaker_encoder.safetensors").is_file();
                    let has_latent_stats = snap.join("latent_stats.safetensors").is_file()
                        || snap.join("latent_stats.pt").is_file();
                    if has_weights && has_latent_stats {
                        return Some(snap);
                    }
                }
            }
            None
        }
        "fish-speech" => {
            let candidates: Vec<&str> = if trimmed.contains('/') {
                vec![trimmed, "fishaudio/s2-pro"]
            } else {
                vec!["fishaudio/s2-pro"]
            };
            for repo in candidates {
                if let Some(snap) = resolve_hf_snapshot_in_cache(repo, search_dirs, hf_hub_root) {
                    if let Some(gguf) = find_first_gguf(&snap) {
                        return Some(gguf);
                    }
                    if snap
                        .join("model_audio_cpp.safetensors.index.json")
                        .is_file()
                        && snap.join("codec.safetensors").is_file()
                    {
                        return Some(snap);
                    }
                }
            }
            None
        }
        _ => None,
    }
}

/// Returns an actionable explanation when a raw Hugging Face snapshot exists on disk
/// for `backend_id`, but lacks the format required by `audio.cpp` (e.g. GGUF / converted weights).
pub fn diagnose_unready_audiocpp_hf_snapshot(
    backend_id: &str,
    model_ref: &str,
    search_dirs: &[PathBuf],
    hf_hub_root: Option<&Path>,
) -> Option<String> {
    match backend_id {
        "fish-speech" => {
            let repo = if model_ref.trim().contains('/') {
                model_ref.trim()
            } else {
                "fishaudio/s2-pro"
            };
            if let Some(snap) = resolve_hf_snapshot_in_cache(repo, search_dirs, hf_hub_root) {
                return Some(format!(
                    "Hugging Face snapshot for '{repo}' was found at '{}', but audio.cpp cannot load raw Fish Speech .pth checkpoints directly. Place a GGUF file in Fish-Audio-S2-Pro-GGUF/ (from audio-cpp/audio.cpp-gguf) inside your models folder.",
                    snap.display()
                ));
            }
            None
        }
        "dots-tts" => {
            let repo = if model_ref.trim().contains('/') {
                model_ref.trim()
            } else {
                "dots-studio/dots.tts-mf"
            };
            if let Some(snap) = resolve_hf_snapshot_in_cache(repo, search_dirs, hf_hub_root) {
                return Some(format!(
                    "Hugging Face snapshot for '{repo}' was found at '{}', but audio.cpp requires converted GGUF (DotTTS-MF-GGUF / DotTTS-SOAR-GGUF from audio-cpp/audio.cpp-gguf) or split vocoder safetensors.",
                    snap.display()
                ));
            }
            None
        }
        _ => None,
    }
}

pub fn has_local_tts_model_in_dirs_with_hf(
    backend_id: &str,
    model_ref: &str,
    search_dirs: &[PathBuf],
    hf_hub_root: Option<&Path>,
) -> bool {
    if matches!(
        backend_id,
        "audiocpp" | "drama-3" | "fish_drama3" | "fishaudio/drama-3"
    ) {
        if let Some(extra_id) = resolve_audiocpp_extra_tts_id(model_ref) {
            return resolve_audiocpp_tts_path_with_hf(
                extra_id,
                model_ref,
                search_dirs,
                hf_hub_root,
            )
            .is_some();
        }
        return true;
    }
    resolve_audiocpp_tts_path_with_hf(backend_id, model_ref, search_dirs, hf_hub_root).is_some()
}

const CRISPERWHISPER_HF_REPOS: &[&str] = &[
    "nyralabs/CrisperWhisper2.0_large",
    "nyralabs/CrisperWhisper2.0_turbo",
    "nyralabs/CrisperWhisper2.0_medium",
    "nyralabs/CrisperWhisper2.0_small",
    "nyralabs/CrisperWhisper2.0_large_pro",
    "nyralabs/CrisperWhisper2.0_turbo_pro",
    "nyralabs/CrisperWhisper2.0_medium_pro",
    "nyralabs/CrisperWhisper2.0_small_pro",
    "nyrahealth/CrisperWhisper",
];

fn resolve_crisperwhisper_path_with_hf(
    search_dirs: &[PathBuf],
    hf_hub_root: Option<&Path>,
) -> Option<PathBuf> {
    if let Some(found) = search_dirs.iter().find_map(|models_dir| {
        models_dir
            .join("CrisperWhisper")
            .exists()
            .then(|| models_dir.join("CrisperWhisper"))
            .or_else(|| find_first_gguf(&models_dir.join("CrisperWhisper-GGUF")))
            .or_else(|| find_first_gguf(&models_dir.join("CrisperWhisper2.0-GGUF")))
    }) {
        return Some(found);
    }

    for repo in CRISPERWHISPER_HF_REPOS {
        if let Some(snap) = resolve_hf_snapshot_in_cache(repo, search_dirs, hf_hub_root) {
            if let Some(gguf) = find_first_gguf(&snap) {
                return Some(gguf);
            }
            if snap.join("model.safetensors").is_file() {
                return Some(snap);
            }
        }
    }
    None
}

fn resolve_qwen_model_path_with_hf(
    subdir: &str,
    gguf_subdir: &str,
    hf_repo: &str,
    search_dirs: &[PathBuf],
    hf_hub_root: Option<&Path>,
) -> Option<PathBuf> {
    if let Some(found) = find_first_existing_subdir(search_dirs, subdir).or_else(|| {
        search_dirs
            .iter()
            .find_map(|d| find_first_gguf(&d.join(gguf_subdir)))
    }) {
        return Some(found);
    }
    if let Some(snap) = resolve_hf_snapshot_in_cache(hf_repo, search_dirs, hf_hub_root) {
        if let Some(gguf) = find_first_gguf(&snap) {
            return Some(gguf);
        }
        if snap.join("model.safetensors").is_file() {
            return Some(snap);
        }
    }
    None
}

pub fn has_local_asr_model_in_dirs_with_hf(
    backend_id: &str,
    search_dirs: &[PathBuf],
    hf_hub_root: Option<&Path>,
) -> bool {
    match backend_id {
        "qwen3-asr" | "qwen3-forced-aligner" => true,
        "crisperwhisper" => resolve_crisperwhisper_path_with_hf(search_dirs, hf_hub_root).is_some(),
        "moss-transcribe-diarize" => resolve_qwen_model_path_with_hf(
            "MOSS-Transcribe-Diarize",
            "MOSS-Transcribe-Diarize-GGUF",
            "OpenMOSS-Team/MOSS-Transcribe-Diarize",
            search_dirs,
            hf_hub_root,
        )
        .is_some(),
        _ => false,
    }
}

pub fn list_whisper_cpp_bin_models_in_dirs(search_dirs: &[PathBuf]) -> Vec<String> {
    let mut files: Vec<String> = Vec::new();
    for models_dir in search_dirs {
        if !models_dir.is_dir() {
            continue;
        }
        for entry in fs::read_dir(models_dir)
            .ok()
            .into_iter()
            .flatten()
            .flatten()
        {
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

pub fn inspect_audiocpp_asr_models_in_dirs_with_hf(
    search_dirs: &[PathBuf],
    hf_hub_root: Option<&Path>,
) -> Vec<AudioCppAsrEntry> {
    let qwen_path = resolve_qwen_model_path_with_hf(
        "Qwen3-ASR-0.6B",
        "Qwen3-ASR-0.6B-GGUF",
        "Qwen/Qwen3-ASR-0.6B",
        search_dirs,
        hf_hub_root,
    );
    let qwen17b_path = resolve_qwen_model_path_with_hf(
        "Qwen3-ASR-1.7B",
        "Qwen3-ASR-1.7B-GGUF",
        "Qwen/Qwen3-ASR-1.7B",
        search_dirs,
        hf_hub_root,
    );
    let crisper_path = resolve_crisperwhisper_path_with_hf(search_dirs, hf_hub_root);
    let moss_path = resolve_qwen_model_path_with_hf(
        "MOSS-Transcribe-Diarize",
        "MOSS-Transcribe-Diarize-GGUF",
        "OpenMOSS-Team/MOSS-Transcribe-Diarize",
        search_dirs,
        hf_hub_root,
    );
    let align_path = resolve_qwen_model_path_with_hf(
        "Qwen3-ForcedAligner-0.6B",
        "Qwen3-ForcedAligner-0.6B-GGUF",
        "Qwen/Qwen3-ForcedAligner-0.6B",
        search_dirs,
        hf_hub_root,
    );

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
        AudioCppAsrEntry {
            model_id: "moss-transcribe-diarize".to_string(),
            display_name: "MOSS Transcribe-Diarize 0.9B (local)".to_string(),
            local_ready: moss_path.is_some(),
            resolved_path: moss_path
                .map(|p| format_config_path(&p))
                .unwrap_or_else(|| "models/MOSS-Transcribe-Diarize-GGUF".to_string()),
        },
    ]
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
    ) -> Result<crate::runtime_models::PythonSetupStatus, String> {
        let current = self.status()?;
        if current.running {
            return Ok(current);
        }

        let root = crate::runtime_models::find_project_root()?;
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
            command.env(
                "AUDIOCPP_TARGET_DIR",
                app_data.join("bin").join("audio-cpp"),
            );
            command.env(
                "AUDIOCPP_TEMP_DIR",
                std::env::temp_dir().join("visiglot-audiocpp-tmp"),
            );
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

    pub fn status(&mut self) -> Result<crate::runtime_models::PythonSetupStatus, String> {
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
            .map(|value| crate::runtime_models::tail_text(&value, 12_000))
            .unwrap_or_default();
        Ok(crate::runtime_models::PythonSetupStatus {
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
        for entry in fs::read_dir(&drama_dir)
            .ok()
            .into_iter()
            .flatten()
            .flatten()
        {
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

pub fn list_drama3_gguf_models_in_dirs(search_dirs: &[PathBuf]) -> Vec<String> {
    inspect_drama3_gguf_models_in_dirs(search_dirs)
        .into_iter()
        .map(|entry| entry.file_name)
        .collect()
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

pub fn build_server_config_for_search_dirs_with_hf(
    port: u16,
    backend: &str,
    search_dirs: &[PathBuf],
    hf_hub_root: Option<&Path>,
    cpu_expert_layers: Option<u32>,
    drama_model: Option<&str>,
) -> serde_json::Value {
    build_server_config_for_search_dirs_with_hf_and_limits(
        port,
        backend,
        search_dirs,
        hf_hub_root,
        cpu_expert_layers,
        drama_model,
        None,
    )
}

pub fn build_server_config_for_search_dirs_with_hf_and_limits(
    port: u16,
    backend: &str,
    search_dirs: &[PathBuf],
    hf_hub_root: Option<&Path>,
    cpu_expert_layers: Option<u32>,
    drama_model: Option<&str>,
    max_loaded_models: Option<u32>,
) -> serde_json::Value {
    if let Some(first) = search_dirs.first() {
        log::info!(
            "audio.cpp using models search dirs (primary: {})",
            first.display()
        );
    }
    let mut model_entries = Vec::new();

    let qwen_path = resolve_qwen_model_path_with_hf(
        "Qwen3-ASR-0.6B",
        "Qwen3-ASR-0.6B-GGUF",
        "Qwen/Qwen3-ASR-0.6B",
        search_dirs,
        hf_hub_root,
    );
    model_entries.push(json!({
        "id": "qwen3-asr",
        "family": "qwen3_asr",
        "path": qwen_path.as_deref().map(format_config_path).unwrap_or_else(|| "Qwen/Qwen3-ASR-0.6B".to_string()),
        "task": "asr",
        "mode": "offline"
    }));
    let qwen_17b_path = resolve_qwen_model_path_with_hf(
        "Qwen3-ASR-1.7B",
        "Qwen3-ASR-1.7B-GGUF",
        "Qwen/Qwen3-ASR-1.7B",
        search_dirs,
        hf_hub_root,
    );
    model_entries.push(json!({
        "id": "qwen3-asr-1.7b",
        "family": "qwen3_asr",
        "path": qwen_17b_path.as_deref().map(format_config_path).unwrap_or_else(|| "Qwen/Qwen3-ASR-1.7B".to_string()),
        "task": "asr",
        "mode": "offline"
    }));

    if let Some(crisper_path) = resolve_crisperwhisper_path_with_hf(search_dirs, hf_hub_root) {
        model_entries.push(json!({
            "id": "crisperwhisper",
            "family": "crisperwhisper",
            "path": format_config_path(&crisper_path),
            "task": "asr",
            "mode": "offline"
        }));
    }

    if let Some(moss_path) = resolve_qwen_model_path_with_hf(
        "MOSS-Transcribe-Diarize",
        "MOSS-Transcribe-Diarize-GGUF",
        "OpenMOSS-Team/MOSS-Transcribe-Diarize",
        search_dirs,
        hf_hub_root,
    ) {
        model_entries.push(json!({
            "id": "moss-transcribe-diarize",
            "family": "moss_transcribe_diarize",
            "path": format_config_path(&moss_path),
            "task": "asr",
            "mode": "offline"
        }));
    }

    let align_path = resolve_qwen_model_path_with_hf(
        "Qwen3-ForcedAligner-0.6B",
        "Qwen3-ForcedAligner-0.6B-GGUF",
        "Qwen/Qwen3-ForcedAligner-0.6B",
        search_dirs,
        hf_hub_root,
    );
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

    if let Some(dots_path) =
        resolve_audiocpp_tts_path_with_hf("dots-tts", "", search_dirs, hf_hub_root)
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

    if let Some(fish_path) =
        resolve_audiocpp_tts_path_with_hf("fish-speech", "", search_dirs, hf_hub_root)
    {
        model_entries.push(json!({
            "id": "fish-speech",
            "family": "fish_audio",
            "path": format_config_path(&fish_path),
            "task": "tts",
            "mode": "offline"
        }));
    }

    if let Some(vox_path) =
        resolve_audiocpp_tts_path_with_hf("voxcpm", "", search_dirs, hf_hub_root)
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

    for spec in AUDIOCPP_EXTRA_TTS_MODELS
        .iter()
        .chain(AUDIOCPP_GEN_MODELS.iter())
    {
        if let Some((models_dir, model_path)) = search_dirs.iter().find_map(|dir| {
            resolve_local_audiocpp_tts_path(spec.id, dir).map(|path| (dir, path))
        }) {
            let mut entry = json!({
                "id": spec.id,
                "family": spec.family,
                "path": format_config_path(&model_path),
                "task": spec.task,
                "mode": "offline",
                "threads": threads
            });
            if spec.id == "f5-tts"
                && model_path
                    .extension()
                    .and_then(|e| e.to_str())
                    .is_some_and(|e| e.eq_ignore_ascii_case("safetensors"))
                && let Some((_, Some(vocos_path))) =
                    resolve_f5_tts_safetensors_and_vocos(models_dir)
            {
                entry["session_options"] = json!({
                    "f5_tts.vocos_path": format_config_path(&vocos_path)
                });
            }
            // MOSS-TTS-Nano q8_0 drifts numerically on CUDA/HIP between batched prefill and decode.
            // Force f16 weight storage on non-CPU backends (+~100 MB VRAM) to avoid repeat loops.
            if spec.id == "moss-tts-nano" && backend != "cpu" {
                entry["session_options"] = json!({
                    "moss_tts_nano.weight_type": "f16"
                });
            }
            model_entries.push(entry);
        }
    }

    for spec in AUDIOCPP_ENHANCE_MODELS {
        if let Some(model_path) = search_dirs
            .iter()
            .find_map(|models_dir| resolve_local_audiocpp_enhance_path(spec, models_dir))
        {
            model_entries.push(json!({
                "id": spec.id,
                "family": spec.family,
                "path": format_config_path(&model_path),
                "task": spec.task,
                "mode": "offline",
                "threads": threads
            }));
        }
    }

    if let Some(flamingo_path) = search_dirs
        .iter()
        .find_map(|models_dir| find_first_gguf(&models_dir.join("Audio-Flamingo-GGUF")))
    {
        model_entries.push(json!({
            "id": "audio-flamingo",
            "family": "audio_flamingo",
            "path": format_config_path(&flamingo_path),
            "task": "asr",
            "mode": "offline",
            "threads": threads
        }));
    }

    json!({
        "host": "127.0.0.1",
        "port": port,
        "backend": backend,
        "threads": threads,
        "lazy_load": true,
        "max_loaded_models": max_loaded_models.unwrap_or(2).clamp(1, 4),
        "models": model_entries
    })
}

pub struct AudioCppSpawnOptions<'a> {
    pub binary_path: &'a Path,
    pub port: u16,
    pub backend: &'a str,
    pub search_dirs: &'a [PathBuf],
    pub hf_hub_root: Option<&'a Path>,
    pub cpu_expert_layers: Option<u32>,
    pub drama_model: Option<&'a str>,
    pub device_id: Option<i32>,
    pub max_loaded_models: Option<u32>,
    pub idle_unload_ms: Option<u64>,
    pub lora_family: Option<&'a str>,
    pub lora_path: Option<&'a str>,
    pub lora_scale: Option<f32>,
    pub telemetry: Option<super::telemetry::AudioCppTelemetry>,
}

/// Injects `session_options` (`<family>.lora` and `<family>.lora_scale`) into the matching model
/// entry of `server.json` because `audio.cpp` v0.9.9 loads non-Drama3 LoRA adapters at session init.
pub(crate) fn apply_lora_session_options(
    config_json: &mut serde_json::Value,
    lora_family: Option<&str>,
    lora_path: Option<&str>,
    lora_scale: Option<f32>,
) {
    let (Some(family), Some(path)) = (
        lora_family.map(str::trim).filter(|s| !s.is_empty()),
        lora_path.map(str::trim).filter(|s| !s.is_empty()),
    ) else {
        return;
    };
    let Some(models) = config_json
        .get_mut("models")
        .and_then(serde_json::Value::as_array_mut)
    else {
        return;
    };

    for entry in models {
        let entry_family = entry
            .get("family")
            .and_then(serde_json::Value::as_str)
            .unwrap_or_default();
        if entry_family != family {
            continue;
        }
        let mut session_opts = entry
            .get("session_options")
            .and_then(serde_json::Value::as_object)
            .cloned()
            .unwrap_or_default();
        let (path_key, scale_key) = if family == "yue2" {
            (format!("{family}.ar_lora"), format!("{family}.ar_lora_scale"))
        } else {
            (format!("{family}.lora"), format!("{family}.lora_scale"))
        };
        session_opts.insert(path_key, json!(path));
        if let Some(scale) = lora_scale.filter(|v| v.is_finite() && *v > 0.0) {
            session_opts.insert(scale_key, json!(scale));
        }
        entry["session_options"] = serde_json::Value::Object(session_opts);
    }
}

pub fn spawn_audiocpp_server_with_dirs_and_hf(
    opts: AudioCppSpawnOptions<'_>,
) -> Result<ActiveAudioCppProcess, String> {
    let AudioCppSpawnOptions {
        binary_path,
        port,
        backend,
        search_dirs,
        hf_hub_root,
        cpu_expert_layers,
        drama_model,
        device_id,
        max_loaded_models,
        idle_unload_ms,
        lora_family,
        lora_path,
        lora_scale,
        telemetry,
    } = opts;
    if let Some(vox_path) =
        resolve_audiocpp_tts_path_with_hf("voxcpm", "", search_dirs, hf_hub_root)
        && vox_path.is_dir()
        && vox_path.join("audiovae.pth").is_file()
    {
        super::pth_converter::ensure_audiovae_safetensors(&vox_path)
            .map_err(|e| format!("Failed preparing VoxCPM2 AudioVAE safetensors: {e}"))?;
    }
    if let Some(dots_path) =
        resolve_audiocpp_tts_path_with_hf("dots-tts", "", search_dirs, hf_hub_root)
        && dots_path.is_dir()
        && dots_path.join("latent_stats.pt").is_file()
    {
        super::pth_converter::ensure_dots_latent_stats_safetensors(&dots_path)
            .map_err(|e| format!("Failed preparing dots.tts latent_stats safetensors: {e}"))?;
    }

    let temp_dir = std::env::temp_dir();
    let config_path = temp_dir.join(format!("audiocpp-server-{port}.json"));

    let mut config_json = build_server_config_for_search_dirs_with_hf_and_limits(
        port,
        backend,
        search_dirs,
        hf_hub_root,
        cpu_expert_layers,
        drama_model,
        max_loaded_models,
    );
    apply_lora_session_options(&mut config_json, lora_family, lora_path, lora_scale);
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
        .arg(threads.to_string());
    let effective_idle_ms = idle_unload_ms.unwrap_or(300_000);
    if effective_idle_ms > 0 {
        command
            .arg("--idle-unload-ms")
            .arg(effective_idle_ms.to_string());
    }
    command
        .arg("--no-ui")
        .arg("--log")
        .arg("--load-progress")
        .arg("1");
    if backend != "cpu"
        && let Some(dev) = device_id.filter(|d| *d >= 0)
    {
        command.arg("--device").arg(dev.to_string());
    }
    let mut child = command
        .current_dir(bin_dir)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Failed to spawn audio.cpp server process: {e}"))?;

    if let Some(stdout) = child.stdout.take() {
        let tel = telemetry.clone();
        std::thread::spawn(move || {
            use std::io::{BufRead, BufReader};
            let reader = BufReader::new(stdout);
            for line in reader.lines().map_while(Result::ok) {
                let promote = tel.as_ref().is_some_and(|t| t.ingest_log_line(&line));
                if promote {
                    log::info!("[audiocpp] {}", line);
                } else {
                    log::debug!("[audiocpp] {}", line);
                }
            }
        });
    }

    if let Some(stderr) = child.stderr.take() {
        let tel = telemetry;
        std::thread::spawn(move || {
            use std::io::{BufRead, BufReader};
            let reader = BufReader::new(stderr);
            for line in reader.lines().map_while(Result::ok) {
                if let Some(ref t) = tel {
                    let promote = t.ingest_log_line(&line);
                    if promote {
                        log::info!("[audiocpp] {}", line);
                    } else {
                        log::debug!("[audiocpp] {}", line);
                    }
                } else {
                    log::info!("[audiocpp] {}", line);
                }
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
        if let Ok(resp) = client.get(&health_url).send().await
            && resp.status().is_success()
        {
            log::info!("audio.cpp server is healthy on port {port}");
            return Ok(());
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

        let config = build_server_config_for_search_dirs_with_hf(
            59999,
            "cuda",
            &[temp.path().to_path_buf()],
            None,
            Some(24),
            None,
        );
        let models = config["models"].as_array().expect("models should be array");
        let drama = models
            .iter()
            .find(|m| m["id"] == "drama-3")
            .expect("drama-3");
        assert_eq!(drama["options"]["cpu_expert_layers"], 24);
    }

    #[test]
    fn test_has_local_tts_model_detects_gguf_and_model_dirs() {
        let temp = tempfile::tempdir().expect("temp project");
        let models_dir = temp.path();
        let search_dirs = vec![models_dir.to_path_buf()];
        assert!(has_local_tts_model_in_dirs_with_hf(
            "audiocpp",
            "drama-3",
            &search_dirs,
            None
        ));
        assert!(!has_local_tts_model_in_dirs_with_hf(
            "dots-tts",
            "dots-studio/dots.tts-mf",
            &search_dirs,
            None
        ));
        assert!(!has_local_tts_model_in_dirs_with_hf(
            "fish-speech",
            "fishaudio/s2-pro",
            &search_dirs,
            None
        ));
        assert!(!has_local_tts_model_in_dirs_with_hf(
            "voxcpm",
            "openbmb/VoxCPM2",
            &search_dirs,
            None
        ));

        let gguf = models_dir.join("custom-dots.gguf");
        fs::write(&gguf, b"GGUF").expect("write gguf marker");
        assert!(has_local_tts_model_in_dirs_with_hf(
            "dots-tts",
            &gguf.to_string_lossy(),
            &search_dirs,
            None
        ));

        fs::create_dir_all(models_dir.join("VoxCPM2")).expect("create VoxCPM2 dir");
        assert!(has_local_tts_model_in_dirs_with_hf(
            "voxcpm",
            "openbmb/VoxCPM2",
            &search_dirs,
            None
        ));
        let fish_gguf_dir = models_dir.join("Fish-Audio-S2-Pro-GGUF");
        fs::create_dir_all(&fish_gguf_dir).expect("create fish gguf dir");
        fs::write(fish_gguf_dir.join("s2-pro-q8_0.gguf"), b"GGUF").expect("write fish gguf");
        assert!(has_local_tts_model_in_dirs_with_hf(
            "fish-speech",
            "fishaudio/s2-pro",
            &search_dirs,
            None
        ));

        let drama_dir = models_dir.join("Drama-3-GGUF");
        fs::create_dir_all(&drama_dir).expect("create drama dir");
        fs::write(drama_dir.join("drama-3-q4_k_m.gguf"), b"GGUF").expect("write q4");
        fs::write(drama_dir.join("drama-3-q8_0.gguf"), b"GGUF").expect("write q8");
        assert_eq!(
            list_drama3_gguf_models_in_dirs(&search_dirs),
            vec![
                "drama-3-q4_k_m.gguf".to_string(),
                "drama-3-q8_0.gguf".to_string()
            ]
        );

        let custom_config = build_server_config_for_search_dirs_with_hf(
            59999,
            "vulkan",
            &search_dirs,
            None,
            None,
            Some("drama-3-q8_0.gguf"),
        );
        assert_eq!(custom_config["backend"], "vulkan");
        let drama_entry = custom_config["models"]
            .as_array()
            .unwrap()
            .iter()
            .find(|m| m["id"] == "drama-3")
            .expect("drama-3 entry");
        assert!(
            drama_entry["path"]
                .as_str()
                .unwrap()
                .ends_with("drama-3-q8_0.gguf")
        );
    }

    #[test]
    fn test_has_local_asr_model_checks_crisperwhisper_and_whisper() {
        let temp = tempfile::tempdir().expect("temp models");
        let models = temp.path();
        let search_dirs = vec![models.to_path_buf()];

        assert!(has_local_asr_model_in_dirs_with_hf(
            "qwen3-asr",
            &search_dirs,
            None
        ));
        assert!(!has_local_asr_model_in_dirs_with_hf(
            "whisper",
            &search_dirs,
            None
        ));
        assert!(!has_local_asr_model_in_dirs_with_hf(
            "crisperwhisper",
            &search_dirs,
            None
        ));

        fs::write(models.join("ggml-base.bin"), b"ggml").expect("write incompatible whisper ggml");
        assert!(!has_local_asr_model_in_dirs_with_hf(
            "whisper",
            &search_dirs,
            None
        ));

        fs::create_dir_all(models.join("CrisperWhisper")).expect("create crisper dir");
        assert!(has_local_asr_model_in_dirs_with_hf(
            "crisperwhisper",
            &search_dirs,
            None
        ));

        let config = build_server_config_for_search_dirs_with_hf(
            59999,
            "cuda",
            &search_dirs,
            None,
            None,
            None,
        );
        let registered = config["models"].as_array().expect("models array");
        assert!(registered.iter().any(|m| m["id"] == "crisperwhisper"));
        assert!(has_local_asr_model_in_dirs_with_hf(
            "qwen3-forced-aligner",
            &search_dirs,
            None
        ));
        assert_eq!(
            list_whisper_cpp_bin_models_in_dirs(&search_dirs),
            vec!["ggml-base.bin".to_string()]
        );
    }

    #[test]
    fn test_extra_audiocpp_tts_gen_and_moss_registration() {
        let temp = tempfile::tempdir().expect("temp models");
        let models = temp.path();
        let search_dirs = vec![models.to_path_buf()];

        let fixtures = [
            (
                "Kokoro-82M-GGUF",
                "kokoro-82m-multilingual-q8_0.gguf",
                "kokoro-82m-multilingual",
                "kokoro_tts",
                "tts",
            ),
            (
                "Qwen3-TTS-12Hz-1.7B-Base-GGUF",
                "qwen3-tts-12hz-1.7b-base-q8_0_v2.gguf",
                "qwen3-tts-1.7b-base",
                "qwen3_tts",
                "tts",
            ),
            (
                "Chatterbox-GGUF",
                "chatterbox-q8_0.gguf",
                "chatterbox",
                "chatterbox",
                "tts",
            ),
            (
                "OmniVoice-GGUF",
                "omnivoice-q8_0.gguf",
                "omnivoice",
                "omnivoice",
                "tts",
            ),
            (
                "KugelAudio-0-Open-GGUF",
                "kugelaudio-0-open-q8_0.gguf",
                "kugelaudio-0-open",
                "kugelaudio",
                "tts",
            ),
            (
                "MOSS-TTS-Local-v1.5-GGUF",
                "moss-tts-local-v1.5-q8_0.gguf",
                "moss-tts-local-v1.5",
                "moss_tts_local",
                "tts",
            ),
            (
                "Audio8-TTS-Realistic-0.6B-GGUF",
                "audio8-tts-realistic-0.6b-q8_0.gguf",
                "audio8-tts",
                "audio8_tts",
                "tts",
            ),
            (
                "MOSS-TTS-Nano-100M-GGUF",
                "moss-tts-nano-100m-bf16.gguf",
                "moss-tts-nano",
                "moss_tts_nano",
                "tts",
            ),
            (
                "FireRedTTS3-Base-GGUF",
                "fireredtts3-base-q8_0.gguf",
                "fireredtts3",
                "fireredtts3",
                "clon",
            ),
            (
                "FireRedTTS3-Instruct-GGUF",
                "fireredtts3-instruct-q8_0.gguf",
                "fireredtts3-instruct",
                "fireredtts3",
                "tts",
            ),
            (
                "Stable-Audio-3-Small-SFX-GGUF",
                "stable-audio-3-small-sfx-q8_0.gguf",
                "stable-audio-3-small-sfx",
                "stable_audio",
                "gen",
            ),
            (
                "MOSS-Transcribe-Diarize-GGUF",
                "moss-transcribe-diarize-q8_0.gguf",
                "moss-transcribe-diarize",
                "moss_transcribe_diarize",
                "asr",
            ),
            (
                "MossFormer2-GGUF",
                "mossformer2-se-48k-f32.gguf",
                "mossformer2-se-48k",
                "mossformer2",
                "s2s",
            ),
            (
                "MossFormer2-GGUF",
                "mossformer2-sr-48k-f16.gguf",
                "mossformer2-sr-48k",
                "mossformer2",
                "s2s",
            ),
            (
                "MossFormer2-GGUF",
                "mossformer2-ss-16k-f16.gguf",
                "mossformer2-ss-16k",
                "mossformer2",
                "sep",
            ),
            (
                "ZONOS3-Mini-GGUF",
                "backbone-ptq.gguf",
                "zonos3-mini",
                "zonos3",
                "tts",
            ),
            (
                "DBS-GGUF",
                "dbs-tiger-dnr-f32.gguf",
                "dbs-tiger-dnr",
                "dbs",
                "sep",
            ),
            (
                "DBS-GGUF",
                "dbs-bsrnn-dnr-f32.gguf",
                "dbs-bsrnn-dnr",
                "dbs",
                "sep",
            ),
            (
                "BS-RoFormer-ep368-GGUF",
                "bs-roformer-ep368-q8_0.gguf",
                "bs-roformer-ep368",
                "bs_roformer",
                "sep",
            ),
            (
                "Mel-Band-RoFormer-GGUF",
                "mel-band-roformer-q8_0.gguf",
                "mel-band-roformer",
                "mel_band_roformer",
                "sep",
            ),
            (
                "DialogueSidon2-GGUF",
                "dialogue-sidon2-q8_0.gguf",
                "dialogue-sidon2",
                "dialogue_sidon2",
                "sep",
            ),
            (
                "Overtone-GGUF",
                "overtone-base-f16.gguf",
                "overtone-base",
                "overtone",
                "s2s",
            ),
            (
                "Overtone-GGUF",
                "overtone-small-f16.gguf",
                "overtone-small",
                "overtone",
                "s2s",
            ),
            (
                "WeSpeaker-ResNet34-LM-GGUF",
                "wespeaker-resnet34-lm-f32.gguf",
                "wespeaker-resnet34-lm",
                "wespeaker",
                "spk",
            ),
            (
                "ReDimNet2-Plus-LMFT-GGUF",
                "redimnet2-plus-lmft-f32.gguf",
                "redimnet2-plus-lmft",
                "redimnet",
                "spk",
            ),
        ];
        for (dir, file, _, _, _) in fixtures {
            let p = models.join(dir);
            fs::create_dir_all(&p).unwrap();
            fs::write(p.join(file), b"GGUF").unwrap();
        }

        let cfg = build_server_config_for_search_dirs_with_hf(
            59999,
            "cuda",
            &search_dirs,
            None,
            None,
            None,
        );
        let registered = cfg["models"].as_array().unwrap();
        for (_, _, id, family, task) in fixtures {
            let entry = registered
                .iter()
                .find(|m| m["id"] == id)
                .unwrap_or_else(|| panic!("missing {id}"));
            assert_eq!(entry["family"], family);
            assert_eq!(entry["task"], task);
        }
        assert!(has_local_tts_model_in_dirs_with_hf(
            "audiocpp",
            "kokoro-82m-multilingual",
            &search_dirs,
            None
        ));
        assert_eq!(
            resolve_audiocpp_extra_tts_id("hexgrad/Kokoro-82M"),
            Some("kokoro-82m-multilingual")
        );
        assert!(has_local_tts_model_in_dirs_with_hf(
            "audiocpp",
            "kugelaudio-0-open",
            &search_dirs,
            None
        ));
        assert_eq!(
            resolve_audiocpp_extra_tts_id("kugelaudio/kugelaudio-0-open"),
            Some("kugelaudio-0-open")
        );
        assert!(has_local_tts_model_in_dirs_with_hf(
            "audiocpp",
            "moss-tts-local-v1.5",
            &search_dirs,
            None
        ));
        assert_eq!(
            resolve_audiocpp_extra_tts_id("OpenMOSS-Team/MOSS-TTS-Local-Transformer-v1.5"),
            Some("moss-tts-local-v1.5")
        );
        let moss_nano = registered
            .iter()
            .find(|m| m["id"] == "moss-tts-nano")
            .expect("moss-tts-nano registered");
        assert_eq!(moss_nano["session_options"]["moss_tts_nano.weight_type"], "f16");
        assert_eq!(
            resolve_audiocpp_extra_tts_id("Edge0/Audio8-TTS-Realistic-Air"),
            Some("audio8-tts")
        );
        assert_eq!(
            resolve_audiocpp_extra_tts_id("OpenMOSS-Team/MOSS-TTS-Nano-100M"),
            Some("moss-tts-nano")
        );
        assert_eq!(
            resolve_audiocpp_extra_tts_id("FireRedTeam/FireRedTTS3"),
            Some("fireredtts3")
        );
        assert_eq!(
            resolve_audiocpp_extra_tts_id("FireRedTeam/FireRedTTS3-Instruct"),
            Some("fireredtts3-instruct")
        );
        assert!(has_local_tts_model_in_dirs_with_hf(
            "audiocpp",
            "zonos3-mini",
            &search_dirs,
            None
        ));
        assert_eq!(
            resolve_audiocpp_extra_tts_id("Zyphra/ZONOS3-Mini"),
            Some("zonos3-mini")
        );
        assert!(!has_local_tts_model_in_dirs_with_hf(
            "audiocpp",
            "qwen3-tts-0.6b-base",
            &search_dirs,
            None
        ));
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
        let asr = inspect_audiocpp_asr_models_in_dirs_with_hf(&dirs, None);
        let qwen = asr
            .iter()
            .find(|e| e.model_id == "qwen3-asr")
            .expect("qwen3-asr");
        assert!(qwen.local_ready);
    }

    #[test]
    fn test_hf_hub_cache_discovery_for_voxcpm_crisperwhisper_and_fish_diagnostic() {
        let temp = tempfile::tempdir().expect("temp root");
        let models_dir = temp.path().join("models");
        fs::create_dir_all(&models_dir).expect("models dir");
        let hf_hub = temp.path().join("hf").join("hub");

        // 1. VoxCPM2 in HF cache with model.safetensors + audiovae.pth
        let vox_snap = hf_hub
            .join("models--openbmb--VoxCPM2")
            .join("snapshots")
            .join("rev123");
        fs::create_dir_all(&vox_snap).expect("create vox snapshot");
        fs::write(vox_snap.join("model.safetensors"), b"weights").expect("write model");
        fs::write(vox_snap.join("audiovae.pth"), b"pth").expect("write vae");
        fs::create_dir_all(hf_hub.join("models--openbmb--VoxCPM2").join("refs")).expect("vox refs");
        fs::write(
            hf_hub
                .join("models--openbmb--VoxCPM2")
                .join("refs")
                .join("main"),
            b"rev123",
        )
        .expect("vox ref");

        // 2. CrisperWhisper2.0_large in HF cache
        let cw_snap = hf_hub
            .join("models--nyralabs--CrisperWhisper2.0_large")
            .join("snapshots")
            .join("cwrev");
        fs::create_dir_all(&cw_snap).expect("create cw snapshot");
        fs::write(cw_snap.join("model.safetensors"), b"cw").expect("write cw");

        // 3. fishaudio/s2-pro raw HF snapshot (no GGUF / codec.safetensors)
        let fish_snap = hf_hub
            .join("models--fishaudio--s2-pro")
            .join("snapshots")
            .join("fishrev");
        fs::create_dir_all(&fish_snap).expect("create fish snapshot");
        fs::write(fish_snap.join("codec.pth"), b"pth").expect("write fish codec");

        let search_dirs = vec![models_dir];
        assert!(has_local_tts_model_in_dirs_with_hf(
            "voxcpm",
            "openbmb/VoxCPM2",
            &search_dirs,
            Some(&hf_hub),
        ));
        assert!(has_local_asr_model_in_dirs_with_hf(
            "crisperwhisper",
            &search_dirs,
            Some(&hf_hub),
        ));
        assert!(!has_local_tts_model_in_dirs_with_hf(
            "fish-speech",
            "fishaudio/s2-pro",
            &search_dirs,
            Some(&hf_hub),
        ));
        let fish_diag = diagnose_unready_audiocpp_hf_snapshot(
            "fish-speech",
            "fishaudio/s2-pro",
            &search_dirs,
            Some(&hf_hub),
        )
        .expect("should explain fish-speech GGUF requirement");
        assert!(fish_diag.contains("Fish-Audio-S2-Pro-GGUF"));

        let config = build_server_config_for_search_dirs_with_hf(
            59999,
            "cuda",
            &search_dirs,
            Some(&hf_hub),
            None,
            None,
        );
        let registered = config["models"].as_array().expect("models array");
        let vox_entry = registered
            .iter()
            .find(|m| m["id"] == "voxcpm")
            .expect("voxcpm registered in config");
        assert!(
            vox_entry["path"]
                .as_str()
                .unwrap()
                .contains("models--openbmb--VoxCPM2")
        );
        assert!(registered.iter().any(|m| m["id"] == "crisperwhisper"));
    }

    #[test]
    fn format_config_path_strips_verbatim_prefix_and_normalizes_slashes() {
        assert_eq!(
            format_config_path(Path::new(r"\\?\C:\Models\VoxCPM\model.gguf")),
            "C:/Models/VoxCPM/model.gguf"
        );
        assert_eq!(
            format_config_path(Path::new("models/piper/voice.onnx")),
            "models/piper/voice.onnx"
        );
    }

    #[test]
    fn test_build_server_config_clamps_max_loaded_models() {
        let temp = tempfile::tempdir().expect("temp dir");
        let cfg_one = build_server_config_for_search_dirs_with_hf_and_limits(
            59999,
            "cuda",
            &[temp.path().to_path_buf()],
            None,
            None,
            None,
            Some(1),
        );
        assert_eq!(cfg_one["max_loaded_models"], 1);
        let cfg_clamped = build_server_config_for_search_dirs_with_hf_and_limits(
            59999,
            "cuda",
            &[temp.path().to_path_buf()],
            None,
            None,
            None,
            Some(99),
        );
        assert_eq!(cfg_clamped["max_loaded_models"], 4);
    }

    #[test]
    fn apply_lora_session_options_targets_only_matching_family() {
        let mut cfg = json!({
            "models": [
                { "id": "voxcpm", "family": "voxcpm2", "path": "vox.gguf" },
                { "id": "qwen3-asr", "family": "qwen3_asr", "path": "asr.gguf" },
                { "id": "yue2", "family": "yue2", "path": "yue2.gguf" }
            ]
        });
        apply_lora_session_options(
            &mut cfg,
            Some("voxcpm2"),
            Some("C:/voices/hero/lora_weights.safetensors"),
            Some(0.75),
        );
        assert_eq!(
            cfg["models"][0]["session_options"]["voxcpm2.lora"],
            "C:/voices/hero/lora_weights.safetensors"
        );
        assert_eq!(
            cfg["models"][0]["session_options"]["voxcpm2.lora_scale"],
            0.75_f32
        );
        assert!(cfg["models"][1].get("session_options").is_none());

        apply_lora_session_options(
            &mut cfg,
            Some("yue2"),
            Some("C:/music/yue_ar.safetensors"),
            Some(0.6),
        );
        assert_eq!(
            cfg["models"][2]["session_options"]["yue2.ar_lora"],
            "C:/music/yue_ar.safetensors"
        );
        assert_eq!(
            cfg["models"][2]["session_options"]["yue2.ar_lora_scale"],
            0.6_f32
        );
        assert!(cfg["models"][2]["session_options"].get("yue2.lora").is_none());
    }

    #[test]
    fn f5_tts_resolves_direct_safetensors_and_vocos_session_option() {
        let dir = tempfile::tempdir().unwrap();
        let f5_dir = dir.path().join("F5-TTS").join("F5TTS_v1_Base");
        fs::create_dir_all(&f5_dir).unwrap();
        let ckpt = f5_dir.join("model_1250000.safetensors");
        let vocos = f5_dir.join("vocos.safetensors");
        fs::write(&ckpt, b"ST").unwrap();
        fs::write(&vocos, b"VOC").unwrap();

        let cfg = build_server_config_for_search_dirs_with_hf(
            8199,
            "cuda",
            &[dir.path().to_path_buf()],
            None,
            None,
            None,
        );
        let entry = cfg["models"]
            .as_array()
            .unwrap()
            .iter()
            .find(|m| m["id"] == "f5-tts")
            .expect("f5-tts entry");
        assert!(
            entry["path"]
                .as_str()
                .unwrap()
                .ends_with("model_1250000.safetensors")
        );
        assert!(
            entry["session_options"]["f5_tts.vocos_path"]
                .as_str()
                .unwrap()
                .ends_with("vocos.safetensors")
        );

        // When a packed GGUF exists, GGUF takes priority and no external vocos_path is injected.
        let gguf_dir = dir.path().join("F5-TTS-GGUF");
        fs::create_dir_all(&gguf_dir).unwrap();
        fs::write(gguf_dir.join("f5-tts.gguf"), b"GGUF").unwrap();
        let cfg_gguf = build_server_config_for_search_dirs_with_hf(
            8199,
            "cuda",
            &[dir.path().to_path_buf()],
            None,
            None,
            None,
        );
        let entry_gguf = cfg_gguf["models"]
            .as_array()
            .unwrap()
            .iter()
            .find(|m| m["id"] == "f5-tts")
            .expect("f5-tts gguf entry");
        assert!(entry_gguf["path"].as_str().unwrap().ends_with("f5-tts.gguf"));
        assert!(entry_gguf.get("session_options").is_none());
    }
}
