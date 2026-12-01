use crate::ocr::trait_def::{OcrProvider, OcrStructuredResult};
use crate::plugins::get_native_plugin_manager;
use abi_stable::std_types::{RResult, RSlice, RStr};
use std::future::Future;
use std::pin::Pin;

pub struct NativePluginOcr {
    plugin_id: String,
    config_json: String,
}

fn check_one_ocr_dir(dir: &std::path::Path) -> bool {
    if !dir.is_dir() {
        return false;
    }
    const SUBDIRS: [&str; 5] = [
        "",
        "SnippingTool",
        r"SnippingTool\SnippingTool.Vision.Interop",
        "SnippingToolSandbox",
        "PaintApp",
    ];
    SUBDIRS.iter().any(|sub| {
        let base = if sub.is_empty() {
            dir.to_path_buf()
        } else {
            dir.join(sub)
        };
        base.join("oneocr.dll").is_file() && base.join("oneocr.onemodel").is_file()
    })
}

fn has_one_ocr_available(config_json: &str) -> bool {
    #[derive(serde::Deserialize, Default)]
    struct OneOcrAvailCfg {
        #[serde(default, alias = "models_dir", alias = "models_path", alias = "model_dir")]
        one_ocr_models_dir: String,
        #[serde(default, alias = "dll_path")]
        one_ocr_dll_path: String,
        #[serde(default, alias = "model_path")]
        one_ocr_model_path: String,
    }

    if let Ok(cfg) = serde_json::from_str::<OneOcrAvailCfg>(config_json) {
        let dll = cfg.one_ocr_dll_path.trim();
        let model = cfg.one_ocr_model_path.trim();
        if !dll.is_empty() && !model.is_empty() {
            if std::path::Path::new(dll).is_file() && std::path::Path::new(model).is_file() {
                return true;
            }
        } else if !dll.is_empty() {
            let p = std::path::Path::new(dll);
            if p.is_file() && p.parent().is_some_and(|d| d.join("oneocr.onemodel").is_file()) {
                return true;
            }
        } else if !model.is_empty() {
            let p = std::path::Path::new(model);
            if p.is_file() && p.parent().is_some_and(|d| d.join("oneocr.dll").is_file()) {
                return true;
            }
        }

        let dir = cfg.one_ocr_models_dir.trim();
        if !dir.is_empty() && check_one_ocr_dir(std::path::Path::new(dir)) {
            return true;
        }
    }

    let mut local_candidates = Vec::new();
    if let Some(parent) = std::env::current_exe()
        .ok()
        .and_then(|e| e.parent().map(|p| p.to_path_buf()))
    {
        local_candidates.push(parent.join("models").join("one_ocr"));
        local_candidates.push(parent.join("plugins").join("one_ocr"));
    }
    local_candidates.push(std::path::PathBuf::from("models/one_ocr"));
    local_candidates.push(std::path::PathBuf::from("src-tauri/models/one_ocr"));
    local_candidates.push(std::path::PathBuf::from("../models/one_ocr"));
    local_candidates.push(std::path::PathBuf::from("plugins/one_ocr"));
    if let Some(local_data) = dirs::data_local_dir() {
        local_candidates.push(local_data.join("visiglot").join("models").join("one_ocr"));
    }
    if local_candidates.iter().any(|d| check_one_ocr_dir(d)) {
        return true;
    }

    #[cfg(windows)]
    {
        use windows::core::{PCWSTR, PWSTR};
        use windows::Win32::Foundation::ERROR_SUCCESS;
        use windows::Win32::System::Registry::{
            RegCloseKey, RegEnumKeyExW, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_CURRENT_USER,
            KEY_READ, REG_SZ, REG_VALUE_TYPE,
        };

        let prefixes = ["Microsoft.ScreenSketch_", "Microsoft.Windows.Photos_", "Microsoft.Paint_"];
        let subkey: Vec<u16> = r"Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\Repository\Packages"
            .encode_utf16()
            .chain(std::iter::once(0))
            .collect();
        let value_name: Vec<u16> = "PackageRootFolder"
            .encode_utf16()
            .chain(std::iter::once(0))
            .collect();

        let mut hkey = HKEY::default();
        if unsafe {
            RegOpenKeyExW(
                HKEY_CURRENT_USER,
                PCWSTR(subkey.as_ptr()),
                0,
                KEY_READ,
                &mut hkey,
            )
        } == ERROR_SUCCESS
        {
            let mut index = 0u32;
            let mut found = false;
            loop {
                let mut name_buf = [0u16; 260];
                let mut name_len = name_buf.len() as u32;
                if unsafe {
                    RegEnumKeyExW(
                        hkey,
                        index,
                        PWSTR(name_buf.as_mut_ptr()),
                        &mut name_len,
                        None,
                        PWSTR::null(),
                        None,
                        None,
                    )
                } != ERROR_SUCCESS
                {
                    break;
                }
                index += 1;
                let pkg_name = String::from_utf16_lossy(&name_buf[..name_len as usize]);
                if !prefixes.iter().any(|p| pkg_name.starts_with(p)) {
                    continue;
                }
                let pkg_wide: Vec<u16> = pkg_name.encode_utf16().chain(std::iter::once(0)).collect();
                let mut pkg_key = HKEY::default();
                if unsafe { RegOpenKeyExW(hkey, PCWSTR(pkg_wide.as_ptr()), 0, KEY_READ, &mut pkg_key) }
                    != ERROR_SUCCESS
                {
                    continue;
                }
                let mut reg_type = REG_VALUE_TYPE::default();
                let mut data_len = 0u32;
                if unsafe {
                    RegQueryValueExW(
                        pkg_key,
                        PCWSTR(value_name.as_ptr()),
                        None,
                        Some(&mut reg_type),
                        None,
                        Some(&mut data_len),
                    )
                } == ERROR_SUCCESS
                    && reg_type == REG_SZ
                    && data_len >= 2
                {
                    let mut buf = vec![0u16; (data_len as usize).div_ceil(2)];
                    if unsafe {
                        RegQueryValueExW(
                            pkg_key,
                            PCWSTR(value_name.as_ptr()),
                            None,
                            Some(&mut reg_type),
                            Some(buf.as_mut_ptr() as *mut u8),
                            Some(&mut data_len),
                        )
                    } == ERROR_SUCCESS
                    {
                        let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
                        let folder = std::path::PathBuf::from(String::from_utf16_lossy(&buf[..end]));
                        if check_one_ocr_dir(&folder) {
                            found = true;
                        }
                    }
                }
                unsafe {
                    let _ = RegCloseKey(pkg_key);
                }
                if found {
                    unsafe {
                        let _ = RegCloseKey(hkey);
                    }
                    return true;
                }
            }
            unsafe {
                let _ = RegCloseKey(hkey);
            }
        }

        if let Ok(entries) = std::fs::read_dir(r"C:\Program Files\WindowsApps") {
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().to_string();
                if prefixes.iter().any(|p| name.starts_with(p)) && check_one_ocr_dir(&entry.path()) {
                    return true;
                }
            }
        }
    }

    false
}

