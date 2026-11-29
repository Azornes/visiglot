use crate::audiocpp::process::{
    collect_models_search_dirs, has_local_asr_model_in_dirs, inspect_audiocpp_asr_models_in_dirs,
    inspect_drama3_gguf_models_in_dirs, list_drama3_gguf_models_in_dirs,
    list_whisper_cpp_bin_models_in_dirs, resolve_writable_models_dir, AudioCppAsrEntry,
    AudioCppGgufEntry,
};
use crate::audiocpp::{AudioCppSetupState, AudioCppState};
use crate::config::SettingsManager;
use crate::python_backend::native_inventory::{
    merge_inventory_with_native, native_delete_hf_cache_model, native_model_cache_summary,
    native_model_inventory, native_prune_hf_cache, resolve_hf_hub_cache_root, resolve_hf_repo_id,
};
use crate::python_backend::{
    self, ModelInventoryRequest, ModelLoadRequest, ModelManagementRequest, NativeHfDownloadState,
    PythonBackend, PythonBackendJobStart, PythonBackendJobStatus, PythonBackendManifestItem,
    PythonBackendRuntimeStatus, PythonBackendState, PythonBackendStatus, PythonEnvironmentReport,
    PythonModelBackendInfo, PythonModelCacheSummary, PythonModelCatalogItem,
    PythonModelInventoryItem, PythonModelOperationResult, PythonSetupState, PythonSetupStatus,
};
use crate::runtime_utils::{background_command, command_succeeds};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Arc;
use tauri::{Emitter, State};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AsrStatusResponse {
    pub available: bool,
    pub backend: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AudioCppStatusResponse {
    pub installed: bool,
    pub running: bool,
    pub backend: String,
    pub incompatible_whisper_bin_models: Vec<String>,
    pub drama3_models: Vec<AudioCppGgufEntry>,
    pub asr_models: Vec<AudioCppAsrEntry>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AudioCppDownloadProgress {
    pub file_name: String,
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub status: String,
    pub path: Option<String>,
    pub error: Option<String>,
}

struct ResolvedStoragePaths {
    app_data_dir: PathBuf,
    custom_models: Option<PathBuf>,
    extra_models: Vec<PathBuf>,
    hf_cache_dir: Option<PathBuf>,
}

fn resolve_settings_paths(settings_manager: &SettingsManager) -> ResolvedStoragePaths {
    let app_data_dir = settings_manager.app_data_dir();
    let settings = settings_manager.get();
    let global_models = settings.global_models_dir.trim().to_string();
    let custom_models = (!global_models.is_empty()).then(|| PathBuf::from(global_models));
    let extra_models = settings
        .extra_models_dirs
        .iter()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .collect();
    let hf_raw = settings.huggingface_cache_dir.trim().to_string();
    let hf_cache_dir = (!hf_raw.is_empty()).then(|| PathBuf::from(hf_raw));
    ResolvedStoragePaths {
        app_data_dir,
        custom_models,
        extra_models,
        hf_cache_dir,
    }
}

fn resolve_search_dirs_and_hf(
    settings_manager: &SettingsManager,
) -> (Vec<PathBuf>, Option<PathBuf>) {
    let resolved = resolve_settings_paths(settings_manager);
    let project_root = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    let search_dirs = collect_models_search_dirs(
        Some(&resolved.app_data_dir),
        resolved.custom_models.as_deref(),
        &resolved.extra_models,
        &project_root,
    );
    let hf_hub_root = resolve_hf_hub_cache_root(resolved.hf_cache_dir.as_deref());
    (search_dirs, hf_hub_root)
}

pub(crate) fn sync_python_paths(
    backend: &mut PythonBackend,
    settings_manager: &SettingsManager,
) {
    let resolved = resolve_settings_paths(settings_manager);
    backend.set_paths(Some(resolved.app_data_dir), resolved.custom_models);
    backend.set_storage_paths(resolved.extra_models, resolved.hf_cache_dir);
}

pub(crate) fn sync_audiocpp_paths(
    server: &mut crate::audiocpp::AudioCppServer,
    settings_manager: &SettingsManager,
) {
    let resolved = resolve_settings_paths(settings_manager);
    server.set_paths(Some(resolved.app_data_dir), resolved.custom_models);
    server.set_extra_models_dirs(resolved.extra_models);
}

pub(crate) fn with_python_backend<T>(
    state: &PythonBackendState,
    settings_manager: &SettingsManager,
    operation: impl FnOnce(&mut PythonBackend) -> Result<T, String>,
) -> Result<T, String> {
    let mut backend = state
        .lock()
        .map_err(|_| "Python model backend mutex poisoned".to_string())?;
    sync_python_paths(&mut backend, settings_manager);
    operation(&mut backend)
}

pub(crate) async fn with_python_backend_blocking<T, F>(
    state: PythonBackendState,
    settings_manager: Arc<SettingsManager>,
    operation: F,
) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce(&mut PythonBackend) -> Result<T, String> + Send + 'static,
{
    tokio::task::spawn_blocking(move || with_python_backend(&state, &settings_manager, operation))
        .await
        .map_err(|error| error.to_string())?
}

pub(crate) fn stop_audiocpp_if_running(audiocpp: &AudioCppState) {
    let stopped = audiocpp
        .lock()
        .map(|mut s| s.is_running() && s.stop())
        .unwrap_or(false);
    if stopped {
        log::info!("Stopped audio.cpp server before loading Python GPU model");
    }
}

pub(crate) async fn release_python_gpu_if_running(state: &PythonBackendState) {
    let pb = state.clone();
    let released = tokio::task::spawn_blocking(move || {
        pb.lock()
            .ok()
            .and_then(|mut backend| backend.unload_if_running(None).ok())
            .unwrap_or(0)
    })
    .await
    .unwrap_or(0);
    if released > 0 {
        log::info!("Unloaded {released} Python GPU model(s) before audio.cpp execution");
    }
}

#[tauri::command]
pub(crate) fn list_runtime_model_backends(
    state: State<'_, PythonBackendState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<Vec<PythonModelBackendInfo>, String> {
    with_python_backend(state.inner(), settings_manager.inner(), |backend| {
        backend.list_backends()
    })
}

#[tauri::command]
pub(crate) fn runtime_backend_manifest(
    state: State<'_, PythonBackendState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<Vec<PythonBackendManifestItem>, String> {
    with_python_backend(state.inner(), settings_manager.inner(), |backend| {
        backend.backend_manifest()
    })
}

#[tauri::command]
pub(crate) async fn runtime_model_backend_status(
    state: State<'_, PythonBackendState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<PythonBackendRuntimeStatus, String> {
    with_python_backend_blocking(
        state.inner().clone(),
        settings_manager.inner().clone(),
        |backend| match backend.runtime_status() {
            Ok(status) => Ok(status),
            Err(error) => Ok(backend.unavailable_runtime_status(error)),
        },
    )
    .await
}

#[tauri::command]
pub(crate) fn python_backend_diagnostics(
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<PythonEnvironmentReport, String> {
    let resolved = resolve_settings_paths(settings_manager.inner());
    let models_dir = resolved
        .custom_models
        .unwrap_or_else(|| resolved.app_data_dir.join("models"));
    python_backend::environment_diagnostics_with_storage(
        Some(&resolved.app_data_dir),
        Some(&models_dir),
        &resolved.extra_models,
        resolved.hf_cache_dir.as_deref(),
    )
}

#[tauri::command]
pub(crate) fn start_python_backend_setup(
    state: State<'_, PythonSetupState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<PythonSetupStatus, String> {
    let mut setup = state
        .lock()
        .map_err(|_| "Python setup mutex poisoned".to_string())?;
    setup.set_app_data_dir(settings_manager.app_data_dir());
    setup.start()
}

#[tauri::command]
pub(crate) fn python_backend_setup_status(
    state: State<'_, PythonSetupState>,
) -> Result<PythonSetupStatus, String> {
    state
        .lock()
        .map_err(|_| "Python setup mutex poisoned".to_string())?
        .status()
}

#[tauri::command]
pub(crate) async fn stop_model_backend(
    state: State<'_, PythonBackendState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<bool, String> {
    with_python_backend_blocking(
        state.inner().clone(),
        settings_manager.inner().clone(),
        |backend| backend.stop(),
    )
    .await
}

#[tauri::command]
pub(crate) async fn cancel_model_jobs(
    state: State<'_, PythonBackendState>,
    hf_downloader: State<'_, NativeHfDownloadState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<usize, String> {
    let native_cancelled = hf_downloader.cancel_all();
    let py_cancelled = with_python_backend_blocking(
        state.inner().clone(),
        settings_manager.inner().clone(),
        |backend| backend.cancel_jobs(),
    )
    .await
    .unwrap_or(0);
    Ok(native_cancelled.saturating_add(py_cancelled))
}

#[tauri::command]
pub(crate) async fn restart_model_backend(
    state: State<'_, PythonBackendState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<PythonBackendRuntimeStatus, String> {
    with_python_backend_blocking(
        state.inner().clone(),
        settings_manager.inner().clone(),
        |backend| backend.restart(),
    )
    .await
}

#[tauri::command]
pub(crate) async fn runtime_model_inventory(
    state: State<'_, PythonBackendState>,
    audiocpp_state: State<'_, AudioCppState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
    models: Vec<ModelInventoryRequest>,
) -> Result<Vec<PythonModelInventoryItem>, String> {
    let (search_dirs, hf_hub_root) = resolve_search_dirs_and_hf(settings_manager.inner());
    let audiocpp_installed = audiocpp_state
        .inner()
        .lock()
        .map(|mut s| {
            sync_audiocpp_paths(&mut s, settings_manager.inner());
            s.is_installed()
        })
        .unwrap_or(false);
    let native_items = native_model_inventory(
        &models,
        &search_dirs,
        hf_hub_root.as_deref(),
        audiocpp_installed,
    );

    match with_python_backend_blocking(
        state.inner().clone(),
        settings_manager.inner().clone(),
        move |backend| backend.model_inventory(models),
    )
    .await
    {
        Ok(items) => Ok(merge_inventory_with_native(items, &native_items)),
        Err(err) => {
            log::debug!(
                "Python model inventory unavailable ({err}); returning native Rust HF/local scan"
            );
            Ok(native_items)
        }
    }
}

#[tauri::command]
pub(crate) async fn runtime_model_cache_summary(
    state: State<'_, PythonBackendState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
    models: Vec<ModelInventoryRequest>,
) -> Result<PythonModelCacheSummary, String> {
    let (search_dirs, hf_hub_root) = resolve_search_dirs_and_hf(settings_manager.inner());
    let fallback_models = models.clone();
    match with_python_backend_blocking(
        state.inner().clone(),
        settings_manager.inner().clone(),
        move |backend| backend.model_cache_summary(models),
    )
    .await
    {
        Ok(summary) => Ok(summary),
        Err(err) => {
            log::debug!(
                "Python model cache summary unavailable ({err}); returning native Rust HF scan"
            );
            Ok(native_model_cache_summary(
                &fallback_models,
                &search_dirs,
                hf_hub_root.as_deref(),
            ))
        }
    }
}

#[tauri::command]
pub(crate) async fn prune_runtime_model_cache(
    state: State<'_, PythonBackendState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
    models: Vec<ModelInventoryRequest>,
) -> Result<PythonModelCacheSummary, String> {
    let (search_dirs, hf_hub_root) = resolve_search_dirs_and_hf(settings_manager.inner());
    let fallback_models = models.clone();
    match with_python_backend_blocking(
        state.inner().clone(),
        settings_manager.inner().clone(),
        move |backend| backend.prune_model_cache(models),
    )
    .await
    {
        Ok(summary) => Ok(summary),
        Err(_) => native_prune_hf_cache(&fallback_models, &search_dirs, hf_hub_root.as_deref()),
    }
}

#[tauri::command]
pub(crate) async fn runtime_model_catalog(
    state: State<'_, PythonBackendState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<Vec<PythonModelCatalogItem>, String> {
    with_python_backend_blocking(
        state.inner().clone(),
        settings_manager.inner().clone(),
        |backend| backend.model_catalog(),
    )
    .await
}

#[tauri::command]
pub(crate) async fn start_runtime_model_download(
    state: State<'_, PythonBackendState>,
    hf_downloader: State<'_, NativeHfDownloadState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
    request: ModelManagementRequest,
) -> Result<PythonBackendJobStart, String> {
    if resolve_hf_repo_id(&request.backend, &request.model_path).is_some() {
        let resolved = resolve_settings_paths(settings_manager.inner());
        return hf_downloader.start_download(
            request,
            resolved.app_data_dir,
            resolved.hf_cache_dir,
        );
    }

    with_python_backend_blocking(
        state.inner().clone(),
        settings_manager.inner().clone(),
        move |backend| backend.start_model_download_job(request),
    )
    .await
}

#[tauri::command]
pub(crate) async fn runtime_model_download_status(
    state: State<'_, PythonBackendState>,
    hf_downloader: State<'_, NativeHfDownloadState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
    job_id: String,
) -> Result<PythonBackendJobStatus, String> {
    if job_id.starts_with("rust-hf-") {
        return hf_downloader.job_status(&job_id);
    }

    with_python_backend_blocking(
        state.inner().clone(),
        settings_manager.inner().clone(),
        move |backend| backend.model_download_job_status(&job_id),
    )
    .await
}

#[tauri::command]
pub(crate) async fn cancel_runtime_model_download(
    state: State<'_, PythonBackendState>,
    hf_downloader: State<'_, NativeHfDownloadState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
    job_id: String,
) -> Result<bool, String> {
    if job_id.starts_with("rust-hf-") {
        return hf_downloader.cancel_job(&job_id);
    }

    with_python_backend_blocking(
        state.inner().clone(),
        settings_manager.inner().clone(),
        move |backend| backend.cancel_model_download_job(&job_id),
    )
    .await
}

#[tauri::command]
pub(crate) async fn delete_runtime_model(
    state: State<'_, PythonBackendState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
    request: ModelManagementRequest,
) -> Result<PythonModelOperationResult, String> {
    let (search_dirs, hf_hub_root) = resolve_search_dirs_and_hf(settings_manager.inner());
    let fallback_req = request.clone();
    match with_python_backend_blocking(
        state.inner().clone(),
        settings_manager.inner().clone(),
        move |backend| backend.delete_model(request),
    )
    .await
    {
        Ok(res) => Ok(res),
        Err(_) => native_delete_hf_cache_model(
            &fallback_req.backend,
            &fallback_req.model_path,
            &search_dirs,
            hf_hub_root.as_deref(),
        ),
    }
}

#[tauri::command]
pub(crate) async fn unload_runtime_model(
    state: State<'_, PythonBackendState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
    backend_name: Option<String>,
) -> Result<usize, String> {
    with_python_backend_blocking(
        state.inner().clone(),
        settings_manager.inner().clone(),
        move |backend| backend.unload(backend_name),
    )
    .await
}

#[tauri::command]
pub(crate) async fn load_runtime_model(
    state: State<'_, PythonBackendState>,
    audiocpp_state: State<'_, AudioCppState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
    request: ModelLoadRequest,
) -> Result<PythonBackendStatus, String> {
    if request.use_gpu && request.auto_release_models {
        stop_audiocpp_if_running(audiocpp_state.inner());
    }
    with_python_backend_blocking(
        state.inner().clone(),
        settings_manager.inner().clone(),
        move |backend| backend.load(request),
    )
    .await
}

#[tauri::command]
pub(crate) fn audiocpp_status(
    state: State<'_, AudioCppState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> AudioCppStatusResponse {
    let mut installed = false;
    let mut running = false;
    let mut search_dirs = vec![settings_manager.app_data_dir().join("models")];
    if let Ok(mut server) = state.inner().lock() {
        sync_audiocpp_paths(&mut server, settings_manager.inner());
        installed = server.is_installed();
        running = server.is_running();
        search_dirs = server.effective_search_dirs();
    }
    AudioCppStatusResponse {
        installed,
        running,
        backend: "cuda".to_string(),
        incompatible_whisper_bin_models: list_whisper_cpp_bin_models_in_dirs(&search_dirs),
        drama3_models: inspect_drama3_gguf_models_in_dirs(&search_dirs),
        asr_models: inspect_audiocpp_asr_models_in_dirs(&search_dirs),
    }
}

#[tauri::command]
pub(crate) fn start_audiocpp_setup(
    state: State<'_, AudioCppSetupState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
    backend: Option<String>,
    force: Option<bool>,
) -> Result<PythonSetupStatus, String> {
    let mut setup = state
        .lock()
        .map_err(|_| "audio.cpp setup mutex poisoned".to_string())?;
    setup.set_app_data_dir(settings_manager.app_data_dir());
    setup.start(backend.as_deref(), force.unwrap_or(false))
}

#[tauri::command]
pub(crate) fn audiocpp_setup_status(
    state: State<'_, AudioCppSetupState>,
) -> Result<PythonSetupStatus, String> {
    state
        .lock()
        .map_err(|_| "audio.cpp setup mutex poisoned".to_string())?
        .status()
}

#[tauri::command]
pub(crate) fn stop_audiocpp_server(state: State<'_, AudioCppState>) -> bool {
    state.inner().lock().map(|mut s| s.stop()).unwrap_or(false)
}

#[tauri::command]
pub(crate) fn list_audiocpp_models(
    state: State<'_, AudioCppState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Vec<String> {
    let search_dirs = if let Ok(mut server) = state.inner().lock() {
        sync_audiocpp_paths(&mut server, settings_manager.inner());
        server.effective_search_dirs()
    } else {
        vec![settings_manager.app_data_dir().join("models")]
    };
    list_drama3_gguf_models_in_dirs(&search_dirs)
}

const DEFAULT_DRAMA3_GGUF_REPO: &str = "Jmica/Drama-3-GGUF";
const DEFAULT_DRAMA3_GGUF_FILENAME: &str = "drama-3-backbone-8bit-experts-Q2_K.gguf";

pub(crate) fn validate_drama3_download_filename(name: &str) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty()
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains("..")
        || !trimmed.to_ascii_lowercase().ends_with(".gguf")
    {
        return Err("Drama 3 model file name must be a plain .gguf file name".to_string());
    }
    Ok(trimmed.to_string())
}

#[tauri::command]
pub(crate) async fn download_drama3_gguf(
    app: tauri::AppHandle,
    settings_manager: State<'_, Arc<SettingsManager>>,
    filename: Option<String>,
) -> Result<AudioCppGgufEntry, String> {
    use tokio::io::AsyncWriteExt;

    let file_name = validate_drama3_download_filename(
        filename.as_deref().unwrap_or(DEFAULT_DRAMA3_GGUF_FILENAME),
    )?;
    let resolved = resolve_settings_paths(settings_manager.inner());
    let project_root = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    let writable_models_dir = resolve_writable_models_dir(
        Some(&resolved.app_data_dir),
        resolved.custom_models.as_deref(),
        &project_root,
    );
    let target_dir = writable_models_dir.join("Drama-3-GGUF");
    tokio::fs::create_dir_all(&target_dir)
        .await
        .map_err(|e| format!("Could not create Drama 3 folder: {e}"))?;

    let final_path = target_dir.join(&file_name);
    if final_path.is_file() {
        let size_bytes = tokio::fs::metadata(&final_path)
            .await
            .map(|m| m.len())
            .unwrap_or(0);
        if size_bytes > 0 {
            let entry = AudioCppGgufEntry {
                file_name: file_name.clone(),
                path: final_path.to_string_lossy().to_string(),
                size_bytes,
            };
            let _ = app.emit(
                "audiocpp-download-progress",
                AudioCppDownloadProgress {
                    file_name,
                    downloaded_bytes: size_bytes,
                    total_bytes: Some(size_bytes),
                    status: "completed".to_string(),
                    path: Some(entry.path.clone()),
                    error: None,
                },
            );
            return Ok(entry);
        }
    }

    let url = format!("https://huggingface.co/{DEFAULT_DRAMA3_GGUF_REPO}/resolve/main/{file_name}");
    let part_path = target_dir.join(format!("{file_name}.part"));
    let _ = app.emit(
        "audiocpp-download-progress",
        AudioCppDownloadProgress {
            file_name: file_name.clone(),
            downloaded_bytes: 0,
            total_bytes: None,
            status: "downloading".to_string(),
            path: None,
            error: None,
        },
    );

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(3600))
        .build()
        .map_err(|e| format!("Failed to create HTTP client: {e}"))?;
    let mut response = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Failed to download Drama 3 GGUF from {url}: {e}"))?;
    if !response.status().is_success() {
        let status = response.status();
        let message = format!("Hugging Face returned HTTP {status} for {file_name}");
        let _ = app.emit(
            "audiocpp-download-progress",
            AudioCppDownloadProgress {
                file_name,
                downloaded_bytes: 0,
                total_bytes: None,
                status: "failed".to_string(),
                path: None,
                error: Some(message.clone()),
            },
        );
        return Err(message);
    }

    let total_bytes = response.content_length();
    let mut file = tokio::fs::File::create(&part_path)
        .await
        .map_err(|e| format!("Failed to create temp GGUF file: {e}"))?;
    let mut downloaded: u64 = 0;
    let mut last_emitted_bytes: u64 = 0;

    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|e| format!("Drama 3 GGUF download interrupted: {e}"))?
    {
        file.write_all(&chunk)
            .await
            .map_err(|e| format!("Failed writing Drama 3 GGUF chunk: {e}"))?;
        downloaded += chunk.len() as u64;
        if downloaded.saturating_sub(last_emitted_bytes) >= 2 * 1024 * 1024 {
            last_emitted_bytes = downloaded;
            let _ = app.emit(
                "audiocpp-download-progress",
                AudioCppDownloadProgress {
                    file_name: file_name.clone(),
                    downloaded_bytes: downloaded,
                    total_bytes,
                    status: "downloading".to_string(),
                    path: None,
                    error: None,
                },
            );
        }
    }

    file.flush()
        .await
        .map_err(|e| format!("Failed flushing Drama 3 GGUF file: {e}"))?;
    drop(file);
    tokio::fs::rename(&part_path, &final_path)
        .await
        .map_err(|e| format!("Failed to finalize Drama 3 GGUF file: {e}"))?;

    let entry = AudioCppGgufEntry {
        file_name: file_name.clone(),
        path: final_path.to_string_lossy().to_string(),
        size_bytes: downloaded,
    };
    let _ = app.emit(
        "audiocpp-download-progress",
        AudioCppDownloadProgress {
            file_name,
            downloaded_bytes: downloaded,
            total_bytes: total_bytes.or(Some(downloaded)),
            status: "completed".to_string(),
            path: Some(entry.path.clone()),
            error: None,
        },
    );
    Ok(entry)
}

