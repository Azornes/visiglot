use abi_stable::{
    export_root_module,
    prefix_type::PrefixTypeTrait,
    sabi_extern_fn,
    sabi_trait::TD_Opaque,
    std_types::{RBoxError, RNone, ROk, ROption, RResult, RSlice, RSome, RStr, RString},
};
use ocr_translator_sdk::*;
use serde::{Deserialize, Serialize};
use std::ffi::{c_char, c_int, CStr, CString};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

// Sygnatury C ABI Cactus Engine
type CactusLoadFn = unsafe extern "C" fn(data: *const c_char, size: u64) -> c_int;
type CactusModelsFn = unsafe extern "C" fn() -> c_int;
type CactusLastErrorFn = unsafe extern "C" fn() -> *const c_char;
type CactusDescribeFn = unsafe extern "C" fn(
    rgb: *const c_char,
    width: c_int,
    height: c_int,
    options_json: *const c_char,
    language: *const c_char,
    keywords: *const c_char,
    out_buffer: *mut c_char,
    out_buffer_len: c_int,
) -> c_int;
type CactusSetThreadsFn = unsafe extern "C" fn(threads: c_int);

struct CactusEngine {
    _lib: libloading::Library,
    _fn_load: CactusLoadFn,
    _fn_models: CactusModelsFn,
    fn_last_error: CactusLastErrorFn,
    fn_describe: CactusDescribeFn,
    _fn_set_threads: Option<CactusSetThreadsFn>,
    loaded_weights_path: Option<PathBuf>,
}

unsafe impl Send for CactusEngine {}
unsafe impl Sync for CactusEngine {}

static ENGINE_HOLDER: OnceLock<Mutex<Option<CactusEngine>>> = OnceLock::new();

fn get_engine_mutex() -> &'static Mutex<Option<CactusEngine>> {
    ENGINE_HOLDER.get_or_init(|| Mutex::new(None))
}

#[derive(Default, Deserialize, Clone)]
struct MirageConfig {
    #[serde(default)]
    language: String,
    #[serde(default, alias = "dll_path", alias = "mirage_dll", alias = "cactus_dll")]
    mirage_dll_path: String,
    #[serde(default, alias = "model_path", alias = "mirage_model", alias = "weights_path", alias = "models_dir", alias = "model_dir", alias = "models_path")]
    mirage_model_path: String,
    #[serde(default, alias = "mirage_device", alias = "execution_device")]
    device: String,
}

pub struct MirageOcrPlugin {
    config: MirageConfig,
}

impl Default for MirageOcrPlugin {
    fn default() -> Self {
        Self::new()
    }
}

impl MirageOcrPlugin {
    pub fn new() -> Self {
        Self {
            config: MirageConfig::default(),
        }
    }

    fn find_file_in_candidates(explicit_path: &str, file_name: &str, subdirs: &[&str]) -> Option<PathBuf> {
        if !explicit_path.trim().is_empty() {
            let p = PathBuf::from(explicit_path.trim());
            if p.is_file() {
                return Some(p);
            }
        }

        // 1. Sprawdź obok bieżącego pliku wykonywalnego
        if let Some(parent) = std::env::current_exe().ok().and_then(|exe| exe.parent().map(|p| p.to_path_buf())) {
            for sub in subdirs {
                let p = parent.join(sub).join(file_name);
                if p.is_file() {
                    return Some(p);
                }
            }
            let p = parent.join(file_name);
            if p.is_file() {
                return Some(p);
            }
        }

        // 2. Sprawdź w bieżącym katalogu roboczym i podfolderach
        for sub in subdirs {
            let p = Path::new(sub).join(file_name);
            if p.is_file() {
                return Some(p);
            }
            let p_parent = Path::new("..").join(sub).join(file_name);
            if p_parent.is_file() {
                return Some(p_parent);
            }
        }

        let p_cwd = PathBuf::from(file_name);
        if p_cwd.is_file() {
            return Some(p_cwd);
        }

        // 3. Sprawdź AppData użytkownika (%LOCALAPPDATA%/visiglot/models/mirage/...)
        if let Some(local_data) = dirs::data_local_dir() {
            for sub in subdirs {
                let p = local_data.join("visiglot").join(sub).join(file_name);
                if p.is_file() {
                    return Some(p);
                }
            }
        }

        // 4. Sprawdź cache użytkownika ~/.cache/cactus/
        if let Some(home) = dirs::home_dir() {
            let cache_root = home.join(".cache").join("cactus");
            if let Ok(entries) = std::fs::read_dir(&cache_root) {
                for entry in entries.flatten() {
                    if let Ok(Some(p)) = Self::recursive_find_file(&entry.path(), file_name, 4) {
                        return Some(p);
                    }
                }
            }
        }

        None
    }

