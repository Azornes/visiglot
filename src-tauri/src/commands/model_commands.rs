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

pub fn resolve_engine_models_dir(engine: &str, settings_manager: &SettingsManager) -> PathBuf {
    let app_settings = settings_manager.get();

    match engine {
        "piper" | "piper_tts" => {
            let user_dir = app_settings.tts.piper_models_dir.trim();
            if !user_dir.is_empty() {
                let p = PathBuf::from(user_dir);
                if p.exists() {
                    return p;
                }
            }
            let candidates = [
                PathBuf::from("models/piper"),
                PathBuf::from("models/tts/piper"),
                PathBuf::from("../models/piper"),
            ];
            for c in &candidates {
                if c.exists() {
                    return c.clone();
                }
            }
            PathBuf::from("models/piper")
        }
        "pocket" | "pocket_tts" => PathBuf::from("models/pocket_tts"),
        "rapid_ocr" => PathBuf::from("models/rapid_ocr"),
        "mirage" | "mirage_ocr" => PathBuf::from("models/mirage"),
        _ => PathBuf::from("models").join(engine),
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

#[tauri::command]
pub async fn check_model_status(
    engine: String,
    model_id: String,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<ModelStatus, String> {
    let dir = resolve_engine_models_dir(&engine, settings_manager.inner());

    match engine.as_str() {
        "piper" | "piper_tts" => {
            let voice = if model_id.trim().is_empty() {
                "pl_PL-gosia-medium"
            } else {
                model_id.trim()
            };

            let onnx_name = format!("{}.onnx", voice);
            let json_name = format!("{}.onnx.json", voice);

            let onnx_path = dir.join(&onnx_name);
            let json_path = dir.join(&json_name);

            let onnx_exists = onnx_path.is_file();
            let json_exists = json_path.is_file();

            let onnx_size = if onnx_exists {
                onnx_path.metadata().ok().map(|m| m.len())
            } else {
                None
            };

            let json_size = if json_exists {
                json_path.metadata().ok().map(|m| m.len())
            } else {
                None
            };

            let total_size = onnx_size.unwrap_or(0) + json_size.unwrap_or(0);
            let binary = find_piper_exe(&dir);

            let files = vec![
                ModelFileInfo {
                    file_name: onnx_name,
                    exists: onnx_exists,
                    size_bytes: onnx_size,
                },
                ModelFileInfo {
                    file_name: json_name,
                    exists: json_exists,
                    size_bytes: json_size,
                },
            ];

            Ok(ModelStatus {
                engine,
                model_id: voice.to_string(),
                installed: onnx_exists && json_exists,
                destination_dir: dir.to_string_lossy().to_string(),
                files,
                total_size_bytes: total_size,
                has_binary: binary.is_some(),
                binary_name: binary.map(|b| b.file_name().unwrap_or_default().to_string_lossy().to_string()),
            })
        }
        "pocket" | "pocket_tts" => {
            let tier = if model_id.trim().is_empty() { "18.2m" } else { model_id.trim() };
            let file_name = format!("pocket_{}.safetensors", tier);
            let file_path = dir.join(&file_name);
            let exists = file_path.is_file();
            let size = if exists { file_path.metadata().ok().map(|m| m.len()) } else { None };

            Ok(ModelStatus {
                engine,
                model_id: tier.to_string(),
                installed: exists,
                destination_dir: dir.to_string_lossy().to_string(),
                files: vec![ModelFileInfo {
                    file_name,
                    exists,
                    size_bytes: size,
                }],
                total_size_bytes: size.unwrap_or(0),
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

    match engine.as_str() {
        "piper" | "piper_tts" => {
            let voice = if model_id.trim().is_empty() {
                "pl_PL-gosia-medium".to_string()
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
            let tier = if model_id.trim().is_empty() { "18.2m" } else { model_id.trim() };
            let file_name = format!("pocket_{}.safetensors", tier);
            let target_path = dir.join(&file_name);

            let url = format!(
                "https://huggingface.co/kyutai/pocket-tts/resolve/main/{}",
                file_name
            );

            download_file_with_progress(&client, &url, &target_path, &engine, tier, &app_handle).await?;
            check_model_status(engine, tier.to_string(), settings_manager).await
        }
        _ => Err(format!("Nieobsługiwany silnik do pobrania: {}", engine)),
    }
}

#[tauri::command]
pub async fn open_models_folder(
    engine: Option<String>,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<String, String> {
    let dir = match engine.as_deref() {
        Some(e) => resolve_engine_models_dir(e, settings_manager.inner()),
        None => PathBuf::from("models"),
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
