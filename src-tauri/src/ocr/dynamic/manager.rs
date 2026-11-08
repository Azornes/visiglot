use crate::dynamic_extensions::{
    default_extensions_dir as resolve_default_dir,
    load_single_extension,
    project_extensions_dir as resolve_project_dir,
    save_extension_manifest,
    DynamicExtensionInfo,
    LoadedDynamicExtension,
};
use super::engine::DynamicOcrScriptEngine;
use base64::Engine;
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::{OnceLock, RwLock};

pub struct DynamicOcrManager {
    providers: RwLock<HashMap<String, LoadedDynamicExtension>>,
    engine: DynamicOcrScriptEngine,
    extensions_dir: PathBuf,
    client: reqwest::Client,
}

static MANAGER: OnceLock<DynamicOcrManager> = OnceLock::new();

pub fn default_extensions_dir() -> PathBuf {
    resolve_default_dir("ocr")
}

pub fn project_extensions_dir() -> Option<PathBuf> {
    resolve_project_dir("ocr")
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
                        if let Ok(provider) = load_single_extension(&path) {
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

        // 2. Załaduj wtyczki z katalogu użytkownika (AppData)
        if !self.extensions_dir.exists() {
            let _ = fs::create_dir_all(&self.extensions_dir);
        }

        if let Ok(entries) = fs::read_dir(&self.extensions_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_dir() {
                    match load_single_extension(&path) {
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

        let count = loaded.len();
        let mut lock = self.providers.write().unwrap();
        *lock = loaded;

        Ok(count)
    }

    pub fn get_provider(&self, id: &str) -> Option<LoadedDynamicExtension> {
        let lock = self.providers.read().ok()?;
        let clean_id = id.trim().to_lowercase();
        lock.get(&clean_id).cloned()
    }

    pub fn get_enabled_providers(&self) -> Vec<LoadedDynamicExtension> {
        let lock = match self.providers.read() {
            Ok(g) => g,
            Err(_) => return Vec::new(),
        };

        let mut list: Vec<LoadedDynamicExtension> = lock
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

    pub fn list(&self) -> Vec<DynamicExtensionInfo> {
        let lock = match self.providers.read() {
            Ok(guard) => guard,
            Err(_) => return Vec::new(),
        };

        let mut list: Vec<DynamicExtensionInfo> = lock
            .values()
            .map(|p| p.to_info())
            .collect();

        list.sort_by(|a, b| b.priority.cmp(&a.priority).then_with(|| a.name.cmp(&b.name)));
        list
    }

    pub fn toggle_enabled(&self, id: &str, enabled: bool) -> Result<bool, String> {
        let clean_id = id.trim().to_lowercase();
        let mut lock = self.providers.write().unwrap();
        if let Some(loaded) = lock.get_mut(&clean_id) {
            loaded.manifest.enabled = enabled;
            let _ = save_extension_manifest(&loaded.dir_path, &loaded.manifest);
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

pub fn get_dynamic_ocr_engines() -> Vec<DynamicExtensionInfo> {
    get_manager().list()
}

pub fn get_dynamic_ocr_providers() -> Vec<LoadedDynamicExtension> {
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
