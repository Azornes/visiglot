use regex::{Regex, RegexBuilder};

use crate::config::settings::PronunciationRule;
use crate::subtitles::models::{SubtitleEntry, TtsSpeakerSettings};

pub(crate) fn apply_pronunciation_rules(text: &str, rules: &[PronunciationRule]) -> String {
    if rules.is_empty() || text.is_empty() {
        return text.to_string();
    }
    let mut out = text.to_string();
    for rule in rules {
        if !rule.enabled {
            continue;
        }
        let pattern = rule.term.trim();
        if pattern.is_empty() {
            continue;
        }
        let compiled = if rule.is_regex {
            RegexBuilder::new(pattern)
                .case_insensitive(!rule.case_sensitive)
                .build()
        } else {
            RegexBuilder::new(&regex::escape(pattern))
                .case_insensitive(!rule.case_sensitive)
                .build()
        };
        if let Ok(re) = compiled {
            out = re
                .replace_all(&out, regex::NoExpand(rule.spoken.as_str()))
                .into_owned();
        }
    }
    out
}

pub(crate) fn is_polish_target_language(target_language: Option<&str>) -> bool {
    let Some(raw) = target_language else {
        return false;
    };
    let lower = raw.trim().to_ascii_lowercase();
    matches!(lower.as_str(), "pl" | "pol" | "polish" | "polski" | "pl-pl")
}

pub(crate) fn entry_dub_text(entry: &SubtitleEntry, use_translated: bool) -> &str {
    if use_translated && !entry.translated_text.trim().is_empty() {
        entry.translated_text.as_str()
    } else if !entry.original_text.trim().is_empty() {
        entry.original_text.as_str()
    } else {
        entry.translated_text.as_str()
    }
}

pub(crate) fn combine_texts_with_silence_options(
    entries: &[SubtitleEntry],
    silence_seconds: f32,
    clean_text_for_speech: bool,
    expand_polish_text: bool,
    target_language: Option<&str>,
    use_translated: bool,
) -> String {
    let silence_marker = format!(" [silence {:.0}s] ", silence_seconds.max(1.0));
    entries
        .iter()
        .map(|entry| {
            prepare_speech_text_for_language(
                entry_dub_text(entry, use_translated),
                clean_text_for_speech,
                expand_polish_text,
                target_language,
            )
        })
        .collect::<Vec<_>>()
        .join(&silence_marker)
}

pub(crate) fn prepare_speech_text_for_language(
    text: &str,
    clean_text_for_speech: bool,
    expand_polish_text: bool,
    target_language: Option<&str>,
) -> String {
    prepare_speech_text_with_rules(
        text,
        clean_text_for_speech,
        expand_polish_text,
        target_language,
        &[],
    )
}

pub(crate) fn prepare_speech_text_with_rules(
    text: &str,
    clean_text_for_speech: bool,
    expand_polish_text: bool,
    target_language: Option<&str>,
    pronunciation_rules: &[PronunciationRule],
) -> String {
    let pronounced = apply_pronunciation_rules(text, pronunciation_rules);
    let expanded = if expand_polish_text && is_polish_target_language(target_language) {
        expand_polish_text_for_speech(&pronounced)
    } else {
        pronounced
    };
    text_for_speech(&expanded, clean_text_for_speech)
}

