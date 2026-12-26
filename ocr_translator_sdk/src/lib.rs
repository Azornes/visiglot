#![allow(non_camel_case_types)]
#![allow(non_local_definitions)]

use serde::{Deserialize, Serialize};

#[cfg(feature = "cactus")]
pub mod cactus;
#[cfg(feature = "cdp_browser")]
pub mod cdp;
pub mod languages;
pub mod ocr_detection;
pub mod ocr_types;
#[cfg(feature = "ort_session")]
pub mod ort_helper;
pub mod protocols;
#[cfg(feature = "rapidocr_fallback")]
pub mod rapidocr_helper;
pub mod tts;
pub mod whisper;
pub use languages::{
    normalize_canonical_code, to_baidu_ocr_code, to_bcp47_code, to_deepl_source, to_deepl_target,
    to_english_name, to_google_code, to_tesseract_code,
};
pub use ocr_detection::{
    ONE_OCR_PACKAGE_PREFIXES, ONE_OCR_SUBDIRS, OneOcrPackageArtifact,
    PP_DOCLAYOUT_LEGACY_DIR_MODEL, PP_DOCLAYOUT_LEGACY_REL_PATHS, PP_DOCLAYOUT_PRIMARY_MODEL,
    PluginModelDirSpec, PpOcrV6AssetNames, detect_capture2text_exe, detect_one_ocr_artifact,
    detect_tesseract_exe, find_capture2text_in_candidates, find_capture2text_in_dir,
    find_exe_in_path, find_one_ocr_in_dir, find_tesseract_in_candidates, is_directml_device,
    normalize_ppocrv6_tier, one_ocr_local_candidate_dirs, plugin_model_candidate_dirs,
    ppocrv6_asset_names, resolve_one_ocr_explicit_paths, resolve_plugin_models_dir,
    resolve_plugin_models_dir_with, resolve_pp_doclayout_model_in_dir, to_clean_abs_path,
};
pub use ocr_types::{
    BlockKind, DetectedLine, DetectedWord, OcrStructuredResult,
    build_google_vision_annotate_payload, build_ocr_structured_json_from_quads,
    parse_google_vision_response, quad_points_to_rect, rgba_to_bgra, rgba_to_rgb_white_bg_bytes,
    scale_norm1000_bbox, validate_rgba_buffer,
};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct HookProcessInfo {
    pub pid: u32,
    pub name: String,
    pub title: String,
    #[serde(default)]
    pub is_anticheat_protected: bool,
    #[serde(default)]
    pub anticheat_name: Option<String>,
}
#[cfg(feature = "image_png")]
pub use ocr_types::rgba_to_png_base64;
#[cfg(feature = "vision_client")]
pub use ocr_types::{GoogleVisionCallError, GoogleVisionClient, GoogleVisionRequest};
#[cfg(feature = "image_core")]
pub use ocr_types::{rgba_slice_to_rgba_image, rgba_to_rgb_image};
#[cfg(feature = "ort_session")]
pub use ort_helper::commit_ort_session_with_dml_fallback;
#[cfg(feature = "rapidocr_fallback")]
pub use rapidocr_helper::{
    build_rapidocr_inference_options, init_rapidocr_with_cpu_fallback,
    run_rapidocr_image_structured, run_rapidocr_structured,
};

/// Thread-safe lazy cache slot for an initialized engine keyed by configuration/model parameters.
pub struct CachedEngineSlot<K, V> {
    inner: std::sync::OnceLock<std::sync::Mutex<Option<(K, V)>>>,
}

impl<K, V> CachedEngineSlot<K, V> {
    pub const fn new() -> Self {
        Self {
            inner: std::sync::OnceLock::new(),
        }
    }

