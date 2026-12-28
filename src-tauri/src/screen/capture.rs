use image::{ImageBuffer, Rgba};
use serde::{Deserialize, Serialize};
#[cfg(windows)]
use std::io::Cursor;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScreenBounds {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

#[cfg(windows)]
pub(super) mod win_capture {
    use super::*;
    use windows::Win32::Graphics::Gdi::{
        BI_RGB, BITMAPINFO, BITMAPINFOHEADER, BitBlt, CreateCompatibleBitmap, CreateCompatibleDC,
        DIB_RGB_COLORS, DeleteDC, DeleteObject, GetDC, GetDIBits, HBITMAP, HDC, HGDIOBJ, ReleaseDC,
        SRCCOPY, SelectObject,
    };

    const MAX_CAPTURE_BYTES: usize = 256 * 1024 * 1024;

    pub(in super::super) fn checked_rgba_byte_len(
        width: i32,
        height: i32,
    ) -> Result<usize, String> {
        if width <= 0 || height <= 0 {
            return Err("Invalid screen bounds".to_string());
        }
        (width as usize)
            .checked_mul(height as usize)
            .and_then(|px| px.checked_mul(4))
            .filter(|&n| n <= MAX_CAPTURE_BYTES)
            .ok_or_else(|| "Capture region exceeds safety limits".to_string())
    }

    pub(in super::super) fn make_top_down_bgra_bitmap_info(width: i32, height: i32) -> BITMAPINFO {
        let bi_size_image = checked_rgba_byte_len(width, height)
            .ok()
            .and_then(|n| u32::try_from(n).ok())
            .unwrap_or(0);
        BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: width,
                biHeight: -height, // top-down
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                biSizeImage: bi_size_image,
                biXPelsPerMeter: 0,
                biYPelsPerMeter: 0,
                biClrUsed: 0,
                biClrImportant: 0,
            },
            bmiColors: [windows::Win32::Graphics::Gdi::RGBQUAD::default()],
        }
    }

    pub(in super::super) struct ScreenDcGuard(HDC);

    impl ScreenDcGuard {
        pub(in super::super) fn acquire() -> Result<Self, String> {
            let hdc_screen = unsafe { GetDC(None) };
            if hdc_screen.is_invalid() {
                return Err("Failed to get screen DC".to_string());
            }
            Ok(Self(hdc_screen))
        }

        pub(in super::super) fn hdc(&self) -> HDC {
            self.0
        }
    }

    impl Drop for ScreenDcGuard {
        fn drop(&mut self) {
            unsafe {
                ReleaseDC(None, self.0);
            }
        }
    }

    pub(in super::super) struct OwnedMemorySurface {
        pub(in super::super) hdc: HDC,
        pub(in super::super) hbitmap: HBITMAP,
        old_bmp: HGDIOBJ,
    }

    impl OwnedMemorySurface {
        pub(in super::super) fn create(
            hdc_screen: HDC,
            width: i32,
            height: i32,
        ) -> Result<Self, String> {
            unsafe {
                let hdc = CreateCompatibleDC(Some(hdc_screen));
                if hdc.is_invalid() {
                    return Err("Failed to create memory DC".to_string());
                }
                let hbitmap = CreateCompatibleBitmap(hdc_screen, width, height);
                if hbitmap.is_invalid() {
                    let _ = DeleteDC(hdc);
                    return Err("Failed to create compatible bitmap".to_string());
                }
                let old_bmp = SelectObject(hdc, hbitmap.into());
                if old_bmp.0.is_null() || old_bmp.0 == -1isize as *mut std::ffi::c_void {
                    let _ = DeleteObject(hbitmap.into());
                    let _ = DeleteDC(hdc);
                    return Err("Failed to select compatible bitmap into memory DC".to_string());
                }
                Ok(Self {
                    hdc,
                    hbitmap,
                    old_bmp,
                })
            }
        }
    }

    impl Drop for OwnedMemorySurface {
        fn drop(&mut self) {
            unsafe {
                SelectObject(self.hdc, self.old_bmp);
                let _ = DeleteObject(self.hbitmap.into());
                let _ = DeleteDC(self.hdc);
            }
        }
    }

    pub fn capture_screen_raw(
        bounds: &ScreenBounds,
    ) -> Result<ImageBuffer<Rgba<u8>, Vec<u8>>, String> {
        let width = bounds.width;
        let height = bounds.height;

        let byte_len = checked_rgba_byte_len(width, height)?;
        let _bi_size = u32::try_from(byte_len)
            .map_err(|_| "Capture region exceeds 32-bit DIB buffer limit".to_string())?;

        let buffer = unsafe {
            let screen_dc = ScreenDcGuard::acquire()?;
            let surface = OwnedMemorySurface::create(screen_dc.hdc(), width, height)?;

            // Copy from screen to memory DC
            let blt_res = BitBlt(
                surface.hdc,
                0,
                0,
                width,
                height,
                Some(screen_dc.hdc()),
                bounds.x,
                bounds.y,
                SRCCOPY,
            );

            if blt_res.is_err() {
                return Err("BitBlt screen capture failed".to_string());
            }

            let mut bmi = make_top_down_bgra_bitmap_info(width, height);

            let mut buffer = vec![0u8; byte_len];
            let lines = GetDIBits(
                surface.hdc,
                surface.hbitmap,
                0,
                height as u32,
                Some(buffer.as_mut_ptr() as *mut _),
                &mut bmi,
                DIB_RGB_COLORS,
            );

            drop(surface);
            drop(screen_dc);

            if lines == 0 || lines as i32 != height {
                return Err("GetDIBits failed".to_string());
            }
            buffer
        };

        // GDI returns BGRA, convert to RGBA
        let mut img_buf = ImageBuffer::<Rgba<u8>, Vec<u8>>::new(width as u32, height as u32);
        for y in 0..height as u32 {
            for x in 0..width as u32 {
                let idx = ((y as usize) * (width as usize) + (x as usize)) * 4;
                let b = buffer[idx];
                let g = buffer[idx + 1];
                let r = buffer[idx + 2];
                img_buf.put_pixel(x, y, Rgba([r, g, b, 255u8]));
            }
        }

        Ok(img_buf)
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
    let width_u64 = (x1 as i64 - x2 as i64).unsigned_abs();
    let height_u64 = (y1 as i64 - y2 as i64).unsigned_abs();

    if width_u64 == 0 || height_u64 == 0 {
        return Err("Area width and height must be greater than 0".to_string());
    }

    #[cfg(windows)]
    {
        let left = x1.min(x2);
        let top = y1.min(y2);
        let width = i32::try_from(width_u64)
            .map_err(|_| "Capture region exceeds safety limits".to_string())?;
        let height = i32::try_from(height_u64)
            .map_err(|_| "Capture region exceeds safety limits".to_string())?;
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
        let _ = (width_u64, height_u64);
        Err("Unsupported platform".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn capture_region_rejects_zero_area() {
        assert!(capture_region(10, 10, 10, 50).is_err());
        assert!(capture_region(10, 10, 50, 10).is_err());
    }

    #[test]
    fn capture_region_raw_rejects_non_positive_bounds() {
        assert!(
            capture_region_raw(&ScreenBounds {
                x: 0,
                y: 0,
                width: 0,
                height: 10,
            })
            .is_err()
        );
        assert!(
            capture_region_raw(&ScreenBounds {
                x: 0,
                y: 0,
                width: 10,
                height: -5,
            })
            .is_err()
        );
    }

    #[cfg(windows)]
    #[test]
    fn top_down_bgra_bitmap_info_sets_expected_header() {
        let bmi = win_capture::make_top_down_bgra_bitmap_info(320, 180);
        assert_eq!(bmi.bmiHeader.biWidth, 320);
        assert_eq!(bmi.bmiHeader.biHeight, -180);
        assert_eq!(bmi.bmiHeader.biPlanes, 1);
        assert_eq!(bmi.bmiHeader.biBitCount, 32);
        assert_eq!(bmi.bmiHeader.biSizeImage, 320 * 180 * 4);
    }

    #[cfg(windows)]
    #[test]
    fn checked_rgba_byte_len_rejects_overflow_and_oversized_regions() {
        assert_eq!(win_capture::checked_rgba_byte_len(10, 10).unwrap(), 400);
        assert!(win_capture::checked_rgba_byte_len(0, 10).is_err());
        assert!(win_capture::checked_rgba_byte_len(32768, 32769).is_err());
        assert!(win_capture::checked_rgba_byte_len(i32::MAX, 2).is_err());
        assert!(capture_region(i32::MIN, 0, i32::MAX, 10).is_err());
    }

    #[cfg(windows)]
    #[test]
    fn owned_memory_surface_creates_and_drops_cleanly() {
        let screen_dc = win_capture::ScreenDcGuard::acquire().expect("screen dc");
        let surface =
            win_capture::OwnedMemorySurface::create(screen_dc.hdc(), 8, 8).expect("surface");
        assert!(!surface.hdc.is_invalid());
        assert!(!surface.hbitmap.is_invalid());
    }
}
