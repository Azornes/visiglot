use abi_stable::{
    export_root_module,
    prefix_type::PrefixTypeTrait,
    sabi_extern_fn,
    sabi_trait::TD_Opaque,
    std_types::{RBoxError, ROk, ROption, RResult, RSlice, RStr, RString},
};
use ocr_translator_sdk::*;
use ort::{
    session::{builder::GraphOptimizationLevel, Session},
    value::TensorRef,
};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};

/// 23 klasy układu dokumentu i ekranu z benchmarku PP-DocLayout-S
pub const DOC_LAYOUT_CLASSES: &[&str] = &[
    "paragraph",        // 0: Akapit tekstu / blok wypowiedzi
    "title",            // 1: Tytuł
    "header",           // 2: Nagłówek sekcji
    "footer",           // 3: Stopka strony
    "figure",           // 4: Ilustracja / grafika
    "table",            // 5: Tabela
    "equation",         // 6: Równanie matematyczne
    "caption",          // 7: Podpis pod grafiką / tabelą
    "footnote",         // 8: Przypis dolny
    "reference",        // 9: Bibliografia / odnośnik
    "sidebar",          // 10: Pasek boczny / panel UI
    "speech_bubble",    // 11: Dymek dialogowy (komiks / gra)
    "list",             // 12: Lista punktowana
    "code",             // 13: Blok kodu źródłowego
    "stamp",            // 14: Pieczęć / znak wodny
    "signature",        // 15: Podpis odręczny
    "subtitle",         // 16: Podtytuł / belka dialogowa
    "seal",             // 17: Godło / pieczęć urzędowa
    "chart",            // 18: Wykres
    "formula",          // 19: Formuła chemiczna / fizyczna
    "abstract",         // 20: Streszczenie
    "toc",              // 21: Spis treści
    "index",            // 22: Indeks haseł
];

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct LayoutElement {
    pub class_id: usize,
    pub class_name: String,
    pub label: String,
    pub score: f32,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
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
    pub layout_class: Option<String>,
    pub words: Vec<DetectedWord>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct LayoutStructuredResult {
    pub text: String,
    pub elements: Vec<LayoutElement>,
    pub lines: Vec<DetectedLine>,
}

#[derive(Default, Deserialize, Clone)]
#[allow(dead_code)]
struct DocLayoutConfig {
    #[serde(default, alias = "pp_doclayout_model_path", alias = "models_dir", alias = "model_dir")]
    model_path: String,
    #[serde(default)]
    score_threshold: Option<f32>,
    #[serde(default, alias = "pp_doclayout_device", alias = "execution_device")]
    device: String,
}

struct SessionHolder {
    model_path: PathBuf,
    device: String,
    session: Session,
}

static SESSION_HOLDER: OnceLock<Mutex<Option<SessionHolder>>> = OnceLock::new();

fn get_session_mutex() -> &'static Mutex<Option<SessionHolder>> {
    SESSION_HOLDER.get_or_init(|| Mutex::new(None))
}

pub struct PpDocLayoutPlugin {
    config: DocLayoutConfig,
}

impl Default for PpDocLayoutPlugin {
    fn default() -> Self {
        Self::new()
    }
}

impl PpDocLayoutPlugin {
    pub fn new() -> Self {
        Self {
            config: DocLayoutConfig::default(),
        }
    }

    fn resolve_model_path(&self) -> PathBuf {
        if !self.config.model_path.trim().is_empty() {
            let p = PathBuf::from(self.config.model_path.trim());
            if p.is_file() {
                return p;
            }
        }

        let mut candidates = Vec::new();

        if let Some(parent) = std::env::current_exe()
            .ok()
            .and_then(|e| e.parent().map(|p| p.to_path_buf()))
        {
            candidates.push(parent.join("models").join("pp_doclayout").join("pp_doclayout_s.onnx"));
            candidates.push(parent.join("plugins").join("pp_doclayout").join("pp_doclayout_s.onnx"));
        }

        candidates.push(PathBuf::from("models/pp_doclayout/pp_doclayout_s.onnx"));
        candidates.push(PathBuf::from("src-tauri/models/pp_doclayout/pp_doclayout_s.onnx"));
        candidates.push(PathBuf::from("../models/pp_doclayout/pp_doclayout_s.onnx"));
        candidates.push(PathBuf::from("plugins/pp_doclayout/pp_doclayout_s.onnx"));
        candidates.push(PathBuf::from("models/pp_doclayout.onnx"));
        candidates.push(PathBuf::from("models/picodet_lcnet_layout.onnx"));

        if let Some(local_data) = dirs::data_local_dir() {
            candidates.push(local_data.join("visiglot").join("models").join("pp_doclayout").join("pp_doclayout_s.onnx"));
        }

        for c in candidates {
            if c.is_file() {
                return c;
            }
        }

        PathBuf::from("models/pp_doclayout/pp_doclayout_s.onnx")
    }

