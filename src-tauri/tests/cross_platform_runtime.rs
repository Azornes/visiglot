//! Opt-in runtime integration tests verifying cross-platform OS libraries on Linux (Xvfb X11)
//! and macOS CI runners. Run with:
//! `cargo test --manifest-path src-tauri/Cargo.toml --test cross_platform_runtime -- --ignored --nocapture --test-threads=1`

#![cfg(any(target_os = "linux", target_os = "macos"))]

#[cfg(target_os = "linux")]
mod linux_runtime {
    use app_lib::autostart::apply_autostart_at;
    use app_lib::clipboard_watcher::{
        get_cursor_pos, simulate_auto_submit_key_blocking, simulate_ctrl_c, simulate_direct_text,
        simulate_paste_chord,
    };
    use app_lib::screen::{
        ScreenBounds, capture_region, capture_region_raw, get_foreground_window_info,
        run_linux_region_picker,
    };
    use std::io::Write;
    use std::path::Path;
    use std::process::{Child, Command, Stdio};
    use std::time::{Duration, Instant};

    struct ChildGuard(Child);

    impl Drop for ChildGuard {
        fn drop(&mut self) {
            let _ = self.0.kill();
            let _ = self.0.wait();
        }
    }

    fn wait_for_focused_title(needle: &str, timeout: Duration) -> Option<String> {
        let start = Instant::now();
        while start.elapsed() < timeout {
            if let Some(info) = get_foreground_window_info()
                && info.window_title.contains(needle)
            {
                return Some(format!(
                    "pid={} process={} title={}",
                    info.pid, info.process_name, info.window_title
                ));
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        None
    }

    fn spawn_xterm(title: &str, shell_cmd: &str, geometry: &str) -> ChildGuard {
        let child = Command::new("xterm")
            .args([
                "-T",
                title,
                "-geometry",
                geometry,
                "-bg",
                "rgb:10/80/c0",
                "-fg",
                "white",
                "-e",
                "sh",
                "-c",
                shell_cmd,
            ])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .expect("spawn xterm (is xterm installed inside xvfb-run?)");
        ChildGuard(child)
    }

    fn focus_window_by_name(title: &str) {
        let deadline = Instant::now() + Duration::from_secs(5);
        while Instant::now() < deadline {
            if let Ok(out) = Command::new("xdotool")
                .args(["search", "--onlyvisible", "--name", title])
                .output()
                && out.status.success()
                && let Some(win_id) = String::from_utf8_lossy(&out.stdout).lines().next()
                && !win_id.trim().is_empty()
            {
                let _ = Command::new("xdotool")
                    .args(["windowactivate", "--sync", win_id.trim()])
                    .status();
                let _ = Command::new("xdotool")
                    .args(["windowfocus", "--sync", win_id.trim()])
                    .status();
                return;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
    }

    fn wait_for_non_empty_file(path: &Path, timeout: Duration) -> Option<String> {
        let start = Instant::now();
        while start.elapsed() < timeout {
            if let Ok(text) = std::fs::read_to_string(path)
                && !text.is_empty()
            {
                return Some(text);
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        None
    }

    #[test]
    #[ignore = "requires Linux desktop CI runner"]
    fn linux_autostart_writes_valid_desktop_file_and_removes_it() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let desktop_path = tmp.path().join("autostart").join("visiglot.desktop");
        let exe_path = Path::new("/opt/Visiglot App/visiglot");

        apply_autostart_at(&desktop_path, exe_path, true, true).expect("write desktop entry");
        assert!(desktop_path.is_file(), "desktop entry file must exist");

        let output = Command::new("desktop-file-validate")
            .arg(&desktop_path)
            .output()
            .expect("run desktop-file-validate");
        assert!(
            output.status.success(),
            "desktop-file-validate failed: stdout={} stderr={}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        );

        apply_autostart_at(&desktop_path, exe_path, false, true).expect("remove desktop entry");
        assert!(
            !desktop_path.exists(),
            "desktop entry must be removed when disabled"
        );
    }

    #[test]
    #[ignore = "requires Linux Xvfb + openbox + xterm CI runner"]
    fn linux_xcap_captures_real_x11_region_and_window_pixels() {
        let title = "VisiglotCaptureProbe";
        let _term = spawn_xterm(title, "sleep 30", "80x24+40+40");
        focus_window_by_name(title);
        std::thread::sleep(Duration::from_millis(400));

        let png = capture_region(40, 40, 200, 130).expect("xcap capture_region PNG");
        assert!(
            png.starts_with(&[0x89, b'P', b'N', b'G', b'\r', b'\n', 0x1a, b'\n']),
            "captured bytes must be valid PNG"
        );
        let decoded = image::load_from_memory(&png).expect("decode captured PNG");
        assert_eq!(decoded.width(), 160);
        assert_eq!(decoded.height(), 90);

        let raw = capture_region_raw(&ScreenBounds {
            x: 50,
            y: 50,
            width: 120,
            height: 80,
        })
        .expect("xcap capture_region_raw");
        assert_eq!(raw.width(), 120);
        assert_eq!(raw.height(), 80);

        let non_black_pixels = raw
            .pixels()
            .filter(|px| px[0] > 0 || px[1] > 0 || px[2] > 0)
            .count();
        println!(
            "[Linux xcap] Captured 120x80 region: non_black_pixels={non_black_pixels}/{}",
            120 * 80
        );
        assert!(
            non_black_pixels > 0,
            "captured region containing colored xterm window must not be all black"
        );
    }

    #[test]
    #[ignore = "requires Linux Xvfb + openbox + xterm + xdotool CI runner"]
    fn linux_window_tracker_detects_focused_x11_window() {
        let title = "VisiglotFocusProbe";
        let _term = spawn_xterm(title, "sleep 30", "80x24+80+80");
        focus_window_by_name(title);

        let matched = wait_for_focused_title(title, Duration::from_secs(5))
            .expect("xcap::Window::all() must detect focused xterm window");
        println!("[Linux window_tracker] {matched}");
    }

    #[test]
    #[ignore = "requires Linux Xvfb + openbox + xterm + xdotool CI runner"]
    fn linux_enigo_reads_cursor_types_text_and_sends_ctrl_c() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let text_out = tmp.path().join("enigo-text.txt");
        let int_out = tmp.path().join("enigo-int.txt");

        let move_status = Command::new("xdotool")
            .args(["mousemove", "250", "180"])
            .status()
            .expect("run xdotool mousemove");
        assert!(move_status.success(), "xdotool mousemove failed");
        std::thread::sleep(Duration::from_millis(150));

        let pos = get_cursor_pos();
        println!("[Linux enigo] cursor_pos={pos:?}");
        assert_eq!(pos, (250, 180), "enigo::location() must match cursor move");

        let title_text = "VisiglotEnigoTextProbe";
        let script_text = format!(
            "IFS= read -r line; printf '%s' \"$line\" > '{}'; sleep 10",
            text_out.display()
        );
        let _term_text = spawn_xterm(title_text, &script_text, "80x24+60+60");
        focus_window_by_name(title_text);
        let _ = wait_for_focused_title(title_text, Duration::from_secs(5));
        std::thread::sleep(Duration::from_millis(250));

        let rt = tokio::runtime::Runtime::new().expect("tokio runtime");
        rt.block_on(simulate_direct_text("VisiglotEnigoOK"));
        simulate_auto_submit_key_blocking("enter");

        let typed = wait_for_non_empty_file(&text_out, Duration::from_secs(5))
            .expect("xterm must receive direct text + enter from enigo");
        println!("[Linux enigo] typed={typed:?}");
        assert_eq!(typed.trim(), "VisiglotEnigoOK");
        drop(_term_text);

        let title_sig = "VisiglotEnigoCtrlCProbe";
        let script_sig = format!(
            "trap \"printf 'GOT_INT' > '{}'; exit 0\" INT; sleep 30",
            int_out.display()
        );
        let _term_sig = spawn_xterm(title_sig, &script_sig, "80x24+60+60");
        focus_window_by_name(title_sig);
        let _ = wait_for_focused_title(title_sig, Duration::from_secs(5));
        std::thread::sleep(Duration::from_millis(300));

        rt.block_on(simulate_ctrl_c());
        let got_int = wait_for_non_empty_file(&int_out, Duration::from_secs(5))
            .expect("xterm must receive SIGINT from enigo Ctrl+C");
        println!("[Linux enigo] ctrl_c={got_int:?}");
        assert_eq!(got_int, "GOT_INT");
    }

    #[test]
    #[ignore = "requires Linux Xvfb + slop + xdotool CI runner"]
    fn linux_slop_interactive_region_picker_returns_selected_bounds() {
        let handle = std::thread::spawn(run_linux_region_picker);
        std::thread::sleep(Duration::from_millis(500));

        let status = Command::new("xdotool")
            .args([
                "mousemove",
                "100",
                "100",
                "sleep",
                "0.15",
                "mousedown",
                "1",
                "sleep",
                "0.15",
                "mousemove",
                "--sync",
                "300",
                "220",
                "sleep",
                "0.15",
                "mouseup",
                "1",
            ])
            .status()
            .expect("run xdotool drag for slop");
        assert!(status.success(), "xdotool drag failed");

        let bounds = handle
            .join()
            .expect("region picker thread panicked")
            .expect("run_linux_region_picker returned Err")
            .expect("slop returned cancelled/None");
        println!("[Linux slop] selected bounds={bounds:?}");
        assert!(bounds.width > 0 && bounds.height > 0);
        assert!(
            (bounds.x - 100).abs() <= 2 && (bounds.y - 100).abs() <= 2,
            "unexpected x/y origin: {bounds:?}"
        );
        assert!(
            (bounds.width - 200).abs() <= 2 && (bounds.height - 120).abs() <= 2,
            "unexpected width/height: {bounds:?}"
        );
    }

    fn set_x11_clipboard(text: &str) {
        let mut child = Command::new("xclip")
            .args(["-selection", "clipboard", "-in"])
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .expect("spawn xclip (is xclip installed?)");
        if let Some(mut stdin) = child.stdin.take() {
            stdin
                .write_all(text.as_bytes())
                .expect("write clipboard text to xclip");
        }
        let status = child.wait().expect("wait for xclip");
        assert!(status.success(), "xclip exited with {status}");
    }

    #[test]
    #[ignore = "requires Linux Xvfb + openbox + xterm + xdotool + xclip CI runner"]
    fn linux_enigo_paste_chord_pastes_from_clipboard() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let rt = tokio::runtime::Runtime::new().expect("tokio runtime");
        let translations = "XTerm*vt100.translations: #override Ctrl Shift <Key>V: insert-selection(CLIPBOARD)\\n Shift <Key>Insert: insert-selection(CLIPBOARD)\\n Ctrl <Key>V: insert-selection(CLIPBOARD)";

        for method in ["ctrl_v", "ctrl_shift_v", "shift_insert"] {
            let expected = format!("PasteProbe_{method}");
            let out_path = tmp.path().join(format!("{method}.txt"));
            let script = format!(
                "IFS= read -r line; printf '%s' \"$line\" > '{}'; sleep 10",
                out_path.display()
            );
            let title = format!("VisiglotPasteProbe_{method}");
            let child = Command::new("xterm")
                .args([
                    "-T",
                    &title,
                    "-geometry",
                    "80x24+60+60",
                    "-xrm",
                    translations,
                    "-e",
                    "sh",
                    "-c",
                    &script,
                ])
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()
                .expect("spawn xterm with clipboard translations");
            let _term = ChildGuard(child);

            focus_window_by_name(&title);
            let _ = wait_for_focused_title(&title, Duration::from_secs(5));
            std::thread::sleep(Duration::from_millis(250));

            set_x11_clipboard(&expected);
            std::thread::sleep(Duration::from_millis(100));

            rt.block_on(simulate_paste_chord(method))
                .unwrap_or_else(|e| panic!("simulate_paste_chord({method}) failed: {e}"));
            simulate_auto_submit_key_blocking("enter");

            let pasted = wait_for_non_empty_file(&out_path, Duration::from_secs(5))
                .unwrap_or_else(|| panic!("xterm must receive clipboard text for {method}"));
            println!("[Linux enigo paste_chord] {method} -> {pasted:?}");
            assert_eq!(pasted.trim(), expected);
        }
    }
}

#[test]
#[ignore = "requires VISIGLOT_TEST_PLUGIN_DIR with compiled native plugins"]
fn unix_abi_stable_loads_and_inits_built_plugins() {
    use abi_stable::std_types::{ROk, RStr};
    use app_lib::plugins::NativePluginManager;
    use std::path::PathBuf;

    let plugin_dir = std::env::var_os("VISIGLOT_TEST_PLUGIN_DIR")
        .map(PathBuf::from)
        .expect("VISIGLOT_TEST_PLUGIN_DIR must be set");
    assert!(
        plugin_dir.is_dir(),
        "Plugin directory does not exist: {}",
        plugin_dir.display()
    );

    let manager = NativePluginManager::new_empty();
    let plugins = manager.load_plugins_from_dir(&plugin_dir);
    println!(
        "[ABI plugins] loaded {} plugins from {}",
        plugins.len(),
        plugin_dir.display()
    );
    assert!(
        plugins.len() >= 20,
        "Expected at least 20 cross-platform plugins loaded, got {}",
        plugins.len()
    );

    for forbidden in ["windows_ocr", "one_ocr", "text_hooker", "capture2text_ocr"] {
        assert!(
            !plugins.iter().any(|p| p.id == forbidden),
            "Windows-only plugin '{forbidden}' must not be loaded on Unix"
        );
    }

    for info in &plugins {
        assert!(
            !info.name.trim().is_empty(),
            "Empty plugin name for {}",
            info.id
        );
        let has_any = info.has_ocr
            || info.has_translator
            || info.has_speech
            || info.has_tts
            || info.has_text_hook;
        assert!(has_any, "Plugin '{}' exposes no capabilities", info.id);

        if info.has_ocr {
            let mut ocr = manager
                .create_ocr(&info.id)
                .unwrap_or_else(|| panic!("create_ocr failed for {}", info.id));
            assert!(
                matches!(ocr.init(RStr::from("{}")), ROk(())),
                "ocr.init failed for {}",
                info.id
            );
        }
        if info.has_translator {
            let mut translator = manager
                .create_translator(&info.id)
                .unwrap_or_else(|| panic!("create_translator failed for {}", info.id));
            assert!(
                matches!(translator.init(RStr::from("{}")), ROk(())),
                "translator.init failed for {}",
                info.id
            );
        }
        if info.has_speech {
            let mut speech = manager
                .create_speech(&info.id)
                .unwrap_or_else(|| panic!("create_speech failed for {}", info.id));
            assert!(
                matches!(speech.init(RStr::from("{}")), ROk(())),
                "speech.init failed for {}",
                info.id
            );
        }
        if info.has_tts {
            let mut tts = manager
                .create_tts(&info.id)
                .unwrap_or_else(|| panic!("create_tts failed for {}", info.id));
            assert!(
                matches!(tts.init(RStr::from("{}")), ROk(())),
                "tts.init failed for {}",
                info.id
            );
        }
        println!(
            "  ok [{}] {} (ocr={} trans={} stt={} tts={} hook={})",
            info.id,
            info.name,
            info.has_ocr,
            info.has_translator,
            info.has_speech,
            info.has_tts,
            info.has_text_hook
        );
    }
}

#[cfg(target_os = "macos")]
mod macos_runtime {
    use app_lib::autostart::apply_autostart_at;
    use app_lib::clipboard_watcher::get_cursor_pos;
    use app_lib::screen::{capture_region, get_foreground_window_info};
    use std::path::Path;
    use std::process::Command;

    #[test]
    #[ignore = "requires macOS CI runner"]
    fn macos_autostart_writes_valid_plist_and_removes_it() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let plist_path = tmp
            .path()
            .join("LaunchAgents")
            .join("com.azornes.visiglot.plist");
        let exe_path = Path::new("/Applications/Visiglot.app/Contents/MacOS/visiglot");

        apply_autostart_at(&plist_path, exe_path, true, true).expect("write plist");
        assert!(plist_path.is_file(), "plist file must exist");

        let output = Command::new("/usr/bin/plutil")
            .args(["-lint"])
            .arg(&plist_path)
            .output()
            .expect("run plutil -lint");
        assert!(
            output.status.success(),
            "plutil -lint failed: stdout={} stderr={}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        );

        apply_autostart_at(&plist_path, exe_path, false, true).expect("remove plist");
        assert!(!plist_path.exists(), "plist must be removed when disabled");
    }

    #[test]
    #[ignore = "requires macOS CI runner"]
    fn macos_screencapture_binary_is_available() {
        let path = Path::new("/usr/sbin/screencapture");
        assert!(
            path.is_file(),
            "/usr/sbin/screencapture must exist on macOS"
        );
        let output = Command::new(path).arg("-h").output();
        // screencapture prints usage and exits non-zero when invoked with -h; check it launched.
        let out = output.expect("launch /usr/sbin/screencapture");
        println!(
            "[macOS screencapture] launched status={:?} stderr_len={}",
            out.status.code(),
            out.stderr.len()
        );
    }

    #[test]
    #[ignore = "requires macOS CI runner"]
    fn macos_xcap_and_enigo_probe_real_apis() {
        match xcap::Monitor::all() {
            Ok(monitors) => {
                println!("[macOS xcap] monitors={}", monitors.len());
                for m in &monitors {
                    println!(
                        "  monitor id={:?} pos=({:?},{:?}) size=({:?}x{:?}) scale={:?}",
                        m.id(),
                        m.x(),
                        m.y(),
                        m.width(),
                        m.height(),
                        m.scale_factor()
                    );
                }
            }
            Err(err) => {
                println!("[macOS xcap] Monitor::all() returned Err (headless/TCC?): {err}");
            }
        }

        match capture_region(0, 0, 64, 64) {
            Ok(png) => {
                assert!(
                    png.starts_with(&[0x89, b'P', b'N', b'G', b'\r', b'\n', 0x1a, b'\n']),
                    "captured macOS bytes must be valid PNG"
                );
                let decoded = image::load_from_memory(&png).expect("decode macOS PNG");
                println!(
                    "[macOS xcap] capture_region succeeded: {}x{} ({} bytes)",
                    decoded.width(),
                    decoded.height(),
                    png.len()
                );
                assert!(decoded.width() > 0 && decoded.height() > 0);
            }
            Err(err) => {
                // Headless macOS CI runners typically lack interactive Screen Recording TCC approval.
                println!("[macOS xcap] capture_region returned Err (expected without TCC): {err}");
            }
        }

        let fg = get_foreground_window_info();
        println!("[macOS window_tracker] foreground={fg:?}");

        let pos = get_cursor_pos();
        println!("[macOS enigo] cursor_pos={pos:?}");
    }
}
