use crate::audiocpp::process::{
    AudioCppAsrEntry, AudioCppGgufEntry, collect_models_search_dirs,
    has_local_asr_model_in_dirs_with_hf, inspect_audiocpp_asr_models_in_dirs_with_hf,
    inspect_drama3_gguf_models_in_dirs, list_drama3_gguf_models_in_dirs,
    list_whisper_cpp_bin_models_in_dirs, resolve_writable_models_dir,
};
use crate::audiocpp::{AudioCppSetupState, AudioCppState};
use crate::commands::model_commands::types::resolve_engine_models_dir;
use crate::config::SettingsManager;
use crate::runtime_models::native_inventory::{
    native_delete_hf_cache_model_with_options, native_model_cache_summary, native_model_catalog,
    native_model_inventory, native_prune_hf_cache, native_runtime_status,
    resolve_gguf_download_spec_with_quant, resolve_hf_hub_cache_root, resolve_hf_repo_id,
};
use crate::runtime_models::{
    self, MigrationPlanParams, ModelInventoryRequest, ModelLoadRequest, ModelManagementRequest,
    ModelMigrationResult, ModelStorageOverview, NativeHfDownloadState, PythonBackendJobStart,
    PythonBackendJobStatus, PythonBackendRuntimeStatus, PythonBackendStatus,
    PythonCudaMemoryStatus, PythonModelCacheSummary, PythonModelCatalogItem,
    PythonModelInventoryItem, PythonModelOperationResult, PythonSetupStatus,
    build_storage_overview, delete_duplicate_copy_checked, execute_model_migration,
    is_path_within_allowed_roots,
};
use crate::runtime_utils::{background_command, command_succeeds};
use crate::speech::{
    SpeechManager, transcribe_ffi::find_runtime_dll, transcribe_worker::get_transcribe_supervisor,
};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::{Emitter, State};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AudioCppStatusResponse {
    pub installed: bool,
    pub running: bool,
    pub backend: String,
    pub incompatible_whisper_bin_models: Vec<String>,
    pub drama3_models: Vec<AudioCppGgufEntry>,
    pub asr_models: Vec<AudioCppAsrEntry>,
    pub loaded_models: Vec<String>,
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

fn collect_asr_search_dirs_with_paths(
    resolved: &ResolvedStoragePaths,
    settings_manager: &SettingsManager,
    prefer_transcribe_subdirs: bool,
) -> Vec<PathBuf> {
    let project_root = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    let base_dirs = collect_models_search_dirs(
        Some(&resolved.app_data_dir),
        resolved.custom_models.as_deref(),
        &resolved.extra_models,
        &project_root,
    );
    let transcribe_dir = resolve_engine_models_dir("transcribe", settings_manager);
    let custom_asr = settings_manager.get().speech.local_asr_models_dir;
    let push_unique = |dirs: &mut Vec<PathBuf>, candidate: PathBuf| {
        if !candidate.as_os_str().is_empty() && !dirs.contains(&candidate) {
            dirs.push(candidate);
        }
    };

    if !prefer_transcribe_subdirs {
        let mut search_dirs = base_dirs;
        push_unique(&mut search_dirs, transcribe_dir);
        if !custom_asr.trim().is_empty() {
            push_unique(&mut search_dirs, PathBuf::from(custom_asr.trim()));
        }
        return search_dirs;
    }

    let mut search_dirs = Vec::new();
    push_unique(&mut search_dirs, transcribe_dir);
    if !custom_asr.trim().is_empty() {
        push_unique(&mut search_dirs, PathBuf::from(custom_asr.trim()));
    }
    push_unique(&mut search_dirs, PathBuf::from("models/transcribe"));
    if let Some(local_data) = dirs::data_local_dir() {
        push_unique(
            &mut search_dirs,
            local_data
                .join("visiglot")
                .join("models")
                .join("transcribe"),
        );
    }
    for base in base_dirs {
        let nested_transcribe = base.join("transcribe");
        if nested_transcribe.is_dir() {
            push_unique(&mut search_dirs, nested_transcribe);
        }
        push_unique(&mut search_dirs, base);
    }
    search_dirs
}

pub(crate) fn collect_transcribe_model_search_dirs(
    settings_manager: &SettingsManager,
) -> Vec<PathBuf> {
    let resolved = resolve_settings_paths(settings_manager);
    collect_asr_search_dirs_with_paths(&resolved, settings_manager, true)
}

fn resolve_search_dirs_and_hf(
    settings_manager: &SettingsManager,
) -> (Vec<PathBuf>, Option<PathBuf>) {
    let resolved = resolve_settings_paths(settings_manager);
    let search_dirs = collect_asr_search_dirs_with_paths(&resolved, settings_manager, false);
    let hf_hub_root = resolve_hf_hub_cache_root(resolved.hf_cache_dir.as_deref());
    (search_dirs, hf_hub_root)
}

pub(crate) fn sync_audiocpp_paths(
    server: &mut crate::audiocpp::AudioCppServer,
    settings_manager: &SettingsManager,
) {
    let resolved = resolve_settings_paths(settings_manager);
    server.set_paths(Some(resolved.app_data_dir), resolved.custom_models);
    server.set_extra_models_dirs(resolved.extra_models);
    server.set_hf_cache_dir(resolved.hf_cache_dir);
    let tts_cfg = settings_manager.get().tts;
    server.set_server_limits(
        tts_cfg.audiocpp_max_loaded_models,
        tts_cfg.audiocpp_idle_unload_sec,
    );
}

pub(crate) struct AudioCppRuntimeEnv {
    pub is_installed: bool,
    pub is_running: bool,
    pub search_dirs: Vec<PathBuf>,
    pub hf_hub_root: Option<PathBuf>,
}

pub(crate) fn resolve_audiocpp_runtime_env(
    audiocpp: &AudioCppState,
    settings_manager: &SettingsManager,
) -> AudioCppRuntimeEnv {
    audiocpp
        .lock()
        .map(|mut s| {
            sync_audiocpp_paths(&mut s, settings_manager);
            AudioCppRuntimeEnv {
                is_installed: s.is_installed(),
                is_running: s.is_running(),
                search_dirs: s.effective_search_dirs(),
                hf_hub_root: s.effective_hf_hub_root(),
            }
        })
        .unwrap_or_else(|_| AudioCppRuntimeEnv {
            is_installed: false,
            is_running: false,
            search_dirs: vec![settings_manager.app_data_dir().join("models")],
            hf_hub_root: resolve_hf_hub_cache_root(None),
        })
}

pub(crate) fn stop_audiocpp_if_running(audiocpp: &AudioCppState) {
    let stopped = audiocpp
        .lock()
        .map(|mut s| s.is_running() && s.stop())
        .unwrap_or(false);
    if stopped {
        log::info!("Stopped audio.cpp server before loading transcribe.cpp GPU model");
    }
}

fn runtime_capabilities(
    audiocpp_state: &AudioCppState,
    settings_manager: &SettingsManager,
) -> (bool, bool, bool, bool) {
    let (audiocpp_installed, audiocpp_running) = audiocpp_state
        .lock()
        .map(|mut s| {
            sync_audiocpp_paths(&mut s, settings_manager);
            (s.is_installed(), s.is_running())
        })
        .unwrap_or((false, false));
    let transcribe_installed = find_runtime_dll(
        SpeechManager::resolve_transcribe_runtime_dir(settings_manager).as_deref(),
    )
    .is_some();
    let cuda_available = !query_cuda_gpus().is_empty();
    (
        audiocpp_installed,
        audiocpp_running,
        transcribe_installed,
        cuda_available,
    )
}

#[tauri::command]
pub(crate) async fn runtime_model_backend_status(
    audiocpp_state: State<'_, AudioCppState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<PythonBackendRuntimeStatus, String> {
    let (audiocpp_installed, audiocpp_running, transcribe_installed, cuda_available) =
        runtime_capabilities(audiocpp_state.inner(), settings_manager.inner());
    let cuda_memory = if cuda_available {
        query_cuda_memory_status()
    } else {
        None
    };
    let supervisor = get_transcribe_supervisor();
    Ok(native_runtime_status(
        audiocpp_installed,
        audiocpp_running,
        transcribe_installed,
        supervisor.loaded_worker_summary(),
        supervisor.active_worker_pid(),
        cuda_available,
        cuda_memory,
    ))
}

#[tauri::command]
pub(crate) async fn stop_model_backend(
    audiocpp_state: State<'_, AudioCppState>,
) -> Result<bool, String> {
    get_transcribe_supervisor().unload();
    let _ = audiocpp_state.inner().lock().map(|mut s| s.stop());
    Ok(true)
}

#[tauri::command]
pub(crate) async fn restart_model_backend(
    audiocpp_state: State<'_, AudioCppState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<PythonBackendRuntimeStatus, String> {
    get_transcribe_supervisor().unload();
    let _ = audiocpp_state.inner().lock().map(|mut s| s.stop());
    runtime_model_backend_status(audiocpp_state, settings_manager).await
}

#[tauri::command]
pub(crate) async fn runtime_model_inventory(
    audiocpp_state: State<'_, AudioCppState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
    models: Vec<ModelInventoryRequest>,
) -> Result<Vec<PythonModelInventoryItem>, String> {
    let (search_dirs, hf_hub_root) = resolve_search_dirs_and_hf(settings_manager.inner());
    let (audiocpp_installed, _, transcribe_installed, cuda_available) =
        runtime_capabilities(audiocpp_state.inner(), settings_manager.inner());
    let loaded_model = get_transcribe_supervisor()
        .loaded_worker_summary()
        .map(|(path, _, _)| path);
    Ok(native_model_inventory(
        &models,
        &search_dirs,
        hf_hub_root.as_deref(),
        audiocpp_installed,
        transcribe_installed,
        cuda_available,
        loaded_model.as_deref(),
    ))
}

#[tauri::command]
pub(crate) async fn runtime_model_cache_summary(
    settings_manager: State<'_, Arc<SettingsManager>>,
    models: Vec<ModelInventoryRequest>,
) -> Result<PythonModelCacheSummary, String> {
    let (search_dirs, hf_hub_root) = resolve_search_dirs_and_hf(settings_manager.inner());
    Ok(native_model_cache_summary(
        &models,
        &search_dirs,
        hf_hub_root.as_deref(),
    ))
}

#[tauri::command]
pub(crate) async fn prune_runtime_model_cache(
    settings_manager: State<'_, Arc<SettingsManager>>,
    models: Vec<ModelInventoryRequest>,
) -> Result<PythonModelCacheSummary, String> {
    let (search_dirs, hf_hub_root) = resolve_search_dirs_and_hf(settings_manager.inner());
    native_prune_hf_cache(&models, &search_dirs, hf_hub_root.as_deref())
}

fn resolve_effective_storage_roots(
    settings_manager: &SettingsManager,
) -> (PathBuf, bool, PathBuf, bool, Vec<PathBuf>, Vec<PathBuf>) {
    let resolved = resolve_settings_paths(settings_manager);
    let using_default_models = resolved.custom_models.is_none();
    let active_models_dir = resolved
        .custom_models
        .clone()
        .unwrap_or_else(|| resolved.app_data_dir.join("models"));
    let using_default_hf = resolved.hf_cache_dir.is_none();
    let active_hf_cache_dir = crate::runtime_models::native_inventory::default_writable_hf_hub_cache_root(
        resolved.hf_cache_dir.as_deref(),
        &resolved.app_data_dir,
    );
    let (search_dirs, _) = resolve_search_dirs_and_hf(settings_manager);
    (
        active_models_dir,
        using_default_models,
        active_hf_cache_dir,
        using_default_hf,
        resolved.extra_models,
        search_dirs,
    )
}

#[tauri::command]
pub(crate) async fn runtime_storage_overview(
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<ModelStorageOverview, String> {
    let (active_models_dir, using_default_models, active_hf_dir, using_default_hf, extra, search_dirs) =
        resolve_effective_storage_roots(settings_manager.inner());
    tokio::task::spawn_blocking(move || {
        build_storage_overview(
            &active_models_dir,
            using_default_models,
            &active_hf_dir,
            using_default_hf,
            &extra,
            &search_dirs,
        )
    })
    .await
    .map_err(|e| format!("Storage overview task failed: {e}"))
}

#[tauri::command]
pub(crate) async fn reveal_model_location(
    settings_manager: State<'_, Arc<SettingsManager>>,
    path: String,
) -> Result<bool, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("Model path is empty.".to_string());
    }
    let (active_models_dir, _, active_hf_dir, _, extra, search_dirs) =
        resolve_effective_storage_roots(settings_manager.inner());
    let mut allowed = vec![active_models_dir, active_hf_dir];
    allowed.extend(extra);
    allowed.extend(search_dirs);

    let candidate = PathBuf::from(trimmed);
    let target = if candidate.is_file() {
        candidate.parent().map(Path::to_path_buf).unwrap_or(candidate)
    } else {
        candidate
    };
    if !is_path_within_allowed_roots(&target, &allowed) {
        return Err("Refusing to open path outside Visiglot model directories.".to_string());
    }
    crate::commands::reveal_path_in_explorer(&target)?;
    Ok(true)
}

