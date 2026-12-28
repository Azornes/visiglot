//! OS-level keyboard & cursor simulation helpers used by selection translation.

#[cfg(windows)]
pub fn get_cursor_pos() -> (i32, i32) {
    use windows::Win32::Foundation::POINT;
    use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;
    let mut pt = POINT { x: 0, y: 0 };
    unsafe {
        let _ = GetCursorPos(&mut pt);
    }
    (pt.x, pt.y)
}

#[cfg(not(windows))]
pub fn get_cursor_pos() -> (i32, i32) {
    use enigo::Mouse;
    enigo::Enigo::new(&enigo::Settings::default())
        .and_then(|enigo| enigo.location().map_err(Into::into))
        .unwrap_or((200, 200))
}

#[cfg_attr(windows, allow(dead_code))]
pub(super) fn normalize_paste_method(method: &str) -> &'static str {
    match method.trim().to_ascii_lowercase().as_str() {
        "ctrl_shift_v" => "ctrl_shift_v",
        "shift_insert" => "shift_insert",
        _ => "ctrl_v",
    }
}

#[cfg_attr(windows, allow(dead_code))]
pub(super) fn normalize_submit_key(key: &str) -> &'static str {
    match key.trim().to_ascii_lowercase().as_str() {
        "ctrl_enter" | "ctrl+enter" => "ctrl_enter",
        "cmd_enter" | "super_enter" | "meta_enter" => "cmd_enter",
        _ => "enter",
    }
}

#[cfg(windows)]
fn send_key_event(
    vk: windows::Win32::UI::Input::KeyboardAndMouse::VIRTUAL_KEY,
    flags: windows::Win32::UI::Input::KeyboardAndMouse::KEYBD_EVENT_FLAGS,
) -> bool {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, SendInput,
    };
    let input = [INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: vk,
                wScan: 0,
                dwFlags: flags,
                time: 0,
                dwExtraInfo: 0,
            },
        },
    }];
    let inserted = unsafe { SendInput(&input, std::mem::size_of::<INPUT>() as i32) };
    inserted == input.len() as u32
}

#[cfg(windows)]
pub fn release_modifiers() {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        KEYEVENTF_KEYUP, VIRTUAL_KEY, VK_CONTROL, VK_LCONTROL, VK_LMENU, VK_LSHIFT, VK_LWIN,
        VK_MENU, VK_RCONTROL, VK_RMENU, VK_RSHIFT, VK_RWIN, VK_SHIFT,
    };

    let keys_to_release = [
        VK_MENU,
        VK_LMENU,
        VK_RMENU,
        VK_SHIFT,
        VK_LSHIFT,
        VK_RSHIFT,
        VK_LWIN,
        VK_RWIN,
        VIRTUAL_KEY(0x53), // 'S' key
        VK_CONTROL,
        VK_LCONTROL,
        VK_RCONTROL,
    ];

    for &vk in &keys_to_release {
        send_key_event(vk, KEYEVENTF_KEYUP);
    }
}

#[cfg(windows)]
pub async fn wait_for_modifiers_release() {
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_MENU};
    let deadline = tokio::time::Instant::now() + tokio::time::Duration::from_millis(100);
    while tokio::time::Instant::now() < deadline {
        let is_alt_down = (unsafe { GetAsyncKeyState(VK_MENU.0 as i32) } as u16 & 0x8000) != 0;
        if !is_alt_down {
            break;
        }
        tokio::time::sleep(tokio::time::Duration::from_millis(10)).await;
    }
}

