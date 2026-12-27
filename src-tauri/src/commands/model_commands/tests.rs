use super::downloader::{ppocrv6_asset_urls, validate_file_magic};
use super::*;
use super::{parse_content_range_total, resolve_part_path};
use crate::download_stream::{format_error_chain, parse_retry_after_secs};
use std::path::Path;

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
    let tmp_dir =
        std::env::temp_dir().join(format!("visiglot_magic_test_{}", uuid::Uuid::new_v4()));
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
    assert!(
        !s.starts_with(r"\\?\"),
        "Path should not retain \\\\?\\ prefix: {}",
        s
    );
}

#[test]
fn test_normalize_ppocr_tier() {
    assert_eq!(ocr_translator_sdk::normalize_ppocrv6_tier("tiny"), "tiny");
    assert_eq!(ocr_translator_sdk::normalize_ppocrv6_tier("small"), "small");
    assert_eq!(
        ocr_translator_sdk::normalize_ppocrv6_tier("medium"),
        "medium"
    );
    assert_eq!(ocr_translator_sdk::normalize_ppocrv6_tier("base"), "medium");
    assert_eq!(
        ocr_translator_sdk::normalize_ppocrv6_tier("server"),
        "medium"
    );
    assert_eq!(ocr_translator_sdk::normalize_ppocrv6_tier(""), "small");
}

#[test]
fn test_part_file_path_appends_part_suffix() {
    let p = Path::new("models/pp_ocrv6/PP-OCRv6_det_tiny.onnx");
    assert_eq!(
        resolve_part_path(p),
        PathBuf::from("models/pp_ocrv6/PP-OCRv6_det_tiny.onnx.part")
    );
    let json_p = Path::new("models/piper/pl_PL-gosia-medium.onnx.json");
    assert_eq!(
        resolve_part_path(json_p),
        PathBuf::from("models/piper/pl_PL-gosia-medium.onnx.json.part")
    );
}

#[test]
fn test_parse_content_range_total() {
    assert_eq!(
        parse_content_range_total("bytes 0-1023/1829618"),
        Some(1829618)
    );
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
    assert_eq!(
        parse_retry_after_secs("Wed, 21 Oct 2026 07:28:00 GMT"),
        None
    );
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

    let err = Outer(std::io::Error::new(
        std::io::ErrorKind::TimedOut,
        "connect timed out",
    ));
    assert_eq!(
        format_error_chain(&err),
        "outer failure -> connect timed out"
    );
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

    let base_alias = ppocrv6_asset_urls("base");
    assert_eq!(base_alias.det_file, "PP-OCRv6_det_medium.onnx");
    assert_eq!(base_alias.rec_file, "PP-OCRv6_rec_medium.onnx");
    assert_eq!(base_alias.dict_file, "ppocrv6_dict.txt");
}

#[test]
fn test_resolve_engine_models_dir_aliases_and_fallback() {
    let tmp_dir =
        std::env::temp_dir().join(format!("visiglot_models_dir_test_{}", uuid::Uuid::new_v4()));
    for sub in ["whistle", "tesseract", "capture2text"] {
        std::fs::create_dir_all(tmp_dir.join(sub)).unwrap();
    }
    let sm = Arc::new(SettingsManager::new(tmp_dir.clone()));
    sm.update(|s| {
        s.global_models_dir = tmp_dir.to_string_lossy().to_string();
    })
    .unwrap();

    assert_eq!(
        resolve_engine_models_dir("whistle_speech", &sm),
        tmp_dir.join("whistle")
    );
    assert_eq!(
        resolve_engine_models_dir("whistle_stt", &sm),
        tmp_dir.join("whistle")
    );
    assert_eq!(
        resolve_engine_models_dir("tesseract_ocr", &sm),
        tmp_dir.join("tesseract")
    );
    assert_eq!(
        resolve_engine_models_dir("capture2text_ocr", &sm),
        tmp_dir.join("capture2text")
    );
    assert_eq!(
        resolve_engine_models_dir("custom_unknown", &sm),
        tmp_dir.join("custom_unknown")
    );

    let _ = std::fs::remove_dir_all(&tmp_dir);
}