impl NativePluginOcr {
    pub fn new(plugin_id: impl Into<String>, config_json: impl Into<String>) -> Self {
        Self {
            plugin_id: plugin_id.into(),
            config_json: config_json.into(),
        }
    }

    fn build_runtime_config_json(config_json: &str, lang: &str) -> String {
        let trimmed_lang = lang.trim();
        if trimmed_lang.is_empty() {
            return config_json.to_string();
        }
        if let Ok(mut value) = serde_json::from_str::<serde_json::Value>(config_json)
            && let Some(obj) = value.as_object_mut()
        {
            obj.insert(
                "language".to_string(),
                serde_json::Value::String(trimmed_lang.to_string()),
            );
            return value.to_string();
        }
        serde_json::json!({ "language": trimmed_lang }).to_string()
    }

    async fn execute_raw_ocr(&self, image_bytes: &[u8], lang: &str) -> Result<String, String> {
        let plugin_id = self.plugin_id.clone();
        let config_json = Self::build_runtime_config_json(&self.config_json, lang);
        let bytes_owned = image_bytes.to_vec();

        tokio::task::spawn_blocking(move || {
            let mgr = get_native_plugin_manager();
            let mut engine = mgr
                .create_ocr(&plugin_id)
                .ok_or_else(|| format!("Nie znaleziono wtyczki OCR '{}'", plugin_id))?;

            // Inicjalizacja konfiguracją JSON
            let _ = engine.init(RStr::from(config_json.as_str()));

            // Dekodowanie obrazu do surowych pikseli RGBA8
            let img = image::load_from_memory(&bytes_owned)
                .map_err(|e| format!("Błąd dekodowania obrazu na potrzeby OCR: {}", e))?;
            let rgba = img.to_rgba8();
            let width = rgba.width();
            let height = rgba.height();
            let raw_bytes = rgba.into_raw();

            // Wywołanie natywnego silnika wtyczki z zerowym narzutem
            match engine.recognize(RSlice::from_slice(&raw_bytes), width, height) {
                RResult::ROk(result) => Ok(result.into_string()),
                RResult::RErr(err) => Err(err.to_string()),
            }
        })
        .await
        .map_err(|e| format!("Błąd zadania wtyczki OCR: {}", e))?
    }
}

impl OcrProvider for NativePluginOcr {
    fn name(&self) -> &str {
        &self.plugin_id
    }