#[cfg(windows)]
pub async fn simulate_ctrl_c() {
    use windows::Win32::UI::Input::KeyboardAndMouse::{KEYEVENTF_KEYUP, VIRTUAL_KEY, VK_CONTROL};
    let vk_c = VIRTUAL_KEY(0x43); // 'C' key

    // 1. Explicitly release modifier keys (especially Alt) before sending Ctrl+C
    release_modifiers();
    tokio::time::sleep(tokio::time::Duration::from_millis(25)).await;

    // 2. Ctrl down
    send_key_event(VK_CONTROL, Default::default());
    tokio::time::sleep(tokio::time::Duration::from_millis(15)).await;

    // 3. C down
    send_key_event(vk_c, Default::default());
    tokio::time::sleep(tokio::time::Duration::from_millis(15)).await;

    // 4. C up
    send_key_event(vk_c, KEYEVENTF_KEYUP);
    tokio::time::sleep(tokio::time::Duration::from_millis(15)).await;

    // 5. Ctrl up
    send_key_event(VK_CONTROL, KEYEVENTF_KEYUP);
}

#[cfg(windows)]
pub async fn simulate_paste_chord(method: &str) -> Result<(), String> {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        KEYBD_EVENT_FLAGS, KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, VIRTUAL_KEY, VK_CONTROL,
        VK_INSERT, VK_SHIFT,
    };

    release_modifiers();
    tokio::time::sleep(tokio::time::Duration::from_millis(25)).await;

    let mut all_ok = true;
    match method.trim().to_ascii_lowercase().as_str() {
        "ctrl_shift_v" => {
            let vk_v = VIRTUAL_KEY(0x56);
            all_ok &= send_key_event(VK_CONTROL, Default::default());
            tokio::time::sleep(tokio::time::Duration::from_millis(12)).await;
            all_ok &= send_key_event(VK_SHIFT, Default::default());
            tokio::time::sleep(tokio::time::Duration::from_millis(12)).await;
            all_ok &= send_key_event(vk_v, Default::default());
            tokio::time::sleep(tokio::time::Duration::from_millis(15)).await;
            all_ok &= send_key_event(vk_v, KEYEVENTF_KEYUP);
            tokio::time::sleep(tokio::time::Duration::from_millis(12)).await;
            all_ok &= send_key_event(VK_SHIFT, KEYEVENTF_KEYUP);
            tokio::time::sleep(tokio::time::Duration::from_millis(12)).await;
            all_ok &= send_key_event(VK_CONTROL, KEYEVENTF_KEYUP);
        }
        "shift_insert" => {
            let ext: KEYBD_EVENT_FLAGS = KEYEVENTF_EXTENDEDKEY;
            all_ok &= send_key_event(VK_SHIFT, Default::default());
            tokio::time::sleep(tokio::time::Duration::from_millis(12)).await;
            all_ok &= send_key_event(VK_INSERT, ext);
            tokio::time::sleep(tokio::time::Duration::from_millis(15)).await;
            all_ok &= send_key_event(VK_INSERT, ext | KEYEVENTF_KEYUP);
            tokio::time::sleep(tokio::time::Duration::from_millis(12)).await;
            all_ok &= send_key_event(VK_SHIFT, KEYEVENTF_KEYUP);
        }
        _ => {
            let vk_v = VIRTUAL_KEY(0x56);
            all_ok &= send_key_event(VK_CONTROL, Default::default());
            tokio::time::sleep(tokio::time::Duration::from_millis(15)).await;
            all_ok &= send_key_event(vk_v, Default::default());
            tokio::time::sleep(tokio::time::Duration::from_millis(15)).await;
            all_ok &= send_key_event(vk_v, KEYEVENTF_KEYUP);
            tokio::time::sleep(tokio::time::Duration::from_millis(15)).await;
            all_ok &= send_key_event(VK_CONTROL, KEYEVENTF_KEYUP);
        }
    }

    if all_ok {
        Ok(())
    } else {
        Err(format!(
            "SendInput nie wstawił pełnego skrótu wklejania ({method})"
        ))
    }
}

