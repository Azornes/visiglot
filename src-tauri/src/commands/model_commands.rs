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

pub fn canonical_engine_name(engine: &str) -> &'static str {
    let clean = engine.trim().to_lowercase();
    match clean.as_str() {
        "piper" | "piper_tts" => "piper",
        "pocket" | "pocket_tts" => "pocket_tts",
        "rapid_ocr" | "rapidocr" => "rapid_ocr",
        "pp_ocrv6" | "ppocrv6" | "pp_ocr" => "pp_ocrv6",
        "pp_doclayout" | "doclayout" => "pp_doclayout",
        "mirage" | "mirage_ocr" => "mirage",
        "whistle" | "whistle_stt" => "whistle",
        "opus_mt" | "opus_mt_translator" | "opus" => "opus_mt",
        _ => "models",
    }
}

pub fn resolve_engine_models_dir(engine: &str, settings_manager: &SettingsManager) -> PathBuf {
    let app_settings = settings_manager.get();
    let canonical = engine.trim().to_lowercase();
    let c_engine = match canonical.as_str() {
        "piper" | "piper_tts" => "piper",
        "pocket" | "pocket_tts" => "pocket_tts",
        "rapid_ocr" | "rapidocr" => "rapid_ocr",
        "pp_ocrv6" | "ppocrv6" | "pp_ocr" => "pp_ocrv6",
        "pp_doclayout" | "doclayout" => "pp_doclayout",
        "mirage" | "mirage_ocr" => "mirage",
        "whistle" | "whistle_stt" => "whistle",
        "opus_mt" | "opus_mt_translator" | "opus" => "opus_mt",
        other => other,
    };

    // 0. Sprawdź ujednolicony magazyn konfiguracji wtyczek (plugin_configs)
    let plugin_ids_to_check = [c_engine, canonical.as_str()];
    for pid in plugin_ids_to_check {
        if let Some(serde_json::Value::Object(map)) = app_settings.plugin_configs.get(pid) {
            for key in &["models_dir", "model_path", "models_path", "model_dir"] {
                if let Some(val) = map.get(*key) {
                    if let Some(s) = val.as_str() {
                        let trimmed = s.trim();
                        if !trimmed.is_empty() {
                            return PathBuf::from(trimmed);
                        }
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

    // Check system PATH
    if let Ok(path) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path) {
            let p = dir.join("piper.exe");
            if p.is_file() {
                return Some(p);
            }
        }
    }

    None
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
            })
        }
        "pp_ocrv6" | "ppocrv6" | "pp_ocr" => {
            let tier = if model_id.trim().is_empty() {
                let s = settings_manager.get();
                if s.ocr.pp_ocrv6_tier.is_empty() {
                    "small".to_string()
                } else {
                    s.ocr.pp_ocrv6_tier
                }
            } else {
                model_id.trim().to_string()
            };

            // Sprawdzamy konwencję RapidOCR (PP-OCRv6_det_{tier}.onnx) lub Paddle (ppocrv6_{tier}_det.onnx)
            let det_alt1 = dir.join(format!("PP-OCRv6_det_{}.onnx", tier));
            let det_alt2 = dir.join(format!("ppocrv6_{}_det.onnx", tier));
            let rec_alt1 = dir.join(format!("PP-OCRv6_rec_{}.onnx", tier));
            let rec_alt2 = dir.join(format!("ppocrv6_{}_rec.onnx", tier));
            let dict_p = dir.join("ppocrv6_dict.txt");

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
            })
        }
        "pp_doclayout" | "doclayout" => {
            let f1 = check_file_info(&dir.join("pp_doclayout_s.onnx"));
            let f2 = check_file_info(&dir.join("pp_doclayout.onnx"));
            let active = if f1.exists { f1 } else { f2 };

            Ok(ModelStatus {
                engine,
                model_id: "pp_doclayout_s".to_string(),
                installed: active.exists,
                destination_dir: dir.to_string_lossy().to_string(),
                total_size_bytes: active.size_bytes.unwrap_or(0),
                files: vec![active],
                has_binary: true,
                binary_name: None,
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
            })
        }
        "whistle" | "whistle_stt" => {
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
            })
        }
        "opus_mt" | "opus_mt_translator" | "opus" => {
            let mut files = Vec::new();
            let mut total_size = 0u64;
            if dir.is_dir() {
                if let Ok(entries) = std::fs::read_dir(&dir) {
                    for entry in entries.flatten() {
                        let path = entry.path();
                        if path.is_file() {
                            let f = check_file_info(&path);
                            total_size += f.size_bytes.unwrap_or(0);
                            files.push(f);
                        } else if path.is_dir() {
                            files.push(ModelFileInfo {
                                file_name: path.file_name().unwrap_or_default().to_string_lossy().to_string(),
                                exists: true,
                                size_bytes: None,
                            });
                        }
                    }
                }
            }
            let installed = !files.is_empty();

            Ok(ModelStatus {
                engine,
                model_id: if model_id.trim().is_empty() { "opus-mt".to_string() } else { model_id },
                installed,
                destination_dir: dir.to_string_lossy().to_string(),
                files,
                total_size_bytes: total_size,
                has_binary: true,
                binary_name: None,
            })
        }
        _ => Err(format!("Nieobsługiwany silnik modeli: {}", engine)),
    }
}

