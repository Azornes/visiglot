use abi_stable::{
    export_root_module,
    prefix_type::PrefixTypeTrait,
    sabi_extern_fn,
    sabi_trait::TD_Opaque,
    std_types::{RBoxError, ROk, ROption, RResult, RSlice, RStr, RString},
};
use ocr_translator_sdk::*;
use serde::{Deserialize, Serialize};
use std::ffi::{c_char, c_int, CStr, CString};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

// Sygnatury C-ABI Cactus Engine dla Speech-to-Text (Whistle)
type CactusLoadFn = unsafe extern "C" fn(data: *const c_char, size: u64) -> c_int;
type CactusModelsFn = unsafe extern "C" fn() -> c_int;
type CactusLastErrorFn = unsafe extern "C" fn() -> *const c_char;
type CactusTranscribeFn = unsafe extern "C" fn(
    audio_data: *const c_char,
    audio_len: u64,
    language: *const c_char,
    options_json: *const c_char,
    keywords: *const c_char,
    out_buffer: *mut c_char,
    out_buffer_len: c_int,
) -> c_int;
type CactusSetThreadsFn = unsafe extern "C" fn(threads: c_int);

struct CactusWhistleEngine {
    _lib: libloading::Library,
    _fn_load: CactusLoadFn,
    _fn_models: CactusModelsFn,
    fn_last_error: CactusLastErrorFn,
    fn_transcribe: CactusTranscribeFn,
    _fn_set_threads: Option<CactusSetThreadsFn>,
    loaded_weights_path: Option<PathBuf>,
}

unsafe impl Send for CactusWhistleEngine {}
unsafe impl Sync for CactusWhistleEngine {}

static ENGINE_HOLDER: OnceLock<Mutex<Option<CactusWhistleEngine>>> = OnceLock::new();

fn get_engine_mutex() -> &'static Mutex<Option<CactusWhistleEngine>> {
    ENGINE_HOLDER.get_or_init(|| Mutex::new(None))
}

#[derive(Default, Deserialize, Clone)]
struct WhistleConfig {
    #[serde(default)]
    language: String,
    #[serde(default, alias = "whistle_dll_path", alias = "dll_path")]
    cactus_dll_path: String,
    #[serde(default, alias = "model_path", alias = "whistle_model_path", alias = "models_dir", alias = "model_dir")]
    whistle_model_path: String,
    #[allow(dead_code)]
    #[serde(default, alias = "whistle_device", alias = "execution_device")]
    device: String,
    #[serde(default)]
    return_timestamps: bool,
    #[serde(default)]
    keywords: String,
}

#[derive(Debug, Serialize, Deserialize)]
struct WhistleWordTimestamp {
    pub word: String,
    pub start_ms: u64,
    pub end_ms: u64,
    pub confidence: Option<f32>,
}

#[derive(Debug, Serialize, Deserialize)]
struct WhistleOutput {
    pub text: String,
    #[serde(default)]
    pub language: Option<String>,
    #[serde(default)]
    pub words: Vec<WhistleWordTimestamp>,
}

/// Normalizuje kod języka do obsługiwanych przez Whistle (Cactus Compute): pl, en, de, fr, es, it, nl.
/// Cactus wymaga jawnego 2-literowego kodu ISO i nie obsługuje 'auto'.
/// Jeśli podano 'auto', pusty ciąg lub nieobsługiwany język, używa języka z konfiguracji lub domyślnego "pl".
pub fn normalize_whistle_lang(lang: &str, fallback_config_lang: &str) -> &'static str {
    let clean = lang.trim().to_lowercase();
    let candidate = if clean.is_empty() || clean == "auto" {
        let cfg_clean = fallback_config_lang.trim().to_lowercase();
        if cfg_clean.is_empty() || cfg_clean == "auto" {
            "pl"
        } else {
            fallback_config_lang.trim()
        }
    } else {
        clean.as_str()
    };

    let prefix = candidate.split(&['-', '_'][..]).next().unwrap_or("").trim().to_lowercase();
    match prefix.as_str() {
        "pl" | "pol" | "polish" => "pl",
        "en" | "eng" | "english" => "en",
        "de" | "ger" | "german" => "de",
        "fr" | "fre" | "fra" | "french" => "fr",
        "es" | "spa" | "spanish" => "es",
        "it" | "ita" | "italian" => "it",
        "nl" | "nld" | "dutch" => "nl",
        _ => "pl",
    }
}