    pub fn with_or_init<FBuild, FRun, R>(
        &self,
        key: K,
        build: FBuild,
        run: FRun,
    ) -> Result<R, String>
    where
        K: PartialEq,
        FBuild: FnOnce(&K) -> Result<V, String>,
        FRun: FnOnce(&mut V) -> Result<R, String>,
    {
        let mutex = self.inner.get_or_init(|| std::sync::Mutex::new(None));
        let mut lock = mutex.lock().map_err(|e| e.to_string())?;
        let needs_rebuild = match lock.as_ref() {
            Some((existing_key, _)) => existing_key != &key,
            None => true,
        };
        if needs_rebuild {
            let engine = build(&key)?;
            *lock = Some((key, engine));
        }
        let (_, engine) = lock.as_mut().unwrap();
        run(engine)
    }
}

impl<K, V> Default for CachedEngineSlot<K, V> {
    fn default() -> Self {
        Self::new()
    }
}

/// Deserializes JSON plugin configuration into `target` if `config_json` is non-empty and valid.
pub fn init_json_config<T: serde::de::DeserializeOwned>(
    target: &mut T,
    config_json: RStr<'_>,
) -> RResult<(), RBoxError> {
    if !config_json.is_empty()
        && let Ok(cfg) = serde_json::from_str::<T>(config_json.as_str())
    {
        *target = cfg;
    }
    RResult::ROk(())
}

/// Converts any displayable error into `RBoxError` via `std::io::Error::other`.
pub fn sdk_err<E: std::fmt::Display>(err: E) -> RBoxError {
    RBoxError::new(std::io::Error::other(err.to_string()))
}

/// Creates an `RBoxError` with a specific `std::io::ErrorKind`.
pub fn sdk_io_err(kind: std::io::ErrorKind, msg: impl Into<String>) -> RBoxError {
    RBoxError::new(std::io::Error::new(kind, msg.into()))
}

/// Maps `Result<T, E>` to `RResult<T, RBoxError>`.
pub fn into_rresult<T, E: std::fmt::Display>(res: Result<T, E>) -> RResult<T, RBoxError> {
    match res {
        Ok(val) => RResult::ROk(val),
        Err(err) => RResult::RErr(sdk_err(err)),
    }
}

/// RAII guard that removes a temporary file when dropped.
pub struct TempFileGuard(pub std::path::PathBuf);

impl Drop for TempFileGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

static SDK_TEMP_FILE_SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// Generates a unique temporary file path under `std::env::temp_dir()`.
pub fn unique_temp_file_path(prefix: &str, ext: &str) -> std::path::PathBuf {
    let seq = SDK_TEMP_FILE_SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    std::env::temp_dir().join(format!(
        "{}_{}_{}_{}.{}",
        prefix,
        std::process::id(),
        nanos,
        seq,
        ext
    ))
}

/// Applies `CREATE_NO_WINDOW` to a `std::process::Command` on Windows.
pub fn apply_no_window_flag(cmd: &mut std::process::Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    #[cfg(not(windows))]
    {
        let _ = cmd;
    }
}

/// Executes a CLI OCR binary against a temporary PNG file, guaranteeing RAII cleanup and
/// `CREATE_NO_WINDOW` on Windows.
pub fn run_cli_ocr_temp_png<FSave, FConfigure>(
    prefix: &str,
    exe: &std::path::Path,
    save_png: FSave,
    configure_cmd: FConfigure,
) -> RResult<RString, RBoxError>
where
    FSave: FnOnce(&std::path::Path) -> Result<(), (std::io::ErrorKind, String)>,
    FConfigure: FnOnce(&mut std::process::Command, &std::path::Path),
{
    let temp_img = unique_temp_file_path(prefix, "png");
    let _temp_guard = TempFileGuard(temp_img.clone());

    if let Err((kind, msg)) = save_png(&temp_img) {
        return RResult::RErr(sdk_io_err(kind, msg));
    }

    let mut cmd = std::process::Command::new(exe);
    configure_cmd(&mut cmd, &temp_img);
    apply_no_window_flag(&mut cmd);

    match cmd.output() {
        Ok(out) if out.status.success() => {
            let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
            RResult::ROk(RString::from(text))
        }
        Ok(out) => {
            let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
            let msg = if err.is_empty() {
                String::from_utf8_lossy(&out.stdout).trim().to_string()
            } else {
                err
            };
            RResult::RErr(sdk_err(msg))
        }
        Err(e) => RResult::RErr(RBoxError::new(e)),
    }
}

