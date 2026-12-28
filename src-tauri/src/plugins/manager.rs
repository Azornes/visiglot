use crate::plugins::auto_build::{
    auto_compile_plugins_with_callback, collect_pending_dll_names, is_cargo_available,
    is_plugin_library_path, is_windows_only_plugin, plugin_id_from_filename,
    should_skip_auto_build,
};
use abi_stable::std_types::ROption;
use ocr_translator_sdk::{
    OcrEngineBox, PluginModule_Ref, SpeechEngineBox, TextHookEngineBox, TranslatorEngineBox,
    TtsEngineBox,
};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock, PoisonError, RwLock};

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
    build_lock: Mutex<()>,
}

static MANAGER: OnceLock<Arc<NativePluginManager>> = OnceLock::new();

/// Zwraca menedżer wtyczek natywnych, ładując przy inicjalizacji gotowe `.dll` bez blokującej kompilacji `cargo`.
pub fn get_native_plugin_manager() -> &'static Arc<NativePluginManager> {
    MANAGER.get_or_init(|| {
        let mgr = Arc::new(NativePluginManager {
            plugins: RwLock::new(HashMap::new()),
            build_lock: Mutex::new(()),
        });
        mgr.load_initial_plugins();
        mgr
    })
}

impl NativePluginManager {
    /// Creates an empty manager instance without scanning default paths or running auto-build.
    pub fn new_empty() -> Self {
        Self {
            plugins: RwLock::new(HashMap::new()),
            build_lock: Mutex::new(()),
        }
    }

    /// Loads compatible native plugin libraries strictly from `dir` without running `auto_build`.
    pub fn load_plugins_from_dir(&self, dir: &Path) -> Vec<NativePluginInfo> {
        let mut loaded = self
            .plugins
            .read()
            .unwrap_or_else(PoisonError::into_inner)
            .clone();

        if let Ok(entries) = fs::read_dir(dir) {
            let mut paths: Vec<PathBuf> = entries
                .flatten()
                .map(|entry| entry.path())
                .filter(|path| is_plugin_library_path(path))
                .collect();
            paths.sort();
            for path in paths {
                Self::try_load_dll_into_map(&path, &mut loaded);
            }
        }

        let mut lock = self.plugins.write().unwrap_or_else(PoisonError::into_inner);
        *lock = loaded;

        let mut list: Vec<NativePluginInfo> = lock.values().map(|p| p.info.clone()).collect();
        list.sort_by_key(|a| a.name.to_lowercase());
        list
    }

