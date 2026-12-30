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
    crate::download_stream::ResilientDownloadClients::with_user_agent(
        user_agent,
        timeout_secs.map(std::time::Duration::from_secs),
    )
    .map(|clients| clients.primary)
}

pub(super) fn validate_http_plugin_url(raw_url: &str) -> Result<&str, String> {
    let trimmed = raw_url.trim();
    if !trimmed.starts_with("http://") && !trimmed.starts_with("https://") {
        return Err("Adres URL musi zaczynać się od http:// lub https://".to_string());
    }
    Ok(trimmed)
}

pub(super) fn sanitize_plugin_id(raw: &str) -> String {
    raw.trim()
        .to_lowercase()
        .chars()
        .filter(|c| c.is_alphanumeric() || *c == '_')
        .collect()
}

pub(super) fn resolve_extension_base_dir(is_ocr: bool) -> std::path::PathBuf {
    let subfolder = if is_ocr { "ocr" } else { "translators" };
    crate::dynamic_extensions::project_extensions_dir(subfolder)
        .unwrap_or_else(|| crate::dynamic_extensions::default_extensions_dir(subfolder))
}

pub(super) fn detect_ocr_script_heuristic(lower_name: &str, bytes: &[u8]) -> bool {
    let preview = String::from_utf8_lossy(&bytes[..bytes.len().min(4096)]).to_lowercase();
    preview.contains("ocr") || preview.contains("recognize") || lower_name.contains("ocr")
}

pub(super) fn read_uploaded_or_local_bytes(
    source_path: Option<&str>,
    file_data: Option<Vec<u8>>,
    read_err_prefix: &str,
    missing_err: &str,
) -> Result<Vec<u8>, String> {
    if let Some(src) = source_path {
        let src_path = std::path::Path::new(src);
        if src_path.exists() {
            return std::fs::read(src_path).map_err(|e| format!("{}{}", read_err_prefix, e));
        }
    }
    file_data.ok_or_else(|| missing_err.to_string())
}

