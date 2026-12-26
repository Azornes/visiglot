#![allow(unsafe_op_in_unsafe_fn)]

use super::capture::win_capture::{
    make_top_down_bgra_bitmap_info, OwnedMemorySurface, ScreenDcGuard,
};
use super::capture::ScreenBounds;
use std::sync::atomic::{AtomicBool, Ordering};
use windows::core::w;
use windows::Win32::Foundation::{COLORREF, HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows::Win32::Graphics::Gdi::{
    BeginPaint, BitBlt, CreatePen, CreateSolidBrush, DeleteObject, EndPaint, FillRect, GetDIBits,
    GetStockObject, InvalidateRect, LineTo, MoveToEx, Rectangle, SelectObject, SetBkMode,
    SetDIBits, SetTextColor, TextOutW, DIB_RGB_COLORS, HBITMAP, HDC, HOLLOW_BRUSH, PAINTSTRUCT,
    PS_DOT, PS_SOLID, SRCCOPY, TRANSPARENT,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{ReleaseCapture, SetCapture, VK_ESCAPE};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GetMessageW,
    GetSystemMetrics, GetWindowLongPtrW, LoadCursorW, PostQuitMessage, RegisterClassW, SetCursor,
    SetWindowLongPtrW, ShowWindow, TranslateMessage, GWLP_USERDATA, IDC_CROSS, MSG,
    SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN, SW_SHOW,
    WNDCLASSW, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_POPUP,
};

static IS_SNIPPING_ACTIVE: AtomicBool = AtomicBool::new(false);

#[allow(dead_code)]
struct SnippingState {
    virtual_x: i32,
    virtual_y: i32,
    virtual_w: i32,
    virtual_h: i32,
    hdc_orig: HDC,
    hbm_orig: HBITMAP,
    hdc_dimmed: HDC,
    hbm_dimmed: HBITMAP,
    hdc_back: HDC,
    hbm_back: HBITMAP,
    is_dragging: bool,
    start_x: i32,
    start_y: i32,
    current_x: i32,
    current_y: i32,
    result: Option<ScreenBounds>,
}

unsafe extern "system" fn snipping_wnd_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    use windows::Win32::UI::WindowsAndMessaging::{
        WM_CREATE, WM_DESTROY, WM_ERASEBKGND, WM_KEYDOWN, WM_LBUTTONDOWN, WM_LBUTTONUP,
        WM_MOUSEMOVE, WM_PAINT, WM_RBUTTONDOWN, WM_SETCURSOR,
    };

    let state_ptr = GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *mut SnippingState;

    match msg {
        WM_CREATE => {
            let create_struct = lparam.0 as *const windows::Win32::UI::WindowsAndMessaging::CREATESTRUCTW;
            if !create_struct.is_null() {
                let init_state = (*create_struct).lpCreateParams as usize;
                SetWindowLongPtrW(hwnd, GWLP_USERDATA, init_state as isize);
            }
            let _ = SetCursor(Some(LoadCursorW(None, IDC_CROSS).unwrap_or_default()));
            LRESULT(0)
        }
        WM_SETCURSOR => {
            let _ = SetCursor(Some(LoadCursorW(None, IDC_CROSS).unwrap_or_default()));
            LRESULT(1)
        }
        WM_LBUTTONDOWN => {
            if !state_ptr.is_null() {
                let state = &mut *state_ptr;
                SetCapture(hwnd);
                state.is_dragging = true;
                state.start_x = (lparam.0 as i32 & 0xFFFF) as i16 as i32;
                state.start_y = ((lparam.0 as i32 >> 16) & 0xFFFF) as i16 as i32;
                state.current_x = state.start_x;
                state.current_y = state.start_y;
                let _ = InvalidateRect(Some(hwnd), None, false);
            }
            LRESULT(0)
        }
        WM_MOUSEMOVE => {
            if !state_ptr.is_null() {
                let state = &mut *state_ptr;
                state.current_x = (lparam.0 as i32 & 0xFFFF) as i16 as i32;
                state.current_y = ((lparam.0 as i32 >> 16) & 0xFFFF) as i16 as i32;
                let _ = InvalidateRect(Some(hwnd), None, false);
            }
            LRESULT(0)
        }
        WM_LBUTTONUP => {
            if !state_ptr.is_null() {
                let state = &mut *state_ptr;
                if state.is_dragging {
                    state.is_dragging = false;
                    let _ = ReleaseCapture();
                    let x1 = state.start_x.min(state.current_x);
                    let y1 = state.start_y.min(state.current_y);
                    let x2 = state.start_x.max(state.current_x);
                    let y2 = state.start_y.max(state.current_y);
                    let width = x2 - x1;
                    let height = y2 - y1;

                    if width > 5 && height > 5 {
                        state.result = Some(ScreenBounds {
                            x: state.virtual_x + x1,
                            y: state.virtual_y + y1,
                            width,
                            height,
                        });
                    }
                    let _ = DestroyWindow(hwnd);
                }
            }
            LRESULT(0)
        }
        WM_RBUTTONDOWN => {
            if !state_ptr.is_null() {
                let state = &mut *state_ptr;
                let _ = ReleaseCapture();
                state.result = None;
            }
            let _ = DestroyWindow(hwnd);
            LRESULT(0)
        }
        WM_KEYDOWN => {
            if wparam.0 == VK_ESCAPE.0 as usize {
                if !state_ptr.is_null() {
                    let state = &mut *state_ptr;
                    let _ = ReleaseCapture();
                    state.result = None;
                }
                let _ = DestroyWindow(hwnd);
            }
            LRESULT(0)
        }
        WM_ERASEBKGND => LRESULT(1), // Prevent background erase flicker
        WM_PAINT => {
            if !state_ptr.is_null() {
                let state = &mut *state_ptr;
                let mut ps = PAINTSTRUCT::default();
                let hdc = BeginPaint(hwnd, &mut ps);

                // 1. Draw dimmed snapshot onto double-buffer backbuffer
                let _ = BitBlt(
                    state.hdc_back,
                    0,
                    0,
                    state.virtual_w,
                    state.virtual_h,
                    Some(state.hdc_dimmed),
                    0,
                    0,
                    SRCCOPY,
                );

                let cur_x = state.current_x;
                let cur_y = state.current_y;

                // 2. If dragging selection rectangle: punch out original brightness & draw borders
                if state.is_dragging {
                    let left = state.start_x.min(cur_x);
                    let top = state.start_y.min(cur_y);
                    let width = (state.start_x - cur_x).abs();
                    let height = (state.start_y - cur_y).abs();

                    if width > 0 && height > 0 {
                        // Restore clear pixels from original snapshot
                        let _ = BitBlt(
                            state.hdc_back,
                            left,
                            top,
                            width,
                            height,
                            Some(state.hdc_orig),
                            left,
                            top,
                            SRCCOPY,
                        );

                        // Orange rectangle border (#F97316 -> 0x001673F9 BGR)
                        let pen = CreatePen(PS_SOLID, 2, COLORREF(0x001673F9));
                        let old_pen = SelectObject(state.hdc_back, pen.into());
                        let hollow_brush = GetStockObject(HOLLOW_BRUSH);
                        let old_brush = SelectObject(state.hdc_back, hollow_brush);

                        let _ = Rectangle(state.hdc_back, left, top, left + width, top + height);

                        SelectObject(state.hdc_back, old_brush);
                        SelectObject(state.hdc_back, old_pen);
                        let _ = DeleteObject(pen.into());

                        // Dimension badge (e.g. "450 × 120 px")
                        let badge_str = format!("{} × {} px", width, height);
                        let badge_utf16: Vec<u16> = badge_str.encode_utf16().collect();
                        let badge_w = (badge_utf16.len() as i32) * 8 + 18;
                        let badge_h = 24;
                        let badge_y = if top >= badge_h + 4 {
                            top - badge_h - 4
                        } else {
                            top + height + 6
                        };

                        let badge_rect = RECT {
                            left,
                            top: badge_y,
                            right: left + badge_w,
                            bottom: badge_y + badge_h,
                        };

                        let bg_brush = CreateSolidBrush(COLORREF(0x001E170F)); // Slate dark
                        let _ = FillRect(state.hdc_back, &badge_rect, bg_brush);
                        let _ = DeleteObject(bg_brush.into());

                        let _ = SetBkMode(state.hdc_back, TRANSPARENT);
                        let _ = SetTextColor(state.hdc_back, COLORREF(0x00FFFFFF));
                        let _ = TextOutW(
                            state.hdc_back,
                            left + 8,
                            badge_y + 4,
                            &badge_utf16,
                        );
                    }
                }

                // 3. Draw crosshairs across cursor
                let cross_pen = CreatePen(PS_DOT, 1, COLORREF(0x00B0B0B0));
                let old_cross_pen = SelectObject(state.hdc_back, cross_pen.into());
                let _ = MoveToEx(state.hdc_back, 0, cur_y, None);
                let _ = LineTo(state.hdc_back, state.virtual_w, cur_y);
                let _ = MoveToEx(state.hdc_back, cur_x, 0, None);
                let _ = LineTo(state.hdc_back, cur_x, state.virtual_h);
                SelectObject(state.hdc_back, old_cross_pen);
                let _ = DeleteObject(cross_pen.into());

                // 4. Blit backbuffer to window DC
                let _ = BitBlt(
                    hdc,
                    0,
                    0,
                    state.virtual_w,
                    state.virtual_h,
                    Some(state.hdc_back),
                    0,
                    0,
                    SRCCOPY,
                );

                let _ = EndPaint(hwnd, &ps);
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

pub fn run_native_snipping_overlay() -> Option<ScreenBounds> {
    // Prevent multiple concurrent snipping overlays
    if IS_SNIPPING_ACTIVE.compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst).is_err() {
        log::warn!("[Snipping] Overlay already active, ignoring request");
        return None;
    }

    let result = unsafe { run_snipping_internal() };
    IS_SNIPPING_ACTIVE.store(false, Ordering::SeqCst);
    result
}

unsafe fn run_snipping_internal() -> Option<ScreenBounds> {
    let virtual_x = GetSystemMetrics(SM_XVIRTUALSCREEN);
    let virtual_y = GetSystemMetrics(SM_YVIRTUALSCREEN);
    let virtual_w = GetSystemMetrics(SM_CXVIRTUALSCREEN);
    let virtual_h = GetSystemMetrics(SM_CYVIRTUALSCREEN);

    if virtual_w <= 0 || virtual_h <= 0 {
        return None;
    }

    let Ok(screen_dc) = ScreenDcGuard::acquire() else {
        return None;
    };

    // 1. Create original snapshot
    let Ok(orig_surface) = OwnedMemorySurface::create(screen_dc.hdc(), virtual_w, virtual_h) else {
        return None;
    };

    let _ = BitBlt(
        orig_surface.hdc,
        0,
        0,
        virtual_w,
        virtual_h,
        Some(screen_dc.hdc()),
        virtual_x,
        virtual_y,
        SRCCOPY,
    );

    // 2. Create dimmed snapshot (pixel multiply by 0.5 for instant dark overlay)
    let Ok(dimmed_surface) = OwnedMemorySurface::create(screen_dc.hdc(), virtual_w, virtual_h) else {
        return None;
    };

    let mut bmi = make_top_down_bgra_bitmap_info(virtual_w, virtual_h);

    let mut pixels = vec![0u8; (virtual_w * virtual_h * 4) as usize];
    let lines = GetDIBits(
        orig_surface.hdc,
        orig_surface.hbitmap,
        0,
        virtual_h as u32,
        Some(pixels.as_mut_ptr() as *mut _),
        &mut bmi,
        DIB_RGB_COLORS,
    );

    if lines > 0 {
        // Darken by ~50%
        for chunk in pixels.as_chunks_mut::<4>().0 {
            chunk[0] = (chunk[0] as u16 * 128 / 255) as u8; // B
            chunk[1] = (chunk[1] as u16 * 128 / 255) as u8; // G
            chunk[2] = (chunk[2] as u16 * 128 / 255) as u8; // R
        }
        let _ = SetDIBits(
            Some(dimmed_surface.hdc),
            dimmed_surface.hbitmap,
            0,
            virtual_h as u32,
            pixels.as_ptr() as *const _,
            &bmi,
            DIB_RGB_COLORS,
        );
    } else {
        // Fallback: BitBlt original to dimmed
        let _ = BitBlt(
            dimmed_surface.hdc,
            0,
            0,
            virtual_w,
            virtual_h,
            Some(orig_surface.hdc),
            0,
            0,
            SRCCOPY,
        );
    }

    // 3. Create double-buffer backbuffer
    let Ok(back_surface) = OwnedMemorySurface::create(screen_dc.hdc(), virtual_w, virtual_h) else {
        return None;
    };

    drop(screen_dc);

    // 4. Register window class
    let class_name = w!("OcrSnippingOverlayClass");
    let wc = WNDCLASSW {
        lpfnWndProc: Some(snipping_wnd_proc),
        lpszClassName: class_name,
        hCursor: LoadCursorW(None, IDC_CROSS).unwrap_or_default(),
        ..Default::default()
    };

    let _ = RegisterClassW(&wc);

    let mut state = Box::new(SnippingState {
        virtual_x,
        virtual_y,
        virtual_w,
        virtual_h,
        hdc_orig: orig_surface.hdc,
        hbm_orig: orig_surface.hbitmap,
        hdc_dimmed: dimmed_surface.hdc,
        hbm_dimmed: dimmed_surface.hbitmap,
        hdc_back: back_surface.hdc,
        hbm_back: back_surface.hbitmap,
        is_dragging: false,
        start_x: 0,
        start_y: 0,
        current_x: 0,
        current_y: 0,
        result: None,
    });

    let state_ptr = &mut *state as *mut SnippingState;

    let hwnd = CreateWindowExW(
        WS_EX_TOPMOST | WS_EX_TOOLWINDOW,
        class_name,
        w!("Snipping Tool"),
        WS_POPUP,
        virtual_x,
        virtual_y,
        virtual_w,
        virtual_h,
        None,
        None,
        None,
        Some(state_ptr as *const _),
    );

    if hwnd.is_err() {
        log::error!("[Snipping] Nie udało się utworzyć okna zaznaczania");
        return None;
    }

    let hwnd = hwnd.unwrap();
    let _ = ShowWindow(hwnd, SW_SHOW);

    // 5. Message pump for modal snipping window
    let mut msg = MSG::default();
    while GetMessageW(&mut msg, None, 0, 0).into() {
        let _ = TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }

    state.result
}
