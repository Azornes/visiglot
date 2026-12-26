//! SHA-256 integrity verification and HTTP Range resume helpers
//! for large OCR/TTS/MT model downloads.

use sha2::{Digest, Sha256};
use std::fmt::Write as _;
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};

fn format_digest_hex(digest: &[u8]) -> String {
    let mut out = String::with_capacity(digest.len() * 2);
    for byte in digest {
        let _ = write!(&mut out, "{:02x}", byte);
    }
    out
}

pub fn sha256_bytes(data: &[u8]) -> String {
    format_digest_hex(&Sha256::digest(data))
}

pub fn sha256_file(path: &Path) -> io::Result<String> {
    let mut file = File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(format_digest_hex(&hasher.finalize()))
}

/// Resolves the temporary `.part` path used for resumable HTTP Range downloads.
pub fn resolve_part_path(target: &Path) -> PathBuf {
    let mut os = target.as_os_str().to_os_string();
    os.push(".part");
    PathBuf::from(os)
}

/// Returns the byte offset of an existing `.part` file for `Range: bytes=<offset>-`.
pub fn compute_resume_offset(part_path: &Path) -> u64 {
    fs::metadata(part_path)
        .ok()
        .filter(|m| m.is_file())
        .map(|m| m.len())
        .unwrap_or(0)
}

/// Parses the total byte size from an HTTP `Content-Range: bytes start-end/total` header.
pub fn parse_content_range_total(header_val: &str) -> Option<u64> {
    let slash_idx = header_val.rfind('/')?;
    let total_str = header_val[slash_idx + 1..].trim();
    if total_str == "*" || total_str.is_empty() {
        return None;
    }
    total_str.parse::<u64>().ok().filter(|&n| n > 0)
}

/// Verifies an optional expected SHA-256 hex digest (case-insensitive) against a downloaded file.
pub fn verify_file_sha256(path: &Path, expected_hex: Option<&str>) -> Result<String, String> {
    let actual = sha256_file(path).map_err(|e| format!("SHA-256 read error: {}", e))?;
    if let Some(expected) = expected_hex {
        let norm_expected = expected.trim().to_lowercase();
        if !norm_expected.is_empty() && actual != norm_expected {
            return Err(format!(
                "SHA-256 checksum mismatch for {} (expected {}, got {})",
                path.display(),
                norm_expected,
                actual
            ));
        }
    }
    Ok(actual)
}

/// Verifies a `.part` file (optional SHA-256) and atomically promotes it to `final_target`.
pub fn verify_and_commit_part(
    part_path: &Path,
    final_target: &Path,
    expected_sha256: Option<&str>,
) -> Result<String, String> {
    let digest = verify_file_sha256(part_path, expected_sha256)?;
    crate::runtime_utils::replace_file_atomically(part_path, final_target)?;
    Ok(digest)
}

/// Optional sidecar `.sha256` verification or manifest lookup for known pinned binary assets.
pub fn read_sidecar_sha256(target: &Path) -> Option<String> {
    let mut os = target.as_os_str().to_os_string();
    os.push(".sha256");
    let sidecar = PathBuf::from(os);
    let content = fs::read_to_string(sidecar).ok()?;
    let token = content.split_whitespace().next()?.trim().to_lowercase();
    if token.len() == 64 && token.chars().all(|c| c.is_ascii_hexdigit()) {
        Some(token)
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sha256_matches_nist_test_vectors() {
        assert_eq!(
            sha256_bytes(b""),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
        assert_eq!(
            sha256_bytes(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert_eq!(
            sha256_bytes(b"abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"),
            "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1"
        );
    }

    #[test]
    fn parses_content_range_headers_cleanly() {
        assert_eq!(
            parse_content_range_total("bytes 1024-2047/4096"),
            Some(4096)
        );
        assert_eq!(parse_content_range_total("bytes 0-99/*"), None);
        assert_eq!(parse_content_range_total("invalid"), None);
    }

    #[test]
    fn resolves_part_path_preserving_extension() {
        let p = resolve_part_path(Path::new("models/piper/pl_PL-gosia-medium.onnx"));
        assert_eq!(
            p,
            PathBuf::from("models/piper/pl_PL-gosia-medium.onnx.part")
        );
    }

    #[test]
    fn verify_and_commit_part_overwrites_existing_target() {
        let dir = tempfile::tempdir().unwrap();
        let part_path = dir.path().join("weights.onnx.part");
        let final_path = dir.path().join("weights.onnx");
        fs::write(&final_path, b"stale").unwrap();
        fs::write(&part_path, b"abc").unwrap();

        let digest = verify_and_commit_part(
            &part_path,
            &final_path,
            Some("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"),
        )
        .unwrap();
        assert_eq!(
            digest,
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert!(!part_path.exists());
        assert_eq!(fs::read(&final_path).unwrap(), b"abc");
    }
}