async fn download_file_with_progress(
    client: &reqwest::Client,
    url: &str,
    target_path: &Path,
    engine: &str,
    model_id: &str,
    app_handle: &AppHandle,
) -> Result<(), String> {
    let file_name = target_path
        .file_name()
        .map(|f| f.to_string_lossy().to_string())
        .unwrap_or_else(|| "file".to_string());

    let _ = app_handle.emit(
        "model-download-progress",
        ModelDownloadProgress {
            engine: engine.to_string(),
            model_id: model_id.to_string(),
            file_name: file_name.clone(),
            downloaded_bytes: 0,
            total_bytes: 0,
            percent: 0.0,
            status: "downloading".to_string(),
            error: None,
        },
    );

    let resp = client
        .get(url)
        .header("User-Agent", "Visiglot/3.1 (Desktop)")
        .send()
        .await
        .map_err(|e| format!("Błąd żądania HTTP dla {}: {}", url, e))?;

    if !resp.status().is_success() {
        let err_msg = format!("Błąd pobierania z {}: HTTP {}", url, resp.status());
        let _ = app_handle.emit(
            "model-download-progress",
            ModelDownloadProgress {
                engine: engine.to_string(),
                model_id: model_id.to_string(),
                file_name: file_name.clone(),
                downloaded_bytes: 0,
                total_bytes: 0,
                percent: 0.0,
                status: "error".to_string(),
                error: Some(err_msg.clone()),
            },
        );
        return Err(err_msg);
    }

    let total_bytes = resp.content_length().unwrap_or(0);
    let tmp_path = target_path.with_extension("download_tmp");

    if let Some(parent) = target_path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }

    let mut file = tokio::fs::File::create(&tmp_path)
        .await
        .map_err(|e| format!("Błąd tworzenia pliku tymczasowego {}: {}", tmp_path.display(), e))?;

    let mut stream = resp.bytes_stream();
    let mut downloaded_bytes: u64 = 0;
    let mut last_emit = std::time::Instant::now();

    use tokio::io::AsyncWriteExt;
    while let Some(chunk_res) = stream.next().await {
        let chunk = chunk_res.map_err(|e| format!("Błąd strumienia pobierania: {}", e))?;
        file.write_all(&chunk)
            .await
            .map_err(|e| format!("Błąd zapisu do pliku: {}", e))?;

        downloaded_bytes += chunk.len() as u64;

        if last_emit.elapsed().as_millis() > 100 || (total_bytes > 0 && downloaded_bytes >= total_bytes) {
            let percent = if total_bytes > 0 {
                (downloaded_bytes as f32 / total_bytes as f32) * 100.0
            } else {
                0.0
            };

            let _ = app_handle.emit(
                "model-download-progress",
                ModelDownloadProgress {
                    engine: engine.to_string(),
                    model_id: model_id.to_string(),
                    file_name: file_name.clone(),
                    downloaded_bytes,
                    total_bytes,
                    percent,
                    status: "downloading".to_string(),
                    error: None,
                },
            );
            last_emit = std::time::Instant::now();
        }
    }

    file.flush()
        .await
        .map_err(|e| format!("Błąd flushowania pliku: {}", e))?;
    drop(file);

    // Atomic rename from tmp_path to target_path
    if target_path.exists() {
        let _ = std::fs::remove_file(target_path);
    }
    std::fs::rename(&tmp_path, target_path)
        .map_err(|e| format!("Błąd zapisu docelowego pliku {}: {}", target_path.display(), e))?;

    let _ = app_handle.emit(
        "model-download-progress",
        ModelDownloadProgress {
            engine: engine.to_string(),
            model_id: model_id.to_string(),
            file_name,
            downloaded_bytes,
            total_bytes: downloaded_bytes,
            percent: 100.0,
            status: "completed".to_string(),
            error: None,
        },
    );

    Ok(())
}

