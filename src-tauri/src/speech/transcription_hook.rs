//! Optional user transcription hook: `<app_data_dir>/hooks/transcription`
//! (on Windows also checks `transcription.exe`, `transcription.cmd`, or `transcription.bat`).
//! Receives the finalized transcript on stdin and returns the text to paste on stdout.
//! Fails open cleanly: missing hook, timeout (30s), or non-zero exit keeps the original text.

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use tokio::io::AsyncWriteExt;
use tokio::process::Command;

/// Hung hooks are killed so dictation never stays stuck in "transcribing".
const HOOK_TIMEOUT: Duration = Duration::from_secs(30);

fn resolve_hook_path(app_data_dir: &Path) -> Option<PathBuf> {
    let hooks_dir = app_data_dir.join("hooks");
    #[cfg(windows)]
    let candidates = [
        "transcription",
        "transcription.exe",
        "transcription.cmd",
        "transcription.bat",
    ];
    #[cfg(not(windows))]
    let candidates = ["transcription"];

    for name in candidates {
        let candidate = hooks_dir.join(name);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

fn build_hook_command(hook: &Path) -> Command {
    #[cfg(windows)]
    {
        let ext = hook
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_ascii_lowercase());
        if matches!(ext.as_deref(), Some("cmd" | "bat")) {
            let mut cmd = Command::new("cmd.exe");
            cmd.arg("/C").arg(hook);
            cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
            return cmd;
        }
        let mut cmd = Command::new(hook);
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        cmd
    }
    #[cfg(not(windows))]
    {
        Command::new(hook)
    }
}

/// Applies the user's transcription hook script inside `app_data_dir/hooks/`.
/// Returns the original `text` unchanged if no hook exists, input is empty, or execution fails.
pub async fn apply(app_data_dir: &Path, text: String) -> String {
    if text.is_empty() {
        return text;
    }
    let Some(hook) = resolve_hook_path(app_data_dir) else {
        return text;
    };

    match run(&hook, &text, HOOK_TIMEOUT).await {
        Ok(transformed) => transformed,
        Err(err) => {
            log::warn!(
                "[TranscriptionHook] Hook '{}' failed, keeping original text: {err}",
                hook.display()
            );
            text
        }
    }
}

async fn run(hook: &Path, text: &str, timeout: Duration) -> Result<String, String> {
    let mut cmd = build_hook_command(hook);
    let mut child = cmd
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| format!("spawn failed: {e}"))?;

    let mut stdin = child
        .stdin
        .take()
        .ok_or_else(|| "stdin not piped".to_string())?;
    let payload = text.as_bytes().to_vec();
    let write_fut = async move {
        let _ = stdin.write_all(&payload).await;
    };

    let (_, wait_res) = tokio::time::timeout(timeout, async {
        tokio::join!(write_fut, child.wait_with_output())
    })
    .await
    .map_err(|_| format!("timed out after {}s", timeout.as_secs()))?;

    let output = wait_res.map_err(|e| format!("wait failed: {e}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("exited with {}: {}", output.status, stderr.trim()));
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    // Drop a single trailing newline so `echo` / simple filters don't inject Return.
    let trimmed = stdout
        .strip_suffix("\r\n")
        .or_else(|| stdout.strip_suffix('\n'))
        .unwrap_or(&stdout);
    Ok(trimmed.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn missing_hook_and_empty_text_return_original() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(apply(dir.path(), String::new()).await, "");
        assert_eq!(
            apply(dir.path(), "hello world".to_string()).await,
            "hello world"
        );
    }

    #[tokio::test]
    async fn hook_transforms_stdin_and_strips_single_trailing_newline() {
        let dir = tempfile::tempdir().unwrap();
        let hooks = dir.path().join("hooks");
        std::fs::create_dir_all(&hooks).unwrap();

        #[cfg(windows)]
        {
            let script = hooks.join("transcription.bat");
            std::fs::write(&script, "@echo off\r\nmore\r\n").unwrap();
        }
        #[cfg(not(windows))]
        {
            use std::os::unix::fs::PermissionsExt;
            let script = hooks.join("transcription");
            std::fs::write(&script, "#!/bin/sh\ntr '[:lower:]' '[:upper:]'\n").unwrap();
            let mut perms = std::fs::metadata(&script).unwrap().permissions();
            perms.set_mode(0o755);
            std::fs::set_permissions(&script, perms).unwrap();
        }

        let out = apply(dir.path(), "hello hook".to_string()).await;
        #[cfg(windows)]
        assert_eq!(out.trim_end(), "hello hook");
        #[cfg(not(windows))]
        assert_eq!(out, "HELLO HOOK");
    }

    #[tokio::test]
    async fn failing_hook_falls_back_to_original_text() {
        let dir = tempfile::tempdir().unwrap();
        let hooks = dir.path().join("hooks");
        std::fs::create_dir_all(&hooks).unwrap();

        #[cfg(windows)]
        {
            let script = hooks.join("transcription.bat");
            std::fs::write(&script, "@echo off\r\necho boom 1>&2\r\nexit /b 1\r\n").unwrap();
        }
        #[cfg(not(windows))]
        {
            use std::os::unix::fs::PermissionsExt;
            let script = hooks.join("transcription");
            std::fs::write(&script, "#!/bin/sh\necho boom >&2\nexit 1\n").unwrap();
            let mut perms = std::fs::metadata(&script).unwrap().permissions();
            perms.set_mode(0o755);
            std::fs::set_permissions(&script, perms).unwrap();
        }

        let out = apply(dir.path(), "preserve me".to_string()).await;
        assert_eq!(out, "preserve me");
    }
}
