use std::io::{BufRead, BufReader, Read, Write};
use std::path::Path;

use serde::{Deserialize, Serialize};

use super::CPU_ONLY_FLAG;
use crate::speech::transcribe_ffi::{
    TranscribeDeviceInfo, TranscribeHandle, list_transcribe_devices,
};

#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "cmd", rename_all = "snake_case")]
pub(super) enum WorkerReq {
    ListDevices {
        dll_path: String,
        force_cpu: bool,
    },
    Load {
        dll_path: String,
        model_path: String,
        force_cpu: bool,
        #[serde(default)]
        device_index: Option<usize>,
    },
    TranscribeBatch {
        n_samples: usize,
        lang: String,
        vocabulary: Vec<String>,
        #[serde(default)]
        prompt: String,
        #[serde(default)]
        translate_to_english: bool,
    },
    StreamBegin {
        lang: String,
        vocabulary: Vec<String>,
        #[serde(default)]
        prompt: String,
    },
    StreamFeed {
        n_samples: usize,
    },
    StreamFinalize,
    StreamReset,
    Ping,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub(super) enum WorkerResp {
    Loaded {
        backend: String,
        supports_streaming: bool,
        supports_long_form: bool,
        supports_vocabulary: bool,
        #[serde(default)]
        supports_context_prompt: bool,
        #[serde(default)]
        supports_language_detect: bool,
        #[serde(default)]
        supports_translate: bool,
        #[serde(default)]
        languages: Vec<String>,
    },
    Transcript {
        text: String,
        detected_language: Option<String>,
    },
    StreamUpdate {
        committed: String,
        tentative: String,
    },
    Devices {
        devices: Vec<TranscribeDeviceInfo>,
    },
    Ok,
    Error {
        message: String,
    },
}

pub(super) fn write_json_line<W: Write, T: Serialize>(w: &mut W, msg: &T) -> Result<(), String> {
    let json = serde_json::to_string(msg).map_err(|e| e.to_string())?;
    w.write_all(json.as_bytes()).map_err(|e| e.to_string())?;
    w.write_all(b"\n").map_err(|e| e.to_string())?;
    w.flush().map_err(|e| e.to_string())
}

pub(super) fn write_pcm<W: Write>(w: &mut W, pcm: &[f32]) -> Result<(), String> {
    let bytes = unsafe {
        std::slice::from_raw_parts(pcm.as_ptr() as *const u8, std::mem::size_of_val(pcm))
    };
    w.write_all(bytes).map_err(|e| e.to_string())?;
    w.flush().map_err(|e| e.to_string())
}

pub(super) fn read_pcm<R: Read>(r: &mut R, n_samples: usize) -> Result<Vec<f32>, String> {
    let mut bytes = vec![0u8; n_samples * 4];
    r.read_exact(&mut bytes).map_err(|e| e.to_string())?;
    let mut pcm = Vec::with_capacity(n_samples);
    for chunk in bytes.as_chunks::<4>().0 {
        pcm.push(f32::from_le_bytes(*chunk));
    }
    Ok(pcm)
}

#[cfg(windows)]
pub(super) fn terminate_pid(pid: u32) {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{OpenProcess, PROCESS_TERMINATE, TerminateProcess};
    if pid == 0 {
        return;
    }
    unsafe {
        if let Ok(handle) = OpenProcess(PROCESS_TERMINATE, false, pid) {
            let _ = TerminateProcess(handle, 1);
            let _ = CloseHandle(handle);
        }
    }
}

#[cfg(not(windows))]
pub(super) fn terminate_pid(pid: u32) {
    if pid == 0 {
        return;
    }
    let _ = std::process::Command::new("kill")
        .args(["-9", &pid.to_string()])
        .output();
}

/// Entrypoint when `Visiglot.exe --transcribe-worker` is spawned.
pub fn run_worker_stdio_loop() -> i32 {
    let cpu_only = std::env::args().any(|a| a == CPU_ONLY_FLAG);
    let stdin = std::io::stdin();
    let stdout = std::io::stdout();
    let mut reader = BufReader::new(stdin.lock());
    let mut writer = stdout.lock();

    let mut handle: Option<TranscribeHandle> = None;
    let mut line = String::new();

    loop {
        line.clear();
        match reader.read_line(&mut line) {
            Ok(0) => break,
            Ok(_) => {}
            Err(_) => break,
        }
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let req: WorkerReq = match serde_json::from_str(trimmed) {
            Ok(r) => r,
            Err(e) => {
                let _ = write_json_line(
                    &mut writer,
                    &WorkerResp::Error {
                        message: format!("Nieprawidłowe żądanie workera: {e}"),
                    },
                );
                continue;
            }
        };

        let resp = match req {
            WorkerReq::Ping => WorkerResp::Ok,
            WorkerReq::ListDevices {
                dll_path,
                force_cpu,
            } => match list_transcribe_devices(Path::new(&dll_path), force_cpu || cpu_only) {
                Ok(devices) => WorkerResp::Devices { devices },
                Err(message) => WorkerResp::Error { message },
            },
            WorkerReq::Load {
                dll_path,
                model_path,
                force_cpu,
                device_index,
            } => {
                handle = None;
                match TranscribeHandle::load_with_device(
                    Path::new(&dll_path),
                    Path::new(&model_path),
                    force_cpu || cpu_only,
                    device_index,
                ) {
                    Ok(h) => {
                        let meta = h.meta.clone();
                        handle = Some(h);
                        WorkerResp::Loaded {
                            backend: meta.backend,
                            supports_streaming: meta.supports_streaming,
                            supports_long_form: meta.supports_long_form,
                            supports_vocabulary: meta.supports_vocabulary,
                            supports_context_prompt: meta.supports_context_prompt,
                            supports_language_detect: meta.supports_language_detect,
                            supports_translate: meta.supports_translate,
                            languages: meta.languages,
                        }
                    }
                    Err(message) => WorkerResp::Error { message },
                }
            }
            WorkerReq::TranscribeBatch {
                n_samples,
                lang,
                vocabulary,
                prompt,
                translate_to_english,
            } => match read_pcm(&mut reader, n_samples) {
                Err(e) => WorkerResp::Error {
                    message: format!("Błąd odczytu PCM: {e}"),
                },
                Ok(pcm) => match handle.as_mut() {
                    Some(h) => {
                        match h.run_batch(&pcm, &lang, &vocabulary, &prompt, translate_to_english) {
                            Ok((text, detected_language)) => WorkerResp::Transcript {
                                text,
                                detected_language,
                            },
                            Err(message) => WorkerResp::Error { message },
                        }
                    }
                    None => WorkerResp::Error {
                        message: "Model ASR nie jest załadowany".to_string(),
                    },
                },
            },
            WorkerReq::StreamBegin {
                lang,
                vocabulary,
                prompt,
            } => match handle.as_mut() {
                Some(h) => match h.stream_begin(&lang, &vocabulary, &prompt) {
                    Ok(()) => WorkerResp::Ok,
                    Err(message) => WorkerResp::Error { message },
                },
                None => WorkerResp::Error {
                    message: "Model ASR nie jest załadowany".to_string(),
                },
            },
            WorkerReq::StreamFeed { n_samples } => match read_pcm(&mut reader, n_samples) {
                Err(e) => WorkerResp::Error {
                    message: format!("Błąd odczytu PCM stream: {e}"),
                },
                Ok(pcm) => match handle.as_mut() {
                    Some(h) => match h.stream_feed(&pcm) {
                        Ok(Some((committed, tentative))) => WorkerResp::StreamUpdate {
                            committed,
                            tentative,
                        },
                        Ok(None) => WorkerResp::Ok,
                        Err(message) => WorkerResp::Error { message },
                    },
                    None => WorkerResp::Error {
                        message: "Model ASR nie jest załadowany".to_string(),
                    },
                },
            },
            WorkerReq::StreamFinalize => match handle.as_mut() {
                Some(h) => match h.stream_finalize() {
                    Ok((text, detected_language)) => WorkerResp::Transcript {
                        text,
                        detected_language,
                    },
                    Err(message) => WorkerResp::Error { message },
                },
                None => WorkerResp::Error {
                    message: "Model ASR nie jest załadowany".to_string(),
                },
            },
            WorkerReq::StreamReset => {
                if let Some(h) = handle.as_mut() {
                    h.stream_reset();
                }
                WorkerResp::Ok
            }
        };

        if write_json_line(&mut writer, &resp).is_err() {
            break;
        }
    }

    0
}
