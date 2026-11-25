use abi_stable::{
    export_root_module,
    prefix_type::PrefixTypeTrait,
    sabi_extern_fn,
    sabi_trait::TD_Opaque,
    std_types::{RBoxError, ROk, ROption, RResult, RSlice, RSome, RStr, RString},
};
use ocr_translator_sdk::*;
use serde::Deserialize;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};

#[derive(Default, Deserialize, Clone)]
struct OneOcrConfig {
    #[serde(
        default,
        alias = "models_dir",
        alias = "models_path",
        alias = "model_dir"
    )]
    one_ocr_models_dir: String,
    #[serde(default, alias = "dll_path")]
    one_ocr_dll_path: String,
    #[serde(default, alias = "model_path")]
    one_ocr_model_path: String,
    #[serde(default, alias = "one_ocr_max_lines")]
    max_lines: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct OneOcrArtifact {
    package_id: String,
    dll_path: PathBuf,
    model_path: PathBuf,
}

#[cfg(windows)]
mod win_impl {
    use super::*;
    use std::ffi::{CStr, CString, c_char, c_void};
    use std::path::Path;
    use windows_sys::Win32::Foundation::{ERROR_SUCCESS, FreeLibrary, GetLastError, HMODULE};
    use windows_sys::Win32::System::LibraryLoader::{
        GetProcAddress, LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR, LOAD_LIBRARY_SEARCH_SYSTEM32,
        LoadLibraryExW,
    };
    use windows_sys::Win32::System::Registry::{
        HKEY, HKEY_CURRENT_USER, KEY_READ, REG_SZ, RegCloseKey, RegEnumKeyExW, RegOpenKeyExW,
        RegQueryValueExW,
    };

    /// Model decryption keys used by Microsoft OneOCR across Windows 11 builds
    /// (2026 Photos/SnippingTool key + legacy fallback key).
    const ONEOCR_KEYS: [&str; 2] = [
        "J1hOqoFc2aPsF7+0g2c3WQ1L0fp1XwE/iWg5",
        "kj)TGtrK>f]b[Piow.gU+nC@s\"\"\"\"\"\"4",
    ];

    const SUBDIRS: [&str; 5] = [
        "",
        "SnippingTool",
        r"SnippingTool\SnippingTool.Vision.Interop",
        "SnippingToolSandbox",
        "PaintApp",
    ];

    #[repr(C)]
    struct OcrImg {
        /// 3 = BGRA8 (4 bytes per pixel)
        img_type: i32,
        width: i32,
        height: i32,
        _reserved: i32,
        step: i64,
        data: *const u8,
    }

    #[repr(C)]
    #[derive(Debug, Clone, Copy)]
    struct RawBoundingBox {
        x1: f32,
        y1: f32,
        x2: f32,
        y2: f32,
        x3: f32,
        y3: f32,
        x4: f32,
        y4: f32,
    }

    type CreateOcrInitOptionsFn = unsafe extern "C" fn(out_opts: *mut i64) -> i64;
    type SetDelayLoadFn = unsafe extern "C" fn(opts: i64, delay_load: u8) -> i64;
    type ReleaseHandleFn = unsafe extern "C" fn(handle: i64);
    type CreateOcrPipelineFn = unsafe extern "C" fn(
        model_path: *const c_char,
        key: *const c_char,
        init_opts: i64,
        out_pipeline: *mut i64,
    ) -> i64;
    type CreateOcrProcessOptionsFn = unsafe extern "C" fn(out_opts: *mut i64) -> i64;
    type SetMaxLinesFn = unsafe extern "C" fn(opts: i64, max_lines: i64) -> i64;
    type RunOcrPipelineFn = unsafe extern "C" fn(
        pipeline: i64,
        img: *const OcrImg,
        proc_opts: i64,
        out_result: *mut i64,
    ) -> i64;
    type GetCountFn = unsafe extern "C" fn(handle: i64, out_count: *mut i64) -> i64;
    type GetItemFn = unsafe extern "C" fn(parent: i64, index: i64, out_item: *mut i64) -> i64;
    type GetContentFn = unsafe extern "C" fn(item: i64, out_str: *mut *const c_char) -> i64;
    type GetBBoxFn = unsafe extern "C" fn(item: i64, out_box: *mut *const RawBoundingBox) -> i64;

