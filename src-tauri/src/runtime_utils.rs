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
}
