//! Fast native Windows splash window shown while Velopack silently applies an update.
//!
//! `launch()` copies the current executable into `%TEMP%\visiglot-update\` (so the installed
//! binary inside `current\` is not locked while Velopack swaps it) and spawns the copy with
//! `--update-splash --exe=<original_exe> --version=<target_version>`. The working directory is
//! explicitly set to `%TEMP%` so the splash process never pins the installed folder.
//!
//! The splash renders directly with Win32 GDI double buffering + DWM rounded corners (no WebView2
//! startup cost or profile lock), closes automatically once a new visible top-level window owned
//! by `<original_exe>` appears or after 120 seconds, and can always be dismissed with a click.

pub const ARG: &str = "--update-splash";

#[cfg(windows)]
mod win {
    use std::collections::HashSet;
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::path::{Path, PathBuf};
    use std::sync::Mutex;
    use std::time::{Duration, Instant};

    use windows::Win32::Foundation::{COLORREF, HWND, LPARAM, LRESULT, RECT, WPARAM};
    use windows::Win32::Graphics::Dwm::{
        DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND, DwmSetWindowAttribute,
    };
    use windows::Win32::Graphics::Gdi::{
        BITMAPINFO, BITMAPINFOHEADER, BI_RGB, BeginPaint, BitBlt, CLEARTYPE_QUALITY,
        CLIP_DEFAULT_PRECIS, CreateCompatibleBitmap, CreateCompatibleDC, CreateFontW,
        CreateSolidBrush, DEFAULT_CHARSET, DIB_RGB_COLORS, DT_CENTER, DT_NOCLIP, DT_SINGLELINE,
        DT_VCENTER, DeleteDC, DeleteObject, DrawTextW, EndPaint, FillRect, InvalidateRect,
        OUT_DEFAULT_PRECIS, PAINTSTRUCT, SRCCOPY, SelectObject, SetBkMode, SetTextColor,
        StretchDIBits, TRANSPARENT,
    };
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::System::Threading::{
        OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
        QueryFullProcessImageNameW,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, EnumWindows,
        GetClientRect, GetMessageW, GetSystemMetrics, GetWindowThreadProcessId, IsWindowVisible,
        KillTimer, LoadCursorW, MSG, PostQuitMessage, RegisterClassW, SM_CXSCREEN, SM_CYSCREEN,
        SW_SHOW, SetTimer, ShowWindow, TranslateMessage, WM_DESTROY, WM_ERASEBKGND,
        WM_LBUTTONDOWN, WM_PAINT, WM_TIMER, WNDCLASSW, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_POPUP,
        WS_VISIBLE, IDC_ARROW,
    };
    use windows::core::w;

    const WIN_W: i32 = 460;
    const WIN_H: i32 = 240;
    const TIMER_FRAME: usize = 1;
    const TIMER_POLL: usize = 2;
    const FRAME_MS: u32 = 16;
    const POLL_MS: u32 = 300;
    const GIVE_UP: Duration = Duration::from_secs(120);

    const BG_COLOR: u32 = 0x0018_1919; // COLORREF BGR for #191918
    const BORDER_COLOR: u32 = 0x0031_363A; // #3a3631
    const TRACK_COLOR: u32 = 0x002B_2E30; // #302e2b
    const ACCENT_COLOR: u32 = 0x0057_77D9; // #d97757
    const TITLE_COLOR: u32 = 0x00F5_F9FA; // #faf9f5
    const SUB_COLOR: u32 = 0x009A_A2A8; // #a8a29a

    const LOGO_PNG: &[u8] = include_bytes!("../../icons/128x128.png");

    struct SplashState {
        start: Instant,
        target_exe: PathBuf,
        baseline_pids: HashSet<u32>,
        subtitle: String,
        logo_w: i32,
        logo_h: i32,
        logo_bgra: Vec<u8>,
    }

    static STATE: Mutex<Option<SplashState>> = Mutex::new(None);

    fn to_wide(s: &str) -> Vec<u16> {
        OsStr::new(s)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    }