    struct OneOcrVtbl {
        create_init_opts: CreateOcrInitOptionsFn,
        set_delay_load: SetDelayLoadFn,
        release_init_opts: ReleaseHandleFn,
        create_pipeline: CreateOcrPipelineFn,
        release_pipeline: ReleaseHandleFn,
        create_proc_opts: CreateOcrProcessOptionsFn,
        set_max_lines: SetMaxLinesFn,
        release_proc_opts: ReleaseHandleFn,
        run_pipeline: RunOcrPipelineFn,
        release_result: ReleaseHandleFn,
        get_line_count: GetCountFn,
        get_line: GetItemFn,
        get_line_content: GetContentFn,
        get_line_bbox: GetBBoxFn,
        get_line_word_count: GetCountFn,
        get_word: GetItemFn,
        get_word_content: GetContentFn,
        get_word_bbox: GetBBoxFn,
    }

    fn to_wide_null(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    fn path_to_wide_null(path: &Path) -> Vec<u16> {
        use std::os::windows::ffi::OsStrExt;
        path.as_os_str()
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    }

    fn from_wide_slice(buf: &[u16]) -> String {
        let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        String::from_utf16_lossy(&buf[..end])
    }

    struct PackageEntry {
        package_id: String,
        root: PathBuf,
    }

    fn find_packages_by_prefix(prefixes: &[&str]) -> Vec<PackageEntry> {
        let mut results = Vec::new();
        let subkey = to_wide_null(
            r"Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\Repository\Packages",
        );

        let mut hkey: HKEY = std::ptr::null_mut();
        if unsafe { RegOpenKeyExW(HKEY_CURRENT_USER, subkey.as_ptr(), 0, KEY_READ, &mut hkey) }
            == ERROR_SUCCESS
        {
            let value_name = to_wide_null("PackageRootFolder");
            let mut index: u32 = 0;
            loop {
                let mut name_buf = [0u16; 260];
                let mut name_len: u32 = name_buf.len() as u32;
                let enum_status = unsafe {
                    RegEnumKeyExW(
                        hkey,
                        index,
                        name_buf.as_mut_ptr(),
                        &mut name_len,
                        std::ptr::null_mut(),
                        std::ptr::null_mut(),
                        std::ptr::null_mut(),
                        std::ptr::null_mut(),
                    )
                };
                if enum_status != ERROR_SUCCESS {
                    break;
                }
                index += 1;

                let pkg_name = String::from_utf16_lossy(&name_buf[..name_len as usize]);
                if !prefixes.iter().any(|p| pkg_name.starts_with(p)) {
                    continue;
                }

                let pkg_wide = to_wide_null(&pkg_name);
                let mut pkg_key: HKEY = std::ptr::null_mut();
                if unsafe { RegOpenKeyExW(hkey, pkg_wide.as_ptr(), 0, KEY_READ, &mut pkg_key) }
                    != ERROR_SUCCESS
                {
                    continue;
                }

                let mut reg_type: u32 = 0;
                let mut data_len: u32 = 0;
                let q1 = unsafe {
                    RegQueryValueExW(
                        pkg_key,
                        value_name.as_ptr(),
                        std::ptr::null_mut(),
                        &mut reg_type,
                        std::ptr::null_mut(),
                        &mut data_len,
                    )
                };
                if q1 == ERROR_SUCCESS && reg_type == REG_SZ && data_len >= 2 {
                    let mut buf = vec![0u16; (data_len as usize + 1) / 2];
                    let q2 = unsafe {
                        RegQueryValueExW(
                            pkg_key,
                            value_name.as_ptr(),
                            std::ptr::null_mut(),
                            &mut reg_type,
                            buf.as_mut_ptr() as *mut u8,
                            &mut data_len,
                        )
                    };
                    if q2 == ERROR_SUCCESS {
                        let folder = PathBuf::from(from_wide_slice(&buf));
                        if folder.is_dir() {
                            results.push(PackageEntry {
                                package_id: pkg_name,
                                root: folder,
                            });
                        }
                    }
                }
                unsafe { RegCloseKey(pkg_key) };
            }
            unsafe { RegCloseKey(hkey) };
        }

        if results.is_empty() {
            let base = Path::new(r"C:\Program Files\WindowsApps");
            if let Ok(entries) = std::fs::read_dir(base) {
                for entry in entries.flatten() {
                    let name = entry.file_name().to_string_lossy().to_string();
                    if prefixes.iter().any(|p| name.starts_with(p)) && entry.path().is_dir() {
                        results.push(PackageEntry {
                            package_id: name,
                            root: entry.path(),
                        });
                    }
                }
            }
        }

        results.sort_by(|a, b| b.package_id.cmp(&a.package_id));
        results
    }

    fn try_dir_artifact(pkg_id: &str, base: &Path) -> Option<OneOcrArtifact> {
        if !base.is_dir() {
            return None;
        }
        for sub in SUBDIRS {
            let dir = if sub.is_empty() {
                base.to_path_buf()
            } else {
                base.join(sub)
            };
            let dll = dir.join("oneocr.dll");
            let model = dir.join("oneocr.onemodel");
            if dll.is_file() && model.is_file() {
                return Some(OneOcrArtifact {
                    package_id: pkg_id.to_string(),
                    dll_path: dll,
                    model_path: model,
                });
            }
        }
        None
    }

    pub(super) fn resolve_artifact(config: &OneOcrConfig) -> Result<OneOcrArtifact, String> {
        let cfg_dll = config.one_ocr_dll_path.trim();
        let cfg_model = config.one_ocr_model_path.trim();
        if !cfg_dll.is_empty() || !cfg_model.is_empty() {
            let dll_path = if !cfg_dll.is_empty() {
                PathBuf::from(cfg_dll)
            } else {
                PathBuf::from(cfg_model)
                    .parent()
                    .map(|p| p.join("oneocr.dll"))
                    .unwrap_or_else(|| PathBuf::from("oneocr.dll"))
            };
            let model_path = if !cfg_model.is_empty() {
                PathBuf::from(cfg_model)
            } else {
                dll_path
                    .parent()
                    .map(|p| p.join("oneocr.onemodel"))
                    .unwrap_or_else(|| PathBuf::from("oneocr.onemodel"))
            };
            if dll_path.is_file() && model_path.is_file() {
                return Ok(OneOcrArtifact {
                    package_id: "custom_paths".to_string(),
                    dll_path,
                    model_path,
                });
            }
        }

        let cfg_dir = config.one_ocr_models_dir.trim();
        if !cfg_dir.is_empty() {
            if let Some(art) = try_dir_artifact("custom_dir", Path::new(cfg_dir)) {
                return Ok(art);
            }
        }

        let mut local_candidates = Vec::new();
        if let Some(parent) = std::env::current_exe()
            .ok()
            .and_then(|e| e.parent().map(|p| p.to_path_buf()))
        {
            local_candidates.push(parent.join("models").join("one_ocr"));
            local_candidates.push(parent.join("plugins").join("one_ocr"));
        }
        local_candidates.push(PathBuf::from("models/one_ocr"));
        local_candidates.push(PathBuf::from("src-tauri/models/one_ocr"));
        local_candidates.push(PathBuf::from("../models/one_ocr"));
        local_candidates.push(PathBuf::from("plugins/one_ocr"));
        if let Some(local_data) = dirs::data_local_dir() {
            local_candidates.push(local_data.join("visiglot").join("models").join("one_ocr"));
        }
        for dir in local_candidates {
            if let Some(art) = try_dir_artifact("local", &dir) {
                return Ok(art);
            }
        }

        let mut pkgs = find_packages_by_prefix(&["Microsoft.ScreenSketch_"]);
        pkgs.extend(find_packages_by_prefix(&["Microsoft.Windows.Photos_"]));
        pkgs.extend(find_packages_by_prefix(&["Microsoft.Paint_"]));

        for pkg in pkgs {
            if let Some(art) = try_dir_artifact(&pkg.package_id, &pkg.root) {
                return Ok(art);
            }
        }

        Err(
            "Nie znaleziono modelu Windows OneOCR (oneocr.dll + oneocr.onemodel) w pakietach Microsoft ScreenSketch/Photos/Paint ani w katalogu models/one_ocr/."
                .to_string(),
        )
    }

    /// Stages read-only DLL copies into `%LOCALAPPDATA%\visiglot\runtime\<tag>\` when WindowsApps
    /// returns ERROR_ACCESS_DENIED (5) for LoadLibraryExW from an unpackaged desktop process.
    fn stage_dll_bundle(tag: &str, src_dir: &Path, dll_names: &[&str]) -> Result<PathBuf, String> {
        let sanitized: String = tag
            .chars()
            .map(|c| {
                if c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-' {
                    c
                } else {
                    '_'
                }
            })
            .collect();

        let cache_dir = dirs::data_local_dir()
            .unwrap_or_else(std::env::temp_dir)
            .join("visiglot")
            .join("runtime")
            .join(sanitized);

        std::fs::create_dir_all(&cache_dir).map_err(|e| {
            format!(
                "Nie udało się utworzyć folderu cache '{}': {e}",
                cache_dir.display()
            )
        })?;

        for name in dll_names {
            let src = src_dir.join(name);
            if !src.is_file() {
                continue;
            }
            let dst = cache_dir.join(name);
            let needs_copy = match (std::fs::metadata(&src), std::fs::metadata(&dst)) {
                (Ok(sm), Ok(dm)) => sm.len() != dm.len(),
                (Ok(_), Err(_)) => true,
                _ => false,
            };
            if needs_copy {
                std::fs::copy(&src, &dst).map_err(|e| {
                    format!("Nie udało się skopiować '{}' do cache: {e}", src.display())
                })?;
            }
        }

        Ok(cache_dir)
    }

