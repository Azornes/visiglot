use abi_stable::{
    export_root_module,
    prefix_type::PrefixTypeTrait,
    sabi_extern_fn,
    sabi_trait::TD_Opaque,
    std_types::{RBoxError, ROk, ROption, RResult, RSlice, RStr, RString},
};
use ocr_translator_sdk::*;
use rapidocr_core::{
    config::{InferenceOptions, PipelineConfig},
    model::{PPOCRV6_MEDIUM, PPOCRV6_SMALL, PPOCRV6_TINY},
    RapidOcr,
};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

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

#[derive(Default, Deserialize, Clone)]
#[allow(dead_code)]
struct PpOcrConfig {
    #[serde(default, alias = "models_dir", alias = "models_path", alias = "model_dir")]
    pp_ocrv6_models_dir: String,
    #[serde(default = "default_tier", alias = "pp_ocrv6_tier", alias = "tier")]
    model_tier: String, // "small", "tiny", "medium"
    #[serde(default, alias = "pp_ocrv6_device", alias = "execution_device")]
    device: String, // "cpu", "gpu", "directml"
    #[serde(default)]
    language: String,
}

fn default_tier() -> String {
    "small".to_string()
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct EngineCacheKey {
    tier: String,
    device: String,
    det_path: PathBuf,
    rec_path: PathBuf,
    dict_path: PathBuf,
}

static ENGINE_HOLDER: OnceLock<Mutex<Option<(EngineCacheKey, RapidOcr)>>> = OnceLock::new();

fn get_engine_mutex() -> &'static Mutex<Option<(EngineCacheKey, RapidOcr)>> {
    ENGINE_HOLDER.get_or_init(|| Mutex::new(None))
}

pub struct PpOcrV6Plugin {
    config: PpOcrConfig,
}

impl Default for PpOcrV6Plugin {
    fn default() -> Self {
        Self::new()
    }
}

impl PpOcrV6Plugin {
    pub fn new() -> Self {
        Self {
            config: PpOcrConfig {
                pp_ocrv6_models_dir: String::new(),
                model_tier: "small".to_string(),
                device: "cpu".to_string(),
                language: "pl".to_string(),
            },
        }
    }