pub struct WhistleSttPlugin {
    config: WhistleConfig,
}

impl Default for WhistleSttPlugin {
    fn default() -> Self {
        Self::new()
    }
}

impl WhistleSttPlugin {
    pub fn new() -> Self {
        Self {
            config: WhistleConfig::default(),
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

        // 3. Sprawdź AppData użytkownika (%LOCALAPPDATA%/visiglot/models/whistle/...)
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
            &self.config.cactus_dll_path,
            "libcactus.dll",
            &[
                "models/whistle",
                "src-tauri/models/whistle",
                "models/mirage",
                "src-tauri/models/mirage",
                "models",
                "src-tauri/models",
                "plugins/whistle",
                "plugins",
                "bin",
                "../../models/whistle",
                "../../../models/whistle",
                "../../models/mirage",
                "../../../models/mirage",
            ],
        )
    }

    fn find_whistle_weights(&self) -> Option<PathBuf> {
        if let Ok(env_path) = std::env::var("CACTUS_WHISTLE_WEIGHTS") {
            let p = PathBuf::from(env_path.trim());
            if p.is_file() {
                return Some(p);
            }
        }

        // Szukamy whistle.cact (16.9 MB) lub whistle.safetensors
        if let Some(p) = Self::find_file_in_candidates(
            &self.config.whistle_model_path,
            "whistle.cact",
            &[
                "models/whistle",
                "src-tauri/models/whistle",
                "models",
                "src-tauri/models",
                "plugins/whistle",
                "plugins",
                "../../models/whistle",
                "../../../models/whistle",
            ],
        ) {
            return Some(p);
        }

        Self::find_file_in_candidates(
            &self.config.whistle_model_path,
            "whistle.safetensors",
            &[
                "models/whistle",
                "src-tauri/models/whistle",
                "models",
                "src-tauri/models",
                "plugins/whistle",
                "plugins",
                "../../models/whistle",
                "../../../models/whistle",
            ],
        )
    }

    fn ensure_engine_loaded(&self) -> Result<(), String> {
        let mut lock = get_engine_mutex().lock().map_err(|e| e.to_string())?;

        let dll_path = self.find_cactus_dll().ok_or_else(|| {
            "Nie znaleziono biblioteki 'libcactus.dll'. Umieść plik w folderze 'models/whistle/' lub 'plugins/'.".to_string()
        })?;

        let weights_path = self.find_whistle_weights().ok_or_else(|| {
            "Nie znaleziono wag modelu 'whistle.cact' (16.9 MB). Pobierz wagi z https://huggingface.co/Cactus-Compute/whistle i umieść w folderze 'models/whistle/'.".to_string()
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
            let fn_transcribe: CactusTranscribeFn = *lib
                .get(b"cactus_transcribe\0")
                .map_err(|e| format!("Brak symbolu cactus_transcribe w {}: {}", dll_path.display(), e))?;
            let fn_set_threads: Option<CactusSetThreadsFn> = lib.get(b"cactus_set_threads\0").ok().map(|s| *s);

            if let Some(set_threads) = fn_set_threads {
                set_threads(0); // 0 = auto-detect wątków CPU
            }

            // Wczytanie wag Whistle do pamięci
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
                return Err(format!("Nie udało się załadować wag Whistle STT: {}", err_msg));
            }

            let models_mask = fn_models();
            // Bit 1 = ASR / STT model
            if (models_mask & 1) == 0 && (models_mask & 2) == 0 && models_mask == 0 {
                return Err("Załadowane archiwum wag nie jest kompatybilnym modelem ASR Whistle".to_string());
            }

            *lock = Some(CactusWhistleEngine {
                _lib: lib,
                _fn_load: fn_load,
                _fn_models: fn_models,
                fn_last_error,
                fn_transcribe,
                _fn_set_threads: fn_set_threads,
                loaded_weights_path: Some(weights_path),
            });
        }

        Ok(())
    }
}