fn extract_zip_native(zip_path: &Path, destination_dir: &Path) -> Result<(), String> {
    // 1. Try Windows built-in tar.exe (fastest, standard on Win10/11)
    let tar_status = std::process::Command::new("tar.exe")
        .args(&["-xf", zip_path.to_str().unwrap(), "-C", destination_dir.to_str().unwrap()])
        .output();

    if let Ok(out) = tar_status {
        if out.status.success() {
            return Ok(());
        }
    }

    // 2. Fallback to PowerShell Expand-Archive
    let ps_cmd = format!(
        "Expand-Archive -Path '{}' -DestinationPath '{}' -Force",
        zip_path.display(),
        destination_dir.display()
    );

    let ps_status = std::process::Command::new("powershell")
        .args(&["-NoProfile", "-NonInteractive", "-Command", &ps_cmd])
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

#[tauri::command]
pub async fn download_model(
    engine: String,
    model_id: String,
    app_handle: AppHandle,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<ModelStatus, String> {
    let dir = resolve_engine_models_dir(&engine, settings_manager.inner());
    let _ = std::fs::create_dir_all(&dir);

    let client = reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| format!("Błąd tworzenia klienta HTTP: {}", e))?;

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
            download_file_with_progress(&client, &json_url, &target_json, &engine, &voice, &app_handle).await?;

            // 2. Download onnx weights
            download_file_with_progress(&client, &onnx_url, &target_onnx, &engine, &voice, &app_handle).await?;

            // 3. Ensure Piper Windows executable is present
            if find_piper_exe(&dir).is_none() {
                let _ = app_handle.emit(
                    "model-download-progress",
                    ModelDownloadProgress {
                        engine: engine.clone(),
                        model_id: voice.clone(),
                        file_name: "piper_windows_amd64.zip".to_string(),
                        downloaded_bytes: 0,
                        total_bytes: 0,
                        percent: 0.0,
                        status: "downloading".to_string(),
                        error: None,
                    },
                );

                let piper_zip_url =
                    "https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_windows_amd64.zip";
                let target_zip = dir.join("piper_windows_amd64.zip");

                download_file_with_progress(&client, piper_zip_url, &target_zip, &engine, &voice, &app_handle).await?;

                let _ = app_handle.emit(
                    "model-download-progress",
                    ModelDownloadProgress {
                        engine: engine.clone(),
                        model_id: voice.clone(),
                        file_name: "piper_windows_amd64.zip".to_string(),
                        downloaded_bytes: 0,
                        total_bytes: 0,
                        percent: 100.0,
                        status: "extracting".to_string(),
                        error: None,
                    },
                );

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

            check_model_status(engine, voice, settings_manager).await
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

            let url = format!(
                "https://huggingface.co/kyutai/pocket-tts/resolve/main/{}",
                file_name
            );

            download_file_with_progress(&client, &url, &target_path, &engine, &tier, &app_handle).await?;
            check_model_status(engine, tier, settings_manager).await
        }
        "rapid_ocr" | "rapidocr" => {
            let det_path = dir.join("PP-OCRv6_det_small.onnx");
            let rec_path = dir.join("PP-OCRv6_rec_small.onnx");
            let dict_path = dir.join("ppocrv6_dict.txt");

            let det_url = "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.9.0/onnx/PP-OCRv6/det/PP-OCRv6_det_small.onnx";
            let rec_url = "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.9.0/onnx/PP-OCRv6/rec/PP-OCRv6_rec_small.onnx";
            let dict_url = "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/master/paddle/PP-OCRv6/rec/PP-OCRv6_rec_small/ppocrv6_dict.txt";

            download_file_with_progress(&client, det_url, &det_path, &engine, "ppocrv6-small", &app_handle).await?;
            download_file_with_progress(&client, rec_url, &rec_path, &engine, "ppocrv6-small", &app_handle).await?;
            download_file_with_progress(&client, dict_url, &dict_path, &engine, "ppocrv6-small", &app_handle).await?;

            check_model_status(engine, "ppocrv6-small".to_string(), settings_manager).await
        }
        "pp_ocrv6" | "ppocrv6" | "pp_ocr" => {
            let tier = if model_id.trim().is_empty() {
                let s = settings_manager.get();
                if s.ocr.pp_ocrv6_tier.is_empty() { "small".to_string() } else { s.ocr.pp_ocrv6_tier }
            } else {
                model_id.trim().to_string()
            };

            let (det_remote, rec_remote) = match tier.as_str() {
                "tiny" => ("PP-OCRv6_det_tiny.onnx", "PP-OCRv6_rec_tiny.onnx"),
                "medium" => ("PP-OCRv6_det_medium.onnx", "PP-OCRv6_rec_medium.onnx"),
                _ => ("PP-OCRv6_det_small.onnx", "PP-OCRv6_rec_small.onnx"),
            };

            let det_url = format!("https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.9.0/onnx/PP-OCRv6/det/{}", det_remote);
            let rec_url = format!("https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.9.0/onnx/PP-OCRv6/rec/{}", rec_remote);
            let dict_url = "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/master/paddle/PP-OCRv6/rec/PP-OCRv6_rec_small/ppocrv6_dict.txt";

            let target_det = dir.join(det_remote);
            let target_rec = dir.join(rec_remote);
            let target_dict = dir.join("ppocrv6_dict.txt");

            download_file_with_progress(&client, &det_url, &target_det, &engine, &tier, &app_handle).await?;
            download_file_with_progress(&client, &rec_url, &target_rec, &engine, &tier, &app_handle).await?;
            download_file_with_progress(&client, dict_url, &target_dict, &engine, &tier, &app_handle).await?;

            // Tworzymy również aliasy pod standardową nazwę pliku wtyczki pp_ocrv6
            let alias_det = dir.join(format!("ppocrv6_{}_det.onnx", tier));
            let alias_rec = dir.join(format!("ppocrv6_{}_rec.onnx", tier));
            if !alias_det.exists() && target_det.exists() {
                let _ = std::fs::copy(&target_det, &alias_det);
            }
            if !alias_rec.exists() && target_rec.exists() {
                let _ = std::fs::copy(&target_rec, &alias_rec);
            }

            check_model_status(engine, tier, settings_manager).await
        }
        _ => Err(format!("Nieobsługiwany silnik do pobrania: {}", engine)),
    }
}

#[tauri::command]
pub async fn open_models_folder(
    engine: Option<String>,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<String, String> {
    let app_settings = settings_manager.get();
    let dir = match engine.as_deref() {
        Some(e) if !e.trim().is_empty() => resolve_engine_models_dir(e, settings_manager.inner()),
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
