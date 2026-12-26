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
    #[serde(default, alias = "config_schema")]
    pub config_schema: Option<Vec<serde_json::Value>>,
    #[serde(default)]
    pub permissions: Option<Vec<String>>,
    #[serde(default)]
    pub manifest_uri: Option<String>,
    #[serde(default)]
    pub payload: Option<String>,
    #[serde(default, alias = "payload_uri", alias = "payloadURI")]
    pub payload_uri: Option<String>,
    #[serde(default)]
    pub specialization: Option<String>,
    #[serde(default)]
    pub highlights: Option<Vec<String>>,
    #[serde(default, alias = "pro_tip", alias = "proTip")]
    pub pro_tip: Option<String>,
    #[serde(default, alias = "best_for", alias = "bestFor")]
    pub best_for: Option<Vec<String>>,
    #[serde(default)]
    pub weaknesses: Option<Vec<String>>,
    #[serde(default, alias = "execution_type", alias = "executionType")]
    pub execution_type: Option<String>,
    #[serde(default, alias = "category_label", alias = "categoryLabel")]
    pub category_label: Option<String>,
    #[serde(
        default,
        alias = "recommended_use_cases",
        alias = "recommendedUseCases"
    )]
    pub recommended_use_cases: Option<Vec<String>>,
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
    #[serde(default, alias = "config_schema")]
    pub config_schema: Option<Vec<serde_json::Value>>,
    #[serde(default)]
    pub permissions: Option<Vec<String>>,
    #[serde(default)]
    pub manifest_uri: Option<String>,
    #[serde(default)]
    pub specialization: Option<String>,
    #[serde(default)]
    pub highlights: Option<Vec<String>>,
    #[serde(default)]
    pub pro_tip: Option<String>,
    #[serde(default)]
    pub best_for: Option<Vec<String>>,
    #[serde(default)]
    pub weaknesses: Option<Vec<String>>,
    #[serde(default)]
    pub execution_type: Option<String>,
    #[serde(default)]
    pub category_label: Option<String>,
    #[serde(
        default,
        alias = "recommended_use_cases",
        alias = "recommendedUseCases"
    )]
    pub recommended_use_cases: Option<Vec<String>>,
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
            manifest_uri: manifest.manifest_uri.clone(),
            specialization: manifest.specialization.clone(),
            highlights: manifest.highlights.clone(),
            pro_tip: manifest.pro_tip.clone(),
            best_for: manifest.best_for.clone(),
            weaknesses: manifest.weaknesses.clone(),
            execution_type: manifest.execution_type.clone(),
            category_label: manifest.category_label.clone(),
            recommended_use_cases: manifest.recommended_use_cases.clone(),
            path: path.to_string_lossy().to_string(),
        }
    }
}
