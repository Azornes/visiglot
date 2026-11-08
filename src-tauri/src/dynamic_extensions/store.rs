use super::loader::{
    load_single_extension, project_extensions_dir, save_extension_manifest,
    LoadedDynamicExtension,
};
use super::manifest::{DynamicExtensionInfo, DynamicExtensionManifest};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::RwLock;

pub struct DynamicExtensionStore {
    category: &'static str,
    extensions_dir: PathBuf,
    providers: RwLock<HashMap<String, LoadedDynamicExtension>>,
}

impl DynamicExtensionStore {
    pub fn new(category: &'static str, extensions_dir: PathBuf) -> Self {
        let store = Self {
            category,
            extensions_dir,
            providers: RwLock::new(HashMap::new()),
        };
        let _ = store.load_all();
        store
    }

    pub fn category(&self) -> &'static str {
        self.category
    }

    pub fn extensions_dir(&self) -> &PathBuf {
        &self.extensions_dir
    }

    pub fn load_all(&self) -> Result<usize, String> {
        let mut loaded = HashMap::new();

        // 1. Załaduj wtyczki z katalogu projektu / instalacji bundla
        if let Some(proj_dir) = project_extensions_dir(self.category) {
            if let Ok(entries) = fs::read_dir(&proj_dir) {
                for entry in entries.flatten() {
                    let path = entry.path();
                    if path.is_dir() {
                        if let Ok(provider) = load_single_extension(&path) {
                            log::info!(
                                "[DynamicExtensionStore:{}] Załadowano wtyczkę z projektu '{}' v{} ({})",
                                self.category,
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
                                "[DynamicExtensionStore:{}] Załadowano wtyczkę z AppData '{}' v{} ({})",
                                self.category,
                                provider.manifest.name,
                                provider.manifest.version,
                                provider.manifest.id
                            );
                            loaded.insert(provider.manifest.id.to_lowercase(), provider);
                        }
                        Err(err) => {
                            log::error!(
                                "[DynamicExtensionStore:{}] Błąd ładowania wtyczki z {}: {}",
                                self.category,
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

    pub fn get(&self, id: &str) -> Option<LoadedDynamicExtension> {
        let lock = self.providers.read().ok()?;
        let clean_id = id.trim().to_lowercase();
        lock.get(&clean_id).cloned()
    }

    pub fn get_enabled(&self) -> Vec<LoadedDynamicExtension> {
        let lock = match self.providers.read() {
            Ok(g) => g,
            Err(_) => return Vec::new(),
        };

        let mut list: Vec<LoadedDynamicExtension> = lock
            .values()
            .filter(|p| p.manifest.enabled)
            .cloned()
            .collect();

        list.sort_by_key(|p| std::cmp::Reverse(p.manifest.priority));
        list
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
            Err(format!(
                "Wtyczka o ID '{id}' nie istnieje w kategorii '{}'",
                self.category
            ))
        }
    }

    pub fn install(
        &self,
        manifest_json: &str,
        script_code: &str,
    ) -> Result<DynamicExtensionInfo, String> {
        let manifest: DynamicExtensionManifest = serde_json::from_str(manifest_json)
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

        let loaded = LoadedDynamicExtension {
            manifest: manifest.clone(),
            script_code: script_code.to_string(),
            dir_path: provider_dir.clone(),
        };

        let mut lock = self.providers.write().unwrap();
        lock.insert(manifest.id.to_lowercase(), loaded);

        Ok(DynamicExtensionInfo::from_manifest(&manifest, &provider_dir))
    }

    pub fn delete(&self, id: &str) -> Result<(), String> {
        let clean_id = id.trim().to_lowercase();
        let mut lock = self.providers.write().unwrap();
        if let Some(loaded) = lock.remove(&clean_id) {
            let _ = fs::remove_dir_all(&loaded.dir_path);
            Ok(())
        } else {
            Err(format!(
                "Wtyczka o ID '{id}' nie istnieje w kategorii '{}'",
                self.category
            ))
        }
    }

    pub fn reload(&self) -> Result<usize, String> {
        self.load_all()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_store_lifecycle() {
        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let temp_dir = std::env::temp_dir().join(format!("test_ext_store_{nonce}"));

        let store = DynamicExtensionStore::new("translators", temp_dir.clone());
        assert_eq!(store.category(), "translators");

        // Bundled extensions (e.g., bing) should be discovered from project
        assert!(store.get("bing").is_some());

        // Test install
        let manifest_json = r#"{
            "id": "mock_custom",
            "name": "Mock Custom",
            "version": "1.0.0",
            "description": "A mock extension",
            "author": "Test",
            "enabled": true,
            "priority": 99
        }"#;
        let script_code = "export default { translate(t) { return t; } };";

        let installed = store.install(manifest_json, script_code).expect("should install");
        assert_eq!(installed.id, "mock_custom");
        assert_eq!(store.get("mock_custom").unwrap().manifest.name, "Mock Custom");

        // Test toggle
        let toggled = store.toggle_enabled("mock_custom", false).expect("should toggle");
        assert!(!toggled);
        assert!(!store.get("mock_custom").unwrap().manifest.enabled);

        // Test delete
        store.delete("mock_custom").expect("should delete");
        assert!(store.get("mock_custom").is_none());

        let _ = fs::remove_dir_all(temp_dir);
    }
}
