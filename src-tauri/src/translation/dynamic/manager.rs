use crate::dynamic_extensions::{
    default_extensions_dir as resolve_default_dir,
    project_extensions_dir as resolve_project_dir,
    DynamicExtensionInfo, DynamicExtensionStore, LoadedDynamicExtension,
};
use super::engine::DynamicScriptEngine;
use std::path::PathBuf;
use std::sync::OnceLock;

pub struct DynamicTranslatorManager {
    store: DynamicExtensionStore,
    engine: DynamicScriptEngine,
    client: reqwest::Client,
}

static MANAGER: OnceLock<DynamicTranslatorManager> = OnceLock::new();

pub fn default_extensions_dir() -> PathBuf {
    resolve_default_dir("translators")
}

pub fn project_extensions_dir() -> Option<PathBuf> {
    resolve_project_dir("translators")
}

impl DynamicTranslatorManager {
    pub fn init_with_dir(dir: PathBuf) -> Result<Self, String> {
        let store = DynamicExtensionStore::new("translators", dir);
        let engine = DynamicScriptEngine::new();
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(20))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        Ok(Self {
            store,
            engine,
            client,
        })
    }

    pub fn get_translator(&self, id: &str) -> Option<LoadedDynamicExtension> {
        self.store.get(id)
    }

    pub fn list(&self) -> Vec<DynamicExtensionInfo> {
        self.store.list()
    }

    pub fn toggle_enabled(&self, id: &str, enabled: bool) -> Result<bool, String> {
        self.store.toggle_enabled(id, enabled)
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

    pub fn reload(&self) -> Result<usize, String> {
        self.store.reload()
    }

    pub async fn translate(
        &self,
        id: &str,
        text: &str,
        from_lang: &str,
        to_lang: &str,
    ) -> Result<String, String> {
        self.translate_with_config(id, text, from_lang, to_lang, None)
            .await
    }

    pub async fn translate_with_config(
        &self,
        id: &str,
        text: &str,
        from_lang: &str,
        to_lang: &str,
        plugin_config: Option<serde_json::Value>,
    ) -> Result<String, String> {
        let provider = self
            .get_translator(id)
            .ok_or_else(|| format!("Nie znaleziono wtyczki tłumacza o ID '{id}'"))?;

        if !provider.manifest.enabled {
            return Err(format!("Wtyczka tłumacza '{}' jest wyłączona", provider.manifest.name));
        }

        self.engine
            .execute_translate_with_config(
                provider.script_code,
                text.to_string(),
                from_lang.to_string(),
                to_lang.to_string(),
                self.client.clone(),
                plugin_config,
            )
            .await
    }
}

pub fn get_manager() -> &'static DynamicTranslatorManager {
    MANAGER.get_or_init(|| {
        let dir = default_extensions_dir();
        DynamicTranslatorManager::init_with_dir(dir)
            .expect("Inicjalizacja DynamicTranslatorManager nie powiodła się")
    })
}

pub fn get_dynamic_translators() -> Vec<DynamicExtensionInfo> {
    get_manager().list()
}

pub fn reload_dynamic_translators() -> Result<usize, String> {
    get_manager().reload()
}

pub fn toggle_dynamic_translator(id: &str, enabled: bool) -> Result<bool, String> {
    get_manager().toggle_enabled(id, enabled)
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
        let mgr = DynamicTranslatorManager::init_with_dir(temp_dir.clone()).unwrap();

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

        let _ = std::fs::remove_dir_all(temp_dir);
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

        let _ = std::fs::remove_dir_all(&temp_dir);
    }

    #[tokio::test]
    async fn test_bundled_keyed_extensions_validate_missing_keys_and_parse_in_quickjs() {
        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let temp_dir = std::env::temp_dir().join(format!("test_ext_keys_{nonce}"));
        let mgr = DynamicTranslatorManager::init_with_dir(temp_dir.clone()).unwrap();

        for (id, expected_substr) in [
            ("gemini", "Brak klucza API Google Gemini"),
            ("niutrans", "Brak klucza API NiuTrans"),
            ("caiyun", "Brak tokenu API Caiyun"),
        ] {
            let err = mgr
                .translate_with_config(id, "Hello", "en", "pl", None)
                .await
                .expect_err(&format!("{id} without key should return clear error"));
            assert!(
                err.contains(expected_substr),
                "Expected '{expected_substr}' for {id}, got: {err}"
            );
        }

        // Verify configSchema loaded from manifest.json
        let gem = mgr.list().into_iter().find(|e| e.id == "gemini").unwrap();
        assert!(
            gem.config_schema.as_ref().map(|s| !s.is_empty()).unwrap_or(false),
            "gemini manifest should expose configSchema"
        );

        let _ = std::fs::remove_dir_all(&temp_dir);
    }
}
