use std::process::Command;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Strips Windows verbatim/UNC path prefixes (`\\?\` or `//?/`) when present.
pub(crate) fn strip_verbatim_path_prefix(raw: &str) -> &str {
    raw.strip_prefix(r"\\?\")
        .or_else(|| raw.strip_prefix("//?/"))
        .unwrap_or(raw)
}

/// Build a subprocess `Command` that does not flash a console window on Windows.
pub(crate) fn background_command(program: &str) -> Command {
    #[cfg_attr(not(target_os = "windows"), allow(unused_mut))]
    let mut command = Command::new(program);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
}

/// Build a subprocess `Command` from an OS path without flashing a console window on Windows.
pub(crate) fn background_path_command(program: &std::path::Path) -> Command {
    #[cfg_attr(not(target_os = "windows"), allow(unused_mut))]
    let mut command = Command::new(program);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
}

pub(crate) fn command_succeeds(program: &str, args: &[&str]) -> bool {
    background_command(program)
        .args(args)
        .output()
        .map(|output| output.status.success())
        .unwrap_or(false)
}

pub(crate) fn unix_timestamp() -> String {
    format!(
        "unix:{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|duration| duration.as_secs())
            .unwrap_or_default()
    )
}

pub(crate) fn unix_timestamp_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

/// Atomically replaces `dst` with `src`, removing any existing `dst` first on Windows.
pub(crate) fn replace_file_atomically(
    src: &std::path::Path,
    dst: &std::path::Path,
) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    if dst.exists() {
        let _ = std::fs::remove_file(dst);
    }
    std::fs::rename(src, dst).map_err(|e| format!("Failed finalizing {}: {e}", dst.display()))
}

/// Async counterpart to `replace_file_atomically` for streaming downloads.
pub(crate) async fn replace_file_atomically_async(
    src: &std::path::Path,
    dst: &std::path::Path,
) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    if dst.exists() {
        let _ = tokio::fs::remove_file(dst).await;
    }
    tokio::fs::rename(src, dst)
        .await
        .map_err(|e| format!("Failed finalizing {}: {e}", dst.display()))
}

/// Atomically writes `bytes` to `path` via a sibling `.tmp` file (removing any existing
/// target first on Windows so `rename` succeeds reliably).
pub(crate) fn atomic_write_bytes(path: &std::path::Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent()
        && !parent.as_os_str().is_empty()
    {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Failed creating parent directory {}: {e}", parent.display()))?;
    }
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .filter(|e| !e.is_empty())
        .unwrap_or("dat");
    let tmp_path = path.with_extension(format!("{ext}.tmp"));
    std::fs::write(&tmp_path, bytes)
        .map_err(|e| format!("Failed writing temp file {}: {e}", tmp_path.display()))?;
    replace_file_atomically(&tmp_path, path)
}

/// Recursively calculates byte size of a file or directory, optionally bounded by `max_depth`.
pub(crate) fn dir_size_bytes_bounded(path: &std::path::Path, max_depth: Option<u8>) -> u64 {
    if path.is_file() {
        return path.metadata().map(|m| m.len()).unwrap_or(0);
    }
    if max_depth == Some(0) || !path.is_dir() {
        return 0;
    }
    let next_depth = max_depth.map(|d| d.saturating_sub(1));
    let Ok(entries) = std::fs::read_dir(path) else {
        return 0;
    };
    let mut total = 0u64;
    for entry in entries.flatten() {
        let child = entry.path();
        if child.is_file() {
            total = total.saturating_add(entry.metadata().map(|m| m.len()).unwrap_or(0));
        } else if child.is_dir() {
            total = total.saturating_add(dir_size_bytes_bounded(&child, next_depth));
        }
    }
    total
}

#[cfg(test)]
mod tests {
    use super::{command_succeeds, strip_verbatim_path_prefix, unix_timestamp};

    #[test]
    fn strips_verbatim_path_prefixes() {
        assert_eq!(strip_verbatim_path_prefix(r"\\?\C:\foo\bar"), r"C:\foo\bar");
        assert_eq!(strip_verbatim_path_prefix("//?/C:/foo/bar"), "C:/foo/bar");
        assert_eq!(strip_verbatim_path_prefix(r"C:\foo\bar"), r"C:\foo\bar");
    }

    #[test]
    fn reports_success_and_failure() {
        assert!(command_succeeds("rustc", &["--version"]));
        assert!(!command_succeeds(
            "visiglot_command_that_does_not_exist",
            &["--version"]
        ));
    }

    #[test]
    fn timestamp_uses_unix_seconds() {
        let timestamp = unix_timestamp();
        let seconds = timestamp
            .strip_prefix("unix:")
            .and_then(|value| value.parse::<u64>().ok());

        assert!(seconds.is_some());
    }

    #[test]
    fn atomic_write_bytes_creates_and_overwrites_target_file() {
        let dir =
            std::env::temp_dir().join(format!("visiglot_atomic_write_{}", uuid::Uuid::new_v4()));
        let target = dir.join("sample.json");

        super::atomic_write_bytes(&target, br#"{"v":1}"#).unwrap();
        assert_eq!(std::fs::read(&target).unwrap(), br#"{"v":1}"#);

        super::atomic_write_bytes(&target, br#"{"v":2}"#).unwrap();
        assert_eq!(std::fs::read(&target).unwrap(), br#"{"v":2}"#);

        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn replace_file_atomically_async_overwrites_existing_file() {
        let dir =
            std::env::temp_dir().join(format!("visiglot_atomic_async_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let src = dir.join("incoming.part");
        let dst = dir.join("final.dat");
        std::fs::write(&dst, b"old").unwrap();
        std::fs::write(&src, b"new").unwrap();

        super::replace_file_atomically_async(&src, &dst)
            .await
            .unwrap();
        assert!(!src.exists());
        assert_eq!(std::fs::read(&dst).unwrap(), b"new");

        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn dir_size_bytes_bounded_respects_depth_limits() {
        let dir = std::env::temp_dir().join(format!("visiglot_dir_size_{}", uuid::Uuid::new_v4()));
        let nested = dir.join("a").join("b");
        std::fs::create_dir_all(&nested).unwrap();
        std::fs::write(dir.join("root.bin"), b"123").unwrap();
        std::fs::write(dir.join("a").join("mid.bin"), b"12345").unwrap();
        std::fs::write(nested.join("deep.bin"), b"1234567").unwrap();

        assert_eq!(super::dir_size_bytes_bounded(&dir, Some(0)), 0);
        assert_eq!(super::dir_size_bytes_bounded(&dir, Some(1)), 3);
        assert_eq!(super::dir_size_bytes_bounded(&dir, Some(2)), 8);
        assert_eq!(super::dir_size_bytes_bounded(&dir, None), 15);
        assert_eq!(
            super::dir_size_bytes_bounded(&dir.join("root.bin"), Some(0)),
            3
        );

        let _ = std::fs::remove_dir_all(dir);
    }
}