    fn is_available(&self) -> bool {
        if !get_native_plugin_manager().has_ocr(&self.plugin_id) {
            return false;
        }

        match self.plugin_id.as_str() {
            "tesseract_ocr" | "tesseract" => {
                #[derive(serde::Deserialize)]
                struct TessCfg {
                    #[serde(default)]
                    tesseract_exe_path: String,
                }
                serde_json::from_str::<TessCfg>(&self.config_json)
                    .ok()
                    .and_then(|cfg| crate::ocr::tool_detection::detect_tesseract_exe_from_config(&cfg.tesseract_exe_path))
                    .is_some()
            }
            "capture2text_ocr" | "capture2text" => {
                #[derive(serde::Deserialize)]
                struct C2tCfg {
                    #[serde(default)]
                    capture2text_exe_path: String,
                }
                serde_json::from_str::<C2tCfg>(&self.config_json)
                    .ok()
                    .and_then(|cfg| crate::ocr::tool_detection::detect_capture2text_exe_from_config(&cfg.capture2text_exe_path))
                    .is_some()
            }
            "baidu_ocr" | "baidu" => {
                #[derive(serde::Deserialize)]
                struct BaiduCfg {
                    #[serde(default)]
                    baidu_api_key: String,
                    #[serde(default)]
                    baidu_secret_key: String,
                }
                if let Ok(cfg) = serde_json::from_str::<BaiduCfg>(&self.config_json) {
                    !cfg.baidu_api_key.trim().is_empty() && !cfg.baidu_secret_key.trim().is_empty()
                } else {
                    false
                }
            }
            "google_vision_ocr" | "google_vision" => {
                #[derive(serde::Deserialize)]
                struct GVisCfg {
                    #[serde(default)]
                    google_vision_creds_path: String,
                }
                if let Ok(cfg) = serde_json::from_str::<GVisCfg>(&self.config_json) {
                    !cfg.google_vision_creds_path.trim().is_empty()
                } else {
                    false
                }
            }
            "pp_ocrv6" => {
                #[derive(serde::Deserialize)]
                struct PpCfg {
                    #[serde(default)]
                    pp_ocrv6_tier: String,
                    #[serde(default)]
                    pp_ocrv6_models_dir: String,
                }
                if let Ok(cfg) = serde_json::from_str::<PpCfg>(&self.config_json) {
                    crate::commands::model_commands::has_ppocrv6_det_in_config(
                        &cfg.pp_ocrv6_models_dir,
                        &cfg.pp_ocrv6_tier,
                    )
                } else {
                    true
                }
            }
            "one_ocr" => has_one_ocr_available(&self.config_json),
            _ => true,
        }
    }

    fn recognize<'a>(
        &'a self,
        image_bytes: &'a [u8],
        lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<String, String>> + Send + 'a>> {
        Box::pin(async move {
            let raw = self.execute_raw_ocr(image_bytes, lang).await?;
            Ok(crate::ocr::color_analysis::extract_ocr_text(&raw))
        })
    }

    fn recognize_structured<'a>(
        &'a self,
        image_bytes: &'a [u8],
        lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<OcrStructuredResult, String>> + Send + 'a>> {
        Box::pin(async move {
            let raw = self.execute_raw_ocr(image_bytes, lang).await?;
            Ok(crate::ocr::color_analysis::parse_and_enrich_structured_result(&raw, image_bytes))
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_build_runtime_config_json_injects_language() {
        let merged = NativePluginOcr::build_runtime_config_json(
            r#"{"tesseract_exe_path":"C:\\tess.exe"}"#,
            "pl",
        );
        let parsed: serde_json::Value = serde_json::from_str(&merged).unwrap();
        assert_eq!(parsed["tesseract_exe_path"], "C:\\tess.exe");
        assert_eq!(parsed["language"], "pl");

        let unchanged = NativePluginOcr::build_runtime_config_json(r#"{"a":1}"#, "   ");
        assert_eq!(unchanged, r#"{"a":1}"#);
    }

    #[test]
    fn test_native_plugin_ocr_is_available_respects_configured_paths() {
        let mgr = get_native_plugin_manager();
        let _ = mgr.reload();

        let tmp_dir = std::env::temp_dir().join(format!("visiglot_native_ocr_avail_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp_dir).unwrap();

        if mgr.has_ocr("tesseract_ocr") {
            let fake_tess = tmp_dir.join("tesseract.exe");
            std::fs::write(&fake_tess, b"MZ").unwrap();
            let cfg = serde_json::json!({ "tesseract_exe_path": fake_tess.to_string_lossy() }).to_string();
            let ocr = NativePluginOcr::new("tesseract_ocr", cfg);
            assert!(ocr.is_available());
        }

        if mgr.has_ocr("capture2text_ocr") {
            let fake_c2t = tmp_dir.join("Capture2Text_CLI.exe");
            std::fs::write(&fake_c2t, b"MZ").unwrap();
            let cfg = serde_json::json!({ "capture2text_exe_path": fake_c2t.to_string_lossy() }).to_string();
            let ocr = NativePluginOcr::new("capture2text_ocr", cfg);
            assert!(ocr.is_available());
        }

        if mgr.has_ocr("pp_ocrv6") {
            let pp_dir = tmp_dir.join("pp_ocrv6");
            std::fs::create_dir_all(&pp_dir).unwrap();
            std::fs::write(pp_dir.join("PP-OCRv6_det_medium.onnx"), b"onnx").unwrap();
            let cfg = serde_json::json!({
                "pp_ocrv6_tier": "base",
                "pp_ocrv6_models_dir": pp_dir.to_string_lossy(),
            })
            .to_string();
            let ocr = NativePluginOcr::new("pp_ocrv6", cfg);
            assert!(ocr.is_available());
        }

        let _ = std::fs::remove_dir_all(&tmp_dir);
    }
}
