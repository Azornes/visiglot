use crate::config::TextCleanSettings;
use regex::Regex;

/// Oczyszcza tekst z artefaktów OCR, powtórzonych znaków, szumu i opcjonalnie stosuje reguły RegEx użytkownika.
pub fn clean_ocr_text(text: &str, settings: &TextCleanSettings) -> String {
    if !settings.enabled {
        return text.trim().to_string();
    }

    let mut result = text.to_string();

    // 1. Normalizacja znaków końca linii i usuwanie pustych linii
    if settings.remove_empty_lines {
        let lines: Vec<&str> = result
            .lines()
            .map(|l| l.trim())
            .filter(|l| !l.is_empty())
            .collect();
        result = lines.join("\n");
    }

    // 2. Usuwanie szumu OCR (samotne linie symboli lub pionowe artefakty)
    if settings.trim_symbols_noise {
        let lines: Vec<String> = result
            .lines()
            .filter_map(|line| {
                let trimmed = line.trim();
                if trimmed.is_empty() {
                    return None;
                }

                // Sprawdź czy linia zawiera wyłącznie luźne symbole lub artefakty OCR (np. "---", "___", "| |", "~~~")
                let is_pure_noise = trimmed.chars().all(|c| {
                    c.is_ascii_punctuation()
                        || c.is_whitespace()
                        || matches!(
                            c,
                            '·' | '•'
                                | '°'
                                | '¬'
                                | '¦'
                                | '§'
                                | '©'
                                | '®'
                                | '™'
                                | '—'
                                | '–'
                                | '…'
                                | '»'
                                | '«'
                                | '丨'
                        )
                });

                if is_pure_noise {
                    None
                } else {
                    // Oczyść też wiodące i kończące kreski pionowe | / ¦ / 丨 będące artefaktem ramek okien
                    // (bez usuwania litery 'l', która psułaby zwykłe słowa typu "line", "love", "ludzie")
                    let stripped = trimmed
                        .trim_start_matches(
                            |c: char| matches!(c, '|' | '¦' | '丨' if trimmed.len() > 3),
                        )
                        .trim_end_matches(
                            |c: char| matches!(c, '|' | '¦' | '丨' if trimmed.len() > 3),
                        )
                        .trim();
                    Some(stripped.to_string())
                }
            })
            .collect();
        result = lines.join("\n");
    }

    // 3. Usuwanie powtórzonych znaków (stuttering np. "aaaaaa" -> "aa", "......" -> "..")
    if settings.remove_duplicate_chars {
        result = collapse_repeated_chars(&result, settings.max_duplicate_chars.max(1) as usize);
    }

    // 4. Usuwanie zewnętrznych nawiasów dialogowych jeśli włączone (np. 【Tekst】 -> Tekst, [Tekst] -> Tekst)
    if settings.remove_dialogue_brackets {
        let trimmed = result.trim();
        if let Some(stripped) = strip_outer_dialogue_brackets(trimmed) {
            result = stripped;
        }
    }

    // 5. Zastosowanie własnych reguł RegEx użytkownika
    for rule in &settings.custom_rules {
        if !rule.enabled || rule.pattern.is_empty() {
            continue;
        }

        if let Ok(re) = Regex::new(&rule.pattern) {
            result = re
                .replace_all(&result, rule.replacement.as_str())
                .to_string();
        }
    }

    result.trim().to_string()
}

/// Redukuje ciągi identycznych znaków dłuższe niż `max_repeats` do długości `max_repeats`.
fn collapse_repeated_chars(input: &str, max_repeats: usize) -> String {
    if input.is_empty() {
        return String::new();
    }

    let mut output = String::with_capacity(input.len());
    let mut current_char: Option<char> = None;
    let mut current_count = 0;

    for ch in input.chars() {
        if Some(ch) == current_char {
            current_count += 1;
        } else {
            current_char = Some(ch);
            current_count = 1;
        }

        if current_count <= max_repeats {
            output.push(ch);
        }
    }

    output
}

