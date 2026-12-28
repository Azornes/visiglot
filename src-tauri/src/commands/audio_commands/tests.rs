use std::path::{Path, PathBuf};

use super::export_pipeline::*;
use super::*;
use crate::{
    runtime_utils::background_command,
    subtitles::models::{
        DubExportFilterConfig, ExportDubbedAudioRequest, ExportDubbedVideoRequest, SubtitleEntry,
    },
};

#[test]
fn audio_codec_args_match_wav_flac_and_mp3() {
    assert_eq!(audio_codec_args_for_path("out.wav"), ("pcm_s16le", None));
    assert_eq!(audio_codec_args_for_path("out.flac"), ("flac", None));
    assert_eq!(
        audio_codec_args_for_path("out.mp3"),
        ("libmp3lame", Some("192k"))
    );

    let mut wav_cmd = background_command("ffmpeg");
    append_audio_codec_and_output(&mut wav_cmd, Path::new("out.wav"));
    let wav_args: Vec<String> = wav_cmd
        .get_args()
        .map(|a| a.to_string_lossy().to_string())
        .collect();
    assert_eq!(wav_args, vec!["-c:a", "pcm_s16le", "out.wav"]);

    let mut mp3_cmd = background_command("ffmpeg");
    append_audio_codec_and_output(&mut mp3_cmd, Path::new("out.mp3"));
    let mp3_args: Vec<String> = mp3_cmd
        .get_args()
        .map(|a| a.to_string_lossy().to_string())
        .collect();
    assert_eq!(
        mp3_args,
        vec!["-c:a", "libmp3lame", "-b:a", "192k", "out.mp3"]
    );
}

#[test]
fn per_clip_normalization_and_micro_fade_apply_to_individual_clips() {
    let clip = AudioExportClip {
        audio_path: "line.wav".into(),
        start: 0.0,
        slot_duration: 1.5,
        audio_duration: 1.0,
    };
    let filter = build_audio_export_filter_with_config(
        &[clip],
        2.0,
        AudioExportFilterOptions {
            target_lufs: Some(-14.0),
            max_speedup: None,
            normalize_per_clip: true,
            clip_fade_ms: 15,
        },
    );
    assert!(filter.contains(
        "loudnorm=I=-14.0:TP=-1.5:LRA=11,atrim=duration=1.000,afade=t=in:st=0:d=0.015,afade=t=out:st=0.985:d=0.015,apad"
    ));
    assert!(filter.ends_with(",loudnorm=I=-14.0:TP=-1.5:LRA=11[out]"));
}

#[test]
fn video_mux_filter_supports_replace_mix_and_duck() {
    let base = "anullsrc=channel_layout=mono:sample_rate=48000,atrim=duration=1.000[out]";
    assert!(build_video_mux_filter(base, true, "replace", 0.8).contains("[dub]anull[out]"));
    assert!(build_video_mux_filter(base, true, "mix", 0.5).contains("volume=0.500"));
    assert!(build_video_mux_filter(base, true, "duck", 0.85).contains("sidechaincompress="));
    assert!(build_video_mux_filter(base, false, "duck", 0.85).contains("[dub]anull[out]"));
}

#[test]
fn cleanup_orphaned_audio_deletes_only_unreferenced_audio_files() {
    let dir = tempfile::tempdir().unwrap();
    let kept = dir.path().join("kept.mp3");
    let orphan_mp3 = dir.path().join("orphan.mp3");
    let note = dir.path().join("notes.txt");
    std::fs::write(&kept, b"keep").unwrap();
    std::fs::write(&orphan_mp3, b"123456").unwrap();
    std::fs::write(&note, b"txt").unwrap();

    let summary =
        cleanup_orphaned_audio_in_dir(dir.path(), &[kept.to_string_lossy().to_string()]).unwrap();
    assert_eq!(summary.deleted_count, 1);
    assert_eq!(summary.freed_bytes, 6);
    assert_eq!(summary.remaining_count, 1);
    assert!(kept.is_file());
    assert!(!orphan_mp3.exists());
    assert!(note.is_file());
}

