use crate::config::SettingsManager;
use crate::ocr::tool_detection::{
    find_capture2text_in_dir, find_tesseract_exe, to_clean_abs_path,
};
use super::downloader::{
    build_download_clients, download_cactus_dll, download_file_with_progress,
    download_file_with_progress_ua, download_with_mirrors_ua, emit_progress, extract_zip_native,
    ppocrv6_asset_urls, run_installer_elevated_and_wait, validate_file_magic, DownloadClients,
    DownloadMeta, DEFAULT_BROWSER_USER_AGENT,
};
use super::integrity::{read_sidecar_sha256, verify_file_sha256};
use super::status::check_model_status_impl;
use super::types::{
    parse_piper_voice_id, resolve_cactus_paths, resolve_engine_models_dir,
    resolve_opus_pair, sync_ocr_exe_path_in_settings, CactusModelSpec, ModelStatus,
    MIRAGE_CACTUS_SPEC, WHISTLE_CACTUS_SPEC,
};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::AppHandle;

fn flatten_extracted_subdir(dest_dir: &Path, sub_dir: &Path, remove_empty_subdir: bool) {
    if !sub_dir.is_dir() {
        return;
    }
    if let Ok(entries) = std::fs::read_dir(sub_dir) {
        for entry in entries.flatten() {
            let dest = dest_dir.join(entry.file_name());
            if !dest.exists() {
                let _ = std::fs::rename(entry.path(), dest);
            }
        }
    }
    if remove_empty_subdir {
        let _ = std::fs::remove_dir(sub_dir);
    }
}

async fn download_ppocr_assets(
    client: &DownloadClients,
    dir: &Path,
    engine: &str,
    tier: &str,
    model_label: &str,
    app_handle: &AppHandle,
) -> Result<(PathBuf, PathBuf), String> {
    let assets = ppocrv6_asset_urls(tier);
    let target_det = dir.join(assets.det_file);
    let target_rec = dir.join(assets.rec_file);
    let target_dict = dir.join(assets.dict_file);

    for (urls, target_path) in [
        (&assets.det_urls, &target_det),
        (&assets.rec_urls, &target_rec),
        (&assets.dict_urls, &target_dict),
    ] {
        download_with_mirrors_ua(
            client,
            urls,
            target_path,
            engine,
            model_label,
            app_handle,
            DEFAULT_BROWSER_USER_AGENT,
        )
        .await?;
    }

    Ok((target_det, target_rec))
}

async fn download_cactus_model(
    client: &DownloadClients,
    dir: &Path,
    engine: &str,
    configured_paths: (&str, &str),
    spec: &CactusModelSpec,
    app_handle: &AppHandle,
    settings_manager: &Arc<SettingsManager>,
) -> Result<(String, ModelStatus), String> {
    let (configured_model_path, configured_dll_path) = configured_paths;
    let (model_path, dll_path) = resolve_cactus_paths(
        dir,
        configured_model_path,
        configured_dll_path,
        spec,
        false,
    );

    download_file_with_progress(
        client,
        spec.model_url,
        &model_path,
        engine,
        spec.model_id,
        app_handle,
    )
    .await?;

    if !dll_path.is_file() {
        download_cactus_dll(client, &dll_path, engine, spec.model_id, app_handle).await?;
    }

    let status = check_model_status_impl(
        engine.to_string(),
        spec.model_id.to_string(),
        settings_manager,
    )?;
    Ok((spec.model_id.to_string(), status))
}