pub(crate) fn expand_polish_text_for_speech(text: &str) -> String {
    let mut result = text.to_string();
    let year_re = Regex::new(r"\b(\d{4})\s*r\.").expect("valid year regex");
    result = year_re
        .replace_all(&result, |caps: &regex::Captures| {
            let year: u32 = caps[1].parse().unwrap_or(0);
            format!("{} roku", integer_to_polish_words(year))
        })
        .into_owned();

    let time_re = Regex::new(r"\b(\d{1,2}):(\d{2})\b").expect("valid time regex");
    result = time_re
        .replace_all(&result, |caps: &regex::Captures| {
            let hour: u32 = caps[1].parse().unwrap_or(0);
            let minute: u32 = caps[2].parse().unwrap_or(0);
            if hour > 23 || minute > 59 {
                return caps[0].to_string();
            }
            if minute == 0 {
                format!("godzina {}", integer_to_polish_words(hour))
            } else {
                format!(
                    "{} {}",
                    integer_to_polish_words(hour),
                    integer_to_polish_words(minute)
                )
            }
        })
        .into_owned();

    let unit_rules = [
        (r"(\d+)\s*km/h\b", "kilometrów na godzinę"),
        (r"(\d+)\s*°C\b", "stopni Celsjusza"),
        (r"(\d+)\s*%", "procent"),
        (r"(\d+)\s*zł\b", "złotych"),
        (r"(\d+)\s*kg\b", "kilogramów"),
        (r"(\d+)\s*cm\b", "centymetrów"),
    ];
    for (pattern, spoken_unit) in unit_rules {
        let re = Regex::new(pattern).expect("valid unit regex");
        result = re
            .replace_all(&result, |caps: &regex::Captures| {
                let value: u32 = caps[1].parse().unwrap_or(0);
                format!("{} {spoken_unit}", integer_to_polish_words(value))
            })
            .into_owned();
    }

    let abbr_rules = [
        (r"\bm\.in\.", "między innymi"),
        (r"\bnp\.", "na przykład"),
        (r"\bitd\.", "i tak dalej"),
        (r"\bitp\.", "i tym podobne"),
        (r"\bgodz\.", "godzina"),
        (r"\btys\.", "tysięcy"),
        (r"\bmln\b", "milionów"),
    ];
    for (pattern, replacement) in abbr_rules {
        let re = Regex::new(pattern).expect("valid abbr regex");
        result = re.replace_all(&result, replacement).into_owned();
    }

    let dotted_re = Regex::new(r"\b\d+(?:\.\d+){2,}\b").expect("valid dotted number regex");
    let mut masked_dotted = Vec::new();
    result = dotted_re
        .replace_all(&result, |caps: &regex::Captures| {
            let idx = masked_dotted.len();
            masked_dotted.push(caps[0].to_string());
            format!("\u{0000}DOT{idx}\u{0000}")
        })
        .into_owned();

    result = expand_polish_roman_numerals(&result);
    result = expand_polish_decimals_and_units(&result);

    let number_re = Regex::new(r"\b(\d{1,6})\b").expect("valid integer regex");
    result = number_re
        .replace_all(&result, |caps: &regex::Captures| {
            let value: u32 = caps[1].parse().unwrap_or(0);
            integer_to_polish_words(value)
        })
        .into_owned();

    for (idx, original) in masked_dotted.into_iter().enumerate() {
        result = result.replace(&format!("\u{0000}DOT{idx}\u{0000}"), &original);
    }

    result
}

fn expand_polish_decimals_and_units(text: &str) -> String {
    let mut result = text.to_string();

    let decimal_unit_re = Regex::new(r"\b(\d{1,4})[,\.](\d{1,3})\s*(km/h|km|°C|%|zł|kg|cm)\b?")
        .expect("valid decimal unit regex");
    result = decimal_unit_re
        .replace_all(&result, |caps: &regex::Captures| {
            let spoken_number = polish_decimal_to_words(&caps[1], &caps[2]);
            let spoken_unit = match &caps[3] {
                "km/h" => "kilometrów na godzinę",
                "km" => "kilometra",
                "°C" => "stopnia Celsjusza",
                "%" => "procent",
                "zł" => "złotego",
                "kg" => "kilograma",
                "cm" => "centymetra",
                other => other,
            };
            format!("{spoken_number} {spoken_unit}")
        })
        .into_owned();

    let multi_or_single_decimal_re =
        Regex::new(r"\b\d{1,4}(?:[,\.]\d{1,3})+\b").expect("valid decimal regex");
    multi_or_single_decimal_re
        .replace_all(&result, |caps: &regex::Captures| {
            let raw = &caps[0];
            let sep_count = raw.matches([',', '.']).count();
            if sep_count != 1 {
                return raw.to_string();
            }
            let Some((whole, frac)) = raw.split_once([',', '.']) else {
                return raw.to_string();
            };
            polish_decimal_to_words(whole, frac)
        })
        .into_owned()
}

fn polish_decimal_to_words(whole_str: &str, frac_str: &str) -> String {
    let whole: u32 = whole_str.parse().unwrap_or(0);
    if frac_str == "5" && whole > 0 {
        return format!("{} i pół", integer_to_polish_words(whole));
    }
    let whole_words = integer_to_polish_words(whole);
    let leading_zeros = frac_str.chars().take_while(|&c| c == '0').count();
    let mut frac_parts: Vec<String> = vec!["zero".to_string(); leading_zeros];
    let remainder_str = &frac_str[leading_zeros..];
    if !remainder_str.is_empty() {
        let frac_num: u32 = remainder_str.parse().unwrap_or(0);
        frac_parts.push(integer_to_polish_words(frac_num));
    }
    if frac_parts.is_empty() {
        frac_parts.push("zero".to_string());
    }
    format!("{whole_words} przecinek {}", frac_parts.join(" "))
}