pub(crate) fn asr_unavailable_backend_label(backend: python_backend::AsrBackend) -> &'static str {
    match backend {
        python_backend::AsrBackend::Whisper => "python whisper backend unavailable",
        python_backend::AsrBackend::Qwen3Asr => "qwen3-asr backend unavailable",
        python_backend::AsrBackend::CrisperWhisper => "crisperwhisper backend unavailable",
    }
}

#[tauri::command]
pub(crate) fn runtime_asr_status(
    state: State<'_, PythonBackendState>,
    audiocpp_state: State<'_, AudioCppState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
    backend: python_backend::AsrBackend,
) -> AsrStatusResponse {
    let (audiocpp_installed, search_dirs) = audiocpp_state
        .inner()
        .lock()
        .map(|mut s| {
            sync_audiocpp_paths(&mut s, settings_manager.inner());
            (s.is_installed(), s.effective_search_dirs())
        })
        .unwrap_or_else(|_| (false, vec![settings_manager.app_data_dir().join("models")]));
    if audiocpp_installed
        && matches!(
            backend,
            python_backend::AsrBackend::Qwen3Asr | python_backend::AsrBackend::CrisperWhisper
        )
        && has_local_asr_model_in_dirs(backend.model_name(), &search_dirs)
    {
        return AsrStatusResponse {
            available: true,
            backend: format!("audio.cpp ({})", backend.model_name()),
        };
    }

    let unavailable = asr_unavailable_backend_label(backend);
    with_python_backend(state.inner(), settings_manager.inner(), |b| b.status(backend))
        .map(|status| AsrStatusResponse {
            available: status.available,
            backend: status.backend,
        })
        .unwrap_or_else(|_| AsrStatusResponse {
            available: false,
            backend: unavailable.to_string(),
        })
}

