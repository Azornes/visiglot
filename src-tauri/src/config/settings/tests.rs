use super::*;

#[test]
fn test_llm_settings_defaults() {
    let llm = LlmSettings::default();
    assert_eq!(llm.api_url, "https://api.openai.com/v1");
    assert_eq!(llm.model, "gpt-4o-mini");
    assert_eq!(llm.translation_model, "gpt-4o-mini");
    assert_eq!(llm.vision_model, "gpt-4o");
    assert_eq!(llm.audio_model, "whisper-1");
    assert_eq!(llm.tts_model, "tts-1");
    assert_eq!(llm.chat_model, "gpt-4o-mini");
    assert_eq!(llm.provider_preset, "openai");
}

#[test]
fn test_app_settings_deserialization_with_missing_llm() {
    // Simulates an older configuration JSON that lacked the "llm" key
    let mut default_settings = AppSettings::default();
    default_settings.translation.openai_api_url = "http://localhost:11434/v1".to_string();
    default_settings.translation.openai_api_key = "test-key-123".to_string();

    let mut json_val = serde_json::to_value(&default_settings).unwrap();
    json_val.as_object_mut().unwrap().remove("llm");
    let json_str = serde_json::to_string(&json_val).unwrap();

    let parsed: AppSettings =
        serde_json::from_str(&json_str).expect("Should deserialize legacy json with default llm");
    assert_eq!(parsed.llm.api_url, "https://api.openai.com/v1");
    assert_eq!(
        parsed.translation.openai_api_url,
        "http://localhost:11434/v1"
    );
    assert_eq!(parsed.translation.openai_api_key, "test-key-123");
}

#[test]
fn test_tts_settings_defaults() {
    let tts = TtsSettings::default();
    assert_eq!(tts.active_provider, "web_speech");
    assert_eq!(tts.voice, "default");
    assert_eq!(tts.speed, 1.0);
    assert_eq!(tts.pitch, 1.0);
    assert_eq!(tts.volume, 1.0);
    assert!(!tts.auto_read_ocr);
    assert!(!tts.auto_read_translation);
    assert!(!tts.auto_read_clipboard);
    assert_eq!(tts.openai_model, "tts-1");
    assert_eq!(tts.openai_voice, "alloy");
    assert_eq!(tts.piper_voice, "pl_PL-gosia-medium");
    assert_eq!(tts.pocket_tier, "18.2m");
}

#[test]
fn test_app_settings_deserialization_with_missing_tts() {
    let default_settings = AppSettings::default();
    let mut json_val = serde_json::to_value(&default_settings).unwrap();
    json_val.as_object_mut().unwrap().remove("tts");
    let json_str = serde_json::to_string(&json_val).unwrap();

    let parsed: AppSettings =
        serde_json::from_str(&json_str).expect("Should deserialize legacy json with default tts");
    assert_eq!(parsed.tts.active_provider, "web_speech");
    assert_eq!(parsed.tts.speed, 1.0);
    assert_eq!(parsed.tts.volume, 1.0);
}

#[test]
fn test_settings_manager_syncs_llm_and_translation() {
    let temp_dir = std::env::temp_dir().join(format!("visiglot_test_cfg_{}", uuid::Uuid::new_v4()));
    let manager = SettingsManager::new(temp_dir.clone());

    let mut cfg = manager.get();
    cfg.llm.api_url = "http://127.0.0.1:1234/v1".to_string();
    cfg.llm.api_key = "lm-studio-key".to_string();
    cfg.llm.translation_model = "qwen2.5".to_string();

    manager.save(cfg).unwrap();

    let loaded = manager.get();
    assert_eq!(loaded.llm.api_url, "http://127.0.0.1:1234/v1");
    assert_eq!(
        loaded.translation.openai_api_url,
        "http://127.0.0.1:1234/v1"
    );
    assert_eq!(loaded.translation.openai_api_key, "lm-studio-key");
    assert_eq!(loaded.translation.openai_model, "qwen2.5");

    let _ = fs::remove_dir_all(temp_dir);
}