fn expand_polish_roman_numerals(text: &str) -> String {
    let prefix_re = Regex::new(
        r"\b(Rozdział|rozdział|Część|część|cz\.|Tom|tom|Akt|akt|Scena|scena)\s+([IVX]+)\b",
    )
    .expect("valid roman prefix regex");
    let after_prefix = prefix_re
        .replace_all(text, |caps: &regex::Captures| {
            let Some(value) = parse_roman_up_to_39(&caps[2]) else {
                return caps[0].to_string();
            };
            let prefix = &caps[1];
            let feminine = matches!(prefix.to_lowercase().as_str(), "część" | "cz." | "scena");
            let ordinal = polish_ordinal_words(value, feminine, false);
            format!("{prefix} {ordinal}")
        })
        .into_owned();

    let century_re =
        Regex::new(r"\b([IVX]+)\s+(wieku|wiek|w\.)").expect("valid roman century regex");
    century_re
        .replace_all(&after_prefix, |caps: &regex::Captures| {
            let Some(value) = parse_roman_up_to_39(&caps[1]) else {
                return caps[0].to_string();
            };
            let suffix = &caps[2];
            let genitive = suffix == "wieku";
            let ordinal = polish_ordinal_words(value, false, genitive);
            format!("{ordinal} {suffix}")
        })
        .into_owned()
}

fn parse_roman_up_to_39(token: &str) -> Option<u32> {
    if token.is_empty() || !token.chars().all(|c| matches!(c, 'I' | 'V' | 'X')) {
        return None;
    }
    let mut total: i32 = 0;
    let mut prev: i32 = 0;
    for ch in token.chars().rev() {
        let val = match ch {
            'I' => 1,
            'V' => 5,
            'X' => 10,
            _ => return None,
        };
        if val < prev {
            total -= val;
        } else {
            total += val;
            prev = val;
        }
    }
    if (1..=39).contains(&total) {
        Some(total as u32)
    } else {
        None
    }
}

fn polish_ordinal_words(n: u32, feminine: bool, genitive: bool) -> String {
    let (units, tens) = if genitive {
        (
            [
                "",
                "pierwszego",
                "drugiego",
                "trzeciego",
                "czwartego",
                "piątego",
                "szóstego",
                "siódmego",
                "ósmego",
                "dziewiątego",
                "dziesiątego",
                "jedenastego",
                "dwunastego",
                "trzynastego",
                "czternastego",
                "piętnastego",
                "szesnastego",
                "siedemnastego",
                "osiemnastego",
                "dziewiętnastego",
            ],
            ["", "", "dwudziestego", "trzydziestego"],
        )
    } else if feminine {
        (
            [
                "",
                "pierwsza",
                "druga",
                "trzecia",
                "czwarta",
                "piąta",
                "szósta",
                "siódma",
                "ósma",
                "dziewiąta",
                "dziesiąta",
                "jedenasta",
                "dwunasta",
                "trzynasta",
                "czternasta",
                "piętnasta",
                "szesnasta",
                "siedemnasta",
                "osiemnasta",
                "dziewiętnasta",
            ],
            ["", "", "dwudziesta", "trzydziesta"],
        )
    } else {
        (
            [
                "",
                "pierwszy",
                "drugi",
                "trzeci",
                "czwarty",
                "piąty",
                "szósty",
                "siódmy",
                "ósmy",
                "dziewiąty",
                "dziesiąty",
                "jedenasty",
                "dwunasty",
                "trzynasty",
                "czternasty",
                "piętnasty",
                "szesnasty",
                "siedemnasty",
                "osiemnasty",
                "dziewiętnasty",
            ],
            ["", "", "dwudziesty", "trzydziesty"],
        )
    };

    if n < 20 {
        units[n as usize].to_string()
    } else {
        let t = (n / 10) as usize;
        let u = (n % 10) as usize;
        if u == 0 {
            tens[t].to_string()
        } else {
            format!("{} {}", tens[t], units[u])
        }
    }
}