#[test]
fn export_blocking_validates_empty_duration_and_missing_video() {
    let dir = tempfile::tempdir().unwrap();
    let audio_out = dir.path().join("out.mp3");
    let audio_req = ExportDubbedAudioRequest {
        path: audio_out.to_string_lossy().to_string(),
        entries: vec![],
        filter: DubExportFilterConfig {
            smart_placement: true,
            normalize_loudness: false,
            target_lufs: -16.0,
            max_speedup: None,
            normalize_per_clip: false,
            clip_fade_ms: 10,
            ..Default::default()
        },
    };
    let audio_err = export_audio_blocking(None, audio_req).unwrap_err();
    assert!(audio_err.contains("valid subtitle duration"));

    let missing_video = dir.path().join("missing.mp4");
    let video_out = dir.path().join("out.mp4");
    let video_req = ExportDubbedVideoRequest {
        video_path: missing_video.to_string_lossy().to_string(),
        output_path: video_out.to_string_lossy().to_string(),
        entries: vec![],
        audio_mix_mode: "duck".to_string(),
        original_audio_volume: 0.7,
        filter: DubExportFilterConfig {
            smart_placement: true,
            normalize_loudness: false,
            target_lufs: -16.0,
            max_speedup: None,
            normalize_per_clip: false,
            clip_fade_ms: 10,
            ..Default::default()
        },
        ..Default::default()
    };
    let video_err = export_video_blocking(None, video_req).unwrap_err();
    assert!(video_err.contains("Source video file does not exist"));

    let empty_audio_path_err = export_audio_blocking(
        None,
        ExportDubbedAudioRequest {
            path: "   ".to_string(),
            entries: vec![],
            filter: DubExportFilterConfig::default(),
        },
    )
    .unwrap_err();
    assert!(empty_audio_path_err.contains("Audio export path cannot be empty"));

    let dummy_video = dir.path().join("dummy.mp4");
    std::fs::write(&dummy_video, b"not-a-real-video").unwrap();
    let zero_dur_video_err = export_video_blocking(
        None,
        ExportDubbedVideoRequest {
            video_path: dummy_video.to_string_lossy().to_string(),
            output_path: video_out.to_string_lossy().to_string(),
            entries: vec![],
            audio_mix_mode: "duck".to_string(),
            original_audio_volume: 0.7,
            filter: DubExportFilterConfig::default(),
            ..Default::default()
        },
    )
    .unwrap_err();
    assert!(zero_dur_video_err.contains("Cannot export video without a valid duration"));

    let missing_dub_audio = dir.path().join("missing_dub.mp3");
    let missing_dub_err = export_video_blocking(
        None,
        ExportDubbedVideoRequest {
            video_path: dummy_video.to_string_lossy().to_string(),
            output_path: video_out.to_string_lossy().to_string(),
            dub_audio_path: Some(missing_dub_audio.to_string_lossy().to_string()),
            ..Default::default()
        },
    )
    .unwrap_err();
    assert!(missing_dub_err.contains("External dubbed audio file does not exist"));
}