#[test]
fn test_find_tesseract_and_capture2text_in_custom_dirs() {
    let tmp_dir =
        std::env::temp_dir().join(format!("visiglot_exe_find_test_{}", uuid::Uuid::new_v4()));
    let tess_dir = tmp_dir.join("tess");
    let c2t_dir = tmp_dir.join("c2t");
    std::fs::create_dir_all(tess_dir.join("bin")).unwrap();
    std::fs::create_dir_all(c2t_dir.join("Capture2Text")).unwrap();

    let tess_exe = tess_dir.join("bin").join("tesseract.exe");
    let c2t_exe = c2t_dir.join("Capture2Text").join("Capture2Text_CLI.exe");
    std::fs::write(&tess_exe, b"MZ").unwrap();
    std::fs::write(&c2t_exe, b"MZ").unwrap();

    let found_tess = find_external_ocr_exe(ExternalOcrTool::Tesseract, &tess_dir, None, false)
        .expect("Should find tesseract.exe in bin/");
    assert!(found_tess.ends_with("tesseract.exe"));
    assert!(!found_tess.to_string_lossy().starts_with(r"\\?\"));

    let found_c2t = find_external_ocr_exe(ExternalOcrTool::Capture2Text, &c2t_dir, None, false)
        .expect("Should find Capture2Text_CLI.exe");
    assert!(found_c2t.ends_with("Capture2Text_CLI.exe"));
    assert!(!found_c2t.to_string_lossy().starts_with(r"\\?\"));

    let _ = std::fs::remove_dir_all(&tmp_dir);
}

#[test]
fn test_check_model_status_cactus_mirage_and_whistle() {
    let tmp_dir =
        std::env::temp_dir().join(format!("visiglot_cactus_status_{}", uuid::Uuid::new_v4()));
    let mirage_dir = tmp_dir.join("mirage");
    let whistle_dir = tmp_dir.join("whistle");
    std::fs::create_dir_all(&mirage_dir).unwrap();
    std::fs::create_dir_all(&whistle_dir).unwrap();

    let sm = Arc::new(SettingsManager::new(tmp_dir.clone()));
    sm.update(|s| {
        s.global_models_dir = tmp_dir.to_string_lossy().to_string();
    })
    .unwrap();

    // Missing initially
    let mirage_missing =
        status::check_model_status_impl("mirage_ocr".into(), "".into(), &sm).unwrap();
    assert!(!mirage_missing.installed);
    assert!(!mirage_missing.has_binary);
    assert_eq!(mirage_missing.model_id, "mirage");
    assert_eq!(mirage_missing.binary_name.as_deref(), Some("libcactus.dll"));

    // Mirage installed with default files
    std::fs::write(mirage_dir.join("mirage.cact"), b"cact-mirage").unwrap();
    std::fs::write(mirage_dir.join("libcactus.dll"), b"dll").unwrap();
    let mirage_ok = status::check_model_status_impl("mirage".into(), "".into(), &sm).unwrap();
    assert!(mirage_ok.installed);
    assert!(mirage_ok.has_binary);
    assert_eq!(mirage_ok.total_size_bytes, 14);

    // Whistle supports safetensors fallback in default dir
    std::fs::write(whistle_dir.join("whistle.safetensors"), b"safe-whistle").unwrap();
    std::fs::write(whistle_dir.join("libcactus.dll"), b"dll").unwrap();
    let whistle_safe =
        status::check_model_status_impl("whistle_stt".into(), "".into(), &sm).unwrap();
    assert!(whistle_safe.installed);
    assert!(whistle_safe.has_binary);
    assert_eq!(whistle_safe.model_id, "whistle");
    assert_eq!(whistle_safe.total_size_bytes, 15);

    // Custom explicit paths override defaults
    let custom_model = tmp_dir.join("custom_whistle.cact");
    let custom_dll = tmp_dir.join("custom_cactus.dll");
    std::fs::write(&custom_model, b"123456").unwrap();
    std::fs::write(&custom_dll, b"78").unwrap();
    sm.update(|s| {
        s.speech.whistle_model_path = custom_model.to_string_lossy().to_string();
        s.speech.whistle_dll_path = custom_dll.to_string_lossy().to_string();
    })
    .unwrap();
    let whistle_custom = status::check_model_status_impl("whistle".into(), "".into(), &sm).unwrap();
    assert!(whistle_custom.installed);
    assert_eq!(whistle_custom.total_size_bytes, 8);

    let _ = std::fs::remove_dir_all(&tmp_dir);
}

#[test]
fn test_check_model_status_rapid_ocr_and_pp_ocrv6() {
    let tmp_dir =
        std::env::temp_dir().join(format!("visiglot_ppocr_status_{}", uuid::Uuid::new_v4()));
    let rapid_dir = tmp_dir.join("rapid_ocr");
    let pp_dir = tmp_dir.join("pp_ocrv6");
    std::fs::create_dir_all(&rapid_dir).unwrap();
    std::fs::create_dir_all(&pp_dir).unwrap();

    let sm = Arc::new(SettingsManager::new(tmp_dir.clone()));
    sm.update(|s| {
        s.global_models_dir = tmp_dir.to_string_lossy().to_string();
    })
    .unwrap();

    std::fs::write(rapid_dir.join("PP-OCRv6_det_small.onnx"), b"det").unwrap();
    std::fs::write(rapid_dir.join("PP-OCRv6_rec_small.onnx"), b"rec").unwrap();
    let rapid_ok = status::check_model_status_impl("rapid_ocr".into(), "".into(), &sm).unwrap();
    assert!(rapid_ok.installed);
    assert_eq!(rapid_ok.model_id, "ppocrv6-small");
    assert_eq!(rapid_ok.total_size_bytes, 6);

    // PP-OCRv6 supports alias naming and tiny dict
    std::fs::write(pp_dir.join("ppocrv6_tiny_det.onnx"), b"tdet").unwrap();
    std::fs::write(pp_dir.join("ppocrv6_tiny_rec.onnx"), b"trec").unwrap();
    std::fs::write(pp_dir.join("ppocrv6_tiny_dict.txt"), b"dict").unwrap();
    let pp_tiny = status::check_model_status_impl("pp_ocrv6".into(), "tiny".into(), &sm).unwrap();
    assert!(pp_tiny.installed);
    assert_eq!(pp_tiny.model_id, "tiny");
    assert_eq!(pp_tiny.total_size_bytes, 12);

    // PP-OCRv6 medium/server/base tiers resolve shared ppocrv6_dict.txt and RapidOCR filenames
    std::fs::write(pp_dir.join("PP-OCRv6_det_medium.onnx"), b"mdet1").unwrap();
    std::fs::write(pp_dir.join("PP-OCRv6_rec_medium.onnx"), b"mrec1").unwrap();
    std::fs::write(pp_dir.join("ppocrv6_dict.txt"), b"mdict").unwrap();
    let pp_med = status::check_model_status_impl("pp_ocrv6".into(), "server".into(), &sm).unwrap();
    assert!(pp_med.installed);
    assert_eq!(pp_med.model_id, "medium");
    assert_eq!(pp_med.total_size_bytes, 15);
    assert!(has_ppocrv6_det_in_config(&pp_dir.to_string_lossy(), "base"));
    assert!(has_ppocrv6_det_in_config(&pp_dir.to_string_lossy(), "tiny"));

    let _ = std::fs::remove_dir_all(&tmp_dir);
}

#[test]
fn test_find_piper_exe_checks_models_dir_and_nested_subdirs() {
    let tmp_dir =
        std::env::temp_dir().join(format!("visiglot_piper_exe_find_{}", uuid::Uuid::new_v4()));
    let bin_dir = tmp_dir.join("bin");
    let nested_dir = tmp_dir.join("piper");
    std::fs::create_dir_all(&bin_dir).unwrap();
    std::fs::create_dir_all(&nested_dir).unwrap();

    let bin_exe = bin_dir.join("piper.exe");
    std::fs::write(&bin_exe, b"MZ").unwrap();
    assert_eq!(
        ocr_translator_sdk::find_piper_exe(&tmp_dir, None).as_deref(),
        Some(bin_exe.as_path())
    );

    let nested_exe = nested_dir.join("piper.exe");
    std::fs::write(&nested_exe, b"MZ").unwrap();
    assert_eq!(
        ocr_translator_sdk::find_piper_exe(&tmp_dir, None).as_deref(),
        Some(nested_exe.as_path())
    );

    let direct_exe = tmp_dir.join("piper.exe");
    std::fs::write(&direct_exe, b"MZ").unwrap();
    assert_eq!(
        ocr_translator_sdk::find_piper_exe(&tmp_dir, None).as_deref(),
        Some(direct_exe.as_path())
    );

    let _ = std::fs::remove_dir_all(&tmp_dir);
}

#[test]
fn test_resolve_model_defaults_for_piper_pocket_and_ppocr() {
    let tmp_dir = std::env::temp_dir().join(format!(
        "visiglot_resolve_defaults_{}",
        uuid::Uuid::new_v4()
    ));
    let piper_dir = tmp_dir.join("piper");
    let pocket_dir = tmp_dir.join("pocket_tts");
    std::fs::create_dir_all(&piper_dir).unwrap();
    std::fs::create_dir_all(&pocket_dir).unwrap();
    let sm = Arc::new(SettingsManager::new(tmp_dir.clone()));

    assert_eq!(types::resolve_piper_voice("", &sm), "pl_PL-gosia-medium");
    assert_eq!(
        types::resolve_piper_voice(" en_US-amy-medium ", &sm),
        "en_US-amy-medium"
    );
    assert_eq!(types::resolve_pocket_tier("", &sm), "18.2m");
    assert_eq!(types::resolve_pocket_tier(" 100m ", &sm), "100m");
    assert_eq!(types::resolve_ppocr_tier("", &sm), "small");
    assert_eq!(types::resolve_ppocr_tier(" tiny ", &sm), "tiny");

    sm.update(|s| {
        s.global_models_dir = tmp_dir.to_string_lossy().to_string();
        s.tts.piper_voice = "pl_PL-darkman-medium".to_string();
        s.tts.pocket_tier = "custom-pocket".to_string();
        s.ocr.pp_ocrv6_tier = "medium".to_string();
    })
    .unwrap();

    assert_eq!(
        types::resolve_piper_voice("   ", &sm),
        "pl_PL-darkman-medium"
    );
    assert_eq!(types::resolve_pocket_tier("", &sm), "custom-pocket");
    assert_eq!(types::resolve_ppocr_tier("", &sm), "medium");

    let piper_status = status::check_model_status_impl("piper".into(), "".into(), &sm).unwrap();
    assert_eq!(piper_status.model_id, "pl_PL-darkman-medium");
    assert!(!piper_status.installed);

    let pocket_status =
        status::check_model_status_impl("pocket_tts".into(), "".into(), &sm).unwrap();
    assert_eq!(pocket_status.model_id, "custom-pocket");
    assert!(!pocket_status.installed);
    assert!(!pocket_status.has_binary);
    assert_eq!(pocket_status.binary_name.as_deref(), Some("pocket-tts.exe"));

    let nested_pocket = pocket_dir.join("pocket-tts-3.3.0-x86_64-pc-windows-msvc");
    std::fs::create_dir_all(&nested_pocket).unwrap();
    std::fs::write(nested_pocket.join("pocket-tts.exe"), b"MZ").unwrap();
    let pocket_nested =
        status::check_model_status_impl("pocket_tts".into(), "".into(), &sm).unwrap();
    assert!(pocket_nested.installed);
    assert!(pocket_nested.has_binary);
    assert_eq!(pocket_nested.total_size_bytes, 2);

    let _ = std::fs::remove_dir_all(&tmp_dir);
}

#[test]
fn test_resolve_engine_models_dir_and_opus_pair_from_plugin_configs() {
    let tmp_dir =
        std::env::temp_dir().join(format!("visiglot_plugin_cfg_dir_{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&tmp_dir).unwrap();
    let sm = Arc::new(SettingsManager::new(tmp_dir.clone()));

    sm.update(|s| {
        s.plugin_configs.insert(
            "whistle_speech".to_string(),
            serde_json::json!({ "models_path": "D:\\Custom\\Whistle" }),
        );
        s.plugin_configs.insert(
            "opus_mt_translator".to_string(),
            serde_json::json!({ "pair": " EN-PL " }),
        );
    })
    .unwrap();

    assert_eq!(
        resolve_engine_models_dir("whistle_stt", &sm),
        PathBuf::from("D:\\Custom\\Whistle")
    );
    assert_eq!(resolve_opus_pair("dynamic_pair", &sm), "en-pl");
    assert_eq!(resolve_opus_pair("JA-EN", &sm), "ja-en");

    let _ = std::fs::remove_dir_all(&tmp_dir);
}

#[test]
fn test_check_model_status_tesseract_and_capture2text() {
    let tmp_dir =
        std::env::temp_dir().join(format!("visiglot_ext_ocr_status_{}", uuid::Uuid::new_v4()));
    let tess_dir = tmp_dir.join("tesseract");
    let tessdata_dir = tess_dir.join("tessdata");
    let c2t_dir = tmp_dir.join("capture2text");
    std::fs::create_dir_all(&tessdata_dir).unwrap();
    std::fs::create_dir_all(&c2t_dir).unwrap();

    let tess_exe = tess_dir.join("tesseract.exe");
    let eng_data = tessdata_dir.join("eng.traineddata");
    let c2t_cli = c2t_dir.join("Capture2Text_CLI.exe");
    let c2t_gui = c2t_dir.join("Capture2Text.exe");
    std::fs::write(&tess_exe, b"tesseract-binary").unwrap();
    std::fs::write(&eng_data, b"eng-data").unwrap();
    std::fs::write(&c2t_cli, b"c2t-cli-binary").unwrap();
    std::fs::write(&c2t_gui, b"c2t-gui-binary").unwrap();

    let sm = Arc::new(SettingsManager::new(tmp_dir.clone()));
    sm.update(|s| {
        s.global_models_dir = tmp_dir.to_string_lossy().to_string();
        s.plugin_configs.insert(
            "tesseract_ocr".to_string(),
            serde_json::json!({ "executable_path": tess_exe.to_string_lossy() }),
        );
        s.plugin_configs.insert(
            "capture2text_ocr".to_string(),
            serde_json::json!({ "executable_path": c2t_cli.to_string_lossy() }),
        );
    })
    .unwrap();

    let tess_status =
        status::check_model_status_impl("tesseract_ocr".into(), "".into(), &sm).unwrap();
    assert_eq!(tess_status.engine, "tesseract_ocr");
    assert_eq!(tess_status.model_id, "tesseract");
    assert!(tess_status.installed);
    assert!(tess_status.has_binary);
    assert_eq!(tess_status.binary_name.as_deref(), Some("tesseract.exe"));
    assert_eq!(tess_status.files.len(), 3);
    assert!(tess_status.files[0].exists);
    assert!(tess_status.files[1].exists);
    assert!(!tess_status.files[2].exists);
    assert!(tess_status.total_size_bytes > 0);
    assert!(tess_status.resolved_binary_path.is_some());

    let c2t_status =
        status::check_model_status_impl("capture2text_ocr".into(), "".into(), &sm).unwrap();
    assert_eq!(c2t_status.engine, "capture2text_ocr");
    assert_eq!(c2t_status.model_id, "capture2text");
    assert!(c2t_status.installed);
    assert!(c2t_status.has_binary);
    assert_eq!(
        c2t_status.binary_name.as_deref(),
        Some("Capture2Text_CLI.exe")
    );
    assert_eq!(c2t_status.files.len(), 2);
    assert!(c2t_status.files[0].exists);
    assert!(c2t_status.files[1].exists);
    assert!(c2t_status.total_size_bytes > 0);
    assert!(c2t_status.resolved_binary_path.is_some());

    let _ = std::fs::remove_dir_all(&tmp_dir);
}

#[test]
fn test_check_model_status_pp_doclayout_primary_and_legacy() {
    let tmp_dir = std::env::temp_dir().join(format!(
        "visiglot_doclayout_status_{}",
        uuid::Uuid::new_v4()
    ));
    let doclayout_dir = tmp_dir.join("pp_doclayout");
    std::fs::create_dir_all(&doclayout_dir).unwrap();

    let sm = Arc::new(SettingsManager::new(tmp_dir.clone()));
    sm.update(|s| {
        s.global_models_dir = tmp_dir.to_string_lossy().to_string();
    })
    .unwrap();

    let legacy_file = doclayout_dir.join("pp_doclayout.onnx");
    std::fs::write(&legacy_file, b"legacy").unwrap();
    let legacy_status =
        status::check_model_status_impl("pp_doclayout".into(), "".into(), &sm).unwrap();
    assert!(legacy_status.installed);
    assert_eq!(legacy_status.files[0].file_name, "pp_doclayout.onnx");

    let primary_file = doclayout_dir.join("pp_doclayout_s.onnx");
    std::fs::write(&primary_file, b"primary").unwrap();
    let primary_status =
        status::check_model_status_impl("pp_doclayout".into(), "".into(), &sm).unwrap();
    assert!(primary_status.installed);
    assert_eq!(primary_status.files[0].file_name, "pp_doclayout_s.onnx");

    let _ = std::fs::remove_dir_all(&tmp_dir);
}
