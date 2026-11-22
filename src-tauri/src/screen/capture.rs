use image::{ImageBuffer, Rgba};
use serde::{Deserialize, Serialize};
use std::io::Cursor;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScreenBounds {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

#[cfg(windows)]
mod win_capture {
    use super::*;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::Graphics::Gdi::{
        BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC,
        GetDIBits, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
        HBITMAP, HDC, SRCCOPY,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GetSystemMetrics, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN,
        SM_YVIRTUALSCREEN,
    };

    pub fn get_virtual_screen_bounds() -> ScreenBounds {
        unsafe {
            let x = GetSystemMetrics(SM_XVIRTUALSCREEN);
            let y = GetSystemMetrics(SM_YVIRTUALSCREEN);
            let width = GetSystemMetrics(SM_CXVIRTUALSCREEN);
            let height = GetSystemMetrics(SM_CYVIRTUALSCREEN);

            ScreenBounds {
                x,
                y,
                width,
                height,
            }
        }
    }

    pub fn capture_screen_raw(bounds: &ScreenBounds) -> Result<ImageBuffer<Rgba<u8>, Vec<u8>>, String> {
        let width = bounds.width;
        let height = bounds.height;

        if width <= 0 || height <= 0 {
            return Err("Invalid screen bounds".to_string());
        }

        unsafe {
            let hdc_screen: HDC = GetDC(HWND(std::ptr::null_mut()));
            if hdc_screen.is_invalid() {
                return Err("Failed to get screen DC".to_string());
            }

            let hdc_mem: HDC = CreateCompatibleDC(hdc_screen);
            if hdc_mem.is_invalid() {
                ReleaseDC(HWND(std::ptr::null_mut()), hdc_screen);
                return Err("Failed to create memory DC".to_string());
            }

            let hbitmap: HBITMAP = CreateCompatibleBitmap(hdc_screen, width, height);
            if hbitmap.is_invalid() {
                let _ = DeleteDC(hdc_mem);
                ReleaseDC(HWND(std::ptr::null_mut()), hdc_screen);
                return Err("Failed to create compatible bitmap".to_string());
            }

            let old_bmp = SelectObject(hdc_mem, hbitmap);

            // Copy from screen to memory DC
            let blt_res = BitBlt(
                hdc_mem,
                0,
                0,
                width,
                height,
                hdc_screen,
                bounds.x,
                bounds.y,
                SRCCOPY,
            );

            if blt_res.is_err() {
                SelectObject(hdc_mem, old_bmp);
                let _ = DeleteObject(hbitmap);
                let _ = DeleteDC(hdc_mem);
                ReleaseDC(HWND(std::ptr::null_mut()), hdc_screen);
                return Err("BitBlt screen capture failed".to_string());
            }

            let mut bmi = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: width,
                    biHeight: -height, // top-down
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB.0,
                    biSizeImage: (width * height * 4) as u32,
                    biXPelsPerMeter: 0,
                    biYPelsPerMeter: 0,
                    biClrUsed: 0,
                    biClrImportant: 0,
                },
                bmiColors: [windows::Win32::Graphics::Gdi::RGBQUAD::default()],
            };

            let mut buffer = vec![0u8; (width * height * 4) as usize];
            let lines = GetDIBits(
                hdc_mem,
                hbitmap,
                0,
                height as u32,
                Some(buffer.as_mut_ptr() as *mut _),
                &mut bmi,
                DIB_RGB_COLORS,
            );

            SelectObject(hdc_mem, old_bmp);
            let _ = DeleteObject(hbitmap);
            let _ = DeleteDC(hdc_mem);
            ReleaseDC(HWND(std::ptr::null_mut()), hdc_screen);

            if lines == 0 {
                return Err("GetDIBits failed".to_string());
            }

            // GDI returns BGRA, convert to RGBA
            let mut img_buf = ImageBuffer::<Rgba<u8>, Vec<u8>>::new(width as u32, height as u32);
            for y in 0..height as u32 {
                for x in 0..width as u32 {
                    let idx = ((y * (width as u32) + x) * 4) as usize;
                    let b = buffer[idx];
                    let g = buffer[idx + 1];
                    let r = buffer[idx + 2];
                    let a = 255u8;
                    img_buf.put_pixel(x, y, Rgba([r, g, b, a]));
                }
            }

            Ok(img_buf)
        }
    }
}

pub fn capture_full_screen() -> Result<(ScreenBounds, Vec<u8>), String> {
    #[cfg(windows)]
    {
        let bounds = win_capture::get_virtual_screen_bounds();
        let img = win_capture::capture_screen_raw(&bounds)?;
        let mut bytes: Vec<u8> = Vec::new();
        img.write_to(&mut Cursor::new(&mut bytes), image::ImageFormat::Png)
            .map_err(|e| e.to_string())?;
        Ok((bounds, bytes))
    }
    #[cfg(not(windows))]
    {
        Err("Unsupported platform for screen capture".to_string())
    }
}

pub fn capture_region_raw(bounds: &ScreenBounds) -> Result<ImageBuffer<Rgba<u8>, Vec<u8>>, String> {
    #[cfg(windows)]
    {
        win_capture::capture_screen_raw(bounds)
    }
    #[cfg(not(windows))]
    {
        let _ = bounds;
        Err("Unsupported platform for screen capture".to_string())
    }
}

pub fn capture_region(x1: i32, y1: i32, x2: i32, y2: i32) -> Result<Vec<u8>, String> {
    let left = x1.min(x2);
    let top = y1.min(y2);
    let width = (x1 - x2).abs();
    let height = (y1 - y2).abs();

    if width <= 0 || height <= 0 {
        return Err("Area width and height must be greater than 0".to_string());
    }

    #[cfg(windows)]
    {
        let region_bounds = ScreenBounds {
            x: left,
            y: top,
            width,
            height,
        };
        let img = win_capture::capture_screen_raw(&region_bounds)?;
        let mut bytes: Vec<u8> = Vec::new();
        img.write_to(&mut Cursor::new(&mut bytes), image::ImageFormat::Png)
            .map_err(|e| e.to_string())?;
        Ok(bytes)
    }
    #[cfg(not(windows))]
    {
        Err("Unsupported platform".to_string())
    }
}
