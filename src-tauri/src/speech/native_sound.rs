//! Native OS audio cue synthesizer and asynchronous player.
//! Avoids WebView `AudioContext` suspension when the main window is hidden or minimized to tray.
//! Uses Windows `winmm.dll` `PlaySoundW` (`SND_MEMORY | SND_ASYNC | SND_NODEFAULT`) via `libloading`,
//! keeping synthesized PCM WAV buffers in `'static` storage so async playback never reads freed memory.

#[cfg(any(windows, test))]
use std::sync::OnceLock;

#[cfg(any(windows, test))]
const SAMPLE_RATE: u32 = 44_100;
const MAX_CUSTOM_WAV_BYTES: u64 = 4 * 1024 * 1024;

#[cfg(any(windows, test))]
#[derive(Debug, Clone, Copy)]
struct ToneSpec {
    freq_start: f32,
    freq_end: f32,
    duration_ms: u32,
    delay_ms: u32,
    amplitude: f32,
    triangle: bool,
}

#[cfg(any(windows, test))]
fn render_tone_sequence_wav(notes: &[ToneSpec]) -> Vec<u8> {
    let total_ms = notes
        .iter()
        .map(|n| n.delay_ms.saturating_add(n.duration_ms))
        .max()
        .unwrap_or(1)
        .saturating_add(12);
    let total_samples = ((SAMPLE_RATE as u64 * total_ms as u64) / 1000) as usize;
    let mut mix = vec![0.0f32; total_samples];

    for note in notes {
        let start_idx = ((SAMPLE_RATE as u64 * note.delay_ms as u64) / 1000) as usize;
        let len_samples = ((SAMPLE_RATE as u64 * note.duration_ms as u64) / 1000).max(1) as usize;
        let attack = (len_samples / 6).clamp(1, (SAMPLE_RATE / 100) as usize);
        let release = (len_samples / 3).clamp(1, (SAMPLE_RATE / 40) as usize);
        let mut phase = 0.0f32;

        for i in 0..len_samples {
            let idx = start_idx + i;
            if idx >= mix.len() {
                break;
            }
            let t = i as f32 / len_samples as f32;
            let freq = note.freq_start + (note.freq_end - note.freq_start) * t;
            phase += 2.0 * std::f32::consts::PI * freq / SAMPLE_RATE as f32;

            let wave = if note.triangle {
                (2.0 / std::f32::consts::PI) * phase.sin().asin()
            } else {
                phase.sin()
            };

            let env_in = (i as f32 / attack as f32).min(1.0);
            let env_out = ((len_samples.saturating_sub(i)) as f32 / release as f32).min(1.0);
            mix[idx] += wave * note.amplitude * env_in * env_out;
        }
    }

    let data_bytes = (mix.len() * 2) as u32;
    let mut wav = Vec::with_capacity(44 + data_bytes as usize);
    wav.extend_from_slice(b"RIFF");
    wav.extend_from_slice(&(36u32 + data_bytes).to_le_bytes());
    wav.extend_from_slice(b"WAVE");
    wav.extend_from_slice(b"fmt ");
    wav.extend_from_slice(&16u32.to_le_bytes());
    wav.extend_from_slice(&1u16.to_le_bytes()); // PCM
    wav.extend_from_slice(&1u16.to_le_bytes()); // mono
    wav.extend_from_slice(&SAMPLE_RATE.to_le_bytes());
    wav.extend_from_slice(&(SAMPLE_RATE * 2).to_le_bytes()); // byte rate
    wav.extend_from_slice(&2u16.to_le_bytes()); // block align
    wav.extend_from_slice(&16u16.to_le_bytes()); // bits per sample
    wav.extend_from_slice(b"data");
    wav.extend_from_slice(&data_bytes.to_le_bytes());

    for s in mix {
        let clamped = s.clamp(-0.98, 0.98);
        let sample = (clamped * i16::MAX as f32) as i16;
        wav.extend_from_slice(&sample.to_le_bytes());
    }
    wav
}