    fn normalized_tier(&self) -> &'static str {
        match self.config.model_tier.trim().to_ascii_lowercase().as_str() {
            "tiny" => "tiny",
            "medium" | "base" | "server" => "medium",
            _ => "small",
        }
    }

    fn tier_asset_candidates(tier: &str) -> ([&'static str; 2], [&'static str; 2], &'static str) {
        match tier {
            "tiny" => (
                ["PP-OCRv6_det_tiny.onnx", "ppocrv6_tiny_det.onnx"],
                ["PP-OCRv6_rec_tiny.onnx", "ppocrv6_tiny_rec.onnx"],
                "ppocrv6_tiny_dict.txt",
            ),
            "medium" => (
                ["PP-OCRv6_det_medium.onnx", "ppocrv6_medium_det.onnx"],
                ["PP-OCRv6_rec_medium.onnx", "ppocrv6_medium_rec.onnx"],
                "ppocrv6_dict.txt",
            ),
            _ => (
                ["PP-OCRv6_det_small.onnx", "ppocrv6_small_det.onnx"],
                ["PP-OCRv6_rec_small.onnx", "ppocrv6_small_rec.onnx"],
                "ppocrv6_dict.txt",
            ),
        }
    }

    fn candidate_dirs(&self) -> Vec<PathBuf> {
        if !self.config.pp_ocrv6_models_dir.trim().is_empty() {
            return vec![PathBuf::from(self.config.pp_ocrv6_models_dir.trim())];
        }

        if let Ok(env_path) = std::env::var("PP_OCRV6_MODELS_DIR") {
            let trimmed = env_path.trim();
            if !trimmed.is_empty() {
                return vec![PathBuf::from(trimmed)];
            }
        }

        let mut candidates = Vec::new();

        // 1. Sprawdź obok pliku wykonywalnego
        if let Some(parent) = std::env::current_exe()
            .ok()
            .and_then(|e| e.parent().map(|p| p.to_path_buf()))
        {
            candidates.push(parent.join("models").join("pp_ocrv6"));
            candidates.push(parent.join("models").join("ppocrv6"));
            candidates.push(parent.join("plugins").join("pp_ocrv6"));
        }

        // 2. Sprawdź katalog roboczy (zarówno w src-tauri/ jak i z katalogu głównego projektu)
        candidates.push(Path::new("models").join("pp_ocrv6"));
        candidates.push(Path::new("models").join("ppocrv6"));
        candidates.push(Path::new("..").join("models").join("pp_ocrv6"));
        candidates.push(Path::new("src-tauri").join("models").join("pp_ocrv6"));
        candidates.push(Path::new("plugins").join("pp_ocrv6"));

        // 3. Sprawdź katalog danych aplikacji Visiglot (%LOCALAPPDATA%/visiglot/models/pp_ocrv6)
        if let Some(local_data) = dirs::data_local_dir() {
            candidates.push(local_data.join("visiglot").join("models").join("pp_ocrv6"));
        }

        candidates
    }

    fn resolve_files_in_dir(
        dir: &Path,
        tier: &str,
    ) -> (Option<PathBuf>, Option<PathBuf>, Option<PathBuf>) {
        let (det_names, rec_names, dict_name) = Self::tier_asset_candidates(tier);
        let det = det_names
            .iter()
            .map(|name| dir.join(name))
            .find(|p| p.is_file());
        let rec = rec_names
            .iter()
            .map(|name| dir.join(name))
            .find(|p| p.is_file());
        let dict_p = dir.join(dict_name);
        let dict = if dict_p.is_file() { Some(dict_p) } else { None };
        (det, rec, dict)
    }

    fn resolve_models_dir(&self) -> PathBuf {
        let tier = self.normalized_tier();
        let candidates = self.candidate_dirs();

        // Preferuj katalog zawierający komplet plików dla wybranego wariantu
        for dir in &candidates {
            let (det, rec, dict) = Self::resolve_files_in_dir(dir, tier);
            if det.is_some() && rec.is_some() && dict.is_some() {
                return dir.clone();
            }
        }

        // W drugiej kolejności katalog zawierający przynajmniej wagi det/rec
        for dir in &candidates {
            let (det, rec, _) = Self::resolve_files_in_dir(dir, tier);
            if det.is_some() && rec.is_some() {
                return dir.clone();
            }
        }

        // Ostatecznie pierwszy istniejący katalog lub domyślna ścieżka
        candidates
            .into_iter()
            .find(|dir| dir.exists())
            .unwrap_or_else(|| PathBuf::from("models/pp_ocrv6"))
    }

    fn resolve_model_paths(&self) -> Result<(PathBuf, EngineCacheKey), String> {
        let tier = self.normalized_tier();
        let models_dir = self.resolve_models_dir();
        let (det_names, rec_names, dict_name) = Self::tier_asset_candidates(tier);
        let (det_opt, rec_opt, dict_opt) = Self::resolve_files_in_dir(&models_dir, tier);

        let mut missing = Vec::new();
        if det_opt.is_none() {
            missing.push(det_names[0]);
        }
        if rec_opt.is_none() {
            missing.push(rec_names[0]);
        }
        if dict_opt.is_none() {
            missing.push(dict_name);
        }

        if !missing.is_empty() {
            return Err(format!(
                "[PP-OCRv6 {}] Brak wymaganych plików modelu w katalogu '{}': {}. Pobierz wybrany wariant modelu w Ustawieniach -> Wtyczki -> PP-OCRv6.",
                tier.to_uppercase(),
                models_dir.display(),
                missing.join(", ")
            ));
        }

        Ok((
            models_dir,
            EngineCacheKey {
                tier: tier.to_string(),
                device: self.config.device.trim().to_lowercase(),
                det_path: det_opt.unwrap(),
                rec_path: rec_opt.unwrap(),
                dict_path: dict_opt.unwrap(),
            },
        ))
    }

    fn build_engine(&self, models_dir: &Path, key: &EngineCacheKey) -> Result<RapidOcr, String> {
        let spec = match key.tier.as_str() {
            "tiny" => &PPOCRV6_TINY,
            "medium" => &PPOCRV6_MEDIUM,
            _ => &PPOCRV6_SMALL,
        };

        let use_gpu = key.device == "gpu" || key.device == "directml";

        let mut inf_opt = InferenceOptions::default();
        if use_gpu {
            inf_opt.execution_provider = rapidocr_core::config::ExecutionProvider::DirectMl;
        }

        let mut cfg = spec
            .config(models_dir)
            .with_pipeline(PipelineConfig::without_cls())
            .with_inference_options(inf_opt);

        if let Some(det) = cfg.det.as_mut() {
            det.model_path = key.det_path.clone();
            // Lepsza czułość na małe czcionki UI, ciemny motyw i antyaliasing ekranowy
            det.box_thresh = 0.5;
            det.unclip_ratio = 1.6;
        }
        if let Some(rec) = cfg.rec.as_mut() {
            rec.model_path = key.rec_path.clone();
            rec.dict_path = key.dict_path.clone();
        }
        // Próg ufności dostosowany dla czytania tekstu z interfejsów, gier i dokumentów
        cfg.text_score = 0.35;
        // min_side_len = 3 pozwala wykrywać małe czcionki UI (9-14px), nie odrzucając ich
        cfg.min_side_len = 3;

        match RapidOcr::from_config(cfg.clone()) {
            Ok(engine) => Ok(engine),
            Err(e) if use_gpu => {
                eprintln!("[PP-OCRv6] DirectML GPU init failed ({:?}), falling back to CPU", e);
                let mut inf_cpu = InferenceOptions::default();
                inf_cpu.execution_provider = rapidocr_core::config::ExecutionProvider::Cpu;
                let cfg_cpu = cfg.with_inference_options(inf_cpu);
                RapidOcr::from_config(cfg_cpu).map_err(|e2| {
                    format!(
                        "Błąd inicjalizacji sesji ONNX Runtime PP-OCRv6 ({}) [CPU fallback]: {:#}",
                        key.tier, e2
                    )
                })
            }
            Err(e) => Err(format!(
                "Błąd inicjalizacji sesji ONNX Runtime PP-OCRv6 ({}): {:#}",
                key.tier, e
            )),
        }
    }

    fn rgba_to_rgb_image(
        slice: &[u8],
        width: u32,
        height: u32,
    ) -> Result<image::RgbImage, String> {
        let pixel_count = (width as usize)
            .checked_mul(height as usize)
            .ok_or_else(|| "Przepełnienie wymiarów obrazu".to_string())?;
        let expected_bytes = pixel_count
            .checked_mul(4)
            .ok_or_else(|| "Przepełnienie rozmiaru bufora RGBA".to_string())?;
        if slice.len() < expected_bytes {
            return Err(format!(
                "Niekompletny bufor RGBA: oczekiwano {} bajtów, otrzymano {}",
                expected_bytes,
                slice.len()
            ));
        }

        let mut rgb_vec = Vec::with_capacity(pixel_count * 3);
        for chunk in slice[..expected_bytes].chunks_exact(4) {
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

        image::RgbImage::from_raw(width, height, rgb_vec)
            .ok_or_else(|| "Niepoprawny bufor obrazu RGB".to_string())
    }

    #[cfg(test)]
    fn get_model_filenames(&self) -> (&'static str, &'static str) {
        match self.normalized_tier() {
            "tiny" => ("ppocrv6_tiny_det.onnx", "ppocrv6_tiny_rec.onnx"),
            "medium" => ("ppocrv6_medium_det.onnx", "ppocrv6_medium_rec.onnx"),
            _ => ("ppocrv6_small_det.onnx", "ppocrv6_small_rec.onnx"),
        }
    }

    /// Dekodowanie CTC (Connectionist Temporal Classification) z logitów na tekst
    pub fn ctc_decode(indices: &[usize], dictionary: &[String]) -> String {
        let mut result = String::new();
        let mut last_idx: Option<usize> = None;

        for &idx in indices {
            // Indeks 0 jest tokenem blank (pustym) w PaddleOCR
            if idx == 0 {
                last_idx = None;
                continue;
            }

            // Pomijamy powtórzenia tego samego znaku bez blanka pomiędzy
            if Some(idx) != last_idx {
                // Słownik indeksowany jest od 1 (bo 0 to blank)
                if idx > 0 && idx - 1 < dictionary.len() {
                    result.push_str(&dictionary[idx - 1]);
                }
                last_idx = Some(idx);
            }
        }

        result
    }

    /// Pomocnicze wbudowane klucze znaków dla fallbacku (podstawowe litery łacińskie, cyfry i interpunkcja)
    pub fn get_default_dictionary() -> Vec<String> {
        let chars = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZąćęłńóśźżĄĆĘŁŃÓŚŹŻ.,!?:;\"'()[]{}<>-+=*/\\_$%&@#~`^ \n";
        chars.chars().map(|c| c.to_string()).collect()
    }

    /// Sortowanie i łączenie ramek detekcji w wiersze
    pub fn cluster_boxes_into_lines(mut boxes: Vec<(i32, i32, u32, u32, String)>) -> Vec<DetectedLine> {
        if boxes.is_empty() {
            return Vec::new();
        }

        // Sortujemy najpierw po pozycji pionowej Y
        boxes.sort_by_key(|b| b.1);

        let mut lines: Vec<DetectedLine> = Vec::new();

        for b in boxes {
            let (bx, by, bw, bh, text) = b;
            let word = DetectedWord {
                text: text.clone(),
                x: bx,
                y: by,
                width: bw,
                height: bh,
            };

            // Sprawdzamy czy pasuje do istniejącej linii (bliskość pionowa Y z tolerancją połowy wysokości wiersza)
            let mut matched = false;
            for line in &mut lines {
                let vertical_diff = (line.y - by).abs();
                let avg_height = ((line.height + bh) / 2).max(1) as i32;

                if vertical_diff <= avg_height / 2 {
                    // Ten sam wiersz
                    line.words.push(word.clone());
                    line.words.sort_by_key(|w| w.x);

                    // Aktualizacja granic wiersza
                    let min_x = line.words.iter().map(|w| w.x).min().unwrap_or(line.x);
                    let max_x = line.words.iter().map(|w| w.x + w.width as i32).max().unwrap_or(line.x + line.width as i32);
                    let min_y = line.words.iter().map(|w| w.y).min().unwrap_or(line.y);
                    let max_y = line.words.iter().map(|w| w.y + w.height as i32).max().unwrap_or(line.y + line.height as i32);

                    line.x = min_x;
                    line.y = min_y;
                    line.width = (max_x - min_x).max(1) as u32;
                    line.height = (max_y - min_y).max(1) as u32;
                    line.text = line.words.iter().map(|w| w.text.as_str()).collect::<Vec<_>>().join(" ");

                    matched = true;
                    break;
                }
            }

            if !matched {
                lines.push(DetectedLine {
                    text: text.clone(),
                    x: bx,
                    y: by,
                    width: bw,
                    height: bh,
                    words: vec![word],
                });
            }
        }

        // Sortujemy wiersze ostatecznie z góry na dół
        lines.sort_by_key(|l| l.y);
        lines
    }
}

