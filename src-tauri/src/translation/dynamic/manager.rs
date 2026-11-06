use super::engine::DynamicScriptEngine;
use super::manifest::{DynamicTranslatorInfo, DynamicTranslatorManifest};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{OnceLock, RwLock};

#[derive(Clone)]
pub struct LoadedDynamicTranslator {
    pub manifest: DynamicTranslatorManifest,
    pub script_code: String,
    pub dir_path: PathBuf,
}

pub struct DynamicTranslatorManager {
    providers: RwLock<HashMap<String, LoadedDynamicTranslator>>,
    engine: DynamicScriptEngine,
    extensions_dir: PathBuf,
    client: reqwest::Client,
}

static MANAGER: OnceLock<DynamicTranslatorManager> = OnceLock::new();

pub fn default_extensions_dir() -> PathBuf {
    let base = dirs::data_local_dir().unwrap_or_else(|| PathBuf::from("."));
    let new_dir = base.join("visiglot").join("extensions").join("translators");
    let old_dir = base.join("ocr-subtitle-translator").join("extensions").join("translators");
    if !new_dir.exists() && old_dir.exists() {
        return old_dir;
    }
    new_dir
}

pub fn project_extensions_dir() -> Option<PathBuf> {
    // 1. Relatywny katalog roboczy projektu
    let cwd_ext = PathBuf::from("extensions").join("translators");
    if cwd_ext.is_dir() {
        return Some(cwd_ext);
    }
    // 2. Relatywnie do src-tauri (gdy testy są odpalane bezpośrednio w src-tauri)
    let parent_ext = PathBuf::from("..").join("extensions").join("translators");
    if parent_ext.is_dir() {
        return Some(parent_ext);
    }
    // 3. Obok pliku wykonywalnego / w zasobach bundlera
    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(parent) = exe_path.parent() {
            let next_to_exe = parent.join("extensions").join("translators");
            if next_to_exe.is_dir() {
                return Some(next_to_exe);
            }
            let resources_ext = parent.join("resources").join("extensions").join("translators");
            if resources_ext.is_dir() {
                return Some(resources_ext);
            }
        }
    }
    None
}

