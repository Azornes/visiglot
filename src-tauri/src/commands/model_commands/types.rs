use crate::config::SettingsManager;
use crate::ocr::tool_detection::to_clean_abs_path;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelFileInfo {
    pub file_name: String,
    pub exists: bool,
    pub size_bytes: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelStatus {
    pub engine: String,
    pub model_id: String,
    pub installed: bool,
    pub destination_dir: String,
    pub files: Vec<ModelFileInfo>,
    pub total_size_bytes: u64,
    pub has_binary: bool,
    pub binary_name: Option<String>,
    #[serde(default)]
    pub resolved_binary_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelDownloadProgress {
    pub engine: String,
    pub model_id: String,
    pub file_name: String,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub percent: f32,
    pub status: String, // "downloading" | "extracting" | "completed" | "error"
    pub error: Option<String>,
}

fn match_canonical_engine(clean: &str) -> Option<&'static str> {
    match clean {
        "piper" | "piper_tts" => Some("piper"),
        "pocket" | "pocket_tts" => Some("pocket_tts"),
        "rapid_ocr" | "rapidocr" => Some("rapid_ocr"),
        "pp_ocrv6" | "ppocrv6" | "pp_ocr" => Some("pp_ocrv6"),
        "pp_doclayout" | "doclayout" => Some("pp_doclayout"),
        "mirage" | "mirage_ocr" => Some("mirage"),
        "whistle" | "whistle_stt" | "whistle_speech" => Some("whistle"),
        "transcribe" | "transcribe_cpp" => Some("transcribe"),
        "opus_mt" | "opus_mt_translator" | "opus" => Some("opus_mt"),
        "tesseract" | "tesseract_ocr" => Some("tesseract"),
        "capture2text" | "capture2text_ocr" => Some("capture2text"),
        _ => None,
    }
}

pub fn canonical_engine_name(engine: &str) -> &'static str {
    let clean = engine.trim().to_lowercase();
    match_canonical_engine(&clean).unwrap_or("models")
}

pub fn resolve_engine_models_dir(engine: &str, settings_manager: &SettingsManager) -> PathBuf {
    let app_settings = settings_manager.get();
    let canonical = engine.trim().to_lowercase();
    let c_engine = match_canonical_engine(&canonical).unwrap_or(canonical.as_str());

    // 0. Sprawdź ujednolicony magazyn konfiguracji wtyczek (plugin_configs) - tylko klucze katalogów
    let plugin_ids_to_check: &[&str] = match c_engine {
        "piper" => &["piper_tts", "piper"],
        "pocket_tts" => &["pocket_tts", "pocket"],
        "rapid_ocr" => &["rapid_ocr", "rapidocr"],
        "pp_ocrv6" => &["pp_ocrv6", "ppocrv6"],
        "pp_doclayout" => &["pp_doclayout", "doclayout"],
        "mirage" => &["mirage_ocr", "mirage"],
        "whistle" => &["whistle_speech", "whistle_stt", "whistle"],
        "opus_mt" => &["opus_mt_translator", "opus_mt", "opus"],
        "tesseract" => &["tesseract_ocr", "tesseract"],
        "capture2text" => &["capture2text_ocr", "capture2text"],
        _ => &[c_engine],
    };
    for pid in plugin_ids_to_check {
        if let Some(serde_json::Value::Object(map)) = app_settings.plugin_configs.get(*pid) {
            for key in &["models_dir", "models_path", "model_dir"] {
                if let Some(s) = map.get(*key).and_then(|v| v.as_str()) {
                    let trimmed = s.trim();
                    if !trimmed.is_empty() {
                        return PathBuf::from(trimmed);
                    }
                }
            }
        }
    }

    // 1. Sprawdź specyficzny katalog w ustawieniach (override użytkownika)
    let user_override = match c_engine {
        "piper" => app_settings.tts.piper_models_dir.trim(),
        "pocket_tts" => app_settings.tts.pocket_models_dir.trim(),
        "rapid_ocr" => app_settings.ocr.rapid_ocr_models_dir.trim(),
        "pp_ocrv6" => app_settings.ocr.pp_ocrv6_models_dir.trim(),
        "opus_mt" => app_settings.translation.opus_models_dir.trim(),
        "whistle" => app_settings.speech.whistle_models_dir.trim(),
        "transcribe" => app_settings.speech.local_asr_models_dir.trim(),
        _ => "",
    };
    if !user_override.is_empty() {
        return PathBuf::from(user_override);
    }

    // 2. Jeśli zdefiniowano globalny katalog modeli, sprawdź go
    let global_dir = app_settings.global_models_dir.trim();
    if !global_dir.is_empty() {
        let candidate = PathBuf::from(global_dir).join(c_engine);
        if candidate.exists() {
            return candidate;
        }
    }

    // 2b. Sprawdź dodatkowe katalogi modeli skonfigurowane przez użytkownika
    for extra_dir in &app_settings.extra_models_dirs {
        let trimmed = extra_dir.trim();
        if trimmed.is_empty() {
            continue;
        }
        let base = PathBuf::from(trimmed);
        let direct_candidate = base.join(c_engine);
        if direct_candidate.exists() {
            return direct_candidate;
        }
        let nested_candidate = base.join("models").join(c_engine);
        if nested_candidate.exists() {
            return nested_candidate;
        }
    }

    // 3. Sprawdź standardowe katalogi lokalne obok aplikacji
    let local_candidates = [
        PathBuf::from(format!("models/{}", c_engine)),
        PathBuf::from(format!("src-tauri/models/{}", c_engine)),
        PathBuf::from(format!("models/tts/{}", c_engine)),
        PathBuf::from(format!("../models/{}", c_engine)),
        PathBuf::from(format!("plugins/{}", c_engine)),
    ];
    for c in &local_candidates {
        if c.exists() {
            return c.clone();
        }
    }

    // 4. Sprawdź AppData użytkownika (%LOCALAPPDATA%/visiglot/models/{engine})
    if let Some(local_data) = dirs::data_local_dir() {
        let appdata_candidate = local_data.join("visiglot").join("models").join(c_engine);
        if appdata_candidate.exists() {
            return appdata_candidate;
        }
    }

    // 5. Fallback: jeśli ustawiono globalny katalog, twórz w nim podfolder; w przeciwnym razie w models/{engine}
    if !global_dir.is_empty() {
        PathBuf::from(global_dir).join(c_engine)
    } else {
        PathBuf::from("models").join(c_engine)
    }
}

