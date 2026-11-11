use abi_stable::{
    export_root_module,
    prefix_type::PrefixTypeTrait,
    sabi_extern_fn,
    sabi_trait::TD_Opaque,
    std_types::{RBoxError, RNone, ROk, ROption, RResult, RSlice, RSome, RStr, RString},
};
use ocr_translator_sdk::*;
use rapidocr_core::{
    config::{InferenceOptions, PipelineConfig},
    model::{model_set_by_name, ModelCache, ModelDownloadMode},
    RapidOcr,
};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

#[derive(Default, Deserialize, Clone)]
struct RapidOcrConfig {
    #[serde(default, alias = "models_dir", alias = "models_path", alias = "model_dir")]
    rapid_ocr_models_dir: String,
    #[serde(default)]
    model_set: String,
    #[serde(default, alias = "rapid_ocr_device", alias = "execution_device")]
    device: String,
}

struct RapidEngineHolder {
    model_set: String,
    device: String,
    models_dir: PathBuf,
    engine: RapidOcr,
}

static ENGINE_HOLDER: OnceLock<Mutex<Option<RapidEngineHolder>>> = OnceLock::new();

fn get_engine_mutex() -> &'static Mutex<Option<RapidEngineHolder>> {
    ENGINE_HOLDER.get_or_init(|| Mutex::new(None))
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct DetectedWord {
    pub text: String,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct DetectedLine {
    pub text: String,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub words: Vec<DetectedWord>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct OcrStructuredResult {
    pub text: String,
    pub lines: Vec<DetectedLine>,
}

pub struct RapidOcrPlugin {
    config: RapidOcrConfig,
}

impl Default for RapidOcrPlugin {
    fn default() -> Self {
        Self::new()
    }
}

impl RapidOcrPlugin {
    pub fn new() -> Self {
        Self {
            config: RapidOcrConfig::default(),
        }
    }

    fn resolve_models_dir(&self) -> PathBuf {
        if !self.config.rapid_ocr_models_dir.trim().is_empty() {
            let p = PathBuf::from(self.config.rapid_ocr_models_dir.trim());
            if p.exists() {
                return p;
            }
        }

        // 1. Sprawdź obok pliku wykonywalnego
        if let Some(parent) = std::env::current_exe().ok().and_then(|e| e.parent().map(|p| p.to_path_buf())) {
            let p = parent.join("models").join("rapid_ocr");
            if p.exists() {
                return p;
            }
        }

        // 2. Sprawdź katalog roboczy
        let candidates = [
            Path::new("models").join("rapid_ocr"),
            Path::new("src-tauri/models").join("rapid_ocr"),
            Path::new("..").join("models").join("rapid_ocr"),
            Path::new("../../..").join("models").join("rapid_ocr"),
            Path::new("plugins").join("rapid_ocr"),
        ];
        for c in &candidates {
            if c.exists() {
                return c.clone();
            }
        }

        // 3. Sprawdź AppData użytkownika (%LOCALAPPDATA%/visiglot/models/rapid_ocr)
        if let Some(local_data) = dirs::data_local_dir() {
            return local_data.join("visiglot").join("models").join("rapid_ocr");
        }

        PathBuf::from("models/rapid_ocr")
    }

    fn build_engine(&self) -> Result<RapidOcr, String> {
        let models_dir = self.resolve_models_dir();
        let _ = std::fs::create_dir_all(&models_dir);

        let set_name = if self.config.model_set.trim().is_empty() {
            "ppocrv6-small"
        } else {
            self.config.model_set.trim()
        };

        let model_set = model_set_by_name(set_name)
            .or_else(|| model_set_by_name("ppocrv6-small"))
            .ok_or_else(|| format!("Nieznany zestaw modeli RapidOCR '{}'", set_name))?;

        let cache = ModelCache::new(&models_dir);
        cache
            .ensure_model_set_for_pipeline(
                model_set,
                PipelineConfig::without_cls(),
                ModelDownloadMode::Missing,
            )
            .map_err(|e| format!("Błąd pobierania/weryfikacji modeli RapidOCR w {}: {}", models_dir.display(), e))?;

        let use_gpu = self.config.device.trim().eq_ignore_ascii_case("gpu")
            || self.config.device.trim().eq_ignore_ascii_case("directml");

        let mut inf = InferenceOptions::default();
        if use_gpu {
            inf.execution_provider = rapidocr_core::config::ExecutionProvider::DirectMl;
        }

        let cfg = cache
            .config_for(model_set)
            .with_pipeline(PipelineConfig::without_cls())
            .with_inference_options(inf);

        match RapidOcr::from_config(cfg.clone()) {
            Ok(e) => Ok(e),
            Err(e) if use_gpu => {
                eprintln!("[RapidOCR] DirectML GPU init failed ({:?}), falling back to CPU", e);
                let mut inf_cpu = InferenceOptions::default();
                inf_cpu.execution_provider = rapidocr_core::config::ExecutionProvider::Cpu;
                let cfg_cpu = cfg.with_inference_options(inf_cpu);
                RapidOcr::from_config(cfg_cpu)
                    .map_err(|e2| format!("Błąd inicjalizacji sesji ONNX Runtime RapidOCR (CPU fallback): {:#}", e2))
            }
            Err(e) => Err(format!("Błąd inicjalizacji sesji ONNX Runtime RapidOCR: {:#}", e)),
        }
    }
}

impl OcrEngine for RapidOcrPlugin {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        if !config_json.is_empty()
            && let Ok(cfg) = serde_json::from_str::<RapidOcrConfig>(config_json.as_str())
        {
            self.config = cfg;
        }
        ROk(())
    }

    fn recognize(&self, rgba_ptr: RSlice<'_, u8>, width: u32, height: u32) -> RResult<RString, RBoxError> {
        if rgba_ptr.is_empty() || width == 0 || height == 0 {
            return ROk(RString::from(""));
        }

        let mut lock = match get_engine_mutex().lock() {
            Ok(l) => l,
            Err(e) => return RResult::RErr(RBoxError::new(std::io::Error::other(e.to_string()))),
        };

        let models_dir = self.resolve_models_dir();
        let set_name = if self.config.model_set.trim().is_empty() {
            "ppocrv6-small"
        } else {
            self.config.model_set.trim()
        };
        let device = self.config.device.trim().to_lowercase();

        let needs_reload = match lock.as_ref() {
            Some(h) => h.model_set != set_name || h.device != device || h.models_dir != models_dir,
            None => true,
        };

        if needs_reload {
            match self.build_engine() {
                Ok(engine) => *lock = Some(RapidEngineHolder {
                    model_set: set_name.to_string(),
                    device,
                    models_dir,
                    engine,
                }),
                Err(err) => return RResult::RErr(RBoxError::new(std::io::Error::other(err))),
            }
        }

        let engine = &mut lock.as_mut().unwrap().engine;

        // Konwersja bufora RGBA do RgbImage w pamięci RAM (zero zapisu na dysk!)
        let slice = rgba_ptr.as_slice();
        let pixel_count = (width * height) as usize;
        let mut rgb_vec = Vec::with_capacity(pixel_count * 3);

        for chunk in slice.chunks_exact(4) {
            let r = chunk[0];
            let g = chunk[1];
            let b = chunk[2];
            let a = chunk[3];
            if a == 255 {
                rgb_vec.push(r);
                rgb_vec.push(g);
                rgb_vec.push(b);
            } else {
                let alpha = a as u32;
                let inv_alpha = 255 - alpha;
                rgb_vec.push(((r as u32 * alpha + 255 * inv_alpha) / 255) as u8);
                rgb_vec.push(((g as u32 * alpha + 255 * inv_alpha) / 255) as u8);
                rgb_vec.push(((b as u32 * alpha + 255 * inv_alpha) / 255) as u8);
            }
        }

        let rgb_img = match image::RgbImage::from_raw(width, height, rgb_vec) {
            Some(img) => img,
            None => {
                return RResult::RErr(RBoxError::new(std::io::Error::other("Niepoprawny bufor obrazu RGB")));
            }
        };

        let output = match engine.run_image(&rgb_img) {
            Ok(out) => out,
            Err(err) => {
                return RResult::RErr(RBoxError::new(std::io::Error::other(format!("Błąd inferencji RapidOCR: {}", err))));
            }
        };

        let mut detected_lines = Vec::new();

        for line in output.lines {
            let text = line.text.trim().to_string();
            if text.is_empty() {
                continue;
            }

            let pts = line.bbox.points;
            let min_x = pts.iter().map(|p| p[0]).fold(f32::INFINITY, f32::min).max(0.0).round() as i32;
            let min_y = pts.iter().map(|p| p[1]).fold(f32::INFINITY, f32::min).max(0.0).round() as i32;
            let max_x = pts.iter().map(|p| p[0]).fold(f32::NEG_INFINITY, f32::max).max(0.0).round() as i32;
            let max_y = pts.iter().map(|p| p[1]).fold(f32::NEG_INFINITY, f32::max).max(0.0).round() as i32;
            let w = (max_x - min_x).max(1) as u32;
            let h = (max_y - min_y).max(1) as u32;
            let x = min_x;
            let y = min_y;

            detected_lines.push(DetectedLine {
                text: text.clone(),
                x,
                y,
                width: w,
                height: h,
                words: vec![DetectedWord {
                    text,
                    x,
                    y,
                    width: w,
                    height: h,
                }],
            });
        }

        let full_text = detected_lines.iter().map(|l| l.text.as_str()).collect::<Vec<_>>().join("\n");

        let structured = OcrStructuredResult {
            text: full_text,
            lines: detected_lines,
        };

        let result_json = serde_json::to_string(&structured).unwrap_or_else(|_| structured.text.clone());
        ROk(RString::from(result_json))
    }
}

#[export_root_module]
pub fn get_library() -> PluginModule_Ref {
    PluginModule {
        plugin_name,
        create_ocr,
        create_translator,
        create_speech: default_create_speech,
        create_text_hook: default_create_text_hook,
        create_tts: default_create_tts,
}
    .leak_into_prefix()
}

#[sabi_extern_fn]
pub fn plugin_name() -> RStr<'static> {
    RStr::from("RapidOCR")
}

