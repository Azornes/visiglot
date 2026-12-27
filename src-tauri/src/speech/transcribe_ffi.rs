//! Dynamic C-ABI loader for `transcribe.dll` (`handy-computer/transcribe.cpp` v0.6.0,
//! backwards-compatible with v0.5.1 via `struct_size`-stamped `*_init()` calls).
//! Loads prebuilt `transcribe.dll` + `ggml*.dll` at runtime via `libloading` without
//! requiring CMake or a C++ toolchain at Rust compile time.

#![allow(non_camel_case_types, dead_code)]

use std::ffi::{CStr, CString};
use std::os::raw::{c_char, c_int, c_void};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};

use libloading::Library;
use serde::{Deserialize, Serialize};

use crate::speech::vad::{SAMPLE_RATE, SpeechScorer, VadFrame, VoiceActivityDetector};

pub const TRANSCRIBE_OK: u32 = 0;
pub const TRANSCRIBE_TASK_TRANSCRIBE: u32 = 0;
pub const TRANSCRIBE_TASK_TRANSLATE: u32 = 1;
pub const TRANSCRIBE_TIMESTAMPS_NONE: u32 = 0;
pub const TRANSCRIBE_BACKEND_AUTO: u32 = 0;
pub const TRANSCRIBE_BACKEND_CPU: u32 = 1;
pub const TRANSCRIBE_BACKEND_MASK_CPU: u32 = 0x0000_0001;
pub const TRANSCRIBE_BACKEND_MASK_ALL: u32 = 0xFFFF_FFFF;
pub const TRANSCRIBE_FEATURE_LONG_FORM: u32 = 2;
pub const TRANSCRIBE_FEATURE_VOCABULARY: u32 = 7;
pub const TRANSCRIBE_FEATURE_CONTEXT_PROMPT: u32 = 8;
pub const TRANSCRIBE_ROLE_ASR: u32 = 1 << 0;
pub const TRANSCRIBE_ROLE_DIARIZE: u32 = 1 << 1;
pub const TRANSCRIBE_ROLE_LANGID: u32 = 1 << 2;
pub const TRANSCRIBE_ROLE_VAD: u32 = 1 << 3;
pub const TRANSCRIBE_ROLE_TURN: u32 = 1 << 4;
pub const TRANSCRIBE_STREAM_COMMIT_AUTO: u32 = 0;

#[repr(C)]
#[derive(Debug, Copy, Clone)]
pub struct transcribe_backend_init_params {
    pub struct_size: u64,
    pub artifact_dir: *const c_char,
    pub allowed_backends: u32,
}

#[repr(C)]
#[derive(Debug, Copy, Clone)]
pub struct transcribe_model_load_params {
    pub struct_size: u64,
    pub backend: u32,
    pub device: *mut c_void,
    pub no_mmap: bool,
    pub metadata_only: bool,
}

#[repr(C)]
#[derive(Debug, Copy, Clone)]
pub struct transcribe_session_params {
    pub struct_size: u64,
    pub n_threads: c_int,
    pub kv_type: u32,
    pub n_ctx: i32,
}

#[repr(C)]
#[derive(Debug, Copy, Clone)]
pub struct transcribe_run_params {
    pub struct_size: u64,
    pub task: u32,
    pub timestamps: u32,
    pub pnc: u32,
    pub itn: u32,
    pub diarize: u32,
    pub language: *const c_char,
    pub target_language: *const c_char,
    pub keep_special_tags: bool,
    pub family: *const c_void,
    pub spec_k_drafts: i32,
    pub vocabulary: *const *const c_char,
    pub n_vocabulary: i32,
    pub prompt: *const c_char,
    pub prefix: *const c_char,
    pub transcript_style: u32,
}

#[repr(C)]
#[derive(Debug, Copy, Clone)]
pub struct transcribe_capabilities {
    pub struct_size: u64,
    pub native_sample_rate: i32,
    pub n_languages: c_int,
    pub languages: *const *const c_char,
    pub max_timestamp_kind: u32,
    pub supports_language_detect: bool,
    pub supports_translate: bool,
    pub supports_streaming: bool,
    pub supports_spec_decode: bool,
    pub max_audio_ms: i64,
    pub n_translate_target_languages: c_int,
    pub translate_target_languages: *const *const c_char,
}

#[repr(C)]
#[derive(Debug, Copy, Clone)]
pub struct transcribe_stream_params {
    pub struct_size: u64,
    pub family: *const c_void,
    pub commit_policy: u32,
    pub stable_prefix_agreement_n: u32,
}

#[repr(C)]
#[derive(Debug, Copy, Clone)]
pub struct transcribe_stream_update {
    pub struct_size: u64,
    pub result_changed: bool,
    pub is_final: bool,
    pub revision: i32,
    pub input_received_ms: i64,
    pub audio_committed_ms: i64,
    pub buffered_ms: i64,
    pub committed_changed: bool,
    pub tentative_changed: bool,
}

#[repr(C)]
#[derive(Debug, Copy, Clone)]
pub struct transcribe_stream_text {
    pub struct_size: u64,
    pub full_text: *const c_char,
    pub full_text_bytes: u64,
    pub committed_text: *const c_char,
    pub committed_text_bytes: u64,
    pub tentative_text: *const c_char,
    pub tentative_text_bytes: u64,
    pub raw_tentative_start_bytes: u64,
}

#[repr(C)]
#[derive(Debug, Copy, Clone)]
pub struct transcribe_vad_info {
    pub struct_size: u64,
    pub sample_rate: i32,
    pub frame_samples: i32,
}

#[repr(C)]
#[derive(Debug, Copy, Clone)]
pub struct transcribe_vad_session_params {
    pub struct_size: u64,
    pub n_threads: i32,
}

#[repr(C)]
#[derive(Debug, Copy, Clone)]
pub struct transcribe_vad_result {
    pub struct_size: u64,
    pub n_probs: i32,
    pub first_frame: i64,
    pub n_segments: i32,
}

#[repr(C)]
#[derive(Debug, Copy, Clone)]
pub struct transcribe_device_info {
    pub struct_size: u64,
    pub name: *const c_char,
    pub description: *const c_char,
    pub kind: *const c_char,
    pub device_id: *const c_char,
    pub memory_total: u64,
    pub memory_free: u64,
    pub device_type: u32,
    pub device_uuid: *const c_char,
}

#[repr(C)]
#[derive(Debug, Copy, Clone)]
pub struct transcribe_langid_info {
    pub struct_size: u64,
    pub sample_rate: i32,
    pub n_labels: i32,
    pub min_audio_ms: i32,
    pub max_audio_ms: i32,
}

#[repr(C)]
#[derive(Debug, Copy, Clone)]
pub struct transcribe_langid_session_params {
    pub struct_size: u64,
    pub n_threads: i32,
}

#[repr(C)]
#[derive(Debug, Copy, Clone)]
pub struct transcribe_langid_params {
    pub struct_size: u64,
    pub allowed: *const *const c_char,
    pub n_allowed: i32,
}

#[repr(C)]
#[derive(Debug, Copy, Clone)]
pub struct transcribe_langid_result {
    pub struct_size: u64,
    pub n_candidates: i32,
    pub allowed_mass: f32,
}

#[repr(C)]
#[derive(Debug, Copy, Clone)]
pub struct transcribe_langid_candidate {
    pub struct_size: u64,
    pub index: i32,
    pub code: *const c_char,
    pub name: *const c_char,
    pub p: f32,
    pub logit: f32,
}

#[repr(C)]
#[derive(Debug, Copy, Clone)]
pub struct transcribe_diarize_info {
    pub struct_size: u64,
    pub sample_rate: i32,
    pub max_speakers: i32,
    pub supports_streaming: bool,
}

#[repr(C)]
#[derive(Debug, Copy, Clone)]
pub struct transcribe_diarize_session_params {
    pub struct_size: u64,
    pub n_threads: i32,
}

#[repr(C)]
#[derive(Debug, Copy, Clone)]
pub struct transcribe_diarize_params {
    pub struct_size: u64,
    pub family: *const c_void,
}

#[repr(C)]
#[derive(Debug, Copy, Clone)]
pub struct transcribe_diarize_result {
    pub struct_size: u64,
    pub processed_ms: i64,
    pub n_segments: i32,
}

#[repr(C)]
#[derive(Debug, Copy, Clone)]
pub struct transcribe_speaker_segment {
    pub struct_size: u64,
    pub t0_ms: i64,
    pub t1_ms: i64,
    pub speaker_id: i32,
    pub p: f32,
}

#[repr(C)]
#[derive(Debug, Copy, Clone)]
pub struct transcribe_turn_info {
    pub struct_size: u64,
    pub sample_rate: i32,
    pub max_audio_ms: i32,
    pub frame_samples: i32,
    pub has_speech: bool,
    pub threshold: f64,
}

#[repr(C)]
#[derive(Debug, Copy, Clone)]
pub struct transcribe_turn_session_params {
    pub struct_size: u64,
    pub n_threads: i32,
}

#[repr(C)]
#[derive(Debug, Copy, Clone)]
pub struct transcribe_turn_params {
    pub struct_size: u64,
    pub threshold: f64,
}

#[repr(C)]
#[derive(Debug, Copy, Clone)]
pub struct transcribe_turn_result {
    pub struct_size: u64,
    pub p: f32,
    pub ended: bool,
    pub n_probs: i32,
    pub first_frame: i64,
    pub n_speech_probs: i32,
    pub speech_first_frame: i64,
}