#[tauri::command]
pub(crate) async fn verify_audio_with_whisper(
    state: State<'_, PythonBackendState>,
    audiocpp_state: State<'_, AudioCppState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
    request: python_backend::WhisperVerifyRequest,
) -> Result<python_backend::WhisperVerifyResult, String> {
    let audiocpp = audiocpp_state.inner().clone();
    let (is_installed, search_dirs) = audiocpp
        .lock()
        .map(|mut s| {
            sync_audiocpp_paths(&mut s, settings_manager.inner());
            (s.is_installed(), s.effective_search_dirs())
        })
        .unwrap_or_else(|_| (false, vec![settings_manager.app_data_dir().join("models")]));

    if is_installed
        && matches!(
            request.asr_backend,
            python_backend::AsrBackend::Qwen3Asr | python_backend::AsrBackend::CrisperWhisper
        )
        && has_local_asr_model_in_dirs(request.asr_backend.model_name(), &search_dirs)
    {
        if request.use_gpu && request.auto_release_models {
            release_python_gpu_if_running(state.inner()).await;
        }
        let req_clone = request.clone();
        let ac_res = tokio::task::spawn_blocking(move || {
            audiocpp
                .lock()
                .map_err(|_| "audio.cpp mutex poisoned".to_string())?
                .verify(req_clone)
        })
        .await;
        match ac_res {
            Ok(Ok(result)) => return Ok(result),
            Ok(Err(err)) => log::warn!("audio.cpp verify failed ({err}), falling back to Python backend"),
            Err(err) => log::warn!("audio.cpp verify task panicked ({err}), falling back to Python backend"),
        }
    }

    if request.use_gpu && request.auto_release_models {
        stop_audiocpp_if_running(audiocpp_state.inner());
    }
    with_python_backend_blocking(
        state.inner().clone(),
        settings_manager.inner().clone(),
        move |backend| backend.verify(request),
    )
    .await
}