#[test]
fn video_mux_filter_with_options_targets_stream_and_duck_strength() {
    let base = "[1:a:0]asetpts=PTS-STARTPTS[out]";
    let targeted =
        build_video_mux_filter_with_options(base, true, "duck", 0.75, Some(2), Some(90.0));
    assert!(targeted.contains("[0:2]volume=0.750"));
    assert!(
        targeted.contains("sidechaincompress=threshold=0.0090:ratio=18.10:attack=5:release=300")
    );
    assert!(targeted.contains("alimiter=limit=0.89:attack=5:release=50:level=disabled"));

    let zero_duck =
        build_video_mux_filter_with_options(base, true, "duck", 0.6, Some(1), Some(0.0));
    assert!(zero_duck.contains("[0:1]volume=0.600"));
    assert!(!zero_duck.contains("sidechaincompress="));

    let spec_51 = resolve_surround_layout_spec(6, Some("5.1(side)")).unwrap();
    assert_eq!(spec_51.layout, "5.1(side)");
    assert_eq!(spec_51.aac_bitrate, "384k");
    let surround_duck = build_video_mux_filter_with_surround(
        base,
        true,
        "duck",
        0.75,
        Some(1),
        Some(75.0),
        Some(&spec_51),
    );
    assert!(surround_duck.contains("channel_layouts=5.1(side)[orig]"));
    assert!(surround_duck.contains("pan=5.1(side)|FL=c0|FR=c0|FC=c0|LFE=c0|SL=c0|SR=c0[dub_sc]"));
    assert!(surround_duck.contains("pan=5.1(side)|FC=c0[dub_mix]"));
    assert!(surround_duck.contains("alimiter=limit=0.89:attack=5:release=50:level=disabled"));

    let bg_duck = build_video_mux_filter_with_background(
        base,
        false,
        "duck",
        0.85,
        Some(1),
        Some(60.0),
        None,
        true,
    );
    assert!(bg_duck.contains("[2:a:0]volume=0.850"));
    assert!(!bg_duck.contains("[0:1]"));
    assert!(bg_duck.contains("sidechaincompress="));

    let bg_replace = build_video_mux_filter_with_background(
        base, false, "replace", 0.85, None, None, None, true,
    );
    assert!(!bg_replace.contains("[2:a:0]"));
    assert!(bg_replace.ends_with(";[dub]anull[out]"));
}

#[test]
fn append_video_mux_stream_args_maps_selected_streams_and_rejects_pgs_in_mp4() {
    use crate::subtitles::models::{MediaFileProbeResult, MediaStreamInfo};

    let probe = MediaFileProbeResult {
        file_path: "movie.mkv".into(),
        file_name: "movie.mkv".into(),
        container: "Matroska".into(),
        size_bytes: 1000,
        duration_seconds: Some(120.0),
        streams: vec![
            MediaStreamInfo {
                stream_index: 0,
                type_index: 0,
                codec_type: "video".into(),
                codec_name: "h264".into(),
                language: "und".into(),
                title: String::new(),
                sample_rate: None,
                channels: None,
                channel_layout: None,
                width: Some(1920),
                height: Some(1080),
                is_default: true,
                is_forced: false,
            },
            MediaStreamInfo {
                stream_index: 1,
                type_index: 0,
                codec_type: "audio".into(),
                codec_name: "eac3".into(),
                language: "fr".into(),
                title: "French".into(),
                sample_rate: Some(48000),
                channels: Some(6),
                channel_layout: Some("5.1".into()),
                width: None,
                height: None,
                is_default: true,
                is_forced: false,
            },
            MediaStreamInfo {
                stream_index: 2,
                type_index: 1,
                codec_type: "audio".into(),
                codec_name: "eac3".into(),
                language: "fr".into(),
                title: "French AD".into(),
                sample_rate: Some(48000),
                channels: Some(2),
                channel_layout: Some("stereo".into()),
                width: None,
                height: None,
                is_default: false,
                is_forced: false,
            },
            MediaStreamInfo {
                stream_index: 3,
                type_index: 0,
                codec_type: "subtitle".into(),
                codec_name: "hdmv_pgs_subtitle".into(),
                language: "pl".into(),
                title: "Polish PGS".into(),
                sample_rate: None,
                channels: None,
                channel_layout: None,
                width: None,
                height: None,
                is_default: false,
                is_forced: false,
            },
        ],
    };

    let mut mkv_cmd = background_command("ffmpeg");
    let mkv_req = ExportDubbedVideoRequest {
        video_path: "movie.mkv".into(),
        output_path: "out.mkv".into(),
        kept_stream_indices: Some(vec![0, 2, 3]),
        dub_track_language: Some("pol".into()),
        dub_track_title: Some("Polski Dubbing".into()),
        dub_track_default: Some(true),
        default_subtitle_stream_index: Some(3),
        ..Default::default()
    };
    append_video_mux_stream_args(&mut mkv_cmd, &mkv_req, Some(&probe)).unwrap();
    let mkv_args: Vec<String> = mkv_cmd
        .get_args()
        .map(|a| a.to_string_lossy().to_string())
        .collect();
    assert!(mkv_args.windows(2).any(|w| w == ["-map", "0:0"]));
    assert!(mkv_args.windows(2).any(|w| w == ["-map", "[out]"]));
    assert!(mkv_args.windows(2).any(|w| w == ["-map", "0:2"]));
    assert!(mkv_args.windows(2).any(|w| w == ["-map", "0:3"]));
    assert!(!mkv_args.windows(2).any(|w| w == ["-map", "0:1"]));
    assert!(mkv_args.windows(2).any(|w| w == ["-c:a:1", "copy"]));
    assert!(mkv_args.windows(2).any(|w| w == ["-c:s:0", "copy"]));

    let mut mp4_cmd = background_command("ffmpeg");
    let mp4_req = ExportDubbedVideoRequest {
        output_path: "out.mp4".into(),
        kept_stream_indices: Some(vec![0, 3]),
        ..Default::default()
    };
    let err = append_video_mux_stream_args(&mut mp4_cmd, &mp4_req, Some(&probe)).unwrap_err();
    assert!(err.contains("cannot be muxed into MP4"));

    assert!(can_stream_copy_dub_audio(
        Path::new("dub.mp3"),
        Path::new("out.mkv")
    ));
    assert!(can_stream_copy_dub_audio(
        Path::new("dub.flac"),
        Path::new("out.mkv")
    ));
    assert!(!can_stream_copy_dub_audio(
        Path::new("dub.flac"),
        Path::new("out.mp4")
    ));
    assert!(can_stream_copy_dub_audio(
        Path::new("dub.m4a"),
        Path::new("out.mp4")
    ));

    let mut direct_cmd = background_command("ffmpeg");
    append_video_mux_stream_args_with_options(&mut direct_cmd, &mkv_req, Some(&probe), true)
        .unwrap();
    let direct_args: Vec<String> = direct_cmd
        .get_args()
        .map(|a| a.to_string_lossy().to_string())
        .collect();
    assert!(direct_args.windows(2).any(|w| w == ["-map", "1:a:0"]));
    assert!(direct_args.windows(2).any(|w| w == ["-c:a:0", "copy"]));
    assert!(!direct_args.windows(2).any(|w| w == ["-c:a:0", "aac"]));
}