// Compile-time ABI layout verification against transcribe.h v0.6.0
// (trailing fields preserve binary compatibility with v0.5.1 via struct_size init)
const _: () = {
    assert!(std::mem::size_of::<transcribe_backend_init_params>() == 24);
    assert!(std::mem::size_of::<transcribe_model_load_params>() == 32);
    assert!(std::mem::size_of::<transcribe_session_params>() == 24);
    assert!(std::mem::size_of::<transcribe_run_params>() == 112);
    assert!(std::mem::size_of::<transcribe_capabilities>() == 56);
    assert!(std::mem::size_of::<transcribe_stream_params>() == 24);
    assert!(std::mem::size_of::<transcribe_stream_update>() == 48);
    assert!(std::mem::size_of::<transcribe_stream_text>() == 64);
    assert!(std::mem::size_of::<transcribe_vad_info>() == 16);
    assert!(std::mem::size_of::<transcribe_vad_session_params>() == 16);
    assert!(std::mem::size_of::<transcribe_vad_result>() == 32);
    assert!(std::mem::size_of::<transcribe_device_info>() == 72);
    assert!(std::mem::size_of::<transcribe_langid_info>() == 24);
    assert!(std::mem::size_of::<transcribe_langid_session_params>() == 16);
    assert!(std::mem::size_of::<transcribe_langid_params>() == 24);
    assert!(std::mem::size_of::<transcribe_langid_result>() == 16);
    assert!(std::mem::size_of::<transcribe_langid_candidate>() == 40);
    assert!(std::mem::size_of::<transcribe_diarize_info>() == 24);
    assert!(std::mem::size_of::<transcribe_diarize_session_params>() == 16);
    assert!(std::mem::size_of::<transcribe_diarize_params>() == 16);
    assert!(std::mem::size_of::<transcribe_diarize_result>() == 24);
    assert!(std::mem::size_of::<transcribe_speaker_segment>() == 32);
    assert!(std::mem::size_of::<transcribe_turn_info>() == 32);
    assert!(std::mem::size_of::<transcribe_turn_session_params>() == 16);
    assert!(std::mem::size_of::<transcribe_turn_params>() == 16);
    assert!(std::mem::size_of::<transcribe_turn_result>() == 48);
};

struct Symbols {
    _lib: Library,
    version: Option<unsafe extern "C" fn() -> *const c_char>,
    status_string: unsafe extern "C" fn(c_int) -> *const c_char,
    backend_init_params_init: unsafe extern "C" fn(*mut transcribe_backend_init_params),
    init_backends_ex: unsafe extern "C" fn(*const transcribe_backend_init_params) -> u32,
    device_count: Option<unsafe extern "C" fn() -> c_int>,
    device_get: Option<unsafe extern "C" fn(c_int) -> *mut c_void>,
    device_info_init: Option<unsafe extern "C" fn(*mut transcribe_device_info)>,
    device_get_info: Option<unsafe extern "C" fn(*mut c_void, *mut transcribe_device_info) -> u32>,
    model_load_params_init: unsafe extern "C" fn(*mut transcribe_model_load_params),
    model_load_file: unsafe extern "C" fn(
        *const c_char,
        *const transcribe_model_load_params,
        *mut *mut c_void,
    ) -> u32,
    model_free: unsafe extern "C" fn(*mut c_void),
    model_roles: unsafe extern "C" fn(*const c_void) -> u32,
    model_supports: unsafe extern "C" fn(*const c_void, u32) -> bool,
    model_backend: unsafe extern "C" fn(*const c_void) -> *const c_char,
    capabilities_init: unsafe extern "C" fn(*mut transcribe_capabilities),
    model_get_capabilities:
        unsafe extern "C" fn(*const c_void, *mut transcribe_capabilities) -> u32,
    session_params_init: unsafe extern "C" fn(*mut transcribe_session_params),
    session_init: unsafe extern "C" fn(
        *mut c_void,
        *const transcribe_session_params,
        *mut *mut c_void,
    ) -> u32,
    session_free: unsafe extern "C" fn(*mut c_void),
    run_params_init: unsafe extern "C" fn(*mut transcribe_run_params),
    run: unsafe extern "C" fn(*mut c_void, *const f32, c_int, *const transcribe_run_params) -> u32,
    full_text: unsafe extern "C" fn(*const c_void) -> *const c_char,
    detected_language: unsafe extern "C" fn(*const c_void) -> *const c_char,
    stream_params_init: unsafe extern "C" fn(*mut transcribe_stream_params),
    stream_update_init: unsafe extern "C" fn(*mut transcribe_stream_update),
    stream_text_init: unsafe extern "C" fn(*mut transcribe_stream_text),
    stream_begin: unsafe extern "C" fn(
        *mut c_void,
        *const transcribe_run_params,
        *const transcribe_stream_params,
    ) -> u32,
    stream_feed:
        unsafe extern "C" fn(*mut c_void, *const f32, c_int, *mut transcribe_stream_update) -> u32,
    stream_finalize: unsafe extern "C" fn(*mut c_void, *mut transcribe_stream_update) -> u32,
    stream_reset: unsafe extern "C" fn(*mut c_void),
    stream_get_text: unsafe extern "C" fn(*const c_void, *mut transcribe_stream_text) -> u32,
    vad_info_init: unsafe extern "C" fn(*mut transcribe_vad_info),
    vad_session_params_init: unsafe extern "C" fn(*mut transcribe_vad_session_params),
    vad_result_init: unsafe extern "C" fn(*mut transcribe_vad_result),
    vad_get_info: unsafe extern "C" fn(*const c_void, *mut transcribe_vad_info) -> u32,
    vad_session_init: unsafe extern "C" fn(
        *mut c_void,
        *const transcribe_vad_session_params,
        *mut *mut c_void,
    ) -> u32,
    vad_session_free: unsafe extern "C" fn(*mut c_void),
    vad_stream_feed: unsafe extern "C" fn(*mut c_void, *const f32, c_int) -> u32,
    vad_stream_reset: unsafe extern "C" fn(*mut c_void),
    vad_get_result: unsafe extern "C" fn(*const c_void, *mut transcribe_vad_result) -> u32,
    vad_probs: unsafe extern "C" fn(*const c_void) -> *const f32,
    langid_info_init: Option<unsafe extern "C" fn(*mut transcribe_langid_info)>,
    langid_session_params_init: Option<unsafe extern "C" fn(*mut transcribe_langid_session_params)>,
    langid_params_init: Option<unsafe extern "C" fn(*mut transcribe_langid_params)>,
    langid_result_init: Option<unsafe extern "C" fn(*mut transcribe_langid_result)>,
    langid_candidate_init: Option<unsafe extern "C" fn(*mut transcribe_langid_candidate)>,
    langid_get_info:
        Option<unsafe extern "C" fn(*const c_void, *mut transcribe_langid_info) -> u32>,
    langid_session_init: Option<
        unsafe extern "C" fn(
            *mut c_void,
            *const transcribe_langid_session_params,
            *mut *mut c_void,
        ) -> u32,
    >,
    langid_session_free: Option<unsafe extern "C" fn(*mut c_void)>,
    langid_run: Option<
        unsafe extern "C" fn(
            *mut c_void,
            *const f32,
            c_int,
            *const transcribe_langid_params,
        ) -> u32,
    >,
    langid_get_result:
        Option<unsafe extern "C" fn(*const c_void, *mut transcribe_langid_result) -> u32>,
    langid_get_candidate:
        Option<unsafe extern "C" fn(*const c_void, c_int, *mut transcribe_langid_candidate) -> u32>,
    diarize_info_init: Option<unsafe extern "C" fn(*mut transcribe_diarize_info)>,
    diarize_session_params_init:
        Option<unsafe extern "C" fn(*mut transcribe_diarize_session_params)>,
    diarize_params_init: Option<unsafe extern "C" fn(*mut transcribe_diarize_params)>,
    diarize_result_init: Option<unsafe extern "C" fn(*mut transcribe_diarize_result)>,
    speaker_segment_init: Option<unsafe extern "C" fn(*mut transcribe_speaker_segment)>,
    diarize_get_info:
        Option<unsafe extern "C" fn(*const c_void, *mut transcribe_diarize_info) -> u32>,
    diarize_session_init: Option<
        unsafe extern "C" fn(
            *mut c_void,
            *const transcribe_diarize_session_params,
            *mut *mut c_void,
        ) -> u32,
    >,
    diarize_session_free: Option<unsafe extern "C" fn(*mut c_void)>,
    diarize_run: Option<
        unsafe extern "C" fn(
            *mut c_void,
            *const f32,
            c_int,
            *const transcribe_diarize_params,
        ) -> u32,
    >,
    diarize_get_result:
        Option<unsafe extern "C" fn(*const c_void, *mut transcribe_diarize_result) -> u32>,
    diarize_n_segments: Option<unsafe extern "C" fn(*const c_void) -> c_int>,
    diarize_get_segment:
        Option<unsafe extern "C" fn(*const c_void, c_int, *mut transcribe_speaker_segment) -> u32>,
    turn_info_init: Option<unsafe extern "C" fn(*mut transcribe_turn_info)>,
    turn_session_params_init: Option<unsafe extern "C" fn(*mut transcribe_turn_session_params)>,
    turn_params_init: Option<unsafe extern "C" fn(*mut transcribe_turn_params)>,
    turn_result_init: Option<unsafe extern "C" fn(*mut transcribe_turn_result)>,
    turn_get_info: Option<unsafe extern "C" fn(*const c_void, *mut transcribe_turn_info) -> u32>,
    turn_session_init: Option<
        unsafe extern "C" fn(
            *mut c_void,
            *const transcribe_turn_session_params,
            *mut *mut c_void,
        ) -> u32,
    >,
    turn_session_free: Option<unsafe extern "C" fn(*mut c_void)>,
    turn_run: Option<
        unsafe extern "C" fn(*mut c_void, *const f32, c_int, *const transcribe_turn_params) -> u32,
    >,
    turn_get_result:
        Option<unsafe extern "C" fn(*const c_void, *mut transcribe_turn_result) -> u32>,
}

unsafe impl Send for Symbols {}
unsafe impl Sync for Symbols {}

static LOADED_RUNTIME: OnceLock<Result<Arc<Symbols>, String>> = OnceLock::new();
static BACKENDS_INIT_ONCE: Mutex<Option<Result<String, String>>> = Mutex::new(None);

#[cfg(windows)]
pub fn runtime_dll_name() -> &'static str {
    "transcribe.dll"
}

