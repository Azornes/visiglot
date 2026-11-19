mod downloader;
mod types;
#[cfg(test)]
mod tests;

use crate::config::SettingsManager;
use crate::ocr::tool_detection::{
    find_capture2text_exe, find_capture2text_in_dir, find_tesseract_exe, to_clean_abs_path,
};
use downloader::{
    build_download_clients, download_cactus_dll, download_file_with_progress,
    download_file_with_progress_ua, download_with_mirrors_ua, emit_progress, extract_zip_native,
    ppocrv6_asset_urls, run_installer_elevated_and_wait, validate_file_magic, DownloadMeta,
    DEFAULT_BROWSER_USER_AGENT,
};
use std::path::PathBuf;
use std::sync::Arc;
use tauri::{AppHandle, State};
use types::{calculate_tool_size, sync_ocr_exe_path_in_settings};

pub use types::{
    canonical_engine_name, check_file_info, find_piper_exe, has_ppocrv6_det_in_config,
    normalize_ppocr_tier, parse_piper_voice_id, resolve_engine_models_dir, resolve_opus_pair,
    ModelDownloadProgress, ModelFileInfo, ModelStatus,
};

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
            let app_settings = settings_manager.get();
            let found_exe = find_tesseract_exe(&dir, Some(&app_settings), true);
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
            let app_settings = settings_manager.get();
            let found_exe = find_capture2text_exe(&dir, Some(&app_settings), true);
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
                "tesseract" => find_tesseract_exe(&base_dir, Some(&app_settings), true),
                "capture2text" => find_capture2text_exe(&base_dir, Some(&app_settings), true),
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

    crate::commands::reveal_path_in_explorer(&dir)?;

    Ok(dir.to_string_lossy().to_string())
}