#[test]
fn prepare_dub_export_filter_validates_lufs_and_clamps_fade() {
    let dir = tempfile::tempdir().unwrap();
    let clip_file = dir.path().join("line.wav");
    std::fs::write(&clip_file, b"RIFF").unwrap();

    let mut entry = SubtitleEntry::new(
        1,
        "00:00:00,000".into(),
        "00:00:01,500".into(),
        0,
        1500,
        "hi".into(),
    );
    entry.translated_text = "czesc".into();
    entry.is_translated = true;
    entry.audio_file = Some(clip_file.to_string_lossy().to_string());
    entry.audio_duration = Some(1.0);

    let ok_filter = prepare_dub_export_filter(
        &[entry.clone()],
        2.0,
        &DubExportFilterConfig {
            smart_placement: false,
            normalize_loudness: true,
            target_lufs: -14.0,
            max_speedup: None,
            normalize_per_clip: true,
            clip_fade_ms: 999,
            ..Default::default()
        },
    )
    .unwrap();
    assert!(ok_filter.contains("d=0.200"));

    let bad_lufs = prepare_dub_export_filter(
        &[entry],
        2.0,
        &DubExportFilterConfig {
            smart_placement: false,
            normalize_loudness: true,
            target_lufs: -90.0,
            max_speedup: None,
            normalize_per_clip: false,
            clip_fade_ms: 10,
            ..Default::default()
        },
    );
    assert!(bad_lufs.is_err());

    let mut missing_cmd = background_command("__visiglot_nonexistent_ffmpeg_binary__");
    assert!(run_ffmpeg_export_command(&mut missing_cmd, "FFmpeg audio export failed").is_err());

    let nested_out = dir.path().join("nested").join("dub.mp3");
    let prepared = prepare_dub_export_job(
        &nested_out.to_string_lossy(),
        &[],
        Some(3.5),
        "Cannot export",
        &DubExportFilterConfig {
            smart_placement: false,
            normalize_loudness: false,
            target_lufs: -16.0,
            max_speedup: None,
            normalize_per_clip: false,
            clip_fade_ms: 0,
            ..Default::default()
        },
    )
    .unwrap();
    assert!(nested_out.parent().unwrap().is_dir());
    assert!((prepared.total_duration - 3.5).abs() < 0.001);
    assert!(prepared.filter.contains("atrim=duration=3.500"));

    assert_eq!(validate_optional_max_speedup(Some(6.5)).unwrap(), Some(6.5));
    assert!(validate_optional_max_speedup(Some(0.5)).is_err());

    // Smart placement should look ahead past un-dubbed subtitle rows to the next dubbed row
    let clip_a = dir.path().join("a.wav");
    let clip_c = dir.path().join("c.wav");
    std::fs::write(&clip_a, b"RIFF").unwrap();
    std::fs::write(&clip_c, b"RIFF").unwrap();

    let mut row1 = SubtitleEntry::new(
        1,
        "00:00:00,000".into(),
        "00:00:01,000".into(),
        0,
        1000,
        "a".into(),
    );
    row1.audio_file = Some(clip_a.to_string_lossy().to_string());
    row1.audio_duration = Some(1.5);

    let row2_empty = SubtitleEntry::new(
        2,
        "00:00:01,200".into(),
        "00:00:02,000".into(),
        1200,
        2000,
        "[music]".into(),
    );

    let mut row3 = SubtitleEntry::new(
        3,
        "00:00:03,500".into(),
        "00:00:04,500".into(),
        3500,
        4500,
        "c".into(),
    );
    row3.audio_file = Some(clip_c.to_string_lossy().to_string());
    row3.audio_duration = Some(1.0);

    let collected = collect_export_clips(&[row1, row2_empty, row3], 6.0, true).unwrap();
    assert_eq!(collected.len(), 2);
    assert!((collected[0].slot_duration - 3.5).abs() < 0.01);
    assert!((collected[1].slot_duration - 2.5).abs() < 0.01);
}