#[cfg(windows)]
pub async fn simulate_direct_text(text: &str) {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, KEYEVENTF_UNICODE, SendInput,
        VK_RETURN,
    };

    if text.is_empty() {
        return;
    }

    release_modifiers();
    tokio::time::sleep(tokio::time::Duration::from_millis(20)).await;

    let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
    let mut batch: Vec<INPUT> = Vec::with_capacity(64);

    let flush = |buf: &mut Vec<INPUT>| {
        if !buf.is_empty() {
            unsafe {
                SendInput(buf, std::mem::size_of::<INPUT>() as i32);
            }
            buf.clear();
        }
    };

    for ch in normalized.chars() {
        if ch == '\n' {
            batch.push(INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: VK_RETURN,
                        wScan: 0,
                        dwFlags: Default::default(),
                        time: 0,
                        dwExtraInfo: 0,
                    },
                },
            });
            batch.push(INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: VK_RETURN,
                        wScan: 0,
                        dwFlags: KEYEVENTF_KEYUP,
                        time: 0,
                        dwExtraInfo: 0,
                    },
                },
            });
        } else {
            let mut utf16 = [0u16; 2];
            for unit_ref in ch.encode_utf16(&mut utf16) {
                let unit = *unit_ref;
                batch.push(INPUT {
                    r#type: INPUT_KEYBOARD,
                    Anonymous: INPUT_0 {
                        ki: KEYBDINPUT {
                            wVk: Default::default(),
                            wScan: unit,
                            dwFlags: KEYEVENTF_UNICODE,
                            time: 0,
                            dwExtraInfo: 0,
                        },
                    },
                });
                batch.push(INPUT {
                    r#type: INPUT_KEYBOARD,
                    Anonymous: INPUT_0 {
                        ki: KEYBDINPUT {
                            wVk: Default::default(),
                            wScan: unit,
                            dwFlags: KEYEVENTF_UNICODE | KEYEVENTF_KEYUP,
                            time: 0,
                            dwExtraInfo: 0,
                        },
                    },
                });
            }
        }

        if batch.len() >= 60 {
            flush(&mut batch);
            tokio::time::sleep(tokio::time::Duration::from_millis(6)).await;
        }
    }

    flush(&mut batch);
}

#[cfg(windows)]
pub async fn simulate_enter_key() {
    simulate_auto_submit_key("enter").await;
}

#[cfg(windows)]
pub fn simulate_auto_submit_key_blocking(key: &str) {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        KEYEVENTF_KEYUP, VK_CONTROL, VK_LWIN, VK_RETURN,
    };
    match key.trim().to_ascii_lowercase().as_str() {
        "ctrl_enter" | "ctrl+enter" => {
            send_key_event(VK_CONTROL, Default::default());
            std::thread::sleep(std::time::Duration::from_millis(12));
            send_key_event(VK_RETURN, Default::default());
            std::thread::sleep(std::time::Duration::from_millis(12));
            send_key_event(VK_RETURN, KEYEVENTF_KEYUP);
            std::thread::sleep(std::time::Duration::from_millis(12));
            send_key_event(VK_CONTROL, KEYEVENTF_KEYUP);
        }
        "cmd_enter" | "super_enter" | "meta_enter" => {
            send_key_event(VK_LWIN, Default::default());
            std::thread::sleep(std::time::Duration::from_millis(12));
            send_key_event(VK_RETURN, Default::default());
            std::thread::sleep(std::time::Duration::from_millis(12));
            send_key_event(VK_RETURN, KEYEVENTF_KEYUP);
            std::thread::sleep(std::time::Duration::from_millis(12));
            send_key_event(VK_LWIN, KEYEVENTF_KEYUP);
        }
        _ => {
            send_key_event(VK_RETURN, Default::default());
            std::thread::sleep(std::time::Duration::from_millis(12));
            send_key_event(VK_RETURN, KEYEVENTF_KEYUP);
        }
    }
}

#[cfg(windows)]
pub async fn simulate_auto_submit_key(key: &str) {
    tokio::time::sleep(tokio::time::Duration::from_millis(25)).await;
    let owned = key.to_string();
    let _ = tokio::task::spawn_blocking(move || simulate_auto_submit_key_blocking(&owned)).await;
}

#[cfg(not(windows))]
mod unix_input {
    use super::{normalize_paste_method, normalize_submit_key};
    use enigo::{Direction, Enigo, Key, Keyboard, Settings};
    use std::time::Duration;