pub(crate) fn should_try_audiocpp_for_align_in_dirs(
    audiocpp_installed: bool,
    request: &python_backend::ForcedAlignRequest,
    search_dirs: &[PathBuf],
) -> bool {
    audiocpp_installed
        && request.backend != "crisperwhisper"
        && has_local_asr_model_in_dirs("qwen3-forced-aligner", search_dirs)
}

#[tauri::command]
pub(crate) async fn align_audio(
    state: State<'_, PythonBackendState>,
    audiocpp_state: State<'_, AudioCppState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
    request: python_backend::ForcedAlignRequest,
) -> Result<python_backend::ForcedAlignResult, String> {
    let audiocpp = audiocpp_state.inner().clone();
    let (is_installed, search_dirs) = audiocpp
        .lock()
        .map(|mut s| {
            sync_audiocpp_paths(&mut s, settings_manager.inner());
            (s.is_installed(), s.effective_search_dirs())
        })
        .unwrap_or_else(|_| (false, vec![settings_manager.app_data_dir().join("models")]));

    if should_try_audiocpp_for_align_in_dirs(is_installed, &request, &search_dirs) {
        if request.use_gpu && request.auto_release_models {
            release_python_gpu_if_running(state.inner()).await;
        }
        let req_clone = request.clone();
        let ac_res = tokio::task::spawn_blocking(move || {
            audiocpp
                .lock()
                .map_err(|_| "audio.cpp mutex poisoned".to_string())?
                .align(req_clone)
        })
        .await;
        match ac_res {
            Ok(Ok(result)) => return Ok(result),
            Ok(Err(err)) => log::warn!("audio.cpp align failed ({err}), falling back to Python backend"),
            Err(err) => log::warn!("audio.cpp align task panicked ({err}), falling back to Python backend"),
        }
    }

    if request.use_gpu && request.auto_release_models {
        stop_audiocpp_if_running(audiocpp_state.inner());
    }
    with_python_backend_blocking(
        state.inner().clone(),
        settings_manager.inner().clone(),
        move |backend| backend.align(request),
    )
    .await
}

