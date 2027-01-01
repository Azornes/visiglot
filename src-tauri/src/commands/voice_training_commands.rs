use std::path::PathBuf;
use std::sync::Arc;

use tauri::{AppHandle, Emitter, Manager, State};

use crate::{
    audiocpp::AudioCppState,
    config::{SettingsManager, settings::VoiceProfile},
    voice_training::{
        ActivateLoraProfileRequest, CloudBundleRequest, CloudBundleResult, CudaProbeResult,
        DatasetClipMeta, DatasetPrepConfig, DatasetPrepReport, MergedGgufExportRequest,
        MergedGgufExportResult, QaCandidateInput, QaCandidateScore, QaSweepCandidateResult,
        QaSweepRequest, TrainingConfig, TrainingEngineDescriptor, TrainingEnvStatus,
        TrainingStatus, VoiceTrainingState,
        dataset::{
            delete_dataset_clip, list_dataset_clips, prepare_dataset_with_progress,
            update_dataset_clip_text,
        },
        qa::{run_qa_sweep, score_candidates},
        showcase::{VoiceShowcaseManifest, load_voice_showcase_manifest},
        trainer::{
            build_engine_launch_spec, build_voxcpm_lora_yaml, export_cloud_bundle,
            export_merged_gguf, get_env_status, install_sidecar_env, list_training_engines,
            probe_cuda,
        },
    },
};

#[tauri::command]
pub fn voice_training_list_engines() -> Result<Vec<TrainingEngineDescriptor>, String> {
    Ok(list_training_engines())
}

fn resolve_training_app_data_dir(app: &AppHandle) -> Option<std::path::PathBuf> {
    app.path()
        .app_data_dir()
        .ok()
        .map(crate::portable::resolve_app_data_dir)
}

#[tauri::command]
pub fn voice_training_get_env_status(
    app: AppHandle,
    engine_id: Option<String>,
    torch_profile: Option<String>,
    audiocpp: State<'_, AudioCppState>,
) -> Result<TrainingEnvStatus, String> {
    let app_data_dir = resolve_training_app_data_dir(&app);
    Ok(get_env_status(
        app_data_dir.as_deref(),
        &audiocpp,
        engine_id.as_deref(),
        torch_profile.as_deref(),
    ))
}

#[tauri::command]
pub async fn voice_training_install_env(
    app: AppHandle,
    engine_id: Option<String>,
    torch_profile: Option<String>,
) -> Result<CudaProbeResult, String> {
    let app_data_dir = resolve_training_app_data_dir(&app);
    install_sidecar_env(app_data_dir, engine_id, torch_profile, Some(app)).await
}

#[tauri::command]
pub async fn voice_training_probe_cuda(
    app: AppHandle,
    engine_id: Option<String>,
    torch_profile: Option<String>,
) -> Result<CudaProbeResult, String> {
    let app_data_dir = resolve_training_app_data_dir(&app);
    tokio::task::spawn_blocking(move || {
        probe_cuda(
            app_data_dir.as_deref(),
            engine_id.as_deref(),
            torch_profile.as_deref(),
        )
    })
    .await
    .map_err(|e| format!("CUDA probe task error: {e}"))
}

#[tauri::command]
pub async fn voice_training_prepare_dataset(
    app: AppHandle,
    config: DatasetPrepConfig,
    audiocpp: State<'_, AudioCppState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
    training: State<'_, VoiceTrainingState>,
) -> Result<DatasetPrepReport, String> {
    let commercial_safe = config
        .commercial_safe_mode
        .unwrap_or_else(|| settings_manager.get().ui.commercial_safe_mode);
    let cancel_flag = training
        .lock()
        .map_err(|_| "Voice training mutex poisoned".to_string())?
        .reset_dataset_cancel();
    let audiocpp_arc = audiocpp.inner().clone();
    let sm_arc = settings_manager.inner().clone();
    tokio::task::spawn_blocking(move || {
        prepare_dataset_with_progress(
            &config,
            &audiocpp_arc,
            Some(&sm_arc),
            commercial_safe,
            &cancel_flag,
            |ev| {
                let _ = app.emit("voice-training://dataset-progress", ev);
            },
        )
    })
    .await
    .map_err(|e| format!("Dataset preparation task error: {e}"))?
}

#[tauri::command]
pub fn voice_training_cancel_dataset(training: State<'_, VoiceTrainingState>) -> Result<(), String> {
    training
        .lock()
        .map_err(|_| "Voice training mutex poisoned".to_string())?
        .cancel_dataset();
    Ok(())
}

#[tauri::command]
pub fn voice_training_list_dataset_clips(
    dataset_dir: String,
) -> Result<Vec<DatasetClipMeta>, String> {
    list_dataset_clips(&dataset_dir)
}

#[tauri::command]
pub fn voice_training_delete_dataset_clip(
    dataset_dir: String,
    clip_path: String,
) -> Result<Vec<DatasetClipMeta>, String> {
    delete_dataset_clip(&dataset_dir, &clip_path)
}

#[tauri::command]
pub fn voice_training_update_dataset_clip(
    dataset_dir: String,
    clip_path: String,
    text: String,
) -> Result<Vec<DatasetClipMeta>, String> {
    update_dataset_clip_text(&dataset_dir, &clip_path, &text)
}

#[tauri::command]
pub fn voice_training_build_voxcpm_yaml(config: TrainingConfig) -> Result<String, String> {
    Ok(build_voxcpm_lora_yaml(&config))
}

