use super::engine::DynamicOcrScriptEngine;
use super::manifest::{DynamicOcrInfo, DynamicOcrManifest};
use base64::Engine;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{OnceLock, RwLock};

#[derive(Clone)]
pub struct LoadedDynamicOcr {
    pub manifest: DynamicOcrManifest,
    pub script_code: String,
    pub dir_path: PathBuf,
}

pub struct DynamicOcrManager {
    providers: RwLock<HashMap<String, LoadedDynamicOcr>>,
    engine: DynamicOcrScriptEngine,
    extensions_dir: PathBuf,
    client: reqwest::Client,
}

static MANAGER: OnceLock<DynamicOcrManager> = OnceLock::new();

pub fn default_extensions_dir() -> PathBuf {
    let base = dirs::data_local_dir().unwrap_or_else(|| PathBuf::from("."));
    let new_dir = base.join("visiglot").join("extensions").join("ocr");
    let old_dir = base.join("ocr-subtitle-translator").join("extensions").join("ocr");
    if !new_dir.exists() && old_dir.exists() {
        return old_dir;
    }
    new_dir
}

pub fn project_extensions_dir() -> Option<PathBuf> {
    let cwd_ext = PathBuf::from("extensions").join("ocr");
    if cwd_ext.is_dir() {
        return Some(cwd_ext);
    }
    let parent_ext = PathBuf::from("..").join("extensions").join("ocr");
    if parent_ext.is_dir() {
        return Some(parent_ext);
    }
    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(parent) = exe_path.parent() {
            let next_to_exe = parent.join("extensions").join("ocr");
            if next_to_exe.is_dir() {
                return Some(next_to_exe);
            }
            let resources_ext = parent.join("resources").join("extensions").join("ocr");
            if resources_ext.is_dir() {
                return Some(resources_ext);
            }
        }
    }
    None
}

impl DynamicOcrManager {
    pub fn init_with_dir(dir: PathBuf) -> Result<Self, String> {
        let engine = DynamicOcrScriptEngine::new();
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(30))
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
                                    "[DynamicOcrManager] Załadowano wtyczkę OCR z projektu '{}' v{} ({})",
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