/// Checks whether a PP-OCRv6 detection model for `raw_tier` exists in `custom_models_dir`
/// or any standard PP-OCRv6 model directory.
pub fn has_ppocrv6_det_in_config(custom_models_dir: &str, raw_tier: &str) -> bool {
    let assets = ocr_translator_sdk::ppocrv6_asset_names(raw_tier);
    let has_det = |dir: &Path| {
        assets
            .det_candidates
            .iter()
            .any(|name| dir.join(name).is_file())
    };

    let trimmed = custom_models_dir.trim();
    if !trimmed.is_empty() && has_det(Path::new(trimmed)) {
        return true;
    }

    let candidate_dirs = [
        PathBuf::from("models/pp_ocrv6"),
        PathBuf::from("src-tauri/models/pp_ocrv6"),
    ];
    if candidate_dirs.iter().any(|d| has_det(d)) {
        return true;
    }

    dirs::data_local_dir()
        .map(|d| has_det(&d.join("visiglot").join("models").join("pp_ocrv6")))
        .unwrap_or(false)
}

pub(super) fn sync_ocr_exe_path_in_settings(
    settings_manager: &SettingsManager,
    plugin_id: &str,
    exe_path: &Path,
) -> String {
    let clean_str = to_clean_abs_path(exe_path).to_string_lossy().to_string();
    let _ = settings_manager.update(|s| {
        match plugin_id {
            "tesseract_ocr" => s.ocr.tesseract_exe_path = clean_str.clone(),
            "capture2text_ocr" => s.ocr.capture2text_exe_path = clean_str.clone(),
            _ => {}
        }
        let entry = s
            .plugin_configs
            .entry(plugin_id.to_string())
            .or_insert_with(|| serde_json::Value::Object(serde_json::Map::new()));
        if let serde_json::Value::Object(map) = entry {
            map.insert(
                "executable_path".to_string(),
                serde_json::Value::String(clean_str.clone()),
            );
        }
    });
    clean_str
}

pub(super) fn calculate_dir_size_bounded(dir: &Path, depth: u8) -> u64 {
    if depth == 0 || !dir.is_dir() {
        return 0;
    }
    let mut total = 0u64;
    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_file() {
                total += p.metadata().map(|m| m.len()).unwrap_or(0);
            } else if p.is_dir() {
                total += calculate_dir_size_bounded(&p, depth - 1);
            }
        }
    }
    total
}

pub(super) fn calculate_tool_size(exe_path: &Path, marker: &str) -> u64 {
    if let Some(parent) = exe_path.parent() {
        let name_lower = parent
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .to_lowercase();
        if name_lower.contains(marker) {
            let sum = calculate_dir_size_bounded(parent, 3);
            if sum > 0 {
                return sum;
            }
        }
    }
    exe_path.metadata().map(|m| m.len()).unwrap_or(0)
}

