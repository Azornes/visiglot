use abi_stable::std_types::{RBoxError, ROk, RResult, RSlice, RStr, RString};
use ocr_translator_sdk::cactus::{CactusEngineSlot, CactusLoadSpec, call_cactus_cstring};
use ocr_translator_sdk::*;
use serde::{Deserialize, Serialize};
use std::ffi::{CString, c_char, c_int};
use std::path::PathBuf;

type CactusStreamProcessFn = unsafe extern "C" fn(
    audio_samples: *const f32,
    num_samples: c_int,
    language: *const c_char,
    options_json: *const c_char,
    out_buffer: *mut c_char,
    out_buffer_len: c_int,
) -> c_int;

type CactusStreamStopFn =
    unsafe extern "C" fn(out_buffer: *mut c_char, out_buffer_len: c_int) -> c_int;

type CactusResetFn = unsafe extern "C" fn();

static ENGINE_SLOT: CactusEngineSlot<CactusStreamProcessFn> = CactusEngineSlot::new();

#[derive(Default, Deserialize, Clone)]
struct WhistleConfig {
    #[serde(default)]
    language: String,
    #[serde(default, alias = "whistle_dll_path", alias = "dll_path")]
    cactus_dll_path: String,
    #[serde(
        default,
        alias = "model_path",
        alias = "whistle_model_path",
        alias = "models_dir",
        alias = "model_dir"
    )]
    whistle_model_path: String,
    #[allow(dead_code)]
    #[serde(default, alias = "whistle_device", alias = "execution_device")]
    device: String,
    #[serde(default)]
    return_timestamps: bool,
    #[serde(default)]
    keywords: String,
}

#[derive(Debug, Serialize, Deserialize)]
struct WhistleWordTimestamp {
    pub word: String,
    #[serde(default, alias = "start")]
    pub start_ms: f64,
    #[serde(default, alias = "end")]
    pub end_ms: f64,
    #[serde(default, alias = "probability")]
    pub confidence: Option<f32>,
}

#[derive(Debug, Serialize, Deserialize)]
struct WhistleOutput {
    pub text: String,
    #[serde(default)]
    pub language: Option<String>,
    #[serde(default)]
    pub words: Vec<WhistleWordTimestamp>,
}

fn extract_whistle_text(raw: &str) -> String {
    let trimmed = raw.trim();
    if let Ok(parsed) = serde_json::from_str::<WhistleOutput>(trimmed) {
        return parsed.text.trim().to_string();
    }
    if let Ok(val) = serde_json::from_str::<serde_json::Value>(trimmed)
        && let Some(text) = val.get("text").and_then(|v| v.as_str())
    {
        return text.trim().to_string();
    }
    trimmed.to_string()
}

/// Normalizuje kod języka do obsługiwanych przez Whistle (Cactus Compute): pl, en, de, fr, es, it, nl.
/// Cactus wymaga jawnego 2-literowego kodu ISO i nie obsługuje 'auto'.
/// Jeśli podano 'auto', pusty ciąg lub nieobsługiwany język, używa języka z konfiguracji lub domyślnego "pl".
pub fn normalize_whistle_lang(lang: &str, fallback_config_lang: &str) -> &'static str {
    let clean = lang.trim().to_lowercase();
    let candidate = if clean.is_empty() || clean == "auto" {
        let cfg_clean = fallback_config_lang.trim().to_lowercase();
        if cfg_clean.is_empty() || cfg_clean == "auto" {
            "pl"
        } else {
            fallback_config_lang.trim()
        }
    } else {
        clean.as_str()
    };

    let prefix = candidate
        .split(&['-', '_'][..])
        .next()
        .unwrap_or("")
        .trim()
        .to_lowercase();
    match prefix.as_str() {
        "pl" | "pol" | "polish" => "pl",
        "en" | "eng" | "english" => "en",
        "de" | "ger" | "german" => "de",
        "fr" | "fre" | "fra" | "french" => "fr",
        "es" | "spa" | "spanish" => "es",
        "it" | "ita" | "italian" => "it",
        "nl" | "nld" | "dutch" => "nl",
        _ => "pl",
    }
}

pub struct WhistleSttPlugin {
    config: WhistleConfig,
}

impl Default for WhistleSttPlugin {
    fn default() -> Self {
        Self::new()
    }
}