#[tauri::command]
pub(crate) async fn delete_duplicate_model_copy(
    settings_manager: State<'_, Arc<SettingsManager>>,
    path: String,
) -> Result<u64, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("Duplicate path is empty.".to_string());
    }
    let (active_models_dir, _, active_hf_dir, _, extra, search_dirs) =
        resolve_effective_storage_roots(settings_manager.inner());
    let mut allowed = vec![active_models_dir, active_hf_dir];
    allowed.extend(extra);
    allowed.extend(search_dirs);
    let target = PathBuf::from(trimmed);
    tokio::task::spawn_blocking(move || delete_duplicate_copy_checked(&target, &allowed))
        .await
        .map_err(|e| format!("Delete duplicate task failed: {e}"))?
}

#[tauri::command]
pub(crate) async fn migrate_model_storage(
    app: tauri::AppHandle,
    settings_manager: State<'_, Arc<SettingsManager>>,
    target_root: String,
    move_gguf: bool,
    move_hf: bool,
    remove_source: bool,
) -> Result<ModelMigrationResult, String> {
    let (source_models_dir, _, source_hf_cache_dir, using_default_hf, _, _) =
        resolve_effective_storage_roots(settings_manager.inner());
    let params = MigrationPlanParams {
        source_models_dir,
        source_hf_cache_dir,
        using_default_hf_cache_dir: using_default_hf,
        target_root: PathBuf::from(target_root.trim()),
        move_gguf,
        move_hf,
        remove_source,
    };
    let app_for_task = app.clone();
    let result = tokio::task::spawn_blocking(move || {
        execute_model_migration(&params, Some(&app_for_task))
    })
    .await
    .map_err(|e| format!("Model migration task failed: {e}"))??;

    // Persist new locations immediately after verified copy succeeds.
    let mut cfg = settings_manager.get();
    if let Some(ref new_models) = result.new_models_dir {
        cfg.global_models_dir = new_models.clone();
    }
    if let Some(ref new_hf) = result.new_hf_cache_dir {
        cfg.huggingface_cache_dir = new_hf.clone();
    }
    settings_manager.save(cfg)?;
    Ok(result)
}