#[cfg(target_os = "macos")]
pub fn runtime_dll_name() -> &'static str {
    "libtranscribe.dylib"
}

#[cfg(all(not(windows), not(target_os = "macos")))]
pub fn runtime_dll_name() -> &'static str {
    "libtranscribe.so"
}

/// Locates `transcribe.dll` inside standard or user-configured directories.
pub fn find_runtime_dll(explicit_dir: Option<&Path>) -> Option<PathBuf> {
    let dll = runtime_dll_name();
    let mut candidates = Vec::new();
    if let Some(dir) = explicit_dir {
        candidates.push(dir.join("runtime").join(dll));
        candidates.push(dir.join(dll));
    }
    candidates.push(PathBuf::from("models/transcribe/runtime").join(dll));
    candidates.push(PathBuf::from("src-tauri/models/transcribe/runtime").join(dll));
    candidates.push(PathBuf::from("../models/transcribe/runtime").join(dll));
    candidates.push(PathBuf::from("models/transcribe").join(dll));
    if let Some(local_data) = dirs::data_local_dir() {
        let base = local_data
            .join("visiglot")
            .join("models")
            .join("transcribe");
        candidates.push(base.join("runtime").join(dll));
        candidates.push(base.join(dll));
    }
    candidates.into_iter().find(|p| p.is_file())
}

/// Locates `silero-vad-v6.2-F32.gguf` on disk if downloaded.
pub fn find_silero_vad_model(explicit_dir: Option<&Path>) -> Option<PathBuf> {
    find_gguf_asset_in_dirs("silero-vad-v6.2-F32.gguf", explicit_dir)
}

/// Locates `lang-id-voxlingua107-ecapa-Q8_0.gguf` on disk if downloaded.
pub fn find_langid_model(explicit_dir: Option<&Path>) -> Option<PathBuf> {
    find_gguf_asset_in_dirs("lang-id-voxlingua107-ecapa-Q8_0.gguf", explicit_dir)
}

fn find_gguf_asset_in_dirs(name: &str, explicit_dir: Option<&Path>) -> Option<PathBuf> {
    let mut candidates = Vec::new();
    if let Some(dir) = explicit_dir {
        candidates.push(dir.join(name));
    }
    candidates.push(PathBuf::from("models/transcribe").join(name));
    candidates.push(PathBuf::from("src-tauri/models/transcribe").join(name));
    candidates.push(PathBuf::from("../models/transcribe").join(name));
    if let Some(local_data) = dirs::data_local_dir() {
        candidates.push(
            local_data
                .join("visiglot")
                .join("models")
                .join("transcribe")
                .join(name),
        );
    }
    candidates.into_iter().find(|p| p.is_file())
}

/// Returns `true` when running as an x64 Windows build under emulation on Windows-on-ARM64,
/// where Vulkan compute drivers are unstable and CPU execution should be preferred.
pub fn is_windows_x64_emulated_on_arm64() -> bool {
    #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
    {
        static DETECTED: OnceLock<bool> = OnceLock::new();
        *DETECTED.get_or_init(|| unsafe {
            use windows::Win32::Foundation::HANDLE;
            use windows::Win32::System::LibraryLoader::{GetModuleHandleW, GetProcAddress};
            use windows::Win32::System::Threading::GetCurrentProcess;
            use windows::core::{BOOL, s, w};

            type IsWow64Process2Fn = unsafe extern "system" fn(HANDLE, *mut u16, *mut u16) -> BOOL;
            const IMAGE_FILE_MACHINE_ARM64: u16 = 0xaa64;

            let Ok(kernel32) = GetModuleHandleW(w!("kernel32.dll")) else {
                return false;
            };
            let Some(addr) = GetProcAddress(kernel32, s!("IsWow64Process2")) else {
                return false;
            };
            let func: IsWow64Process2Fn = std::mem::transmute(addr);
            let mut proc_machine = 0u16;
            let mut native_machine = 0u16;
            func(GetCurrentProcess(), &mut proc_machine, &mut native_machine).as_bool()
                && native_machine == IMAGE_FILE_MACHINE_ARM64
        })
    }
    #[cfg(not(all(target_os = "windows", target_arch = "x86_64")))]
    {
        false
    }
}