    /// Zwraca listę potencjalnych folderów, z których skanowane są pliki .dll
    pub fn get_plugin_directories() -> Vec<PathBuf> {
        let mut dirs = vec![
            PathBuf::from("plugins"),
            PathBuf::from("../plugins"),
            PathBuf::from("target/debug"),
            PathBuf::from("../target/debug"),
        ];

        // 3. Folder obok pliku wykonywalnego .exe
        if let Ok(exe_path) = std::env::current_exe()
            && let Some(parent) = exe_path.parent()
        {
            let p = parent.join("plugins");
            if !dirs.contains(&p) {
                dirs.push(p);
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

    fn plugin_build_roots() -> Vec<(PathBuf, PathBuf, PathBuf)> {
        let mut roots = Vec::new();
        let search_bases = [PathBuf::from("."), PathBuf::from("..")];
        for base in &search_bases {
            let bin_dir = base.join("plugins");
            let cache_dir = base.join("plugins_cache");
            let src_dir = base.join("plugins_src");
            if src_dir.exists() {
                roots.push((src_dir, bin_dir.clone(), cache_dir.clone()));
            }
            let crates_plugins = base.join("crates").join("plugins");
            if crates_plugins.exists() {
                roots.push((crates_plugins, bin_dir, cache_dir));
            }
        }

        if let Some(local_data) = dirs::data_local_dir() {
            let app_src = local_data.join("visiglot").join("plugins_src");
            if app_src.exists() {
                roots.push((
                    app_src,
                    local_data.join("visiglot").join("plugins"),
                    local_data.join("visiglot").join("plugins_cache"),
                ));
            }
            let legacy_src = local_data
                .join("ocr-subtitle-translator")
                .join("plugins_src");
            if legacy_src.exists() {
                roots.push((
                    legacy_src,
                    local_data.join("ocr-subtitle-translator").join("plugins"),
                    local_data
                        .join("ocr-subtitle-translator")
                        .join("plugins_cache"),
                ));
            }
        }
        roots
    }

    fn collect_all_pending_dll_names(roots: &[(PathBuf, PathBuf, PathBuf)]) -> HashSet<String> {
        let mut pending = HashSet::new();
        if should_skip_auto_build() || !is_cargo_available() {
            return pending;
        }
        for (src_dir, bin_dir, _) in roots {
            pending.extend(collect_pending_dll_names(src_dir, bin_dir));
        }
        pending
    }

    /// Rozpoznaje systemowe/runtime biblioteki (niebędące wtyczkami `abi_stable`), aby nie mapować ich niepotrzebnie przy skanowaniu.
    fn is_known_non_plugin_dll(file_name: &str) -> bool {
        let lower = file_name.to_ascii_lowercase();
        let mut canonical = lower.as_str();
        for ext in [".dll", ".so", ".dylib"] {
            if let Some(stripped) = canonical.strip_suffix(ext) {
                canonical = stripped;
                break;
            }
        }
        if let Some(stripped) = canonical.strip_prefix("lib") {
            canonical = stripped;
        }
        const EXACT_NON_PLUGINS: &[&str] = &[
            "app_lib",
            "visiglot",
            "directml",
            "cactus",
            "oneocr",
            "transcribe",
            "onnxruntime",
            "microsoft.ml.onnxruntime",
            "vulkan-1",
            "vulkan",
            "espeak-ng",
            "piper_phonemize",
        ];
        if EXACT_NON_PLUGINS.contains(&canonical) {
            return true;
        }
        const NON_PLUGIN_PREFIXES: &[&str] = &[
            "onnxruntime_",
            "ggml",
            "vcruntime",
            "msvcp",
            "ucrtbase",
            "api-ms-win-",
            "d3dcompiler_",
            "concrt",
        ];
        NON_PLUGIN_PREFIXES
            .iter()
            .any(|prefix| canonical.starts_with(prefix))
    }

    fn try_load_dll_into_map(path: &Path, loaded: &mut HashMap<String, LoadedPlugin>) -> bool {
        let file_name = path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .to_string();
        if Self::is_known_non_plugin_dll(&file_name) {
            return false;
        }
        let id = plugin_id_from_filename(&file_name);
        if cfg!(not(windows)) && is_windows_only_plugin(&id) {
            log::debug!(
                "Pominięto wtyczkę Windows-only [{}] ({}) na platformie {}",
                id,
                path.display(),
                std::env::consts::OS
            );
            return false;
        }
        if loaded.contains_key(&id) {
            return false;
        }

        match abi_stable::library::lib_header_from_path(path)
            .and_then(|h| h.init_root_module::<PluginModule_Ref>())
        {
            Ok(module_ref) => {
                let name = (module_ref.plugin_name())().to_string();
                let has_ocr = (module_ref.create_ocr())().is_some();
                let has_translator = (module_ref.create_translator())().is_some();
                let has_speech = Self::probe_optional_capability(module_ref.create_speech());
                let has_text_hook = Self::probe_optional_capability(module_ref.create_text_hook());
                let has_tts = Self::probe_optional_capability(module_ref.create_tts());

                if let Some((existing_id, existing_plugin)) = loaded
                    .iter()
                    .find(|(k, p)| *k == &id || p.info.name.eq_ignore_ascii_case(&name))
                {
                    log::warn!(
                        "Pominięto duplikat wtyczki natywnej '{}' [{}] z pliku {} (wtyczka jest już załadowana jako [{}] z {})",
                        name,
                        id,
                        path.display(),
                        existing_id,
                        existing_plugin.info.path
                    );
                    return false;
                }

                log::debug!(
                    "Załadowano wtyczkę natywną [{}]: {} (OCR: {}, Tłumacz: {}, Głos/STT: {}, Hook: {}, TTS: {}) z {}",
                    id,
                    name,
                    has_ocr,
                    has_translator,
                    has_speech,
                    has_text_hook,
                    has_tts,
                    path.display()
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
                loaded.insert(id, LoadedPlugin { info, module_ref });
                true
            }
            Err(abi_stable::library::LibraryError::GetSymbolError { .. }) => {
                log::debug!(
                    "Pominięto plik .dll {} (brak symbolu wtyczki abi_stable — prawdopodobnie biblioteka runtime)",
                    path.display()
                );
                false
            }
            Err(err) => {
                log::warn!(
                    "Pominięto plik .dll {} (niekompatybilne ABI lub błąd ładowania wtyczki): {:?}",
                    path.display(),
                    err
                );
                false
            }
        }
    }

    fn load_plugins_from_disk(&self, skip_dll_names: &HashSet<String>) -> Vec<NativePluginInfo> {
        let started = std::time::Instant::now();
        let search_dirs = Self::get_plugin_directories();
        let existing_snapshot: HashMap<String, LoadedPlugin> = self
            .plugins
            .read()
            .unwrap_or_else(PoisonError::into_inner)
            .clone();
        let previous_count = existing_snapshot.len();
        let mut loaded = existing_snapshot;

        for dir in search_dirs {
            if !dir.exists() {
                if dir == Path::new("plugins") {
                    let _ = fs::create_dir_all(&dir);
                }
                continue;
            }

            let Ok(entries) = fs::read_dir(&dir) else {
                continue;
            };

            for entry in entries.flatten() {
                let path = entry.path();
                if is_plugin_library_path(&path) {
                    let file_name_lower = path
                        .file_name()
                        .unwrap_or_default()
                        .to_string_lossy()
                        .to_ascii_lowercase();
                    if skip_dll_names.contains(&file_name_lower) {
                        continue;
                    }
                    Self::try_load_dll_into_map(&path, &mut loaded);
                }
            }
        }

        let newly_loaded = loaded.len().saturating_sub(previous_count);
        if newly_loaded > 0 {
            log::info!(
                "[Plugins] Załadowano {} nowych wtyczek natywnych (łącznie aktywnych: {}) w {:?}",
                newly_loaded,
                loaded.len(),
                started.elapsed()
            );
        }

        let mut lock = self.plugins.write().unwrap_or_else(PoisonError::into_inner);
        *lock = loaded;

        let mut list: Vec<NativePluginInfo> = lock.values().map(|p| p.info.clone()).collect();
        list.sort_by_key(|a| a.name.to_lowercase());
        list
    }

    fn load_initial_plugins(&self) -> Vec<NativePluginInfo> {
        let roots = Self::plugin_build_roots();
        let pending = Self::collect_all_pending_dll_names(&roots);
        if !pending.is_empty() {
            log::info!(
                "[Plugins] Pomijanie wczesnego mapowania {} nieaktualnych .dll przed auto-kompilacją w tle",
                pending.len()
            );
        }
        self.load_plugins_from_disk(&pending)
    }

    /// Kompiluje nieaktualne wtyczki w tle bez blokowania UI i doładowuje każdy nowy `.dll` na żywo.
    pub fn run_background_auto_build(&self, mut on_updated: impl FnMut(&[NativePluginInfo])) {
        if should_skip_auto_build() {
            return;
        }
        let roots = Self::plugin_build_roots();
        let pending = Self::collect_all_pending_dll_names(&roots);
        if pending.is_empty() {
            return;
        }

        let _guard = self
            .build_lock
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        for (src_dir, bin_dir, cache_dir) in &roots {
            auto_compile_plugins_with_callback(src_dir, bin_dir, cache_dir, &mut |dll_path| {
                let mut loaded = self
                    .plugins
                    .read()
                    .unwrap_or_else(PoisonError::into_inner)
                    .clone();
                if Self::try_load_dll_into_map(dll_path, &mut loaded) {
                    *self.plugins.write().unwrap_or_else(PoisonError::into_inner) = loaded;
                    on_updated(&self.list_plugins());
                }
            });
        }

        // Fallback: załaduj wszystkie pozostałe .dll z dysku (np. gdy kompilacja którejś wtyczki nie powiodła się)
        let list = self.load_plugins_from_disk(&HashSet::new());
        on_updated(&list);
    }

    /// Skanuje foldery, kompiluje ewentualne zmiany i ładuje wszystkie wykryte kompatybilne wtyczki .dll
    pub fn reload(&self) -> Vec<NativePluginInfo> {
        {
            let _guard = self
                .build_lock
                .lock()
                .unwrap_or_else(PoisonError::into_inner);
            let roots = Self::plugin_build_roots();
            for (src_dir, bin_dir, cache_dir) in &roots {
                auto_compile_plugins_with_callback(src_dir, bin_dir, cache_dir, &mut |_| {});
            }
        }
        self.load_plugins_from_disk(&HashSet::new())
    }

    /// Zwraca listę informacji o załadowanych wtyczkach posortowaną alfabetycznie
    pub fn list_plugins(&self) -> Vec<NativePluginInfo> {
        let lock = self.plugins.read().unwrap_or_else(PoisonError::into_inner);
        let mut list: Vec<NativePluginInfo> = lock.values().map(|p| p.info.clone()).collect();
        list.sort_by_key(|a| a.name.to_lowercase());
        list
    }

    fn probe_optional_capability<T>(factory: Option<extern "C" fn() -> ROption<T>>) -> bool {
        factory.map(|f| f().is_some()).unwrap_or(false)
    }

    fn create_engine<T>(
        &self,
        plugin_id: &str,
        extract: impl FnOnce(&PluginModule_Ref) -> ROption<T>,
    ) -> Option<T> {
        let lock = self.plugins.read().unwrap_or_else(PoisonError::into_inner);
        let plugin = lock.get(plugin_id)?;
        match extract(&plugin.module_ref) {
            ROption::RSome(engine) => Some(engine),
            ROption::RNone => None,
        }
    }

    fn has_capability(
        &self,
        plugin_id: &str,
        pred: impl FnOnce(&NativePluginInfo) -> bool,
    ) -> bool {
        let lock = self.plugins.read().unwrap_or_else(PoisonError::into_inner);
        lock.get(plugin_id).map(|p| pred(&p.info)).unwrap_or(false)
    }

    /// Tworzy nową instancję silnika tłumacza z danej wtyczki
    pub fn create_translator(&self, plugin_id: &str) -> Option<TranslatorEngineBox> {
        self.create_engine(plugin_id, |m| (m.create_translator())())
    }

    /// Tworzy nową instancję silnika OCR z danej wtyczki
    pub fn create_ocr(&self, plugin_id: &str) -> Option<OcrEngineBox> {
        self.create_engine(plugin_id, |m| (m.create_ocr())())
    }

    /// Sprawdza, czy wtyczka o danym ID istnieje i wspiera tłumaczenia
    pub fn has_translator(&self, plugin_id: &str) -> bool {
        self.has_capability(plugin_id, |info| info.has_translator)
    }

    /// Sprawdza, czy wtyczka o danym ID istnieje i wspiera OCR
    pub fn has_ocr(&self, plugin_id: &str) -> bool {
        self.has_capability(plugin_id, |info| info.has_ocr)
    }

    /// Tworzy nową instancję silnika Speech-to-Text z danej wtyczki
    pub fn create_speech(&self, plugin_id: &str) -> Option<SpeechEngineBox> {
        self.create_engine(plugin_id, |m| {
            m.create_speech().map(|f| f()).unwrap_or(ROption::RNone)
        })
    }

    /// Sprawdza, czy wtyczka o danym ID istnieje i wspiera transkrypcję mowy
    pub fn has_speech(&self, plugin_id: &str) -> bool {
        self.has_capability(plugin_id, |info| info.has_speech)
    }

    /// Tworzy nową instancję silnika Text Hookera z danej wtyczki
    pub fn create_text_hook(&self, plugin_id: &str) -> Option<TextHookEngineBox> {
        self.create_engine(plugin_id, |m| {
            m.create_text_hook().map(|f| f()).unwrap_or(ROption::RNone)
        })
    }

    /// Tworzy nową instancję silnika syntezy mowy (TTS) z danej wtyczki
    pub fn create_tts(&self, plugin_id: &str) -> Option<TtsEngineBox> {
        self.create_engine(plugin_id, |m| {
            m.create_tts().map(|f| f()).unwrap_or(ROption::RNone)
        })
    }

    /// Sprawdza, czy wtyczka o danym ID istnieje i wspiera syntezę mowy TTS
    pub fn has_tts(&self, plugin_id: &str) -> bool {
        self.has_capability(plugin_id, |info| info.has_tts)
    }

    /// Sprawdza, czy wtyczka o danym ID istnieje i wspiera Text Hookera
    pub fn has_text_hook(&self, plugin_id: &str) -> bool {
        self.has_capability(plugin_id, |info| info.has_text_hook)
    }

    /// Zwraca ID pierwszej dostępnej wtyczki z obsługą Text Hookera
    pub fn find_first_text_hook(&self) -> Option<String> {
        let lock = self.plugins.read().unwrap_or_else(PoisonError::into_inner);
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
        assert!(
            grok.is_some(),
            "Grok translator plugin .dll should be detected in plugins/ folder"
        );
        let grok_info = grok.unwrap();
        assert!(grok_info.has_translator);
        assert!(!grok_info.has_ocr);

        // Utwórz silnik tłumacza i przetestuj wywołanie FFI
        let mut translator = mgr
            .create_translator(&grok_info.id)
            .expect("Should create translator instance");
        let init_res = translator.init(RStr::from(r#"{"prompt_prefix": "TEST"}"#));
        assert!(matches!(init_res, ROk(())));

        let trans_res = translator.translate(
            RStr::from("Hello world"),
            RStr::from("en"),
            RStr::from("pl"),
        );
        let translated_text = trans_res.expect("Translation should succeed");
        assert!(
            translated_text
                .as_str()
                .contains("[TEST] [Grok AI (en -> pl)]: Hello world")
        );
    }

    #[test]
    fn test_auto_build_single_rs_plugin() {
        let mgr = get_native_plugin_manager();
        let plugins = mgr.reload();

        let echo = plugins.iter().find(|p| p.id.contains("echo_translator"));
        assert!(
            echo.is_some(),
            "Single file plugin echo_translator should be auto-compiled and loaded"
        );
        let echo_info = echo.unwrap();

        let mut translator = mgr
            .create_translator(&echo_info.id)
            .expect("Should create echo translator");
        let _ = translator.init(RStr::from("{}"));
        let res = translator.translate(
            RStr::from("Auto-Build Rocks"),
            RStr::from("en"),
            RStr::from("pl"),
        );
        let text = res.expect("Echo translation should succeed");
        assert!(
            text.as_str()
                .contains("[Echo (en -> pl)]: Auto-Build Rocks")
        );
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
            assert!(
                found.is_some(),
                "Wtyczka tłumacza '{}' powinna być załadowana w plugins/",
                id
            );
            let info = found.unwrap();
            assert!(
                info.has_translator,
                "Wtyczka '{}' musi zgłaszać wsparcie tłumacza",
                id
            );

            let mut trans = mgr
                .create_translator(id)
                .expect("Utworzenie instancji tłumacza");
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
            assert!(
                found.is_some(),
                "Wtyczka OCR '{}' powinna być załadowana w plugins/",
                id
            );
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

        let expected_speech = ["groq_whisper", "openai_whisper", "custom_whisper"];

        for id in expected_speech {
            let found = plugins.iter().find(|p| p.id == id);
            assert!(
                found.is_some(),
                "Wtyczka Speech-to-Text '{}' powinna być załadowana w plugins/",
                id
            );
            let info = found.unwrap();
            assert!(
                info.has_speech,
                "Wtyczka '{}' musi zgłaszać wsparcie mowy / STT",
                id
            );

            let mut speech = mgr.create_speech(id).expect("Utworzenie instancji speech");
            let init_res = speech.init(RStr::from("{}"));
            assert!(matches!(init_res, ROk(())));
        }
    }

    #[test]
    fn test_all_migrated_tts_plugins() {
        let mgr = get_native_plugin_manager();
        let plugins = mgr.reload();

        let expected_tts = ["piper_tts", "pocket_tts", "openai_tts", "custom_http_tts"];

        for id in expected_tts {
            let found = plugins.iter().find(|p| p.id == id);
            assert!(
                found.is_some(),
                "Wtyczka TTS '{}' powinna być załadowana w plugins/",
                id
            );
            let info = found.unwrap();
            assert!(
                info.has_tts,
                "Wtyczka '{}' musi zgłaszać wsparcie syntezy mowy / TTS",
                id
            );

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
        assert!(
            hooker.is_some(),
            "Wtyczka text_hooker powinna być załadowana w plugins/"
        );
        let info = hooker.unwrap();
        assert!(
            info.has_text_hook,
            "Wtyczka text_hooker musi zgłaszać wsparcie text_hook"
        );

        let mut hook = mgr
            .create_text_hook(&info.id)
            .expect("Utworzenie instancji text_hook");
        let init_res = hook.init(RStr::from("{}"));
        assert!(matches!(init_res, ROk(())));

        let procs = hook.list_processes();
        assert!(
            matches!(procs, abi_stable::std_types::RResult::ROk(_)),
            "Pobranie listy procesów powinno się powieść"
        );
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

    #[test]
    fn test_capability_checks_and_missing_plugin_factories() {
        let mgr = get_native_plugin_manager();
        let plugins = mgr.reload();

        let missing = "__nonexistent_plugin_id_xyz__";
        assert!(!mgr.has_translator(missing));
        assert!(!mgr.has_ocr(missing));
        assert!(!mgr.has_speech(missing));
        assert!(!mgr.has_tts(missing));
        assert!(!mgr.has_text_hook(missing));
        assert!(mgr.create_translator(missing).is_none());
        assert!(mgr.create_ocr(missing).is_none());
        assert!(mgr.create_speech(missing).is_none());
        assert!(mgr.create_tts(missing).is_none());
        assert!(mgr.create_text_hook(missing).is_none());

        for info in plugins {
            assert_eq!(mgr.has_translator(&info.id), info.has_translator);
            assert_eq!(mgr.has_ocr(&info.id), info.has_ocr);
            assert_eq!(mgr.has_speech(&info.id), info.has_speech);
            assert_eq!(mgr.has_tts(&info.id), info.has_tts);
            assert_eq!(mgr.has_text_hook(&info.id), info.has_text_hook);
        }
    }

    #[test]
    fn load_plugins_from_disk_honors_skip_set_and_recovers_on_subsequent_scan() {
        let fresh = NativePluginManager {
            plugins: RwLock::new(HashMap::new()),
            build_lock: Mutex::new(()),
        };
        let mut skip = HashSet::new();
        skip.insert("grok_translator.dll".to_string());

        let initial = fresh.load_plugins_from_disk(&skip);
        assert!(
            !initial.iter().any(|p| p.id == "grok_translator"),
            "Skipped DLL must remain unmapped before background rebuild finishes"
        );

        let after_build = fresh.load_plugins_from_disk(&HashSet::new());
        assert!(
            after_build.iter().any(|p| p.id == "grok_translator"),
            "Subsequent disk scan without skip set must load newly available DLL"
        );
    }

    #[test]
    fn known_non_plugin_runtime_dlls_are_skipped_without_probing() {
        for runtime_dll in [
            "DirectML.dll",
            "directml.dll",
            "app_lib.dll",
            "onnxruntime.dll",
            "onnxruntime_providers_shared.dll",
            "Microsoft.ML.OnnxRuntime.dll",
            "ggml-vulkan.dll",
            "oneocr.dll",
            "libcactus.dll",
            "transcribe.dll",
        ] {
            assert!(
                NativePluginManager::is_known_non_plugin_dll(runtime_dll),
                "{} should be treated as a non-plugin runtime DLL",
                runtime_dll
            );
        }

        for plugin_dll in [
            "pocket_tts.dll",
            "one_ocr.dll",
            "pp_ocrv6.dll",
            "rapid_ocr.dll",
        ] {
            assert!(
                !NativePluginManager::is_known_non_plugin_dll(plugin_dll),
                "{} must NOT be skipped as a non-plugin DLL",
                plugin_dll
            );
        }
    }
}