#[cfg(any(windows, test))]
fn cue_notes(kind: &str, theme: &str) -> &'static [ToneSpec] {
    match (kind, theme) {
        ("start", "soft") => &[
            ToneSpec {
                freq_start: 392.0,
                freq_end: 392.0,
                duration_ms: 90,
                delay_ms: 0,
                amplitude: 0.22,
                triangle: false,
            },
            ToneSpec {
                freq_start: 523.25,
                freq_end: 523.25,
                duration_ms: 130,
                delay_ms: 70,
                amplitude: 0.24,
                triangle: false,
            },
        ],
        ("start", "mechanical") => &[
            ToneSpec {
                freq_start: 1400.0,
                freq_end: 700.0,
                duration_ms: 30,
                delay_ms: 0,
                amplitude: 0.28,
                triangle: true,
            },
            ToneSpec {
                freq_start: 980.0,
                freq_end: 1220.0,
                duration_ms: 45,
                delay_ms: 35,
                amplitude: 0.24,
                triangle: true,
            },
        ],
        ("start", _) => &[ToneSpec {
            freq_start: 440.0,
            freq_end: 587.33,
            duration_ms: 95,
            delay_ms: 0,
            amplitude: 0.24,
            triangle: false,
        }],
        ("stop", "soft") => &[
            ToneSpec {
                freq_start: 440.0,
                freq_end: 440.0,
                duration_ms: 80,
                delay_ms: 0,
                amplitude: 0.20,
                triangle: false,
            },
            ToneSpec {
                freq_start: 329.63,
                freq_end: 329.63,
                duration_ms: 120,
                delay_ms: 65,
                amplitude: 0.18,
                triangle: false,
            },
        ],
        ("stop", "mechanical") => &[
            ToneSpec {
                freq_start: 950.0,
                freq_end: 480.0,
                duration_ms: 40,
                delay_ms: 0,
                amplitude: 0.24,
                triangle: true,
            },
            ToneSpec {
                freq_start: 620.0,
                freq_end: 360.0,
                duration_ms: 50,
                delay_ms: 40,
                amplitude: 0.20,
                triangle: true,
            },
        ],
        ("stop", _) => &[ToneSpec {
            freq_start: 523.25,
            freq_end: 392.0,
            duration_ms: 105,
            delay_ms: 0,
            amplitude: 0.22,
            triangle: false,
        }],
        ("success", _) => &[
            ToneSpec {
                freq_start: 523.25,
                freq_end: 523.25,
                duration_ms: 80,
                delay_ms: 0,
                amplitude: 0.20,
                triangle: false,
            },
            ToneSpec {
                freq_start: 659.25,
                freq_end: 659.25,
                duration_ms: 140,
                delay_ms: 70,
                amplitude: 0.22,
                triangle: false,
            },
        ],
        _ => &[ToneSpec {
            freq_start: 280.0,
            freq_end: 190.0,
            duration_ms: 140,
            delay_ms: 0,
            amplitude: 0.24,
            triangle: true,
        }],
    }
}

#[cfg(any(windows, test))]
fn static_cue_wav(kind: &str, theme: &str) -> &'static [u8] {
    let norm_theme = match theme.trim().to_ascii_lowercase().as_str() {
        "soft" => "soft",
        "mechanical" => "mechanical",
        _ => "builtin",
    };
    let norm_kind = match kind.trim().to_ascii_lowercase().as_str() {
        "start" => "start",
        "stop" => "stop",
        "success" => "success",
        _ => "error",
    };

    match (norm_kind, norm_theme) {
        ("start", "builtin") => {
            static BUF: OnceLock<Vec<u8>> = OnceLock::new();
            BUF.get_or_init(|| render_tone_sequence_wav(cue_notes("start", "builtin")))
        }
        ("start", "soft") => {
            static BUF: OnceLock<Vec<u8>> = OnceLock::new();
            BUF.get_or_init(|| render_tone_sequence_wav(cue_notes("start", "soft")))
        }
        ("start", "mechanical") => {
            static BUF: OnceLock<Vec<u8>> = OnceLock::new();
            BUF.get_or_init(|| render_tone_sequence_wav(cue_notes("start", "mechanical")))
        }
        ("stop", "builtin") => {
            static BUF: OnceLock<Vec<u8>> = OnceLock::new();
            BUF.get_or_init(|| render_tone_sequence_wav(cue_notes("stop", "builtin")))
        }
        ("stop", "soft") => {
            static BUF: OnceLock<Vec<u8>> = OnceLock::new();
            BUF.get_or_init(|| render_tone_sequence_wav(cue_notes("stop", "soft")))
        }
        ("stop", "mechanical") => {
            static BUF: OnceLock<Vec<u8>> = OnceLock::new();
            BUF.get_or_init(|| render_tone_sequence_wav(cue_notes("stop", "mechanical")))
        }
        ("success", _) => {
            static BUF: OnceLock<Vec<u8>> = OnceLock::new();
            BUF.get_or_init(|| render_tone_sequence_wav(cue_notes("success", "builtin")))
        }
        _ => {
            static BUF: OnceLock<Vec<u8>> = OnceLock::new();
            BUF.get_or_init(|| render_tone_sequence_wav(cue_notes("error", "builtin")))
        }
    }
}