/// Shared lazy multi-threaded Tokio runtime for native plugins that run async CDP/HTTP tasks.
#[cfg(feature = "tokio_rt")]
pub fn shared_tokio_runtime() -> &'static tokio::runtime::Runtime {
    static TOKIO_RT: std::sync::OnceLock<tokio::runtime::Runtime> = std::sync::OnceLock::new();
    TOKIO_RT.get_or_init(|| {
        tokio::runtime::Builder::new_multi_thread()
            .enable_all()
            .build()
            .expect("Failed to initialize shared Tokio runtime")
    })
}

/// Exports `abi_stable` `PluginModule` boilerplate (`plugin_name`, `create_*`, `get_library`)
/// for single-capability Visiglot plugins.
#[macro_export]
macro_rules! export_visiglot_plugin {
    (name: $name:expr, ocr: $ctor:expr) => {
        #[abi_stable::sabi_extern_fn]
        pub fn plugin_name() -> abi_stable::std_types::RStr<'static> {
            abi_stable::std_types::RStr::from($name)
        }

        #[abi_stable::sabi_extern_fn]
        pub fn create_ocr() -> abi_stable::std_types::ROption<$crate::OcrEngineBox> {
            abi_stable::std_types::ROption::RSome($crate::OcrEngine_TO::from_value(
                $ctor,
                abi_stable::sabi_trait::TD_Opaque,
            ))
        }

        #[abi_stable::export_root_module]
        pub fn get_library() -> $crate::PluginModule_Ref {
            use abi_stable::prefix_type::PrefixTypeTrait as _;
            $crate::PluginModule {
                plugin_name,
                create_ocr,
                create_translator: $crate::default_create_translator,
                create_speech: $crate::default_create_speech,
                create_text_hook: $crate::default_create_text_hook,
                create_tts: $crate::default_create_tts,
            }
            .leak_into_prefix()
        }
    };
    (name: $name:expr, translator: $ctor:expr) => {
        #[abi_stable::sabi_extern_fn]
        pub fn plugin_name() -> abi_stable::std_types::RStr<'static> {
            abi_stable::std_types::RStr::from($name)
        }

        #[abi_stable::sabi_extern_fn]
        pub fn create_translator() -> abi_stable::std_types::ROption<$crate::TranslatorEngineBox> {
            abi_stable::std_types::ROption::RSome($crate::TranslatorEngine_TO::from_value(
                $ctor,
                abi_stable::sabi_trait::TD_Opaque,
            ))
        }

        #[abi_stable::export_root_module]
        pub fn get_library() -> $crate::PluginModule_Ref {
            use abi_stable::prefix_type::PrefixTypeTrait as _;
            $crate::PluginModule {
                plugin_name,
                create_ocr: $crate::default_create_ocr,
                create_translator,
                create_speech: $crate::default_create_speech,
                create_text_hook: $crate::default_create_text_hook,
                create_tts: $crate::default_create_tts,
            }
            .leak_into_prefix()
        }
    };
    (name: $name:expr, speech: $ctor:expr) => {
        #[abi_stable::sabi_extern_fn]
        pub fn plugin_name() -> abi_stable::std_types::RStr<'static> {
            abi_stable::std_types::RStr::from($name)
        }

        #[abi_stable::sabi_extern_fn]
        pub fn create_speech() -> abi_stable::std_types::ROption<$crate::SpeechEngineBox> {
            abi_stable::std_types::ROption::RSome($crate::SpeechEngine_TO::from_value(
                $ctor,
                abi_stable::sabi_trait::TD_Opaque,
            ))
        }

        #[abi_stable::export_root_module]
        pub fn get_library() -> $crate::PluginModule_Ref {
            use abi_stable::prefix_type::PrefixTypeTrait as _;
            $crate::PluginModule {
                plugin_name,
                create_ocr: $crate::default_create_ocr,
                create_translator: $crate::default_create_translator,
                create_speech,
                create_text_hook: $crate::default_create_text_hook,
                create_tts: $crate::default_create_tts,
            }
            .leak_into_prefix()
        }
    };
    (name: $name:expr, text_hook: $ctor:expr) => {
        #[abi_stable::sabi_extern_fn]
        pub fn plugin_name() -> abi_stable::std_types::RStr<'static> {
            abi_stable::std_types::RStr::from($name)
        }

        #[abi_stable::sabi_extern_fn]
        pub fn create_text_hook() -> abi_stable::std_types::ROption<$crate::TextHookEngineBox> {
            abi_stable::std_types::ROption::RSome($crate::TextHookEngine_TO::from_value(
                $ctor,
                abi_stable::sabi_trait::TD_Opaque,
            ))
        }

        #[abi_stable::export_root_module]
        pub fn get_library() -> $crate::PluginModule_Ref {
            use abi_stable::prefix_type::PrefixTypeTrait as _;
            $crate::PluginModule {
                plugin_name,
                create_ocr: $crate::default_create_ocr,
                create_translator: $crate::default_create_translator,
                create_speech: $crate::default_create_speech,
                create_text_hook,
                create_tts: $crate::default_create_tts,
            }
            .leak_into_prefix()
        }
    };
    (name: $name:expr, tts: $ctor:expr) => {
        #[abi_stable::sabi_extern_fn]
        pub fn plugin_name() -> abi_stable::std_types::RStr<'static> {
            abi_stable::std_types::RStr::from($name)
        }

        #[abi_stable::sabi_extern_fn]
        pub fn create_tts() -> abi_stable::std_types::ROption<$crate::TtsEngineBox> {
            abi_stable::std_types::ROption::RSome($crate::TtsEngine_TO::from_value(
                $ctor,
                abi_stable::sabi_trait::TD_Opaque,
            ))
        }

        #[abi_stable::export_root_module]
        pub fn get_library() -> $crate::PluginModule_Ref {
            use abi_stable::prefix_type::PrefixTypeTrait as _;
            $crate::PluginModule {
                plugin_name,
                create_ocr: $crate::default_create_ocr,
                create_translator: $crate::default_create_translator,
                create_speech: $crate::default_create_speech,
                create_text_hook: $crate::default_create_text_hook,
                create_tts,
            }
            .leak_into_prefix()
        }
    };
}
pub use protocols::*;
#[cfg(feature = "tts_client")]
pub use tts::{GenericHttpTtsEngine, OpenAiTtsRequest, execute_openai_tts};
pub use tts::{
    HttpTtsEngineConfig, HttpTtsProviderKind, PiperCliSynthesisOutcome, ResolvedHttpTtsParams,
    TtsAudioResponse, build_openai_tts_payload, create_wav_pcm16_mono, find_piper_exe,
    resolve_http_tts_params, resolve_piper_models_dir, resolve_piper_voice_files,
    run_piper_cli_synthesis, synthesize_piper_cli_to_wav_bytes,
};
#[cfg(feature = "whisper_client")]
pub use whisper::{
    GenericWhisperEngine, WhisperEngineConfig, WhisperProviderKind, execute_whisper_transcription,
};
pub use whisper::{audio_mime_type, to_whisper_lang};