impl SpeechEngine for WhistleSttPlugin {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        if !config_json.is_empty() {
            if let Ok(cfg) = serde_json::from_str::<WhistleConfig>(config_json.as_str()) {
                self.config = cfg;
            }
        }
        ROk(())
    }

    fn transcribe(
        &self,
        audio_bytes: RSlice<'_, u8>,
        _format: RStr<'_>,
        lang: RStr<'_>,
    ) -> RResult<RString, RBoxError> {
        if audio_bytes.is_empty() {
            return RResult::RErr(RBoxError::new(std::io::Error::new(
                std::io::ErrorKind::InvalidInput,
                "Brak danych audio do transkrypcji (pusty bufor)",
            )));
        }

        if let Err(e) = self.ensure_engine_loaded() {
            return RResult::RErr(RBoxError::new(std::io::Error::new(
                std::io::ErrorKind::NotFound,
                format!("[Whistle STT] Inicjalizacja silnika lokalnego nie powiodła się: {}", e),
            )));
        }

        let lock = match get_engine_mutex().lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };

        let engine = match lock.as_ref() {
            Some(e) => e,
            None => {
                return RResult::RErr(RBoxError::new(std::io::Error::new(
                    std::io::ErrorKind::Other,
                    "[Whistle STT] Silnik nie został zainicjalizowany",
                )));
            }
        };

        // Przygotowanie języka transkrypcji (Whistle obsługuje: pl, en, de, fr, es, it, nl)
        let target_lang = normalize_whistle_lang(lang.as_str(), &self.config.language);

        let lang_c = CString::new(target_lang).unwrap_or_else(|_| CString::new("pl").unwrap());
        let keywords_c = CString::new(self.config.keywords.clone()).unwrap_or_else(|_| CString::new("").unwrap());

        // Opcje Whistle w formacie JSON
        let options_json = serde_json::json!({
            "return_timestamps": self.config.return_timestamps,
            "sample_rate": 16000,
            "temperature": 0.0
        })
        .to_string();
        let options_c = CString::new(options_json).unwrap_or_else(|_| CString::new("{}").unwrap());

        // Bufor wyjściowy dla transkrypcji (64 KB)
        let mut out_buffer: Vec<u8> = vec![0u8; 65536];

        let res = unsafe {
            (engine.fn_transcribe)(
                audio_bytes.as_ptr() as *const c_char,
                audio_bytes.len() as u64,
                lang_c.as_ptr(),
                options_c.as_ptr(),
                keywords_c.as_ptr(),
                out_buffer.as_mut_ptr() as *mut c_char,
                out_buffer.len() as c_int,
            )
        };

        if res < 0 {
            let err_ptr = unsafe { (engine.fn_last_error)() };
            let err_msg = if !err_ptr.is_null() {
                unsafe { CStr::from_ptr(err_ptr).to_string_lossy().to_string() }
            } else {
                format!("Kod błędu {}", res)
            };
            return RResult::RErr(RBoxError::new(std::io::Error::new(
                std::io::ErrorKind::Other,
                format!("[Whistle STT] Błąd transkrypcji: {}", err_msg),
            )));
        }

        // Odczyt z bufora CStr
        let c_str = unsafe { CStr::from_ptr(out_buffer.as_ptr() as *const c_char) };
        let json_or_text = c_str.to_string_lossy().to_string();

        // Jeśli Whistle zwrócił sformatowany obiekt JSON z polem 'text'
        if let Ok(parsed) = serde_json::from_str::<WhistleOutput>(&json_or_text) {
            return ROk(RString::from(parsed.text.trim()));
        }

        ROk(RString::from(json_or_text.trim()))
    }
}

// Eksport wtyczki C-ABI Visiglot
#[sabi_extern_fn]
pub fn plugin_name() -> RStr<'static> {
    RStr::from("whistle_stt")
}

#[sabi_extern_fn]
pub fn create_speech() -> ROption<SpeechEngineBox> {
    ROption::RSome(SpeechEngineBox::from_value(
        WhistleSttPlugin::new(),
        TD_Opaque,
    ))
}