/// Usuwa zewnętrzne nawiasy dialogowe często spotykane w grach (np. 【...】, 「...」, 『...』, [...])
fn strip_outer_dialogue_brackets(text: &str) -> Option<String> {
    let pairs = [
        ('【', '】'),
        ('「', '」'),
        ('『', '』'),
        ('［', '］'),
        ('[', ']'),
        ('（', '）'),
        ('(', ')'),
        ('〈', '〉'),
        ('《', '》'),
    ];

    for (open, close) in pairs {
        if text.starts_with(open)
            && text.ends_with(close)
            && text.len() > open.len_utf8() + close.len_utf8()
        {
            // Ensure the opening delimiter matches the final closing delimiter
            // (so "(Attack) and (Defend)" is NOT mangled into "Attack) and (Defend").
            let mut depth = 0usize;
            let mut wraps_whole = true;
            let last_idx = text.char_indices().last().map(|(i, _)| i).unwrap_or(0);
            for (idx, ch) in text.char_indices() {
                if ch == open {
                    depth += 1;
                } else if ch == close {
                    depth = depth.saturating_sub(1);
                    if depth == 0 && idx < last_idx {
                        wraps_whole = false;
                        break;
                    }
                }
            }
            if !wraps_whole || depth != 0 {
                continue;
            }
            let start = open.len_utf8();
            let end = text.len() - close.len_utf8();
            return Some(text[start..end].trim().to_string());
        }
    }

    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::RegexRule;

    #[test]
    fn test_collapse_repeated_chars() {
        assert_eq!(collapse_repeated_chars("aaaaa", 2), "aa");
        assert_eq!(
            collapse_repeated_chars("Hellooooo world!!!!!!", 2),
            "Helloo world!!"
        );
        assert_eq!(collapse_repeated_chars("ああああああ", 2), "ああ");
        assert_eq!(collapse_repeated_chars("abc", 2), "abc");
    }

    #[test]
    fn test_clean_noise_and_stutter() {
        let settings = TextCleanSettings {
            enabled: true,
            remove_duplicate_chars: true,
            max_duplicate_chars: 2,
            trim_symbols_noise: true,
            remove_empty_lines: true,
            remove_dialogue_brackets: false,
            custom_rules: vec![],
        };

        let raw = "\n| ---------\n| Dzień doooobryyy! ------\n| ~~~~\n";
        let cleaned = clean_ocr_text(raw, &settings);
        assert_eq!(cleaned, "Dzień doobryy! --");
    }

    #[test]
    fn test_preserves_leading_lowercase_l() {
        let settings = TextCleanSettings {
            enabled: true,
            remove_duplicate_chars: true,
            max_duplicate_chars: 2,
            trim_symbols_noise: true,
            remove_empty_lines: true,
            remove_dialogue_brackets: false,
            custom_rules: vec![],
        };

        let raw = "  line2\nlove this game\nludzie idą\n| border text |\n";
        let cleaned = clean_ocr_text(raw, &settings);
        assert_eq!(cleaned, "line2\nlove this game\nludzie idą\nborder text");
    }

    #[test]
    fn test_strip_dialogue_brackets() {
        let settings = TextCleanSettings {
            enabled: true,
            remove_duplicate_chars: false,
            max_duplicate_chars: 2,
            trim_symbols_noise: false,
            remove_empty_lines: false,
            remove_dialogue_brackets: true,
            custom_rules: vec![],
        };

        assert_eq!(clean_ocr_text("【Bohater】", &settings), "Bohater");
        assert_eq!(
            clean_ocr_text("「To jest test」", &settings),
            "To jest test"
        );
        assert_eq!(clean_ocr_text("[Player 1]", &settings), "Player 1");
        assert_eq!(
            clean_ocr_text("(hello (world))", &settings),
            "hello (world)"
        );
        // Must NOT strip when the first bracket closes before the end of the line
        assert_eq!(
            clean_ocr_text("(Attack) and (Defend)", &settings),
            "(Attack) and (Defend)"
        );
        assert_eq!(
            clean_ocr_text("[HP 100] [MP 50]", &settings),
            "[HP 100] [MP 50]"
        );
    }

    #[test]
    fn test_custom_regex_rules() {
        let settings = TextCleanSettings {
            enabled: true,
            remove_duplicate_chars: false,
            max_duplicate_chars: 2,
            trim_symbols_noise: false,
            remove_empty_lines: false,
            remove_dialogue_brackets: false,
            custom_rules: vec![
                RegexRule {
                    id: "hp_strip".to_string(),
                    name: "Strip HP".to_string(),
                    pattern: r"HP:\s*\d+/\d+".to_string(),
                    replacement: "".to_string(),
                    enabled: true,
                },
                RegexRule {
                    id: "replace_word".to_string(),
                    name: "Replace foo".to_string(),
                    pattern: r"foo".to_string(),
                    replacement: "bar".to_string(),
                    enabled: true,
                },
            ],
        };

        let text = "Walka rozpoczęta! HP: 100/100 foo walka";
        assert_eq!(
            clean_ocr_text(text, &settings),
            "Walka rozpoczęta!  bar walka"
        );
    }
}