impl WhistleSttPlugin {
    pub fn new() -> Self {
        Self {
            config: WhistleConfig::default(),
        }
    }

    fn find_cactus_dll(&self) -> Option<PathBuf> {
        cactus::find_cactus_dll(
            &self.config.cactus_dll_path,
            &[
                "models/whistle",
                "src-tauri/models/whistle",
                "models/mirage",
                "src-tauri/models/mirage",
                "models",
                "src-tauri/models",
                "plugins/whistle",
                "plugins",
                "bin",
                "../../models/whistle",
                "../../../models/whistle",
                "../../models/mirage",
                "../../../models/mirage",
            ],
        )
    }

    fn find_whistle_weights(&self) -> Option<PathBuf> {
        cactus::find_cactus_weights(
            "CACTUS_WHISTLE_WEIGHTS",
            &self.config.whistle_model_path,
            &["whistle.cact", "whistle.safetensors"],
            &[
                "models/whistle",
                "src-tauri/models/whistle",
                "models",
                "src-tauri/models",
                "plugins/whistle",
                "plugins",
                "../../models/whistle",
                "../../../models/whistle",
            ],
        )
    }
}

fn decode_wav_to_16khz_mono_f32(audio_bytes: &[u8]) -> Result<Vec<f32>, String> {
    let mut reader = hound::WavReader::new(std::io::Cursor::new(audio_bytes))
        .map_err(|e| format!("Nieprawidłowy strumień WAV: {e}"))?;
    let spec = reader.spec();
    let channels = spec.channels.max(1) as usize;
    let src_rate = spec.sample_rate.max(1);

    let interleaved: Vec<f32> = match spec.sample_format {
        hound::SampleFormat::Float => reader
            .samples::<f32>()
            .collect::<Result<Vec<f32>, _>>()
            .map_err(|e| format!("Błąd odczytu próbek WAV (float): {e}"))?,
        hound::SampleFormat::Int => {
            let max_val =
                ((1i64 << (spec.bits_per_sample.saturating_sub(1).min(31))) as f32).max(1.0);
            reader
                .samples::<i32>()
                .map(|s| s.map(|v| (v as f32 / max_val).clamp(-1.0, 1.0)))
                .collect::<Result<Vec<f32>, _>>()
                .map_err(|e| format!("Błąd odczytu próbek WAV (int): {e}"))?
        }
    };

    let mono: Vec<f32> = if channels == 1 {
        interleaved
    } else {
        interleaved
            .chunks(channels)
            .map(|frame| frame.iter().copied().sum::<f32>() / frame.len() as f32)
            .collect()
    };

    if src_rate == 16_000 || mono.is_empty() {
        return Ok(mono);
    }

    let out_len = ((mono.len() as f64) * 16_000.0 / (src_rate as f64))
        .round()
        .max(1.0) as usize;
    let mut resampled = Vec::with_capacity(out_len);
    for i in 0..out_len {
        let src_pos = (i as f64) * (src_rate as f64) / 16_000.0;
        let idx = (src_pos.floor() as usize).min(mono.len() - 1);
        let next = (idx + 1).min(mono.len() - 1);
        let frac = (src_pos - idx as f64) as f32;
        resampled.push(mono[idx] * (1.0 - frac) + mono[next] * frac);
    }
    Ok(resampled)
}

