//! Property-based fuzz/invariant tests for parsers, cleaners, geometry helpers, and OS escapers.

use app_lib::autostart::{escape_desktop_exec_arg, escape_xml_text};
use app_lib::config::TextCleanSettings;
use app_lib::ocr::clean_ocr_text;
use app_lib::screen::unix_snipping::parse_selection_geometry;
use app_lib::subtitles::{AssParser, SrtParser, parse_timestamp_to_ms};
use proptest::prelude::*;

proptest! {
    #![proptest_config(ProptestConfig::with_cases(256))]

    #[test]
    fn subtitle_parsers_and_timestamps_never_panic_on_arbitrary_input(input in "\\PC{0,256}") {
        let _ = AssParser::parse_str(&input);
        let _ = SrtParser::parse_str(&input);
        let _ = parse_timestamp_to_ms(&input);
    }

    #[test]
    fn srt_parser_round_trips_generated_entries(
        h in 0u32..10,
        m in 0u32..60,
        s in 0u32..60,
        ms in 0u32..1000,
        dur_ms in 1u32..30_000,
        text in "[A-Za-z0-9 ,.!?\\-]{1,64}",
    ) {
        let start_ms = ((h * 3600 + m * 60 + s) * 1000 + ms) as u64;
        let end_ms = start_ms + dur_ms as u64;
        let fmt_time = |total: u64| {
            let th = total / 3_600_000;
            let tm = (total % 3_600_000) / 60_000;
            let ts = (total % 60_000) / 1000;
            let tms = total % 1000;
            format!("{th:02}:{tm:02}:{ts:02},{tms:03}")
        };
        let srt = format!("1\n{} --> {}\n{}\n", fmt_time(start_ms), fmt_time(end_ms), text.trim());
        if !text.trim().is_empty() {
            let parsed = SrtParser::parse_str(&srt).expect("generated SRT must parse");
            prop_assert_eq!(parsed.len(), 1);
            prop_assert_eq!(parsed[0].start_ms, start_ms);
            prop_assert_eq!(parsed[0].end_ms, end_ms);
            prop_assert_eq!(&parsed[0].original_text, text.trim());
        }
    }

    #[test]
    fn ass_parser_handles_generated_dialogue_lines(
        h in 0u32..10,
        m in 0u32..60,
        s in 0u32..60,
        cs in 0u32..100,
        text in "[A-Za-z0-9 ,.!?\\-]{1,64}",
    ) {
        let trimmed = text.trim();
        let ass = format!(
            "[Script Info]\nTitle: Test\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,{h}:{m:02}:{s:02}.{cs:02},{h}:{m:02}:{s:02}.{cs:02},Default,,0,0,0,,{{\\an8}}{trimmed}\n"
        );
        let (_, entries) = AssParser::parse_str(&ass).expect("generated ASS must parse");
        prop_assert_eq!(entries.len(), 1);
        prop_assert_eq!(&entries[0].open_style, "{\\an8}");
        prop_assert_eq!(&entries[0].original_text, trimmed);
    }

    #[test]
    fn clean_ocr_text_never_panics_and_trims_output(
        input in "\\PC{0,200}",
        max_dup in 0u32..6,
        remove_empty in any::<bool>(),
        trim_noise in any::<bool>(),
        remove_dup in any::<bool>(),
        remove_brackets in any::<bool>(),
    ) {
        let settings = TextCleanSettings {
            enabled: true,
            remove_empty_lines: remove_empty,
            trim_symbols_noise: trim_noise,
            remove_duplicate_chars: remove_dup,
            max_duplicate_chars: max_dup,
            remove_dialogue_brackets: remove_brackets,
            custom_rules: vec![],
        };
        let cleaned = clean_ocr_text(&input, &settings);
        prop_assert_eq!(cleaned.as_str(), cleaned.trim());
    }

    #[test]
    fn parse_selection_geometry_validates_non_overflowing_positive_bounds(input in "\\PC{0,80}") {
        if let Some(bounds) = parse_selection_geometry(&input) {
            prop_assert!(bounds.width > 0 && bounds.height > 0);
            prop_assert!(bounds.x.checked_add(bounds.width).is_some());
            prop_assert!(bounds.y.checked_add(bounds.height).is_some());
        }
    }

    #[test]
    fn escape_desktop_exec_arg_quotes_and_escapes_special_chars(raw in "\\PC{0,120}") {
        let escaped = escape_desktop_exec_arg(&raw);
        prop_assert!(escaped.starts_with('"') && escaped.ends_with('"'));
        let inner = &escaped[1..escaped.len() - 1];
        let mut chars = inner.chars().peekable();
        while let Some(ch) = chars.next() {
            match ch {
                '\\' => {
                    let next = chars.next();
                    prop_assert!(matches!(next, Some('\\' | '"' | '`' | '$')));
                }
                '%' => {
                    prop_assert_eq!(chars.next(), Some('%'));
                }
                '"' | '`' | '$' => prop_assert!(false, "unescaped special char: {ch}"),
                _ => {}
            }
        }
    }

    #[test]
    fn escape_xml_text_leaves_no_raw_xml_metacharacters(raw in "\\PC{0,120}") {
        let escaped = escape_xml_text(&raw);
        prop_assert!(!escaped.contains('<'));
        prop_assert!(!escaped.contains('>'));
        prop_assert!(!escaped.contains('"'));
        prop_assert!(!escaped.contains('\''));
        // Every '&' must begin one of the 5 standard XML entities.
        let mut rest = escaped.as_str();
        while let Some(idx) = rest.find('&') {
            let tail = &rest[idx..];
            let valid = tail.starts_with("&amp;")
                || tail.starts_with("&lt;")
                || tail.starts_with("&gt;")
                || tail.starts_with("&quot;")
                || tail.starts_with("&apos;");
            prop_assert!(valid, "invalid ampersand sequence in {escaped}");
            rest = &tail[1..];
        }
    }
}
