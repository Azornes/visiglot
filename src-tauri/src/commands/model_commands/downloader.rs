use super::integrity::resolve_part_path;
use super::types::ModelDownloadProgress;
use crate::download_stream::{
    DownloadAttemptError, ResilientDownloadClients, ResilientDownloadOptions,
    download_url_resilient,
};
use std::path::Path;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

pub(super) struct DownloadMeta<'a> {
    pub(super) app_handle: &'a AppHandle,
    pub(super) engine: &'a str,
    pub(super) model_id: &'a str,
}

pub(super) fn emit_progress(
    meta: &DownloadMeta<'_>,
    file_name: &str,
    downloaded_bytes: u64,
    total_bytes: u64,
    percent: f32,
    status: &str,
    error: Option<String>,
) {
    let _ = meta.app_handle.emit(
        "model-download-progress",
        ModelDownloadProgress {
            engine: meta.engine.to_string(),
            model_id: meta.model_id.to_string(),
            file_name: file_name.to_string(),
            downloaded_bytes,
            total_bytes,
            percent,
            status: status.to_string(),
            error,
        },
    );
}

pub(super) const DEFAULT_BROWSER_USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Safari/537.36";
const MAX_DOWNLOAD_RETRIES: usize = 2;
const DOWNLOAD_RETRY_DELAY_MS: u64 = 500;