/// Helper extracting parts of Piper voice name:
/// np. "pl_PL-darkman-medium" -> (lang: "pl", locale: "pl_PL", name: "darkman", quality: "medium")
pub fn parse_piper_voice_id(model_id: &str) -> (String, String, String, String) {
    let clean = model_id.trim();
    let parts: Vec<&str> = clean.split('-').collect();

    if parts.len() >= 3 {
        let locale = parts[0];
        let name = parts[1];
        let quality = parts[2];
        let lang = locale.split('_').next().unwrap_or("pl");
        (lang.to_string(), locale.to_string(), name.to_string(), quality.to_string())
    } else {
        // Fallback for non-standard IDs
        ("pl".to_string(), "pl_PL".to_string(), clean.to_string(), "medium".to_string())
    }
}

pub fn check_file_info(path: &Path) -> ModelFileInfo {
    let exists = path.is_file();
    let size_bytes = if exists {
        path.metadata().ok().map(|m| m.len())
    } else {
        None
    };
    ModelFileInfo {
        file_name: path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .to_string(),
        exists,
        size_bytes,
    }
}

pub fn resolve_opus_pair(model_id: &str, settings_manager: &SettingsManager) -> String {
    let trimmed = model_id.trim();
    if !trimmed.is_empty() && trimmed != "opus-mt" && trimmed != "dynamic_pair" {
        return trimmed.to_lowercase();
    }
    let s = settings_manager.get();
    if let Some(serde_json::Value::Object(map)) = s.plugin_configs.get("opus_mt_translator") {
        if let Some(val) = map.get("pair").and_then(|v| v.as_str()) {
            let p = val.trim();
            if !p.is_empty() {
                return p.to_lowercase();
            }
        }
    }
    "pl-en".to_string()
}

fn resolve_configured_model_id(
    model_id: &str,
    settings_manager: &SettingsManager,
    default_value: &str,
    configured: impl FnOnce(&crate::config::AppSettings) -> &str,
) -> String {
    let trimmed = model_id.trim();
    if !trimmed.is_empty() {
        return trimmed.to_string();
    }
    let s = settings_manager.get();
    let cfg = configured(&s);
    if cfg.is_empty() {
        default_value.to_string()
    } else {
        cfg.to_string()
    }
}

pub(super) fn resolve_piper_voice(model_id: &str, settings_manager: &SettingsManager) -> String {
    resolve_configured_model_id(model_id, settings_manager, "pl_PL-gosia-medium", |s| {
        &s.tts.piper_voice
    })
}

pub(super) fn resolve_pocket_tier(model_id: &str, settings_manager: &SettingsManager) -> String {
    resolve_configured_model_id(model_id, settings_manager, "18.2m", |s| {
        &s.tts.pocket_tier
    })
}

pub(super) fn resolve_ppocr_tier(model_id: &str, settings_manager: &SettingsManager) -> String {
    resolve_configured_model_id(model_id, settings_manager, "small", |s| {
        &s.ocr.pp_ocrv6_tier
    })
}

pub(super) struct CactusModelSpec {
    pub(super) model_id: &'static str,
    pub(super) default_cact_file: &'static str,
    pub(super) alt_safetensors_file: Option<&'static str>,
    pub(super) model_url: &'static str,
}

pub(super) const MIRAGE_CACTUS_SPEC: CactusModelSpec = CactusModelSpec {
    model_id: "mirage",
    default_cact_file: "mirage.cact",
    alt_safetensors_file: None,
    model_url: "https://huggingface.co/Cactus-Compute/mirage/resolve/main/mirage.cact",
};

pub(super) const WHISTLE_CACTUS_SPEC: CactusModelSpec = CactusModelSpec {
    model_id: "whistle",
    default_cact_file: "whistle.cact",
    alt_safetensors_file: Some("whistle.safetensors"),
    model_url: "https://huggingface.co/Cactus-Compute/whistle/resolve/main/whistle.cact",
};

pub(super) fn resolve_cactus_paths(
    dir: &Path,
    configured_model_path: &str,
    configured_dll_path: &str,
    spec: &CactusModelSpec,
    prefer_existing_alt: bool,
) -> (PathBuf, PathBuf) {
    let model_path = if !configured_model_path.trim().is_empty() {
        PathBuf::from(configured_model_path.trim())
    } else {
        let cact = dir.join(spec.default_cact_file);
        if prefer_existing_alt
            && !cact.is_file()
            && let Some(alt_name) = spec.alt_safetensors_file
        {
            let alt = dir.join(alt_name);
            if alt.is_file() { alt } else { cact }
        } else {
            cact
        }
    };
    let dll_path = if !configured_dll_path.trim().is_empty() {
        PathBuf::from(configured_dll_path.trim())
    } else {
        dir.join("libcactus.dll")
    };
    (model_path, dll_path)
}