#[cfg(windows)]
fn play_wav_memory_async(bytes: &'static [u8]) -> bool {
    use std::ffi::c_void;
    const SND_ASYNC: u32 = 0x0001;
    const SND_NODEFAULT: u32 = 0x0002;
    const SND_MEMORY: u32 = 0x0004;

    type PlaySoundWFn = unsafe extern "system" fn(*const u16, *mut c_void, u32) -> i32;

    static WINMM: OnceLock<Option<(libloading::Library, PlaySoundWFn)>> = OnceLock::new();
    let entry = WINMM.get_or_init(|| unsafe {
        let lib = libloading::Library::new("winmm.dll").ok()?;
        let sym: libloading::Symbol<'_, PlaySoundWFn> = lib.get(b"PlaySoundW\0").ok()?;
        let func: PlaySoundWFn = *sym;
        Some((lib, func))
    });

    let Some((_, play_sound)) = entry else {
        return false;
    };
    unsafe {
        play_sound(
            bytes.as_ptr().cast::<u16>(),
            std::ptr::null_mut(),
            SND_MEMORY | SND_ASYNC | SND_NODEFAULT,
        ) != 0
    }
}

#[cfg(windows)]
fn play_custom_wav_file_async(path: &std::path::Path) -> bool {
    use std::ffi::c_void;
    use std::os::windows::ffi::OsStrExt;
    const SND_ASYNC: u32 = 0x0001;
    const SND_NODEFAULT: u32 = 0x0002;
    const SND_FILENAME: u32 = 0x0002_0000;

    if !path.is_file() {
        return false;
    }
    let ext_ok = path
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("wav"));
    if !ext_ok {
        return false;
    }
    let Ok(meta) = std::fs::metadata(path) else {
        return false;
    };
    if meta.len() == 0 || meta.len() > MAX_CUSTOM_WAV_BYTES {
        return false;
    }

    type PlaySoundWFn = unsafe extern "system" fn(*const u16, *mut c_void, u32) -> i32;
    static WINMM_FILE: OnceLock<Option<(libloading::Library, PlaySoundWFn)>> = OnceLock::new();
    let entry = WINMM_FILE.get_or_init(|| unsafe {
        let lib = libloading::Library::new("winmm.dll").ok()?;
        let sym: libloading::Symbol<'_, PlaySoundWFn> = lib.get(b"PlaySoundW\0").ok()?;
        let func: PlaySoundWFn = *sym;
        Some((lib, func))
    });
    let Some((_, play_sound)) = entry else {
        return false;
    };
    let wide: Vec<u16> = path
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    unsafe {
        play_sound(
            wide.as_ptr(),
            std::ptr::null_mut(),
            SND_FILENAME | SND_ASYNC | SND_NODEFAULT,
        ) != 0
    }
}

/// Quantizes playback volume to 5% steps (`0..=100`) so async `PlaySoundW` buffers
/// remain `'static` and bounded in memory.
pub fn quantize_volume_pct(volume: f32) -> u8 {
    let clamped = if volume.is_finite() {
        volume.clamp(0.0, 1.0)
    } else {
        1.0
    };
    ((clamped * 20.0).round() as u8) * 5
}

#[cfg(any(windows, test))]
fn scale_pcm16_wav_volume(base_wav: &[u8], volume_pct: u8) -> Vec<u8> {
    if volume_pct >= 100 || base_wav.len() <= 44 {
        return base_wav.to_vec();
    }
    let scale = volume_pct as f32 / 100.0;
    let mut out = base_wav.to_vec();
    for sample_bytes in out[44..].as_chunks_mut::<2>().0 {
        let sample = i16::from_le_bytes(*sample_bytes);
        let scaled = ((sample as f32) * scale)
            .round()
            .clamp(i16::MIN as f32, i16::MAX as f32) as i16;
        *sample_bytes = scaled.to_le_bytes();
    }
    out
}