#[sabi_extern_fn]
pub fn create_ocr() -> ROption<OcrEngineBox> {
    RSome(OcrEngine_TO::from_value(RapidOcrPlugin::new(), TD_Opaque))
}

#[sabi_extern_fn]
pub fn create_translator() -> ROption<TranslatorEngineBox> {
    RNone
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_rapid_ocr_plugin_init() {
        let mut plugin = RapidOcrPlugin::new();
        let res = plugin.init(RStr::from("{}"));
        assert!(matches!(res, ROk(())));
    }

    #[test]
    fn test_rapid_ocr_resolve_models_dir() {
        let plugin = RapidOcrPlugin::new();
        let dir = plugin.resolve_models_dir();
        assert!(!dir.as_os_str().is_empty());
    }

    #[test]
    fn test_rapid_ocr_recognize_empty() {
        let plugin = RapidOcrPlugin::new();
        let res = plugin.recognize(RSlice::from_slice(&[]), 0, 0);
        assert!(matches!(res, ROk(_)));
    }

    #[test]
    fn test_rapid_ocr_build_engine() {
        let plugin = RapidOcrPlugin::new();
        let engine_res = plugin.build_engine();
        println!("Engine build result: {:?}", engine_res.as_ref().map(|_| "OK").map_err(|e| e));
    }
}