    unsafe fn get_sym<T>(hmod: HMODULE, name: &[u8]) -> Result<T, String> {
        let ptr = unsafe { GetProcAddress(hmod, name.as_ptr()) };
        let Some(f) = ptr else {
            let s = CStr::from_bytes_with_nul(name)
                .map(|c| c.to_string_lossy().into_owned())
                .unwrap_or_default();
            return Err(format!("Brak symbolu {s} w oneocr.dll"));
        };
        Ok(unsafe { std::mem::transmute_copy::<*const c_void, T>(&(f as *const c_void)) })
    }

    pub(super) struct OneOcrEngine {
        hmodule: HMODULE,
        vtbl: OneOcrVtbl,
        init_opts: i64,
        pipeline: i64,
        proc_opts: i64,
    }

    unsafe impl Send for OneOcrEngine {}

    impl OneOcrEngine {
        pub(super) fn load(artifact: &OneOcrArtifact, max_lines: i64) -> Result<Self, String> {
            let model_str = artifact
                .model_path
                .to_str()
                .ok_or_else(|| "Nieprawidłowa ścieżka UTF-8 do oneocr.onemodel".to_string())?;
            let model_cstr = CString::new(model_str)
                .map_err(|_| "Ścieżka do oneocr.onemodel zawiera znak NUL".to_string())?;

            let flags = LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_SYSTEM32;
            let dll_wide = path_to_wide_null(&artifact.dll_path);
            let mut hmodule =
                unsafe { LoadLibraryExW(dll_wide.as_ptr(), std::ptr::null_mut(), flags) };
            if hmodule.is_null() {
                let err = unsafe { GetLastError() };
                if err == 5 {
                    let src_dir = artifact
                        .dll_path
                        .parent()
                        .ok_or_else(|| "Nieprawidłowy katalog oneocr.dll".to_string())?;
                    let tag = format!("oneocr_{}", artifact.package_id);
                    let cache_dir = stage_dll_bundle(
                        &tag,
                        src_dir,
                        &["oneocr.dll", "onnxruntime.dll", "Microsoft.ML.OnnxRuntime.dll"],
                    )?;
                    let staged_wide = path_to_wide_null(&cache_dir.join("oneocr.dll"));
                    hmodule = unsafe {
                        LoadLibraryExW(staged_wide.as_ptr(), std::ptr::null_mut(), flags)
                    };
                    if hmodule.is_null() {
                        let err2 = unsafe { GetLastError() };
                        return Err(format!(
                            "Nie udało się załadować oneocr.dll z cache (Win32 error: {err2})"
                        ));
                    }
                } else {
                    return Err(format!(
                        "Nie udało się załadować {} (Win32 error: {err})",
                        artifact.dll_path.display()
                    ));
                }
            }

            let vtbl = unsafe {
                let res = (|| -> Result<OneOcrVtbl, String> {
                    Ok(OneOcrVtbl {
                        create_init_opts: get_sym(hmodule, b"CreateOcrInitOptions\0")?,
                        set_delay_load: get_sym(hmodule, b"OcrInitOptionsSetUseModelDelayLoad\0")?,
                        release_init_opts: get_sym(hmodule, b"ReleaseOcrInitOptions\0")?,
                        create_pipeline: get_sym(hmodule, b"CreateOcrPipeline\0")?,
                        release_pipeline: get_sym(hmodule, b"ReleaseOcrPipeline\0")?,
                        create_proc_opts: get_sym(hmodule, b"CreateOcrProcessOptions\0")?,
                        set_max_lines: get_sym(
                            hmodule,
                            b"OcrProcessOptionsSetMaxRecognitionLineCount\0",
                        )?,
                        release_proc_opts: get_sym(hmodule, b"ReleaseOcrProcessOptions\0")?,
                        run_pipeline: get_sym(hmodule, b"RunOcrPipeline\0")?,
                        release_result: get_sym(hmodule, b"ReleaseOcrResult\0")?,
                        get_line_count: get_sym(hmodule, b"GetOcrLineCount\0")?,
                        get_line: get_sym(hmodule, b"GetOcrLine\0")?,
                        get_line_content: get_sym(hmodule, b"GetOcrLineContent\0")?,
                        get_line_bbox: get_sym(hmodule, b"GetOcrLineBoundingBox\0")?,
                        get_line_word_count: get_sym(hmodule, b"GetOcrLineWordCount\0")?,
                        get_word: get_sym(hmodule, b"GetOcrWord\0")?,
                        get_word_content: get_sym(hmodule, b"GetOcrWordContent\0")?,
                        get_word_bbox: get_sym(hmodule, b"GetOcrWordBoundingBox\0")?,
                    })
                })();
                match res {
                    Ok(v) => v,
                    Err(e) => {
                        FreeLibrary(hmodule);
                        return Err(e);
                    }
                }
            };

            let mut init_opts: i64 = 0;
            let rc = unsafe { (vtbl.create_init_opts)(&mut init_opts) };
            if rc != 0 || init_opts == 0 {
                unsafe { FreeLibrary(hmodule) };
                return Err(format!("CreateOcrInitOptions nie powiodło się (kod: {rc})"));
            }
            unsafe {
                let _ = (vtbl.set_delay_load)(init_opts, 0);
            }

            let mut pipeline: i64 = 0;
            let mut last_err = 0i64;
            for key in ONEOCR_KEYS {
                let key_cstr = CString::new(key).unwrap();
                let r = unsafe {
                    (vtbl.create_pipeline)(
                        model_cstr.as_ptr(),
                        key_cstr.as_ptr(),
                        init_opts,
                        &mut pipeline,
                    )
                };
                if r == 0 && pipeline != 0 {
                    last_err = 0;
                    break;
                }
                last_err = r;
            }
            if last_err != 0 || pipeline == 0 {
                unsafe {
                    (vtbl.release_init_opts)(init_opts);
                    FreeLibrary(hmodule);
                }
                return Err(format!(
                    "CreateOcrPipeline nie powiodło się dla oneocr.onemodel (kod: {last_err})"
                ));
            }

            let mut proc_opts: i64 = 0;
            let rc2 = unsafe { (vtbl.create_proc_opts)(&mut proc_opts) };
            if rc2 != 0 || proc_opts == 0 {
                unsafe {
                    (vtbl.release_pipeline)(pipeline);
                    (vtbl.release_init_opts)(init_opts);
                    FreeLibrary(hmodule);
                }
                return Err(format!(
                    "CreateOcrProcessOptions nie powiodło się (kod: {rc2})"
                ));
            }
            unsafe {
                let _ = (vtbl.set_max_lines)(proc_opts, max_lines.max(1));
            }

            Ok(Self {
                hmodule,
                vtbl,
                init_opts,
                pipeline,
                proc_opts,
            })
        }

