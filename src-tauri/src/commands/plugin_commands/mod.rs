pub mod health;
pub mod install;
pub mod marketplace;

pub use health::*;
pub use install::*;
pub use marketplace::*;

pub(super) fn build_plugin_http_client(
    user_agent: &str,
    timeout_secs: Option<u64>,
) -> Result<reqwest::Client, String> {
    let mut builder = reqwest::Client::builder().user_agent(user_agent);
    if let Some(secs) = timeout_secs {
        builder = builder.timeout(std::time::Duration::from_secs(secs));
    }
    builder
        .build()
        .map_err(|e| format!("Błąd klienta HTTP: {}", e))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_compare_semver_ordering() {
        assert_eq!(compare_semver("1.0.0", "1.0.0"), std::cmp::Ordering::Equal);
        assert_eq!(compare_semver("1.1.0", "1.0.0"), std::cmp::Ordering::Greater);
        assert_eq!(compare_semver("1.0.0", "1.1.0"), std::cmp::Ordering::Less);
        assert_eq!(compare_semver("2.0.0", "1.9.9"), std::cmp::Ordering::Greater);
        assert_eq!(compare_semver("1.0.1", "1.0.0"), std::cmp::Ordering::Greater);
    }

    #[tokio::test]
    async fn test_export_plugin_bundle_nonexistent() {
        let res = export_plugin_bundle("nonexistent_plugin_xyz123".to_string(), None).await;
        assert!(res.is_err());
        assert!(res
            .unwrap_err()
            .contains("Nie znaleziono katalogu dynamicznej wtyczki"));
    }
}