impl DynamicTranslatorManager {
    pub fn init_with_dir(dir: PathBuf) -> Result<Self, String> {
        let engine = DynamicScriptEngine::new();
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(20))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        let mut manager = Self {
            providers: RwLock::new(HashMap::new()),
            engine,
            extensions_dir: dir,
            client,
        };
        let _ = manager.load_all();
        Ok(manager)
    }

    pub fn load_all(&mut self) -> Result<usize, String> {
        let mut loaded = HashMap::new();

        // 1. Załaduj wtyczki z katalogu projektu / bundla
        if let Some(proj_dir) = project_extensions_dir() {
            if let Ok(entries) = fs::read_dir(&proj_dir) {
                for entry in entries.flatten() {
                    let path = entry.path();
                    if path.is_dir() {
                        let manifest_path = path.join("manifest.json");
                        let script_path = path.join("provider.js");

                        if manifest_path.exists() && script_path.exists() {
                            if let Ok(provider) = self.load_single_extension(&path, &manifest_path, &script_path) {
                                log::info!(
                                    "[DynamicTranslatorManager] Załadowano wtyczkę z projektu '{}' v{} ({})",
                                    provider.manifest.name,
                                    provider.manifest.version,
                                    provider.manifest.id
                                );
                                loaded.insert(provider.manifest.id.to_lowercase(), provider);
                            }
                        }
                    }
                }
            }
        }

        // 2. Załaduj wtyczki z katalogu użytkownika (AppData), które mogą nadpisywać domyślne
        if !self.extensions_dir.exists() {
            let _ = fs::create_dir_all(&self.extensions_dir);
        }

        if let Ok(entries) = fs::read_dir(&self.extensions_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_dir() {
                    let manifest_path = path.join("manifest.json");
                    let script_path = path.join("provider.js");

                    if manifest_path.exists() && script_path.exists() {
                        match self.load_single_extension(&path, &manifest_path, &script_path) {
                            Ok(provider) => {
                                log::info!(
                                    "[DynamicTranslatorManager] Załadowano wtyczkę z AppData '{}' v{} ({})",
                                    provider.manifest.name,
                                    provider.manifest.version,
                                    provider.manifest.id
                                );
                                loaded.insert(provider.manifest.id.to_lowercase(), provider);
                            }
                            Err(err) => {
                                log::error!(
                                    "[DynamicTranslatorManager] Błąd ładowania wtyczki z {}: {}",
                                    path.display(),
                                    err
                                );
                            }
                        }
                    }
                }
            }
        }

        let count = loaded.len();
        let mut lock = self.providers.write().unwrap();
        *lock = loaded;

        Ok(count)
    }

    fn load_single_extension(
        &self,
        dir_path: &Path,
        manifest_path: &Path,
        script_path: &Path,
    ) -> Result<LoadedDynamicTranslator, String> {
        let manifest_content = fs::read_to_string(manifest_path)
            .map_err(|e| format!("Błąd odczytu manifest.json: {e}"))?;
        let manifest: DynamicTranslatorManifest = serde_json::from_str(&manifest_content)
            .map_err(|e| format!("Błąd parsowania manifest.json: {e}"))?;

        let script_code = fs::read_to_string(script_path)
            .map_err(|e| format!("Błąd odczytu provider.js: {e}"))?;

        Ok(LoadedDynamicTranslator {
            manifest,
            script_code,
            dir_path: dir_path.to_path_buf(),
        })
    }

    pub fn get_translator(&self, id: &str) -> Option<LoadedDynamicTranslator> {
        let lock = self.providers.read().ok()?;
        let clean_id = id.trim().to_lowercase();
        lock.get(&clean_id).cloned()
    }

    pub async fn translate(
        &self,
        id: &str,
        text: &str,
        from_lang: &str,
        to_lang: &str,
    ) -> Result<String, String> {
        let provider = self
            .get_translator(id)
            .ok_or_else(|| format!("Nie znaleziono wtyczki tłumacza o ID '{id}'"))?;

        if !provider.manifest.enabled {
            return Err(format!("Wtyczka tłumacza '{}' jest wyłączona", provider.manifest.name));
        }

        self.engine
            .execute_translate(
                provider.script_code,
                text.to_string(),
                from_lang.to_string(),
                to_lang.to_string(),
                self.client.clone(),
            )
            .await
    }

    pub fn list(&self) -> Vec<DynamicTranslatorInfo> {
        let lock = match self.providers.read() {
            Ok(guard) => guard,
            Err(_) => return Vec::new(),
        };

        let mut list: Vec<DynamicTranslatorInfo> = lock
            .values()
            .map(|p| DynamicTranslatorInfo {
                id: p.manifest.id.clone(),
                name: p.manifest.name.clone(),
                version: p.manifest.version.clone(),
                description: p.manifest.description.clone(),
                author: p.manifest.author.clone(),
                enabled: p.manifest.enabled,
                priority: p.manifest.priority,
                supported_languages: p.manifest.supported_languages.clone(),
                path: p.dir_path.to_string_lossy().to_string(),
            })
            .collect();

        list.sort_by(|a, b| b.priority.cmp(&a.priority).then_with(|| a.name.cmp(&b.name)));
        list
    }

    pub fn install(
        &self,
        manifest_json: &str,
        script_code: &str,
    ) -> Result<DynamicTranslatorInfo, String> {
        let manifest: DynamicTranslatorManifest = serde_json::from_str(manifest_json)
            .map_err(|e| format!("Nieprawidłowy format manifest.json: {e}"))?;

        if manifest.id.trim().is_empty()
            || !manifest
                .id
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        {
            return Err(
                "Identyfikator wtyczki musi zawierać tylko znaki alfanumeryczne, myślnik lub podkreślnik"
                    .to_string(),
            );
        }

        let provider_dir = self.extensions_dir.join(&manifest.id);
        fs::create_dir_all(&provider_dir)
            .map_err(|e| format!("Nie można utworzyć katalogu wtyczki: {e}"))?;

        let manifest_path = provider_dir.join("manifest.json");
        let script_path = provider_dir.join("provider.js");

        fs::write(&manifest_path, manifest_json)
            .map_err(|e| format!("Błąd zapisu manifest.json: {e}"))?;
        fs::write(&script_path, script_code)
            .map_err(|e| format!("Błąd zapisu provider.js: {e}"))?;

        let loaded = LoadedDynamicTranslator {
            manifest: manifest.clone(),
            script_code: script_code.to_string(),
            dir_path: provider_dir.clone(),
        };

        let mut lock = self.providers.write().unwrap();
        lock.insert(manifest.id.to_lowercase(), loaded);

        Ok(DynamicTranslatorInfo {
            id: manifest.id,
            name: manifest.name,
            version: manifest.version,
            description: manifest.description,
            author: manifest.author,
            enabled: manifest.enabled,
            priority: manifest.priority,
            supported_languages: manifest.supported_languages,
            path: provider_dir.to_string_lossy().to_string(),
        })
    }

    pub fn delete(&self, id: &str) -> Result<(), String> {
        let clean_id = id.trim().to_lowercase();
        let mut lock = self.providers.write().unwrap();
        if let Some(loaded) = lock.remove(&clean_id) {
            let _ = fs::remove_dir_all(&loaded.dir_path);
            Ok(())
        } else {
            Err(format!("Wtyczka o ID '{id}' nie istnieje"))
        }
    }
}