/// Ensures `transcribe.dll` + GGML Vulkan runtime, Silero VAD, and VoxLingua LangID are present in `abs_dir`.
pub(crate) async fn ensure_transcribe_runtime_assets(
    clients: &super::downloader::DownloadClients,
    abs_dir: &Path,
    engine: &str,
    model_id: &str,
    app_handle: &AppHandle,
) -> Result<(), String> {
    let _ = std::fs::create_dir_all(abs_dir);
    let runtime_dir = abs_dir.join("runtime");
    let _ = std::fs::create_dir_all(&runtime_dir);

    if crate::speech::transcribe_ffi::find_runtime_dll(Some(abs_dir)).is_none() {
        let archive_name = "transcribe-native-0.5.1-windows-x86_64-cpu-vulkan.tar.gz";
        let runtime_url = "https://github.com/handy-computer/transcribe.cpp/releases/download/v0.5.1/transcribe-native-0.5.1-windows-x86_64-cpu-vulkan.tar.gz";
        let target_archive = abs_dir.join(archive_name);

        download_file_with_progress(
            clients,
            runtime_url,
            &target_archive,
            engine,
            model_id,
            app_handle,
        )
        .await?;
        let meta = DownloadMeta {
            app_handle,
            engine,
            model_id,
        };
        emit_progress(&meta, archive_name, 0, 0, 100.0, "extracting", None);

        let extract_res = extract_zip_native(&target_archive, &runtime_dir);
        let _ = std::fs::remove_file(&target_archive);
        extract_res?;

        let mut stack = vec![runtime_dir.clone()];
        while let Some(cur) = stack.pop() {
            if let Ok(entries) = std::fs::read_dir(&cur) {
                for entry in entries.flatten() {
                    let p = entry.path();
                    if p.is_dir() {
                        stack.push(p);
                    } else if p
                        .extension()
                        .and_then(|e| e.to_str())
                        .is_some_and(|e| e.eq_ignore_ascii_case("dll"))
                        && cur != runtime_dir
                    {
                        let dest = runtime_dir.join(entry.file_name());
                        if !dest.exists() {
                            let _ = std::fs::rename(&p, &dest);
                        }
                    }
                }
            }
        }
    }

    for spec in [crate::speech::SILERO_VAD_SPEC, crate::speech::VOXLINGUA_LANGID_SPEC] {
        let target = abs_dir.join(spec.filename);
        if target.is_file() {
            continue;
        }
        download_file_with_progress(clients, spec.url, &target, engine, model_id, app_handle)
            .await?;
        let meta = DownloadMeta {
            app_handle,
            engine,
            model_id,
        };
        emit_progress(&meta, spec.filename, 0, 0, 99.5, "verifying", None);
        if let Err(err) = verify_file_sha256(&target, Some(spec.sha256)) {
            let _ = std::fs::remove_file(&target);
            return Err(err);
        }
    }

    Ok(())
}