pub(super) async fn fetch_plugin_bytes_from_url(
    url: &str,
    user_agent: &str,
    timeout_secs: Option<u64>,
    send_err_prefix: &str,
    status_err_prefix: &str,
) -> Result<Vec<u8>, String> {
    let clients = crate::download_stream::ResilientDownloadClients::with_user_agent(
        user_agent,
        timeout_secs.map(std::time::Duration::from_secs),
    )?;
    crate::download_stream::download_url_bytes_resilient(&clients, url, url, Some(user_agent))
        .await
        .map_err(|err| {
            err.map_error(
                || format!("{send_err_prefix}Download cancelled"),
                |status| format!("{status_err_prefix}{status}"),
                |message| format!("{send_err_prefix}{message}"),
            )
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_compare_semver_ordering() {
        assert_eq!(compare_semver("1.0.0", "1.0.0"), std::cmp::Ordering::Equal);
        assert_eq!(
            compare_semver("1.1.0", "1.0.0"),
            std::cmp::Ordering::Greater
        );
        assert_eq!(compare_semver("1.0.0", "1.1.0"), std::cmp::Ordering::Less);
        assert_eq!(
            compare_semver("2.0.0", "1.9.9"),
            std::cmp::Ordering::Greater
        );
        assert_eq!(
            compare_semver("1.0.1", "1.0.0"),
            std::cmp::Ordering::Greater
        );
        assert_eq!(compare_semver("1.0", "1.0.0"), std::cmp::Ordering::Equal);
        assert_eq!(
            compare_semver("v2.0.0", "1.9.9"),
            std::cmp::Ordering::Greater
        );
        assert_eq!(
            compare_semver("1.2.0-beta", "1.2.0"),
            std::cmp::Ordering::Less
        );
        assert_eq!(
            compare_semver("1.2.0-beta.2", "1.2.0-beta.10"),
            std::cmp::Ordering::Less
        );
        assert_eq!(
            compare_semver("1.2.0+build.5", "1.2.0"),
            std::cmp::Ordering::Equal
        );
    }

    #[tokio::test]
    async fn test_export_plugin_bundle_nonexistent() {
        let res = export_plugin_bundle("nonexistent_plugin_xyz123".to_string(), None).await;
        assert!(res.is_err());
        assert!(
            res.unwrap_err()
                .contains("Nie znaleziono katalogu dynamicznej wtyczki")
        );
    }

    #[tokio::test]
    async fn test_export_plugin_bundle_blocks_path_traversal() {
        for malicious in [
            "../secret",
            "../../etc",
            "..\\windows",
            "sub/dir",
            "C:\\Windows",
            "   ",
        ] {
            let res = export_plugin_bundle(malicious.to_string(), None).await;
            assert!(
                res.is_err(),
                "expected traversal id {malicious:?} to be rejected"
            );
        }
    }

    #[test]
    fn test_build_scaffold_files_escapes_json_and_js_safely() {
        let tricky_name = "My \"Quoted\" \\ `Plugin`\nLine2";
        let tricky_author = "Jane \"Dev\"\\O'Brien\nCorp";
        let (manifest_raw, script_raw) = install::build_scaffold_files(
            "translator",
            "tricky_id",
            tricky_name,
            Some(tricky_author),
        );
        let parsed: serde_json::Value = serde_json::from_str(&manifest_raw)
            .expect("scaffolded manifest must be valid JSON even with quotes/backslashes/newlines");
        assert_eq!(parsed["id"], "tricky_id");
        assert_eq!(parsed["name"], tricky_name);
        assert_eq!(parsed["author"], tricky_author);
        assert!(
            script_raw.contains("const PLUGIN_NAME = \"My \\\"Quoted\\\" \\\\ `Plugin`\\nLine2\";")
        );
    }

    #[tokio::test]
    async fn test_scaffold_and_install_plugin_validation_errors() {
        let empty_id_res = scaffold_dynamic_extension(
            "translator".to_string(),
            "---".to_string(),
            "Test".to_string(),
            None,
        )
        .await;
        assert!(empty_id_res.is_err());
        assert!(empty_id_res.unwrap_err().contains("nie może być pusty"));

        let bad_ext =
            install_plugin_file("plugin.txt".to_string(), Some(b"hello".to_vec()), None).await;
        assert!(bad_ext.is_err());
        assert!(
            bad_ext
                .unwrap_err()
                .contains(&format!("{}, .js lub .json", std::env::consts::DLL_SUFFIX))
        );

        let missing_js = install_plugin_file("demo.js".to_string(), None, None).await;
        assert!(missing_js.is_err());
        assert!(missing_js.unwrap_err().contains("Brak danych"));

        let missing_json_id = install_plugin_file(
            "bundle.json".to_string(),
            Some(br#"{"name":"NoId"}"#.to_vec()),
            None,
        )
        .await;
        assert!(missing_json_id.is_err());
        assert!(
            missing_json_id
                .unwrap_err()
                .contains("brak wymaganego identyfikatora")
        );

        let bad_url = install_plugin_from_url("ftp://example.com/plugin.js".to_string()).await;
        assert!(bad_url.is_err());
        assert!(bad_url.unwrap_err().contains("http:// lub https://"));

        let bad_payload_uri = install_plugin_file(
            "bundle.json".to_string(),
            Some(br#"{"id":"evil_uri","payloadUri":"file:///etc/passwd"}"#.to_vec()),
            None,
        )
        .await;
        assert!(bad_payload_uri.is_err());
        assert!(
            bad_payload_uri
                .unwrap_err()
                .contains("http:// lub https://")
        );
        assert!(
            !resolve_extension_base_dir(false).join("evil_uri").exists(),
            "Rejected payloadUri must not leave an empty plugin directory behind"
        );

        let bad_manifest_update =
            update_plugin_from_manifest("ftp://example.com/manifest.json".to_string()).await;
        assert!(bad_manifest_update.is_err());
        assert!(
            bad_manifest_update
                .unwrap_err()
                .contains("http:// lub https://")
        );
    }

    #[test]
    fn test_normalize_github_blob_url_rewrites_only_github_host_and_first_blob() {
        assert_eq!(
            install::normalize_github_blob_url(
                "https://github.com/Azornes/visiglot/blob/main/extensions/demo.js"
            ),
            "https://raw.githubusercontent.com/Azornes/visiglot/main/extensions/demo.js"
        );
        assert_eq!(
            install::normalize_github_blob_url(
                "https://github.com/user/repo/blob/main/blob/demo.js"
            ),
            "https://raw.githubusercontent.com/user/repo/main/blob/demo.js"
        );
        assert_eq!(
            install::normalize_github_blob_url(
                "https://evil.example/a?ref=github.com/u/r/blob/main/x.js"
            ),
            "https://evil.example/a?ref=github.com/u/r/blob/main/x.js"
        );
    }

    #[test]
    fn test_sanitize_plugin_id_and_heuristics() {
        assert_eq!(sanitize_plugin_id("  My-Custom_OCR 1! "), "mycustom_ocr1");
        assert_eq!(sanitize_plugin_id("---"), "");

        assert!(detect_ocr_script_heuristic(
            "my_ocr.js",
            b"export default {}"
        ));
        assert!(detect_ocr_script_heuristic(
            "vision.js",
            b"export default { async recognize(img) {} }"
        ));
        assert!(!detect_ocr_script_heuristic(
            "deepl_custom.js",
            b"export default { async translate(text) {} }"
        ));

        let ocr_dir = resolve_extension_base_dir(true);
        let tr_dir = resolve_extension_base_dir(false);
        assert!(ocr_dir.ends_with("ocr"));
        assert!(tr_dir.ends_with("translators"));

        let dir = tempfile::tempdir().unwrap();
        let file_path = dir.path().join("plugin.js");
        std::fs::write(&file_path, b"from_disk").unwrap();
        let read_local = read_uploaded_or_local_bytes(
            Some(file_path.to_str().unwrap()),
            Some(b"from_upload".to_vec()),
            "err: ",
            "missing",
        )
        .unwrap();
        assert_eq!(read_local, b"from_disk");

        let read_fallback = read_uploaded_or_local_bytes(
            Some(dir.path().join("nonexistent.js").to_str().unwrap()),
            Some(b"from_upload".to_vec()),
            "err: ",
            "missing",
        )
        .unwrap();
        assert_eq!(read_fallback, b"from_upload");

        let read_err =
            read_uploaded_or_local_bytes(None, None, "err: ", "Brak danych").unwrap_err();
        assert_eq!(read_err, "Brak danych");
    }

    #[tokio::test]
    async fn test_fetch_plugin_bytes_from_url_validates_http_status() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        use tokio::net::TcpListener;

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        tokio::spawn(async move {
            for _ in 0..2 {
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut buf = [0u8; 1024];
                let n = socket.read(&mut buf).await.unwrap_or(0);
                let req = String::from_utf8_lossy(&buf[..n]);
                let resp = if req.starts_with("GET /ok") {
                    "HTTP/1.1 200 OK\r\nContent-Length: 9\r\nConnection: close\r\n\r\nexport {}"
                } else {
                    "HTTP/1.1 404 Not Found\r\nContent-Length: 9\r\nConnection: close\r\n\r\nnot found"
                };
                let _ = socket.write_all(resp.as_bytes()).await;
                let _ = socket.flush().await;
            }
        });

        let ok = fetch_plugin_bytes_from_url(
            &format!("http://{addr}/ok"),
            "Visiglot-Test/1.0",
            Some(5),
            "send: ",
            "status: ",
        )
        .await
        .unwrap();
        assert_eq!(ok, b"export {}");

        let err = fetch_plugin_bytes_from_url(
            &format!("http://{addr}/missing"),
            "Visiglot-Test/1.0",
            Some(5),
            "send: ",
            "status: ",
        )
        .await
        .unwrap_err();
        assert!(err.starts_with("status: 404"));
        assert!(build_plugin_http_client("Visiglot-Test/1.0", Some(5)).is_ok());
        assert!(build_plugin_http_client("Visiglot-Test/1.0", None).is_ok());
    }
}
