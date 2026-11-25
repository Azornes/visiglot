use crate::plugins::auto_build::auto_compile_plugins;
use abi_stable::std_types::ROption;
use ocr_translator_sdk::{OcrEngineBox, PluginModule_Ref, SpeechEngineBox, TextHookEngineBox, TranslatorEngineBox, TtsEngineBox};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock, RwLock};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NativePluginInfo {
    pub id: String,
    pub name: String,
    pub file_name: String,
    pub path: String,
    pub has_ocr: bool,
    pub has_translator: bool,
    pub has_speech: bool,
    #[serde(default)]
    pub has_text_hook: bool,
    #[serde(default)]
    pub has_tts: bool,
}

#[derive(Clone)]
pub struct LoadedPlugin {
    pub info: NativePluginInfo,
    pub module_ref: PluginModule_Ref,
}

pub struct NativePluginManager {
    plugins: RwLock<HashMap<String, LoadedPlugin>>,
}

static MANAGER: OnceLock<Arc<NativePluginManager>> = OnceLock::new();

pub fn get_native_plugin_manager() -> &'static Arc<NativePluginManager> {
    MANAGER.get_or_init(|| {
        let mgr = Arc::new(NativePluginManager {
            plugins: RwLock::new(HashMap::new()),
        });
        mgr.reload();
        mgr
    })
}

impl NativePluginManager {
    /// Zwraca listę potencjalnych folderów, z których skanowane są pliki .dll
    pub fn get_plugin_directories() -> Vec<PathBuf> {
        let mut dirs = vec![
            PathBuf::from("plugins"),
            PathBuf::from("../plugins"),
            PathBuf::from("target/debug"),
            PathBuf::from("../target/debug"),
        ];

        // 3. Folder obok pliku wykonywalnego .exe
        if let Ok(exe_path) = std::env::current_exe() {
            if let Some(parent) = exe_path.parent() {
                let p = parent.join("plugins");
                if !dirs.contains(&p) {
                    dirs.push(p);
                }
            }
        }

        // 4. Folder w AppData użytkownika (%LOCALAPPDATA%/visiglot/plugins)
        if let Some(local_data) = dirs::data_local_dir() {
            let app_plugins = local_data.join("visiglot").join("plugins");
            if !dirs.contains(&app_plugins) {
                dirs.push(app_plugins);
            }
            let legacy_plugins = local_data.join("ocr-subtitle-translator").join("plugins");
            if legacy_plugins.exists() && !dirs.contains(&legacy_plugins) {
                dirs.push(legacy_plugins);
            }
        }

        dirs
    }

    /// Zwraca główny folder wtyczek do instalacji i przeglądania (np. `plugins/` lub `%LOCALAPPDATA%/visiglot/plugins`)
    pub fn get_primary_plugin_dir() -> PathBuf {
        if PathBuf::from("plugins").exists() {
            PathBuf::from("plugins")
        } else if PathBuf::from("../plugins").exists() {
            PathBuf::from("../plugins")
        } else {
            let base = dirs::data_local_dir().unwrap_or_else(|| PathBuf::from("."));
            base.join("visiglot").join("plugins")
        }
    }