/// Canonical PowerShell script for Windows Media OCR (extracts text, lines and bounding boxes).
pub const WIN_OCR_PS1: &str = include_str!("win_ocr.ps1");

use abi_stable::{
    StableAbi, declare_root_module_statics,
    library::RootModule,
    package_version_strings, sabi_trait,
    sabi_types::VersionStrings,
    std_types::{RBox, RBoxError, ROption, RResult, RSlice, RStr, RString},
};

// 1. Interfejs silnika OCR
#[sabi_trait]
pub trait OcrEngine: Send + Sync {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError>;
    fn recognize(
        &self,
        rgba_ptr: RSlice<'_, u8>,
        width: u32,
        height: u32,
    ) -> RResult<RString, RBoxError>;
}

// 2. Interfejs silnika Tłumacza
#[sabi_trait]
pub trait TranslatorEngine: Send + Sync {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError>;
    fn translate(
        &self,
        text: RStr<'_>,
        from: RStr<'_>,
        to: RStr<'_>,
    ) -> RResult<RString, RBoxError>;
}

// 3. Interfejs silnika transkrypcji mowy (Speech-to-Text / Audio)
#[sabi_trait]
pub trait SpeechEngine: Send + Sync {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError>;
    fn transcribe(
        &self,
        audio_bytes: RSlice<'_, u8>,
        format: RStr<'_>,
        lang: RStr<'_>,
    ) -> RResult<RString, RBoxError>;
}