#[tauri::command]
pub fn voice_training_build_engine_config(config: TrainingConfig) -> Result<String, String> {
    Ok(build_engine_launch_spec(&config).config_content)
}

#[tauri::command]
pub async fn voice_training_export_merged_gguf(
    app: AppHandle,
    request: MergedGgufExportRequest,
) -> Result<MergedGgufExportResult, String> {
    let app_data_dir = resolve_training_app_data_dir(&app);
    tokio::task::spawn_blocking(move || export_merged_gguf(&request, app_data_dir.as_deref()))
        .await
        .map_err(|e| format!("Merged GGUF export task error: {e}"))?
}

#[tauri::command]
pub fn voice_training_export_cloud_bundle(
    request: CloudBundleRequest,
) -> Result<CloudBundleResult, String> {
    export_cloud_bundle(&request)
}

#[tauri::command]
pub fn voice_training_start(
    app: AppHandle,
    config: TrainingConfig,
    audiocpp: State<'_, AudioCppState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
    training: State<'_, VoiceTrainingState>,
) -> Result<TrainingStatus, String> {
    let app_data_dir = resolve_training_app_data_dir(&app);
    let hf_raw = settings_manager.get().huggingface_cache_dir;
    let configured_hf = (!hf_raw.trim().is_empty()).then(|| PathBuf::from(hf_raw.trim()));
    let fallback_app_data = app_data_dir.clone().unwrap_or_else(|| PathBuf::from("."));
    let shared_hf_hub = crate::runtime_models::native_inventory::default_writable_hf_hub_cache_root(
        configured_hf.as_deref(),
        &fallback_app_data,
    );
    let mut mgr = training
        .lock()
        .map_err(|_| "Voice training mutex poisoned".to_string())?;
    mgr.start(
        config,
        app_data_dir.as_deref(),
        Some(shared_hf_hub.as_path()),
        &audiocpp,
        Some(app),
    )
}

#[tauri::command]
pub fn voice_training_stop(training: State<'_, VoiceTrainingState>) -> Result<bool, String> {
    let mut mgr = training
        .lock()
        .map_err(|_| "Voice training mutex poisoned".to_string())?;
    mgr.stop()
}

#[tauri::command]
pub fn voice_training_get_status(
    training: State<'_, VoiceTrainingState>,
) -> Result<TrainingStatus, String> {
    let mgr = training
        .lock()
        .map_err(|_| "Voice training mutex poisoned".to_string())?;
    Ok(mgr.status())
}

#[tauri::command]
pub fn voice_training_score_qa(
    candidates: Vec<QaCandidateInput>,
) -> Result<Vec<QaCandidateScore>, String> {
    Ok(score_candidates(&candidates))
}

#[tauri::command]
pub async fn voice_training_run_qa_sweep(
    request: QaSweepRequest,
    audiocpp: State<'_, AudioCppState>,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<Vec<QaSweepCandidateResult>, String> {
    let audiocpp_arc = audiocpp.inner().clone();
    let sm_arc = settings_manager.inner().clone();
    tokio::task::spawn_blocking(move || run_qa_sweep(&request, &audiocpp_arc, Some(&sm_arc)))
        .await
        .map_err(|e| format!("QA sweep task error: {e}"))?
}

#[tauri::command]
pub fn voice_training_load_showcase_manifest(dir: String) -> Result<VoiceShowcaseManifest, String> {
    load_voice_showcase_manifest(&dir)
}

#[tauri::command]
pub fn voice_training_activate_profile(
    request: ActivateLoraProfileRequest,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<VoiceProfile, String> {
    let name = request.name.trim();
    if name.is_empty() {
        return Err("Profile name cannot be empty.".to_string());
    }
    let lora_path = request.lora_path.trim();
    if lora_path.is_empty() {
        return Err("LoRA adapter path cannot be empty.".to_string());
    }
    let scale = request.lora_scale.clamp(0.1, 1.5);
    let id = format!(
        "lora_{}",
        name.to_lowercase()
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
            .collect::<String>()
            .trim_matches('_')
    );

    let mut current = settings_manager.get();
    let profile = VoiceProfile {
        id: id.clone(),
        name: name.to_string(),
        provider: "audiocpp".to_string(),
        voice_name: String::new(),
        model: request
            .model
            .unwrap_or_else(|| "openbmb/VoxCPM2".to_string()),
        reference_audio_path: request.reference_audio_path.unwrap_or_default(),
        reference_text: request.reference_text.unwrap_or_default(),
        style_prompt: request.style_prompt.unwrap_or_default(),
        accent: String::new(),
        notes: "Trained with Visiglot Voice Training (LoRA)".to_string(),
        speed: Some(1.0),
        temperature: Some(0.8),
        seed: None,
        consent_holder: String::new(),
        consent_granted_at: String::new(),
        consent_notes: String::new(),
        is_ai_generated: true,
        lora_path: lora_path.to_string(),
        lora_scale: Some(scale),
    };

    if let Some(existing) = current
        .tts
        .voice_profiles
        .iter_mut()
        .find(|p| p.id == id || p.name.eq_ignore_ascii_case(name))
    {
        *existing = profile.clone();
    } else {
        current.tts.voice_profiles.push(profile.clone());
    }
    settings_manager.save(current).map_err(|e| e.to_string())?;
    Ok(profile)
}