        pub(super) fn set_max_lines(&mut self, max_lines: i64) {
            unsafe {
                let _ = (self.vtbl.set_max_lines)(self.proc_opts, max_lines.max(1));
            }
        }

        pub(super) fn recognize_rgba(
            &mut self,
            width: u32,
            height: u32,
            rgba: &[u8],
        ) -> Result<OcrStructuredResult, String> {
            let px_count = (width as usize)
                .checked_mul(height as usize)
                .ok_or_else(|| "Przepełnienie wymiarów obrazu".to_string())?;
            let expected_bytes = px_count
                .checked_mul(4)
                .ok_or_else(|| "Przepełnienie bufora RGBA".to_string())?;
            if rgba.len() < expected_bytes {
                return Err("Niekompletny bufor RGBA dla OneOCR".to_string());
            }

            // Convert RGBA8 -> BGRA8 (img_type = 3), compositing transparent pixels onto white
            let mut bgra = vec![0u8; expected_bytes];
            for (i, chunk) in rgba[..expected_bytes].chunks_exact(4).enumerate() {
                let o = i * 4;
                let a = chunk[3];
                if a == 255 {
                    bgra[o] = chunk[2];
                    bgra[o + 1] = chunk[1];
                    bgra[o + 2] = chunk[0];
                } else {
                    let alpha = a as u32;
                    let inv = 255 - alpha;
                    bgra[o] = ((chunk[2] as u32 * alpha + 255 * inv) / 255) as u8;
                    bgra[o + 1] = ((chunk[1] as u32 * alpha + 255 * inv) / 255) as u8;
                    bgra[o + 2] = ((chunk[0] as u32 * alpha + 255 * inv) / 255) as u8;
                }
                bgra[o + 3] = 255;
            }

            let img = OcrImg {
                img_type: 3,
                width: width as i32,
                height: height as i32,
                _reserved: 0,
                step: (width as i64) * 4,
                data: bgra.as_ptr(),
            };

            let mut result_handle: i64 = 0;
            let rc = unsafe {
                (self.vtbl.run_pipeline)(self.pipeline, &img, self.proc_opts, &mut result_handle)
            };
            if rc != 0 || result_handle == 0 {
                return Err(format!("RunOcrPipeline zwróciło błąd: {rc}"));
            }

            let mut line_count: i64 = 0;
            unsafe {
                let _ = (self.vtbl.get_line_count)(result_handle, &mut line_count);
            }

            let mut lines = Vec::with_capacity(line_count.max(0) as usize);
            let mut full_parts = Vec::with_capacity(line_count.max(0) as usize);

            for li in 0..line_count {
                let mut line_handle: i64 = 0;
                if unsafe { (self.vtbl.get_line)(result_handle, li, &mut line_handle) } != 0
                    || line_handle == 0
                {
                    continue;
                }

                let mut content_ptr: *const c_char = std::ptr::null();
                let text = if unsafe { (self.vtbl.get_line_content)(line_handle, &mut content_ptr) }
                    == 0
                    && !content_ptr.is_null()
                {
                    unsafe { CStr::from_ptr(content_ptr).to_string_lossy().into_owned() }
                } else {
                    String::new()
                };

                let mut word_count: i64 = 0;
                unsafe {
                    let _ = (self.vtbl.get_line_word_count)(line_handle, &mut word_count);
                }
                let mut words = Vec::with_capacity(word_count.max(0) as usize);
                let mut min_x = i32::MAX;
                let mut min_y = i32::MAX;
                let mut max_x = 0i32;
                let mut max_y = 0i32;

                for wi in 0..word_count {
                    let mut word_handle: i64 = 0;
                    if unsafe { (self.vtbl.get_word)(line_handle, wi, &mut word_handle) } != 0
                        || word_handle == 0
                    {
                        continue;
                    }
                    let mut w_ptr: *const c_char = std::ptr::null();
                    let w_text =
                        if unsafe { (self.vtbl.get_word_content)(word_handle, &mut w_ptr) } == 0
                            && !w_ptr.is_null()
                        {
                            unsafe { CStr::from_ptr(w_ptr).to_string_lossy().into_owned() }
                        } else {
                            String::new()
                        };

                    let mut w_box_ptr: *const RawBoundingBox = std::ptr::null();
                    if unsafe { (self.vtbl.get_word_bbox)(word_handle, &mut w_box_ptr) } == 0
                        && !w_box_ptr.is_null()
                    {
                        let b = unsafe { *w_box_ptr };
                        let (wx, wy, ww, wh) = quad_points_to_rect(&[
                            [b.x1, b.y1],
                            [b.x2, b.y2],
                            [b.x3, b.y3],
                            [b.x4, b.y4],
                        ]);
                        min_x = min_x.min(wx);
                        min_y = min_y.min(wy);
                        max_x = max_x.max(wx + ww as i32);
                        max_y = max_y.max(wy + wh as i32);
                        words.push(DetectedWord {
                            text: w_text,
                            x: wx,
                            y: wy,
                            width: ww,
                            height: wh,
                        });
                    }
                }

                let mut bbox_ptr: *const RawBoundingBox = std::ptr::null();
                let (lx, ly, lw, lh) = if unsafe {
                    (self.vtbl.get_line_bbox)(line_handle, &mut bbox_ptr)
                } == 0
                    && !bbox_ptr.is_null()
                {
                    let b = unsafe { *bbox_ptr };
                    quad_points_to_rect(&[
                        [b.x1, b.y1],
                        [b.x2, b.y2],
                        [b.x3, b.y3],
                        [b.x4, b.y4],
                    ])
                } else if min_x < i32::MAX {
                    (
                        min_x,
                        min_y,
                        (max_x - min_x).max(1) as u32,
                        (max_y - min_y).max(1) as u32,
                    )
                } else {
                    (0, 0, width.max(1), 20)
                };

                if !text.is_empty() {
                    full_parts.push(text.clone());
                }
                lines.push(DetectedLine {
                    text,
                    x: lx,
                    y: ly,
                    width: lw,
                    height: lh,
                    words,
                });
            }

            unsafe { (self.vtbl.release_result)(result_handle) };

            Ok(OcrStructuredResult {
                text: full_parts.join("\n"),
                lines,
            })
        }
    }