fn load_symbols(dll_path: &Path, cpu_only: bool) -> Result<Arc<Symbols>, String> {
    let runtime_res = LOADED_RUNTIME.get_or_init(|| unsafe {
        #[cfg(windows)]
        if let Some(parent) = dll_path.parent() {
            use windows::Win32::System::LibraryLoader::SetDllDirectoryW;
            use windows::core::HSTRING;
            let h = HSTRING::from(parent.as_os_str());
            let _ = SetDllDirectoryW(&h);
        }

        let lib = Library::new(dll_path)
            .map_err(|e| format!("Nie udało się załadować {}: {e}", dll_path.display()))?;

        macro_rules! sym {
            ($name:literal, $ty:ty) => {{
                let s: libloading::Symbol<$ty> = lib.get($name).map_err(|e| {
                    format!(
                        "Brak symbolu {}: {e}",
                        std::str::from_utf8($name).unwrap_or("?")
                    )
                })?;
                *s
            }};
        }

        macro_rules! opt_sym {
            ($name:literal, $ty:ty) => {{ lib.get::<$ty>($name).ok().map(|s| *s) }};
        }

        Ok(Arc::new(Symbols {
            version: opt_sym!(
                b"transcribe_version\0",
                unsafe extern "C" fn() -> *const c_char
            ),
            status_string: sym!(
                b"transcribe_status_string\0",
                unsafe extern "C" fn(c_int) -> *const c_char
            ),
            backend_init_params_init: sym!(
                b"transcribe_backend_init_params_init\0",
                unsafe extern "C" fn(*mut transcribe_backend_init_params)
            ),
            init_backends_ex: sym!(
                b"transcribe_init_backends_ex\0",
                unsafe extern "C" fn(*const transcribe_backend_init_params) -> u32
            ),
            device_count: opt_sym!(
                b"transcribe_device_count\0",
                unsafe extern "C" fn() -> c_int
            ),
            device_get: opt_sym!(
                b"transcribe_device_get\0",
                unsafe extern "C" fn(c_int) -> *mut c_void
            ),
            device_info_init: opt_sym!(
                b"transcribe_device_info_init\0",
                unsafe extern "C" fn(*mut transcribe_device_info)
            ),
            device_get_info: opt_sym!(
                b"transcribe_device_get_info\0",
                unsafe extern "C" fn(*mut c_void, *mut transcribe_device_info) -> u32
            ),
            model_load_params_init: sym!(
                b"transcribe_model_load_params_init\0",
                unsafe extern "C" fn(*mut transcribe_model_load_params)
            ),
            model_load_file: sym!(
                b"transcribe_model_load_file\0",
                unsafe extern "C" fn(
                    *const c_char,
                    *const transcribe_model_load_params,
                    *mut *mut c_void,
                ) -> u32
            ),
            model_free: sym!(
                b"transcribe_model_free\0",
                unsafe extern "C" fn(*mut c_void)
            ),
            model_roles: sym!(
                b"transcribe_model_roles\0",
                unsafe extern "C" fn(*const c_void) -> u32
            ),
            model_supports: sym!(
                b"transcribe_model_supports\0",
                unsafe extern "C" fn(*const c_void, u32) -> bool
            ),
            model_backend: sym!(
                b"transcribe_model_backend\0",
                unsafe extern "C" fn(*const c_void) -> *const c_char
            ),
            capabilities_init: sym!(
                b"transcribe_capabilities_init\0",
                unsafe extern "C" fn(*mut transcribe_capabilities)
            ),
            model_get_capabilities: sym!(
                b"transcribe_model_get_capabilities\0",
                unsafe extern "C" fn(*const c_void, *mut transcribe_capabilities) -> u32
            ),
            session_params_init: sym!(
                b"transcribe_session_params_init\0",
                unsafe extern "C" fn(*mut transcribe_session_params)
            ),
            session_init: sym!(
                b"transcribe_session_init\0",
                unsafe extern "C" fn(
                    *mut c_void,
                    *const transcribe_session_params,
                    *mut *mut c_void,
                ) -> u32
            ),
            session_free: sym!(
                b"transcribe_session_free\0",
                unsafe extern "C" fn(*mut c_void)
            ),
            run_params_init: sym!(
                b"transcribe_run_params_init\0",
                unsafe extern "C" fn(*mut transcribe_run_params)
            ),
            run: sym!(
                b"transcribe_run\0",
                unsafe extern "C" fn(
                    *mut c_void,
                    *const f32,
                    c_int,
                    *const transcribe_run_params,
                ) -> u32
            ),
            full_text: sym!(
                b"transcribe_full_text\0",
                unsafe extern "C" fn(*const c_void) -> *const c_char
            ),
            detected_language: sym!(
                b"transcribe_detected_language\0",
                unsafe extern "C" fn(*const c_void) -> *const c_char
            ),
            stream_params_init: sym!(
                b"transcribe_stream_params_init\0",
                unsafe extern "C" fn(*mut transcribe_stream_params)
            ),
            stream_update_init: sym!(
                b"transcribe_stream_update_init\0",
                unsafe extern "C" fn(*mut transcribe_stream_update)
            ),
            stream_text_init: sym!(
                b"transcribe_stream_text_init\0",
                unsafe extern "C" fn(*mut transcribe_stream_text)
            ),
            stream_begin: sym!(
                b"transcribe_stream_begin\0",
                unsafe extern "C" fn(
                    *mut c_void,
                    *const transcribe_run_params,
                    *const transcribe_stream_params,
                ) -> u32
            ),
            stream_feed: sym!(
                b"transcribe_stream_feed\0",
                unsafe extern "C" fn(
                    *mut c_void,
                    *const f32,
                    c_int,
                    *mut transcribe_stream_update,
                ) -> u32
            ),
            stream_finalize: sym!(
                b"transcribe_stream_finalize\0",
                unsafe extern "C" fn(*mut c_void, *mut transcribe_stream_update) -> u32
            ),
            stream_reset: sym!(
                b"transcribe_stream_reset\0",
                unsafe extern "C" fn(*mut c_void)
            ),
            stream_get_text: sym!(
                b"transcribe_stream_get_text\0",
                unsafe extern "C" fn(*const c_void, *mut transcribe_stream_text) -> u32
            ),
            vad_info_init: sym!(
                b"transcribe_vad_info_init\0",
                unsafe extern "C" fn(*mut transcribe_vad_info)
            ),
            vad_session_params_init: sym!(
                b"transcribe_vad_session_params_init\0",
                unsafe extern "C" fn(*mut transcribe_vad_session_params)
            ),
            vad_result_init: sym!(
                b"transcribe_vad_result_init\0",
                unsafe extern "C" fn(*mut transcribe_vad_result)
            ),
            vad_get_info: sym!(
                b"transcribe_vad_get_info\0",
                unsafe extern "C" fn(*const c_void, *mut transcribe_vad_info) -> u32
            ),
            vad_session_init: sym!(
                b"transcribe_vad_session_init\0",
                unsafe extern "C" fn(
                    *mut c_void,
                    *const transcribe_vad_session_params,
                    *mut *mut c_void,
                ) -> u32
            ),
            vad_session_free: sym!(
                b"transcribe_vad_session_free\0",
                unsafe extern "C" fn(*mut c_void)
            ),
            vad_stream_feed: sym!(
                b"transcribe_vad_stream_feed\0",
                unsafe extern "C" fn(*mut c_void, *const f32, c_int) -> u32
            ),
            vad_stream_reset: sym!(
                b"transcribe_vad_stream_reset\0",
                unsafe extern "C" fn(*mut c_void)
            ),
            vad_get_result: sym!(
                b"transcribe_vad_get_result\0",
                unsafe extern "C" fn(*const c_void, *mut transcribe_vad_result) -> u32
            ),
            vad_probs: sym!(
                b"transcribe_vad_probs\0",
                unsafe extern "C" fn(*const c_void) -> *const f32
            ),
            langid_info_init: opt_sym!(
                b"transcribe_langid_info_init\0",
                unsafe extern "C" fn(*mut transcribe_langid_info)
            ),
            langid_session_params_init: opt_sym!(
                b"transcribe_langid_session_params_init\0",
                unsafe extern "C" fn(*mut transcribe_langid_session_params)
            ),
            langid_params_init: opt_sym!(
                b"transcribe_langid_params_init\0",
                unsafe extern "C" fn(*mut transcribe_langid_params)
            ),
            langid_result_init: opt_sym!(
                b"transcribe_langid_result_init\0",
                unsafe extern "C" fn(*mut transcribe_langid_result)
            ),
            langid_candidate_init: opt_sym!(
                b"transcribe_langid_candidate_init\0",
                unsafe extern "C" fn(*mut transcribe_langid_candidate)
            ),
            langid_get_info: opt_sym!(
                b"transcribe_langid_get_info\0",
                unsafe extern "C" fn(*const c_void, *mut transcribe_langid_info) -> u32
            ),
            langid_session_init: opt_sym!(
                b"transcribe_langid_session_init\0",
                unsafe extern "C" fn(
                    *mut c_void,
                    *const transcribe_langid_session_params,
                    *mut *mut c_void,
                ) -> u32
            ),
            langid_session_free: opt_sym!(
                b"transcribe_langid_session_free\0",
                unsafe extern "C" fn(*mut c_void)
            ),
            langid_run: opt_sym!(
                b"transcribe_langid_run\0",
                unsafe extern "C" fn(
                    *mut c_void,
                    *const f32,
                    c_int,
                    *const transcribe_langid_params,
                ) -> u32
            ),
            langid_get_result: opt_sym!(
                b"transcribe_langid_get_result\0",
                unsafe extern "C" fn(*const c_void, *mut transcribe_langid_result) -> u32
            ),
            langid_get_candidate: opt_sym!(
                b"transcribe_langid_get_candidate\0",
                unsafe extern "C" fn(*const c_void, c_int, *mut transcribe_langid_candidate) -> u32
            ),
            diarize_info_init: opt_sym!(
                b"transcribe_diarize_info_init\0",
                unsafe extern "C" fn(*mut transcribe_diarize_info)
            ),
            diarize_session_params_init: opt_sym!(
                b"transcribe_diarize_session_params_init\0",
                unsafe extern "C" fn(*mut transcribe_diarize_session_params)
            ),
            diarize_params_init: opt_sym!(
                b"transcribe_diarize_params_init\0",
                unsafe extern "C" fn(*mut transcribe_diarize_params)
            ),
            diarize_result_init: opt_sym!(
                b"transcribe_diarize_result_init\0",
                unsafe extern "C" fn(*mut transcribe_diarize_result)
            ),
            speaker_segment_init: opt_sym!(
                b"transcribe_speaker_segment_init\0",
                unsafe extern "C" fn(*mut transcribe_speaker_segment)
            ),
            diarize_get_info: opt_sym!(
                b"transcribe_diarize_get_info\0",
                unsafe extern "C" fn(*const c_void, *mut transcribe_diarize_info) -> u32
            ),
            diarize_session_init: opt_sym!(
                b"transcribe_diarize_session_init\0",
                unsafe extern "C" fn(
                    *mut c_void,
                    *const transcribe_diarize_session_params,
                    *mut *mut c_void,
                ) -> u32
            ),
            diarize_session_free: opt_sym!(
                b"transcribe_diarize_session_free\0",
                unsafe extern "C" fn(*mut c_void)
            ),
            diarize_run: opt_sym!(
                b"transcribe_diarize_run\0",
                unsafe extern "C" fn(
                    *mut c_void,
                    *const f32,
                    c_int,
                    *const transcribe_diarize_params,
                ) -> u32
            ),
            diarize_get_result: opt_sym!(
                b"transcribe_diarize_get_result\0",
                unsafe extern "C" fn(*const c_void, *mut transcribe_diarize_result) -> u32
            ),
            diarize_n_segments: opt_sym!(
                b"transcribe_diarize_n_segments\0",
                unsafe extern "C" fn(*const c_void) -> c_int
            ),
            diarize_get_segment: opt_sym!(
                b"transcribe_diarize_get_segment\0",
                unsafe extern "C" fn(*const c_void, c_int, *mut transcribe_speaker_segment) -> u32
            ),
            turn_info_init: opt_sym!(
                b"transcribe_turn_info_init\0",
                unsafe extern "C" fn(*mut transcribe_turn_info)
            ),
            turn_session_params_init: opt_sym!(
                b"transcribe_turn_session_params_init\0",
                unsafe extern "C" fn(*mut transcribe_turn_session_params)
            ),
            turn_params_init: opt_sym!(
                b"transcribe_turn_params_init\0",
                unsafe extern "C" fn(*mut transcribe_turn_params)
            ),
            turn_result_init: opt_sym!(
                b"transcribe_turn_result_init\0",
                unsafe extern "C" fn(*mut transcribe_turn_result)
            ),
            turn_get_info: opt_sym!(
                b"transcribe_turn_get_info\0",
                unsafe extern "C" fn(*const c_void, *mut transcribe_turn_info) -> u32
            ),
            turn_session_init: opt_sym!(
                b"transcribe_turn_session_init\0",
                unsafe extern "C" fn(
                    *mut c_void,
                    *const transcribe_turn_session_params,
                    *mut *mut c_void,
                ) -> u32
            ),
            turn_session_free: opt_sym!(
                b"transcribe_turn_session_free\0",
                unsafe extern "C" fn(*mut c_void)
            ),
            turn_run: opt_sym!(
                b"transcribe_turn_run\0",
                unsafe extern "C" fn(
                    *mut c_void,
                    *const f32,
                    c_int,
                    *const transcribe_turn_params,
                ) -> u32
            ),
            turn_get_result: opt_sym!(
                b"transcribe_turn_get_result\0",
                unsafe extern "C" fn(*const c_void, *mut transcribe_turn_result) -> u32
            ),
            _lib: lib,
        }))
    });

    let syms = runtime_res.as_ref().map_err(|e| e.clone())?.clone();

    let effective_cpu_only = cpu_only || is_windows_x64_emulated_on_arm64();
    let mut guard = BACKENDS_INIT_ONCE.lock().unwrap();
    if guard.is_none() {
        let dir_str = dll_path
            .parent()
            .unwrap_or_else(|| Path::new("."))
            .to_string_lossy()
            .to_string();
        let c_dir = CString::new(dir_str.as_str()).map_err(|e| e.to_string())?;
        unsafe {
            let mut params = std::mem::zeroed::<transcribe_backend_init_params>();
            (syms.backend_init_params_init)(&mut params);
            params.artifact_dir = c_dir.as_ptr();
            params.allowed_backends = if effective_cpu_only {
                TRANSCRIBE_BACKEND_MASK_CPU
            } else {
                TRANSCRIBE_BACKEND_MASK_ALL
            };
            let st = (syms.init_backends_ex)(&params);
            if st != TRANSCRIBE_OK {
                let err = format!(
                    "transcribe_init_backends_ex nie powiodło się: {}",
                    status_to_str(&syms, st)
                );
                *guard = Some(Err(err.clone()));
                return Err(err);
            }
            *guard = Some(Ok(dir_str));
        }
    } else if let Some(Err(err)) = guard.as_ref() {
        return Err(err.clone());
    }

    Ok(syms)
}

unsafe fn status_to_str(syms: &Symbols, status: u32) -> String {
    let ptr = unsafe { (syms.status_string)(status as c_int) };
    if ptr.is_null() {
        format!("status({status})")
    } else {
        unsafe { CStr::from_ptr(ptr) }
            .to_string_lossy()
            .into_owned()
    }
}