#[tauri::command]
pub(crate) fn check_ffmpeg() -> bool {
    command_succeeds("ffmpeg", &["-version"]) && command_succeeds("ffprobe", &["-version"])
}

fn query_cuda_gpus() -> Vec<(usize, String)> {
    let output = background_command("nvidia-smi")
        .args(["--query-gpu=index,name", "--format=csv,noheader"])
        .output();

    let Ok(output) = output else {
        return Vec::new();
    };
    if !output.status.success() {
        return Vec::new();
    }

    String::from_utf8_lossy(&output.stdout)
        .lines()
        .filter(|line| !line.trim().is_empty())
        .filter_map(|line| {
            let (index, name) = line.split_once(',')?;
            Some((index.trim().parse::<usize>().ok()?, name.trim().to_string()))
        })
        .collect()
}

fn query_windows_gpus() -> Result<Vec<(String, String)>, String> {
    #[cfg(target_os = "windows")]
    {
        let output = background_command("powershell")
            .args([
                "-NoProfile",
                "-Command",
                "Get-CimInstance Win32_VideoController | Where-Object { $_.PNPDeviceID -like 'PCI*' } | ForEach-Object { \"$($_.Name)`t$($_.AdapterCompatibility)\" }",
            ])
            .output()
            .map_err(|error| format!("Could not query Windows GPUs: {error}"))?;

        if !output.status.success() {
            return Err(format!(
                "Windows GPU query failed: {}",
                String::from_utf8_lossy(&output.stderr).trim()
            ));
        }

        Ok(String::from_utf8_lossy(&output.stdout)
            .lines()
            .filter_map(|line| {
                let (name, adapter) = line.split_once('\t')?;
                let name = name.trim();
                if name.is_empty() {
                    return None;
                }
                Some((name.to_string(), adapter.trim().to_string()))
            })
            .collect())
    }
    #[cfg(not(target_os = "windows"))]
    {
        Ok(Vec::new())
    }
}