    #[cfg(target_os = "macos")]
    const PRIMARY_MOD: Key = Key::Meta;
    #[cfg(not(target_os = "macos"))]
    const PRIMARY_MOD: Key = Key::Control;

    #[cfg(target_os = "linux")]
    fn is_wayland_session() -> bool {
        std::env::var_os("WAYLAND_DISPLAY").is_some_and(|v| !v.is_empty())
    }

    #[cfg(target_os = "linux")]
    fn try_wtype(args: &[&str]) -> Option<Result<(), String>> {
        if !is_wayland_session() {
            return None;
        }
        match std::process::Command::new("wtype").args(args).status() {
            Ok(status) if status.success() => Some(Ok(())),
            Ok(status) => Some(Err(format!("wtype exited with status {status}"))),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
            Err(e) => Some(Err(format!("Failed to run wtype: {e}"))),
        }
    }

    #[cfg(not(target_os = "linux"))]
    fn try_wtype(_args: &[&str]) -> Option<Result<(), String>> {
        None
    }

    fn new_enigo() -> Result<Enigo, String> {
        Enigo::new(&Settings {
            release_keys_when_dropped: true,
            ..Settings::default()
        })
        .map_err(|e| format!("Failed to initialize input simulator: {e}"))
    }

    fn tap_chord(enigo: &mut Enigo, modifiers: &[Key], key: Key) -> Result<(), String> {
        let mut pressed = Vec::with_capacity(modifiers.len());
        let mut result = Ok(());

        for &modifier in modifiers {
            if let Err(e) = enigo.key(modifier, Direction::Press) {
                result = Err(format!("Failed to press modifier {modifier:?}: {e}"));
                break;
            }
            pressed.push(modifier);
            std::thread::sleep(Duration::from_millis(12));
        }

        if result.is_ok() {
            if let Err(e) = enigo.key(key, Direction::Click) {
                result = Err(format!("Failed to press key {key:?}: {e}"));
            }
            std::thread::sleep(Duration::from_millis(12));
        }

        for modifier in pressed.into_iter().rev() {
            let _ = enigo.key(modifier, Direction::Release);
            std::thread::sleep(Duration::from_millis(8));
        }

        result
    }

    pub fn send_copy_blocking() -> Result<(), String> {
        if let Some(res) = try_wtype(&["-M", "ctrl", "c", "-m", "ctrl"]) {
            return res;
        }
        let mut enigo = new_enigo()?;
        tap_chord(&mut enigo, &[PRIMARY_MOD], Key::Unicode('c'))
    }

    pub fn send_paste_blocking(method: &str) -> Result<(), String> {
        let normalized = normalize_paste_method(method);
        let wtype_args: &[&str] = match normalized {
            "ctrl_shift_v" => &[
                "-M", "ctrl", "-M", "shift", "v", "-m", "shift", "-m", "ctrl",
            ],
            "shift_insert" => &["-M", "shift", "-k", "Insert", "-m", "shift"],
            _ => &["-M", "ctrl", "v", "-m", "ctrl"],
        };
        if let Some(res) = try_wtype(wtype_args) {
            return res;
        }

        let mut enigo = new_enigo()?;
        match normalized {
            "ctrl_shift_v" => tap_chord(&mut enigo, &[PRIMARY_MOD, Key::Shift], Key::Unicode('v')),
            "shift_insert" => {
                #[cfg(target_os = "macos")]
                {
                    tap_chord(&mut enigo, &[PRIMARY_MOD], Key::Unicode('v'))
                }
                #[cfg(not(target_os = "macos"))]
                {
                    tap_chord(&mut enigo, &[Key::Shift], Key::Insert)
                }
            }
            _ => tap_chord(&mut enigo, &[PRIMARY_MOD], Key::Unicode('v')),
        }
    }

