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
    (200, 200)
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
pub async fn simulate_ctrl_c() {}

#[cfg(not(windows))]
pub async fn simulate_paste_chord(_method: &str) -> Result<(), String> {
    Ok(())
}

#[cfg(not(windows))]
pub async fn simulate_direct_text(_text: &str) {}

#[cfg(not(windows))]
pub async fn simulate_enter_key() {}

#[cfg(not(windows))]
pub fn simulate_auto_submit_key_blocking(_key: &str) {}

#[cfg(not(windows))]
pub async fn simulate_auto_submit_key(_key: &str) {}
