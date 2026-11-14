use crate::dynamic_extensions::{
    default_extensions_dir as resolve_default_dir,
    project_extensions_dir as resolve_project_dir,
    DynamicExtensionInfo, DynamicExtensionManager, LoadedDynamicExtension,
};
use super::engine::DynamicOcrScriptEngine;
use base64::Engine;
use std::path::PathBuf;
use std::sync::OnceLock;

pub struct DynamicOcrManager {
    inner: DynamicExtensionManager<DynamicOcrScriptEngine>,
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
        let inner = DynamicExtensionManager::init_with_dir("ocr", dir, 30)?;
        Ok(Self { inner })
    }

    pub fn get_provider(&self, id: &str) -> Option<LoadedDynamicExtension> {
        self.inner.get_provider(id)
    }

    pub fn get_enabled_providers(&self) -> Vec<LoadedDynamicExtension> {
        self.inner.get_enabled_providers()
    }

    pub fn list(&self) -> Vec<DynamicExtensionInfo> {
        self.inner.list()
    }

    pub fn toggle_enabled(&self, id: &str, enabled: bool) -> Result<bool, String> {
        self.inner.toggle_enabled(id, enabled)
    }

    pub fn reload(&self) -> Result<usize, String> {
        self.inner.reload()
    }

    pub async fn recognize(
        &self,
        id: &str,
        image_bytes: &[u8],
        lang: &str,
    ) -> Result<String, String> {
        self.recognize_with_config(id, image_bytes, lang, None).await
    }

    pub async fn recognize_with_config(
        &self,
        id: &str,
        image_bytes: &[u8],
        lang: &str,
        plugin_config: Option<serde_json::Value>,
    ) -> Result<String, String> {
        let provider = self
            .get_provider(id)
            .ok_or_else(|| format!("Nie znaleziono wtyczki OCR o ID '{id}'"))?;

        if !provider.manifest.enabled {
            return Err(format!("Wtyczka OCR '{}' jest wyłączona", provider.manifest.name));
        }

        let base64_image = prepare_image_for_ocr(image_bytes);

        self.inner
            .engine()
            .execute_recognize_with_config(
                provider.script_code,
                base64_image,
                lang.to_string(),
                self.inner.client().clone(),
                plugin_config,
            )
            .await
    }
}

pub fn prepare_image_for_ocr(image_bytes: &[u8]) -> String {
    // Jeśli obrazek jest mniejszy niż 1.5MB, nie ma potrzeby rekompresji
    if image_bytes.len() <= 1_500_000 {
        return base64::engine::general_purpose::STANDARD.encode(image_bytes);
    }

    // Dla bardzo dużych zrzutów ekranu (np. 4K, 5120x1440 Ultrawide),
    // rekompresja do formatu JPEG (jakość 85) zmniejsza rozmiar z 20MB do kilkuset KB,
    // zachowując oryginalne wymiary pikseli (1:1 współrzędne ramki) i dramatycznie
    // przyspieszając wysyłkę do chmury (z 30s do 0.2s), zapobiegając timeoutom HTTP.
    if let Ok(img) = image::load_from_memory(image_bytes) {
        let mut jpeg_bytes = Vec::new();
        let mut encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpeg_bytes, 85);
        if encoder.encode_image(&img).is_ok() && !jpeg_bytes.is_empty() {
            log::info!(
                "[DynamicOcrManager] Zoptymalizowano obraz OCR z {} KB do {} KB (JPEG 85%)",
                image_bytes.len() / 1024,
                jpeg_bytes.len() / 1024
            );
            return base64::engine::general_purpose::STANDARD.encode(&jpeg_bytes);
        }
    }

    base64::engine::general_purpose::STANDARD.encode(image_bytes)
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
    get_manager().reload()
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
        let mgr = DynamicOcrManager::init_with_dir(temp_dir.clone()).unwrap();

        assert!(
            mgr.get_provider("google_vision_free").is_some(),
            "Wtyczka 'google_vision_free' powinna zostać odnaleziona"
        );
        assert!(
            mgr.get_provider("ocr_space").is_some(),
            "Wtyczka 'ocr_space' powinna zostać odnaleziona"
        );

        let _ = std::fs::remove_dir_all(temp_dir);
    }
}
