pub mod health;
pub mod install;
pub mod marketplace;

pub use health::*;
pub use install::*;
pub use marketplace::*;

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
