#![allow(non_camel_case_types)]
#![allow(non_local_definitions)]

pub mod languages;
pub mod ocr_types;
pub mod protocols;
pub mod tts;
pub mod whisper;
#[cfg(feature = "cactus")]
pub mod cactus;
#[cfg(feature = "cdp_browser")]
pub mod cdp;
pub use languages::{
    normalize_canonical_code, to_baidu_ocr_code, to_bcp47_code, to_deepl_source, to_deepl_target,
    to_english_name, to_google_code, to_tesseract_code,
};
pub use ocr_types::{
    quad_points_to_rect, rgba_to_rgb_white_bg_bytes, DetectedLine, DetectedWord,
    OcrStructuredResult,
};
pub use protocols::*;
pub use tts::{build_openai_tts_payload, create_wav_pcm16_mono, TtsAudioResponse};
#[cfg(feature = "tts_client")]
pub use tts::{
    execute_openai_tts, GenericHttpTtsEngine, HttpTtsEngineConfig, HttpTtsProviderKind,
    OpenAiTtsRequest,
};
pub use whisper::{audio_mime_type, to_whisper_lang};
#[cfg(feature = "whisper_client")]
pub use whisper::{
    execute_whisper_transcription, GenericWhisperEngine, WhisperEngineConfig, WhisperProviderKind,
};

/// Canonical PowerShell script for Windows Media OCR (extracts text, lines and bounding boxes).
pub const WIN_OCR_PS1: &str = include_str!("win_ocr.ps1");

use abi_stable::{
    declare_root_module_statics,
    library::RootModule,
    package_version_strings,
    sabi_trait,
    sabi_types::VersionStrings,
    std_types::{RBox, RBoxError, ROption, RResult, RSlice, RStr, RString},
    StableAbi,
};

// 1. Interfejs silnika OCR
#[sabi_trait]
pub trait OcrEngine: Send + Sync {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError>;
    fn recognize(&self, rgba_ptr: RSlice<'_, u8>, width: u32, height: u32) -> RResult<RString, RBoxError>;
}

// 2. Interfejs silnika Tłumacza
#[sabi_trait]
pub trait TranslatorEngine: Send + Sync {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError>;
    fn translate(&self, text: RStr<'_>, from: RStr<'_>, to: RStr<'_>) -> RResult<RString, RBoxError>;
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
}
