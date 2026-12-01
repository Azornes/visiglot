use abi_stable::{
    export_root_module,
    prefix_type::PrefixTypeTrait,
    sabi_extern_fn,
    sabi_trait::TD_Opaque,
    std_types::{RBoxError, RNone, ROk, ROption, RResult, RSlice, RSome, RStr, RString},
};
use ocr_translator_sdk::*;
use serde::Deserialize;

#[derive(Default, Deserialize)]
struct WindowsOcrConfig {
    #[serde(default)]
    language: String,
}

pub struct WindowsOcrPlugin {
    config: WindowsOcrConfig,
}

impl Default for WindowsOcrPlugin {
    fn default() -> Self {
        Self::new()
    }
}

impl WindowsOcrPlugin {
    pub fn new() -> Self {
        Self {
            config: WindowsOcrConfig::default(),
        }
    }

    #[cfg(windows)]
    fn get_engine(&self) -> Result<windows::Media::Ocr::OcrEngine, String> {
        use windows::core::HSTRING;
        use windows::Globalization::Language;
        use windows::Media::Ocr::OcrEngine;

        unsafe {
            let _ = windows::Win32::System::WinRT::RoInitialize(
                windows::Win32::System::WinRT::RO_INIT_MULTITHREADED,
            );
        }

        let requested_lang = self.config.language.trim();
        if let Some(bcp_lang) = resolve_windows_ocr_language(requested_lang) {
            let hstr = HSTRING::from(bcp_lang.as_str());
            if let Ok(lang_obj) = Language::CreateLanguage(&hstr) {
                if let Ok(true) = OcrEngine::IsLanguageSupported(&lang_obj) {
                    if let Ok(engine) = OcrEngine::TryCreateFromLanguage(&lang_obj) {
                        return Ok(engine);
                    }
                }
            }
        }

        if let Ok(engine) = OcrEngine::TryCreateFromUserProfileLanguages() {
            return Ok(engine);
        }

        if let Ok(en_lang) = Language::CreateLanguage(&HSTRING::from("en-US")) {
            if let Ok(engine) = OcrEngine::TryCreateFromLanguage(&en_lang) {
                return Ok(engine);
            }
        }

        Err("Nie udało się zainicjalizować silnika Windows OCR dla zainstalowanych pakietów językowych".to_string())
    }

    #[cfg(windows)]
    fn run_ocr(&self, rgba_ptr: &[u8], width: u32, height: u32) -> Result<String, String> {
        use windows::Graphics::Imaging::{BitmapAlphaMode, BitmapPixelFormat, SoftwareBitmap};
        use windows::Storage::Streams::DataWriter;

        let engine = self.get_engine()?;

        // Konwersja RGBA -> BGRA w pamięci RAM (WinRT OcrEngine preferuje Bgra8)
        let pixel_count = (width as usize) * (height as usize);
        let mut bgra = Vec::with_capacity(pixel_count * 4);
        for chunk in rgba_ptr.chunks_exact(4) {
            bgra.push(chunk[2]); // B
            bgra.push(chunk[1]); // G
            bgra.push(chunk[0]); // R
            bgra.push(chunk[3]); // A
        }

        let writer = DataWriter::new().map_err(|e| format!("Błąd DataWriter::new: {}", e))?;
        writer
            .WriteBytes(&bgra)
            .map_err(|e| format!("Błąd DataWriter::WriteBytes: {}", e))?;
        let buffer = writer
            .DetachBuffer()
            .map_err(|e| format!("Błąd DetachBuffer: {}", e))?;

        let software_bitmap = SoftwareBitmap::CreateCopyWithAlphaFromBuffer(
            &buffer,
            BitmapPixelFormat::Bgra8,
            width as i32,
            height as i32,
            BitmapAlphaMode::Premultiplied,
        )
        .map_err(|e| format!("Błąd SoftwareBitmap::CreateCopyWithAlphaFromBuffer: {}", e))?;

        let async_op = engine
            .RecognizeAsync(&software_bitmap)
            .map_err(|e| format!("Błąd RecognizeAsync: {}", e))?;
        let ocr_result = async_op
            .get()
            .map_err(|e| format!("Błąd oczekiwania na wynik Windows OCR: {}", e))?;

        let winrt_lines = ocr_result
            .Lines()
            .map_err(|e| format!("Błąd pobierania linii OCR: {}", e))?;

        let mut lines_data = Vec::new();
        for line in winrt_lines {
            let line_text = line
                .Text()
                .map(|h| h.to_string())
                .unwrap_or_default();

            let words = line.Words().ok();
            let mut words_data = Vec::new();
            let mut min_x = f32::MAX;
            let mut min_y = f32::MAX;
            let mut max_x = 0.0f32;
            let mut max_y = 0.0f32;

            if let Some(words) = words {
                for word in words {
                    let w_text = word
                        .Text()
                        .map(|h| h.to_string())
                        .unwrap_or_default();
                    if let Ok(rect) = word.BoundingRect() {
                        let wx = rect.X;
                        let wy = rect.Y;
                        let ww = rect.Width;
                        let wh = rect.Height;

                        min_x = min_x.min(wx);
                        min_y = min_y.min(wy);
                        max_x = max_x.max(wx + ww);
                        max_y = max_y.max(wy + wh);

                        words_data.push(DetectedWord {
                            text: w_text,
                            x: wx.round() as i32,
                            y: wy.round() as i32,
                            width: ww.max(1.0).round() as u32,
                            height: wh.max(1.0).round() as u32,
                        });
                    }
                }
            }

            let (lx, ly, lw, lh) = if min_x < f32::MAX {
                (
                    min_x.round() as i32,
                    min_y.round() as i32,
                    (max_x - min_x).max(1.0).round() as u32,
                    (max_y - min_y).max(1.0).round() as u32,
                )
            } else {
                (0, 0, width, 20)
            };

            lines_data.push(DetectedLine {
                text: line_text,
                x: lx,
                y: ly,
                width: lw,
                height: lh,
                words: words_data,
            });
        }

        let full_text = ocr_result
            .Text()
            .map(|h| h.to_string())
            .unwrap_or_else(|_| {
                lines_data
                    .iter()
                    .map(|l| l.text.as_str())
                    .collect::<Vec<_>>()
                    .join("\n")
            });

        let structured = OcrStructuredResult {
            text: full_text,
            lines: lines_data,
        };

        serde_json::to_string(&structured)
            .map_err(|e| format!("Błąd serializacji wyniku OCR: {}", e))
    }