pub(super) async fn download_model_impl(
    engine: String,
    model_id: String,
    app_handle: AppHandle,
    settings_manager: &Arc<SettingsManager>,
) -> Result<ModelStatus, String> {
    let dir = resolve_engine_models_dir(&engine, settings_manager);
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
            if ocr_translator_sdk::find_piper_exe(&dir, None).is_none() {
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
                    log::warn!("Failed to extract piper_windows_amd64.zip automatically: {}", e);
                } else {
                    // If files extracted to models/piper/piper/*, move them up or verify
                    flatten_extracted_subdir(&dir, &dir.join("piper"), false);
                }
            }

            let status = check_model_status_impl(engine.clone(), voice.clone(), settings_manager)?;
            (voice, status)
        }
        "pocket" | "pocket_tts" => {
            let tier = if model_id.trim().is_empty() {
                let s = settings_manager.get();
                if s.tts.pocket_tier.is_empty() { "18.2m".to_string() } else { s.tts.pocket_tier }
            } else {
                model_id.trim().to_string()
            };
            let target_path = dir.join("tts_b6369a24.safetensors");
            let tokenizer_path = dir.join("tokenizer.model");
            let voice_path = dir.join("embeddings").join("alba.safetensors");

            let weights_url =
                "https://huggingface.co/kyutai/pocket-tts-without-voice-cloning/resolve/main/tts_b6369a24.safetensors";
            let tokenizer_url =
                "https://huggingface.co/kyutai/pocket-tts-without-voice-cloning/resolve/main/tokenizer.model";
            let voice_url =
                "https://huggingface.co/kyutai/pocket-tts-without-voice-cloning/resolve/main/embeddings/alba.safetensors";

            download_file_with_progress(client, tokenizer_url, &tokenizer_path, &engine, &tier, &app_handle).await?;
            download_file_with_progress(client, voice_url, &voice_path, &engine, &tier, &app_handle).await?;
            download_file_with_progress(client, weights_url, &target_path, &engine, &tier, &app_handle).await?;
            let status = check_model_status_impl(engine.clone(), tier.clone(), settings_manager)?;
            (tier, status)
        }
        "rapid_ocr" | "rapidocr" => {
            download_ppocr_assets(client, &dir, &engine, "small", "ppocrv6-small", &app_handle).await?;
            let status = check_model_status_impl(engine.clone(), "ppocrv6-small".to_string(), settings_manager)?;
            ("ppocrv6-small".to_string(), status)
        }
        "pp_ocrv6" | "ppocrv6" | "pp_ocr" => {
            let raw_tier = if model_id.trim().is_empty() {
                let s = settings_manager.get();
                if s.ocr.pp_ocrv6_tier.is_empty() { "small".to_string() } else { s.ocr.pp_ocrv6_tier }
            } else {
                model_id.trim().to_string()
            };
            let assets = ocr_translator_sdk::ppocrv6_asset_names(&raw_tier);
            let tier = assets.tier;
            let (target_det, target_rec) =
                download_ppocr_assets(client, &dir, &engine, tier, tier, &app_handle).await?;

            // Tworzymy również aliasy pod standardową nazwę pliku wtyczki pp_ocrv6
            let alias_det = dir.join(assets.det_candidates[1]);
            let alias_rec = dir.join(assets.rec_candidates[1]);
            for (src, dst) in [(&target_det, &alias_det), (&target_rec, &alias_rec)] {
                if src.exists()
                    && (!dst.exists()
                        || dst.metadata().ok().map(|m| m.len()) != src.metadata().ok().map(|m| m.len()))
                {
                    let _ = std::fs::copy(src, dst);
                }
            }

            let status = check_model_status_impl(engine.clone(), tier.to_string(), settings_manager)?;
            (tier.to_string(), status)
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
            let status = check_model_status_impl(engine.clone(), "pp_doclayout_s".to_string(), settings_manager)?;
            ("pp_doclayout_s".to_string(), status)
        }
        "mirage" | "mirage_ocr" => {
            let s = settings_manager.get();
            download_cactus_model(
                client,
                &dir,
                &engine,
                (&s.ocr.mirage_model_path, &s.ocr.mirage_dll_path),
                &MIRAGE_CACTUS_SPEC,
                &app_handle,
                settings_manager,
            )
            .await?
        }
        "whistle" | "whistle_stt" | "whistle_speech" => {
            let s = settings_manager.get();
            download_cactus_model(
                client,
                &dir,
                &engine,
                (&s.speech.whistle_model_path, &s.speech.whistle_dll_path),
                &WHISTLE_CACTUS_SPEC,
                &app_handle,
                settings_manager,
            )
            .await?
        }
        "opus_mt" | "opus_mt_translator" | "opus" => {
            let pair = resolve_opus_pair(&model_id, settings_manager);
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

            let status = check_model_status_impl(engine.clone(), pair.clone(), settings_manager)?;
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
            if let Err(e) = validate_file_magic(&installer_path, b"MZ", "Windows executable (.exe)") {
                let _ = std::fs::remove_file(&installer_path);
                return Err(e);
            }
            if let Some(expected_sha) = read_sidecar_sha256(&installer_path)
                && let Err(e) = verify_file_sha256(&installer_path, Some(&expected_sha))
            {
                let _ = std::fs::remove_file(&installer_path);
                return Err(e);
            }

            let meta = DownloadMeta { app_handle: &app_handle, engine: &engine, model_id: "tesseract" };
            emit_progress(
                &meta,
                "Installing Tesseract OCR (UAC prompt may appear)...",
                0,
                0,
                100.0,
                "extracting",
                None,
            );

            // NSIS /D= must be the last argument and unquoted (even when path contains spaces)
            let nsis_params = format!("/S /D={}", abs_dir.display());
            let exit_code = run_installer_elevated_and_wait(&installer_path, &nsis_params).await?;

            let installed_exe = if abs_dir.join("tesseract.exe").is_file() {
                Some(abs_dir.join("tesseract.exe"))
            } else {
                find_tesseract_exe(&abs_dir, None, false)
            };

            let Some(exe_path) = installed_exe else {
                return Err(format!(
                    "Installer exited (code {}), but tesseract.exe was not found. You can run the installer manually: {}",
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
                                log::warn!("Failed to download {}: {}", fname, err);
                            } else {
                                log::warn!("Skipped optional language pack {}: {}", fname, err);
                            }
                        }
                    }
                }
            }

            sync_ocr_exe_path_in_settings(settings_manager, "tesseract_ocr", &exe_path);
            let mut status = check_model_status_impl(engine.clone(), "tesseract".to_string(), settings_manager)?;
            status.resolved_binary_path = Some(to_clean_abs_path(&exe_path).to_string_lossy().to_string());
            ("tesseract".to_string(), status)
        }
        "transcribe" | "transcribe_cpp" => {
            let abs_dir = to_clean_abs_path(&dir);
            ensure_transcribe_runtime_assets(
                client,
                &abs_dir,
                &engine,
                "__runtime__",
                &app_handle,
            )
            .await?;

            let status = check_model_status_impl(
                engine.clone(),
                "__runtime__".to_string(),
                settings_manager,
            )?;
            ("__runtime__".to_string(), status)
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

            if let Err(e) = validate_file_magic(&target_zip, b"PK\x03\x04", "ZIP archive") {
                let _ = std::fs::remove_file(&target_zip);
                return Err(e);
            }
            if let Some(expected_sha) = read_sidecar_sha256(&target_zip)
                && let Err(e) = verify_file_sha256(&target_zip, Some(&expected_sha))
            {
                let _ = std::fs::remove_file(&target_zip);
                return Err(e);
            }

            let meta = DownloadMeta { app_handle: &app_handle, engine: &engine, model_id: "capture2text" };
            emit_progress(&meta, zip_name, 0, 0, 100.0, "extracting", None);

            let extract_res = extract_zip_native(&target_zip, &abs_dir);
            let _ = std::fs::remove_file(&target_zip);
            extract_res?;

            // If archive extracted into a nested subfolder (e.g. Capture2Text_v4.6.3_64bit/), flatten it
            if !abs_dir.join("Capture2Text_CLI.exe").is_file()
                && let Some(nested_cli) = find_capture2text_in_dir(&abs_dir)
                && let Some(nested_dir) = nested_cli.parent()
                && nested_dir != abs_dir.as_path()
            {
                flatten_extracted_subdir(&abs_dir, nested_dir, true);
            }

            let exe_path = find_capture2text_in_dir(&abs_dir)
                .ok_or_else(|| "Capture2Text_CLI.exe was not found in the downloaded archive".to_string())?;

            sync_ocr_exe_path_in_settings(settings_manager, "capture2text_ocr", &exe_path);
            let mut status = check_model_status_impl(engine.clone(), "capture2text".to_string(), settings_manager)?;
            status.resolved_binary_path = Some(to_clean_abs_path(&exe_path).to_string_lossy().to_string());
            ("capture2text".to_string(), status)
        }
        _ => return Err(format!("Unsupported engine for download: {}", engine)),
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