#[test]
fn test_settings_manager_persists_llm_provider_profiles() {
    let temp_dir = std::env::temp_dir().join(format!(
        "visiglot_test_cfg_profiles_{}",
        uuid::Uuid::new_v4()
    ));
    let manager = SettingsManager::new(temp_dir.clone());

    let mut cfg = manager.get();
    // Configure custom key on openai preset
    cfg.llm.provider_preset = "openai".to_string();
    cfg.llm.api_key = "sk-custom-openai-key".to_string();
    cfg.llm.model = "gpt-4o".to_string();
    manager.save(cfg).unwrap();

    // Switch preset to ollama with its own settings
    let mut cfg = manager.get();
    assert_eq!(
        cfg.llm.providers.get("openai").unwrap().api_key,
        "sk-custom-openai-key"
    );
    assert_eq!(cfg.llm.providers.get("openai").unwrap().model, "gpt-4o");

    cfg.llm.provider_preset = "ollama".to_string();
    cfg.llm.api_url = "http://localhost:11434/v1".to_string();
    cfg.llm.api_key = "".to_string();
    cfg.llm.model = "llama3.2".to_string();
    cfg.llm.temperature = 0.8;
    manager.save(cfg).unwrap();

    let loaded = manager.get();
    assert_eq!(loaded.llm.provider_preset, "ollama");
    assert_eq!(loaded.llm.model, "llama3.2");
    assert_eq!(loaded.llm.temperature, 0.8);

    // Verify both provider profiles were independently preserved
    let openai_profile = loaded
        .llm
        .providers
        .get("openai")
        .expect("openai profile exists");
    assert_eq!(openai_profile.api_key, "sk-custom-openai-key");
    assert_eq!(openai_profile.model, "gpt-4o");

    let ollama_profile = loaded
        .llm
        .providers
        .get("ollama")
        .expect("ollama profile exists");
    assert_eq!(ollama_profile.api_url, "http://localhost:11434/v1");
    assert_eq!(ollama_profile.model, "llama3.2");
    assert_eq!(ollama_profile.temperature, 0.8);

    let _ = fs::remove_dir_all(temp_dir);
}

#[test]
fn test_app_settings_resolve_plugin_config_map_merges_aliases() {
    let mut app = AppSettings::default();
    app.plugin_configs.insert(
        "dynamic:demo_ocr".to_string(),
        serde_json::json!({ "api_key": "k1", "timeout": 10 }),
    );
    app.plugin_configs
        .insert("demo".to_string(), serde_json::json!({ "model": "v2" }));

    let merged_ocr = app.resolve_plugin_config_map("demo", true);
    assert_eq!(merged_ocr.get("model").and_then(|v| v.as_str()), Some("v2"));
    assert_eq!(
        merged_ocr.get("api_key").and_then(|v| v.as_str()),
        Some("k1")
    );
    assert_eq!(merged_ocr.get("timeout").and_then(|v| v.as_i64()), Some(10));

    let merged_tr = app.resolve_plugin_config_map("dynamic:demo", false);
    assert_eq!(merged_tr.get("model").and_then(|v| v.as_str()), Some("v2"));
    assert!(merged_tr.get("api_key").is_none());
}

#[test]
fn test_app_settings_first_plugin_config_str() {
    let mut app = AppSettings::default();
    app.plugin_configs.insert(
        "primary".to_string(),
        serde_json::json!({
            "models_dir": "   ",
            "models_path": 123,
            "model_dir": " C:\\Primary\\Models "
        }),
    );
    app.plugin_configs.insert(
        "fallback".to_string(),
        serde_json::json!({
            "models_dir": "C:\\Fallback\\Models"
        }),
    );

    assert_eq!(
        app.first_plugin_config_str(
            &["primary", "fallback"],
            &["models_dir", "models_path", "model_dir"]
        ),
        Some("C:\\Primary\\Models".to_string())
    );
    assert_eq!(
        app.first_plugin_config_str(&["missing", "fallback"], &["models_dir", "model_dir"]),
        Some("C:\\Fallback\\Models".to_string())
    );
    assert_eq!(
        app.first_plugin_config_str(&["primary"], &["models_dir", "models_path"]),
        None
    );
}

#[test]
fn test_speech_settings_extra_recording_buffer_defaults_to_zero() {
    let mut default_settings = AppSettings::default();
    default_settings.speech.extra_recording_buffer_ms = 250;

    let mut json_val = serde_json::to_value(&default_settings).unwrap();
    json_val["speech"]
        .as_object_mut()
        .unwrap()
        .remove("extra_recording_buffer_ms");
    let parsed: AppSettings = serde_json::from_value(json_val).unwrap();
    assert_eq!(parsed.speech.extra_recording_buffer_ms, 0);
}

#[test]
fn test_speech_settings_handy_parity_defaults() {
    let s = SpeechSettings::default();
    assert!((s.word_correction_threshold - 0.18).abs() < f32::EPSILON);
    assert!((s.audio_feedback_volume - 1.0).abs() < f32::EPSILON);
    assert!(!s.translate_to_english);
    assert!(!s.airpods_mode);
    assert!(s.custom_filler_words.is_none());
}