#[export_root_module]
pub fn get_library() -> PluginModule_Ref {
    PluginModule {
        plugin_name,
        create_ocr: default_create_ocr,
        create_translator: default_create_translator,
        create_speech,
        create_text_hook: default_create_text_hook,
        create_tts: default_create_tts,
}
    .leak_into_prefix()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_normalize_whistle_lang() {
        assert_eq!(normalize_whistle_lang("auto", ""), "pl");
        assert_eq!(normalize_whistle_lang("auto", "auto"), "pl");
        assert_eq!(normalize_whistle_lang("auto", "en"), "en");
        assert_eq!(normalize_whistle_lang("auto", "de-DE"), "de");
        assert_eq!(normalize_whistle_lang("pl-PL", ""), "pl");
        assert_eq!(normalize_whistle_lang("en-US", ""), "en");
        assert_eq!(normalize_whistle_lang("de-DE", ""), "de");
        assert_eq!(normalize_whistle_lang("polish", ""), "pl");
        assert_eq!(normalize_whistle_lang("german", ""), "de");
        assert_eq!(normalize_whistle_lang("spanish", ""), "es");
        assert_eq!(normalize_whistle_lang("french", ""), "fr");
        assert_eq!(normalize_whistle_lang("italian", ""), "it");
        assert_eq!(normalize_whistle_lang("dutch", ""), "nl");
        assert_eq!(normalize_whistle_lang("", ""), "pl");
        assert_eq!(normalize_whistle_lang("unsupported", ""), "pl");
    }

    #[test]
    fn test_whistle_plugin_init() {
        let mut plugin = WhistleSttPlugin::new();
        let cfg = r#"{"language":"pl","return_timestamps":true}"#;
        assert!(plugin.init(RStr::from(cfg)).is_ok());
        assert_eq!(plugin.config.language, "pl");
        assert!(plugin.config.return_timestamps);
    }

    #[test]
    fn test_whistle_output_deserialization() {
        let json_data = r#"{
            "text": "Witaj świecie w Visiglot",
            "language": "pl",
            "words": [
                {"word": "Witaj", "start_ms": 0, "end_ms": 320, "confidence": 0.98},
                {"word": "świecie", "start_ms": 330, "end_ms": 710, "confidence": 0.95}
            ]
        }"#;
        let parsed: Result<WhistleOutput, _> = serde_json::from_str(json_data);
        assert!(parsed.is_ok());
        let res = parsed.unwrap();
        assert_eq!(res.text, "Witaj świecie w Visiglot");
        assert_eq!(res.words.len(), 2);
    }

    #[test]
    fn test_whistle_transcribe_if_present() {
        let plugin = WhistleSttPlugin::new();
        if plugin.find_cactus_dll().is_none() || plugin.find_whistle_weights().is_none() {
            eprintln!("Whistle DLL or weights not found, skipping live inference test");
            return;
        }

        // 16kHz mono 16-bit PCM (1 second of silence)
        let sample_rate = 16000u32;
        let num_samples = 16000;
        let mut wav_data = Vec::with_capacity(44 + num_samples * 2);
        wav_data.extend_from_slice(b"RIFF");
        let chunk_size = (36 + num_samples * 2) as u32;
        wav_data.extend_from_slice(&chunk_size.to_le_bytes());
        wav_data.extend_from_slice(b"WAVEfmt ");
        wav_data.extend_from_slice(&16u32.to_le_bytes()); // subchunk 1 size
        wav_data.extend_from_slice(&1u16.to_le_bytes());  // PCM
        wav_data.extend_from_slice(&1u16.to_le_bytes());  // mono
        wav_data.extend_from_slice(&sample_rate.to_le_bytes());
        wav_data.extend_from_slice(&(sample_rate * 2).to_le_bytes()); // byte rate
        wav_data.extend_from_slice(&2u16.to_le_bytes());  // block align
        wav_data.extend_from_slice(&16u16.to_le_bytes()); // bits per sample
        wav_data.extend_from_slice(b"data");
        wav_data.extend_from_slice(&(num_samples as u32 * 2).to_le_bytes());
        wav_data.resize(44 + num_samples * 2, 0);

        let res = plugin.transcribe(RSlice::from_slice(&wav_data), RStr::from("wav"), RStr::from("pl"));
        assert!(res.is_ok(), "Whistle transcribe failed: {:?}", res.err());
        let res_str = res.unwrap().to_string();
        eprintln!("Whistle transcribe response: {}", res_str);
    }
}