pub(super) struct PpOcrAssetUrls {
    pub(super) det_file: &'static str,
    pub(super) rec_file: &'static str,
    pub(super) dict_file: &'static str,
    pub(super) det_urls: [&'static str; 3],
    pub(super) rec_urls: [&'static str; 3],
    pub(super) dict_urls: [&'static str; 3],
}

pub(super) fn ppocrv6_asset_urls(tier: &str) -> PpOcrAssetUrls {
    let assets = ocr_translator_sdk::ppocrv6_asset_names(tier);
    match assets.tier {
        "tiny" => PpOcrAssetUrls {
            det_file: assets.det_candidates[0],
            rec_file: assets.rec_candidates[0],
            dict_file: assets.dict_file,
            det_urls: [
                "https://huggingface.co/breezedeus/cnstd-ppocr-multi_PP-OCRv6_det_tiny/resolve/main/PP-OCRv6_det_tiny.onnx",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/PP-OCRv6/det/PP-OCRv6_det_tiny.onnx",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.9.0/onnx/PP-OCRv6/det/PP-OCRv6_det_tiny.onnx",
            ],
            rec_urls: [
                "https://huggingface.co/breezedeus/cnocr-ppocr-multi_PP-OCRv6_tiny/resolve/main/PP-OCRv6_rec_tiny.onnx",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/PP-OCRv6/rec/PP-OCRv6_rec_tiny.onnx",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.9.0/onnx/PP-OCRv6/rec/PP-OCRv6_rec_tiny.onnx",
            ],
            dict_urls: [
                "https://raw.githubusercontent.com/PaddlePaddle/PaddleOCR/main/ppocr/utils/dict/ppocrv6_tiny_dict.txt",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/paddle/PP-OCRv6/rec/PP-OCRv6_rec_tiny/ppocrv6_tiny_dict.txt",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/master/paddle/PP-OCRv6/rec/PP-OCRv6_rec_tiny/ppocrv6_tiny_dict.txt",
            ],
        },
        "medium" => PpOcrAssetUrls {
            det_file: assets.det_candidates[0],
            rec_file: assets.rec_candidates[0],
            dict_file: assets.dict_file,
            det_urls: [
                "https://huggingface.co/breezedeus/cnstd-ppocr-multi_PP-OCRv6_det_medium/resolve/main/PP-OCRv6_det_medium.onnx",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/PP-OCRv6/det/PP-OCRv6_det_medium.onnx",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.9.0/onnx/PP-OCRv6/det/PP-OCRv6_det_medium.onnx",
            ],
            rec_urls: [
                "https://huggingface.co/breezedeus/cnocr-ppocr-multi_PP-OCRv6_medium/resolve/main/PP-OCRv6_rec_medium.onnx",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/PP-OCRv6/rec/PP-OCRv6_rec_medium.onnx",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.9.0/onnx/PP-OCRv6/rec/PP-OCRv6_rec_medium.onnx",
            ],
            dict_urls: [
                "https://raw.githubusercontent.com/PaddlePaddle/PaddleOCR/main/ppocr/utils/dict/ppocrv6_dict.txt",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/paddle/PP-OCRv6/rec/PP-OCRv6_rec_small/ppocrv6_dict.txt",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/master/paddle/PP-OCRv6/rec/PP-OCRv6_rec_small/ppocrv6_dict.txt",
            ],
        },
        _ => PpOcrAssetUrls {
            det_file: assets.det_candidates[0],
            rec_file: assets.rec_candidates[0],
            dict_file: assets.dict_file,
            det_urls: [
                "https://huggingface.co/breezedeus/cnstd-ppocr-multi_PP-OCRv6_det_small/resolve/main/PP-OCRv6_det_small.onnx",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/PP-OCRv6/det/PP-OCRv6_det_small.onnx",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.9.0/onnx/PP-OCRv6/det/PP-OCRv6_det_small.onnx",
            ],
            rec_urls: [
                "https://huggingface.co/breezedeus/cnocr-ppocr-multi_PP-OCRv6_small/resolve/main/PP-OCRv6_rec_small.onnx",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/PP-OCRv6/rec/PP-OCRv6_rec_small.onnx",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.9.0/onnx/PP-OCRv6/rec/PP-OCRv6_rec_small.onnx",
            ],
            dict_urls: [
                "https://raw.githubusercontent.com/PaddlePaddle/PaddleOCR/main/ppocr/utils/dict/ppocrv6_dict.txt",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/paddle/PP-OCRv6/rec/PP-OCRv6_rec_small/ppocrv6_dict.txt",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/master/paddle/PP-OCRv6/rec/PP-OCRv6_rec_small/ppocrv6_dict.txt",
            ],
        },
    }
}

pub(super) async fn download_with_mirrors_ua(
    clients: &ResilientDownloadClients,
    urls: &[&str],
    target_path: &Path,
    engine: &str,
    model_id: &str,
    app_handle: &AppHandle,
    user_agent: &str,
) -> Result<u64, String> {
    let meta = DownloadMeta {
        app_handle,
        engine,
        model_id,
    };
    let file_name = target_path
        .file_name()
        .map(|f| f.to_string_lossy().to_string())
        .unwrap_or_else(|| "file".to_string());

    let mut errors: Vec<String> = Vec::new();
    let total_attempts_per_url = MAX_DOWNLOAD_RETRIES + 1;

    for (url_idx, url) in urls.iter().enumerate() {
        if url_idx > 0 {
            // Czyścimy częściowy plik z innego źródła lustrzanego, aby nie mieszać bajtów
            let _ = std::fs::remove_file(resolve_part_path(target_path));
        }

        for attempt in 0..total_attempts_per_url {
            let prefer_http1 = attempt == total_attempts_per_url - 1;
            let opts = ResilientDownloadOptions {
                label: url,
                user_agent: Some(user_agent),
                cancel: None,
                max_reconnects: MAX_DOWNLOAD_RETRIES,
                retry_delay: Duration::from_millis(DOWNLOAD_RETRY_DELAY_MS),
                progress_interval: Some(Duration::from_millis(100)),
                verify_sidecar_sha256: true,
                prefer_http1,
            };
            match download_url_resilient(clients, url, target_path, &opts, |evt| {
                let total = evt.total_bytes.unwrap_or(0);
                let (percent, status) = if evt.verifying {
                    (99.5, "verifying")
                } else {
                    let pct = if total > 0 {
                        (evt.downloaded_bytes as f32 / total as f32) * 100.0
                    } else {
                        0.0
                    };
                    (pct, "downloading")
                };
                emit_progress(
                    &meta,
                    &file_name,
                    evt.downloaded_bytes,
                    total,
                    percent,
                    status,
                    None,
                );
            })
            .await
            {
                Ok(bytes) => return Ok(bytes),
                Err(DownloadAttemptError::Cancelled) => {
                    errors.push("Pobieranie anulowane".to_string());
                    break;
                }
                Err(DownloadAttemptError::FatalForUrl { message, .. }) => {
                    log::warn!("Źródło {} niedostępne ({}): {}", file_name, url, message);
                    errors.push(message);
                    break;
                }
                Err(DownloadAttemptError::Retryable {
                    message,
                    retry_after_secs,
                    ..
                }) => {
                    log::warn!(
                        "Próba {}/{} pobierania {} z {} nie powiodła się: {}",
                        attempt + 1,
                        total_attempts_per_url,
                        file_name,
                        url,
                        message
                    );
                    if attempt + 1 < total_attempts_per_url {
                        let wait_ms = retry_after_secs
                            .map(|s| s * 1000)
                            .unwrap_or(DOWNLOAD_RETRY_DELAY_MS * (attempt as u64 + 1));
                        tokio::time::sleep(Duration::from_millis(wait_ms)).await;
                    } else {
                        errors.push(message);
                    }
                }
            }
        }
    }

    let final_err = if errors.is_empty() {
        format!("Nie udało się pobrać pliku {}", file_name)
    } else {
        errors.join(" | ")
    };
    emit_progress(
        &meta,
        &file_name,
        0,
        0,
        0.0,
        "error",
        Some(final_err.clone()),
    );
    Err(final_err)
}

pub(super) async fn download_file_with_progress(
    clients: &ResilientDownloadClients,
    url: &str,
    target_path: &Path,
    engine: &str,
    model_id: &str,
    app_handle: &AppHandle,
) -> Result<u64, String> {
    download_with_mirrors_ua(
        clients,
        &[url],
        target_path,
        engine,
        model_id,
        app_handle,
        DEFAULT_BROWSER_USER_AGENT,
    )
    .await
}

pub(super) struct ArchiveDownloadSpec<'a> {
    pub clients: &'a ResilientDownloadClients,
    pub url: &'a str,
    pub archive_path: &'a Path,
    pub extract_dir: &'a Path,
    pub engine: &'a str,
    pub model_id: &'a str,
    pub progress_label: &'a str,
    pub user_agent: Option<&'a str>,
    pub magic_prefix: Option<(&'a [u8], &'a str)>,
    pub expected_sha256: Option<&'a str>,
}

pub(super) async fn download_and_extract_archive(
    spec: ArchiveDownloadSpec<'_>,
    app_handle: &AppHandle,
) -> Result<(), String> {
    download_with_mirrors_ua(
        spec.clients,
        &[spec.url],
        spec.archive_path,
        spec.engine,
        spec.model_id,
        app_handle,
        spec.user_agent.unwrap_or(DEFAULT_BROWSER_USER_AGENT),
    )
    .await?;

    if let Some((prefix, label)) = spec.magic_prefix
        && let Err(e) = validate_file_magic(spec.archive_path, prefix, label)
    {
        let _ = std::fs::remove_file(spec.archive_path);
        return Err(e);
    }

    let meta = DownloadMeta {
        app_handle,
        engine: spec.engine,
        model_id: spec.model_id,
    };

    if let Some(expected_sha) = spec.expected_sha256 {
        emit_progress(&meta, spec.progress_label, 0, 0, 99.5, "verifying", None);
        if let Err(e) = super::integrity::verify_file_sha256(spec.archive_path, Some(expected_sha))
        {
            let _ = std::fs::remove_file(spec.archive_path);
            return Err(e);
        }
    }

    emit_progress(&meta, spec.progress_label, 0, 0, 100.0, "extracting", None);

    let extract_res = extract_zip_native(spec.archive_path, spec.extract_dir);
    let _ = std::fs::remove_file(spec.archive_path);
    extract_res
}

pub(super) fn promote_nested_files_by_extension(root_dir: &Path, extension: &str) {
    let mut stack = vec![root_dir.to_path_buf()];
    while let Some(cur) = stack.pop() {
        if let Ok(entries) = std::fs::read_dir(&cur) {
            for entry in entries.flatten() {
                let p = entry.path();
                if p.is_dir() {
                    stack.push(p);
                } else if p
                    .extension()
                    .and_then(|e| e.to_str())
                    .is_some_and(|e| e.eq_ignore_ascii_case(extension))
                    && cur != root_dir
                {
                    let dest = root_dir.join(entry.file_name());
                    if !dest.exists() {
                        let _ = std::fs::rename(&p, &dest);
                    }
                }
            }
        }
    }
}

pub(super) async fn download_cactus_dll(
    clients: &ResilientDownloadClients,
    dll_path: &Path,
    engine: &str,
    model_id: &str,
    app_handle: &AppHandle,
) -> Result<(), String> {
    let parent_dir = dll_path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let _ = std::fs::create_dir_all(parent_dir);

    let wheel_url = "https://huggingface.co/Cactus-Compute/cactus/resolve/main/releases/4.1.0/python/cactus_runtime-4.1.0-py3-none-win_amd64.whl";
    let temp_zip = parent_dir.join(".cactus_runtime_tmp.zip");
    let extract_dir = parent_dir.join(".cactus_extract_tmp");

    if extract_dir.exists() {
        let _ = std::fs::remove_dir_all(&extract_dir);
    }
    let _ = std::fs::create_dir_all(&extract_dir);

    if let Err(e) = download_and_extract_archive(
        ArchiveDownloadSpec {
            clients,
            url: wheel_url,
            archive_path: &temp_zip,
            extract_dir: &extract_dir,
            engine,
            model_id,
            progress_label: "libcactus.dll",
            user_agent: None,
            magic_prefix: None,
            expected_sha256: None,
        },
        app_handle,
    )
    .await
    {
        let _ = std::fs::remove_dir_all(&extract_dir);
        return Err(format!(
            "Nie udało się rozpakować runtime Cactus (libcactus.dll): {}",
            e
        ));
    }

    let extracted_dll = extract_dir.join("cactus").join("libcactus.dll");
    if !extracted_dll.is_file() {
        let _ = std::fs::remove_dir_all(&extract_dir);
        return Err("W pobranym archiwum Cactus nie odnaleziono pliku libcactus.dll".to_string());
    }

    if dll_path.exists() {
        let _ = std::fs::remove_file(dll_path);
    }
    std::fs::copy(&extracted_dll, dll_path)
        .map_err(|e| format!("Błąd zapisu {}: {}", dll_path.display(), e))?;
    let _ = std::fs::remove_dir_all(&extract_dir);

    Ok(())
}

fn extract_zip_native(zip_path: &Path, destination_dir: &Path) -> Result<(), String> {
    // 1. Try Windows built-in tar.exe (fastest, standard on Win10/11)
    let tar_status = std::process::Command::new("tar.exe")
        .args([
            "-xf",
            zip_path.to_str().unwrap(),
            "-C",
            destination_dir.to_str().unwrap(),
        ])
        .output();

    if let Ok(ref out) = tar_status
        && out.status.success()
    {
        return Ok(());
    }

    // 2. Fallback to PowerShell Expand-Archive on Windows, or unzip on Unix
    #[cfg(windows)]
    {
        let _ = tar_status;
        let ps_cmd = format!(
            "Expand-Archive -Path '{}' -DestinationPath '{}' -Force",
            zip_path.display(),
            destination_dir.display()
        );

        let ps_status = std::process::Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", &ps_cmd])
            .output()
            .map_err(|e| format!("Błąd uruchamiania PowerShell do rozpakowania: {}", e))?;

        if ps_status.status.success() {
            Ok(())
        } else {
            Err(format!(
                "Błąd rozpakowywania archiwum: {}",
                String::from_utf8_lossy(&ps_status.stderr)
            ))
        }
    }
    #[cfg(not(windows))]
    {
        let tar_err = match &tar_status {
            Ok(out) => String::from_utf8_lossy(&out.stderr).trim().to_string(),
            Err(e) => e.to_string(),
        };
        let unzip_status = std::process::Command::new("unzip")
            .args([
                "-o",
                "-q",
                zip_path.to_str().unwrap_or_default(),
                "-d",
                destination_dir.to_str().unwrap_or_default(),
            ])
            .output();
        if let Ok(out) = unzip_status
            && out.status.success()
        {
            return Ok(());
        }
        Err(format!("Błąd rozpakowywania archiwum (tar: {tar_err})"))
    }
}

pub(super) fn validate_file_magic(
    path: &Path,
    expected_prefix: &[u8],
    err_label: &str,
) -> Result<(), String> {
    use std::io::Read;
    let mut file = std::fs::File::open(path).map_err(|e| {
        format!(
            "Nie można odczytać pobranego pliku {}: {}",
            path.display(),
            e
        )
    })?;
    let mut buf = vec![0u8; expected_prefix.len()];
    let n = file
        .read(&mut buf)
        .map_err(|e| format!("Błąd walidacji pliku {}: {}", path.display(), e))?;
    if n < expected_prefix.len() || &buf[..] != expected_prefix {
        return Err(format!(
            "Pobrany plik nie jest prawidłowym {} (serwer mógł zwrócić stronę HTML zamiast pliku binarnego).",
            err_label
        ));
    }
    Ok(())
}

#[cfg(windows)]
pub(super) async fn run_installer_elevated_and_wait(
    exe_path: &Path,
    params: &str,
) -> Result<u32, String> {
    let exe = exe_path.to_path_buf();
    let params = params.to_string();

    tokio::task::spawn_blocking(move || {
        use windows::core::{HRESULT, HSTRING, PCWSTR};
        use windows::Win32::Foundation::{
            CloseHandle, ERROR_CANCELLED, ERROR_ELEVATION_REQUIRED, WAIT_FAILED,
        };
        use windows::Win32::System::Threading::{GetExitCodeProcess, INFINITE, WaitForSingleObject};
        use windows::Win32::UI::Shell::{
            SEE_MASK_NOASYNC, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW, ShellExecuteExW,
        };
        use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

        fn try_exec(verb: &str, exe: &Path, params: &str) -> Result<u32, windows::core::Error> {
            let h_verb = HSTRING::from(verb);
            let h_file = HSTRING::from(exe.as_os_str());
            let h_params = HSTRING::from(params);

            let mut sei = SHELLEXECUTEINFOW {
                cbSize: std::mem::size_of::<SHELLEXECUTEINFOW>() as u32,
                fMask: SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC,
                lpVerb: PCWSTR(h_verb.as_ptr()),
                lpFile: PCWSTR(h_file.as_ptr()),
                lpParameters: PCWSTR(h_params.as_ptr()),
                nShow: SW_SHOWNORMAL.0,
                ..Default::default()
            };

            unsafe { ShellExecuteExW(&mut sei)? };

            let mut exit_code: u32 = 0;
            if !sei.hProcess.is_invalid() {
                let wait_res = unsafe { WaitForSingleObject(sei.hProcess, INFINITE) };
                if wait_res != WAIT_FAILED {
                    let _ = unsafe { GetExitCodeProcess(sei.hProcess, &mut exit_code) };
                }
                let _ = unsafe { CloseHandle(sei.hProcess) };
            }
            Ok(exit_code)
        }

        match try_exec("open", &exe, &params) {
            Ok(code) => Ok(code),
            Err(err)
                if err.code() == ERROR_ELEVATION_REQUIRED.to_hresult()
                    || err.code() == HRESULT::from_components(1, 7, 5) =>
            {
                try_exec("runas", &exe, &params).map_err(|e| {
                    if e.code() == ERROR_CANCELLED.to_hresult() {
                        format!(
                            "Instalacja została anulowana przez użytkownika (UAC). Pobrany instalator znajduje się w: {}",
                            exe.display()
                        )
                    } else {
                        format!("Nie udało się uruchomić instalatora z uprawnieniami administratora: {}", e)
                    }
                })
            }
            Err(err) if err.code() == ERROR_CANCELLED.to_hresult() => Err(format!(
                "Instalacja została anulowana przez użytkownika (UAC). Pobrany instalator znajduje się w: {}",
                exe.display()
            )),
            Err(err) => Err(format!("Nie udało się uruchomić instalatora {}: {}", exe.display(), err)),
        }
    })
    .await
    .map_err(|e| format!("Błąd zadania instalatora: {}", e))?
}

#[cfg(not(windows))]
pub(super) async fn run_installer_elevated_and_wait(
    _exe_path: &Path,
    _params: &str,
) -> Result<u32, String> {
    Err(
        "Automatyczna instalacja instalatora .exe jest obsługiwana tylko w systemie Windows."
            .to_string(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_promote_nested_files_by_extension_moves_only_matching_dlls() {
        let dir = tempfile::tempdir().unwrap();
        let sub = dir.path().join("lib").join("x64");
        std::fs::create_dir_all(&sub).unwrap();
        std::fs::write(sub.join("transcribe.dll"), b"dll").unwrap();
        std::fs::write(sub.join("readme.txt"), b"txt").unwrap();
        std::fs::write(dir.path().join("existing.dll"), b"keep").unwrap();
        std::fs::write(sub.join("existing.dll"), b"stale").unwrap();

        promote_nested_files_by_extension(dir.path(), "dll");

        assert!(dir.path().join("transcribe.dll").is_file());
        assert!(!dir.path().join("readme.txt").exists());
        assert_eq!(
            std::fs::read(dir.path().join("existing.dll")).unwrap(),
            b"keep"
        );
    }
}
