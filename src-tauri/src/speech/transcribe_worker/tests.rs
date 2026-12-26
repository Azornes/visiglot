use super::*;

#[test]
fn wav_roundtrip_preserves_sample_count() {
    let input: Vec<f32> = (0..1600).map(|i| (i as f32 * 0.05).sin() * 0.5).collect();
    let wav = encode_16khz_mono_wav(&input).unwrap();
    let decoded = decode_wav_to_mono_at_rate(&wav, 16_000).unwrap();
    assert_eq!(decoded.len(), input.len());
}

#[test]
fn rubato_resamples_stereo_44k_to_16k_mono_accurately() {
    let rate = 44_100u32;
    let frames = 44_100usize;
    let mut buf = std::io::Cursor::new(Vec::new());
    let spec = hound::WavSpec {
        channels: 2,
        sample_rate: rate,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    {
        let mut writer = hound::WavWriter::new(&mut buf, spec).unwrap();
        for i in 0..frames {
            let s = ((i as f32 / rate as f32) * 440.0 * std::f32::consts::TAU).sin() * 0.5;
            let sample = (s * i16::MAX as f32) as i16;
            writer.write_sample(sample).unwrap();
            writer.write_sample(sample).unwrap();
        }
        writer.finalize().unwrap();
    }

    let resampled = decode_wav_to_mono_at_rate(buf.get_ref(), 16_000).unwrap();
    assert_eq!(resampled.len(), 16_000);
    let peak = resampled.iter().fold(0.0f32, |m, s| m.max(s.abs()));
    assert!((0.4..0.6).contains(&peak), "unexpected peak: {peak}");
}

#[test]
fn deadlines_scale_with_audio_duration() {
    let gpu = Deadlines::for_device(true);
    let cpu = Deadlines::for_device(false);
    assert_eq!(gpu.audio(16_000), Duration::from_secs(30));
    assert_eq!(gpu.run(16_000), Duration::from_secs(60));
    assert_eq!(gpu.run(16_000 * 30), Duration::from_secs(300));
    assert_eq!(cpu.run(16_000 * 30), Duration::from_secs(600));
}

#[test]
fn resolves_streaming_language_from_caps_and_preferences() {
    let multi = LoadedModelCaps {
        supports_streaming: true,
        supports_long_form: false,
        supports_vocabulary: false,
        supports_context_prompt: false,
        supports_language_detect: true,
        supports_translate: false,
        languages: vec!["en-US".into(), "pl-PL".into(), "de-DE".into()],
    };
    assert_eq!(
        TranscribeSupervisor::resolve_streaming_language(&multi, "auto", &["pl".into()]),
        "pl"
    );
    assert_eq!(
        TranscribeSupervisor::resolve_streaming_language(
            &multi,
            "auto",
            &["pl".into(), "en".into()]
        ),
        "auto"
    );
    assert_eq!(
        TranscribeSupervisor::resolve_streaming_language(&multi, "de", &["pl".into()]),
        "de"
    );

    let mono = LoadedModelCaps {
        supports_streaming: true,
        supports_long_form: false,
        supports_vocabulary: false,
        supports_context_prompt: false,
        supports_language_detect: false,
        supports_translate: false,
        languages: vec!["en".into()],
    };
    assert_eq!(
        TranscribeSupervisor::resolve_streaming_language(&mono, "auto", &["pl".into()]),
        "en"
    );
}

#[test]
fn supervisor_gpu_unavailable_flag_and_retry_gpu_work_as_expected() {
    let sup = TranscribeSupervisor::new();
    assert!(!sup.gpu_unavailable.load(Ordering::Acquire));
    sup.gpu_unavailable.store(true, Ordering::Release);
    assert!(sup.gpu_unavailable.load(Ordering::Acquire));
    sup.retry_gpu();
    assert!(!sup.gpu_unavailable.load(Ordering::Acquire));
}

#[test]
fn supervisor_returns_clear_error_when_runtime_dll_missing() {
    let sup = TranscribeSupervisor::new();
    let missing_dir = PathBuf::from("__nonexistent_transcribe_runtime__");
    let model_path = PathBuf::from("__nonexistent_model__.gguf");
    assert!(sup.list_devices(Some(&missing_dir), false).is_err());
    assert!(
        sup.preload_model(Some(&missing_dir), &model_path, "auto", None)
            .is_err()
    );
    assert!(
        sup.model_capabilities_with_device(Some(&missing_dir), &model_path, "auto", None)
            .is_none()
    );
}

#[test]
fn resolve_force_cpu_and_open_vad_scorer_fallback_behave_consistently() {
    let sup = TranscribeSupervisor::new();
    assert!(sup.resolve_force_cpu(true));
    sup.gpu_unavailable.store(true, Ordering::Release);
    assert!(sup.resolve_force_cpu(false));

    let (scorer, backend) = open_vad_scorer(None, None, 0.3, 0.5);
    assert_eq!(backend, "earshot");
    assert_eq!(scorer.backend_name(), "earshot");

    let factory = make_vad_scorer_factory(None, None, 0.3, 0.5);
    let built = factory().expect("earshot scorer should construct");
    assert_eq!(built.backend_name(), "earshot");
}