    /// Przyporządkowuje linie tekstu do wykrytych kontenerów układu (np. akapit, dymek, nagłówek)
    pub fn assign_layout_to_lines(
        lines: &mut [DetectedLine],
        elements: &[LayoutElement],
    ) {
        for line in lines.iter_mut() {
            let line_center_x = line.x + (line.width as i32 / 2);
            let line_center_y = line.y + (line.height as i32 / 2);

            // Szukamy kontenera układu, w którym znajduje się środek linii
            for elem in elements {
                let inside_x = line_center_x >= elem.x && line_center_x <= (elem.x + elem.width as i32);
                let inside_y = line_center_y >= elem.y && line_center_y <= (elem.y + elem.height as i32);

                if inside_x && inside_y {
                    line.layout_class = Some(elem.class_name.clone());
                    break;
                }
            }
        }
    }
}

impl OcrEngine for PpDocLayoutPlugin {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        if !config_json.is_empty() {
            if let Ok(cfg) = serde_json::from_str::<DocLayoutConfig>(config_json.as_str()) {
                self.config = cfg;
            }
        }
        ROk(())
    }

    fn recognize(&self, rgba_ptr: RSlice<'_, u8>, width: u32, height: u32) -> RResult<RString, RBoxError> {
        if rgba_ptr.is_empty() || width == 0 || height == 0 {
            let empty_res = LayoutStructuredResult::default();
            let json_str = serde_json::to_string(&empty_res).unwrap_or_default();
            return ROk(RString::from(json_str));
        }

        let model_path = self.resolve_model_path();

        if !model_path.exists() {
            let guide = format!(
                "[PP-DocLayout-S (4.8 MB)] Model analizy układu dokumentu nie został znaleziony w '{}'.\n\
                Wykrywa 23 klasy struktury (nagłówki, akapity, dymki dialogowe, tabele).\n\
                Pobierz wagi ONNX modelu z PaddleOCR i umieść w folderze 'models/pp_doclayout/'.",
                model_path.display()
            );

            let res = LayoutStructuredResult {
                text: guide.clone(),
                elements: vec![],
                lines: vec![DetectedLine {
                    text: guide,
                    x: 0,
                    y: 0,
                    width,
                    height,
                    layout_class: Some("notice".to_string()),
                    words: vec![],
                }],
            };

            let json_str = serde_json::to_string(&res).unwrap_or_default();
            return ROk(RString::from(json_str));
        }

        let mut lock = match get_session_mutex().lock() {
            Ok(l) => l,
            Err(e) => return RResult::RErr(RBoxError::new(std::io::Error::other(e.to_string()))),
        };

        let use_gpu = self.config.device.trim().eq_ignore_ascii_case("gpu")
            || self.config.device.trim().eq_ignore_ascii_case("directml");
        let device_str = if use_gpu { "gpu".to_string() } else { "cpu".to_string() };

        let needs_reload = match lock.as_ref() {
            Some(holder) => holder.model_path != model_path || holder.device != device_str,
            None => true,
        };

        if needs_reload {
            let session_res = (|| -> Result<Session, String> {
                let mut builder = Session::builder().map_err(|e| e.to_string())?;
                builder = builder
                    .with_optimization_level(GraphOptimizationLevel::Level1)
                    .map_err(|e| e.to_string())?;
                if use_gpu {
                    match builder.with_execution_providers([ort::ep::DirectML::default().build()]) {
                        Ok(mut b) => {
                            match b.commit_from_file(&model_path) {
                                Ok(sess) => return Ok(sess),
                                Err(e) => {
                                    eprintln!("[PP-DocLayout] DirectML GPU commit failed ({:?}), falling back to CPU", e);
                                }
                            }
                        }
                        Err(e) => {
                            eprintln!("[PP-DocLayout] DirectML GPU EP init failed ({:?}), falling back to CPU", e);
                        }
                    }
                    let mut cpu_builder = Session::builder().map_err(|e| e.to_string())?;
                    cpu_builder = cpu_builder
                        .with_optimization_level(GraphOptimizationLevel::Level1)
                        .map_err(|e| e.to_string())?;
                    return cpu_builder.commit_from_file(&model_path).map_err(|e| e.to_string());
                }
                builder
                    .commit_from_file(&model_path)
                    .map_err(|e| e.to_string())
            })();
            let session = match session_res {
                Ok(s) => s,
                Err(e) => {
                    return RResult::RErr(RBoxError::new(std::io::Error::other(format!(
                        "Błąd ładowania sesji ONNX PP-DocLayout-S: {:#}", e
                    ))));
                }
            };
            *lock = Some(SessionHolder {
                model_path: model_path.clone(),
                device: device_str,
                session,
            });
        }

        let cached = lock.as_mut().unwrap();

        // Model PP-DocLayout-S (PicoDet LCNet) wymaga stałego wejścia 480x480 NCHW
        let target_w = 480u32;
        let target_h = 480u32;

        let rgba_slice = rgba_ptr.as_slice();
        let expected_bytes = (width as usize).saturating_mul(height as usize).saturating_mul(4);
        if rgba_slice.len() < expected_bytes {
            return RResult::RErr(RBoxError::new(std::io::Error::other(
                "Niekompletny bufor RGBA na wejściu PP-DocLayout",
            )));
        }

        let rgba_img = match image::RgbaImage::from_raw(width, height, rgba_slice[..expected_bytes].to_vec()) {
            Some(img) => img,
            None => {
                return RResult::RErr(RBoxError::new(std::io::Error::other(
                    "Niepoprawny bufor obrazu RGBA",
                )));
            }
        };

        let rgb_img = image::DynamicImage::ImageRgba8(rgba_img).into_rgb8();
        let resized = image::imageops::resize(&rgb_img, target_w, target_h, image::imageops::FilterType::Triangle);

        let mean = [0.485f32, 0.456, 0.406];
        let std = [0.229f32, 0.224, 0.225];
        let plane_size = (target_w * target_h) as usize;
        let mut chw_data = vec![0.0f32; 3 * plane_size];

        for y in 0..target_h {
            for x in 0..target_w {
                let pixel = resized.get_pixel(x, y);
                let idx = (y * target_w + x) as usize;
                chw_data[idx] = ((pixel[0] as f32 / 255.0) - mean[0]) / std[0];
                chw_data[plane_size + idx] = ((pixel[1] as f32 / 255.0) - mean[1]) / std[1];
                chw_data[2 * plane_size + idx] = ((pixel[2] as f32 / 255.0) - mean[2]) / std[2];
            }
        }

        let img_tensor = match TensorRef::from_array_view(([1, 3, target_h as usize, target_w as usize], &chw_data[..])) {
            Ok(t) => t,
            Err(e) => return RResult::RErr(RBoxError::new(std::io::Error::other(e.to_string()))),
        };

        let scale_y = target_h as f32 / height as f32;
        let scale_x = target_w as f32 / width as f32;
        let scale_factor = [scale_y, scale_x];
        let scale_tensor = match TensorRef::from_array_view(([1, 2], &scale_factor[..])) {
            Ok(t) => t,
            Err(e) => return RResult::RErr(RBoxError::new(std::io::Error::other(e.to_string()))),
        };

        let outputs = match cached.session.run(ort::inputs![
            "image" => img_tensor,
            "scale_factor" => scale_tensor,
        ]) {
            Ok(outs) => outs,
            Err(e) => {
                return RResult::RErr(RBoxError::new(std::io::Error::other(format!(
                    "Błąd wykonania inferencji PP-DocLayout: {:#}", e
                ))));
            }
        };

        let (out_shape, out_slice) = match outputs[0].try_extract_tensor::<f32>() {
            Ok(res) => res,
            Err(e) => return RResult::RErr(RBoxError::new(std::io::Error::other(e.to_string()))),
        };

        let num_elements = if out_shape.len() == 2 {
            out_shape[0] as usize
        } else if out_shape.len() == 3 {
            out_shape[1] as usize
        } else {
            0
        };

        let threshold = self.config.score_threshold.unwrap_or(0.35);
        let mut elements = Vec::new();

        for i in 0..num_elements {
            let offset = i * 6;
            if offset + 6 > out_slice.len() {
                break;
            }

            let class_id = out_slice[offset] as usize;
            let score = out_slice[offset + 1];
            let x1 = out_slice[offset + 2];
            let y1 = out_slice[offset + 3];
            let x2 = out_slice[offset + 4];
            let y2 = out_slice[offset + 5];

            if score < threshold || class_id >= DOC_LAYOUT_CLASSES.len() {
                continue;
            }

            // Normalizacja współrzędnych do wymiarów oryginalnego obrazu (0..width, 0..height)
            let (real_x1, real_y1, real_x2, real_y2) = if x2 <= target_w as f32 + 2.0 && y2 <= target_h as f32 + 2.0 {
                (
                    x1 * (width as f32 / target_w as f32),
                    y1 * (height as f32 / target_h as f32),
                    x2 * (width as f32 / target_w as f32),
                    y2 * (height as f32 / target_h as f32),
                )
            } else {
                (x1, y1, x2, y2)
            };

            let rx1 = real_x1.max(0.0).min(width as f32).round() as i32;
            let ry1 = real_y1.max(0.0).min(height as f32).round() as i32;
            let rx2 = real_x2.max(0.0).min(width as f32).round() as i32;
            let ry2 = real_y2.max(0.0).min(height as f32).round() as i32;
            let w = (rx2 - rx1).max(0) as u32;
            let h = (ry2 - ry1).max(0) as u32;

            if w == 0 || h == 0 {
                continue;
            }

            let raw_name = DOC_LAYOUT_CLASSES[class_id];
            let label = match raw_name {
                "title" => "Tytuł",
                "header" => "Nagłówek",
                "paragraph" => "Akapit tekstu",
                "speech_bubble" => "Dymek dialogowy",
                "subtitle" => "Belka napisów",
                "table" => "Tabela",
                "figure" => "Grafika",
                "code" => "Kod źródłowy",
                "sidebar" => "Panel boczny",
                "list" => "Lista",
                "equation" => "Wzór matematyczny",
                "caption" => "Podpis",
                _ => raw_name,
            };

            elements.push(LayoutElement {
                class_id,
                class_name: raw_name.to_string(),
                label: label.to_string(),
                score,
                x: rx1,
                y: ry1,
                width: w,
                height: h,
            });
        }

        let mut lines = Vec::new();
        for elem in &elements {
            lines.push(DetectedLine {
                text: format!("[{}] {:.0}%", elem.label, elem.score * 100.0),
                x: elem.x,
                y: elem.y,
                width: elem.width,
                height: elem.height,
                layout_class: Some(elem.class_name.clone()),
                words: vec![],
            });
        }

        let full_text = if elements.is_empty() {
            String::new()
        } else {
            elements
                .iter()
                .map(|e| format!("{}: ({}, {}) {}x{} ({:.0}%)", e.label, e.x, e.y, e.width, e.height, e.score * 100.0))
                .collect::<Vec<_>>()
                .join("\n")
        };

        let structured = LayoutStructuredResult {
            text: full_text,
            elements,
            lines,
        };

        let json_str = serde_json::to_string(&structured).unwrap_or_default();
        ROk(RString::from(json_str))
    }
}