// 4. Interfejs silnika przechwytywania tekstu z gier (Text Hooker / Memory & Pipe Hook)
#[sabi_trait]
pub trait TextHookEngine: Send + Sync {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError>;
    fn list_processes(&self) -> RResult<RString, RBoxError>;
    fn attach(&mut self, pid: u32, hook_params_json: RStr<'_>) -> RResult<(), RBoxError>;
    fn detach(&mut self) -> RResult<(), RBoxError>;
    fn poll_text(&mut self) -> RResult<RString, RBoxError>;
    fn is_attached(&self) -> bool;
}

// 5. Interfejs silnika syntezy mowy (Text-to-Speech / TTS)
// Preserve exact vtable layout for binary compatibility with compiled .dll plugins.
#[sabi_trait]
pub trait TtsEngine: Send + Sync {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError>;
    fn synthesize(
        &self,
        text: RStr<'_>,
        lang: RStr<'_>,
        voice: RStr<'_>,
    ) -> RResult<RString, RBoxError>;
}

/// Additive per-request metadata for rich TTS runtimes and voice-cloning providers.
/// Passed per synthesis call without reloading or re-initializing `.dll` plugins.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TtsRequestMetadata {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub voice: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub language: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub speed: Option<f32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reference_audio_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub prompt_text: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub style_prompt: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub seed: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub temperature: Option<f32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub top_p: Option<f32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub top_k: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cpu_expert_layers: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sample_rate: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub extra_json: Option<String>,
}

/// Detects a Chromium-based browser executable (`"chrome"`, `"edge"`, `"brave"`, or `"auto"`)
/// or an explicit custom executable path if it exists on disk.
pub fn detect_browser_path(browser_type: &str, custom_path: &str) -> Option<std::path::PathBuf> {
    if !custom_path.trim().is_empty() {
        let p = std::path::PathBuf::from(custom_path.trim());
        if p.exists() {
            return Some(p);
        }
    }

    let btype = browser_type.to_lowercase();

    if btype == "chrome" || btype == "auto" {
        let chrome_candidates = [
            r"C:\Program Files\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        ];
        for c in &chrome_candidates {
            let p = std::path::Path::new(c);
            if p.exists() {
                return Some(p.to_path_buf());
            }
        }
        if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
            let p = std::path::PathBuf::from(local_app_data)
                .join(r"Google\Chrome\Application\chrome.exe");
            if p.exists() {
                return Some(p);
            }
        }
    }

    if btype == "edge" || btype == "auto" {
        let edge_candidates = [
            r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
            r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        ];
        for c in &edge_candidates {
            let p = std::path::Path::new(c);
            if p.exists() {
                return Some(p.to_path_buf());
            }
        }
        if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
            let p = std::path::PathBuf::from(local_app_data)
                .join(r"Microsoft\Edge\Application\msedge.exe");
            if p.exists() {
                return Some(p);
            }
        }
    }

    if btype == "brave" || btype == "auto" {
        let brave_candidates =
            [r"C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe"];
        for c in &brave_candidates {
            let p = std::path::Path::new(c);
            if p.exists() {
                return Some(p.to_path_buf());
            }
        }
        if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
            let p = std::path::PathBuf::from(local_app_data)
                .join(r"BraveSoftware\Brave-Browser\Application\brave.exe");
            if p.exists() {
                return Some(p);
            }
        }
    }

    None
}