#[test]
fn read_dubbing_audio_data_url_validates_inputs_and_mime_types() {
    assert_eq!(
        read_dubbing_audio_data_url("   ".to_string()).unwrap_err(),
        "Audio path is empty"
    );

    let dir = tempfile::tempdir().unwrap();
    let dir_err =
        read_dubbing_audio_data_url(dir.path().to_string_lossy().to_string()).unwrap_err();
    assert!(dir_err.contains("Path is not a file"));

    let cases = [
        ("clip.wav", "audio/wav"),
        ("clip.OGG", "audio/ogg"),
        ("clip.flac", "audio/flac"),
        ("clip.m4a", "audio/mp4"),
        ("clip.aac", "audio/mp4"),
        ("clip.webm", "audio/webm"),
        ("clip.mp3", "audio/mpeg"),
        ("clip.bin", "audio/mpeg"),
    ];
    for (name, expected_mime) in cases {
        let file_path = dir.path().join(name);
        std::fs::write(&file_path, b"AB").unwrap();
        let data_url =
            read_dubbing_audio_data_url(file_path.to_string_lossy().to_string()).unwrap();
        assert_eq!(data_url, format!("data:{expected_mime};base64,QUI="));
    }
}

#[test]
fn normalize_audio_ref_key_normalizes_separators_and_prefixes() {
    let key = normalize_audio_ref_key(Path::new(r"\\?\C:\Temp\Audio\Clip.WAV"));
    if cfg!(windows) {
        assert_eq!(key, "c:/temp/audio/clip.wav");
    } else {
        assert_eq!(key, "//?/C:/Temp/Audio/Clip.WAV".replace("//?/", ""));
    }
}