#[tauri::command]
pub(crate) fn list_cuda_gpus() -> Result<Vec<python_backend::CudaGpuInfo>, String> {
    let cuda_gpus = query_cuda_gpus();
    let windows_gpus = query_windows_gpus().unwrap_or_default();

    let mut gpus = Vec::new();
    for (name, adapter) in windows_gpus {
        let cuda_index = cuda_gpus
            .iter()
            .find(|(_, cuda_name)| cuda_name.eq_ignore_ascii_case(&name))
            .map(|(index, _)| *index);
        gpus.push(python_backend::CudaGpuInfo {
            selectable: cuda_index.is_some(),
            cuda_index,
            name,
            adapter: Some(adapter),
        });
    }

    for (cuda_index, name) in cuda_gpus {
        if !gpus.iter().any(|gpu| gpu.name.eq_ignore_ascii_case(&name)) {
            gpus.push(python_backend::CudaGpuInfo {
                cuda_index: Some(cuda_index),
                name,
                adapter: Some("NVIDIA".to_string()),
                selectable: true,
            });
        }
    }

    Ok(gpus)
}

#[cfg(test)]
mod tests {
    use super::{should_try_audiocpp_for_align_in_dirs, validate_drama3_download_filename};
    use crate::python_backend::ForcedAlignRequest;