#[tauri::command]
pub(crate) async fn runtime_model_catalog(
    audiocpp_state: State<'_, AudioCppState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<Vec<PythonModelCatalogItem>, String> {
    let (audiocpp_installed, _, transcribe_installed, cuda_available) =
        runtime_capabilities(audiocpp_state.inner(), settings_manager.inner());
    Ok(native_model_catalog(
        audiocpp_installed,
        transcribe_installed,
        cuda_available,
    ))
}

fn is_transcribe_cpp_backend_name(backend: &str) -> bool {
    let norm = backend.trim().to_ascii_lowercase();
    matches!(
        norm.as_str(),
        "whisper"
            | "cohere-transcribe"
            | "parakeet"
            | "canary"
            | "nemotron-asr"
            | "voxtral"
            | "sensevoice"
            | "gigaam"
            | "granite-speech"
            | "moonshine"
            | "funasr-nano"
            | "medasr"
            | "diarize"
            | "turn-detection"
            | "transcribe_cpp"
    )
}

#[tauri::command]
pub(crate) async fn install_transcribe_runtime(
    app_handle: tauri::AppHandle,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<bool, String> {
    let models_dir = resolve_engine_models_dir("transcribe", settings_manager.inner());
    let client = crate::download_stream::ResilientDownloadClients::browser()?;
    crate::commands::model_commands::download::ensure_transcribe_runtime_assets(
        &client,
        &models_dir,
        "transcribe",
        "__runtime__",
        &app_handle,
    )
    .await?;
    Ok(find_runtime_dll(Some(&models_dir)).is_some())
}

fn is_hf_offline_env_set() -> bool {
    std::env::var("HF_HUB_OFFLINE").ok().is_some_and(|v| {
        matches!(
            v.trim().to_ascii_lowercase().as_str(),
            "1" | "true" | "yes" | "on"
        )
    })
}

pub(crate) fn is_offline_mode_active(settings_manager: &SettingsManager) -> bool {
    settings_manager.get().ui.offline_mode || is_hf_offline_env_set()
}

#[tauri::command]
pub(crate) async fn start_runtime_model_download(
    app_handle: tauri::AppHandle,
    hf_downloader: State<'_, NativeHfDownloadState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
    request: ModelManagementRequest,
) -> Result<PythonBackendJobStart, String> {
    if is_offline_mode_active(settings_manager.inner()) {
        return Err(
            "Offline mode is enabled (Settings -> General or HF_HUB_OFFLINE=1). Disable Offline Mode to download models."
                .to_string(),
        );
    }
    let force_hf = request
        .format
        .as_deref()
        .is_some_and(|f| f.trim().eq_ignore_ascii_case("hf"));
    if force_hf {
        if resolve_hf_repo_id(&request.backend, &request.model_path).is_some() {
            let resolved = resolve_settings_paths(settings_manager.inner());
            return hf_downloader.start_download(
                request,
                resolved.app_data_dir,
                resolved.hf_cache_dir,
            );
        }
        return Err(format!(
            "Model '{}' for backend '{}' has no Hugging Face safetensors repository configured.",
            request.model_path, request.backend
        ));
    }
    if let Some(gguf_spec) = resolve_gguf_download_spec_with_quant(
        &request.backend,
        &request.model_path,
        request.quant.as_deref(),
    ) {
        let resolved = resolve_settings_paths(settings_manager.inner());
        let models_root = if gguf_spec.target_dir_name.eq_ignore_ascii_case("transcribe") {
            resolve_engine_models_dir("transcribe", settings_manager.inner())
        } else {
            let project_root = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
            resolve_writable_models_dir(
                Some(&resolved.app_data_dir),
                resolved.custom_models.as_deref(),
                &project_root,
            )
        };
        if gguf_spec.target_dir_name.eq_ignore_ascii_case("transcribe")
            && find_runtime_dll(Some(&models_root)).is_none()
        {
            let client = crate::download_stream::ResilientDownloadClients::browser()?;
            crate::commands::model_commands::download::ensure_transcribe_runtime_assets(
                &client,
                &models_root,
                &request.backend,
                &request.model_path,
                &app_handle,
            )
            .await?;
        }
        return hf_downloader.start_gguf_download(request, gguf_spec, models_root);
    }
    if resolve_hf_repo_id(&request.backend, &request.model_path).is_some() {
        let resolved = resolve_settings_paths(settings_manager.inner());
        return hf_downloader.start_download(request, resolved.app_data_dir, resolved.hf_cache_dir);
    }
    Err(format!(
        "Model '{}' for backend '{}' is not configured with a downloadable GGUF or Hugging Face repository.",
        request.model_path, request.backend
    ))
}

#[tauri::command]
pub(crate) async fn runtime_model_download_status(
    hf_downloader: State<'_, NativeHfDownloadState>,
    job_id: String,
) -> Result<PythonBackendJobStatus, String> {
    hf_downloader.job_status(&job_id)
}

#[tauri::command]
pub(crate) async fn cancel_runtime_model_download(
    hf_downloader: State<'_, NativeHfDownloadState>,
    job_id: String,
) -> Result<bool, String> {
    hf_downloader.cancel_job(&job_id)
}

#[tauri::command]
pub(crate) async fn delete_runtime_model(
    settings_manager: State<'_, Arc<SettingsManager>>,
    request: ModelManagementRequest,
) -> Result<PythonModelOperationResult, String> {
    let (search_dirs, hf_hub_root) = resolve_search_dirs_and_hf(settings_manager.inner());
    native_delete_hf_cache_model_with_options(
        &request.backend,
        &request.model_path,
        request.quant.as_deref(),
        request.format.as_deref(),
        &search_dirs,
        hf_hub_root.as_deref(),
    )
}

#[tauri::command]
pub(crate) async fn unload_runtime_model(
    audiocpp_state: State<'_, AudioCppState>,
    backend_name: Option<String>,
) -> Result<usize, String> {
    let target = backend_name.as_deref().map(str::trim).unwrap_or("");
    let is_transcribe_target = is_transcribe_cpp_backend_name(target);
    let mut unloaded = 0usize;
    if target.is_empty() || is_transcribe_target || target.eq_ignore_ascii_case("qwen3-asr") {
        let supervisor = get_transcribe_supervisor();
        if supervisor.loaded_worker_summary().is_some() {
            supervisor.unload();
            unloaded += 1;
        }
    }
    if (target.is_empty() || !is_transcribe_target)
        && let Ok(mut server) = audiocpp_state.inner().lock()
        && server.is_running()
        && server.stop()
    {
        unloaded += 1;
    }
    Ok(unloaded)
}

#[tauri::command]
pub(crate) async fn load_runtime_model(
    audiocpp_state: State<'_, AudioCppState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
    request: ModelLoadRequest,
) -> Result<PythonBackendStatus, String> {
    let backend_norm = request.backend.trim().to_ascii_lowercase();
    if let Some(asr_backend) = SpeechManager::runtime_asr_backend(&backend_norm)
        && asr_backend.is_transcribe_cpp()
    {
        if request.use_gpu && request.auto_release_models {
            stop_audiocpp_if_running(audiocpp_state.inner());
        }
        let (runtime_dir, model_path) = SpeechManager::resolve_runtime_gguf_for_asr(
            settings_manager.inner(),
            asr_backend,
            &request.model_path,
        )?;
        let device_pref = if request.use_gpu { "auto" } else { "cpu" }.to_string();
        let dev_idx = request.gpu_device.and_then(|i| usize::try_from(i).ok());
        tokio::task::spawn_blocking(move || {
            get_transcribe_supervisor().preload_model(
                runtime_dir.as_deref(),
                &model_path,
                &device_pref,
                dev_idx,
            )
        })
        .await
        .map_err(|e| format!("Failed joining transcribe preload task: {e}"))??;
        let supervisor = get_transcribe_supervisor();
        return Ok(PythonBackendStatus {
            available: true,
            backend: format!("transcribe.cpp ({})", asr_backend.model_name()),
            loaded_models: usize::from(supervisor.loaded_worker_summary().is_some()),
            pid: supervisor.active_worker_pid(),
            protocol_version: Some(2),
        });
    }

    if request.use_gpu && request.auto_release_models {
        get_transcribe_supervisor().unload();
    }
    let ac = audiocpp_state.inner().clone();
    let sm = settings_manager.inner().clone();
    let dev_pref = if request.use_gpu { "cuda" } else { "cpu" };
    let running = tokio::task::spawn_blocking(move || -> Result<bool, String> {
        let mut server = ac
            .lock()
            .map_err(|_| "audio.cpp mutex poisoned".to_string())?;
        sync_audiocpp_paths(&mut server, &sm);
        if !server.is_installed() {
            return Err(
                "audio.cpp runtime is not installed. Click Install on the audio.cpp card in Model Center."
                    .to_string(),
            );
        }
        let _port = server.ensure_started(Some(dev_pref), None)?;
        Ok(server.is_running())
    })
    .await
    .map_err(|e| format!("audio.cpp startup task failed: {e}"))??;

    Ok(PythonBackendStatus {
        available: running,
        backend: "audio.cpp".to_string(),
        loaded_models: usize::from(running),
        pid: None,
        protocol_version: Some(2),
    })
}

#[tauri::command]
pub(crate) fn audiocpp_status(
    state: State<'_, AudioCppState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> AudioCppStatusResponse {
    let env = resolve_audiocpp_runtime_env(state.inner(), settings_manager.inner());
    let loaded_models = if env.is_running {
        state
            .inner()
            .lock()
            .map(|s| s.telemetry().loaded_models_snapshot())
            .unwrap_or_default()
    } else {
        Vec::new()
    };
    AudioCppStatusResponse {
        installed: env.is_installed,
        running: env.is_running,
        backend: "cuda".to_string(),
        incompatible_whisper_bin_models: list_whisper_cpp_bin_models_in_dirs(&env.search_dirs),
        drama3_models: inspect_drama3_gguf_models_in_dirs(&env.search_dirs),
        asr_models: inspect_audiocpp_asr_models_in_dirs_with_hf(
            &env.search_dirs,
            env.hf_hub_root.as_deref(),
        ),
        loaded_models,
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
    if let Some(size_bytes) =
        crate::download_stream::existing_non_empty_file_size(&final_path).await
    {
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

    let url = crate::runtime_models::native_hf_downloader::hf_resolve_url(
        DEFAULT_DRAMA3_GGUF_REPO,
        &file_name,
    );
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

    let clients = crate::download_stream::ResilientDownloadClients::huggingface(
        crate::runtime_models::native_hf_downloader::HF_USER_AGENT,
    )?;
    let mut total_bytes: Option<u64> = None;
    let mut last_emitted_bytes: u64 = 0;
    let req = crate::runtime_models::native_hf_downloader::HfStreamRequest {
        url: &url,
        final_path: &final_path,
        repo_id: DEFAULT_DRAMA3_GGUF_REPO,
        label: &file_name,
        cancel: None,
        progress_interval: None,
    };
    let downloaded = crate::runtime_models::native_hf_downloader::stream_hf_file_resilient(
        &clients,
        &req,
        |evt| {
            if total_bytes.is_none() {
                total_bytes = evt.total_bytes;
            }
            if evt.downloaded_bytes.saturating_sub(last_emitted_bytes) >= 2 * 1024 * 1024 {
                last_emitted_bytes = evt.downloaded_bytes;
                let _ = app.emit(
                    "audiocpp-download-progress",
                    AudioCppDownloadProgress {
                        file_name: file_name.clone(),
                        downloaded_bytes: evt.downloaded_bytes,
                        total_bytes: evt.total_bytes,
                        status: "downloading".to_string(),
                        path: None,
                        error: None,
                    },
                );
            }
        },
    )
    .await
    .map_err(|err| match err {
        crate::runtime_models::native_hf_downloader::DownloadFailure::Cancelled => {
            "Download cancelled".to_string()
        }
        crate::runtime_models::native_hf_downloader::DownloadFailure::Error(message) => {
            let _ = app.emit(
                "audiocpp-download-progress",
                AudioCppDownloadProgress {
                    file_name: file_name.clone(),
                    downloaded_bytes: 0,
                    total_bytes: None,
                    status: "failed".to_string(),
                    path: None,
                    error: Some(message.clone()),
                },
            );
            message
        }
    })?;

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

#[tauri::command]
pub(crate) async fn verify_audio_with_whisper(
    audiocpp_state: State<'_, AudioCppState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
    request: runtime_models::WhisperVerifyRequest,
) -> Result<runtime_models::WhisperVerifyResult, String> {
    SpeechManager::verify_with_runtime_asr(
        settings_manager.inner(),
        Some(audiocpp_state.inner()),
        request,
    )
    .await
}

pub(crate) fn should_try_audiocpp_for_align_in_dirs_with_hf(
    audiocpp_installed: bool,
    request: &runtime_models::ForcedAlignRequest,
    search_dirs: &[PathBuf],
    hf_hub_root: Option<&Path>,
) -> bool {
    if !audiocpp_installed {
        return false;
    }
    if request.backend == "crisperwhisper" {
        return has_local_asr_model_in_dirs_with_hf("crisperwhisper", search_dirs, hf_hub_root);
    }
    has_local_asr_model_in_dirs_with_hf("qwen3-forced-aligner", search_dirs, hf_hub_root)
}

#[cfg(test)]
pub(crate) fn should_try_audiocpp_for_align_in_dirs(
    audiocpp_installed: bool,
    request: &runtime_models::ForcedAlignRequest,
    search_dirs: &[PathBuf],
) -> bool {
    should_try_audiocpp_for_align_in_dirs_with_hf(audiocpp_installed, request, search_dirs, None)
}

#[tauri::command]
pub(crate) async fn align_audio(
    audiocpp_state: State<'_, AudioCppState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
    request: runtime_models::ForcedAlignRequest,
) -> Result<runtime_models::ForcedAlignResult, String> {
    let audiocpp = audiocpp_state.inner().clone();
    let env = resolve_audiocpp_runtime_env(&audiocpp, settings_manager.inner());

    if !should_try_audiocpp_for_align_in_dirs_with_hf(
        env.is_installed,
        &request,
        &env.search_dirs,
        env.hf_hub_root.as_deref(),
    ) {
        return Err(
            "Forced alignment requires audio.cpp to be installed with the configured aligner model."
                .to_string(),
        );
    }

    if request.use_gpu && request.auto_release_models {
        get_transcribe_supervisor().unload();
    }

    tokio::task::spawn_blocking(move || {
        audiocpp
            .lock()
            .map_err(|_| "audio.cpp mutex poisoned".to_string())?
            .align(request)
    })
    .await
    .map_err(|e| format!("audio.cpp align task panicked: {e}"))?
}

#[tauri::command]
pub(crate) fn check_ffmpeg() -> bool {
    command_succeeds("ffmpeg", &["-version"]) && command_succeeds("ffprobe", &["-version"])
}

fn parse_nvidia_smi_memory(stdout: &str) -> Option<PythonCudaMemoryStatus> {
    let mut best: Option<PythonCudaMemoryStatus> = None;
    for line in stdout.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let cols: Vec<&str> = trimmed.split(',').map(str::trim).collect();
        if cols.len() < 4 {
            continue;
        }
        let Ok(index) = cols[0].parse::<usize>() else {
            continue;
        };
        let Ok(total_mib) = cols[1].parse::<u64>() else {
            continue;
        };
        let Ok(free_mib) = cols[2].parse::<u64>() else {
            continue;
        };
        let used_mib = cols[3].parse::<u64>().unwrap_or_else(|_| total_mib.saturating_sub(free_mib));
        let candidate = PythonCudaMemoryStatus {
            available: total_mib > 0,
            device: Some(index),
            allocated_bytes: used_mib.saturating_mul(1024 * 1024),
            reserved_bytes: used_mib.saturating_mul(1024 * 1024),
            free_bytes: Some(free_mib.saturating_mul(1024 * 1024)),
            total_bytes: Some(total_mib.saturating_mul(1024 * 1024)),
        };
        if best
            .as_ref()
            .and_then(|b| b.total_bytes)
            .unwrap_or(0)
            < candidate.total_bytes.unwrap_or(0)
        {
            best = Some(candidate);
        }
    }
    best
}

fn query_cuda_memory_status() -> Option<PythonCudaMemoryStatus> {
    let output = background_command("nvidia-smi")
        .args([
            "--query-gpu=index,memory.total,memory.free,memory.used",
            "--format=csv,noheader,nounits",
        ])
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    parse_nvidia_smi_memory(&String::from_utf8_lossy(&output.stdout))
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
pub(crate) fn list_cuda_gpus() -> Result<Vec<runtime_models::CudaGpuInfo>, String> {
    let cuda_gpus = query_cuda_gpus();
    let windows_gpus = query_windows_gpus().unwrap_or_default();

    let mut gpus = Vec::new();
    for (name, adapter) in windows_gpus {
        let cuda_index = cuda_gpus
            .iter()
            .find(|(_, cuda_name)| cuda_name.eq_ignore_ascii_case(&name))
            .map(|(index, _)| *index);
        gpus.push(runtime_models::CudaGpuInfo {
            selectable: cuda_index.is_some(),
            cuda_index,
            name,
            adapter: Some(adapter),
        });
    }

    for (cuda_index, name) in cuda_gpus {
        if !gpus.iter().any(|gpu| gpu.name.eq_ignore_ascii_case(&name)) {
            gpus.push(runtime_models::CudaGpuInfo {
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
    use crate::runtime_models::ForcedAlignRequest;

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

    #[test]
    fn resolve_audiocpp_runtime_env_syncs_paths_and_flags() {
        let temp = tempfile::tempdir().expect("temp dir");
        let models_dir = temp.path().join("models");
        std::fs::create_dir_all(&models_dir).expect("create models dir");
        let expected_dir = std::fs::canonicalize(&models_dir).unwrap_or(models_dir);
        let sm = crate::config::SettingsManager::new(temp.path().to_path_buf());
        let state = crate::audiocpp::new_state();
        let env = super::resolve_audiocpp_runtime_env(&state, &sm);
        assert!(!env.is_installed);
        assert!(!env.is_running);
        assert!(env.search_dirs.contains(&expected_dir));
    }

    #[test]
    fn resolve_search_dirs_and_hf_includes_extra_and_local_asr_dirs() {
        let temp = tempfile::tempdir().expect("temp dir");
        let extra_dir = temp.path().join("extra_models");
        let local_asr_dir = temp.path().join("local_asr");
        std::fs::create_dir_all(&extra_dir).expect("create extra_models");
        std::fs::create_dir_all(&local_asr_dir).expect("create local_asr");

        let sm = crate::config::SettingsManager::new(temp.path().to_path_buf());
        let mut cfg = sm.get();
        cfg.extra_models_dirs = vec![extra_dir.to_string_lossy().to_string()];
        cfg.speech.local_asr_models_dir = local_asr_dir.to_string_lossy().to_string();
        sm.save(cfg).expect("save settings");

        let (dirs, _hf) = super::resolve_search_dirs_and_hf(&sm);
        let expected_extra = std::fs::canonicalize(&extra_dir).unwrap_or(extra_dir);
        assert!(dirs.contains(&expected_extra));
        assert!(dirs.contains(&local_asr_dir));
    }

    #[test]
    fn parse_nvidia_smi_memory_picks_largest_gpu_in_bytes() {
        let sample = "0, 8192, 7000, 1192\n1, 24564, 23100, 1464\n";
        let mem = super::parse_nvidia_smi_memory(sample).expect("parsed cuda mem");
        assert!(mem.available);
        assert_eq!(mem.device, Some(1));
        assert_eq!(mem.total_bytes, Some(24564 * 1024 * 1024));
        assert_eq!(mem.free_bytes, Some(23100 * 1024 * 1024));
        assert_eq!(mem.allocated_bytes, 1464 * 1024 * 1024);
    }
}