/// Resolves Visiglot's per-provider browser profile directory under `%LOCALAPPDATA%/visiglot/browser_profiles/<subfolder>`.
pub fn resolve_browser_profile_dir(subfolder: &str) -> std::path::PathBuf {
    let base = if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        std::path::PathBuf::from(local_app_data).join("visiglot")
    } else {
        std::env::temp_dir().join("visiglot")
    };
    base.join("browser_profiles").join(subfolder)
}

/// Detects a legacy logged-in `ocrTranslator3` Grok Chrome profile on disk, if present.
pub fn detect_legacy_grok_profile() -> Option<std::path::PathBuf> {
    let candidates = [
        r"..\ocrTranslator3\grok_chrome_profile",
        r"..\HelpApps\ocrTranslator3\grok_chrome_profile",
        r"..\..\Python\HelpApps\ocrTranslator3\grok_chrome_profile",
    ];
    candidates
        .iter()
        .map(std::path::PathBuf::from)
        .find(|p| p.exists() && (p.join("Local State").exists() || p.join("Default").exists()))
}

/// Resolves the effective Grok browser profile directory:
/// 1) explicit `custom_path` (when non-empty and, if `require_existing` is true, exists on disk),
/// 2) legacy `ocrTranslator3` profile, 3) `%LOCALAPPDATA%/visiglot/browser_profiles/grok`.
pub fn resolve_grok_profile_dir(custom_path: &str, require_existing: bool) -> std::path::PathBuf {
    let trimmed = custom_path.trim();
    if !trimmed.is_empty() {
        let p = std::path::PathBuf::from(trimmed);
        if !require_existing || p.exists() {
            return p;
        }
    }

    if let Some(legacy_profile) = detect_legacy_grok_profile() {
        return legacy_profile;
    }

    resolve_browser_profile_dir("grok")
}

/// Repairs Transformers.js `tokenizer.json` serialization bug where a `Precompiled` normalizer
/// carries `"precompiled_charsmap":null`, which `tokenizers` fails to parse unless replaced with `null`.
pub fn sanitize_opus_mt_tokenizer_json(raw: &str) -> String {
    raw.replace(
        r#""normalizer":{"precompiled_charsmap":null,"type":"Precompiled"}"#,
        r#""normalizer":null"#,
    )
    .replace(
        r#""normalizer":{"type":"Precompiled","precompiled_charsmap":null}"#,
        r#""normalizer":null"#,
    )
}

/// Shared status payload returned by `grok_web_translator` over the C-ABI bridge and Tauri IPC.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct GrokWebStatus {
    pub is_running: bool,
    pub is_connected: bool,
    pub is_logged_in: bool,
    pub current_url: String,
    pub browser_path: String,
    #[serde(default)]
    pub profile_dir: String,
    pub port: u16,
    pub error: Option<String>,
}

/// Word-level forced alignment span returned by aligners and ASR backends.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WordAlignmentSpan {
    pub text: String,
    pub start_time: f32,
    pub end_time: f32,
}

// Typy opakowujące wskaźniki na wtyczki (Box<dyn Trait> bezpieczne dla .dll)
pub type OcrEngineBox = OcrEngine_TO<'static, RBox<()>>;
pub type TranslatorEngineBox = TranslatorEngine_TO<'static, RBox<()>>;
pub type SpeechEngineBox = SpeechEngine_TO<'static, RBox<()>>;
pub type TextHookEngineBox = TextHookEngine_TO<'static, RBox<()>>;
pub type TtsEngineBox = TtsEngine_TO<'static, RBox<()>>;

// Pomocnicze funkcje domyślne dla wtyczek
pub extern "C" fn default_create_ocr() -> ROption<OcrEngineBox> {
    ROption::RNone
}

pub extern "C" fn default_create_translator() -> ROption<TranslatorEngineBox> {
    ROption::RNone
}

pub extern "C" fn default_create_speech() -> ROption<SpeechEngineBox> {
    ROption::RNone
}

pub extern "C" fn default_create_text_hook() -> ROption<TextHookEngineBox> {
    ROption::RNone
}

pub extern "C" fn default_create_tts() -> ROption<TtsEngineBox> {
    ROption::RNone
}

