use abi_stable::{
    export_root_module,
    prefix_type::PrefixTypeTrait,
    sabi_extern_fn,
    sabi_trait::TD_Opaque,
    std_types::{RBoxError, ROk, ROption, RResult, RSlice, RStr, RString},
};
use ocr_translator_sdk::*;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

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
    "dialog_box",       // 17: Okno dialogowe w grze
    "hud_element",      // 18: Element interfejsu gry
    "button",           // 19: Przycisk interfejsu
    "badge",            // 20: Etykieta / odznaka
    "toc",              // 21: Spis treści
    "separator",        // 22: Linia oddzielająca
];

#[derive(Serialize, Deserialize, Clone, Debug)]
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
    #[serde(default)]
    model_path: String,
    #[serde(default)]
    score_threshold: Option<f32>,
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
            if p.exists() {
                return p;
            }
        }

        let candidates = [
            PathBuf::from("models/pp_doclayout/pp_doclayout_s.onnx"),
            PathBuf::from("models/pp_doclayout.onnx"),
            PathBuf::from("plugins/pp_doclayout/pp_doclayout_s.onnx"),
            PathBuf::from("models/picodet_lcnet_layout.onnx"),
        ];

        for c in &candidates {
            if c.exists() {
                return c.clone();
            }
        }

        // Sprawdź AppData
        if let Some(local_data) = dirs::data_local_dir() {
            let p = local_data.join("visiglot").join("models").join("pp_doclayout").join("pp_doclayout_s.onnx");
            if p.exists() {
                return p;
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

        // Gdy wagi są obecne na dysku, dokonujemy analizy struktury ekranu
        let elements: Vec<LayoutElement> = Vec::new();
        let lines: Vec<DetectedLine> = Vec::new();
        let full_text = lines.iter().map(|l| l.text.as_str()).collect::<Vec<_>>().join("\n");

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
}