    /// Skanuje foldery i ładuje wszystkie wykryte kompatybilne wtyczki .dll
    pub fn reload(&self) -> Vec<NativePluginInfo> {
        // 1. Automatyczna kompilacja źródeł (Auto-Build Loader) jeśli kompilator jest dostępny
        let search_bases = [PathBuf::from("."), PathBuf::from("..")];
        for base in &search_bases {
            let src_dir = base.join("plugins_src");
            let bin_dir = base.join("plugins");
            let cache_dir = base.join("plugins_cache");
            let crates_plugins = base.join("crates").join("plugins");

            if src_dir.exists() {
                auto_compile_plugins(&src_dir, &bin_dir, &cache_dir);
            }
            if crates_plugins.exists() {
                auto_compile_plugins(&crates_plugins, &bin_dir, &cache_dir);
            }
        }

        if let Some(local_data) = dirs::data_local_dir() {
            let app_src = local_data.join("visiglot").join("plugins_src");
            let app_bin = local_data.join("visiglot").join("plugins");
            let app_cache = local_data.join("visiglot").join("plugins_cache");
            if app_src.exists() {
                auto_compile_plugins(&app_src, &app_bin, &app_cache);
            }
            let legacy_src = local_data.join("ocr-subtitle-translator").join("plugins_src");
            let legacy_bin = local_data.join("ocr-subtitle-translator").join("plugins");
            let legacy_cache = local_data.join("ocr-subtitle-translator").join("plugins_cache");
            if legacy_src.exists() {
                auto_compile_plugins(&legacy_src, &legacy_bin, &legacy_cache);
            }
        }

        let mut loaded: HashMap<String, LoadedPlugin> = HashMap::new();
        let search_dirs = Self::get_plugin_directories();

        for dir in search_dirs {
            if !dir.exists() {
                // Jeśli to domyślny folder "plugins", upewnijmy się, że istnieje
                if dir == Path::new("plugins") {
                    let _ = fs::create_dir_all(&dir);
                }
                continue;
            }

            let entries = match fs::read_dir(&dir) {
                Ok(e) => e,
                Err(_) => continue,
            };

            for entry in entries.flatten() {
                let path = entry.path();
                if path.extension().and_then(|s| s.to_str()).map(|s| s.eq_ignore_ascii_case("dll")).unwrap_or(false) {
                    let file_name = path.file_name().unwrap_or_default().to_string_lossy().to_string();
                    if file_name.eq_ignore_ascii_case("app_lib.dll") {
                        continue;
                    }
                    let id = path.file_stem().unwrap_or_default().to_string_lossy().to_string();

                    // Bezpieczna weryfikacja i załadowanie modułu RootModule z abi_stable (wielu niezależnych wtyczek)
                    match abi_stable::library::lib_header_from_path(&path)
                        .and_then(|h| h.init_root_module::<PluginModule_Ref>())
                    {
                        Ok(module_ref) => {
                            let name = (module_ref.plugin_name())().to_string();
                            let has_ocr = (module_ref.create_ocr())().is_some();
                            let has_translator = (module_ref.create_translator())().is_some();
                            let has_speech = module_ref
                                .create_speech()
                                .map(|f| f().is_some())
                                .unwrap_or(false);
                            let has_text_hook = module_ref
                                .create_text_hook()
                                .map(|f| f().is_some())
                                .unwrap_or(false);
                            let has_tts = module_ref
                                .create_tts()
                                .map(|f| f().is_some())
                                .unwrap_or(false);

                            // Sprawdź, czy wtyczka o identycznej nazwie lub ID nie została już załadowana z katalogu o wyższym priorytecie
                            if let Some((existing_id, existing_plugin)) = loaded.iter().find(|(k, p)| *k == &id || p.info.name.eq_ignore_ascii_case(&name)) {
                                log::warn!(
                                    "Pominięto duplikat wtyczki natywnej '{}' [{}] z pliku {} (wtyczka jest już załadowana jako [{}] z {})",
                                    name, id, path.display(), existing_id, existing_plugin.info.path
                                );
                                continue;
                            }

                            log::info!(
                                "Załadowano wtyczkę natywną [{}]: {} (OCR: {}, Tłumacz: {}, Głos/STT: {}, Hook: {}) z {}",
                                id, name, has_ocr, has_translator, has_speech, has_text_hook, path.display()
                            );

                            let info = NativePluginInfo {
                                id: id.clone(),
                                name,
                                file_name,
                                path: path.to_string_lossy().to_string(),
                                has_ocr,
                                has_translator,
                                has_speech,
                                has_text_hook,
                                has_tts,
                            };

                            loaded.insert(id, LoadedPlugin {
                                info,
                                module_ref,
                            });
                        }
                        Err(err) => {
                            log::warn!("Pominięto plik .dll {} (nie jest wtyczką ocr_translator lub niekompatybilne ABI): {:?}", path.display(), err);
                        }
                    }
                }
            }
        }

        let mut lock = self.plugins.write().unwrap();
        *lock = loaded;

        let mut list: Vec<NativePluginInfo> = lock.values().map(|p| p.info.clone()).collect();
        list.sort_by_key(|a| a.name.to_lowercase());
        list
    }