    impl Drop for OneOcrEngine {
        fn drop(&mut self) {
            unsafe {
                if self.proc_opts != 0 {
                    (self.vtbl.release_proc_opts)(self.proc_opts);
                    self.proc_opts = 0;
                }
                if self.pipeline != 0 {
                    (self.vtbl.release_pipeline)(self.pipeline);
                    self.pipeline = 0;
                }
                if self.init_opts != 0 {
                    (self.vtbl.release_init_opts)(self.init_opts);
                    self.init_opts = 0;
                }
                if !self.hmodule.is_null() {
                    FreeLibrary(self.hmodule);
                    self.hmodule = std::ptr::null_mut();
                }
            }
        }
    }
}

#[cfg(windows)]
struct OneOcrHolder {
    dll_path: PathBuf,
    model_path: PathBuf,
    engine: win_impl::OneOcrEngine,
}

#[cfg(windows)]
static ENGINE_HOLDER: OnceLock<Mutex<Option<OneOcrHolder>>> = OnceLock::new();

#[cfg(windows)]
fn get_engine_mutex() -> &'static Mutex<Option<OneOcrHolder>> {
    ENGINE_HOLDER.get_or_init(|| Mutex::new(None))
}

pub struct OneOcrPlugin {
    config: OneOcrConfig,
}

