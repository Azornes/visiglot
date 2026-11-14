use super::loader::LoadedDynamicExtension;
use super::manifest::DynamicExtensionInfo;
use super::store::DynamicExtensionStore;
use std::path::PathBuf;

/// Unified manager for QuickJS-based dynamic extensions (OCR, Translators, etc.)
pub struct DynamicExtensionManager<E> {
    store: DynamicExtensionStore,
    engine: E,
    client: reqwest::Client,
}

impl<E: Default> DynamicExtensionManager<E> {
    pub fn init_with_dir(
        category: &'static str,
        dir: PathBuf,
        timeout_secs: u64,
    ) -> Result<Self, String> {
        let store = DynamicExtensionStore::new(category, dir);
        let engine = E::default();
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(timeout_secs))
            .danger_accept_invalid_certs(true)
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        Ok(Self {
            store,
            engine,
            client,
        })
    }

    pub fn get_provider(&self, id: &str) -> Option<LoadedDynamicExtension> {
        self.store.get(id)
    }

    pub fn get_enabled_providers(&self) -> Vec<LoadedDynamicExtension> {
        self.store.get_enabled()
    }

    pub fn list(&self) -> Vec<DynamicExtensionInfo> {
        self.store.list()
    }

    pub fn toggle_enabled(&self, id: &str, enabled: bool) -> Result<bool, String> {
        self.store.toggle_enabled(id, enabled)
    }

    pub fn reload(&self) -> Result<usize, String> {
        self.store.reload()
    }

    pub fn install(
        &self,
        manifest_json: &str,
        script_code: &str,
    ) -> Result<DynamicExtensionInfo, String> {
        self.store.install(manifest_json, script_code)
    }

    pub fn delete(&self, id: &str) -> Result<(), String> {
        self.store.delete(id)
    }

    pub fn store(&self) -> &DynamicExtensionStore {
        &self.store
    }

    pub fn engine(&self) -> &E {
        &self.engine
    }

    pub fn client(&self) -> &reqwest::Client {
        &self.client
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Default, Clone)]
    struct DummyEngine;

    #[test]
    fn test_dynamic_extension_manager_lifecycle() {
        let temp_dir = std::env::temp_dir().join(format!("visiglot_mgr_test_{}", uuid::Uuid::new_v4()));
        let _ = std::fs::create_dir_all(&temp_dir);

        let mgr: DynamicExtensionManager<DummyEngine> =
            DynamicExtensionManager::init_with_dir("test_cat", temp_dir.clone(), 5).unwrap();

        assert_eq!(mgr.list().len(), 0);

        let manifest = r#"{
            "id": "mock_plugin",
            "name": "Mock Plugin",
            "version": "1.0.0",
            "description": "Mock plugin description",
            "author": "Tester",
            "enabled": true
        }"#;
        let script = "export default { run() { return 'ok'; } };";

        let installed = mgr.install(manifest, script).expect("Install should succeed");
        assert_eq!(installed.id, "mock_plugin");
        assert_eq!(mgr.list().len(), 1);

        assert!(mgr.get_provider("mock_plugin").is_some());
        assert_eq!(mgr.get_enabled_providers().len(), 1);

        let toggled = mgr.toggle_enabled("mock_plugin", false).expect("Toggle should succeed");
        assert!(!toggled);
        assert_eq!(mgr.get_enabled_providers().len(), 0);

        let deleted = mgr.delete("mock_plugin");
        assert!(deleted.is_ok());
        assert_eq!(mgr.list().len(), 0);

        let _ = std::fs::remove_dir_all(&temp_dir);
    }
}