fn integer_to_polish_words(n: u32) -> String {
    if n == 0 {
        return "zero".to_string();
    }
    const UNITS: [&str; 20] = [
        "",
        "jeden",
        "dwa",
        "trzy",
        "cztery",
        "pięć",
        "sześć",
        "siedem",
        "osiem",
        "dziewięć",
        "dziesięć",
        "jedenaście",
        "dwanaście",
        "trzynaście",
        "czternaście",
        "piętnaście",
        "szesnaście",
        "siedemnaście",
        "osiemnaście",
        "dziewiętnaście",
    ];
    const TENS: [&str; 10] = [
        "",
        "",
        "dwadzieścia",
        "trzydzieści",
        "czterdzieści",
        "pięćdziesiąt",
        "sześćdziesiąt",
        "siedemdziesiąt",
        "osiemdziesiąt",
        "dziewięćdziesiąt",
    ];
    const HUNDREDS: [&str; 10] = [
        "",
        "sto",
        "dwieście",
        "trzysta",
        "czterysta",
        "pięćset",
        "sześćset",
        "siedemset",
        "osiemset",
        "dziewięćset",
    ];

    fn under_thousand(val: u32) -> Vec<&'static str> {
        let mut out = Vec::new();
        let h = (val / 100) as usize;
        if h > 0 {
            out.push(HUNDREDS[h]);
        }
        let rem = val % 100;
        if rem > 0 && rem < 20 {
            out.push(UNITS[rem as usize]);
        } else {
            let t = (rem / 10) as usize;
            let u = (rem % 10) as usize;
            if t > 0 {
                out.push(TENS[t]);
            }
            if u > 0 {
                out.push(UNITS[u]);
            }
        }
        out
    }

    let thousands = n / 1000;
    let remainder = n % 1000;
    let mut parts: Vec<&str> = Vec::new();
    if thousands > 0 {
        if thousands == 1 {
            parts.push("tysiąc");
        } else {
            parts.extend(under_thousand(thousands));
            let last_two = thousands % 100;
            let last = thousands % 10;
            if (2..=4).contains(&last) && !(12..=14).contains(&last_two) {
                parts.push("tysiące");
            } else {
                parts.push("tysięcy");
            }
        }
    }
    if remainder > 0 {
        parts.extend(under_thousand(remainder));
    }
    parts.join(" ")
}

pub(crate) fn text_for_speech(text: &str, clean_text_for_speech: bool) -> String {
    if !clean_text_for_speech {
        return text.to_string();
    }

    const ALLOWED_PUNCTUATION: &str = ".,!?;:…-–—()[]'’\"„“”«»";
    let mut cleaned = String::with_capacity(text.len());
    let mut pending_space = false;

    for character in text.chars() {
        if character.is_whitespace() {
            if !cleaned.is_empty() {
                pending_space = true;
            }
            continue;
        }

        let is_speech_character =
            character.is_alphanumeric() || ALLOWED_PUNCTUATION.contains(character);
        if is_speech_character {
            let is_closing_punctuation = matches!(
                character,
                ',' | '.' | '!' | '?' | ';' | ':' | '…' | ')' | ']' | '»' | '”' | '’'
            );
            if pending_space && !cleaned.is_empty() && !is_closing_punctuation {
                cleaned.push(' ');
            }
            cleaned.push(character);
            pending_space = false;
        } else if !cleaned.is_empty() {
            pending_space = true;
        }
    }

    cleaned.trim().to_string()
}

pub(crate) fn build_tts_prompt(text: &str, settings: Option<&TtsSpeakerSettings>) -> String {
    let transcript = format_transcript_for_prompt(text);
    let Some(settings) = settings else {
        return transcript;
    };

    let note = clean_prompt_part(settings.director_note.as_deref());
    let style = note
        .clone()
        .or_else(|| clean_prompt_part(settings.style.as_deref()));
    let pace = clean_prompt_part(settings.pace.as_deref());
    let accent = clean_prompt_part(settings.accent.as_deref());

    if style.is_none() && pace.is_none() && accent.is_none() {
        return transcript;
    }

    let mut director_parts = Vec::new();
    if let Some(style) = style {
        director_parts.push(format!("Style: \"{}\".", style));
    }
    if let Some(pace) = pace {
        director_parts.push(format!("Pace: {}.", sentence_case(&pace)));
    }
    if let Some(accent) = accent {
        director_parts.push(format!("Accent: {}.", sentence_case(&accent)));
    }

    format!(
        "Read the following transcript based on the director's note.\n\n# Director's note\n{}\n\n## Transcript:\n{}",
        director_parts.join(" "),
        transcript
    )
}

fn clean_prompt_part(value: Option<&str>) -> Option<String> {
    value
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(|value| value.trim_end_matches('.').to_string())
}