impl Default for OneOcrPlugin {
    fn default() -> Self {
        Self::new()
    }
}

impl OneOcrPlugin {
    pub fn new() -> Self {
        Self {
            config: OneOcrConfig::default(),
        }
    }

    #[cfg(windows)]
    fn run_ocr(&self, rgba_ptr: &[u8], width: u32, height: u32) -> Result<String, String> {
        let artifact = win_impl::resolve_artifact(&self.config)?;
        let max_lines = self.config.max_lines.unwrap_or(1000).max(1);

        let mut lock = get_engine_mutex()
            .lock()
            .map_err(|e| format!("Błąd blokady silnika OneOCR: {e}"))?;

        let needs_reload = match lock.as_ref() {
            Some(holder) => {
                holder.dll_path != artifact.dll_path || holder.model_path != artifact.model_path
            }
            None => true,
        };

        if needs_reload {
            let engine = win_impl::OneOcrEngine::load(&artifact, max_lines)?;
            *lock = Some(OneOcrHolder {
                dll_path: artifact.dll_path.clone(),
                model_path: artifact.model_path.clone(),
                engine,
            });
        }

        let holder = lock.as_mut().unwrap();
        holder.engine.set_max_lines(max_lines);
        let structured = holder.engine.recognize_rgba(width, height, rgba_ptr)?;
        serde_json::to_string(&structured)
            .map_err(|e| format!("Błąd serializacji wyniku OneOCR: {e}"))
    }