    #[test]
    fn validates_drama3_download_filenames() {
        assert!(validate_drama3_download_filename("drama-3-q2.gguf").is_ok());
        assert!(validate_drama3_download_filename("../evil.gguf").is_err());
        assert!(validate_drama3_download_filename("not-gguf.bin").is_err());
        assert!(validate_drama3_download_filename("").is_err());
    }

    #[test]
    fn align_routing_skips_crisperwhisper_and_when_not_installed() {
        let req = ForcedAlignRequest {
            audio_path: "sample.wav".to_string(),
            text: "hello".to_string(),
            language: Some("English".to_string()),
            backend: "crisperwhisper".to_string(),
            model_path: String::new(),
            use_gpu: true,
            gpu_device: Some(0),
            auto_release_models: true,
        };
        let missing_dir = std::env::temp_dir().join("visiglot_missing_align_models_test");
        assert!(!should_try_audiocpp_for_align_in_dirs(
            true,
            &req,
            std::slice::from_ref(&missing_dir)
        ));

        let qwen_req = ForcedAlignRequest {
            backend: "qwen3-forced-aligner".to_string(),
            ..req
        };
        assert!(!should_try_audiocpp_for_align_in_dirs(
            false,
            &qwen_req,
            std::slice::from_ref(&missing_dir)
        ));
        assert!(should_try_audiocpp_for_align_in_dirs(
            true,
            &qwen_req,
            std::slice::from_ref(&missing_dir)
        ));
    }
}