unsafe fn cstr_to_string(ptr: *const c_char) -> String {
    if ptr.is_null() {
        String::new()
    } else {
        unsafe { CStr::from_ptr(ptr) }
            .to_string_lossy()
            .into_owned()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranscribeDeviceInfo {
    pub index: usize,
    pub name: String,
    pub description: String,
    pub kind: String,
    pub device_id: Option<String>,
    #[serde(default)]
    pub device_uuid: Option<String>,
    pub memory_total_mb: u64,
    pub device_type: u32,
}

pub fn runtime_version(dll_path: &Path) -> Option<String> {
    let syms = load_symbols(dll_path, true).ok()?;
    let ver_fn = syms.version?;
    let ver = unsafe { cstr_to_string(ver_fn()) };
    (!ver.is_empty()).then_some(ver)
}

pub fn list_transcribe_devices(
    dll_path: &Path,
    cpu_only: bool,
) -> Result<Vec<TranscribeDeviceInfo>, String> {
    let syms = load_symbols(dll_path, cpu_only)?;
    if let Some(ver_fn) = syms.version {
        let ver = unsafe { cstr_to_string(ver_fn()) };
        if !ver.is_empty() {
            log::debug!("[TranscribeFFI] Enumerating devices via transcribe.dll v{ver}");
        }
    }
    let (Some(count_fn), Some(get_fn), Some(init_fn), Some(info_fn)) = (
        syms.device_count,
        syms.device_get,
        syms.device_info_init,
        syms.device_get_info,
    ) else {
        return Ok(Vec::new());
    };

    unsafe {
        let count = count_fn().max(0) as usize;
        let mut out = Vec::with_capacity(count);
        for i in 0..count {
            let dev = get_fn(i as c_int);
            if dev.is_null() {
                continue;
            }
            let mut info = std::mem::zeroed::<transcribe_device_info>();
            init_fn(&mut info);
            let has_uuid_field =
                info.struct_size as usize >= std::mem::size_of::<transcribe_device_info>();
            if info_fn(dev, &mut info) == TRANSCRIBE_OK {
                let dev_id = cstr_to_string(info.device_id);
                let dev_uuid = if has_uuid_field {
                    let u = cstr_to_string(info.device_uuid);
                    (!u.is_empty()).then_some(u)
                } else {
                    None
                };
                out.push(TranscribeDeviceInfo {
                    index: i,
                    name: cstr_to_string(info.name),
                    description: cstr_to_string(info.description),
                    kind: cstr_to_string(info.kind),
                    device_id: if dev_id.is_empty() {
                        None
                    } else {
                        Some(dev_id)
                    },
                    device_uuid: dev_uuid,
                    memory_total_mb: info.memory_total / (1024 * 1024),
                    device_type: info.device_type,
                });
            }
        }
        Ok(out)
    }
}

#[derive(Debug, Clone)]
pub struct LoadedModelMeta {
    pub backend: String,
    pub supports_streaming: bool,
    pub supports_long_form: bool,
    pub supports_vocabulary: bool,
    pub supports_context_prompt: bool,
    pub supports_language_detect: bool,
    pub supports_translate: bool,
    pub languages: Vec<String>,
}

pub struct TranscribeHandle {
    syms: Arc<Symbols>,
    model: *mut c_void,
    session: *mut c_void,
    pub meta: LoadedModelMeta,
}

unsafe impl Send for TranscribeHandle {}

impl Drop for TranscribeHandle {
    fn drop(&mut self) {
        unsafe {
            if !self.session.is_null() {
                (self.syms.session_free)(self.session);
            }
            if !self.model.is_null() {
                (self.syms.model_free)(self.model);
            }
        }
    }
}

impl TranscribeHandle {
    pub fn load(dll_path: &Path, model_path: &Path, force_cpu: bool) -> Result<Self, String> {
        Self::load_with_device(dll_path, model_path, force_cpu, None)
    }

    pub fn load_with_device(
        dll_path: &Path,
        model_path: &Path,
        force_cpu: bool,
        device_index: Option<usize>,
    ) -> Result<Self, String> {
        let effective_cpu = force_cpu || is_windows_x64_emulated_on_arm64();
        let syms = load_symbols(dll_path, effective_cpu)?;
        let c_model = CString::new(model_path.to_string_lossy().as_ref())
            .map_err(|e| format!("Nieprawidłowa ścieżka modelu: {e}"))?;

        unsafe {
            let mut load_params = std::mem::zeroed::<transcribe_model_load_params>();
            (syms.model_load_params_init)(&mut load_params);
            load_params.backend = if effective_cpu {
                TRANSCRIBE_BACKEND_CPU
            } else {
                TRANSCRIBE_BACKEND_AUTO
            };
            if !effective_cpu
                && let Some(idx) = device_index
                && let Some(get_dev) = syms.device_get
            {
                let dev = get_dev(idx as c_int);
                if !dev.is_null() {
                    load_params.device = dev;
                }
            }

            let mut model: *mut c_void = std::ptr::null_mut();
            let st = (syms.model_load_file)(c_model.as_ptr(), &load_params, &mut model);
            if st != TRANSCRIBE_OK || model.is_null() {
                return Err(format!(
                    "Nie udało się załadować modelu {}: {}",
                    model_path.display(),
                    status_to_str(&syms, st)
                ));
            }

            if ((syms.model_roles)(model) & TRANSCRIBE_ROLE_ASR) == 0 {
                (syms.model_free)(model);
                return Err("Załadowany plik GGUF nie obsługuje roli ASR".to_string());
            }

            let mut caps = std::mem::zeroed::<transcribe_capabilities>();
            (syms.capabilities_init)(&mut caps);
            let _ = (syms.model_get_capabilities)(model, &mut caps);

            let mut languages = Vec::new();
            if !caps.languages.is_null() && caps.n_languages > 0 {
                let slice = std::slice::from_raw_parts(caps.languages, caps.n_languages as usize);
                for &p in slice {
                    let s = cstr_to_string(p);
                    if !s.is_empty() {
                        languages.push(s);
                    }
                }
            }

            let backend = cstr_to_string((syms.model_backend)(model));
            let supports_long_form = (syms.model_supports)(model, TRANSCRIBE_FEATURE_LONG_FORM);
            let supports_vocabulary = (syms.model_supports)(model, TRANSCRIBE_FEATURE_VOCABULARY);
            let supports_context_prompt =
                (syms.model_supports)(model, TRANSCRIBE_FEATURE_CONTEXT_PROMPT);

            let mut sess_params = std::mem::zeroed::<transcribe_session_params>();
            (syms.session_params_init)(&mut sess_params);

            let mut session: *mut c_void = std::ptr::null_mut();
            let st = (syms.session_init)(model, &sess_params, &mut session);
            if st != TRANSCRIBE_OK || session.is_null() {
                (syms.model_free)(model);
                return Err(format!(
                    "Nie udało się utworzyć sesji ASR: {}",
                    status_to_str(&syms, st)
                ));
            }

            Ok(Self {
                syms,
                model,
                session,
                meta: LoadedModelMeta {
                    backend,
                    supports_streaming: caps.supports_streaming,
                    supports_long_form,
                    supports_vocabulary,
                    supports_context_prompt,
                    supports_language_detect: caps.supports_language_detect,
                    supports_translate: caps.supports_translate,
                    languages,
                },
            })
        }
    }

    fn effective_language(&self, lang: &str) -> Option<String> {
        let trimmed = lang.trim().to_lowercase();
        if trimmed.is_empty() || trimmed == "auto" {
            return None;
        }
        let short = trimmed
            .split(['-', '_'])
            .next()
            .unwrap_or(&trimmed)
            .to_string();
        if self.meta.languages.is_empty() {
            return Some(short);
        }
        if let Some(exact) = self
            .meta
            .languages
            .iter()
            .find(|l| l.eq_ignore_ascii_case(&trimmed))
        {
            return Some(exact.clone());
        }
        if let Some(by_prefix) = self.meta.languages.iter().find(|l| {
            l.split(['-', '_'])
                .next()
                .is_some_and(|p| p.eq_ignore_ascii_case(&short))
        }) {
            return Some(by_prefix.clone());
        }
        None
    }

    fn with_run_params<R>(
        &self,
        lang: &str,
        vocabulary: &[String],
        prompt: &str,
        translate_to_english: bool,
        f: impl FnOnce(&transcribe_run_params) -> R,
    ) -> R {
        let eff_lang = self.effective_language(lang);
        let prepared = prepare_run_inputs(
            eff_lang.as_deref(),
            self.meta.supports_vocabulary,
            vocabulary,
            self.meta.supports_context_prompt,
            prompt,
        );
        let ptr_vocab: Vec<*const c_char> = prepared.c_vocab.iter().map(|s| s.as_ptr()).collect();
        let target_en = CString::new("en").ok();
        let use_translate = translate_to_english && self.meta.supports_translate;

        unsafe {
            let mut params = std::mem::zeroed::<transcribe_run_params>();
            (self.syms.run_params_init)(&mut params);
            params.task = if use_translate {
                TRANSCRIBE_TASK_TRANSLATE
            } else {
                TRANSCRIBE_TASK_TRANSCRIBE
            };
            params.target_language = if use_translate {
                target_en.as_ref().map_or(std::ptr::null(), |s| s.as_ptr())
            } else {
                std::ptr::null()
            };
            params.timestamps = TRANSCRIBE_TIMESTAMPS_NONE;
            params.language = prepared
                .c_lang
                .as_ref()
                .map_or(std::ptr::null(), |s| s.as_ptr());
            if !ptr_vocab.is_empty() {
                params.vocabulary = ptr_vocab.as_ptr();
                params.n_vocabulary = ptr_vocab.len() as i32;
            }
            if let Some(ref p) = prepared.c_prompt {
                params.prompt = p.as_ptr();
            }
            f(&params)
        }
    }

    pub fn run_batch(
        &mut self,
        pcm: &[f32],
        lang: &str,
        vocabulary: &[String],
        prompt: &str,
        translate_to_english: bool,
    ) -> Result<(String, Option<String>), String> {
        if pcm.is_empty() {
            return Ok((String::new(), None));
        }

        self.with_run_params(
            lang,
            vocabulary,
            prompt,
            translate_to_english,
            |params| unsafe {
                let st = (self.syms.run)(self.session, pcm.as_ptr(), pcm.len() as c_int, params);
                if st != TRANSCRIBE_OK {
                    return Err(format!(
                        "transcribe_run błąd: {}",
                        status_to_str(&self.syms, st)
                    ));
                }

                let text = cstr_to_string((self.syms.full_text)(self.session));
                let detected = cstr_to_string((self.syms.detected_language)(self.session));
                let detected_opt = if detected.is_empty() || detected == "auto" {
                    None
                } else {
                    Some(detected)
                };
                Ok((text, detected_opt))
            },
        )
    }

    pub fn stream_begin(
        &mut self,
        lang: &str,
        vocabulary: &[String],
        prompt: &str,
    ) -> Result<(), String> {
        if !self.meta.supports_streaming {
            return Err("Ten model nie obsługuje streamingu".to_string());
        }

        // v1 streaming in transcribe.cpp is transcribe-only.
        self.with_run_params(lang, vocabulary, prompt, false, |run_params| unsafe {
            let mut stream_params = std::mem::zeroed::<transcribe_stream_params>();
            (self.syms.stream_params_init)(&mut stream_params);
            stream_params.commit_policy = TRANSCRIBE_STREAM_COMMIT_AUTO;

            let st = (self.syms.stream_begin)(self.session, run_params, &stream_params);
            if st != TRANSCRIBE_OK {
                return Err(format!(
                    "transcribe_stream_begin błąd: {}",
                    status_to_str(&self.syms, st)
                ));
            }
            Ok(())
        })
    }

    pub fn stream_feed(&mut self, pcm: &[f32]) -> Result<Option<(String, String)>, String> {
        if pcm.is_empty() {
            return Ok(None);
        }
        unsafe {
            let mut update = std::mem::zeroed::<transcribe_stream_update>();
            (self.syms.stream_update_init)(&mut update);
            let st = (self.syms.stream_feed)(
                self.session,
                pcm.as_ptr(),
                pcm.len() as c_int,
                &mut update,
            );
            if st != TRANSCRIBE_OK {
                return Err(format!(
                    "transcribe_stream_feed błąd: {}",
                    status_to_str(&self.syms, st)
                ));
            }
            if update.result_changed {
                let mut text = std::mem::zeroed::<transcribe_stream_text>();
                (self.syms.stream_text_init)(&mut text);
                if (self.syms.stream_get_text)(self.session, &mut text) == TRANSCRIBE_OK {
                    return Ok(Some((
                        cstr_to_string(text.committed_text),
                        cstr_to_string(text.tentative_text),
                    )));
                }
            }
            Ok(None)
        }
    }

    pub fn stream_finalize(&mut self) -> Result<(String, Option<String>), String> {
        unsafe {
            let mut update = std::mem::zeroed::<transcribe_stream_update>();
            (self.syms.stream_update_init)(&mut update);
            let st = (self.syms.stream_finalize)(self.session, &mut update);
            if st != TRANSCRIBE_OK {
                return Err(format!(
                    "transcribe_stream_finalize błąd: {}",
                    status_to_str(&self.syms, st)
                ));
            }
            let mut text = std::mem::zeroed::<transcribe_stream_text>();
            (self.syms.stream_text_init)(&mut text);
            let full = if (self.syms.stream_get_text)(self.session, &mut text) == TRANSCRIBE_OK {
                let f = cstr_to_string(text.full_text);
                if !f.is_empty() {
                    f
                } else {
                    cstr_to_string((self.syms.full_text)(self.session))
                }
            } else {
                cstr_to_string((self.syms.full_text)(self.session))
            };
            let detected = cstr_to_string((self.syms.detected_language)(self.session));
            let detected_opt = if detected.is_empty() || detected == "auto" {
                None
            } else {
                Some(detected)
            };
            Ok((full, detected_opt))
        }
    }

    pub fn stream_reset(&mut self) {
        unsafe {
            (self.syms.stream_reset)(self.session);
        }
    }
}

/// Neural Silero VAD v6.2 backed by `transcribe.dll` on CPU.
pub struct SileroVad {
    syms: Arc<Symbols>,
    model: *mut c_void,
    session: *mut c_void,
    frame_samples: usize,
    threshold: f32,
}

unsafe impl Send for SileroVad {}
// SAFETY: Required by `VoiceActivityDetector: Send + Sync` (src-tauri/src/speech/vad.rs).
// All methods that call into the underlying C session take `&mut self`, so concurrent
// shared `&SileroVad` references cannot mutate `model` or `session`.
unsafe impl Sync for SileroVad {}

impl Drop for SileroVad {
    fn drop(&mut self) {
        unsafe {
            if !self.session.is_null() {
                (self.syms.vad_session_free)(self.session);
            }
            if !self.model.is_null() {
                (self.syms.model_free)(self.model);
            }
        }
    }
}

impl SileroVad {
    pub fn new(dll_path: &Path, model_path: &Path, threshold: f32) -> Result<Self, String> {
        let syms = load_symbols(dll_path, false)?;
        let c_model = CString::new(model_path.to_string_lossy().as_ref())
            .map_err(|e| format!("Nieprawidłowa ścieżka VAD: {e}"))?;

        unsafe {
            let mut load_params = std::mem::zeroed::<transcribe_model_load_params>();
            (syms.model_load_params_init)(&mut load_params);
            load_params.backend = TRANSCRIBE_BACKEND_CPU;

            let mut model: *mut c_void = std::ptr::null_mut();
            let st = (syms.model_load_file)(c_model.as_ptr(), &load_params, &mut model);
            if st != TRANSCRIBE_OK || model.is_null() {
                return Err(format!(
                    "Nie udało się załadować Silero VAD {}: {}",
                    model_path.display(),
                    status_to_str(&syms, st)
                ));
            }
            if ((syms.model_roles)(model) & TRANSCRIBE_ROLE_VAD) == 0 {
                (syms.model_free)(model);
                return Err("Model nie obsługuje roli VAD".to_string());
            }

            let mut info = std::mem::zeroed::<transcribe_vad_info>();
            (syms.vad_info_init)(&mut info);
            let st = (syms.vad_get_info)(model, &mut info);
            if st != TRANSCRIBE_OK
                || info.sample_rate != SAMPLE_RATE as i32
                || info.frame_samples <= 0
            {
                (syms.model_free)(model);
                return Err("Nieobsługiwana konfiguracja Silero VAD".to_string());
            }

            let mut sess_params = std::mem::zeroed::<transcribe_vad_session_params>();
            (syms.vad_session_params_init)(&mut sess_params);
            sess_params.n_threads = 1;

            let mut session: *mut c_void = std::ptr::null_mut();
            let st = (syms.vad_session_init)(model, &sess_params, &mut session);
            if st != TRANSCRIBE_OK || session.is_null() {
                (syms.model_free)(model);
                return Err(format!(
                    "Nie udało się utworzyć sesji Silero VAD: {}",
                    status_to_str(&syms, st)
                ));
            }

            Ok(Self {
                syms,
                model,
                session,
                frame_samples: info.frame_samples as usize,
                threshold,
            })
        }
    }

    pub fn set_threshold(&mut self, threshold: f32) {
        self.threshold = threshold.clamp(0.05, 0.95);
    }
}

struct CachedSileroVad {
    dll_path: PathBuf,
    model_path: PathBuf,
    vad: SileroVad,
}

static SILERO_VAD_CACHE: Mutex<Option<CachedSileroVad>> = Mutex::new(None);

/// RAII lease over a cached `SileroVad` session; resets LSTM state and returns
/// it to the cache on drop so repeated recordings and chunking avoid reloading
/// `silero-vad-v6.2-F32.gguf` from disk.
pub struct SileroVadLease {
    dll_path: PathBuf,
    model_path: PathBuf,
    vad: Option<SileroVad>,
}

impl SileroVadLease {
    pub fn borrow(dll_path: &Path, model_path: &Path, threshold: f32) -> Result<Self, String> {
        let cached = {
            let mut guard = SILERO_VAD_CACHE.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(entry) = guard.as_ref()
                && entry.dll_path == dll_path
                && entry.model_path == model_path
            {
                guard.take()
            } else {
                None
            }
        };

        let vad = match cached {
            Some(mut entry) => {
                entry.vad.reset();
                entry.vad.set_threshold(threshold);
                entry.vad
            }
            None => SileroVad::new(dll_path, model_path, threshold)?,
        };

        Ok(Self {
            dll_path: dll_path.to_path_buf(),
            model_path: model_path.to_path_buf(),
            vad: Some(vad),
        })
    }
}

impl Drop for SileroVadLease {
    fn drop(&mut self) {
        if let Some(mut vad) = self.vad.take() {
            vad.reset();
            if let Ok(mut guard) = SILERO_VAD_CACHE.try_lock()
                && guard.is_none()
            {
                *guard = Some(CachedSileroVad {
                    dll_path: std::mem::take(&mut self.dll_path),
                    model_path: std::mem::take(&mut self.model_path),
                    vad,
                });
            }
        }
    }
}

impl VoiceActivityDetector for SileroVadLease {
    fn push_frame<'a>(&'a mut self, frame: &'a [f32]) -> Result<VadFrame<'a>, String> {
        self.vad
            .as_mut()
            .expect("SileroVadLease active")
            .push_frame(frame)
    }

    fn frame_samples(&self) -> usize {
        self.vad
            .as_ref()
            .expect("SileroVadLease active")
            .frame_samples()
    }

    fn reset(&mut self) {
        if let Some(vad) = self.vad.as_mut() {
            vad.reset();
        }
    }

    fn backend_name(&self) -> &'static str {
        "silero"
    }
}

impl SpeechScorer for SileroVadLease {
    fn score(&mut self, frames: &[f32]) -> Result<Vec<f32>, String> {
        self.vad
            .as_mut()
            .expect("SileroVadLease active")
            .score(frames)
    }
}

/// Unloads the cached `SileroVad` session if not currently borrowed.
pub fn unload_silero_vad_cache() {
    if let Ok(mut guard) = SILERO_VAD_CACHE.try_lock()
        && guard.take().is_some()
    {
        log::debug!("[SileroVad] Unloaded cached VAD session");
    }
}

impl VoiceActivityDetector for SileroVad {
    fn push_frame<'a>(&'a mut self, frame: &'a [f32]) -> Result<VadFrame<'a>, String> {
        if frame.len() != self.frame_samples {
            return Err(format!(
                "SileroVad oczekiwał {} próbek, otrzymano {}",
                self.frame_samples,
                frame.len()
            ));
        }
        let probs = self.score(frame)?;
        if probs.first().copied().unwrap_or(0.0) > self.threshold {
            Ok(VadFrame::Speech(frame))
        } else {
            Ok(VadFrame::Noise)
        }
    }

    fn frame_samples(&self) -> usize {
        self.frame_samples
    }

    fn reset(&mut self) {
        unsafe {
            (self.syms.vad_stream_reset)(self.session);
        }
    }

    fn backend_name(&self) -> &'static str {
        "silero"
    }
}

