use crate::config::SettingsManager;
use crate::ocr::tool_detection::{
    find_capture2text_exe, find_tesseract_exe, to_clean_abs_path,
};
use super::types::{
    calculate_tool_size, check_file_info, find_piper_exe, normalize_ppocr_tier,
    resolve_engine_models_dir, resolve_opus_pair, ModelStatus,
};
use std::path::PathBuf;
use std::sync::Arc;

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
                settings_manager.get().speech.local_asr_model
            } else {
                model_id.trim().to_string()
            };
            let model_fname = crate::speech::resolve_local_gguf_filename(&requested);
            let f_model = check_file_info(&dir.join(model_fname));
            let f_vad = check_file_info(&dir.join(crate::speech::SILERO_VAD_SPEC.filename));
            let f_langid = check_file_info(&dir.join(crate::speech::VOXLINGUA_LANGID_SPEC.filename));
            let dll_path = crate::speech::transcribe_ffi::find_runtime_dll(Some(&dir));
            let f_dll = dll_path
                .as_deref()
                .map(check_file_info)
                .unwrap_or_else(|| check_file_info(&dir.join("runtime").join("transcribe.dll")));

            let total_size = f_model.size_bytes.unwrap_or(0)
                + f_vad.size_bytes.unwrap_or(0)
                + f_langid.size_bytes.unwrap_or(0)
                + f_dll.size_bytes.unwrap_or(0);
            let installed = f_model.exists && dll_path.is_some();

            Ok(ModelStatus {
                engine,
                model_id: requested,
                installed,
                destination_dir: dir.to_string_lossy().to_string(),
                files: vec![f_model, f_vad, f_langid, f_dll],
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
