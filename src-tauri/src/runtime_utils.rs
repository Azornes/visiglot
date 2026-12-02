use std::process::Command;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Build a subprocess `Command` that does not flash a console window on Windows.
pub(crate) fn background_command(program: &str) -> Command {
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
    #[cfg(target_os = "windows")]
    if path.exists() {
        let _ = std::fs::remove_file(path);
    }
    std::fs::rename(&tmp_path, path)
        .map_err(|e| format!("Failed finalizing {}: {e}", path.display()))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{command_succeeds, unix_timestamp};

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
        let dir = std::env::temp_dir().join(format!(
            "visiglot_atomic_write_{}",
            uuid::Uuid::new_v4()
        ));
        let target = dir.join("sample.json");

        super::atomic_write_bytes(&target, br#"{"v":1}"#).unwrap();
        assert_eq!(std::fs::read(&target).unwrap(), br#"{"v":1}"#);

        super::atomic_write_bytes(&target, br#"{"v":2}"#).unwrap();
        assert_eq!(std::fs::read(&target).unwrap(), br#"{"v":2}"#);

        let _ = std::fs::remove_dir_all(dir);
    }
}