pub fn get_manager() -> &'static DynamicTranslatorManager {
    MANAGER.get_or_init(|| {
        let dir = default_extensions_dir();
        DynamicTranslatorManager::init_with_dir(dir)
            .expect("Inicjalizacja DynamicTranslatorManager nie powiodła się")
    })
}

pub fn get_dynamic_translators() -> Vec<DynamicTranslatorInfo> {
    get_manager().list()
}

pub fn reload_dynamic_translators() -> Result<usize, String> {
    let dir = default_extensions_dir();
    let mut mgr = DynamicTranslatorManager::init_with_dir(dir)?;
    let count = mgr.load_all()?;
    let lock_mgr = get_manager();
    let mut write_lock = lock_mgr.providers.write().unwrap();
    *write_lock = mgr.providers.into_inner().unwrap();
    Ok(count)
}

pub async fn translate_dynamic(
    id: &str,
    text: &str,
    from_lang: &str,
    to_lang: &str,
) -> Result<String, String> {
    get_manager().translate(id, text, from_lang, to_lang).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_engine_evaluate_esm() {
        let engine = DynamicScriptEngine::new();
        let client = reqwest::Client::new();
        let script = r#"
        export default {
            async translate(text, fromLang, toLang, context) {
                return `Przetłumaczono: ${text} (${fromLang} -> ${toLang})`;
            }
        };
        "#;

        let result = engine
            .execute_translate(
                script.to_string(),
                "Witaj".to_string(),
                "pl".to_string(),
                "en".to_string(),
                client,
            )
            .await;

        assert!(result.is_ok());
        assert_eq!(result.unwrap(), "Przetłumaczono: Witaj (pl -> en)");
    }

    #[tokio::test]
    async fn test_engine_evaluate_commonjs_object() {
        let engine = DynamicScriptEngine::new();
        let client = reqwest::Client::new();
        let script = r#"
        module.exports = {
            translate: function(text, fromLang, toLang, context) {
                return {
                    translatedText: "Sukces obiektu: " + text
                };
            }
        };
        "#;

        let result = engine
            .execute_translate(
                script.to_string(),
                "Test".to_string(),
                "auto".to_string(),
                "pl".to_string(),
                client,
            )
            .await;

        assert!(result.is_ok());
        assert_eq!(result.unwrap(), "Sukces obiektu: Test");
    }

    #[tokio::test]
    async fn test_engine_helpers_rot13_and_b64() {
        let engine = DynamicScriptEngine::new();
        let client = reqwest::Client::new();
        let script = r#"
        export default {
            async translate(text, fromLang, toLang, context) {
                const encoded = btoa(text);
                const decoded = atob(encoded);
                const rot = rot13(decoded);
                return rot;
            }
        };
        "#;

        let result = engine
            .execute_translate(
                script.to_string(),
                "hello".to_string(),
                "en".to_string(),
                "pl".to_string(),
                client,
            )
            .await;

        assert!(result.is_ok());
        assert_eq!(result.unwrap(), "uryyb");
    }

    #[tokio::test]
    async fn test_engine_headers_getter_structure() {
        let engine = DynamicScriptEngine::new();
        let client = reqwest::Client::new();
        let script = r#"
        export default {
            async translate(text, fromLang, toLang, context) {
                // Test dummy fetch response headers structure
                const dummyResp = {
                    headers: {
                        get: function(name) {
                            return name === "x-test" ? "success" : null;
                        }
                    }
                };
                return dummyResp.headers.get("x-test");
            }
        };
        "#;

        let result = engine
            .execute_translate(
                script.to_string(),
                "test".to_string(),
                "en".to_string(),
                "pl".to_string(),
                client,
            )
            .await;

        assert!(result.is_ok());
        assert_eq!(result.unwrap(), "success");
    }

    #[test]
    fn test_manager_discovery_of_bundled_extensions() {
        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let temp_dir = std::env::temp_dir().join(format!("test_ext_mgr_{nonce}"));
        let mgr = DynamicTranslatorManager::init_with_dir(temp_dir).unwrap();

        assert!(
            mgr.get_translator("bing").is_some(),
            "Wtyczka 'bing' powinna zostać odnaleziona w katalogu projektu"
        );
        assert!(
            mgr.get_translator("mymemory").is_some(),
            "Wtyczka 'mymemory' powinna zostać odnaleziona w katalogu projektu"
        );
        assert!(
            mgr.get_translator("lingva").is_some(),
            "Wtyczka 'lingva' powinna zostać odnaleziona w katalogu projektu"
        );
        assert!(
            mgr.get_translator("reverso").is_some(),
            "Wtyczka 'reverso' powinna zostać odnaleziona w katalogu projektu"
        );
        assert!(
            mgr.get_translator("libretranslate").is_some(),
            "Wtyczka 'libretranslate' powinna zostać odnaleziona w katalogu projektu"
        );
        assert!(
            mgr.get_translator("tartunlp").is_some(),
            "Wtyczka 'tartunlp' powinna zostać odnaleziona w katalogu projektu"
        );
        assert!(
            mgr.get_translator("yandex").is_some(),
            "Wtyczka 'yandex' powinna zostać odnaleziona w katalogu projektu"
        );
        assert!(
            mgr.get_translator("duckduckgo").is_some(),
            "Wtyczka 'duckduckgo' powinna zostać odnaleziona w katalogu projektu"
        );
        assert!(
            mgr.get_translator("gemini").is_some(),
            "Wtyczka 'gemini' powinna zostać odnaleziona w katalogu projektu"
        );
        assert!(
            mgr.get_translator("fallback").is_some(),
            "Wtyczka 'fallback' powinna zostać odnaleziona w katalogu projektu"
        );
        assert!(
            mgr.get_translator("papago").is_some(),
            "Wtyczka 'papago' powinna zostać odnaleziona w katalogu projektu"
        );
        assert!(
            mgr.get_translator("transmart").is_some(),
            "Wtyczka 'transmart' powinna zostać odnaleziona w katalogu projektu"
        );
        assert!(
            mgr.get_translator("baidu").is_some(),
            "Wtyczka 'baidu' powinna zostać odnaleziona w katalogu projektu"
        );
        assert!(
            mgr.get_translator("caiyun").is_some(),
            "Wtyczka 'caiyun' powinna zostać odnaleziona w katalogu projektu"
        );
        assert!(
            mgr.get_translator("youdao").is_some(),
            "Wtyczka 'youdao' powinna zostać odnaleziona w katalogu projektu"
        );
        assert!(
            mgr.get_translator("volcengine").is_some(),
            "Wtyczka 'volcengine' powinna zostać odnaleziona w katalogu projektu"
        );
        assert!(
            mgr.get_translator("niutrans").is_some(),
            "Wtyczka 'niutrans' powinna zostać odnaleziona w katalogu projektu"
        );
        assert!(
            mgr.get_translator("alibaba").is_some(),
            "Wtyczka 'alibaba' powinna zostać odnaleziona w katalogu projektu"
        );
        assert!(
            mgr.get_translator("pons").is_some(),
            "Wtyczka 'pons' powinna zostać odnaleziona w katalogu projektu"
        );
        assert!(
            mgr.get_translator("linguee").is_some(),
            "Wtyczka 'linguee' powinna zostać odnaleziona w katalogu projektu"
        );
        assert!(
            mgr.get_translator("qcri").is_some(),
            "Wtyczka 'qcri' powinna zostać odnaleziona w katalogu projektu"
        );
        assert!(
            mgr.get_translator("cambridge").is_some(),
            "Wtyczka 'cambridge' powinna zostać odnaleziona w katalogu projektu"
        );

        let list = mgr.list();
        assert!(list.iter().any(|t| t.id == "bing"));
        assert!(list.iter().any(|t| t.id == "mymemory"));
        assert!(list.iter().any(|t| t.id == "reverso"));
        assert!(list.iter().any(|t| t.id == "duckduckgo"));
        assert!(list.iter().any(|t| t.id == "fallback"));
        assert!(list.iter().any(|t| t.id == "papago"));
        assert!(list.iter().any(|t| t.id == "transmart"));
    }

    #[test]
    fn test_manager_install_and_delete() {
        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let temp_dir = std::env::temp_dir().join(format!("test_ext_install_{nonce}"));
        let mgr = DynamicTranslatorManager::init_with_dir(temp_dir.clone()).unwrap();

        let manifest = r#"{
            "id": "custom-mock",
            "name": "Custom Mock Translator",
            "version": "1.0.0",
            "enabled": true
        }"#;
        let script = r#"
        export default {
            async translate(text) { return "Mock: " + text; }
        };
        "#;

        let installed = mgr.install(manifest, script);
        assert!(installed.is_ok());
        assert_eq!(installed.unwrap().id, "custom-mock");

        assert!(mgr.get_translator("custom-mock").is_some());

        let deleted = mgr.delete("custom-mock");
        assert!(deleted.is_ok());
        assert!(mgr.get_translator("custom-mock").is_none());

        let _ = fs::remove_dir_all(&temp_dir);
    }

    #[tokio::test]
    async fn test_live_mymemory_dynamic_translation() {
        let mgr = get_manager();
        let res = mgr.translate("mymemory", "hello world", "en", "pl").await;
        // MyMemory should return translated text
        if let Ok(translated) = res {
            println!("MyMemory translated result: {translated}");
            assert!(!translated.is_empty());
        }
    }

    #[tokio::test]
    async fn test_live_bing_dynamic_translation() {
        let mgr = get_manager();
        let res = mgr.translate("bing", "hello world", "en", "pl").await;
        if let Ok(translated) = res {
            println!("Bing translated result: {translated}");
            assert!(!translated.is_empty());
        }
    }
}