    #[cfg(not(windows))]
    fn run_ocr(&self, _rgba_ptr: &[u8], _width: u32, _height: u32) -> Result<String, String> {
        Err("Windows OneOCR jest dostępny tylko na platformie Windows 11".to_string())
    }
}

impl OcrEngine for OneOcrPlugin {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        if !config_json.is_empty()
            && let Ok(cfg) = serde_json::from_str::<OneOcrConfig>(config_json.as_str())
        {
            self.config = cfg;
        }
        ROk(())
    }

    fn recognize(
        &self,
        rgba_ptr: RSlice<'_, u8>,
        width: u32,
        height: u32,
    ) -> RResult<RString, RBoxError> {
        if rgba_ptr.is_empty() || width == 0 || height == 0 {
            return ROk(RString::from(""));
        }

        match self.run_ocr(rgba_ptr.as_slice(), width, height) {
            Ok(json_or_text) => ROk(RString::from(json_or_text)),
            Err(err) => RResult::RErr(RBoxError::new(std::io::Error::other(err))),
        }
    }
}

#[export_root_module]
pub fn get_library() -> PluginModule_Ref {
    PluginModule {
        plugin_name,
        create_ocr,
        create_translator,
        create_speech: default_create_speech,
        create_text_hook: default_create_text_hook,
        create_tts: default_create_tts,
    }
    .leak_into_prefix()
}

