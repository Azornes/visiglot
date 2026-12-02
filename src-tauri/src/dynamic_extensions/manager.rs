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

    pub fn get_enabled_provider(
        &self,
        id: &str,
        kind_label: &str,
    ) -> Result<LoadedDynamicExtension, String> {
        let provider = self
            .get_provider(id)
            .ok_or_else(|| format!("Nie znaleziono wtyczki {kind_label} o ID '{id}'"))?;

        if !provider.manifest.enabled {
            return Err(format!(
                "Wtyczka {kind_label} '{}' jest wyłączona",
                provider.manifest.name
            ));
        }

        Ok(provider)
    }

    pub fn resolve_provider_name(&self, id: &str) -> String {
        self.get_provider(id)
            .map(|p| p.manifest.name)
            .unwrap_or_else(|| id.to_string())
    }

    pub fn is_provider_enabled(&self, id: &str) -> bool {
        self.get_provider(id)
            .map(|p| p.manifest.enabled)
            .unwrap_or(false)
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

    pub fn engine(&self) -> &E {
        &self.engine
    }

    pub fn client(&self) -> &reqwest::Client {
        &self.client
    }
}

/// Generates the singleton wrapper, `Deref`, `init_with_dir`, `get_manager`, and
/// standard `list` / `reload` / `toggle` accessors for a dynamic extension category.
#[macro_export]
macro_rules! define_dynamic_extension_manager {
    (
        manager = $mgr:ident,
        engine = $eng:ty,
        category = $cat:literal,
        timeout_secs = $timeout:expr,
        init_err = $init_err:literal,
        list_fn = $list_fn:ident,
        reload_fn = $reload_fn:ident,
        toggle_fn = $toggle_fn:ident $(,)?
    ) => {
        pub struct $mgr {
            inner: $crate::dynamic_extensions::DynamicExtensionManager<$eng>,
        }

        impl ::std::ops::Deref for $mgr {
            type Target = $crate::dynamic_extensions::DynamicExtensionManager<$eng>;

            fn deref(&self) -> &Self::Target {
                &self.inner
            }
        }

        static MANAGER: ::std::sync::OnceLock<$mgr> = ::std::sync::OnceLock::new();

        pub fn default_extensions_dir() -> ::std::path::PathBuf {
            $crate::dynamic_extensions::default_extensions_dir($cat)
        }

        impl $mgr {
            pub fn init_with_dir(dir: ::std::path::PathBuf) -> Result<Self, String> {
                let inner = $crate::dynamic_extensions::DynamicExtensionManager::init_with_dir(
                    $cat,
                    dir,
                    $timeout,
                )?;
                Ok(Self { inner })
            }
        }

        pub fn get_manager() -> &'static $mgr {
            MANAGER.get_or_init(|| {
                let dir = default_extensions_dir();
                $mgr::init_with_dir(dir).expect($init_err)
            })
        }

        pub fn $list_fn() -> Vec<$crate::dynamic_extensions::DynamicExtensionInfo> {
            get_manager().list()
        }

        pub fn $reload_fn() -> Result<usize, String> {
            get_manager().reload()
        }

        pub fn $toggle_fn(id: &str, enabled: bool) -> Result<bool, String> {
            get_manager().toggle_enabled(id, enabled)
        }
    };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Default, Clone)]
    struct DummyEngine;

    #[test]
    fn test_dynamic_extension_manager_lifecycle() {
        let temp_dir = std::env::temp_dir().join(format!("visiglot_mgr_test_{}", uuid::Uuid::new_v4()));
        let plugin_dir = temp_dir.join("mock_plugin");
        let _ = std::fs::create_dir_all(&plugin_dir);

        let manifest = r#"{
            "id": "mock_plugin",
            "name": "Mock Plugin",
            "version": "1.0.0",
            "description": "Mock plugin description",
            "author": "Tester",
            "enabled": true
        }"#;
        let script = "export default { run() { return 'ok'; } };";
        std::fs::write(plugin_dir.join("manifest.json"), manifest).unwrap();
        std::fs::write(plugin_dir.join("provider.js"), script).unwrap();

        let mgr: DynamicExtensionManager<DummyEngine> =
            DynamicExtensionManager::init_with_dir("test_cat", temp_dir.clone(), 5).unwrap();

        assert_eq!(mgr.list().len(), 1);
        assert!(mgr.get_provider("mock_plugin").is_some());
        assert_eq!(mgr.get_enabled_providers().len(), 1);

        let toggled = mgr.toggle_enabled("mock_plugin", false).expect("Toggle should succeed");
        assert!(!toggled);
        assert_eq!(mgr.get_enabled_providers().len(), 0);

        let _ = std::fs::remove_dir_all(&temp_dir);
    }
}
