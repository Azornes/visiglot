use crate::config::SettingsManager;
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};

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

pub fn normalize_ppocr_tier(raw: &str) -> String {
    match raw.trim().to_lowercase().as_str() {
        "tiny" => "tiny".to_string(),
        "medium" | "base" | "server" => "medium".to_string(),
        _ => "small".to_string(),
    }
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

/// Normalizes a path to an absolute clean path without the Windows `\\?\` verbatim prefix.
pub fn to_clean_abs_path(path: &Path) -> PathBuf {
    let joined = if path.is_absolute() {
        path.to_path_buf()
    } else if let Ok(cwd) = std::env::current_dir() {
        cwd.join(path)
    } else {
        path.to_path_buf()
    };

    let resolved = std::fs::canonicalize(&joined).unwrap_or(joined);
    let raw = resolved.to_string_lossy();
    if let Some(stripped) = raw.strip_prefix(r"\\?\UNC\") {
        PathBuf::from(format!(r"\\{}", stripped))
    } else if let Some(stripped) = raw.strip_prefix(r"\\?\") {
        PathBuf::from(stripped)
    } else {
        resolved
    }
}

fn find_exe_in_path(exe_name: &str) -> Option<PathBuf> {
    if let Ok(path) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path) {
            let p = dir.join(exe_name);
            if p.is_file() {
                return Some(p);
            }
        }
    }
    None
}

fn get_configured_plugin_exe(
    app_settings: &crate::config::settings::AppSettings,
    plugin_ids: &[&str],
    legacy_path: &str,
) -> Option<PathBuf> {
    for pid in plugin_ids {
        if let Some(serde_json::Value::Object(map)) = app_settings.plugin_configs.get(*pid)
            && let Some(s) = map.get("executable_path").and_then(|v| v.as_str())
        {
            let p = PathBuf::from(s.trim());
            if !s.trim().is_empty() && p.is_file() {
                return Some(p);
            }
        }
    }
    let trimmed = legacy_path.trim();
    if !trimmed.is_empty() {
        let p = PathBuf::from(trimmed);
        if p.is_file() {
            return Some(p);
        }
    }
    None
}

pub fn find_piper_exe(models_dir: &Path) -> Option<PathBuf> {
    let candidates = [
        models_dir.join("piper.exe"),
        models_dir.join("piper").join("piper.exe"),
        models_dir.join("bin").join("piper.exe"),
        PathBuf::from("plugins_bin/piper/piper.exe"),
        PathBuf::from("plugins_bin/piper.exe"),
    ];

    for c in &candidates {
        if c.is_file() {
            return Some(c.clone());
        }
    }

    find_exe_in_path("piper.exe")
}

fn find_tesseract_in_candidates(extra_dirs: &[&Path]) -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    for dir in extra_dirs {
        candidates.push(dir.join("tesseract.exe"));
        candidates.push(dir.join("bin").join("tesseract.exe"));
    }
    candidates.extend([
        PathBuf::from(r"C:\Program Files\Tesseract-OCR\tesseract.exe"),
        PathBuf::from(r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe"),
        PathBuf::from("models/tesseract/tesseract.exe"),
        PathBuf::from("src-tauri/models/tesseract/tesseract.exe"),
        PathBuf::from("plugins_bin/tesseract/tesseract.exe"),
    ]);

    if let Some(local_data) = dirs::data_local_dir() {
        candidates.push(local_data.join("Programs").join("Tesseract-OCR").join("tesseract.exe"));
        candidates.push(local_data.join("Tesseract-OCR").join("tesseract.exe"));
        candidates.push(local_data.join("visiglot").join("models").join("tesseract").join("tesseract.exe"));
    }

    for c in &candidates {
        if c.is_file() {
            return Some(to_clean_abs_path(c));
        }
    }

    find_exe_in_path("tesseract.exe").map(|p| to_clean_abs_path(&p))
}

/// Locates `tesseract.exe` using an explicit configured executable path (e.g. from plugin config JSON),
/// standard local/Windows installation directories, or `PATH`.
pub fn detect_tesseract_exe_from_config(custom_exe_path: &str) -> Option<PathBuf> {
    let trimmed = custom_exe_path.trim();
    if !trimmed.is_empty() {
        let p = Path::new(trimmed);
        if p.is_file() {
            return Some(to_clean_abs_path(p));
        }
    }
    find_tesseract_in_candidates(&[])
}

/// Locates `tesseract.exe` in models_dir, standard Windows install locations, or PATH.
pub fn find_tesseract_exe(
    models_dir: &Path,
    settings_manager: Option<&SettingsManager>,
    check_configured: bool,
) -> Option<PathBuf> {
    if check_configured && let Some(sm) = settings_manager {
        let s = sm.get();
        if let Some(p) = get_configured_plugin_exe(
            &s,
            &["tesseract_ocr", "tesseract"],
            &s.ocr.tesseract_exe_path,
        ) {
            return Some(to_clean_abs_path(&p));
        }
    }

    find_tesseract_in_candidates(&[models_dir])
}

fn find_capture2text_in_dir(dir: &Path) -> Option<PathBuf> {
    let direct = dir.join("Capture2Text_CLI.exe");
    if direct.is_file() {
        return Some(direct);
    }
    let nested = dir.join("Capture2Text").join("Capture2Text_CLI.exe");
    if nested.is_file() {
        return Some(nested);
    }
    if dir.is_dir() && let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            let sub = entry.path();
            if sub.is_dir() {
                let candidate = sub.join("Capture2Text_CLI.exe");
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }
    None
}

fn find_capture2text_in_candidates(extra_dirs: &[&Path]) -> Option<PathBuf> {
    for dir in extra_dirs {
        if let Some(p) = find_capture2text_in_dir(dir) {
            return Some(to_clean_abs_path(&p));
        }
    }

    let mut candidates = vec![
        PathBuf::from("src-tauri/models/capture2text/Capture2Text_CLI.exe"),
        PathBuf::from("models/capture2text/Capture2Text_CLI.exe"),
        PathBuf::from("plugins/capture2text/Capture2Text_CLI.exe"),
        PathBuf::from("plugins_bin/capture2text/Capture2Text_CLI.exe"),
        PathBuf::from(r"C:\Program Files\Capture2Text\Capture2Text_CLI.exe"),
    ];
    if let Some(local_data) = dirs::data_local_dir() {
        candidates.push(local_data.join("visiglot").join("models").join("capture2text").join("Capture2Text_CLI.exe"));
        candidates.push(local_data.join("Capture2Text").join("Capture2Text_CLI.exe"));
    }

    for c in &candidates {
        if c.is_file() {
            return Some(to_clean_abs_path(c));
        }
    }

    find_exe_in_path("Capture2Text_CLI.exe").map(|p| to_clean_abs_path(&p))
}

/// Locates `Capture2Text_CLI.exe` using an explicit configured path (e.g. from plugin config JSON),
/// standard local/Windows installation directories, or `PATH`.
pub fn detect_capture2text_exe_from_config(custom_exe_path: &str) -> Option<PathBuf> {
    let trimmed = custom_exe_path.trim();
    if !trimmed.is_empty() {
        let p = Path::new(trimmed);
        if p.is_file() {
            return Some(to_clean_abs_path(p));
        }
    }
    find_capture2text_in_candidates(&[])
}

/// Locates `Capture2Text_CLI.exe` in models_dir, standard folders, or PATH.
pub fn find_capture2text_exe(
    models_dir: &Path,
    settings_manager: Option<&SettingsManager>,
    check_configured: bool,
) -> Option<PathBuf> {
    if check_configured && let Some(sm) = settings_manager {
        let s = sm.get();
        if let Some(p) = get_configured_plugin_exe(
            &s,
            &["capture2text_ocr", "capture2text"],
            &s.ocr.capture2text_exe_path,
        ) {
            return Some(to_clean_abs_path(&p));
        }
    }

    find_capture2text_in_candidates(&[models_dir])
}