#[test]
fn build_audio_export_filter_handles_empty_concat_and_overlapping_mix() {
    let default_opts = AudioExportFilterOptions {
        target_lufs: None,
        max_speedup: None,
        normalize_per_clip: false,
        clip_fade_ms: 0,
    };

    assert_eq!(
        build_audio_export_filter_with_config(&[], 2.5, default_opts),
        "anullsrc=channel_layout=mono:sample_rate=48000,atrim=duration=2.500,asetpts=PTS-STARTPTS[out]"
    );

    let concat_clips = [AudioExportClip {
        audio_path: PathBuf::from(r"C:\tmp\a.wav"),
        start: 0.5,
        slot_duration: 1.0,
        audio_duration: 0.8,
    }];
    let concat_filter = build_audio_export_filter_with_config(&concat_clips, 2.5, default_opts);
    assert_eq!(
        concat_filter,
        "anullsrc=channel_layout=mono:sample_rate=48000,atrim=duration=0.500,asetpts=PTS-STARTPTS[gap0];\
amovie=filename=C\\\\:/tmp/a.wav,aresample=48000,aformat=sample_rates=48000:channel_layouts=mono,apad,atrim=duration=1.000,asetpts=PTS-STARTPTS[clip1];\
anullsrc=channel_layout=mono:sample_rate=48000,atrim=duration=1.000,asetpts=PTS-STARTPTS[tail2];\
[gap0][clip1][tail2]concat=n=3:v=0:a=1,atrim=duration=2.500,asetpts=PTS-STARTPTS[out]"
    );

    let mix_clips = [
        AudioExportClip {
            audio_path: PathBuf::from("one.wav"),
            start: 0.0,
            slot_duration: 1.5,
            audio_duration: 1.5,
        },
        AudioExportClip {
            audio_path: PathBuf::from("two.wav"),
            start: 0.5,
            slot_duration: 1.0,
            audio_duration: 1.0,
        },
    ];
    let mix_filter = build_audio_export_filter_with_config(&mix_clips, 3.0, default_opts);
    assert_eq!(
        mix_filter,
        "anullsrc=channel_layout=mono:sample_rate=48000,atrim=duration=3.000,asetpts=PTS-STARTPTS[base];\
amovie=filename=one.wav,aresample=48000,aformat=sample_rates=48000:channel_layouts=mono,atrim=duration=1.500,asetpts=PTS-STARTPTS,adelay=0|0[a0];\
amovie=filename=two.wav,aresample=48000,aformat=sample_rates=48000:channel_layouts=mono,atrim=duration=1.000,asetpts=PTS-STARTPTS,adelay=500|500[a1];\
[base][a0][a1]amix=inputs=3:duration=first:dropout_transition=0:normalize=0,atrim=duration=3.000,alimiter=limit=0.95[out]"
    );
}

#[test]
fn export_audio_blocking_exports_wav_and_mp3_via_pipe() {
    let dir = tempfile::tempdir().unwrap();
    let clip_wav = dir.path().join("clip.wav");
    let sr = 24_000;
    let samples: Vec<f32> = (0..sr)
        .map(|i| 0.2 * (std::f32::consts::TAU * 330.0 * (i as f32 / sr as f32)).sin())
        .collect();
    std::fs::write(
        &clip_wav,
        crate::audio::encode_mono_s16le_wav_from_f32(&samples, sr).unwrap(),
    )
    .unwrap();

    let mut entry = SubtitleEntry::new(
        1,
        "00:00:00,200".into(),
        "00:00:01,500".into(),
        200,
        1500,
        "src".into(),
    );
    entry.translated_text = "pl".into();
    entry.is_translated = true;
    entry.audio_file = Some(clip_wav.to_string_lossy().to_string());
    entry.audio_duration = Some(1.0);

    let out_wav = dir.path().join("out.wav");
    export_audio_blocking(
        None,
        ExportDubbedAudioRequest {
            path: out_wav.to_string_lossy().to_string(),
            entries: vec![entry.clone()],
            filter: DubExportFilterConfig::default(),
        },
    )
    .unwrap();
    let wav_bytes = std::fs::read(&out_wav).unwrap();
    let (decoded, out_sr) = crate::audio::decode_wav_to_mono_samples(&wav_bytes).unwrap();
    assert_eq!(out_sr, 48_000);
    assert_eq!(decoded.len(), 48_000 * 1500 / 1000);

    if background_command("ffmpeg")
        .arg("-version")
        .output()
        .is_ok()
    {
        let out_mp3 = dir.path().join("out.mp3");
        export_audio_blocking(
            None,
            ExportDubbedAudioRequest {
                path: out_mp3.to_string_lossy().to_string(),
                entries: vec![entry],
                filter: DubExportFilterConfig::default(),
            },
        )
        .unwrap();
        let mp3_meta = std::fs::metadata(&out_mp3).unwrap();
        assert!(
            mp3_meta.len() > 5_000,
            "Expected non-empty piped MP3 output"
        );
    }
}