#[cfg(any(windows, test))]
fn static_cue_wav_with_volume(kind: &str, theme: &str, volume_pct: u8) -> &'static [u8] {
    let norm_theme = match theme.trim().to_ascii_lowercase().as_str() {
        "soft" => "soft",
        "mechanical" => "mechanical",
        _ => "builtin",
    };
    let norm_kind = match kind.trim().to_ascii_lowercase().as_str() {
        "start" => "start",
        "stop" => "stop",
        "success" => "success",
        _ => "error",
    };
    let base = static_cue_wav(norm_kind, norm_theme);
    if volume_pct >= 100 {
        return base;
    }

    use std::collections::HashMap;
    use std::sync::Mutex;
    type CueKey = (&'static str, &'static str, u8);
    type CueCache = Mutex<HashMap<CueKey, &'static [u8]>>;
    static CACHE: OnceLock<CueCache> = OnceLock::new();
    let map = CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    let mut guard = map.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(buf) = guard.get(&(norm_kind, norm_theme, volume_pct)) {
        return buf;
    }
    let leaked: &'static [u8] =
        Box::leak(scale_pcm16_wav_volume(base, volume_pct).into_boxed_slice());
    guard.insert((norm_kind, norm_theme, volume_pct), leaked);
    leaked
}

/// Plays a native OS sound cue (`"start"`, `"stop"`, `"success"`, `"error"`).
/// Returns `true` when playback was dispatched natively (or muted at volume 0),
/// or `false` on non-Windows platforms or when a custom asset should fall back to Web Audio
/// (including custom WAV files below 100% volume so Web Audio applies exact scaling).
pub fn play_cue(kind: &str, theme: &str, custom_path: Option<&str>, volume: f32) -> bool {
    let pct = quantize_volume_pct(volume);
    if pct == 0 {
        return true;
    }
    #[cfg(windows)]
    {
        if theme.trim().eq_ignore_ascii_case("custom")
            && let Some(raw) = custom_path
        {
            let trimmed = raw.trim();
            if !trimmed.is_empty() {
                if pct < 100 {
                    return false;
                }
                return play_custom_wav_file_async(std::path::Path::new(trimmed));
            }
        }
        let wav = static_cue_wav_with_volume(kind, theme, pct);
        play_wav_memory_async(wav)
    }
    #[cfg(not(windows))]
    {
        let _ = (kind, theme, custom_path, pct, MAX_CUSTOM_WAV_BYTES);
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn volume_quantizes_and_scales_pcm16_wav_cleanly() {
        assert_eq!(quantize_volume_pct(-0.5), 0);
        assert_eq!(quantize_volume_pct(0.0), 0);
        assert_eq!(quantize_volume_pct(0.52), 50);
        assert_eq!(quantize_volume_pct(1.5), 100);
        assert_eq!(quantize_volume_pct(f32::NAN), 100);

        let full = static_cue_wav("start", "builtin");
        let half = scale_pcm16_wav_volume(full, 50);
        assert_eq!(half.len(), full.len());
        assert_eq!(&half[..44], &full[..44]);
        let peak_full = full[44..]
            .as_chunks::<2>()
            .0
            .iter()
            .map(|b| i16::from_le_bytes(*b).unsigned_abs())
            .max()
            .unwrap();
        let peak_half = half[44..]
            .as_chunks::<2>()
            .0
            .iter()
            .map(|b| i16::from_le_bytes(*b).unsigned_abs())
            .max()
            .unwrap();
        assert!(peak_half < peak_full);
        assert!((peak_half as i32 - (peak_full as i32 / 2)).abs() <= 2);
    }

    #[test]
    fn synthesizes_valid_pcm_wav_headers_for_all_cues() {
        for kind in ["start", "stop", "success", "error"] {
            for theme in ["builtin", "soft", "mechanical"] {
                let wav = static_cue_wav(kind, theme);
                assert!(wav.len() > 44);
                assert_eq!(&wav[0..4], b"RIFF");
                assert_eq!(&wav[8..12], b"WAVE");
                assert_eq!(&wav[12..16], b"fmt ");
                assert_eq!(&wav[36..40], b"data");
                let data_len = u32::from_le_bytes(wav[40..44].try_into().unwrap()) as usize;
                assert_eq!(data_len + 44, wav.len());
                assert_eq!(data_len % 2, 0);
            }
        }
    }
}