impl SpeechScorer for SileroVad {
    fn score(&mut self, frames: &[f32]) -> Result<Vec<f32>, String> {
        if !frames.len().is_multiple_of(self.frame_samples) {
            return Err(format!(
                "SileroVad wymaga wielokrotności {} próbek, otrzymano {}",
                self.frame_samples,
                frames.len()
            ));
        }
        unsafe {
            let st =
                (self.syms.vad_stream_feed)(self.session, frames.as_ptr(), frames.len() as c_int);
            if st != TRANSCRIBE_OK {
                return Err(format!(
                    "transcribe_vad_stream_feed błąd: {}",
                    status_to_str(&self.syms, st)
                ));
            }
            let mut res = std::mem::zeroed::<transcribe_vad_result>();
            (self.syms.vad_result_init)(&mut res);
            let st = (self.syms.vad_get_result)(self.session, &mut res);
            if st != TRANSCRIBE_OK {
                return Err(format!(
                    "transcribe_vad_get_result błąd: {}",
                    status_to_str(&self.syms, st)
                ));
            }
            let ptr = (self.syms.vad_probs)(self.session);
            if ptr.is_null() || res.n_probs <= 0 {
                return Ok(Vec::new());
            }
            let slice = std::slice::from_raw_parts(ptr, res.n_probs as usize);
            Ok(slice.to_vec())
        }
    }
}