#[sabi_extern_fn]
pub fn plugin_name() -> RStr<'static> {
    RStr::from("pp_doclayout")
}

#[sabi_extern_fn]
pub fn create_ocr() -> ROption<OcrEngineBox> {
    ROption::RSome(OcrEngineBox::from_value(
        PpDocLayoutPlugin::new(),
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
    fn test_doc_layout_classes_length() {
        assert_eq!(DOC_LAYOUT_CLASSES.len(), 23);
        assert_eq!(DOC_LAYOUT_CLASSES[0], "paragraph");
        assert_eq!(DOC_LAYOUT_CLASSES[11], "speech_bubble");
    }

    #[test]
    fn test_assign_layout_to_lines() {
        let mut lines = vec![
            DetectedLine {
                text: "Nagłówek rozdziału".to_string(),
                x: 100,
                y: 50,
                width: 200,
                height: 30,
                layout_class: None,
                words: vec![],
            },
            DetectedLine {
                text: "Treść akapitu w ramce".to_string(),
                x: 100,
                y: 120,
                width: 400,
                height: 100,
                layout_class: None,
                words: vec![],
            },
        ];

        let elements = vec![
            LayoutElement {
                class_id: 2,
                class_name: "header".to_string(),
                label: "Nagłówek".to_string(),
                score: 0.95,
                x: 80,
                y: 40,
                width: 300,
                height: 50,
            },
            LayoutElement {
                class_id: 0,
                class_name: "paragraph".to_string(),
                label: "Akapit".to_string(),
                score: 0.92,
                x: 80,
                y: 100,
                width: 500,
                height: 200,
            },
        ];

        PpDocLayoutPlugin::assign_layout_to_lines(&mut lines, &elements);

        assert_eq!(lines[0].layout_class.as_deref(), Some("header"));
        assert_eq!(lines[1].layout_class.as_deref(), Some("paragraph"));
    }

    #[test]
    fn test_recognize_with_model_if_present() {
        let plugin = PpDocLayoutPlugin::new();
        let model_path = plugin.resolve_model_path();
        if !model_path.exists() {
            return;
        }

        // Test with blank image
        let blank_rgba = vec![255u8; 4 * 640 * 480];
        let res = plugin.recognize(RSlice::from_slice(&blank_rgba), 640, 480);
        assert!(res.is_ok(), "PP-DocLayout recognize should succeed: {:?}", res.err());
    }
}