impl SpeechEngine for WhistleSttPlugin {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        init_json_config(&mut self.config, config_json)
    }

    fn transcribe(
        &self,
        audio_bytes: RSlice<'_, u8>,
        _format: RStr<'_>,
        lang: RStr<'_>,
    ) -> RResult<RString, RBoxError> {
        if audio_bytes.is_empty() {
            return RResult::RErr(sdk_io_err(
                std::io::ErrorKind::InvalidInput,
                "Brak danych audio do transkrypcji (pusty bufor)",
            ));
        }

        let samples = match decode_wav_to_16khz_mono_f32(&audio_bytes) {
            Ok(s) => s,
            Err(err) => {
                return RResult::RErr(sdk_io_err(
                    std::io::ErrorKind::InvalidInput,
                    format!("[Whistle STT] {err}"),
                ));
            }
        };
        if samples.is_empty() {
            return ROk(RString::from(""));
        }

        // Przygotowanie języka transkrypcji (Whistle obsługuje: pl, en, de, fr, es, it, nl)
        let target_lang = normalize_whistle_lang(lang.as_str(), &self.config.language);
        let lang_c = CString::new(target_lang).unwrap_or_else(|_| CString::new("pl").unwrap());
        let _keywords = &self.config.keywords;

        // Opcje Whistle w formacie JSON
        let options_json = serde_json::json!({
            "return_timestamps": self.config.return_timestamps,
            "temperature": 0.0
        })
        .to_string();
        let options_c = CString::new(options_json).unwrap_or_else(|_| CString::new("{}").unwrap());

        let spec = CactusLoadSpec {
            dll_path: self.find_cactus_dll(),
            missing_dll_msg: "[Whistle STT] Inicjalizacja silnika lokalnego nie powiodła się: Nie znaleziono biblioteki 'libcactus.dll'. Umieść plik w folderze 'models/whistle/' lub 'plugins/'.",
            weights_path: self.find_whistle_weights(),
            missing_weights_msg: "[Whistle STT] Inicjalizacja silnika lokalnego nie powiodła się: Nie znaleziono wag modelu 'whistle.cact' (16.9 MB). Pobierz wagi z https://huggingface.co/Cactus-Compute/whistle i umieść w folderze 'models/whistle/'.",
            weights_label: "Whistle STT",
            required_mask_bits: 0,
            require_nonzero_mask: true,
            invalid_mask_msg: "[Whistle STT] Inicjalizacja silnika lokalnego nie powiodła się: Załadowane archiwum wag nie jest kompatybilnym modelem ASR Whistle",
            symbol_name: b"cactus_stream_transcribe_process\0",
            symbol_label: "cactus_stream_transcribe_process",
        };

        let text =
            match ENGINE_SLOT.with_loaded(&spec, |engine| {
                // Resetujemy stan strumienia przed każdym zadaniem, aby uniknąć stanu z poprzedniego nagrania.
                if let Ok(reset_fn) =
                    unsafe { engine.cactus.lib.get::<CactusResetFn>(b"cactus_reset\0") }
                {
                    unsafe { reset_fn() };
                }
                let stop_fn: CactusStreamStopFn =
                    unsafe {
                        *engine.cactus.lib.get(b"cactus_stream_transcribe_stop\0").map_err(|e| {
                    (
                        std::io::ErrorKind::NotFound,
                        format!("[Whistle STT] Brak symbolu cactus_stream_transcribe_stop: {e}"),
                    )
                })?
                    };

                let mut collected: Vec<String> = Vec::new();
                // cactus_stream_transcribe_process ma wewnętrzny limit okna (480 000 próbek = 30s).
                for chunk in samples.chunks(400_000) {
                    let proc_out =
                        call_cactus_cstring(65536, &engine.cactus, |out_ptr, out_len| unsafe {
                            (engine.func)(
                                chunk.as_ptr(),
                                chunk.len() as c_int,
                                lang_c.as_ptr(),
                                options_c.as_ptr(),
                                out_ptr,
                                out_len,
                            )
                        })
                        .map_err(|err| {
                            (
                                std::io::ErrorKind::Other,
                                format!("[Whistle STT] Błąd transkrypcji: {err}"),
                            )
                        })?;
                    let proc_text = extract_whistle_text(&proc_out);
                    if !proc_text.is_empty() {
                        collected.push(proc_text);
                    }
                }

                let stop_out =
                    call_cactus_cstring(65536, &engine.cactus, |out_ptr, out_len| unsafe {
                        stop_fn(out_ptr, out_len)
                    })
                    .map_err(|err| {
                        (
                            std::io::ErrorKind::Other,
                            format!("[Whistle STT] Błąd finalizacji strumienia: {err}"),
                        )
                    })?;
                let stop_text = extract_whistle_text(&stop_out);
                if !stop_text.is_empty() {
                    // `stop_text` zawiera pełny zakumulowany tekst lub końcowy segment.
                    return Ok(stop_text);
                }
                Ok(collected.join(" "))
            }) {
                Ok(s) => s,
                Err((kind, msg)) => return RResult::RErr(sdk_io_err(kind, msg)),
            };

        ROk(RString::from(text))
    }
}