    fn recursive_find_file(dir: &Path, target_name: &str, max_depth: usize) -> Result<Option<PathBuf>, std::io::Error> {
        if max_depth == 0 || !dir.is_dir() {
            return Ok(None);
        }
        let entries = std::fs::read_dir(dir)?;
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_file()
                && path.file_name().map(|name| name.to_string_lossy().eq_ignore_ascii_case(target_name)).unwrap_or(false)
            {
                return Ok(Some(path));
            } else if path.is_dir()
                && let Ok(Some(found)) = Self::recursive_find_file(&path, target_name, max_depth - 1)
            {
                return Ok(Some(found));
            }
        }
        Ok(None)
    }

    fn find_cactus_dll(&self) -> Option<PathBuf> {
        if let Ok(env_path) = std::env::var("CACTUS_LIB_PATH") {
            let p = PathBuf::from(env_path.trim());
            if p.is_file() {
                return Some(p);
            }
        }

        Self::find_file_in_candidates(
            &self.config.mirage_dll_path,
            "libcactus.dll",
            &["models/mirage", "src-tauri/models/mirage", "models", "plugins/mirage", "plugins", "bin", "../../models/mirage"],
        )
    }

    fn find_mirage_weights(&self) -> Option<PathBuf> {
        if let Ok(env_path) = std::env::var("CACTUS_MIRAGE_WEIGHTS") {
            let p = PathBuf::from(env_path.trim());
            if p.is_file() {
                return Some(p);
            }
        }

        Self::find_file_in_candidates(
            &self.config.mirage_model_path,
            "mirage.cact",
            &["models/mirage", "src-tauri/models/mirage", "models", "plugins/mirage", "plugins", "../../models/mirage"],
        )
    }

    fn ensure_engine_loaded(&self) -> Result<(), String> {
        let mut lock = get_engine_mutex().lock().map_err(|e| e.to_string())?;

        let dll_path = self.find_cactus_dll().ok_or_else(|| {
            "Nie znaleziono biblioteki 'libcactus.dll'. Umieść plik w folderze 'models/mirage/' lub 'plugins/'.".to_string()
        })?;

        let weights_path = self.find_mirage_weights().ok_or_else(|| {
            "Nie znaleziono wag modelu 'mirage.cact' (22 MB). Umieść plik w folderze 'models/mirage/' lub 'plugins/'.".to_string()
        })?;

        // Jeśli silnik już istnieje i ma załadowane te same wagi
        if lock.as_mut().and_then(|e| e.loaded_weights_path.as_ref()) == Some(&weights_path) {
            return Ok(());
        }

        // Ładujemy libcactus.dll
        unsafe {
            let lib = libloading::Library::new(&dll_path)
                .map_err(|e| format!("Błąd ładowania {}: {}", dll_path.display(), e))?;

            let fn_load: CactusLoadFn = *lib
                .get(b"cactus_load\0")
                .map_err(|e| format!("Brak symbolu cactus_load w {}: {}", dll_path.display(), e))?;
            let fn_models: CactusModelsFn = *lib
                .get(b"cactus_models\0")
                .map_err(|e| format!("Brak symbolu cactus_models w {}: {}", dll_path.display(), e))?;
            let fn_last_error: CactusLastErrorFn = *lib
                .get(b"cactus_last_error\0")
                .map_err(|e| format!("Brak symbolu cactus_last_error w {}: {}", dll_path.display(), e))?;
            let fn_describe: CactusDescribeFn = *lib
                .get(b"cactus_describe\0")
                .map_err(|e| format!("Brak symbolu cactus_describe w {}: {}", dll_path.display(), e))?;
            let fn_set_threads: Option<CactusSetThreadsFn> = lib.get(b"cactus_set_threads\0").ok().map(|s| *s);

            if let Some(set_threads) = fn_set_threads {
                set_threads(0); // 0 = auto-detect wątków CPU
            }

            // Wczytanie wag do pamięci
            let weights_bytes = std::fs::read(&weights_path)
                .map_err(|e| format!("Błąd odczytu wag {}: {}", weights_path.display(), e))?;

            let load_res = fn_load(weights_bytes.as_ptr() as *const c_char, weights_bytes.len() as u64);
            if load_res < 0 {
                let err_ptr = fn_last_error();
                let err_msg = if !err_ptr.is_null() {
                    CStr::from_ptr(err_ptr).to_string_lossy().to_string()
                } else {
                    format!("Kod błędu {}", load_res)
                };
                return Err(format!("Nie udało się załadować wag Mirage: {}", err_msg));
            }

            let models_mask = fn_models();
            if (models_mask & 4) == 0 {
                return Err("Załadowane archiwum wag nie jest modelem wizyjnym Mirage (bit 4 nieustawiony)".to_string());
            }

            *lock = Some(CactusEngine {
                _lib: lib,
                _fn_load: fn_load,
                _fn_models: fn_models,
                fn_last_error,
                fn_describe,
                _fn_set_threads: fn_set_threads,
                loaded_weights_path: Some(weights_path),
            });
        }

        Ok(())
    }
}