/// Spoken language classifier backed by `transcribe.dll` + `lang-id-voxlingua107-ecapa-Q8_0.gguf` on CPU.
pub struct LangIdHandle {
    syms: Arc<Symbols>,
    model: *mut c_void,
    session: *mut c_void,
}

unsafe impl Send for LangIdHandle {}

impl Drop for LangIdHandle {
    fn drop(&mut self) {
        unsafe {
            if !self.session.is_null()
                && let Some(free_fn) = self.syms.langid_session_free
            {
                free_fn(self.session);
            }
            if !self.model.is_null() {
                (self.syms.model_free)(self.model);
            }
        }
    }
}

impl LangIdHandle {
    pub fn load(dll_path: &Path, model_path: &Path) -> Result<Self, String> {
        let syms = load_symbols(dll_path, false)?;
        let (Some(info_init), Some(get_info), Some(sess_params_init), Some(sess_init)) = (
            syms.langid_info_init,
            syms.langid_get_info,
            syms.langid_session_params_init,
            syms.langid_session_init,
        ) else {
            return Err("Zainstalowana biblioteka transcribe.dll nie obsługuje LangID".to_string());
        };
        let c_model = CString::new(model_path.to_string_lossy().as_ref())
            .map_err(|e| format!("Nieprawidłowa ścieżka LangID: {e}"))?;

        unsafe {
            let mut load_params = std::mem::zeroed::<transcribe_model_load_params>();
            (syms.model_load_params_init)(&mut load_params);
            load_params.backend = TRANSCRIBE_BACKEND_CPU;

            let mut model: *mut c_void = std::ptr::null_mut();
            let st = (syms.model_load_file)(c_model.as_ptr(), &load_params, &mut model);
            if st != TRANSCRIBE_OK || model.is_null() {
                return Err(format!(
                    "Nie udało się załadować LangID {}: {}",
                    model_path.display(),
                    status_to_str(&syms, st)
                ));
            }
            if ((syms.model_roles)(model) & TRANSCRIBE_ROLE_LANGID) == 0 {
                (syms.model_free)(model);
                return Err("Model nie obsługuje roli LangID".to_string());
            }

            let mut info = std::mem::zeroed::<transcribe_langid_info>();
            info_init(&mut info);
            let _ = get_info(model, &mut info);

            let mut sess_params = std::mem::zeroed::<transcribe_langid_session_params>();
            sess_params_init(&mut sess_params);
            sess_params.n_threads = 2;

            let mut session: *mut c_void = std::ptr::null_mut();
            let st = sess_init(model, &sess_params, &mut session);
            if st != TRANSCRIBE_OK || session.is_null() {
                (syms.model_free)(model);
                return Err(format!(
                    "Nie udało się utworzyć sesji LangID: {}",
                    status_to_str(&syms, st)
                ));
            }

            Ok(Self {
                syms,
                model,
                session,
            })
        }
    }