/// Checks whether a PP-OCRv6 detection model for `raw_tier` exists in `custom_models_dir`
/// or any standard PP-OCRv6 model directory.
pub fn has_ppocrv6_det_in_config(custom_models_dir: &str, raw_tier: &str) -> bool {
    let tier = normalize_ppocr_tier(raw_tier);
    let det_name = format!("PP-OCRv6_det_{}.onnx", tier);
    let det_alt = format!("ppocrv6_{}_det.onnx", tier);
    let has_det = |dir: &Path| dir.join(&det_name).is_file() || dir.join(&det_alt).is_file();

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

fn sync_ocr_exe_path_in_settings(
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

fn calculate_dir_size_bounded(dir: &Path, depth: u8) -> u64 {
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

fn calculate_tool_size(exe_path: &Path, marker: &str) -> u64 {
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

#[tauri::command]
pub async fn check_model_status(
    engine: String,
    model_id: String,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<ModelStatus, String> {
    let dir = resolve_engine_models_dir(&engine, settings_manager.inner());
    let canonical = engine.trim().to_lowercase();

    match canonical.as_str() {
        "piper" | "piper_tts" => {
            let voice = if model_id.trim().is_empty() {
                let s = settings_manager.get();
                if s.tts.piper_voice.is_empty() {
                    "pl_PL-gosia-medium".to_string()
                } else {
                    s.tts.piper_voice
                }
            } else {
                model_id.trim().to_string()
            };

            let onnx_name = format!("{}.onnx", voice);
            let json_name = format!("{}.onnx.json", voice);

            let f1 = check_file_info(&dir.join(&onnx_name));
            let f2 = check_file_info(&dir.join(&json_name));

            let total_size = f1.size_bytes.unwrap_or(0) + f2.size_bytes.unwrap_or(0);
            let binary = find_piper_exe(&dir);

            Ok(ModelStatus {
                engine,
                model_id: voice,
                installed: f1.exists && f2.exists,
                destination_dir: dir.to_string_lossy().to_string(),
                files: vec![f1, f2],
                total_size_bytes: total_size,
                has_binary: binary.is_some(),
                binary_name: binary.map(|b| b.file_name().unwrap_or_default().to_string_lossy().to_string()),
                resolved_binary_path: None,
            })
        }
        "pocket" | "pocket_tts" => {
            let tier = if model_id.trim().is_empty() {
                let s = settings_manager.get();
                if s.tts.pocket_tier.is_empty() {
                    "18.2m".to_string()
                } else {
                    s.tts.pocket_tier
                }
            } else {
                model_id.trim().to_string()
            };
            let file_name = format!("pocket_{}.safetensors", tier);
            let f = check_file_info(&dir.join(&file_name));

            Ok(ModelStatus {
                engine,
                model_id: tier,
                installed: f.exists,
                destination_dir: dir.to_string_lossy().to_string(),
                files: vec![f.clone()],
                total_size_bytes: f.size_bytes.unwrap_or(0),
                has_binary: true,
                binary_name: None,
                resolved_binary_path: None,
            })
        }
        "rapid_ocr" | "rapidocr" => {
            let f_det = check_file_info(&dir.join("PP-OCRv6_det_small.onnx"));
            let f_rec = check_file_info(&dir.join("PP-OCRv6_rec_small.onnx"));
            let f_dict = check_file_info(&dir.join("ppocrv6_dict.txt"));

            let installed = f_det.exists && f_rec.exists;
            let total_size = f_det.size_bytes.unwrap_or(0)
                + f_rec.size_bytes.unwrap_or(0)
                + f_dict.size_bytes.unwrap_or(0);

            Ok(ModelStatus {
                engine,
                model_id: if model_id.trim().is_empty() { "ppocrv6-small".to_string() } else { model_id },
                installed,
                destination_dir: dir.to_string_lossy().to_string(),
                files: vec![f_det, f_rec, f_dict],
                total_size_bytes: total_size,
                has_binary: true,
                binary_name: None,
                resolved_binary_path: None,
            })
        }
        "pp_ocrv6" | "ppocrv6" | "pp_ocr" => {
            let raw_tier = if model_id.trim().is_empty() {
                let s = settings_manager.get();
                if s.ocr.pp_ocrv6_tier.is_empty() {
                    "small".to_string()
                } else {
                    s.ocr.pp_ocrv6_tier
                }
            } else {
                model_id.trim().to_string()
            };
            let tier = normalize_ppocr_tier(&raw_tier);

            // Sprawdzamy konwencję RapidOCR (PP-OCRv6_det_{tier}.onnx) lub Paddle (ppocrv6_{tier}_det.onnx)
            let det_alt1 = dir.join(format!("PP-OCRv6_det_{}.onnx", tier));
            let det_alt2 = dir.join(format!("ppocrv6_{}_det.onnx", tier));
            let rec_alt1 = dir.join(format!("PP-OCRv6_rec_{}.onnx", tier));
            let rec_alt2 = dir.join(format!("ppocrv6_{}_rec.onnx", tier));
            let dict_name = if tier == "tiny"
                && (dir.join("ppocrv6_tiny_dict.txt").is_file() || !dir.join("ppocrv6_dict.txt").is_file())
            {
                "ppocrv6_tiny_dict.txt"
            } else {
                "ppocrv6_dict.txt"
            };
            let dict_p = dir.join(dict_name);

            let f_det = if det_alt1.is_file() {
                check_file_info(&det_alt1)
            } else {
                check_file_info(&det_alt2)
            };
            let f_rec = if rec_alt1.is_file() {
                check_file_info(&rec_alt1)
            } else {
                check_file_info(&rec_alt2)
            };
            let f_dict = check_file_info(&dict_p);

            let installed = f_det.exists && f_rec.exists;
            let total_size = f_det.size_bytes.unwrap_or(0)
                + f_rec.size_bytes.unwrap_or(0)
                + f_dict.size_bytes.unwrap_or(0);

            Ok(ModelStatus {
                engine,
                model_id: tier,
                installed,
                destination_dir: dir.to_string_lossy().to_string(),
                files: vec![f_det, f_rec, f_dict],
                total_size_bytes: total_size,
                has_binary: true,
                binary_name: None,
                resolved_binary_path: None,
            })
        }
        "pp_doclayout" | "doclayout" => {
            let s = settings_manager.get();
            let custom_path = s.ocr.pp_doclayout_model_path.trim();
            let model_path = if !custom_path.is_empty() {
                PathBuf::from(custom_path)
            } else {
                let p1 = dir.join("pp_doclayout_s.onnx");
                if p1.is_file() {
                    p1
                } else {
                    let p2 = dir.join("pp_doclayout.onnx");
                    if p2.is_file() { p2 } else { p1 }
                }
            };
            let active = check_file_info(&model_path);
            let display_dir = model_path
                .parent()
                .filter(|p| !p.as_os_str().is_empty())
                .unwrap_or(&dir);

            Ok(ModelStatus {
                engine,
                model_id: "pp_doclayout_s".to_string(),
                installed: active.exists,
                destination_dir: display_dir.to_string_lossy().to_string(),
                total_size_bytes: active.size_bytes.unwrap_or(0),
                files: vec![active],
                has_binary: true,
                binary_name: None,
                resolved_binary_path: None,
            })
        }
        "mirage" | "mirage_ocr" => {
            let s = settings_manager.get();
            let model_path = if !s.ocr.mirage_model_path.trim().is_empty() {
                PathBuf::from(s.ocr.mirage_model_path.trim())
            } else {
                dir.join("mirage.cact")
            };
            let dll_path = if !s.ocr.mirage_dll_path.trim().is_empty() {
                PathBuf::from(s.ocr.mirage_dll_path.trim())
            } else {
                dir.join("libcactus.dll")
            };

            let f_model = check_file_info(&model_path);
            let f_dll = check_file_info(&dll_path);
            let dll_exists = f_dll.exists;
            let installed = f_model.exists && dll_exists;
            let total_size = f_model.size_bytes.unwrap_or(0) + f_dll.size_bytes.unwrap_or(0);

            Ok(ModelStatus {
                engine,
                model_id: "mirage".to_string(),
                installed,
                destination_dir: dir.to_string_lossy().to_string(),
                files: vec![f_model, f_dll],
                total_size_bytes: total_size,
                has_binary: dll_exists,
                binary_name: Some("libcactus.dll".to_string()),
                resolved_binary_path: None,
            })
        }
        "whistle" | "whistle_stt" | "whistle_speech" => {
            let s = settings_manager.get();
            let model_path = if !s.speech.whistle_model_path.trim().is_empty() {
                PathBuf::from(s.speech.whistle_model_path.trim())
            } else {
                let cact = dir.join("whistle.cact");
                if cact.is_file() {
                    cact
                } else {
                    let safe = dir.join("whistle.safetensors");
                    if safe.is_file() { safe } else { cact }
                }
            };
            let dll_path = if !s.speech.whistle_dll_path.trim().is_empty() {
                PathBuf::from(s.speech.whistle_dll_path.trim())
            } else {
                dir.join("libcactus.dll")
            };

            let f_model = check_file_info(&model_path);
            let f_dll = check_file_info(&dll_path);
            let dll_exists = f_dll.exists;
            let installed = f_model.exists && dll_exists;
            let total_size = f_model.size_bytes.unwrap_or(0) + f_dll.size_bytes.unwrap_or(0);

            Ok(ModelStatus {
                engine,
                model_id: "whistle".to_string(),
                installed,
                destination_dir: dir.to_string_lossy().to_string(),
                files: vec![f_model, f_dll],
                total_size_bytes: total_size,
                has_binary: dll_exists,
                binary_name: Some("libcactus.dll".to_string()),
                resolved_binary_path: None,
            })
        }
        "opus_mt" | "opus_mt_translator" | "opus" => {
            let pair = resolve_opus_pair(&model_id, settings_manager.inner());
            let pair_dir = dir.join(format!("opus-mt-{}", pair));
            let single_file = dir.join(format!("opus-mt-{}.onnx", pair));

            if single_file.is_file() {
                let f = check_file_info(&single_file);
                return Ok(ModelStatus {
                    engine,
                    model_id: pair,
                    installed: f.exists,
                    destination_dir: dir.to_string_lossy().to_string(),
                    total_size_bytes: f.size_bytes.unwrap_or(0),
                    files: vec![f],
                    has_binary: true,
                    binary_name: None,
                    resolved_binary_path: None,
                });
            }

            if pair_dir.is_dir() {
                let f_enc = check_file_info(&pair_dir.join("onnx").join("encoder_model_quantized.onnx"));
                let f_dec = check_file_info(&pair_dir.join("onnx").join("decoder_model_merged_quantized.onnx"));
                let f_tok = check_file_info(&pair_dir.join("tokenizer.json"));
                let f_cfg = check_file_info(&pair_dir.join("config.json"));
                let total_size = f_enc.size_bytes.unwrap_or(0)
                    + f_dec.size_bytes.unwrap_or(0)
                    + f_tok.size_bytes.unwrap_or(0)
                    + f_cfg.size_bytes.unwrap_or(0);
                let installed = f_enc.exists && f_dec.exists;
                return Ok(ModelStatus {
                    engine,
                    model_id: pair,
                    installed,
                    destination_dir: pair_dir.to_string_lossy().to_string(),
                    files: vec![f_enc, f_dec, f_tok, f_cfg],
                    total_size_bytes: total_size,
                    has_binary: true,
                    binary_name: None,
                    resolved_binary_path: None,
                });
            }

            let mut files = Vec::new();
            let mut total_size = 0u64;
            if dir.is_dir()
                && let Ok(entries) = std::fs::read_dir(&dir)
            {
                for entry in entries.flatten() {
                    let path = entry.path();
                    if path.is_file() {
                        let f = check_file_info(&path);
                        total_size += f.size_bytes.unwrap_or(0);
                        files.push(f);
                    }
                }
            }
            let installed = !files.is_empty();

            Ok(ModelStatus {
                engine,
                model_id: pair,
                installed,
                destination_dir: dir.to_string_lossy().to_string(),
                files,
                total_size_bytes: total_size,
                has_binary: true,
                binary_name: None,
                resolved_binary_path: None,
            })
        }
        "tesseract" | "tesseract_ocr" => {
            let found_exe = find_tesseract_exe(&dir, Some(settings_manager.inner()), true);
            let base_dir = found_exe
                .as_deref()
                .and_then(|p| p.parent())
                .map(to_clean_abs_path)
                .unwrap_or_else(|| to_clean_abs_path(&dir));

            let exe_check = found_exe
                .as_deref()
                .map(check_file_info)
                .unwrap_or_else(|| check_file_info(&base_dir.join("tesseract.exe")));
            let eng_check = check_file_info(&base_dir.join("tessdata").join("eng.traineddata"));
            let pol_check = check_file_info(&base_dir.join("tessdata").join("pol.traineddata"));

            let installed = found_exe.is_some();
            let total_size = found_exe
                .as_deref()
                .map(|p| calculate_tool_size(p, "tesseract"))
                .unwrap_or(0);

            Ok(ModelStatus {
                engine,
                model_id: "tesseract".to_string(),
                installed,
                destination_dir: base_dir.to_string_lossy().to_string(),
                files: vec![exe_check, eng_check, pol_check],
                total_size_bytes: total_size,
                has_binary: installed,
                binary_name: Some("tesseract.exe".to_string()),
                resolved_binary_path: found_exe.map(|p| p.to_string_lossy().to_string()),
            })
        }
        "capture2text" | "capture2text_ocr" => {
            let found_exe = find_capture2text_exe(&dir, Some(settings_manager.inner()), true);
            let base_dir = found_exe
                .as_deref()
                .and_then(|p| p.parent())
                .map(to_clean_abs_path)
                .unwrap_or_else(|| to_clean_abs_path(&dir));

            let cli_check = found_exe
                .as_deref()
                .map(check_file_info)
                .unwrap_or_else(|| check_file_info(&base_dir.join("Capture2Text_CLI.exe")));
            let gui_check = check_file_info(&base_dir.join("Capture2Text.exe"));

            let installed = found_exe.is_some();
            let total_size = found_exe
                .as_deref()
                .map(|p| calculate_tool_size(p, "capture2text"))
                .unwrap_or(0);

            Ok(ModelStatus {
                engine,
                model_id: "capture2text".to_string(),
                installed,
                destination_dir: base_dir.to_string_lossy().to_string(),
                files: vec![cli_check, gui_check],
                total_size_bytes: total_size,
                has_binary: installed,
                binary_name: Some("Capture2Text_CLI.exe".to_string()),
                resolved_binary_path: found_exe.map(|p| p.to_string_lossy().to_string()),
            })
        }
        _ => Err(format!("Nieobsługiwany silnik modeli: {}", engine)),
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

struct DownloadMeta<'a> {
    app_handle: &'a AppHandle,
    engine: &'a str,
    model_id: &'a str,
}

fn emit_progress(
    meta: &DownloadMeta<'_>,
    file_name: &str,
    downloaded_bytes: u64,
    total_bytes: u64,
    percent: f32,
    status: &str,
    error: Option<String>,
) {
    let _ = meta.app_handle.emit(
        "model-download-progress",
        ModelDownloadProgress {
            engine: meta.engine.to_string(),
            model_id: meta.model_id.to_string(),
            file_name: file_name.to_string(),
            downloaded_bytes,
            total_bytes,
            percent,
            status: status.to_string(),
            error,
        },
    );
}

const DEFAULT_BROWSER_USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Safari/537.36";
const DOWNLOAD_CONNECT_TIMEOUT_SECS: u64 = 20;
const DOWNLOAD_READ_TIMEOUT_SECS: u64 = 60;
const MAX_DOWNLOAD_RETRIES: usize = 2;
const DOWNLOAD_RETRY_DELAY_MS: u64 = 500;

struct DownloadClients {
    primary: reqwest::Client,
    http1: reqwest::Client,
}

fn build_download_clients() -> Result<DownloadClients, String> {
    let primary = reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(DOWNLOAD_CONNECT_TIMEOUT_SECS))
        .read_timeout(std::time::Duration::from_secs(DOWNLOAD_READ_TIMEOUT_SECS))
        .build()
        .map_err(|e| format!("Błąd tworzenia klienta HTTP: {}", format_error_chain(&e)))?;

    let http1 = reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(DOWNLOAD_CONNECT_TIMEOUT_SECS))
        .read_timeout(std::time::Duration::from_secs(DOWNLOAD_READ_TIMEOUT_SECS))
        .http1_only()
        .build()
        .map_err(|e| format!("Błąd tworzenia klienta HTTP/1.1: {}", format_error_chain(&e)))?;

    Ok(DownloadClients { primary, http1 })
}

fn part_file_path(target_path: &Path) -> PathBuf {
    let mut os = target_path.as_os_str().to_os_string();
    os.push(".part");
    PathBuf::from(os)
}

fn format_error_chain(err: &(dyn std::error::Error + 'static)) -> String {
    let mut parts = vec![err.to_string()];
    let mut current = err.source();
    while let Some(cause) = current {
        let msg = cause.to_string();
        if !msg.is_empty() && !parts.iter().any(|existing| existing == &msg) {
            parts.push(msg);
        }
        current = cause.source();
    }
    parts.join(" -> ")
}

fn parse_content_range_total(header_val: &str) -> Option<u64> {
    let slash_pos = header_val.rfind('/')?;
    let total_str = header_val[slash_pos + 1..].trim();
    if total_str == "*" || total_str.is_empty() {
        return None;
    }
    total_str.parse::<u64>().ok().filter(|&n| n > 0)
}

fn parse_retry_after_secs(header_val: &str) -> Option<u64> {
    header_val
        .trim()
        .parse::<f64>()
        .ok()
        .filter(|v| v.is_finite() && *v > 0.0)
        .map(|v| (v.ceil() as u64).clamp(1, 10))
}

struct PpOcrAssetUrls {
    det_file: &'static str,
    rec_file: &'static str,
    dict_file: &'static str,
    det_urls: [&'static str; 3],
    rec_urls: [&'static str; 3],
    dict_urls: [&'static str; 3],
}

fn ppocrv6_asset_urls(tier: &str) -> PpOcrAssetUrls {
    match tier {
        "tiny" => PpOcrAssetUrls {
            det_file: "PP-OCRv6_det_tiny.onnx",
            rec_file: "PP-OCRv6_rec_tiny.onnx",
            dict_file: "ppocrv6_tiny_dict.txt",
            det_urls: [
                "https://huggingface.co/breezedeus/cnstd-ppocr-multi_PP-OCRv6_det_tiny/resolve/main/PP-OCRv6_det_tiny.onnx",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/PP-OCRv6/det/PP-OCRv6_det_tiny.onnx",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.9.0/onnx/PP-OCRv6/det/PP-OCRv6_det_tiny.onnx",
            ],
            rec_urls: [
                "https://huggingface.co/breezedeus/cnocr-ppocr-multi_PP-OCRv6_tiny/resolve/main/PP-OCRv6_rec_tiny.onnx",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/PP-OCRv6/rec/PP-OCRv6_rec_tiny.onnx",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.9.0/onnx/PP-OCRv6/rec/PP-OCRv6_rec_tiny.onnx",
            ],
            dict_urls: [
                "https://raw.githubusercontent.com/PaddlePaddle/PaddleOCR/main/ppocr/utils/dict/ppocrv6_tiny_dict.txt",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/paddle/PP-OCRv6/rec/PP-OCRv6_rec_tiny/ppocrv6_tiny_dict.txt",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/master/paddle/PP-OCRv6/rec/PP-OCRv6_rec_tiny/ppocrv6_tiny_dict.txt",
            ],
        },
        "medium" => PpOcrAssetUrls {
            det_file: "PP-OCRv6_det_medium.onnx",
            rec_file: "PP-OCRv6_rec_medium.onnx",
            dict_file: "ppocrv6_dict.txt",
            det_urls: [
                "https://huggingface.co/breezedeus/cnstd-ppocr-multi_PP-OCRv6_det_medium/resolve/main/PP-OCRv6_det_medium.onnx",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/PP-OCRv6/det/PP-OCRv6_det_medium.onnx",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.9.0/onnx/PP-OCRv6/det/PP-OCRv6_det_medium.onnx",
            ],
            rec_urls: [
                "https://huggingface.co/breezedeus/cnocr-ppocr-multi_PP-OCRv6_medium/resolve/main/PP-OCRv6_rec_medium.onnx",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/PP-OCRv6/rec/PP-OCRv6_rec_medium.onnx",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.9.0/onnx/PP-OCRv6/rec/PP-OCRv6_rec_medium.onnx",
            ],
            dict_urls: [
                "https://raw.githubusercontent.com/PaddlePaddle/PaddleOCR/main/ppocr/utils/dict/ppocrv6_dict.txt",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/paddle/PP-OCRv6/rec/PP-OCRv6_rec_small/ppocrv6_dict.txt",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/master/paddle/PP-OCRv6/rec/PP-OCRv6_rec_small/ppocrv6_dict.txt",
            ],
        },
        _ => PpOcrAssetUrls {
            det_file: "PP-OCRv6_det_small.onnx",
            rec_file: "PP-OCRv6_rec_small.onnx",
            dict_file: "ppocrv6_dict.txt",
            det_urls: [
                "https://huggingface.co/breezedeus/cnstd-ppocr-multi_PP-OCRv6_det_small/resolve/main/PP-OCRv6_det_small.onnx",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/PP-OCRv6/det/PP-OCRv6_det_small.onnx",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.9.0/onnx/PP-OCRv6/det/PP-OCRv6_det_small.onnx",
            ],
            rec_urls: [
                "https://huggingface.co/breezedeus/cnocr-ppocr-multi_PP-OCRv6_small/resolve/main/PP-OCRv6_rec_small.onnx",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/PP-OCRv6/rec/PP-OCRv6_rec_small.onnx",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.9.0/onnx/PP-OCRv6/rec/PP-OCRv6_rec_small.onnx",
            ],
            dict_urls: [
                "https://raw.githubusercontent.com/PaddlePaddle/PaddleOCR/main/ppocr/utils/dict/ppocrv6_dict.txt",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/paddle/PP-OCRv6/rec/PP-OCRv6_rec_small/ppocrv6_dict.txt",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/master/paddle/PP-OCRv6/rec/PP-OCRv6_rec_small/ppocrv6_dict.txt",
            ],
        },
    }
}

enum DownloadAttemptError {
    Retryable { message: String, retry_after_secs: Option<u64> },
    FatalForUrl(String),
}

async fn send_download_get(
    client: &reqwest::Client,
    url: &str,
    user_agent: &str,
    range_start: u64,
) -> Result<reqwest::Response, DownloadAttemptError> {
    let mut req = client
        .get(url)
        .header("User-Agent", user_agent)
        .header("Accept", "*/*")
        .header("Accept-Encoding", "identity");

    if range_start > 0 {
        req = req.header("Range", format!("bytes={}-", range_start));
    }

    req.send().await.map_err(|e| DownloadAttemptError::Retryable {
        message: format!("Błąd żądania HTTP dla {}: {}", url, format_error_chain(&e)),
        retry_after_secs: None,
    })
}

async fn probe_remote_total_size(
    client: &reqwest::Client,
    url: &str,
    user_agent: &str,
) -> Option<u64> {
    let resp = client
        .head(url)
        .header("User-Agent", user_agent)
        .header("Accept", "*/*")
        .header("Accept-Encoding", "identity")
        .send()
        .await
        .ok()?;
    if resp.status().is_success() {
        resp.content_length().filter(|&n| n > 0)
    } else {
        None
    }
}

async fn open_part_file(part_path: &Path, append: bool) -> Result<tokio::fs::File, String> {
    if append {
        tokio::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(part_path)
            .await
            .map_err(|e| format!("Błąd otwierania pliku tymczasowego {}: {}", part_path.display(), e))
    } else {
        tokio::fs::File::create(part_path)
            .await
            .map_err(|e| format!("Błąd tworzenia pliku tymczasowego {}: {}", part_path.display(), e))
    }
}

async fn download_from_single_url(
    clients: &DownloadClients,
    url: &str,
    target_path: &Path,
    meta: &DownloadMeta<'_>,
    file_name: &str,
    user_agent: &str,
    prefer_http1: bool,
) -> Result<u64, DownloadAttemptError> {
    use tokio::io::AsyncWriteExt;

    let tmp_path = part_file_path(target_path);
    if let Some(parent) = target_path.parent()
        && !parent.as_os_str().is_empty()
    {
        let _ = std::fs::create_dir_all(parent);
    }

    let client = if prefer_http1 { &clients.http1 } else { &clients.primary };
    let mut existing_size = std::fs::metadata(&tmp_path)
        .ok()
        .filter(|m| m.is_file())
        .map(|m| m.len())
        .unwrap_or(0);

    let mut resp = send_download_get(client, url, user_agent, existing_size).await?;

    // HTTP 416 recovery (matching comfyui-model-resolver): verify if .part already equals full remote size
    if existing_size > 0 && resp.status() == reqwest::StatusCode::RANGE_NOT_SATISFIABLE {
        let mut remote_total = resp
            .headers()
            .get(reqwest::header::CONTENT_RANGE)
            .and_then(|v| v.to_str().ok())
            .and_then(parse_content_range_total);
        if remote_total.is_none() {
            remote_total = probe_remote_total_size(client, url, user_agent).await;
        }

        if remote_total == Some(existing_size) {
            if target_path.exists() {
                let _ = std::fs::remove_file(target_path);
            }
            std::fs::rename(&tmp_path, target_path).map_err(|e| {
                DownloadAttemptError::FatalForUrl(format!(
                    "Błąd zapisu docelowego pliku {}: {}",
                    target_path.display(),
                    e
                ))
            })?;
            emit_progress(meta, file_name, existing_size, existing_size, 100.0, "downloading", None);
            return Ok(existing_size);
        }

        let _ = std::fs::remove_file(&tmp_path);
        existing_size = 0;
        resp = send_download_get(client, url, user_agent, 0).await?;
    }

    let status = resp.status();
    if !status.is_success() {
        let code = status.as_u16();
        let msg = format!("Błąd pobierania z {}: HTTP {}", url, status);
        if matches!(code, 401 | 403 | 404 | 410) {
            if code == 404 {
                let _ = std::fs::remove_file(&tmp_path);
            }
            return Err(DownloadAttemptError::FatalForUrl(msg));
        }
        let retry_after_secs = if code == 429 || code == 503 {
            resp.headers()
                .get(reqwest::header::RETRY_AFTER)
                .and_then(|v| v.to_str().ok())
                .and_then(parse_retry_after_secs)
        } else {
            None
        };
        return Err(DownloadAttemptError::Retryable {
            message: msg,
            retry_after_secs,
        });
    }

    let is_resumed = existing_size > 0 && status == reqwest::StatusCode::PARTIAL_CONTENT;
    if existing_size > 0 && !is_resumed {
        existing_size = 0;
    }

    let mut total_bytes = resp
        .headers()
        .get(reqwest::header::CONTENT_RANGE)
        .and_then(|v| v.to_str().ok())
        .and_then(parse_content_range_total)
        .or_else(|| {
            resp.content_length().map(|len| {
                if is_resumed { existing_size.saturating_add(len) } else { len }
            })
        })
        .unwrap_or(0);

    let mut downloaded_bytes: u64 = existing_size;
    let mut file = open_part_file(&tmp_path, is_resumed)
        .await
        .map_err(DownloadAttemptError::FatalForUrl)?;

    let initial_pct = if total_bytes > 0 {
        (downloaded_bytes as f32 / total_bytes as f32) * 100.0
    } else {
        0.0
    };
    emit_progress(meta, file_name, downloaded_bytes, total_bytes, initial_pct, "downloading", None);

    let mut last_emit = std::time::Instant::now();
    let mut stream_reconnects = 0usize;

    loop {
        let mut stream = resp.bytes_stream();
        let mut stream_err: Option<String> = None;

        while let Some(chunk_res) = stream.next().await {
            match chunk_res {
                Ok(chunk) => {
                    file.write_all(&chunk).await.map_err(|e| {
                        DownloadAttemptError::FatalForUrl(format!("Błąd zapisu do pliku: {}", e))
                    })?;
                    downloaded_bytes += chunk.len() as u64;

                    if last_emit.elapsed().as_millis() > 100
                        || (total_bytes > 0 && downloaded_bytes >= total_bytes)
                    {
                        let percent = if total_bytes > 0 {
                            (downloaded_bytes as f32 / total_bytes as f32) * 100.0
                        } else {
                            0.0
                        };
                        emit_progress(
                            meta,
                            file_name,
                            downloaded_bytes,
                            total_bytes,
                            percent,
                            "downloading",
                            None,
                        );
                        last_emit = std::time::Instant::now();
                    }
                }
                Err(e) => {
                    stream_err = Some(format!(
                        "Błąd strumienia pobierania dla {}: {}",
                        url,
                        format_error_chain(&e)
                    ));
                    break;
                }
            }
        }

        if stream_err.is_none() && total_bytes > 0 && downloaded_bytes < total_bytes {
            stream_err = Some(format!(
                "Połączenie zostało przerwane przedwcześnie ({} / {} B)",
                downloaded_bytes, total_bytes
            ));
        }

        let Some(err_msg) = stream_err else {
            break;
        };

        let _ = file.flush().await;
        if stream_reconnects >= MAX_DOWNLOAD_RETRIES || downloaded_bytes == 0 {
            return Err(DownloadAttemptError::Retryable {
                message: err_msg,
                retry_after_secs: None,
            });
        }

        stream_reconnects += 1;
        log::warn!(
            "{} — wznawianie od bajtu {} (próba {}/{})",
            err_msg,
            downloaded_bytes,
            stream_reconnects,
            MAX_DOWNLOAD_RETRIES
        );
        tokio::time::sleep(std::time::Duration::from_millis(DOWNLOAD_RETRY_DELAY_MS)).await;

        let reconnect_client = if stream_reconnects == MAX_DOWNLOAD_RETRIES {
            &clients.http1
        } else {
            client
        };
        let reconnect_resp = send_download_get(reconnect_client, url, user_agent, downloaded_bytes).await?;
        let reconnect_status = reconnect_resp.status();
        if !reconnect_status.is_success() {
            return Err(DownloadAttemptError::Retryable {
                message: format!("Błąd wznowienia pobierania z {}: HTTP {}", url, reconnect_status),
                retry_after_secs: None,
            });
        }

        if reconnect_status == reqwest::StatusCode::PARTIAL_CONTENT {
            if total_bytes == 0 {
                total_bytes = reconnect_resp
                    .headers()
                    .get(reqwest::header::CONTENT_RANGE)
                    .and_then(|v| v.to_str().ok())
                    .and_then(parse_content_range_total)
                    .or_else(|| reconnect_resp.content_length().map(|len| downloaded_bytes.saturating_add(len)))
                    .unwrap_or(0);
            }
        } else {
            // Serwer nie honoruje Range — otwórz plik od początku, aby nie zduplikować danych
            drop(file);
            file = open_part_file(&tmp_path, false)
                .await
                .map_err(DownloadAttemptError::FatalForUrl)?;
            downloaded_bytes = 0;
            total_bytes = reconnect_resp.content_length().unwrap_or(0);
        }
        resp = reconnect_resp;
    }

    file.flush().await.map_err(|e| {
        DownloadAttemptError::FatalForUrl(format!("Błąd flushowania pliku: {}", e))
    })?;
    drop(file);

    if target_path.exists() {
        let _ = std::fs::remove_file(target_path);
    }
    std::fs::rename(&tmp_path, target_path).map_err(|e| {
        DownloadAttemptError::FatalForUrl(format!(
            "Błąd zapisu docelowego pliku {}: {}",
            target_path.display(),
            e
        ))
    })?;

    emit_progress(meta, file_name, downloaded_bytes, downloaded_bytes, 100.0, "downloading", None);
    Ok(downloaded_bytes)
}

async fn download_with_mirrors_ua(
    clients: &DownloadClients,
    urls: &[&str],
    target_path: &Path,
    engine: &str,
    model_id: &str,
    app_handle: &AppHandle,
    user_agent: &str,
) -> Result<u64, String> {
    let meta = DownloadMeta { app_handle, engine, model_id };
    let file_name = target_path
        .file_name()
        .map(|f| f.to_string_lossy().to_string())
        .unwrap_or_else(|| "file".to_string());

    let mut errors: Vec<String> = Vec::new();
    let total_attempts_per_url = MAX_DOWNLOAD_RETRIES + 1;

    for (url_idx, url) in urls.iter().enumerate() {
        if url_idx > 0 {
            // Czyścimy częściowy plik z innego źródła lustrzanego, aby nie mieszać bajtów
            let _ = std::fs::remove_file(part_file_path(target_path));
        }

        for attempt in 0..total_attempts_per_url {
            let prefer_http1 = attempt == total_attempts_per_url - 1;
            match download_from_single_url(
                clients,
                url,
                target_path,
                &meta,
                &file_name,
                user_agent,
                prefer_http1,
            )
            .await
            {
                Ok(bytes) => return Ok(bytes),
                Err(DownloadAttemptError::FatalForUrl(msg)) => {
                    log::warn!("Źródło {} niedostępne ({}): {}", file_name, url, msg);
                    errors.push(msg);
                    break;
                }
                Err(DownloadAttemptError::Retryable { message, retry_after_secs }) => {
                    log::warn!(
                        "Próba {}/{} pobierania {} z {} nie powiodła się: {}",
                        attempt + 1,
                        total_attempts_per_url,
                        file_name,
                        url,
                        message
                    );
                    if attempt + 1 < total_attempts_per_url {
                        let wait_ms = retry_after_secs
                            .map(|s| s * 1000)
                            .unwrap_or(DOWNLOAD_RETRY_DELAY_MS * (attempt as u64 + 1));
                        tokio::time::sleep(std::time::Duration::from_millis(wait_ms)).await;
                    } else {
                        errors.push(message);
                    }
                }
            }
        }
    }

    let final_err = if errors.is_empty() {
        format!("Nie udało się pobrać pliku {}", file_name)
    } else {
        errors.join(" | ")
    };
    emit_progress(&meta, &file_name, 0, 0, 0.0, "error", Some(final_err.clone()));
    Err(final_err)
}

async fn download_file_with_progress(
    clients: &DownloadClients,
    url: &str,
    target_path: &Path,
    engine: &str,
    model_id: &str,
    app_handle: &AppHandle,
) -> Result<u64, String> {
    download_with_mirrors_ua(
        clients,
        &[url],
        target_path,
        engine,
        model_id,
        app_handle,
        DEFAULT_BROWSER_USER_AGENT,
    )
    .await
}

async fn download_file_with_progress_ua(
    clients: &DownloadClients,
    url: &str,
    target_path: &Path,
    engine: &str,
    model_id: &str,
    app_handle: &AppHandle,
    user_agent: &str,
) -> Result<u64, String> {
    download_with_mirrors_ua(clients, &[url], target_path, engine, model_id, app_handle, user_agent).await
}

async fn download_cactus_dll(
    clients: &DownloadClients,
    dll_path: &Path,
    engine: &str,
    model_id: &str,
    app_handle: &AppHandle,
) -> Result<(), String> {
    let parent_dir = dll_path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let _ = std::fs::create_dir_all(parent_dir);

    let wheel_url = "https://huggingface.co/Cactus-Compute/cactus/resolve/main/releases/4.1.0/python/cactus_runtime-4.1.0-py3-none-win_amd64.whl";
    let temp_zip = parent_dir.join(".cactus_runtime_tmp.zip");
    let extract_dir = parent_dir.join(".cactus_extract_tmp");

    download_file_with_progress(clients, wheel_url, &temp_zip, engine, model_id, app_handle).await?;

    let meta = DownloadMeta { app_handle, engine, model_id };
    emit_progress(&meta, "libcactus.dll", 0, 0, 100.0, "extracting", None);

    if extract_dir.exists() {
        let _ = std::fs::remove_dir_all(&extract_dir);
    }
    let _ = std::fs::create_dir_all(&extract_dir);

    let extract_res = extract_zip_native(&temp_zip, &extract_dir);
    let _ = std::fs::remove_file(&temp_zip);

    if let Err(e) = extract_res {
        let _ = std::fs::remove_dir_all(&extract_dir);
        return Err(format!("Nie udało się rozpakować runtime Cactus (libcactus.dll): {}", e));
    }

    let extracted_dll = extract_dir.join("cactus").join("libcactus.dll");
    if !extracted_dll.is_file() {
        let _ = std::fs::remove_dir_all(&extract_dir);
        return Err("W pobranym archiwum Cactus nie odnaleziono pliku libcactus.dll".to_string());
    }

    if dll_path.exists() {
        let _ = std::fs::remove_file(dll_path);
    }
    std::fs::copy(&extracted_dll, dll_path)
        .map_err(|e| format!("Błąd zapisu {}: {}", dll_path.display(), e))?;
    let _ = std::fs::remove_dir_all(&extract_dir);

    Ok(())
}

fn extract_zip_native(zip_path: &Path, destination_dir: &Path) -> Result<(), String> {
    // 1. Try Windows built-in tar.exe (fastest, standard on Win10/11)
    let tar_status = std::process::Command::new("tar.exe")
        .args(["-xf", zip_path.to_str().unwrap(), "-C", destination_dir.to_str().unwrap()])
        .output();

    if let Ok(out) = tar_status
        && out.status.success()
    {
        return Ok(());
    }

    // 2. Fallback to PowerShell Expand-Archive
    let ps_cmd = format!(
        "Expand-Archive -Path '{}' -DestinationPath '{}' -Force",
        zip_path.display(),
        destination_dir.display()
    );

    let ps_status = std::process::Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", &ps_cmd])
        .output()
        .map_err(|e| format!("Błąd uruchamiania PowerShell do rozpakowania: {}", e))?;

    if ps_status.status.success() {
        Ok(())
    } else {
        Err(format!(
            "Błąd rozpakowywania archiwum: {}",
            String::from_utf8_lossy(&ps_status.stderr)
        ))
    }
}

fn validate_file_magic(path: &Path, expected_prefix: &[u8], err_label: &str) -> Result<(), String> {
    use std::io::Read;
    let mut file = std::fs::File::open(path)
        .map_err(|e| format!("Nie można odczytać pobranego pliku {}: {}", path.display(), e))?;
    let mut buf = vec![0u8; expected_prefix.len()];
    let n = file
        .read(&mut buf)
        .map_err(|e| format!("Błąd walidacji pliku {}: {}", path.display(), e))?;
    if n < expected_prefix.len() || &buf[..] != expected_prefix {
        return Err(format!(
            "Pobrany plik nie jest prawidłowym {} (serwer mógł zwrócić stronę HTML zamiast pliku binarnego).",
            err_label
        ));
    }
    Ok(())
}

#[cfg(windows)]
async fn run_installer_elevated_and_wait(exe_path: &Path, params: &str) -> Result<u32, String> {
    let exe = exe_path.to_path_buf();
    let params = params.to_string();

    tokio::task::spawn_blocking(move || {
        use windows::core::{HRESULT, HSTRING, PCWSTR};
        use windows::Win32::Foundation::{
            CloseHandle, ERROR_CANCELLED, ERROR_ELEVATION_REQUIRED, WAIT_FAILED,
        };
        use windows::Win32::System::Threading::{GetExitCodeProcess, INFINITE, WaitForSingleObject};
        use windows::Win32::UI::Shell::{
            SEE_MASK_NOASYNC, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW, ShellExecuteExW,
        };
        use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

        fn try_exec(verb: &str, exe: &Path, params: &str) -> Result<u32, windows::core::Error> {
            let h_verb = HSTRING::from(verb);
            let h_file = HSTRING::from(exe.as_os_str());
            let h_params = HSTRING::from(params);

            let mut sei = SHELLEXECUTEINFOW {
                cbSize: std::mem::size_of::<SHELLEXECUTEINFOW>() as u32,
                fMask: SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC,
                lpVerb: PCWSTR(h_verb.as_ptr()),
                lpFile: PCWSTR(h_file.as_ptr()),
                lpParameters: PCWSTR(h_params.as_ptr()),
                nShow: SW_SHOWNORMAL.0,
                ..Default::default()
            };

            unsafe { ShellExecuteExW(&mut sei)? };

            let mut exit_code: u32 = 0;
            if !sei.hProcess.is_invalid() {
                let wait_res = unsafe { WaitForSingleObject(sei.hProcess, INFINITE) };
                if wait_res != WAIT_FAILED {
                    let _ = unsafe { GetExitCodeProcess(sei.hProcess, &mut exit_code) };
                }
                let _ = unsafe { CloseHandle(sei.hProcess) };
            }
            Ok(exit_code)
        }

        match try_exec("open", &exe, &params) {
            Ok(code) => Ok(code),
            Err(err)
                if err.code() == HRESULT::from_win32(ERROR_ELEVATION_REQUIRED.0)
                    || err.code() == HRESULT::from_win32(5) =>
            {
                try_exec("runas", &exe, &params).map_err(|e| {
                    if e.code() == HRESULT::from_win32(ERROR_CANCELLED.0) {
                        format!(
                            "Instalacja została anulowana przez użytkownika (UAC). Pobrany instalator znajduje się w: {}",
                            exe.display()
                        )
                    } else {
                        format!("Nie udało się uruchomić instalatora z uprawnieniami administratora: {}", e)
                    }
                })
            }
            Err(err) if err.code() == HRESULT::from_win32(ERROR_CANCELLED.0) => Err(format!(
                "Instalacja została anulowana przez użytkownika (UAC). Pobrany instalator znajduje się w: {}",
                exe.display()
            )),
            Err(err) => Err(format!("Nie udało się uruchomić instalatora {}: {}", exe.display(), err)),
        }
    })
    .await
    .map_err(|e| format!("Błąd zadania instalatora: {}", e))?
}

#[cfg(not(windows))]
async fn run_installer_elevated_and_wait(_exe_path: &Path, _params: &str) -> Result<u32, String> {
    Err("Automatyczna instalacja instalatora .exe jest obsługiwana tylko w systemie Windows.".to_string())
}

#[tauri::command]
pub async fn download_model(
    engine: String,
    model_id: String,
    app_handle: AppHandle,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<ModelStatus, String> {
    let dir = resolve_engine_models_dir(&engine, settings_manager.inner());
    let _ = std::fs::create_dir_all(&dir);

    let client = build_download_clients()?;
    let client = &client;

    let canonical = engine.trim().to_lowercase();

    let (resolved_id, final_status): (String, ModelStatus) = match canonical.as_str() {
        "piper" | "piper_tts" => {
            let voice = if model_id.trim().is_empty() {
                let s = settings_manager.get();
                if s.tts.piper_voice.is_empty() {
                    "pl_PL-gosia-medium".to_string()
                } else {
                    s.tts.piper_voice
                }
            } else {
                model_id.trim().to_string()
            };

            let (lang, locale, voice_name, quality) = parse_piper_voice_id(&voice);

            let base_url = format!(
                "https://huggingface.co/rhasspy/piper-voices/resolve/main/{}/{}/{}/{}",
                lang, locale, voice_name, quality
            );

            let json_url = format!("{}/{}.onnx.json", base_url, voice);
            let onnx_url = format!("{}/{}.onnx", base_url, voice);

            let target_json = dir.join(format!("{}.onnx.json", voice));
            let target_onnx = dir.join(format!("{}.onnx", voice));

            // 1. Download json configuration first
            download_file_with_progress(client, &json_url, &target_json, &engine, &voice, &app_handle).await?;

            // 2. Download onnx weights
            download_file_with_progress(client, &onnx_url, &target_onnx, &engine, &voice, &app_handle).await?;

            // 3. Ensure Piper Windows executable is present
            if find_piper_exe(&dir).is_none() {
                let meta = DownloadMeta { app_handle: &app_handle, engine: &engine, model_id: &voice };
                emit_progress(&meta, "piper_windows_amd64.zip", 0, 0, 0.0, "downloading", None);

                let piper_zip_url =
                    "https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_windows_amd64.zip";
                let target_zip = dir.join("piper_windows_amd64.zip");

                download_file_with_progress(client, piper_zip_url, &target_zip, &engine, &voice, &app_handle).await?;

                emit_progress(&meta, "piper_windows_amd64.zip", 0, 0, 100.0, "extracting", None);

                // Extract zip into models/piper
                let extract_res = extract_zip_native(&target_zip, &dir);
                let _ = std::fs::remove_file(&target_zip);

                if let Err(e) = extract_res {
                    log::warn!("Nie udało się automatycznie rozpakować piper_windows_amd64.zip: {}", e);
                } else {
                    // If files extracted to models/piper/piper/*, move them up or verify
                    let sub_piper = dir.join("piper");
                    if sub_piper.is_dir() {
                        if let Ok(entries) = std::fs::read_dir(&sub_piper) {
                            for entry in entries.flatten() {
                                let dest = dir.join(entry.file_name());
                                if !dest.exists() {
                                    let _ = std::fs::rename(entry.path(), dest);
                                }
                            }
                        }
                    }
                }
            }

            let status = check_model_status(engine.clone(), voice.clone(), settings_manager).await?;
            (voice, status)
        }
        "pocket" | "pocket_tts" => {
            let tier = if model_id.trim().is_empty() {
                let s = settings_manager.get();
                if s.tts.pocket_tier.is_empty() { "18.2m".to_string() } else { s.tts.pocket_tier }
            } else {
                model_id.trim().to_string()
            };
            let file_name = format!("pocket_{}.safetensors", tier);
            let target_path = dir.join(&file_name);
            let tokenizer_path = dir.join("tokenizer.model");

            let remote_subpath = match tier.to_lowercase().as_str() {
                "1.9m" => "languages/english_2m_2026-10/model.safetensors",
                "3.8m" | "6.9m" | "7.8m" => "languages/english_7m_2026-10/model.safetensors",
                _ => "languages/english_18m_2026-10/model.safetensors",
            };
            let url = format!(
                "https://huggingface.co/kyutai/pocket-tts-without-voice-cloning/resolve/main/{}",
                remote_subpath
            );
            let tokenizer_url =
                "https://huggingface.co/kyutai/pocket-tts-without-voice-cloning/resolve/main/tokenizer.model";

            download_file_with_progress(client, tokenizer_url, &tokenizer_path, &engine, &tier, &app_handle).await?;
            download_file_with_progress(client, &url, &target_path, &engine, &tier, &app_handle).await?;
            let status = check_model_status(engine.clone(), tier.clone(), settings_manager).await?;
            (tier, status)
        }
        "rapid_ocr" | "rapidocr" => {
            let assets = ppocrv6_asset_urls("small");
            let det_path = dir.join(assets.det_file);
            let rec_path = dir.join(assets.rec_file);
            let dict_path = dir.join(assets.dict_file);

            download_with_mirrors_ua(
                client,
                &assets.det_urls,
                &det_path,
                &engine,
                "ppocrv6-small",
                &app_handle,
                DEFAULT_BROWSER_USER_AGENT,
            )
            .await?;
            download_with_mirrors_ua(
                client,
                &assets.rec_urls,
                &rec_path,
                &engine,
                "ppocrv6-small",
                &app_handle,
                DEFAULT_BROWSER_USER_AGENT,
            )
            .await?;
            download_with_mirrors_ua(
                client,
                &assets.dict_urls,
                &dict_path,
                &engine,
                "ppocrv6-small",
                &app_handle,
                DEFAULT_BROWSER_USER_AGENT,
            )
            .await?;

            let status = check_model_status(engine.clone(), "ppocrv6-small".to_string(), settings_manager).await?;
            ("ppocrv6-small".to_string(), status)
        }
        "pp_ocrv6" | "ppocrv6" | "pp_ocr" => {
            let raw_tier = if model_id.trim().is_empty() {
                let s = settings_manager.get();
                if s.ocr.pp_ocrv6_tier.is_empty() { "small".to_string() } else { s.ocr.pp_ocrv6_tier }
            } else {
                model_id.trim().to_string()
            };
            let tier = normalize_ppocr_tier(&raw_tier);
            let assets = ppocrv6_asset_urls(&tier);

            let target_det = dir.join(assets.det_file);
            let target_rec = dir.join(assets.rec_file);
            let target_dict = dir.join(assets.dict_file);

            download_with_mirrors_ua(
                client,
                &assets.det_urls,
                &target_det,
                &engine,
                &tier,
                &app_handle,
                DEFAULT_BROWSER_USER_AGENT,
            )
            .await?;
            download_with_mirrors_ua(
                client,
                &assets.rec_urls,
                &target_rec,
                &engine,
                &tier,
                &app_handle,
                DEFAULT_BROWSER_USER_AGENT,
            )
            .await?;
            download_with_mirrors_ua(
                client,
                &assets.dict_urls,
                &target_dict,
                &engine,
                &tier,
                &app_handle,
                DEFAULT_BROWSER_USER_AGENT,
            )
            .await?;

            // Tworzymy również aliasy pod standardową nazwę pliku wtyczki pp_ocrv6
            let alias_det = dir.join(format!("ppocrv6_{}_det.onnx", tier));
            let alias_rec = dir.join(format!("ppocrv6_{}_rec.onnx", tier));
            for (src, dst) in [(&target_det, &alias_det), (&target_rec, &alias_rec)] {
                if src.exists()
                    && (!dst.exists()
                        || dst.metadata().ok().map(|m| m.len()) != src.metadata().ok().map(|m| m.len()))
                {
                    let _ = std::fs::copy(src, dst);
                }
            }

            let status = check_model_status(engine.clone(), tier.clone(), settings_manager).await?;
            (tier, status)
        }
        "pp_doclayout" | "doclayout" => {
            let s = settings_manager.get();
            let custom_path = s.ocr.pp_doclayout_model_path.trim();
            let target_path = if !custom_path.is_empty() {
                PathBuf::from(custom_path)
            } else {
                dir.join("pp_doclayout_s.onnx")
            };
            let url = "https://huggingface.co/stefanj0/PP-DocLayout-S-ONNX/resolve/main/pp_doclayout_s.onnx";

            download_file_with_progress(client, url, &target_path, &engine, "pp_doclayout_s", &app_handle).await?;
            let status = check_model_status(engine.clone(), "pp_doclayout_s".to_string(), settings_manager).await?;
            ("pp_doclayout_s".to_string(), status)
        }
        "mirage" | "mirage_ocr" => {
            let s = settings_manager.get();
            let model_path = if !s.ocr.mirage_model_path.trim().is_empty() {
                PathBuf::from(s.ocr.mirage_model_path.trim())
            } else {
                dir.join("mirage.cact")
            };
            let dll_path = if !s.ocr.mirage_dll_path.trim().is_empty() {
                PathBuf::from(s.ocr.mirage_dll_path.trim())
            } else {
                dir.join("libcactus.dll")
            };

            let model_url = "https://huggingface.co/Cactus-Compute/mirage/resolve/main/mirage.cact";
            download_file_with_progress(client, model_url, &model_path, &engine, "mirage", &app_handle).await?;

            if !dll_path.is_file() {
                download_cactus_dll(client, &dll_path, &engine, "mirage", &app_handle).await?;
            }

            let status = check_model_status(engine.clone(), "mirage".to_string(), settings_manager).await?;
            ("mirage".to_string(), status)
        }
        "whistle" | "whistle_stt" | "whistle_speech" => {
            let s = settings_manager.get();
            let model_path = if !s.speech.whistle_model_path.trim().is_empty() {
                PathBuf::from(s.speech.whistle_model_path.trim())
            } else {
                dir.join("whistle.cact")
            };
            let dll_path = if !s.speech.whistle_dll_path.trim().is_empty() {
                PathBuf::from(s.speech.whistle_dll_path.trim())
            } else {
                dir.join("libcactus.dll")
            };

            let model_url = "https://huggingface.co/Cactus-Compute/whistle/resolve/main/whistle.cact";
            download_file_with_progress(client, model_url, &model_path, &engine, "whistle", &app_handle).await?;

            if !dll_path.is_file() {
                download_cactus_dll(client, &dll_path, &engine, "whistle", &app_handle).await?;
            }

            let status = check_model_status(engine.clone(), "whistle".to_string(), settings_manager).await?;
            ("whistle".to_string(), status)
        }
        "opus_mt" | "opus_mt_translator" | "opus" => {
            let pair = resolve_opus_pair(&model_id, settings_manager.inner());
            let pair_dir = dir.join(format!("opus-mt-{}", pair));
            let onnx_dir = pair_dir.join("onnx");
            let _ = std::fs::create_dir_all(&onnx_dir);

            let mirrors = [
                format!("https://huggingface.co/onnx-community/opus-mt-{}/resolve/main", pair),
                format!("https://huggingface.co/Xenova/opus-mt-{}/resolve/main", pair),
            ];

            let cfg_urls: Vec<String> = mirrors.iter().map(|b| format!("{}/config.json", b)).collect();
            let tok_urls: Vec<String> = mirrors.iter().map(|b| format!("{}/tokenizer.json", b)).collect();
            let enc_urls: Vec<String> = mirrors.iter().map(|b| format!("{}/onnx/encoder_model_quantized.onnx", b)).collect();
            let dec_urls: Vec<String> = mirrors.iter().map(|b| format!("{}/onnx/decoder_model_merged_quantized.onnx", b)).collect();

            let cfg_refs: Vec<&str> = cfg_urls.iter().map(|s| s.as_str()).collect();
            let tok_refs: Vec<&str> = tok_urls.iter().map(|s| s.as_str()).collect();
            let enc_refs: Vec<&str> = enc_urls.iter().map(|s| s.as_str()).collect();
            let dec_refs: Vec<&str> = dec_urls.iter().map(|s| s.as_str()).collect();

            let tok_target = pair_dir.join("tokenizer.json");

            download_with_mirrors_ua(client, &cfg_refs, &pair_dir.join("config.json"), &engine, &pair, &app_handle, DEFAULT_BROWSER_USER_AGENT).await?;
            download_with_mirrors_ua(client, &tok_refs, &tok_target, &engine, &pair, &app_handle, DEFAULT_BROWSER_USER_AGENT).await?;
            download_with_mirrors_ua(client, &enc_refs, &onnx_dir.join("encoder_model_quantized.onnx"), &engine, &pair, &app_handle, DEFAULT_BROWSER_USER_AGENT).await?;
            download_with_mirrors_ua(client, &dec_refs, &onnx_dir.join("decoder_model_merged_quantized.onnx"), &engine, &pair, &app_handle, DEFAULT_BROWSER_USER_AGENT).await?;

            // Automatyczna naprawa błędu serializacji Transformers.js ("precompiled_charsmap": null)
            if let Ok(tok_str) = std::fs::read_to_string(&tok_target) {
                let cleaned = tok_str
                    .replace(r#""normalizer":{"precompiled_charsmap":null,"type":"Precompiled"}"#, r#""normalizer":null"#)
                    .replace(r#""normalizer":{"type":"Precompiled","precompiled_charsmap":null}"#, r#""normalizer":null"#);
                let _ = std::fs::write(&tok_target, cleaned);
            }

            let status = check_model_status(engine.clone(), pair.clone(), settings_manager).await?;
            (pair, status)
        }
        "tesseract" | "tesseract_ocr" => {
            let abs_dir = to_clean_abs_path(&dir);
            let _ = std::fs::create_dir_all(&abs_dir);

            let setup_name = "tesseract-ocr-w64-setup-5.4.0.20240606.exe";
            let setup_url = "https://github.com/UB-Mannheim/tesseract/releases/download/v5.4.0.20240606/tesseract-ocr-w64-setup-5.4.0.20240606.exe";
            let installer_path = abs_dir.join(setup_name);

            download_file_with_progress(client, setup_url, &installer_path, &engine, "tesseract", &app_handle)
                .await?;
            if let Err(e) = validate_file_magic(&installer_path, b"MZ", "plikiem wykonywalnym (.exe)") {
                let _ = std::fs::remove_file(&installer_path);
                return Err(e);
            }

            let meta = DownloadMeta { app_handle: &app_handle, engine: &engine, model_id: "tesseract" };
            emit_progress(
                &meta,
                "Instalacja Tesseract OCR (może pojawić się okno UAC)...",
                0,
                0,
                100.0,
                "extracting",
                None,
            );

            // NSIS /D= musi być ostatnim argumentem i bez cudzysłowów (nawet przy spacjach w ścieżce)
            let nsis_params = format!("/S /D={}", abs_dir.display());
            let exit_code = run_installer_elevated_and_wait(&installer_path, &nsis_params).await?;

            let installed_exe = if abs_dir.join("tesseract.exe").is_file() {
                Some(abs_dir.join("tesseract.exe"))
            } else {
                find_tesseract_exe(&abs_dir, None, false)
            };

            let Some(exe_path) = installed_exe else {
                return Err(format!(
                    "Instalator zakończył działanie (kod {}), ale nie odnaleziono tesseract.exe. Możesz uruchomić pobrany instalator ręcznie: {}",
                    exit_code,
                    installer_path.display()
                ));
            };

            let _ = std::fs::remove_file(&installer_path);

            // Upewnij się, że podstawowe dane językowe tessdata (eng, pol) są obecne obok tesseract.exe
            if let Some(exe_dir) = exe_path.parent() {
                let tessdata_dir = exe_dir.join("tessdata");
                let _ = std::fs::create_dir_all(&tessdata_dir);
                let langs = [
                    (
                        "eng.traineddata",
                        "https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/main/eng.traineddata",
                        true,
                    ),
                    (
                        "pol.traineddata",
                        "https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/main/pol.traineddata",
                        false,
                    ),
                ];
                for (fname, lang_url, required_lang) in langs {
                    let target_lang = tessdata_dir.join(fname);
                    if !target_lang.is_file() {
                        let dl_res = download_file_with_progress(
                            client,
                            lang_url,
                            &target_lang,
                            &engine,
                            "tesseract",
                            &app_handle,
                        )
                        .await;
                        if let Err(err) = dl_res {
                            if required_lang {
                                log::warn!("Nie udało się pobrać {}: {}", fname, err);
                            } else {
                                log::warn!("Pominięto opcjonalny pakiet {}: {}", fname, err);
                            }
                        }
                    }
                }
            }

            sync_ocr_exe_path_in_settings(settings_manager.inner(), "tesseract_ocr", &exe_path);
            let mut status = check_model_status(engine.clone(), "tesseract".to_string(), settings_manager).await?;
            status.resolved_binary_path = Some(to_clean_abs_path(&exe_path).to_string_lossy().to_string());
            ("tesseract".to_string(), status)
        }
        "capture2text" | "capture2text_ocr" => {
            let abs_dir = to_clean_abs_path(&dir);
            let _ = std::fs::create_dir_all(&abs_dir);

            let zip_name = "Capture2Text_v4.6.3_64bit.zip";
            let zip_url = "https://sourceforge.net/projects/capture2text/files/Capture2Text/Capture2Text_v4.6.3/Capture2Text_v4.6.3_64bit.zip/download";
            let target_zip = abs_dir.join(zip_name);

            // SourceForge zwraca bezpośrednie przekierowanie na binarkę przy nagłówku User-Agent typu curl
            download_file_with_progress_ua(
                client,
                zip_url,
                &target_zip,
                &engine,
                "capture2text",
                &app_handle,
                "curl/8.5.0",
            )
            .await?;

            if let Err(e) = validate_file_magic(&target_zip, b"PK\x03\x04", "archiwum ZIP") {
                let _ = std::fs::remove_file(&target_zip);
                return Err(e);
            }

            let meta = DownloadMeta { app_handle: &app_handle, engine: &engine, model_id: "capture2text" };
            emit_progress(&meta, zip_name, 0, 0, 100.0, "extracting", None);

            let extract_res = extract_zip_native(&target_zip, &abs_dir);
            let _ = std::fs::remove_file(&target_zip);
            extract_res?;

            // Jeśli archiwum wypakowało się do podfolderu (np. Capture2Text_v4.6.3_64bit/), przenieś zawartość wyżej
            if !abs_dir.join("Capture2Text_CLI.exe").is_file()
                && let Some(nested_cli) = find_capture2text_in_dir(&abs_dir)
                && let Some(nested_dir) = nested_cli.parent()
                && nested_dir != abs_dir.as_path()
                && let Ok(entries) = std::fs::read_dir(nested_dir)
            {
                for entry in entries.flatten() {
                    let dest = abs_dir.join(entry.file_name());
                    if !dest.exists() {
                        let _ = std::fs::rename(entry.path(), dest);
                    }
                }
                let _ = std::fs::remove_dir(nested_dir);
            }

            let exe_path = find_capture2text_in_dir(&abs_dir)
                .ok_or_else(|| "W pobranym archiwum Capture2Text nie odnaleziono pliku Capture2Text_CLI.exe".to_string())?;

            sync_ocr_exe_path_in_settings(settings_manager.inner(), "capture2text_ocr", &exe_path);
            let mut status = check_model_status(engine.clone(), "capture2text".to_string(), settings_manager).await?;
            status.resolved_binary_path = Some(to_clean_abs_path(&exe_path).to_string_lossy().to_string());
            ("capture2text".to_string(), status)
        }
        _ => return Err(format!("Nieobsługiwany silnik do pobrania: {}", engine)),
    };

    let meta = DownloadMeta { app_handle: &app_handle, engine: &engine, model_id: &resolved_id };
    emit_progress(
        &meta,
        "",
        final_status.total_size_bytes,
        final_status.total_size_bytes,
        100.0,
        "completed",
        None,
    );

    Ok(final_status)
}

#[tauri::command]
pub async fn open_models_folder(
    engine: Option<String>,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<String, String> {
    let app_settings = settings_manager.get();
    let dir = match engine.as_deref() {
        Some(e) if !e.trim().is_empty() => {
            let c_engine = canonical_engine_name(e);
            let base_dir = resolve_engine_models_dir(e, settings_manager.inner());
            let detected_exe = match c_engine {
                "tesseract" => find_tesseract_exe(&base_dir, Some(settings_manager.inner()), true),
                "capture2text" => find_capture2text_exe(&base_dir, Some(settings_manager.inner()), true),
                _ => None,
            };
            if let Some(exe) = detected_exe {
                exe.parent()
                    .filter(|p| !p.as_os_str().is_empty())
                    .map(to_clean_abs_path)
                    .unwrap_or(base_dir)
            } else {
                let custom_file = match c_engine {
                    "pp_doclayout" => app_settings.ocr.pp_doclayout_model_path.trim(),
                    "mirage" => app_settings.ocr.mirage_model_path.trim(),
                    "whistle" => app_settings.speech.whistle_model_path.trim(),
                    _ => "",
                };
                if !custom_file.is_empty() {
                    PathBuf::from(custom_file)
                        .parent()
                        .filter(|p| !p.as_os_str().is_empty())
                        .map(|p| p.to_path_buf())
                        .unwrap_or(base_dir)
                } else {
                    base_dir
                }
            }
        }
        _ => {
            let global = app_settings.global_models_dir.trim();
            if !global.is_empty() {
                PathBuf::from(global)
            } else {
                PathBuf::from("models")
            }
        }
    };

    let _ = std::fs::create_dir_all(&dir);

    #[cfg(windows)]
    {
        std::process::Command::new("explorer")
            .arg(&dir)
            .spawn()
            .map_err(|e| format!("Błąd otwierania folderu w eksploratorze: {}", e))?;
    }

    Ok(dir.to_string_lossy().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_canonical_engine_name_aliases() {
        assert_eq!(canonical_engine_name("pp_doclayout"), "pp_doclayout");
        assert_eq!(canonical_engine_name("doclayout"), "pp_doclayout");
        assert_eq!(canonical_engine_name("whistle_speech"), "whistle");
        assert_eq!(canonical_engine_name("whistle_stt"), "whistle");
        assert_eq!(canonical_engine_name("mirage_ocr"), "mirage");
        assert_eq!(canonical_engine_name("opus_mt_translator"), "opus_mt");
        assert_eq!(canonical_engine_name("tesseract_ocr"), "tesseract");
        assert_eq!(canonical_engine_name("capture2text_ocr"), "capture2text");
    }

    #[test]
    fn test_validate_file_magic() {
        let tmp_dir = std::env::temp_dir().join(format!("visiglot_magic_test_{}", uuid::Uuid::new_v4()));
        let _ = std::fs::create_dir_all(&tmp_dir);

        let zip_file = tmp_dir.join("ok.zip");
        std::fs::write(&zip_file, b"PK\x03\x04dummy").unwrap();
        assert!(validate_file_magic(&zip_file, b"PK\x03\x04", "archiwum ZIP").is_ok());

        let html_file = tmp_dir.join("bad.zip");
        std::fs::write(&html_file, b"<!DOCTYPE html>").unwrap();
        assert!(validate_file_magic(&html_file, b"PK\x03\x04", "archiwum ZIP").is_err());

        let exe_file = tmp_dir.join("setup.exe");
        std::fs::write(&exe_file, b"MZ\x90\x00").unwrap();
        assert!(validate_file_magic(&exe_file, b"MZ", "plikem EXE").is_ok());

        let _ = std::fs::remove_dir_all(&tmp_dir);
    }

    #[test]
    fn test_to_clean_abs_path_strips_verbatim_prefix() {
        let cwd = std::env::current_dir().unwrap();
        let cleaned = to_clean_abs_path(&cwd);
        let s = cleaned.to_string_lossy();
        assert!(!s.starts_with(r"\\?\"), "Path should not retain \\\\?\\ prefix: {}", s);
    }

    #[test]
    fn test_normalize_ppocr_tier() {
        assert_eq!(normalize_ppocr_tier("tiny"), "tiny");
        assert_eq!(normalize_ppocr_tier("small"), "small");
        assert_eq!(normalize_ppocr_tier("medium"), "medium");
        assert_eq!(normalize_ppocr_tier("base"), "medium");
        assert_eq!(normalize_ppocr_tier("server"), "medium");
        assert_eq!(normalize_ppocr_tier(""), "small");
    }

    #[test]
    fn test_part_file_path_appends_part_suffix() {
        let p = Path::new("models/pp_ocrv6/PP-OCRv6_det_tiny.onnx");
        assert_eq!(
            part_file_path(p),
            PathBuf::from("models/pp_ocrv6/PP-OCRv6_det_tiny.onnx.part")
        );
        let json_p = Path::new("models/piper/pl_PL-gosia-medium.onnx.json");
        assert_eq!(
            part_file_path(json_p),
            PathBuf::from("models/piper/pl_PL-gosia-medium.onnx.json.part")
        );
    }

    #[test]
    fn test_parse_content_range_total() {
        assert_eq!(parse_content_range_total("bytes 0-1023/1829618"), Some(1829618));
        assert_eq!(parse_content_range_total("bytes */4096"), Some(4096));
        assert_eq!(parse_content_range_total("bytes 0-10/*"), None);
        assert_eq!(parse_content_range_total("bytes */0"), None);
        assert_eq!(parse_content_range_total("invalid"), None);
    }

    #[test]
    fn test_parse_retry_after_secs() {
        assert_eq!(parse_retry_after_secs("3"), Some(3));
        assert_eq!(parse_retry_after_secs("1.2"), Some(2));
        assert_eq!(parse_retry_after_secs("120"), Some(10));
        assert_eq!(parse_retry_after_secs("0"), None);
        assert_eq!(parse_retry_after_secs("Wed, 21 Oct 2026 07:28:00 GMT"), None);
    }

    #[test]
    fn test_format_error_chain_includes_nested_sources() {
        #[derive(Debug)]
        struct Outer(std::io::Error);
        impl std::fmt::Display for Outer {
            fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                write!(f, "outer failure")
            }
        }
        impl std::error::Error for Outer {
            fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
                Some(&self.0)
            }
        }

        let err = Outer(std::io::Error::new(std::io::ErrorKind::TimedOut, "connect timed out"));
        assert_eq!(format_error_chain(&err), "outer failure -> connect timed out");
    }

    #[test]
    fn test_ppocrv6_asset_urls_prefers_huggingface_and_github_mirrors() {
        let tiny = ppocrv6_asset_urls("tiny");
        assert_eq!(tiny.det_file, "PP-OCRv6_det_tiny.onnx");
        assert_eq!(tiny.rec_file, "PP-OCRv6_rec_tiny.onnx");
        assert_eq!(tiny.dict_file, "ppocrv6_tiny_dict.txt");
        assert!(tiny.det_urls[0].starts_with("https://huggingface.co/"));
        assert!(tiny.det_urls.iter().any(|u| u.contains("modelscope.cn")));
        assert!(tiny.dict_urls[0].starts_with("https://raw.githubusercontent.com/"));

        let small = ppocrv6_asset_urls("small");
        assert_eq!(small.dict_file, "ppocrv6_dict.txt");
        assert!(small.rec_urls[0].starts_with("https://huggingface.co/"));
    }

    #[test]
    fn test_resolve_engine_models_dir_aliases_and_fallback() {
        let tmp_dir = std::env::temp_dir().join(format!("visiglot_models_dir_test_{}", uuid::Uuid::new_v4()));
        for sub in ["whistle", "tesseract", "capture2text"] {
            std::fs::create_dir_all(tmp_dir.join(sub)).unwrap();
        }
        let sm = SettingsManager::new(tmp_dir.clone());
        sm.update(|s| {
            s.global_models_dir = tmp_dir.to_string_lossy().to_string();
        })
        .unwrap();

        assert_eq!(resolve_engine_models_dir("whistle_speech", &sm), tmp_dir.join("whistle"));
        assert_eq!(resolve_engine_models_dir("whistle_stt", &sm), tmp_dir.join("whistle"));
        assert_eq!(resolve_engine_models_dir("tesseract_ocr", &sm), tmp_dir.join("tesseract"));
        assert_eq!(resolve_engine_models_dir("capture2text_ocr", &sm), tmp_dir.join("capture2text"));
        assert_eq!(resolve_engine_models_dir("custom_unknown", &sm), tmp_dir.join("custom_unknown"));

        let _ = std::fs::remove_dir_all(&tmp_dir);
    }

    #[test]
    fn test_find_tesseract_and_capture2text_in_custom_dirs() {
        let tmp_dir = std::env::temp_dir().join(format!("visiglot_exe_find_test_{}", uuid::Uuid::new_v4()));
        let tess_dir = tmp_dir.join("tess");
        let c2t_dir = tmp_dir.join("c2t");
        std::fs::create_dir_all(tess_dir.join("bin")).unwrap();
        std::fs::create_dir_all(c2t_dir.join("Capture2Text")).unwrap();

        let tess_exe = tess_dir.join("bin").join("tesseract.exe");
        let c2t_exe = c2t_dir.join("Capture2Text").join("Capture2Text_CLI.exe");
        std::fs::write(&tess_exe, b"MZ").unwrap();
        std::fs::write(&c2t_exe, b"MZ").unwrap();

        let found_tess = find_tesseract_exe(&tess_dir, None, false).expect("Should find tesseract.exe in bin/");
        assert!(found_tess.ends_with("tesseract.exe"));
        assert!(!found_tess.to_string_lossy().starts_with(r"\\?\"));

        let found_c2t = find_capture2text_exe(&c2t_dir, None, false).expect("Should find Capture2Text_CLI.exe");
        assert!(found_c2t.ends_with("Capture2Text_CLI.exe"));
        assert!(!found_c2t.to_string_lossy().starts_with(r"\\?\"));

        let _ = std::fs::remove_dir_all(&tmp_dir);
    }
}