    #[cfg(not(windows))]
    fn run_ocr(&self, _rgba_ptr: &[u8], _width: u32, _height: u32) -> Result<String, String> {
        Err("Windows OCR jest dostępny tylko na platformie Windows".to_string())
    }
}

impl OcrEngine for WindowsOcrPlugin {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        if !config_json.is_empty() {
            if let Ok(cfg) = serde_json::from_str::<WindowsOcrConfig>(config_json.as_str()) {
                self.config = cfg;
            }
        }
        ROk(())
    }

    fn recognize(&self, rgba_ptr: RSlice<'_, u8>, width: u32, height: u32) -> RResult<RString, RBoxError> {
        if rgba_ptr.is_empty() || width == 0 || height == 0 {
            return ROk(RString::from(""));
        }

        match self.run_ocr(rgba_ptr.as_slice(), width, height) {
            Ok(json_or_text) => ROk(RString::from(json_or_text)),
            Err(err) => RResult::RErr(RBoxError::new(std::io::Error::new(
                std::io::ErrorKind::Other,
                err,
            ))),
        }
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
    RStr::from("Windows Local OCR")
}

#[sabi_extern_fn]
pub fn create_ocr() -> ROption<OcrEngineBox> {
    RSome(OcrEngine_TO::from_value(WindowsOcrPlugin::new(), TD_Opaque))
}

#[sabi_extern_fn]
pub fn create_translator() -> ROption<TranslatorEngineBox> {
    RNone
}

fn resolve_windows_ocr_language(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("auto") {
        return None;
    }
    if trimmed.contains('-') {
        return Some(trimmed.to_string());
    }
    let mapped = to_bcp47_code(trimmed);
    if mapped.is_empty() {
        Some(trimmed.to_string())
    } else {
        Some(mapped.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_resolve_windows_ocr_language_maps_bcp47() {
        assert_eq!(resolve_windows_ocr_language(""), None);
        assert_eq!(resolve_windows_ocr_language("auto"), None);
        assert_eq!(resolve_windows_ocr_language("pl").as_deref(), Some("pl-PL"));
        assert_eq!(resolve_windows_ocr_language("zh").as_deref(), Some("zh-CN"));
        assert_eq!(resolve_windows_ocr_language("en-GB").as_deref(), Some("en-GB"));
    }

    #[test]
    fn test_windows_ocr_plugin_init() {
        let mut plugin = WindowsOcrPlugin::new();
        let res = plugin.init(RStr::from("{}"));
        assert!(matches!(res, ROk(())));
    }

    #[test]
    fn test_windows_ocr_recognize_empty() {
        let plugin = WindowsOcrPlugin::new();
        let res = plugin.recognize(RSlice::from_slice(&[]), 0, 0);
        assert!(matches!(res, ROk(_)));
    }

    #[cfg(windows)]
    #[test]
    fn test_windows_ocr_recognize_blank_image() {
        let plugin = WindowsOcrPlugin::new();
        let pixels = vec![255u8; 100 * 50 * 4];
        let res = plugin.recognize(RSlice::from_slice(&pixels), 100, 50);
        assert!(matches!(res, ROk(_)));
    }
}