#[test]
fn cosine_similarity_handles_identical_orthogonal_and_mismatch() {
    let a = [0.6_f32, 0.8_f32];
    let b = [0.6_f32, 0.8_f32];
    let c = [-0.8_f32, 0.6_f32];
    assert!((cosine_similarity_f32(&a, &b).unwrap() - 1.0).abs() < 1e-5);
    assert!(cosine_similarity_f32(&a, &c).unwrap().abs() < 1e-5);
    assert!(cosine_similarity_f32(&a, &[1.0]).is_err());
}

#[test]
fn audio_export_filter_contract_edges_special_paths_atempo_and_loudnorm() {
    let clips = [AudioExportClip {
        audio_path: PathBuf::from(r"C:\My Clips\[ep,1];line\clip.wav"),
        start: 0.0,
        slot_duration: 1.0,
        audio_duration: 4.5, // forces chained atempo=2.000,atempo=2.000,atempo=1.125
    }];
    let filter = build_audio_export_filter_with_config(
        &clips,
        2.0,
        AudioExportFilterOptions {
            target_lufs: Some(-16.0),
            max_speedup: None,
            normalize_per_clip: true,
            clip_fade_ms: 20,
        },
    );

    assert!(
        !filter.contains("PTS-STARTPTSloudnorm"),
        "asetpts and loudnorm must always be comma-separated: {filter}"
    );
    assert!(
        filter.contains("C\\\\:/My Clips/\\[ep\\,1\\]\\;line/clip.wav"),
        "special filter path characters must be escaped: {filter}"
    );
    assert!(
        filter.contains("atempo=2.000,atempo=2.000,atempo=1.125"),
        "factors above 2.0x must chain atempo stages: {filter}"
    );
    assert!(
        filter.contains("asetpts=PTS-STARTPTS[clip0]"),
        "clip output label must stay separated from asetpts: {filter}"
    );
    assert!(
        filter.ends_with(",loudnorm=I=-16.0:TP=-1.5:LRA=11[out]"),
        "global loudnorm stage must be comma-prefixed before [out]: {filter}"
    );
}

#[test]
fn video_mux_surround_contract_5_1_7_1_and_quad() {
    let base = "[1:a:0]asetpts=PTS-STARTPTS[out]";
    for (channels, layout, expected_bitrate, expected_voice_pan) in [
        (6, Some("5.1(side)"), "384k", "FC=c0"),
        (8, Some("7.1"), "448k", "FC=c0"),
        (4, Some("quad"), "320k", "FL=0.707*c0|FR=0.707*c0"),
    ] {
        let spec =
            resolve_surround_layout_spec(channels, layout).expect("surround spec must resolve");
        assert_eq!(spec.aac_bitrate, expected_bitrate);
        assert_eq!(spec.voice_pan, expected_voice_pan);

        let mix = build_video_mux_filter_with_surround(
            base,
            true,
            "mix",
            0.7,
            Some(1),
            None,
            Some(&spec),
        );
        assert!(mix.contains(&format!("channel_layouts={}", spec.layout)));
        assert!(mix.contains(&format!("pan={}|{}", spec.layout, expected_voice_pan)));
        assert!(mix.contains("[0:1]volume=0.700"));
        assert!(!mix.contains("PTS-STARTPTSloudnorm"));

        let duck = build_video_mux_filter_with_surround(
            base,
            true,
            "duck",
            1.0,
            None,
            Some(60.0),
            Some(&spec),
        );
        assert!(duck.contains("sidechaincompress="));
        assert!(duck.contains(&format!("pan={}|{}", spec.layout, spec.all_channels_pan)));
    }
    assert!(resolve_surround_layout_spec(2, Some("stereo")).is_none());
}