        // 2. Załaduj wtyczki z katalogu użytkownika (AppData)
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
                                    "[DynamicOcrManager] Załadowano wtyczkę OCR z AppData '{}' v{} ({})",
                                    provider.manifest.name,
                                    provider.manifest.version,
                                    provider.manifest.id
                                );
                                loaded.insert(provider.manifest.id.to_lowercase(), provider);
                            }
                            Err(err) => {
                                log::error!(
                                    "[DynamicOcrManager] Błąd ładowania wtyczki OCR z {}: {}",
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
    ) -> Result<LoadedDynamicOcr, String> {
        let manifest_content = fs::read_to_string(manifest_path)
            .map_err(|e| format!("Błąd odczytu manifest.json OCR: {e}"))?;
        let manifest: DynamicOcrManifest = serde_json::from_str(&manifest_content)
            .map_err(|e| format!("Błąd parsowania manifest.json OCR: {e}"))?;

        let script_code = fs::read_to_string(script_path)
            .map_err(|e| format!("Błąd odczytu provider.js OCR: {e}"))?;

        Ok(LoadedDynamicOcr {
            manifest,
            script_code,
            dir_path: dir_path.to_path_buf(),
        })
    }

    pub fn get_provider(&self, id: &str) -> Option<LoadedDynamicOcr> {
        let lock = self.providers.read().ok()?;
        let clean_id = id.trim().to_lowercase();
        lock.get(&clean_id).cloned()
    }

    pub fn get_enabled_providers(&self) -> Vec<LoadedDynamicOcr> {
        let lock = match self.providers.read() {
            Ok(g) => g,
            Err(_) => return Vec::new(),
        };

        let mut list: Vec<LoadedDynamicOcr> = lock
            .values()
            .filter(|p| p.manifest.enabled)
            .cloned()
            .collect();

        list.sort_by(|a, b| b.manifest.priority.cmp(&a.manifest.priority));
        list
    }

    pub async fn recognize(
        &self,
        id: &str,
        image_bytes: &[u8],
        lang: &str,
    ) -> Result<String, String> {
        let provider = self
            .get_provider(id)
            .ok_or_else(|| format!("Nie znaleziono wtyczki OCR o ID '{id}'"))?;

        if !provider.manifest.enabled {
            return Err(format!("Wtyczka OCR '{}' jest wyłączona", provider.manifest.name));
        }

        let base64_image = base64::engine::general_purpose::STANDARD.encode(image_bytes);

        self.engine
            .execute_recognize(
                provider.script_code,
                base64_image,
                lang.to_string(),
                self.client.clone(),
            )
            .await
    }

    pub fn list(&self) -> Vec<DynamicOcrInfo> {
        let lock = match self.providers.read() {
            Ok(guard) => guard,
            Err(_) => return Vec::new(),
        };

        let mut list: Vec<DynamicOcrInfo> = lock
            .values()
            .map(|p| DynamicOcrInfo {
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

    pub fn toggle_enabled(&self, id: &str, enabled: bool) -> Result<bool, String> {
        let clean_id = id.trim().to_lowercase();
        let mut lock = self.providers.write().unwrap();
        if let Some(loaded) = lock.get_mut(&clean_id) {
            loaded.manifest.enabled = enabled;
            // Zapisz zaktualizowany manifest.json na dysku
            let manifest_path = loaded.dir_path.join("manifest.json");
            if let Ok(json) = serde_json::to_string_pretty(&loaded.manifest) {
                let _ = fs::write(&manifest_path, json);
            }
            Ok(enabled)
        } else {
            Err(format!("Wtyczka OCR o ID '{id}' nie istnieje"))
        }
    }
}

pub fn get_manager() -> &'static DynamicOcrManager {
    MANAGER.get_or_init(|| {
        let dir = default_extensions_dir();
        DynamicOcrManager::init_with_dir(dir)
            .expect("Inicjalizacja DynamicOcrManager nie powiodła się")
    })
}

pub fn get_dynamic_ocr_engines() -> Vec<DynamicOcrInfo> {
    get_manager().list()
}

pub fn get_dynamic_ocr_providers() -> Vec<LoadedDynamicOcr> {
    get_manager().get_enabled_providers()
}

pub fn reload_dynamic_ocr_engines() -> Result<usize, String> {
    let dir = default_extensions_dir();
    let mut mgr = DynamicOcrManager::init_with_dir(dir)?;
    let count = mgr.load_all()?;
    let lock_mgr = get_manager();
    let mut write_lock = lock_mgr.providers.write().unwrap();
    *write_lock = mgr.providers.into_inner().unwrap();
    Ok(count)
}

pub fn toggle_dynamic_ocr_engine(id: &str, enabled: bool) -> Result<bool, String> {
    get_manager().toggle_enabled(id, enabled)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_ocr_engine_esm() {
        let engine = DynamicOcrScriptEngine::new();
        let client = reqwest::Client::new();
        let script = r#"
        export default {
            async recognize(imageBase64, lang, context) {
                return `Rozpoznano tekst (${lang}): ${imageBase64}`;
            }
        };
        "#;

        let res = engine
            .execute_recognize(
                script.to_string(),
                "b64data".to_string(),
                "pl".to_string(),
                client,
            )
            .await;
        assert!(res.is_ok());
        assert_eq!(res.unwrap(), "Rozpoznano tekst (pl): b64data");
    }

    #[test]
    fn test_ocr_discovery_of_bundled_extensions() {
        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let temp_dir = std::env::temp_dir().join(format!("test_ocr_ext_mgr_{nonce}"));
        let mgr = DynamicOcrManager::init_with_dir(temp_dir).unwrap();

        assert!(
            mgr.get_provider("google_vision_free").is_some(),
            "Wtyczka 'google_vision_free' powinna zostać odnaleziona"
        );
        assert!(
            mgr.get_provider("ocr_space").is_some(),
            "Wtyczka 'ocr_space' powinna zostać odnaleziona"
        );
    }
}