// 6. Główny nagłówek pliku .dll (RootModule)
// Atrybut #[sabi(kind(Prefix))] pozwala w przyszłości dodawać nowe pola na końcu
// bez psucia kompatybilności ze starymi wtyczkami!
#[repr(C)]
#[derive(StableAbi)]
#[sabi(kind(Prefix(prefix_ref = PluginModule_Ref)))]
pub struct PluginModule {
    pub plugin_name: extern "C" fn() -> RStr<'static>,

    // Jeśli wtyczka to OCR, zwraca RSome(OcrEngineBox), inaczej RNone
    pub create_ocr: extern "C" fn() -> ROption<OcrEngineBox>,

    // Jeśli wtyczka to Tłumacz, zwraca RSome(TranslatorEngineBox), inaczej RNone
    #[sabi(last_prefix_field)]
    pub create_translator: extern "C" fn() -> ROption<TranslatorEngineBox>,

    // Jeśli wtyczka to Speech-to-Text, zwraca RSome(SpeechEngineBox), inaczej RNone
    pub create_speech: extern "C" fn() -> ROption<SpeechEngineBox>,

    // Jeśli wtyczka to Game Text Hooker, zwraca RSome(TextHookEngineBox), inaczej RNone
    pub create_text_hook: extern "C" fn() -> ROption<TextHookEngineBox>,

    // Jeśli wtyczka to Text-to-Speech (TTS), zwraca RSome(TtsEngineBox), inaczej RNone
    pub create_tts: extern "C" fn() -> ROption<TtsEngineBox>,
}

impl RootModule for PluginModule_Ref {
    declare_root_module_statics! {PluginModule_Ref}
    const BASE_NAME: &'static str = "ocr_translator_plugin";
    const NAME: &'static str = "ocr_translator_plugin";
    const VERSION_STRINGS: VersionStrings = package_version_strings!();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_win_ocr_ps1_contains_structured_lines_and_engine() {
        assert!(WIN_OCR_PS1.contains("[Windows.Media.Ocr.OcrEngine]"));
        assert!(WIN_OCR_PS1.contains("$linesData"));
        assert!(WIN_OCR_PS1.contains("$wordsData"));
        assert!(WIN_OCR_PS1.contains("ConvertTo-Json"));
    }

    #[test]
    fn test_tts_and_alignment_metadata_roundtrip() {
        let meta = TtsRequestMetadata {
            voice: Some("Kore".to_string()),
            reference_audio_path: Some("voices/hero.wav".to_string()),
            prompt_text: Some("Przykładowy tekst".to_string()),
            style_prompt: Some("calm".to_string()),
            seed: Some(42),
            ..Default::default()
        };
        let encoded = serde_json::to_string(&meta).expect("serialize metadata");
        let decoded: TtsRequestMetadata =
            serde_json::from_str(&encoded).expect("deserialize metadata");
        assert_eq!(meta, decoded);

        let span = WordAlignmentSpan {
            text: "hello".to_string(),
            start_time: 0.12,
            end_time: 0.45,
        };
        assert_eq!(span.text, "hello");
    }

    #[test]
    fn test_detect_browser_path_and_grok_status() {
        let tmp = std::env::temp_dir().join(format!("sdk_browser_test_{}.exe", std::process::id()));
        std::fs::write(&tmp, b"stub").unwrap();
        assert_eq!(
            detect_browser_path("chrome", &tmp.to_string_lossy()),
            Some(tmp.clone())
        );
        let _ = std::fs::remove_file(&tmp);

        let profile_dir = resolve_grok_profile_dir("", true);
        let normalized = profile_dir.to_string_lossy().replace('\\', "/");
        assert!(
            normalized.ends_with("visiglot/browser_profiles/grok")
                || normalized.ends_with("grok_chrome_profile"),
            "Unexpected Grok profile path: {normalized}"
        );

        let status = GrokWebStatus {
            is_running: true,
            is_connected: false,
            is_logged_in: false,
            current_url: "https://grok.com".to_string(),
            browser_path: String::new(),
            profile_dir: normalized,
            port: 9222,
            error: Some("Wait".to_string()),
        };
        let json = serde_json::to_string(&status).unwrap();
        let roundtrip: GrokWebStatus = serde_json::from_str(&json).unwrap();
        assert_eq!(status, roundtrip);

        let buggy_a = r#"{"normalizer":{"precompiled_charsmap":null,"type":"Precompiled"}}"#;
        let buggy_b = r#"{"normalizer":{"type":"Precompiled","precompiled_charsmap":null}}"#;
        assert_eq!(
            sanitize_opus_mt_tokenizer_json(buggy_a),
            r#"{"normalizer":null}"#
        );
        assert_eq!(
            sanitize_opus_mt_tokenizer_json(buggy_b),
            r#"{"normalizer":null}"#
        );
    }