#[sabi_extern_fn]
pub fn plugin_name() -> RStr<'static> {
    RStr::from("Windows OneOCR")
}

#[sabi_extern_fn]
pub fn create_ocr() -> ROption<OcrEngineBox> {
    RSome(OcrEngine_TO::from_value(OneOcrPlugin::new(), TD_Opaque))
}

#[sabi_extern_fn]
pub fn create_translator() -> ROption<TranslatorEngineBox> {
    ROption::RNone
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_one_ocr_plugin_init() {
        let mut plugin = OneOcrPlugin::new();
        let res = plugin.init(RStr::from(
            r#"{"one_ocr_models_dir": "C:/test", "max_lines": 500}"#,
        ));
        assert!(matches!(res, ROk(())));
        assert_eq!(plugin.config.one_ocr_models_dir, "C:/test");
        assert_eq!(plugin.config.max_lines, Some(500));
    }

    #[test]
    fn test_one_ocr_recognize_empty() {
        let plugin = OneOcrPlugin::new();
        let res = plugin.recognize(RSlice::from_slice(&[]), 0, 0);
        assert!(matches!(res, ROk(_)));
    }

    #[cfg(windows)]
    #[test]
    fn test_one_ocr_discovery_and_inference_if_installed() {
        let plugin = OneOcrPlugin::new();
        let Ok(artifact) = win_impl::resolve_artifact(&plugin.config) else {
            println!("Windows OneOCR not installed on this machine, skipping live test");
            return;
        };
        assert!(artifact.dll_path.is_file());
        assert!(artifact.model_path.is_file());

        let blank_rgba = vec![255u8; 160 * 64 * 4];
        let res = plugin.recognize(RSlice::from_slice(&blank_rgba), 160, 64);
        assert!(res.is_ok(), "OneOCR blank image should succeed: {:?}", res.err());
    }
}