    fn decode_logo_composited(bg_r: u8, bg_g: u8, bg_b: u8) -> (i32, i32, Vec<u8>) {
        let Ok(img) = image::load_from_memory(LOGO_PNG) else {
            return (0, 0, Vec::new());
        };
        let rgba = img.to_rgba8();
        let w = rgba.width() as i32;
        let h = rgba.height() as i32;
        let mut out = Vec::with_capacity((w * h * 4) as usize);
        for p in rgba.pixels() {
            let a = p[3] as u32;
            let inv = 255 - a;
            let r = ((p[0] as u32 * a + bg_r as u32 * inv) / 255) as u8;
            let g = ((p[1] as u32 * a + bg_g as u32 * inv) / 255) as u8;
            let b = ((p[2] as u32 * a + bg_b as u32 * inv) / 255) as u8;
            out.push(b);
            out.push(g);
            out.push(r);
            out.push(255);
        }
        (w, h, out)
    }

    fn exe_from_args(args: impl IntoIterator<Item = String>) -> Option<PathBuf> {
        args.into_iter()
            .find_map(|a| a.strip_prefix("--exe=").map(PathBuf::from))
            .filter(|p| !p.as_os_str().is_empty())
    }

    fn version_from_args(args: impl IntoIterator<Item = String>) -> Option<String> {
        args.into_iter()
            .find_map(|a| a.strip_prefix("--version=").map(str::to_string))
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
    }

    struct EnumCtx {
        target_norm: String,
        self_pid: u32,
        found: HashSet<u32>,
    }

    fn normalize_win_path(p: &Path) -> String {
        p.to_string_lossy().replace('/', "\\").to_ascii_lowercase()
    }

