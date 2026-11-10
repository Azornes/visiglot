use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DynamicExtensionManifest {
    pub id: String,
    pub name: String,
    #[serde(default = "default_version")]
    pub version: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub author: Option<String>,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_priority")]
    pub priority: i32,
    #[serde(default)]
    pub supported_languages: Option<Vec<String>>,
    #[serde(default)]
    pub config_schema: Option<Vec<serde_json::Value>>,
    #[serde(default)]
    pub permissions: Option<Vec<String>>,
}

fn default_version() -> String {
    "1.0.0".to_string()
}

fn default_true() -> bool {
    true
}

fn default_priority() -> i32 {
    100
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DynamicExtensionInfo {
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: Option<String>,
    pub author: Option<String>,
    pub enabled: bool,
    pub priority: i32,
    pub supported_languages: Option<Vec<String>>,
    #[serde(default)]
    pub config_schema: Option<Vec<serde_json::Value>>,
    #[serde(default)]
    pub permissions: Option<Vec<String>>,
    pub path: String,
}

impl DynamicExtensionInfo {
    pub fn from_manifest(manifest: &DynamicExtensionManifest, path: &Path) -> Self {
        Self {
            id: manifest.id.clone(),
            name: manifest.name.clone(),
            version: manifest.version.clone(),
            description: manifest.description.clone(),
            author: manifest.author.clone(),
            enabled: manifest.enabled,
            priority: manifest.priority,
            supported_languages: manifest.supported_languages.clone(),
            config_schema: manifest.config_schema.clone(),
            permissions: manifest.permissions.clone(),
            path: path.to_string_lossy().to_string(),
        }
    }
}