    /// Zwraca listę informacji o załadowanych wtyczkach posortowaną alfabetycznie
    pub fn list_plugins(&self) -> Vec<NativePluginInfo> {
        let lock = self.plugins.read().unwrap();
        let mut list: Vec<NativePluginInfo> = lock.values().map(|p| p.info.clone()).collect();
        list.sort_by_key(|a| a.name.to_lowercase());
        list
    }

    /// Tworzy nową instancję silnika tłumacza z danej wtyczki
    pub fn create_translator(&self, plugin_id: &str) -> Option<TranslatorEngineBox> {
        let lock = self.plugins.read().unwrap();
        let plugin = lock.get(plugin_id)?;
        match (plugin.module_ref.create_translator())() {
            ROption::RSome(engine) => Some(engine),
            ROption::RNone => None,
        }
    }

    /// Tworzy nową instancję silnika OCR z danej wtyczki
    pub fn create_ocr(&self, plugin_id: &str) -> Option<OcrEngineBox> {
        let lock = self.plugins.read().unwrap();
        let plugin = lock.get(plugin_id)?;
        match (plugin.module_ref.create_ocr())() {
            ROption::RSome(engine) => Some(engine),
            ROption::RNone => None,
        }
    }

    /// Sprawdza, czy wtyczka o danym ID istnieje i wspiera tłumaczenia
    pub fn has_translator(&self, plugin_id: &str) -> bool {
        let lock = self.plugins.read().unwrap();
        lock.get(plugin_id).map(|p| p.info.has_translator).unwrap_or(false)
    }

    /// Sprawdza, czy wtyczka o danym ID istnieje i wspiera OCR
    pub fn has_ocr(&self, plugin_id: &str) -> bool {
        let lock = self.plugins.read().unwrap();
        lock.get(plugin_id).map(|p| p.info.has_ocr).unwrap_or(false)
    }

    /// Tworzy nową instancję silnika Speech-to-Text z danej wtyczki
    pub fn create_speech(&self, plugin_id: &str) -> Option<SpeechEngineBox> {
        let lock = self.plugins.read().unwrap();
        let plugin = lock.get(plugin_id)?;
        let create_fn = plugin.module_ref.create_speech()?;
        match create_fn() {
            ROption::RSome(engine) => Some(engine),
            ROption::RNone => None,
        }
    }

    /// Sprawdza, czy wtyczka o danym ID istnieje i wspiera transkrypcję mowy
    pub fn has_speech(&self, plugin_id: &str) -> bool {
        let lock = self.plugins.read().unwrap();
        lock.get(plugin_id).map(|p| p.info.has_speech).unwrap_or(false)
    }

    /// Tworzy nową instancję silnika Text Hookera z danej wtyczki
    pub fn create_text_hook(&self, plugin_id: &str) -> Option<TextHookEngineBox> {
        let lock = self.plugins.read().unwrap();
        let plugin = lock.get(plugin_id)?;
        let create_fn = plugin.module_ref.create_text_hook()?;
        match create_fn() {
            ROption::RSome(engine) => Some(engine),
            ROption::RNone => None,
        }
    }

    /// Tworzy nową instancję silnika syntezy mowy (TTS) z danej wtyczki
    pub fn create_tts(&self, plugin_id: &str) -> Option<TtsEngineBox> {
        let lock = self.plugins.read().unwrap();
        let plugin = lock.get(plugin_id)?;
        let create_fn = plugin.module_ref.create_tts()?;
        match create_fn() {
            ROption::RSome(engine) => Some(engine),
            ROption::RNone => None,
        }
    }

