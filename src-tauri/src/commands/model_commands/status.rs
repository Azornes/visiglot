use crate::config::SettingsManager;
use crate::ocr::tool_detection::{
    find_capture2text_exe, find_tesseract_exe, to_clean_abs_path,
};
use super::types::{
    calculate_tool_size, check_file_info, resolve_cactus_paths,
    resolve_engine_models_dir, resolve_opus_pair, CactusModelSpec, ModelFileInfo, ModelStatus,
    MIRAGE_CACTUS_SPEC, WHISTLE_CACTUS_SPEC,
};
use std::path::{Path, PathBuf};
use std::sync::Arc;

fn build_ppocr_status(
    engine: String,
    model_id: String,
    dir: &Path,
    f_det: ModelFileInfo,
    f_rec: ModelFileInfo,
    f_dict: ModelFileInfo,
) -> ModelStatus {
    let installed = f_det.exists && f_rec.exists;
    let total_size = f_det.size_bytes.unwrap_or(0)
        + f_rec.size_bytes.unwrap_or(0)
        + f_dict.size_bytes.unwrap_or(0);

    ModelStatus {
        engine,
        model_id,
        installed,
        destination_dir: dir.to_string_lossy().to_string(),
        files: vec![f_det, f_rec, f_dict],
        total_size_bytes: total_size,
        has_binary: true,
        binary_name: None,
        resolved_binary_path: None,
    }
}

fn check_cactus_model_status(
    engine: String,
    dir: &Path,
    configured_model_path: &str,
    configured_dll_path: &str,
    spec: &CactusModelSpec,
) -> ModelStatus {
    let (model_path, dll_path) = resolve_cactus_paths(
        dir,
        configured_model_path,
        configured_dll_path,
        spec,
        true,
    );
    let f_model = check_file_info(&model_path);
    let f_dll = check_file_info(&dll_path);
    let dll_exists = f_dll.exists;
    let installed = f_model.exists && dll_exists;
    let total_size = f_model.size_bytes.unwrap_or(0) + f_dll.size_bytes.unwrap_or(0);

    ModelStatus {
        engine,
        model_id: spec.model_id.to_string(),
        installed,
        destination_dir: dir.to_string_lossy().to_string(),
        files: vec![f_model, f_dll],
        total_size_bytes: total_size,
        has_binary: dll_exists,
        binary_name: Some("libcactus.dll".to_string()),
        resolved_binary_path: None,
    }
}

pub(super) fn check_model_status_impl(
    engine: String,
    model_id: String,
    settings_manager: &Arc<SettingsManager>,
) -> Result<ModelStatus, String> {
    let dir = resolve_engine_models_dir(&engine, settings_manager);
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
            let binary = ocr_translator_sdk::find_piper_exe(&dir, None);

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
            let f_weights = check_file_info(&dir.join("tts_b6369a24.safetensors"));
            let f_tok_model = check_file_info(&dir.join("tokenizer.model"));
            let f_tok_json = check_file_info(&dir.join("tokenizer.json"));
            let f_tok = if f_tok_json.exists { f_tok_json } else { f_tok_model };
            let f_voice = check_file_info(&dir.join("embeddings").join("alba.safetensors"));
            let installed = f_weights.exists && f_tok.exists && f_voice.exists;
            let total_size = f_weights.size_bytes.unwrap_or(0)
                + f_tok.size_bytes.unwrap_or(0)
                + f_voice.size_bytes.unwrap_or(0);

            Ok(ModelStatus {
                engine,
                model_id: tier,
                installed,
                destination_dir: dir.to_string_lossy().to_string(),
                files: vec![f_weights, f_tok, f_voice],
                total_size_bytes: total_size,
                has_binary: true,
                binary_name: None,
                resolved_binary_path: None,
            })
        }
        "rapid_ocr" | "rapidocr" => {
            let assets = ocr_translator_sdk::ppocrv6_asset_names("small");
            let f_det = check_file_info(&dir.join(assets.det_candidates[0]));
            let f_rec = check_file_info(&dir.join(assets.rec_candidates[0]));
            let f_dict = check_file_info(&dir.join(assets.dict_file));
            let resolved_id = if model_id.trim().is_empty() {
                "ppocrv6-small".to_string()
            } else {
                model_id
            };
            Ok(build_ppocr_status(engine, resolved_id, &dir, f_det, f_rec, f_dict))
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
            let assets = ocr_translator_sdk::ppocrv6_asset_names(&raw_tier);

            // Sprawdzamy konwencję RapidOCR (PP-OCRv6_det_{tier}.onnx) lub Paddle (ppocrv6_{tier}_det.onnx)
            let det_alt1 = dir.join(assets.det_candidates[0]);
            let det_alt2 = dir.join(assets.det_candidates[1]);
            let rec_alt1 = dir.join(assets.rec_candidates[0]);
            let rec_alt2 = dir.join(assets.rec_candidates[1]);
            let dict_name = if assets.tier == "tiny"
                && !dir.join(assets.dict_file).is_file()
                && dir.join("ppocrv6_dict.txt").is_file()
            {
                "ppocrv6_dict.txt"
            } else {
                assets.dict_file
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

            Ok(build_ppocr_status(engine, assets.tier.to_string(), &dir, f_det, f_rec, f_dict))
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
            Ok(check_cactus_model_status(
                engine,
                &dir,
                &s.ocr.mirage_model_path,
                &s.ocr.mirage_dll_path,
                &MIRAGE_CACTUS_SPEC,
            ))
        }
        "whistle" | "whistle_stt" | "whistle_speech" => {
            let s = settings_manager.get();
            Ok(check_cactus_model_status(
                engine,
                &dir,
                &s.speech.whistle_model_path,
                &s.speech.whistle_dll_path,
                &WHISTLE_CACTUS_SPEC,
            ))
        }
        "opus_mt" | "opus_mt_translator" | "opus" => {
            let pair = resolve_opus_pair(&model_id, settings_manager);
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
        "transcribe" => {
            let requested = if model_id.trim().is_empty() {
                settings_manager.get().speech.runtime_model
            } else {
                model_id.trim().to_string()
            };
            let f_vad = check_file_info(&dir.join(crate::speech::SILERO_VAD_SPEC.filename));
            let f_langid = check_file_info(&dir.join(crate::speech::VOXLINGUA_LANGID_SPEC.filename));
            let dll_path = crate::speech::transcribe_ffi::find_runtime_dll(Some(&dir));
            let f_dll = dll_path
                .as_deref()
                .map(check_file_info)
                .unwrap_or_else(|| check_file_info(&dir.join("runtime").join("transcribe.dll")));

            let total_size = f_vad.size_bytes.unwrap_or(0)
                + f_langid.size_bytes.unwrap_or(0)
                + f_dll.size_bytes.unwrap_or(0);
            let installed = dll_path.is_some();

            Ok(ModelStatus {
                engine,
                model_id: requested,
                installed,
                destination_dir: dir.to_string_lossy().to_string(),
                files: vec![f_vad, f_langid, f_dll],
                total_size_bytes: total_size,
                has_binary: dll_path.is_some(),
                binary_name: Some("transcribe.dll".to_string()),
                resolved_binary_path: dll_path.map(|p| p.to_string_lossy().to_string()),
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