impl OcrEngine for PpOcrV6Plugin {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        if !config_json.is_empty()
            && let Ok(cfg) = serde_json::from_str::<PpOcrConfig>(config_json.as_str())
        {
            self.config = cfg;
        }
        ROk(())
    }

    fn recognize(&self, rgba_ptr: RSlice<'_, u8>, width: u32, height: u32) -> RResult<RString, RBoxError> {
        if rgba_ptr.is_empty() || width == 0 || height == 0 {
            let empty_res = OcrStructuredResult::default();
            let json_str = serde_json::to_string(&empty_res).unwrap_or_default();
            return ROk(RString::from(json_str));
        }

        let (models_dir, cache_key) = match self.resolve_model_paths() {
            Ok(res) => res,
            Err(err) => return RResult::RErr(RBoxError::new(std::io::Error::other(err))),
        };

        let rgb_img = match Self::rgba_to_rgb_image(rgba_ptr.as_slice(), width, height) {
            Ok(img) => img,
            Err(err) => return RResult::RErr(RBoxError::new(std::io::Error::other(err))),
        };

        let mut lock = match get_engine_mutex().lock() {
            Ok(l) => l,
            Err(e) => return RResult::RErr(RBoxError::new(std::io::Error::other(e.to_string()))),
        };

        let needs_rebuild = match lock.as_ref() {
            Some((existing_key, _)) => existing_key != &cache_key,
            None => true,
        };
        if needs_rebuild {
            match self.build_engine(&models_dir, &cache_key) {
                Ok(engine) => *lock = Some((cache_key, engine)),
                Err(err) => return RResult::RErr(RBoxError::new(std::io::Error::other(err))),
            }
        }

        let (_, engine) = lock.as_mut().unwrap();
        let output = match engine.run_image(&rgb_img) {
            Ok(out) => out,
            Err(err) => {
                return RResult::RErr(RBoxError::new(std::io::Error::other(format!(
                    "Błąd inferencji PP-OCRv6: {:#}",
                    err
                ))));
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

            detected_lines.push(DetectedLine {
                text: text.clone(),
                x: min_x,
                y: min_y,
                width: w,
                height: h,
                words: vec![DetectedWord {
                    text,
                    x: min_x,
                    y: min_y,
                    width: w,
                    height: h,
                }],
            });
        }

        let full_text = detected_lines
            .iter()
            .map(|l| l.text.as_str())
            .collect::<Vec<_>>()
            .join("\n");

        let structured = OcrStructuredResult {
            text: full_text,
            lines: detected_lines,
        };

        let json_str = serde_json::to_string(&structured).unwrap_or_default();
        ROk(RString::from(json_str))
    }
}