    pub fn identify(
        &self,
        pcm: &[f32],
        allowed: &[String],
    ) -> Result<Option<(String, f32)>, String> {
        let (
            Some(params_init),
            Some(result_init),
            Some(cand_init),
            Some(run_fn),
            Some(get_result),
            Some(get_cand),
        ) = (
            self.syms.langid_params_init,
            self.syms.langid_result_init,
            self.syms.langid_candidate_init,
            self.syms.langid_run,
            self.syms.langid_get_result,
            self.syms.langid_get_candidate,
        )
        else {
            return Ok(None);
        };

        let c_allowed: Vec<CString> = allowed
            .iter()
            .filter_map(|s| {
                let t = s.trim();
                if t.is_empty() {
                    None
                } else {
                    CString::new(t).ok()
                }
            })
            .collect();
        let ptr_allowed: Vec<*const c_char> = c_allowed.iter().map(|s| s.as_ptr()).collect();

        unsafe {
            let mut params = std::mem::zeroed::<transcribe_langid_params>();
            params_init(&mut params);
            if !ptr_allowed.is_empty() {
                params.allowed = ptr_allowed.as_ptr();
                params.n_allowed = ptr_allowed.len() as i32;
            }

            let st = run_fn(self.session, pcm.as_ptr(), pcm.len() as c_int, &params);
            if st != TRANSCRIBE_OK {
                return Err(format!(
                    "transcribe_langid_run błąd: {}",
                    status_to_str(&self.syms, st)
                ));
            }

            let mut res = std::mem::zeroed::<transcribe_langid_result>();
            result_init(&mut res);
            if get_result(self.session, &mut res) != TRANSCRIBE_OK || res.n_candidates <= 0 {
                return Ok(None);
            }

            let mut cand = std::mem::zeroed::<transcribe_langid_candidate>();
            cand_init(&mut cand);
            if get_cand(self.session, 0, &mut cand) == TRANSCRIBE_OK {
                let code = cstr_to_string(cand.code);
                if !code.is_empty() {
                    return Ok(Some((code, cand.p)));
                }
            }
            Ok(None)
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpeakerSegment {
    pub t0_ms: i64,
    pub t1_ms: i64,
    pub speaker_id: i32,
    pub confidence: Option<f32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TurnDetectionResult {
    pub probability: f32,
    pub ended: bool,
    pub threshold: f64,
}

/// Speaker diarization handle backed by `transcribe.dll` (`TRANSCRIBE_ROLE_DIARIZE`, e.g. Sortformer / Nemotron-3-Diarization).
pub struct DiarizeHandle {
    syms: Arc<Symbols>,
    model: *mut c_void,
    session: *mut c_void,
    pub max_speakers: i32,
}

unsafe impl Send for DiarizeHandle {}

impl Drop for DiarizeHandle {
    fn drop(&mut self) {
        unsafe {
            if !self.session.is_null()
                && let Some(free_fn) = self.syms.diarize_session_free
            {
                free_fn(self.session);
            }
            if !self.model.is_null() {
                (self.syms.model_free)(self.model);
            }
        }
    }
}

impl DiarizeHandle {
    pub fn load(dll_path: &Path, model_path: &Path, force_cpu: bool) -> Result<Self, String> {
        let effective_cpu = force_cpu || is_windows_x64_emulated_on_arm64();
        let syms = load_symbols(dll_path, effective_cpu)?;
        let (Some(info_init), Some(get_info), Some(sess_params_init), Some(sess_init)) = (
            syms.diarize_info_init,
            syms.diarize_get_info,
            syms.diarize_session_params_init,
            syms.diarize_session_init,
        ) else {
            return Err(
                "Zainstalowana biblioteka transcribe.dll nie obsługuje roli DIARIZE".to_string(),
            );
        };
        let c_model = CString::new(model_path.to_string_lossy().as_ref())
            .map_err(|e| format!("Nieprawidłowa ścieżka modelu diaryzacji: {e}"))?;

        unsafe {
            let mut load_params = std::mem::zeroed::<transcribe_model_load_params>();
            (syms.model_load_params_init)(&mut load_params);
            load_params.backend = if effective_cpu {
                TRANSCRIBE_BACKEND_CPU
            } else {
                TRANSCRIBE_BACKEND_AUTO
            };

            let mut model: *mut c_void = std::ptr::null_mut();
            let st = (syms.model_load_file)(c_model.as_ptr(), &load_params, &mut model);
            if st != TRANSCRIBE_OK || model.is_null() {
                return Err(format!(
                    "Nie udało się załadować modelu diaryzacji {}: {}",
                    model_path.display(),
                    status_to_str(&syms, st)
                ));
            }
            if ((syms.model_roles)(model) & TRANSCRIBE_ROLE_DIARIZE) == 0 {
                (syms.model_free)(model);
                return Err("Model GGUF nie obsługuje roli DIARIZE".to_string());
            }

            let mut info = std::mem::zeroed::<transcribe_diarize_info>();
            info_init(&mut info);
            let _ = get_info(model, &mut info);

            let mut sess_params = std::mem::zeroed::<transcribe_diarize_session_params>();
            sess_params_init(&mut sess_params);

            let mut session: *mut c_void = std::ptr::null_mut();
            let st = sess_init(model, &sess_params, &mut session);
            if st != TRANSCRIBE_OK || session.is_null() {
                (syms.model_free)(model);
                return Err(format!(
                    "Nie udało się utworzyć sesji diaryzacji: {}",
                    status_to_str(&syms, st)
                ));
            }

            Ok(Self {
                syms,
                model,
                session,
                max_speakers: info.max_speakers,
            })
        }
    }

    pub fn run(&self, pcm: &[f32]) -> Result<Vec<SpeakerSegment>, String> {
        let (Some(params_init), Some(seg_init), Some(run_fn), Some(n_segs_fn), Some(get_seg)) = (
            self.syms.diarize_params_init,
            self.syms.speaker_segment_init,
            self.syms.diarize_run,
            self.syms.diarize_n_segments,
            self.syms.diarize_get_segment,
        ) else {
            return Err("Brak wymaganych symboli diaryzacji w transcribe.dll".to_string());
        };
        if pcm.is_empty() {
            return Ok(Vec::new());
        }

        unsafe {
            let mut params = std::mem::zeroed::<transcribe_diarize_params>();
            params_init(&mut params);
            let st = run_fn(self.session, pcm.as_ptr(), pcm.len() as c_int, &params);
            if st != TRANSCRIBE_OK {
                return Err(format!(
                    "transcribe_diarize_run błąd: {}",
                    status_to_str(&self.syms, st)
                ));
            }

            let count = n_segs_fn(self.session).max(0) as usize;
            let mut out = Vec::with_capacity(count);
            for i in 0..count {
                let mut seg = std::mem::zeroed::<transcribe_speaker_segment>();
                seg_init(&mut seg);
                if get_seg(self.session, i as c_int, &mut seg) == TRANSCRIBE_OK
                    && seg.speaker_id > 0
                {
                    out.push(SpeakerSegment {
                        t0_ms: seg.t0_ms,
                        t1_ms: seg.t1_ms,
                        speaker_id: seg.speaker_id,
                        confidence: seg.p.is_finite().then_some(seg.p),
                    });
                }
            }
            out.sort_by_key(|s| (s.t0_ms, s.speaker_id));
            Ok(out)
        }
    }
}

/// End-of-turn detector handle backed by `transcribe.dll` (`TRANSCRIBE_ROLE_TURN`, e.g. Smart Turn v3.2 / SAVA).
pub struct TurnHandle {
    syms: Arc<Symbols>,
    model: *mut c_void,
    session: *mut c_void,
    pub default_threshold: f64,
}

unsafe impl Send for TurnHandle {}

impl Drop for TurnHandle {
    fn drop(&mut self) {
        unsafe {
            if !self.session.is_null()
                && let Some(free_fn) = self.syms.turn_session_free
            {
                free_fn(self.session);
            }
            if !self.model.is_null() {
                (self.syms.model_free)(self.model);
            }
        }
    }
}

impl TurnHandle {
    pub fn load(dll_path: &Path, model_path: &Path, force_cpu: bool) -> Result<Self, String> {
        let effective_cpu = force_cpu || is_windows_x64_emulated_on_arm64();
        let syms = load_symbols(dll_path, effective_cpu)?;
        let (Some(info_init), Some(get_info), Some(sess_params_init), Some(sess_init)) = (
            syms.turn_info_init,
            syms.turn_get_info,
            syms.turn_session_params_init,
            syms.turn_session_init,
        ) else {
            return Err(
                "Zainstalowana biblioteka transcribe.dll nie obsługuje roli TURN".to_string(),
            );
        };
        let c_model = CString::new(model_path.to_string_lossy().as_ref())
            .map_err(|e| format!("Nieprawidłowa ścieżka modelu turn-detection: {e}"))?;

        unsafe {
            let mut load_params = std::mem::zeroed::<transcribe_model_load_params>();
            (syms.model_load_params_init)(&mut load_params);
            load_params.backend = if effective_cpu {
                TRANSCRIBE_BACKEND_CPU
            } else {
                TRANSCRIBE_BACKEND_AUTO
            };

            let mut model: *mut c_void = std::ptr::null_mut();
            let st = (syms.model_load_file)(c_model.as_ptr(), &load_params, &mut model);
            if st != TRANSCRIBE_OK || model.is_null() {
                return Err(format!(
                    "Nie udało się załadować modelu turn-detection {}: {}",
                    model_path.display(),
                    status_to_str(&syms, st)
                ));
            }
            if ((syms.model_roles)(model) & TRANSCRIBE_ROLE_TURN) == 0 {
                (syms.model_free)(model);
                return Err("Model GGUF nie obsługuje roli TURN".to_string());
            }

            let mut info = std::mem::zeroed::<transcribe_turn_info>();
            info_init(&mut info);
            let _ = get_info(model, &mut info);

            let mut sess_params = std::mem::zeroed::<transcribe_turn_session_params>();
            sess_params_init(&mut sess_params);

            let mut session: *mut c_void = std::ptr::null_mut();
            let st = sess_init(model, &sess_params, &mut session);
            if st != TRANSCRIBE_OK || session.is_null() {
                (syms.model_free)(model);
                return Err(format!(
                    "Nie udało się utworzyć sesji turn-detection: {}",
                    status_to_str(&syms, st)
                ));
            }

            Ok(Self {
                syms,
                model,
                session,
                default_threshold: info.threshold,
            })
        }
    }

    pub fn score(
        &self,
        pcm: &[f32],
        threshold: Option<f64>,
    ) -> Result<TurnDetectionResult, String> {
        let (Some(params_init), Some(result_init), Some(run_fn), Some(get_result)) = (
            self.syms.turn_params_init,
            self.syms.turn_result_init,
            self.syms.turn_run,
            self.syms.turn_get_result,
        ) else {
            return Err("Brak wymaganych symboli turn-detection w transcribe.dll".to_string());
        };
        if pcm.is_empty() {
            return Ok(TurnDetectionResult {
                probability: 0.0,
                ended: false,
                threshold: threshold.unwrap_or(self.default_threshold),
            });
        }

        unsafe {
            let mut params = std::mem::zeroed::<transcribe_turn_params>();
            params_init(&mut params);
            if let Some(th) = threshold {
                params.threshold = th.clamp(0.0, 1.0);
            }
            let st = run_fn(self.session, pcm.as_ptr(), pcm.len() as c_int, &params);
            if st != TRANSCRIBE_OK {
                return Err(format!(
                    "transcribe_turn_run błąd: {}",
                    status_to_str(&self.syms, st)
                ));
            }

            let mut res = std::mem::zeroed::<transcribe_turn_result>();
            result_init(&mut res);
            let st = get_result(self.session, &mut res);
            if st != TRANSCRIBE_OK {
                return Err(format!(
                    "transcribe_turn_get_result błąd: {}",
                    status_to_str(&self.syms, st)
                ));
            }

            let effective_threshold = threshold
                .map(|t| t.clamp(0.0, 1.0))
                .unwrap_or(self.default_threshold);
            Ok(TurnDetectionResult {
                probability: res.p,
                ended: res.ended,
                threshold: effective_threshold,
            })
        }
    }
}

struct PreparedRunInputs {
    c_lang: Option<CString>,
    c_vocab: Vec<CString>,
    c_prompt: Option<CString>,
}

fn prepare_run_inputs(
    eff_lang: Option<&str>,
    supports_vocabulary: bool,
    vocabulary: &[String],
    supports_context_prompt: bool,
    prompt: &str,
) -> PreparedRunInputs {
    let c_lang = eff_lang.and_then(|s| CString::new(s).ok());
    let c_vocab = if supports_vocabulary {
        vocabulary
            .iter()
            .filter_map(|w| {
                let t = w.trim();
                if t.is_empty() {
                    None
                } else {
                    CString::new(t).ok()
                }
            })
            .collect()
    } else {
        Vec::new()
    };
    let c_prompt = if supports_context_prompt {
        let trimmed = prompt.trim();
        if trimmed.is_empty() {
            None
        } else {
            CString::new(trimmed).ok()
        }
    } else {
        None
    };

    PreparedRunInputs {
        c_lang,
        c_vocab,
        c_prompt,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prepare_run_inputs_filters_and_gates_vocabulary_and_prompt() {
        let vocab = vec![
            "  Visiglot ".to_string(),
            "".to_string(),
            "   ".to_string(),
            "Tauri".to_string(),
        ];
        let enabled = prepare_run_inputs(Some("pl"), true, &vocab, true, "  hello context  ");
        assert_eq!(enabled.c_lang.as_ref().unwrap().to_str().unwrap(), "pl");
        let vocab_strs: Vec<&str> = enabled
            .c_vocab
            .iter()
            .map(|s| s.to_str().unwrap())
            .collect();
        assert_eq!(vocab_strs, vec!["Visiglot", "Tauri"]);
        assert_eq!(
            enabled.c_prompt.as_ref().unwrap().to_str().unwrap(),
            "hello context"
        );

        let gated_off = prepare_run_inputs(None, false, &vocab, false, "  hello context  ");
        assert!(gated_off.c_lang.is_none());
        assert!(gated_off.c_vocab.is_empty());
        assert!(gated_off.c_prompt.is_none());

        let blank_prompt = prepare_run_inputs(Some("en"), true, &[], true, "   \t\n ");
        assert!(blank_prompt.c_prompt.is_none());
    }
}