pub(crate) fn format_transcript_for_prompt(text: &str) -> String {
    let silence_re =
        Regex::new(r"\[silence\s+([0-9]+(?:\.[0-9]+)?)s\]").expect("valid silence regex");
    let mut parts = Vec::new();
    let mut last = 0;

    for captures in silence_re.captures_iter(text) {
        let Some(matched) = captures.get(0) else {
            continue;
        };
        let chunk = text[last..matched.start()].trim();
        if !chunk.is_empty() {
            parts.push(chunk.to_string());
        }

        let duration = captures.get(1).map(|value| value.as_str()).unwrap_or("3");
        parts.push(format!("...[pause={}s][long pause]...", duration));
        last = matched.end();
    }

    let tail = text[last..].trim();
    if !tail.is_empty() {
        parts.push(tail.to_string());
    }

    parts.join("\n\n")
}

fn sentence_case(value: &str) -> String {
    let mut chars = value.chars();
    let Some(first) = chars.next() else {
        return String::new();
    };
    first.to_uppercase().collect::<String>() + chars.as_str()
}

pub(crate) fn format_audiocpp_prompt(text: &str, style: &str) -> String {
    let clean_style = style
        .trim()
        .trim_start_matches('[')
        .trim_end_matches(']')
        .trim();
    if clean_style.is_empty() {
        return text.to_string();
    }
    let trimmed_text = text.trim();
    if trimmed_text.starts_with('[') {
        text.to_string()
    } else {
        format!("[{clean_style}] {trimmed_text}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn polish_expander_runs_only_for_polish_target_language() {
        let input = "W 2026 r. np. o godz. 14:30 było 25%.";
        let pl = prepare_speech_text_for_language(input, true, true, Some("pl"));
        assert!(pl.contains("dwa tysiące dwadzieścia sześć roku"));
        assert!(pl.contains("na przykład"));
        assert!(pl.contains("dwadzieścia pięć procent"));

        let en = prepare_speech_text_for_language(
            "In 2026 at 14:30 it was 25%.",
            true,
            true,
            Some("en"),
        );
        assert_eq!(en, "In 2026 at 14:30 it was 25.");

        let de =
            prepare_speech_text_for_language("Um 14:30 waren es 25%.", true, true, Some("German"));
        assert_eq!(de, "Um 14:30 waren es 25.");

        let unspecified = prepare_speech_text_for_language("25%", true, true, None);
        assert_eq!(unspecified, "25");
    }

    #[test]
    fn format_audiocpp_prompt_prepends_brackets_when_not_present() {
        assert_eq!(
            format_audiocpp_prompt("Dzień dobry.", "male, deep voice"),
            "[male, deep voice] Dzień dobry."
        );
        assert_eq!(
            format_audiocpp_prompt("[whispers] Bądź cicho.", "male, deep voice"),
            "[whispers] Bądź cicho."
        );
    }

    #[test]
    fn entry_dub_text_honors_use_translated_flag() {
        let mut entry = SubtitleEntry::new(
            1,
            "00:00:01,000".to_string(),
            "00:00:03,000".to_string(),
            1000,
            3000,
            "Hello world".to_string(),
        );
        entry.translated_text = "Witaj świecie".to_string();
        entry.is_translated = true;
        assert_eq!(entry_dub_text(&entry, true), "Witaj świecie");
        assert_eq!(entry_dub_text(&entry, false), "Hello world");
    }

    #[test]
    fn pronunciation_rules_apply_literal_and_regex_safely() {
        let rules = vec![
            PronunciationRule {
                id: "1".to_string(),
                term: "C++".to_string(),
                spoken: "C plus plus".to_string(),
                is_regex: false,
                case_sensitive: false,
                enabled: true,
            },
            PronunciationRule {
                id: "2".to_string(),
                term: r"\bAI\b".to_string(),
                spoken: "ej aj".to_string(),
                is_regex: true,
                case_sensitive: true,
                enabled: true,
            },
            PronunciationRule {
                id: "3".to_string(),
                term: "[unclosed".to_string(),
                spoken: "ignored".to_string(),
                is_regex: true,
                case_sensitive: false,
                enabled: true,
            },
            PronunciationRule {
                id: "4".to_string(),
                term: "off".to_string(),
                spoken: "ON".to_string(),
                is_regex: false,
                case_sensitive: false,
                enabled: false,
            },
        ];
        assert_eq!(
            apply_pronunciation_rules("Lubię c++ i AI, off ai.", &rules),
            "Lubię C plus plus i ej aj, off ai."
        );
    }
}