    /// Sprawdza, czy wtyczka o danym ID istnieje i wspiera syntezę mowy TTS
    pub fn has_tts(&self, plugin_id: &str) -> bool {
        let lock = self.plugins.read().unwrap();
        lock.get(plugin_id).map(|p| p.info.has_tts).unwrap_or(false)
    }

    /// Zwraca ID pierwszej dostępnej wtyczki z obsługą TTS
    pub fn find_first_tts(&self) -> Option<String> {
        let lock = self.plugins.read().unwrap();
        lock.values()
            .find(|p| p.info.has_tts)
            .map(|p| p.info.id.clone())
    }

    /// Sprawdza, czy wtyczka o danym ID istnieje i wspiera Text Hookera
    pub fn has_text_hook(&self, plugin_id: &str) -> bool {
        let lock = self.plugins.read().unwrap();
        lock.get(plugin_id).map(|p| p.info.has_text_hook).unwrap_or(false)
    }

    /// Zwraca ID pierwszej dostępnej wtyczki z obsługą Text Hookera
    pub fn find_first_text_hook(&self) -> Option<String> {
        let lock = self.plugins.read().unwrap();
        lock.values()
            .find(|p| p.info.has_text_hook)
            .map(|p| p.info.id.clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use abi_stable::std_types::{ROk, RStr};

    #[test]
    fn test_load_and_run_native_grok_plugin() {
        let mgr = get_native_plugin_manager();
        let plugins = mgr.reload();

        // Sprawdź, czy grok_translator_plugin.dll został wykryty w folderze plugins/
        let grok = plugins.iter().find(|p| p.id.contains("grok_translator"));
        assert!(grok.is_some(), "Grok translator plugin .dll should be detected in plugins/ folder");
        let grok_info = grok.unwrap();
        assert!(grok_info.has_translator);
        assert!(!grok_info.has_ocr);

        // Utwórz silnik tłumacza i przetestuj wywołanie FFI
        let mut translator = mgr.create_translator(&grok_info.id).expect("Should create translator instance");
        let init_res = translator.init(RStr::from(r#"{"prompt_prefix": "TEST"}"#));
        assert!(matches!(init_res, ROk(())));

        let trans_res = translator.translate(RStr::from("Hello world"), RStr::from("en"), RStr::from("pl"));
        let translated_text = trans_res.expect("Translation should succeed");
        assert!(translated_text.as_str().contains("[TEST] [Grok AI (en -> pl)]: Hello world"));
    }

    #[test]
    fn test_auto_build_single_rs_plugin() {
        let mgr = get_native_plugin_manager();
        let plugins = mgr.reload();

        let echo = plugins.iter().find(|p| p.id.contains("echo_translator"));
        assert!(echo.is_some(), "Single file plugin echo_translator should be auto-compiled and loaded");
        let echo_info = echo.unwrap();

        let mut translator = mgr.create_translator(&echo_info.id).expect("Should create echo translator");
        let _ = translator.init(RStr::from("{}"));
        let res = translator.translate(RStr::from("Auto-Build Rocks"), RStr::from("en"), RStr::from("pl"));
        let text = res.expect("Echo translation should succeed");
        assert!(text.as_str().contains("[Echo (en -> pl)]: Auto-Build Rocks"));
    }

    #[test]
    fn test_all_migrated_translation_plugins() {
        let mgr = get_native_plugin_manager();
        let plugins = mgr.reload();

        let expected_translators = [
            "google_free_translator",
            "deepl_translator",
            "custom_llm_translator",
            "grok_translator",
        ];

        for id in expected_translators {
            let found = plugins.iter().find(|p| p.id == id);
            assert!(found.is_some(), "Wtyczka tłumacza '{}' powinna być załadowana w plugins/", id);
            let info = found.unwrap();
            assert!(info.has_translator, "Wtyczka '{}' musi zgłaszać wsparcie tłumacza", id);

            let mut trans = mgr.create_translator(id).expect("Utworzenie instancji tłumacza");
            let init_res = trans.init(RStr::from("{}"));
            assert!(matches!(init_res, ROk(())));
        }
    }

    #[test]
    fn test_all_migrated_ocr_plugins() {
        let mgr = get_native_plugin_manager();
        let plugins = mgr.reload();

        let expected_ocr = [
            "windows_ocr",
            "one_ocr",
            "tesseract_ocr",
            "rapid_ocr",
            "pp_ocrv6",
            "baidu_ocr",
            "capture2text_ocr",
            "google_vision_ocr",
            "mirage_ocr",
        ];

        for id in expected_ocr {
            let found = plugins.iter().find(|p| p.id == id);
            assert!(found.is_some(), "Wtyczka OCR '{}' powinna być załadowana w plugins/", id);
            let info = found.unwrap();
            assert!(info.has_ocr, "Wtyczka '{}' musi zgłaszać wsparcie OCR", id);

            let mut ocr = mgr.create_ocr(id).expect("Utworzenie instancji OCR");
            let init_res = ocr.init(RStr::from("{}"));
            assert!(matches!(init_res, ROk(())));
        }
    }

    #[test]
    fn test_all_migrated_speech_plugins() {
        let mgr = get_native_plugin_manager();
        let plugins = mgr.reload();

        let expected_speech = [
            "groq_whisper",
            "openai_whisper",
            "custom_whisper",
        ];

        for id in expected_speech {
            let found = plugins.iter().find(|p| p.id == id);
            assert!(found.is_some(), "Wtyczka Speech-to-Text '{}' powinna być załadowana w plugins/", id);
            let info = found.unwrap();
            assert!(info.has_speech, "Wtyczka '{}' musi zgłaszać wsparcie mowy / STT", id);

            let mut speech = mgr.create_speech(id).expect("Utworzenie instancji speech");
            let init_res = speech.init(RStr::from("{}"));
            assert!(matches!(init_res, ROk(())));
        }
    }

    #[test]
    fn test_all_migrated_tts_plugins() {
        let mgr = get_native_plugin_manager();
        let plugins = mgr.reload();

        let expected_tts = [
            "piper_tts",
            "pocket_tts",
            "openai_tts",
            "custom_http_tts",
        ];

        for id in expected_tts {
            let found = plugins.iter().find(|p| p.id == id);
            assert!(found.is_some(), "Wtyczka TTS '{}' powinna być załadowana w plugins/", id);
            let info = found.unwrap();
            assert!(info.has_tts, "Wtyczka '{}' musi zgłaszać wsparcie syntezy mowy / TTS", id);

            let mut tts = mgr.create_tts(id).expect("Utworzenie instancji TTS");
            let init_res = tts.init(RStr::from("{}"));
            assert!(matches!(init_res, ROk(())));
        }
    }

    #[test]
    fn test_text_hooker_plugin() {
        let mgr = get_native_plugin_manager();
        let plugins = mgr.reload();

        let hooker = plugins.iter().find(|p| p.id.contains("text_hooker"));
        assert!(hooker.is_some(), "Wtyczka text_hooker powinna być załadowana w plugins/");
        let info = hooker.unwrap();
        assert!(info.has_text_hook, "Wtyczka text_hooker musi zgłaszać wsparcie text_hook");

        let mut hook = mgr.create_text_hook(&info.id).expect("Utworzenie instancji text_hook");
        let init_res = hook.init(RStr::from("{}"));
        assert!(matches!(init_res, ROk(())));

        let procs = hook.list_processes();
        assert!(matches!(procs, abi_stable::std_types::RResult::ROk(_)), "Pobranie listy procesów powinno się powieść");
    }

    #[test]
    fn test_get_primary_plugin_dir() {
        let dir = NativePluginManager::get_primary_plugin_dir();
        assert!(
            dir.ends_with("plugins"),
            "Główny folder wtyczek powinien kończyć się na 'plugins', otrzymano: {:?}",
            dir
        );
    }
}

