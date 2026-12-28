//! Interactive screen region selection helpers for Linux (`slurp`/`slop`) and macOS (`screencapture`).

use super::ScreenBounds;

/// Parses `"<x> <y> <width> <height>"` output emitted by `slurp -f "%x %y %w %h"` or `slop -f "%x %y %w %h"`.
pub fn parse_selection_geometry(output: &str) -> Option<ScreenBounds> {
    let mut parts = output.split_whitespace();
    let x: i32 = parts.next()?.parse().ok()?;
    let y: i32 = parts.next()?.parse().ok()?;
    let width: i32 = parts.next()?.parse().ok()?;
    let height: i32 = parts.next()?.parse().ok()?;
    if width <= 0 || height <= 0 {
        return None;
    }
    x.checked_add(width)?;
    y.checked_add(height)?;
    Some(ScreenBounds {
        x,
        y,
        width,
        height,
    })
}

#[cfg(target_os = "linux")]
pub fn run_linux_region_picker() -> Result<Option<ScreenBounds>, String> {
    use std::io::ErrorKind;
    use std::process::Command;

    let is_wayland = std::env::var_os("WAYLAND_DISPLAY").is_some_and(|v| !v.is_empty());
    let candidates: [&str; 2] = if is_wayland {
        ["slurp", "slop"]
    } else {
        ["slop", "slurp"]
    };

    for tool in candidates {
        match Command::new(tool).args(["-f", "%x %y %w %h"]).output() {
            Ok(output) => {
                if !output.status.success() {
                    return Ok(None);
                }
                let stdout = String::from_utf8_lossy(&output.stdout);
                return Ok(parse_selection_geometry(&stdout));
            }
            Err(e) if e.kind() == ErrorKind::NotFound => continue,
            Err(e) => return Err(format!("Failed to launch region selector '{tool}': {e}")),
        }
    }

    Err(
        "Region selector requires 'slurp' (Wayland) or 'slop' (X11). Install one of them and retry."
            .to_string(),
    )
}

#[cfg(target_os = "macos")]
pub fn capture_macos_interactive_png() -> Result<Option<Vec<u8>>, String> {
    use std::process::Command;

    let temp_dir = tempfile::Builder::new()
        .prefix("visiglot-snip-")
        .tempdir()
        .map_err(|e| format!("Failed to create temp directory for screenshot: {e}"))?;
    let target_path = temp_dir.path().join("selection.png");

    let status = Command::new("screencapture")
        .args(["-i", "-x", "-o", "-r"])
        .arg(&target_path)
        .status()
        .map_err(|e| format!("Failed to launch macOS screencapture: {e}"))?;

    if !status.success() || !target_path.exists() {
        return Ok(None);
    }

    let bytes = std::fs::read(&target_path)
        .map_err(|e| format!("Failed to read captured screenshot: {e}"))?;
    if bytes.is_empty() {
        return Ok(None);
    }
    Ok(Some(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_slurp_and_slop_geometry() {
        let parsed = parse_selection_geometry("-120 45 640 320\n").expect("valid bounds");
        assert_eq!(parsed.x, -120);
        assert_eq!(parsed.y, 45);
        assert_eq!(parsed.width, 640);
        assert_eq!(parsed.height, 320);

        assert!(parse_selection_geometry("0 0 0 100").is_none());
        assert!(parse_selection_geometry("0 0 100 -5").is_none());
        assert!(parse_selection_geometry("invalid").is_none());
        assert!(parse_selection_geometry("").is_none());
        assert!(parse_selection_geometry("2147483647 0 10 10").is_none());
    }
}
