//! visiglot-launcher: placed at the root of the Velopack install folder and Portable zip as
//! `visiglot.exe`, replacing Velopack's prebuilt execution stub.
//!
//! Antivirus engines frequently flag Velopack's generic stub (patched with icon/version metadata
//! during packing). This tiny launcher is built directly from Visiglot's source and simply runs
//! `Update.exe start -- <args>` next to itself, matching Velopack's stub contract while allowing
//! the launched app window to take foreground focus.
//!
//! `scripts/pack-velopack.ps1` swaps it in via `vpk pack --signTemplate` calling
//! `scripts/vpk-sign.ps1`.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::process::ExitCode;

#[cfg(windows)]
fn run_launcher() -> ExitCode {
    use std::os::windows::process::CommandExt;
    use std::process::Command;

    let Ok(me) = std::env::current_exe() else {
        return ExitCode::FAILURE;
    };
    let update = me.with_file_name("Update.exe");
    if !update.exists() {
        return ExitCode::FAILURE;
    }

    // Suppress console flash for Update.exe (console subsystem binary).
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    match Command::new(&update)
        .arg("start")
        .arg("--")
        .args(std::env::args_os().skip(1))
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
    {
        Ok(child) => {
            // Allow the launched app window to come to the foreground since the user invoked us.
            let _ = unsafe {
                windows::Win32::UI::WindowsAndMessaging::AllowSetForegroundWindow(child.id())
            };
            ExitCode::SUCCESS
        }
        Err(_) => ExitCode::FAILURE,
    }
}

#[cfg(not(windows))]
fn run_launcher() -> ExitCode {
    ExitCode::FAILURE
}

fn main() -> ExitCode {
    run_launcher()
}