    #[test]
    fn test_cached_engine_slot_caches_and_rebuilds_on_key_change() {
        let slot: CachedEngineSlot<String, i32> = CachedEngineSlot::new();
        let mut builds = 0;

        let res1 = slot
            .with_or_init(
                "cpu".to_string(),
                |_| {
                    builds += 1;
                    Ok(100)
                },
                |val| {
                    *val += 1;
                    Ok(*val)
                },
            )
            .unwrap();
        assert_eq!(res1, 101);
        assert_eq!(builds, 1);

        let res2 = slot
            .with_or_init(
                "cpu".to_string(),
                |_| {
                    builds += 1;
                    Ok(999)
                },
                |val| {
                    *val += 1;
                    Ok(*val)
                },
            )
            .unwrap();
        assert_eq!(res2, 102);
        assert_eq!(builds, 1);

        let err = slot.with_or_init(
            "gpu".to_string(),
            |_| Err("init failed".to_string()),
            |val| Ok(*val),
        );
        assert!(err.is_err());

        // Previous cached value remains intact when rebuild fails.
        let res3 = slot
            .with_or_init(
                "cpu".to_string(),
                |_| {
                    builds += 1;
                    Ok(500)
                },
                |val| Ok(*val),
            )
            .unwrap();
        assert_eq!(res3, 102);
        assert_eq!(builds, 1);
    }

    #[test]
    fn test_init_json_config_and_error_helpers() {
        #[derive(Debug, Default, Deserialize, PartialEq)]
        struct SampleCfg {
            #[serde(default)]
            name: String,
        }

        let mut cfg = SampleCfg {
            name: "orig".to_string(),
        };
        assert!(init_json_config(&mut cfg, RStr::from("")).is_ok());
        assert_eq!(cfg.name, "orig");

        assert!(init_json_config(&mut cfg, RStr::from("{invalid")).is_ok());
        assert_eq!(cfg.name, "orig");

        assert!(init_json_config(&mut cfg, RStr::from(r#"{"name":"updated"}"#)).is_ok());
        assert_eq!(cfg.name, "updated");

        let ok_res = into_rresult(Ok::<_, &str>("hi"));
        assert_eq!(ok_res.unwrap(), "hi");

        let err_res = into_rresult(Err::<(), _>("boom"));
        assert!(err_res.unwrap_err().to_string().contains("boom"));
        assert!(
            sdk_io_err(std::io::ErrorKind::NotFound, "missing")
                .to_string()
                .contains("missing")
        );
    }

    #[test]
    fn test_temp_file_guard_and_cli_ocr_cleanup() {
        let p = unique_temp_file_path("sdk_guard_test", "tmp");
        std::fs::write(&p, b"test").unwrap();
        assert!(p.is_file());
        {
            let _guard = TempFileGuard(p.clone());
        }
        assert!(!p.exists());

        let mut captured_path = std::path::PathBuf::new();
        let res = run_cli_ocr_temp_png(
            "sdk_cli_err_test",
            std::path::Path::new("nonexistent_ocr_cli.exe"),
            |path| {
                captured_path = path.to_path_buf();
                std::fs::write(path, b"png").unwrap();
                Err((std::io::ErrorKind::Other, "save failed".to_string()))
            },
            |_cmd, _path| {},
        );
        assert!(res.is_err());
        assert!(!captured_path.exists());
    }
}
