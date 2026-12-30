use std::sync::Arc;

use tauri::{AppHandle, Manager, State};

use crate::{
    audiocpp::AudioCppState,
    config::{SettingsManager, settings::VoiceProfile},
    voice_training::{
        ActivateLoraProfileRequest, DatasetPrepConfig, DatasetPrepReport, QaCandidateInput,
        QaCandidateScore, TrainingConfig, TrainingEnvStatus, TrainingStatus, VoiceTrainingState,
        dataset::prepare_dataset,
        qa::score_candidates,
        trainer::{build_voxcpm_lora_yaml, get_env_status},
    },
};

#[tauri::command]
pub fn voice_training_get_env_status(
    app: AppHandle,
    audiocpp: State<'_, AudioCppState>,
) -> Result<TrainingEnvStatus, String> {
    let app_data_dir = app.path().app_data_dir().ok();
    Ok(get_env_status(app_data_dir.as_deref(), &audiocpp))
}

#[tauri::command]
pub async fn voice_training_prepare_dataset(
    config: DatasetPrepConfig,
    audiocpp: State<'_, AudioCppState>,
) -> Result<DatasetPrepReport, String> {
    let audiocpp_arc = audiocpp.inner().clone();
    tokio::task::spawn_blocking(move || prepare_dataset(&config, &audiocpp_arc))
        .await
        .map_err(|e| format!("Dataset preparation task error: {e}"))?
}

#[tauri::command]
pub fn voice_training_build_voxcpm_yaml(config: TrainingConfig) -> Result<String, String> {
    Ok(build_voxcpm_lora_yaml(&config))
}

#[tauri::command]
pub fn voice_training_start(
    app: AppHandle,
    config: TrainingConfig,
    audiocpp: State<'_, AudioCppState>,
    training: State<'_, VoiceTrainingState>,
) -> Result<TrainingStatus, String> {
    let app_data_dir = app.path().app_data_dir().ok();
    let mut mgr = training
        .lock()
        .map_err(|_| "Voice training mutex poisoned".to_string())?;
    mgr.start(config, app_data_dir.as_deref(), &audiocpp, Some(app))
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
    settings_manager
        .save(current)
        .map_err(|e| e.to_string())?;
    Ok(profile)
}