    unsafe extern "system" fn enum_windows_cb(hwnd: HWND, lparam: LPARAM) -> windows::core::BOOL {
        unsafe {
            if !IsWindowVisible(hwnd).as_bool() {
                return true.into();
            }
            let ctx = &mut *(lparam.0 as *mut EnumCtx);
            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            if pid == 0 || pid == ctx.self_pid || ctx.found.contains(&pid) {
                return true.into();
            }
            if let Ok(proc_handle) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
                let mut buf = vec![0u16; 1024];
                let mut len = buf.len() as u32;
                let ok = QueryFullProcessImageNameW(
                    proc_handle,
                    PROCESS_NAME_WIN32,
                    windows::core::PWSTR(buf.as_mut_ptr()),
                    &mut len,
                )
                .is_ok();
                let _ = windows::Win32::Foundation::CloseHandle(proc_handle);
                if ok && len > 0 {
                    let path_str = String::from_utf16_lossy(&buf[..len as usize]);
                    if normalize_win_path(Path::new(&path_str)) == ctx.target_norm {
                        ctx.found.insert(pid);
                    }
                }
            }
            true.into()
        }
    }

    fn visible_pids_for_exe(target_exe: &Path) -> HashSet<u32> {
        let mut ctx = EnumCtx {
            target_norm: normalize_win_path(target_exe),
            self_pid: std::process::id(),
            found: HashSet::new(),
        };
        unsafe {
            let _ = EnumWindows(Some(enum_windows_cb), LPARAM(&mut ctx as *mut _ as isize));
        }
        ctx.found
    }

    unsafe fn paint_splash(hwnd: HWND) {
        unsafe {
            let mut ps = PAINTSTRUCT::default();
            let hdc = BeginPaint(hwnd, &mut ps);
            let mut rc = RECT::default();
            let _ = GetClientRect(hwnd, &mut rc);
            let w = rc.right - rc.left;
            let h = rc.bottom - rc.top;

            let mem_dc = CreateCompatibleDC(Some(hdc));
            let mem_bmp = CreateCompatibleBitmap(hdc, w, h);
            let old_bmp = SelectObject(mem_dc, mem_bmp.into());

            // Base dark surface
            let bg_brush = CreateSolidBrush(COLORREF(BG_COLOR));
            FillRect(mem_dc, &rc, bg_brush);
            let _ = DeleteObject(bg_brush.into());

            // Thin subtle border + top accent hairline
            let border_brush = CreateSolidBrush(COLORREF(BORDER_COLOR));
            FillRect(
                mem_dc,
                &RECT {
                    left: 0,
                    top: 0,
                    right: w,
                    bottom: 1,
                },
                border_brush,
            );
            FillRect(
                mem_dc,
                &RECT {
                    left: 0,
                    top: h - 1,
                    right: w,
                    bottom: h,
                },
                border_brush,
            );
            FillRect(
                mem_dc,
                &RECT {
                    left: 0,
                    top: 0,
                    right: 1,
                    bottom: h,
                },
                border_brush,
            );
            FillRect(
                mem_dc,
                &RECT {
                    left: w - 1,
                    top: 0,
                    right: w,
                    bottom: h,
                },
                border_brush,
            );
            let _ = DeleteObject(border_brush.into());

            let top_brush = CreateSolidBrush(COLORREF(ACCENT_COLOR));
            FillRect(
                mem_dc,
                &RECT {
                    left: 0,
                    top: 0,
                    right: w,
                    bottom: 2,
                },
                top_brush,
            );
            let _ = DeleteObject(top_brush.into());

            let (elapsed_ms, subtitle, logo_w, logo_h, logo_ptr_copy) = {
                let guard = STATE.lock().unwrap_or_else(|e| e.into_inner());
                if let Some(st) = guard.as_ref() {
                    (
                        st.start.elapsed().as_millis() as f64,
                        st.subtitle.clone(),
                        st.logo_w,
                        st.logo_h,
                        st.logo_bgra.clone(),
                    )
                } else {
                    (0.0, "Updating Visiglot...".to_string(), 0, 0, Vec::new())
                }
            };

            // Draw composited Visiglot icon
            if logo_w > 0 && logo_h > 0 && !logo_ptr_copy.is_empty() {
                let bmi = BITMAPINFO {
                    bmiHeader: BITMAPINFOHEADER {
                        biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                        biWidth: logo_w,
                        biHeight: -logo_h, // top-down DIB
                        biPlanes: 1,
                        biBitCount: 32,
                        biCompression: BI_RGB.0,
                        ..Default::default()
                    },
                    ..Default::default()
                };
                let draw_size = 76;
                let lx = (w - draw_size) / 2;
                let ly = 38;
                let _ = StretchDIBits(
                    mem_dc,
                    lx,
                    ly,
                    draw_size,
                    draw_size,
                    0,
                    0,
                    logo_w,
                    logo_h,
                    Some(logo_ptr_copy.as_ptr() as *const _),
                    &bmi,
                    DIB_RGB_COLORS,
                    SRCCOPY,
                );
            }

            SetBkMode(mem_dc, TRANSPARENT);

            // Title text
            let title_font = CreateFontW(
                -26,
                0,
                0,
                0,
                700,
                0,
                0,
                0,
                DEFAULT_CHARSET,
                OUT_DEFAULT_PRECIS,
                CLIP_DEFAULT_PRECIS,
                CLEARTYPE_QUALITY,
                0,
                w!("Segoe UI"),
            );
            let old_font = SelectObject(mem_dc, title_font.into());
            SetTextColor(mem_dc, COLORREF(TITLE_COLOR));
            let mut title_w = to_wide("Visiglot");
            let title_len = title_w.len() - 1;
            let mut title_rc = RECT {
                left: 0,
                top: 126,
                right: w,
                bottom: 164,
            };
            DrawTextW(
                mem_dc,
                &mut title_w[..title_len],
                &mut title_rc,
                DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOCLIP,
            );
            SelectObject(mem_dc, old_font);
            let _ = DeleteObject(title_font.into());

            // Subtitle text
            let sub_font = CreateFontW(
                -14,
                0,
                0,
                0,
                400,
                0,
                0,
                0,
                DEFAULT_CHARSET,
                OUT_DEFAULT_PRECIS,
                CLIP_DEFAULT_PRECIS,
                CLEARTYPE_QUALITY,
                0,
                w!("Segoe UI"),
            );
            let old_font2 = SelectObject(mem_dc, sub_font.into());
            SetTextColor(mem_dc, COLORREF(SUB_COLOR));
            let mut sub_w = to_wide(&subtitle);
            let sub_len = sub_w.len() - 1;
            let mut sub_rc = RECT {
                left: 24,
                top: 166,
                right: w - 24,
                bottom: 196,
            };
            DrawTextW(
                mem_dc,
                &mut sub_w[..sub_len],
                &mut sub_rc,
                DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOCLIP,
            );
            SelectObject(mem_dc, old_font2);
            let _ = DeleteObject(sub_font.into());

            // Smooth sweeping indeterminate progress bar
            let track_h = 4;
            let track_top = h - track_h;
            let track_brush = CreateSolidBrush(COLORREF(TRACK_COLOR));
            FillRect(
                mem_dc,
                &RECT {
                    left: 0,
                    top: track_top,
                    right: w,
                    bottom: h,
                },
                track_brush,
            );
            let _ = DeleteObject(track_brush.into());

            let period_ms = 1350.0;
            let phase = (elapsed_ms % period_ms) / period_ms;
            let bar_w = (w as f64 * 0.32) as i32;
            let bar_x = (-bar_w as f64 + phase * (w + bar_w) as f64) as i32;
            let accent_brush = CreateSolidBrush(COLORREF(ACCENT_COLOR));
            FillRect(
                mem_dc,
                &RECT {
                    left: bar_x.max(0),
                    top: track_top,
                    right: (bar_x + bar_w).min(w),
                    bottom: h,
                },
                accent_brush,
            );
            let _ = DeleteObject(accent_brush.into());

            let _ = BitBlt(hdc, 0, 0, w, h, Some(mem_dc), 0, 0, SRCCOPY);
            SelectObject(mem_dc, old_bmp);
            let _ = DeleteObject(mem_bmp.into());
            let _ = DeleteDC(mem_dc);
            let _ = EndPaint(hwnd, &ps);
        }
    }

    unsafe extern "system" fn wnd_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        unsafe {
            match msg {
                WM_ERASEBKGND => LRESULT(1),
                WM_PAINT => {
                    paint_splash(hwnd);
                    LRESULT(0)
                }
                WM_LBUTTONDOWN => {
                    let _ = DestroyWindow(hwnd);
                    LRESULT(0)
                }
                WM_TIMER => {
                    if wparam.0 == TIMER_FRAME {
                        let _ = InvalidateRect(Some(hwnd), None, false);
                    } else if wparam.0 == TIMER_POLL {
                        let should_close = {
                            let guard = STATE.lock().unwrap_or_else(|e| e.into_inner());
                            if let Some(st) = guard.as_ref() {
                                if st.start.elapsed() >= GIVE_UP {
                                    true
                                } else {
                                    let now_pids = visible_pids_for_exe(&st.target_exe);
                                    now_pids.iter().any(|p| !st.baseline_pids.contains(p))
                                }
                            } else {
                                true
                            }
                        };
                        if should_close {
                            let _ = KillTimer(Some(hwnd), TIMER_FRAME);
                            let _ = KillTimer(Some(hwnd), TIMER_POLL);
                            std::thread::sleep(Duration::from_millis(250));
                            let _ = DestroyWindow(hwnd);
                        }
                    }
                    LRESULT(0)
                }
                WM_DESTROY => {
                    PostQuitMessage(0);
                    LRESULT(0)
                }
                _ => DefWindowProcW(hwnd, msg, wparam, lparam),
            }
        }
    }

    pub fn run_window(args: Vec<String>) {
        let Some(target_exe) = exe_from_args(args.clone()) else {
            return;
        };
        let version = version_from_args(args);
        let subtitle = match version {
            Some(v) => format!("Updating to v{v}..."),
            None => "Applying update...".to_string(),
        };
        let baseline_pids = visible_pids_for_exe(&target_exe);
        let (logo_w, logo_h, logo_bgra) = decode_logo_composited(0x19, 0x19, 0x18);

        *STATE.lock().unwrap_or_else(|e| e.into_inner()) = Some(SplashState {
            start: Instant::now(),
            target_exe,
            baseline_pids,
            subtitle,
            logo_w,
            logo_h,
            logo_bgra,
        });

        unsafe {
            let hinst = GetModuleHandleW(None).unwrap_or_default();
            let class_name = w!("VisiglotUpdateSplash");
            let wc = WNDCLASSW {
                lpfnWndProc: Some(wnd_proc),
                hInstance: hinst.into(),
                lpszClassName: class_name,
                hCursor: LoadCursorW(None, IDC_ARROW).unwrap_or_default(),
                ..Default::default()
            };
            RegisterClassW(&wc);

            let sx = GetSystemMetrics(SM_CXSCREEN);
            let sy = GetSystemMetrics(SM_CYSCREEN);
            let x = (sx - WIN_W) / 2;
            let y = (sy - WIN_H) / 2;

            let Ok(hwnd) = CreateWindowExW(
                WS_EX_TOPMOST | WS_EX_TOOLWINDOW,
                class_name,
                w!("Visiglot Update"),
                WS_POPUP | WS_VISIBLE,
                x,
                y,
                WIN_W,
                WIN_H,
                None,
                None,
                Some(hinst.into()),
                None,
            ) else {
                return;
            };

            let corner_pref = DWMWCP_ROUND;
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_WINDOW_CORNER_PREFERENCE,
                &corner_pref as *const _ as *const _,
                std::mem::size_of_val(&corner_pref) as u32,
            );

            let _ = ShowWindow(hwnd, SW_SHOW);
            SetTimer(Some(hwnd), TIMER_FRAME, FRAME_MS, None);
            SetTimer(Some(hwnd), TIMER_POLL, POLL_MS, None);

            let mut msg = MSG::default();
            while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        }
    }

    pub fn launch(target_version: Option<&str>) -> Option<std::process::Child> {
        let me = std::env::current_exe().ok()?;
        let dir = std::env::temp_dir().join("visiglot-update");
        let _ = std::fs::create_dir_all(&dir);
        let copy = dir.join("visiglot-update.exe");
        std::fs::copy(&me, &copy).ok()?;

        let mut cmd = std::process::Command::new(&copy);
        cmd.arg(super::ARG)
            .arg(format!("--exe={}", me.display()))
            .current_dir(std::env::temp_dir());
        if let Some(v) = target_version.filter(|s| !s.trim().is_empty()) {
            cmd.arg(format!("--version={}", v.trim()));
        }
        cmd.spawn().ok()
    }
}

/// Returns `true` when the process was launched strictly to display the update splash window.
pub fn is_splash_process(args: &[String]) -> bool {
    args.iter().any(|a| a == ARG)
}

/// Runs the native splash window on Windows and blocks until the new app window appears,
/// the user clicks to dismiss it, or 120 seconds elapse.
pub fn run_if_requested(args: &[String]) -> bool {
    if !is_splash_process(args) {
        return false;
    }
    #[cfg(windows)]
    win::run_window(args.to_vec());
    true
}

/// Launches a detached copy of the current executable from `%TEMP%` to display the update splash.
pub fn launch(target_version: Option<&str>) -> Option<std::process::Child> {
    #[cfg(windows)]
    {
        win::launch(target_version)
    }
    #[cfg(not(windows))]
    {
        let _ = target_version;
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_update_splash_flag() {
        assert!(!is_splash_process(&["visiglot.exe".to_string()]));
        assert!(is_splash_process(&[
            "visiglot.exe".to_string(),
            ARG.to_string(),
            "--exe=C:\\Visiglot\\visiglot.exe".to_string()
        ]));
    }
}