export_visiglot_plugin!(name: "whistle_stt", speech: WhistleSttPlugin::new());

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_normalize_whistle_lang() {
        assert_eq!(normalize_whistle_lang("auto", ""), "pl");
        assert_eq!(normalize_whistle_lang("auto", "auto"), "pl");
        assert_eq!(normalize_whistle_lang("auto", "en"), "en");
        assert_eq!(normalize_whistle_lang("auto", "de-DE"), "de");
        assert_eq!(normalize_whistle_lang("pl-PL", ""), "pl");
        assert_eq!(normalize_whistle_lang("en-US", ""), "en");
        assert_eq!(normalize_whistle_lang("de-DE", ""), "de");
        assert_eq!(normalize_whistle_lang("polish", ""), "pl");
        assert_eq!(normalize_whistle_lang("german", ""), "de");
        assert_eq!(normalize_whistle_lang("spanish", ""), "es");
        assert_eq!(normalize_whistle_lang("french", ""), "fr");
        assert_eq!(normalize_whistle_lang("italian", ""), "it");
        assert_eq!(normalize_whistle_lang("dutch", ""), "nl");
        assert_eq!(normalize_whistle_lang("", ""), "pl");
        assert_eq!(normalize_whistle_lang("unsupported", ""), "pl");
    }

    #[test]
    fn test_whistle_plugin_init() {
        let mut plugin = WhistleSttPlugin::new();
        let cfg = r#"{"language":"pl","return_timestamps":true}"#;
        assert!(plugin.init(RStr::from(cfg)).is_ok());
        assert_eq!(plugin.config.language, "pl");
        assert!(plugin.config.return_timestamps);
    }

    #[test]
    fn test_whistle_output_deserialization() {
        let json_data = r#"{
            "text": "Witaj świecie w Visiglot",
            "language": "pl",
            "words": [
                {"word": "Witaj", "start_ms": 0, "end_ms": 320, "confidence": 0.98},
                {"word": "świecie", "start_ms": 330, "end_ms": 710, "confidence": 0.95}
            ]
        }"#;
        let parsed: Result<WhistleOutput, _> = serde_json::from_str(json_data);
        assert!(parsed.is_ok());
        let res = parsed.unwrap();
        assert_eq!(res.text, "Witaj świecie w Visiglot");
        assert_eq!(res.words.len(), 2);

        let cactus_json = r#"{"text":"Dziękuję bardzo.","language":"pl","words":[{"word":"Dziękuję","start":14.96,"end":15.12,"probability":0.934},{"word":"bardzo.","start":15.12,"end":15.20,"probability":0.986}],"ttft_ms":2724.5,"decode_tps":134.1}"#;
        assert_eq!(extract_whistle_text(cactus_json), "Dziękuję bardzo.");
    }

    #[test]
    fn test_whistle_transcribe_if_present() {
        let plugin = WhistleSttPlugin::new();
        if plugin.find_cactus_dll().is_none() || plugin.find_whistle_weights().is_none() {
            eprintln!("Whistle DLL or weights not found, skipping live inference test");
            return;
        }

        for secs in [1usize, 3, 12] {
            let wav = create_wav_pcm16_mono(&vec![0i16; 16000 * secs], 16000);
            let res = plugin.transcribe(
                RSlice::from_slice(&wav),
                RStr::from("wav"),
                RStr::from("pl"),
            );
            assert!(
                res.is_ok(),
                "Whistle stream transcribe failed for {}s WAV: {:?}",
                secs,
                res.err()
            );
        }
    }

    #[test]
    fn test_whistle_find_file_candidates_and_recursive() {
        let base = std::env::temp_dir().join(format!("whistle_find_test_{}", std::process::id()));
        let nested = base.join("a").join("b");
        std::fs::create_dir_all(&nested).unwrap();
        let target = nested.join("LibCactus.dll");
        std::fs::write(&target, b"dll").unwrap();

        assert_eq!(
            cactus::find_file_in_candidates(&target.to_string_lossy(), "LibCactus.dll", &[]),
            Some(target.clone())
        );
        assert_eq!(
            cactus::recursive_find_file(&base, "libcactus.dll", 4).unwrap(),
            Some(target)
        );
        let _ = std::fs::remove_dir_all(&base);
    }
}