// Struktury pomocnicze do parsowania wyjścia z Mirage JSON
#[derive(Deserialize, Debug, Default)]
#[allow(dead_code)]
struct MirageTextItem {
    #[serde(default)]
    string: Option<String>,
    #[serde(default)]
    text: Option<String>,
    #[serde(default)]
    bbox: Option<Vec<f32>>,
    #[serde(default)]
    boxes: Option<Vec<f32>>,
    #[serde(default)]
    score: Option<f32>,
}

#[derive(Deserialize, Debug, Default)]
#[allow(dead_code)]
struct MirageObjectItem {
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    bbox: Option<Vec<f32>>,
    #[serde(default)]
    score: Option<f32>,
}

#[derive(Deserialize, Debug, Default)]
struct MirageResponse {
    #[serde(default)]
    text: Vec<MirageTextItem>,
    #[serde(default)]
    objects: Vec<MirageObjectItem>,
}

// Struktura OcrStructuredResult dla Visiglot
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

impl OcrEngine for MirageOcrPlugin {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        if !config_json.is_empty()
            && let Ok(cfg) = serde_json::from_str::<MirageConfig>(config_json.as_str())
        {
            self.config = cfg;
        }
        ROk(())
    }

    fn recognize(&self, rgba_ptr: RSlice<'_, u8>, width: u32, height: u32) -> RResult<RString, RBoxError> {
        if rgba_ptr.is_empty() || width == 0 || height == 0 {
            return ROk(RString::from(""));
        }

        if let Err(e) = self.ensure_engine_loaded() {
            return RResult::RErr(RBoxError::new(std::io::Error::new(std::io::ErrorKind::NotFound, e)));
        }

        // Konwersja bufora RGBA na upakowane RGB8 z kompozycją na białym tle
        let slice = rgba_ptr.as_slice();
        let pixel_count = (width * height) as usize;
        let mut rgb = Vec::with_capacity(pixel_count * 3);

        for chunk in slice.chunks_exact(4) {
            let r = chunk[0];
            let g = chunk[1];
            let b = chunk[2];
            let a = chunk[3];
            if a == 255 {
                rgb.push(r);
                rgb.push(g);
                rgb.push(b);
            } else {
                let alpha = a as u32;
                let inv_alpha = 255 - alpha;
                rgb.push(((r as u32 * alpha + 255 * inv_alpha) / 255) as u8);
                rgb.push(((g as u32 * alpha + 255 * inv_alpha) / 255) as u8);
                rgb.push(((b as u32 * alpha + 255 * inv_alpha) / 255) as u8);
            }
        }

        let options_json = CString::new("{}").unwrap();
        let lang_c = if !self.config.language.trim().is_empty() {
            CString::new(self.config.language.trim()).ok()
        } else {
            None
        };

        // Bufor na odpowiedź JSON z Mirage (4 MB)
        let mut out_buffer = vec![0u8; 4 * 1024 * 1024];

        let json_result_str = {
            let lock = match get_engine_mutex().lock() {
                Ok(l) => l,
                Err(e) => {
                    return RResult::RErr(RBoxError::new(std::io::Error::other(e.to_string())));
                }
            };
            let engine = match lock.as_ref() {
                Some(e) => e,
                None => {
                    return RResult::RErr(RBoxError::new(std::io::Error::other(
                        "Silnik Cactus nie jest zainicjalizowany",
                    )));
                }
            };

            let code = unsafe {
                (engine.fn_describe)(
                    rgb.as_ptr() as *const c_char,
                    width as c_int,
                    height as c_int,
                    options_json.as_ptr(),
                    lang_c.as_ref().map(|c| c.as_ptr()).unwrap_or(std::ptr::null()),
                    std::ptr::null(),
                    out_buffer.as_mut_ptr() as *mut c_char,
                    out_buffer.len() as c_int,
                )
            };

            if code < 0 {
                let err_ptr = unsafe { (engine.fn_last_error)() };
                let err_msg = if !err_ptr.is_null() {
                    unsafe { CStr::from_ptr(err_ptr).to_string_lossy().to_string() }
                } else {
                    format!("Błąd cactus_describe kod: {}", code)
                };
                return RResult::RErr(RBoxError::new(std::io::Error::other(err_msg)));
            }

            unsafe {
                let cstr = CStr::from_ptr(out_buffer.as_ptr() as *const c_char);
                cstr.to_string_lossy().to_string()
            }
        };

        // Parsowanie wyjściowego JSON-a z Mirage
        let mirage_resp: MirageResponse = match serde_json::from_str(&json_result_str) {
            Ok(parsed) => parsed,
            Err(_) => {
                // Jeśli z jakiegoś powodu to nie był JSON, zwróć czysty string
                return ROk(RString::from(json_result_str));
            }
        };

        let mut words_collected = Vec::new();

        for item in mirage_resp.text {
            let text_val = item.string.or(item.text).unwrap_or_default().trim().to_string();
            if text_val.is_empty() {
                continue;
            }

            let box_coords = item.bbox.or(item.boxes);
            let (x, y, w, h) = if let Some(b) = box_coords {
                if b.len() >= 4 {
                    // Koordynaty Mirage są znormalizowane do 1000x1000: [xmin, ymin, xmax, ymax]
                    let xmin = b[0];
                    let ymin = b[1];
                    let xmax = b[2];
                    let ymax = b[3];

                    let px_x = (xmin / 1000.0 * width as f32).max(0.0).round() as i32;
                    let px_y = (ymin / 1000.0 * height as f32).max(0.0).round() as i32;
                    let px_w = ((xmax - xmin).max(1.0) / 1000.0 * width as f32).round() as u32;
                    let px_h = ((ymax - ymin).max(1.0) / 1000.0 * height as f32).round() as u32;
                    (px_x, px_y, px_w, px_h)
                } else {
                    (0, 0, width, height)
                }
            } else {
                (0, 0, width, height)
            };

            words_collected.push(DetectedWord {
                text: text_val,
                x,
                y,
                width: w,
                height: h,
            });
        }

        // Jeśli tablica 'text' była pusta, ale są obiekty zawierające np. nazwę tekstu
        if words_collected.is_empty() {
            for obj in mirage_resp.objects {
                if let Some(name) = obj.name {
                    let lower = name.to_lowercase();
                    if lower.contains("text") || lower.contains("label") || lower.contains("caption") {
                        let (x, y, w, h) = if let Some(b) = obj.bbox {
                            if b.len() >= 4 {
                                let px_x = (b[0] / 1000.0 * width as f32).max(0.0).round() as i32;
                                let px_y = (b[1] / 1000.0 * height as f32).max(0.0).round() as i32;
                                let px_w = ((b[2] - b[0]).max(1.0) / 1000.0 * width as f32).round() as u32;
                                let px_h = ((b[3] - b[1]).max(1.0) / 1000.0 * height as f32).round() as u32;
                                (px_x, px_y, px_w, px_h)
                            } else {
                                (0, 0, width, height)
                            }
                        } else {
                            (0, 0, width, height)
                        };
                        words_collected.push(DetectedWord {
                            text: name,
                            x,
                            y,
                            width: w,
                            height: h,
                        });
                    }
                }
            }
        }

        if words_collected.is_empty() {
            return ROk(RString::from(""));
        }

        // Grupowanie słów w linie wg współrzędnej pionowej Y
        words_collected.sort_by(|a, b| {
            let y_diff = (a.y - b.y).abs();
            if y_diff < 12 {
                a.x.cmp(&b.x)
            } else {
                a.y.cmp(&b.y)
            }
        });

        let mut lines: Vec<DetectedLine> = Vec::new();
        for word in words_collected {
            let placed = lines.iter_mut().find(|line| {
                let y_diff = (line.y - word.y).abs();
                y_diff < 16
            });

            if let Some(line) = placed {
                line.text.push(' ');
                line.text.push_str(&word.text);
                line.x = line.x.min(word.x);
                line.y = line.y.min(word.y);
                let right = (line.x + line.width as i32).max(word.x + word.width as i32);
                line.width = (right - line.x).max(1) as u32;
                let bottom = (line.y + line.height as i32).max(word.y + word.height as i32);
                line.height = (bottom - line.y).max(1) as u32;
                line.words.push(word);
            } else {
                lines.push(DetectedLine {
                    text: word.text.clone(),
                    x: word.x,
                    y: word.y,
                    width: word.width,
                    height: word.height,
                    words: vec![word],
                });
            }
        }

        let full_text = lines.iter().map(|l| l.text.as_str()).collect::<Vec<_>>().join("\n");

        let structured = OcrStructuredResult {
            text: full_text,
            lines,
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
    RStr::from("Mirage OCR")
}

#[sabi_extern_fn]
pub fn create_ocr() -> ROption<OcrEngineBox> {
    RSome(OcrEngine_TO::from_value(MirageOcrPlugin::new(), TD_Opaque))
}

#[sabi_extern_fn]
pub fn create_translator() -> ROption<TranslatorEngineBox> {
    RNone
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_mirage_plugin_init() {
        let mut plugin = MirageOcrPlugin::new();
        let res = plugin.init(RStr::from(r#"{"language": "en"}"#));
        assert!(matches!(res, ROk(())));
    }

    #[test]
    fn test_mirage_find_files() {
        let plugin = MirageOcrPlugin::new();
        let dll = plugin.find_cactus_dll();
        assert!(dll.is_some(), "libcactus.dll should be located");
        let weights = plugin.find_mirage_weights();
        assert!(weights.is_some(), "mirage.cact should be located");
    }

    #[test]
    fn test_mirage_recognize_raw_rgba() {
        let plugin = MirageOcrPlugin::new();
        let mut buf = vec![255u8; 100 * 50 * 4];
        // Draw a simple dark rectangle
        for y in 10..40 {
            for x in 10..90 {
                let idx = (y * 100 + x) * 4;
                buf[idx] = 0;
                buf[idx + 1] = 0;
                buf[idx + 2] = 0;
                buf[idx + 3] = 255;
            }
        }
        let res = plugin.recognize(RSlice::from_slice(&buf), 100, 50);
        assert!(matches!(res, ROk(_)));
    }
}