#[sabi_extern_fn]
pub fn plugin_name() -> RStr<'static> {
    RStr::from("pp_ocrv6")
}

#[sabi_extern_fn]
pub fn create_ocr() -> ROption<OcrEngineBox> {
    ROption::RSome(OcrEngineBox::from_value(
        PpOcrV6Plugin::new(),
        TD_Opaque,
    ))
}

#[export_root_module]
pub fn get_library() -> PluginModule_Ref {
    PluginModule {
        plugin_name,
        create_ocr,
        create_translator: default_create_translator,
        create_speech: default_create_speech,
        create_text_hook: default_create_text_hook,
        create_tts: default_create_tts,
    }
    .leak_into_prefix()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_ctc_decode_skips_blanks_and_duplicates() {
        let dict = vec!["a".to_string(), "b".to_string(), "c".to_string()];
        // 0 = blank, 1 = 'a', 2 = 'b', 3 = 'c'
        let indices = vec![0, 1, 1, 0, 2, 2, 3, 0];
        let decoded = PpOcrV6Plugin::ctc_decode(&indices, &dict);
        assert_eq!(decoded, "abc");
    }

    #[test]
    fn test_cluster_boxes_into_lines() {
        let boxes = vec![
            (10, 20, 50, 15, "Witaj".to_string()),
            (70, 22, 60, 15, "świecie".to_string()),
            (15, 60, 100, 15, "Kolejna linia".to_string()),
        ];

        let lines = PpOcrV6Plugin::cluster_boxes_into_lines(boxes);
        assert_eq!(lines.len(), 2);
        assert_eq!(lines[0].text, "Witaj świecie");
        assert_eq!(lines[0].words.len(), 2);
        assert_eq!(lines[1].text, "Kolejna linia");
    }

    #[test]
    fn test_plugin_init_and_tier_selection() {
        let mut plugin = PpOcrV6Plugin::new();
        let cfg = r#"{"model_tier":"tiny","language":"pl"}"#;
        assert!(plugin.init(RStr::from(cfg)).is_ok());
        assert_eq!(plugin.config.model_tier, "tiny");
        let (det, rec) = plugin.get_model_filenames();
        assert_eq!(det, "ppocrv6_tiny_det.onnx");
        assert_eq!(rec, "ppocrv6_tiny_rec.onnx");
    }

    #[test]
    fn test_init_accepts_ocr_settings_aliases_and_normalizes_tiers() {
        let mut plugin = PpOcrV6Plugin::new();
        let cfg = r#"{"pp_ocrv6_tier":"base","pp_ocrv6_models_dir":"C:/models/pp"}"#;
        assert!(plugin.init(RStr::from(cfg)).is_ok());
        assert_eq!(plugin.normalized_tier(), "medium");
        assert_eq!(plugin.config.pp_ocrv6_models_dir, "C:/models/pp");

        let cfg_empty_tier = r#"{"pp_ocrv6_tier":""}"#;
        assert!(plugin.init(RStr::from(cfg_empty_tier)).is_ok());
        assert_eq!(plugin.normalized_tier(), "small");
    }

    #[test]
    fn test_missing_models_returns_descriptive_error() {
        let tmp_dir = std::env::temp_dir().join(format!("visiglot_ppocr_missing_{}", std::process::id()));
        let _ = std::fs::create_dir_all(&tmp_dir);

        let mut plugin = PpOcrV6Plugin::new();
        let cfg = serde_json::json!({
            "pp_ocrv6_models_dir": tmp_dir.to_string_lossy(),
            "pp_ocrv6_tier": "tiny"
        })
        .to_string();
        assert!(plugin.init(RStr::from(cfg.as_str())).is_ok());

        let rgba = vec![255u8; 4 * 16 * 16];
        let res = plugin.recognize(RSlice::from_slice(&rgba), 16, 16);
        let _ = std::fs::remove_dir_all(&tmp_dir);

        match res {
            RResult::RErr(err) => {
                let msg = err.to_string();
                assert!(msg.contains("PP-OCRv6 TINY"), "unexpected error: {msg}");
                assert!(msg.contains("PP-OCRv6_det_tiny.onnx"), "unexpected error: {msg}");
            }
            RResult::ROk(ok) => panic!("expected RErr for missing models, got ROk({})", ok),
        }
    }

    #[test]
    fn test_resolve_model_paths_supports_both_naming_conventions() {
        let tmp_dir = std::env::temp_dir().join(format!("visiglot_ppocr_names_{}", std::process::id()));
        let _ = std::fs::create_dir_all(&tmp_dir);
        std::fs::write(tmp_dir.join("PP-OCRv6_det_small.onnx"), b"det").unwrap();
        std::fs::write(tmp_dir.join("ppocrv6_small_rec.onnx"), b"rec").unwrap();
        std::fs::write(tmp_dir.join("ppocrv6_dict.txt"), b"a\n").unwrap();

        let mut plugin = PpOcrV6Plugin::new();
        let cfg = serde_json::json!({
            "pp_ocrv6_models_dir": tmp_dir.to_string_lossy(),
            "pp_ocrv6_tier": "small"
        })
        .to_string();
        plugin.init(RStr::from(cfg.as_str())).unwrap();

        let (_, key) = plugin.resolve_model_paths().expect("both naming conventions should resolve");
        assert!(key.det_path.ends_with("PP-OCRv6_det_small.onnx"));
        assert!(key.rec_path.ends_with("ppocrv6_small_rec.onnx"));
        assert!(key.dict_path.ends_with("ppocrv6_dict.txt"));

        let _ = std::fs::remove_dir_all(&tmp_dir);
    }

    #[test]
    fn test_fixture_inference_if_models_exist() {
        let manifest_dir = Path::new(env!("CARGO_MANIFEST_DIR"));
        let models_dir = manifest_dir.join("../../../src-tauri/models/pp_ocrv6");
        let fixture_path = manifest_dir.join("../../../src-tauri/tests/fixtures/test_code.png");
        if !fixture_path.exists() {
            return;
        }
        let img = image::open(&fixture_path).unwrap().to_rgba8();
        let (w, h) = img.dimensions();
        let raw_bytes = img.into_raw();

        for tier in ["tiny", "small", "medium"] {
            let mut plugin = PpOcrV6Plugin::new();
            let cfg = serde_json::json!({
                "pp_ocrv6_tier": tier,
                "pp_ocrv6_models_dir": models_dir.to_string_lossy(),
            })
            .to_string();
            plugin.init(RStr::from(cfg.as_str())).unwrap();

            if plugin.resolve_model_paths().is_err() {
                continue;
            }

            let res = plugin.recognize(RSlice::from_slice(&raw_bytes), w, h).unwrap();
            let parsed: OcrStructuredResult = serde_json::from_str(res.as_str()).unwrap();
            assert!(!parsed.lines.is_empty(), "Fixture tier {} should have detected lines", tier);
            assert!(
                parsed.text.to_lowercase().contains("ocr")
                    || parsed.text.contains("0CR")
                    || parsed.text.to_lowercase().contains("windows"),
                "unexpected text for tier {}: {:?}",
                tier,
                parsed.text
            );
        }
    }
}