    pub fn send_direct_text_blocking(text: &str) -> Result<(), String> {
        let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
        if normalized.len() <= 32 * 1024
            && let Some(res) = try_wtype(&["--", &normalized])
        {
            return res;
        }

        let mut enigo = new_enigo()?;
        for (idx, line) in normalized.split('\n').enumerate() {
            if idx > 0 {
                enigo
                    .key(Key::Return, Direction::Click)
                    .map_err(|e| format!("Failed to send Return key: {e}"))?;
                std::thread::sleep(Duration::from_millis(8));
            }
            if !line.is_empty() {
                enigo
                    .text(line)
                    .map_err(|e| format!("Failed to type text: {e}"))?;
            }
        }
        Ok(())
    }

    pub fn send_submit_blocking(key: &str) -> Result<(), String> {
        let normalized = normalize_submit_key(key);
        let wtype_args: &[&str] = match normalized {
            "ctrl_enter" => &["-M", "ctrl", "-k", "Return", "-m", "ctrl"],
            "cmd_enter" => &["-M", "logo", "-k", "Return", "-m", "logo"],
            _ => &["-k", "Return"],
        };
        if let Some(res) = try_wtype(wtype_args) {
            return res;
        }

        let mut enigo = new_enigo()?;
        match normalized {
            "ctrl_enter" => tap_chord(&mut enigo, &[Key::Control], Key::Return),
            "cmd_enter" => tap_chord(&mut enigo, &[Key::Meta], Key::Return),
            _ => enigo
                .key(Key::Return, Direction::Click)
                .map_err(|e| format!("Failed to send Return key: {e}")),
        }
    }
}

#[cfg(not(windows))]
pub async fn simulate_ctrl_c() {
    tokio::time::sleep(tokio::time::Duration::from_millis(25)).await;
    if let Ok(Err(err)) = tokio::task::spawn_blocking(unix_input::send_copy_blocking).await {
        log::warn!("[InputSim] Failed to simulate copy shortcut: {err}");
    }
}

#[cfg(not(windows))]
pub async fn simulate_paste_chord(method: &str) -> Result<(), String> {
    tokio::time::sleep(tokio::time::Duration::from_millis(25)).await;
    let owned = method.to_string();
    tokio::task::spawn_blocking(move || unix_input::send_paste_blocking(&owned))
        .await
        .map_err(|e| format!("Input simulator task failed: {e}"))?
}

#[cfg(not(windows))]
pub async fn simulate_direct_text(text: &str) {
    if text.is_empty() {
        return;
    }
    tokio::time::sleep(tokio::time::Duration::from_millis(20)).await;
    let owned = text.to_string();
    if let Ok(Err(err)) =
        tokio::task::spawn_blocking(move || unix_input::send_direct_text_blocking(&owned)).await
    {
        log::warn!("[InputSim] Failed to simulate direct text input: {err}");
    }
}

#[cfg(not(windows))]
pub async fn simulate_enter_key() {
    simulate_auto_submit_key("enter").await;
}

#[cfg(not(windows))]
pub fn simulate_auto_submit_key_blocking(key: &str) {
    if let Err(err) = unix_input::send_submit_blocking(key) {
        log::warn!("[InputSim] Failed to simulate submit key ({key}): {err}");
    }
}

#[cfg(not(windows))]
pub async fn simulate_auto_submit_key(key: &str) {
    tokio::time::sleep(tokio::time::Duration::from_millis(25)).await;
    let owned = key.to_string();
    let _ = tokio::task::spawn_blocking(move || simulate_auto_submit_key_blocking(&owned)).await;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_paste_and_submit_shortcuts() {
        assert_eq!(normalize_paste_method("ctrl_shift_v"), "ctrl_shift_v");
        assert_eq!(normalize_paste_method(" SHIFT_INSERT "), "shift_insert");
        assert_eq!(normalize_paste_method("unknown"), "ctrl_v");

        assert_eq!(normalize_submit_key("ctrl+enter"), "ctrl_enter");
        assert_eq!(normalize_submit_key("meta_enter"), "cmd_enter");
        assert_eq!(normalize_submit_key("enter"), "enter");
    }
}
