//! Speech-to-Text text post-processing pipeline:
//! - Fuzzy custom word correction (Levenshtein + Soundex + 1..=3 word n-grams)
//! - Universal and language-gated filler word removal
//! - Stutter collapsing (3+ repeated tokens)
//! - Vocabulary echo hallucination guard
//! - Whitespace and spacing normalization

use std::time::Duration;

use natural::phonetics::soundex;
use regex::Regex;
use std::sync::OnceLock;
use strsim::levenshtein;

use crate::config::settings::LlmSettings;

fn build_match_key(word: &str) -> String {
    word.chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(|c| c.to_lowercase())
        .collect()
}

fn build_ngram(words: &[&str]) -> String {
    words.iter().map(|w| build_match_key(w)).collect::<Vec<_>>().concat()
}

struct CustomWordMatchKey {
    word_index: usize,
    key: String,
}

fn is_supported_fuzzy_key(key: &str) -> bool {
    !key.is_empty() && key.chars().all(|c| c.is_ascii_alphanumeric())
}

fn supports_soundex(key: &str) -> bool {
    !key.is_empty() && key.chars().all(|c| c.is_ascii_alphabetic())
}

fn build_custom_word_match_keys(word: &str, word_index: usize) -> Vec<CustomWordMatchKey> {
    let primary_key = build_match_key(word);
    let mut keys = Vec::with_capacity(2);

    if is_supported_fuzzy_key(&primary_key) {
        keys.push(CustomWordMatchKey {
            word_index,
            key: primary_key.clone(),
        });
    }

    if word.contains('&') {
        let expanded_key = build_match_key(&word.replace('&', " and "));
        if is_supported_fuzzy_key(&expanded_key) && expanded_key != primary_key {
            keys.push(CustomWordMatchKey {
                word_index,
                key: expanded_key,
            });
        }
    }

    keys
}

fn extract_punctuation(word: &str) -> (&str, &str) {
    let prefix_end = word
        .char_indices()
        .find(|(_, c)| c.is_alphanumeric())
        .map(|(index, _)| index)
        .unwrap_or(word.len());
    let suffix_start = word
        .char_indices()
        .rev()
        .find(|(_, c)| c.is_alphanumeric())
        .map(|(index, c)| index + c.len_utf8())
        .unwrap_or(0);

    let prefix = if prefix_end > 0 { &word[..prefix_end] } else { "" };
    let suffix = if suffix_start < word.len() {
        &word[suffix_start..]
    } else {
        ""
    };
    (prefix, suffix)
}

fn preserve_case_pattern(original: &str, replacement: &str) -> String {
    if original.chars().all(|c| c.is_uppercase()) && original.chars().any(|c| c.is_alphabetic()) {
        replacement.to_uppercase()
    } else if original.chars().next().is_some_and(|c| c.is_uppercase()) {
        let mut chars: Vec<char> = replacement.chars().collect();
        if let Some(first) = chars.get_mut(0) {
            *first = first.to_uppercase().next().unwrap_or(*first);
        }
        chars.into_iter().collect()
    } else {
        replacement.to_string()
    }
}

fn find_best_match<'a>(
    candidate: &str,
    custom_words: &'a [String],
    keys: &[CustomWordMatchKey],
    threshold: f64,
) -> Option<(&'a String, f64)> {
    if !is_supported_fuzzy_key(candidate) || candidate.chars().count() > 50 {
        return None;
    }

    let mut best_match: Option<&String> = None;
    let mut best_score = f64::MAX;

    for key in keys {
        let candidate_len = candidate.chars().count();
        let custom_len = key.key.chars().count();
        let len_diff = candidate_len.abs_diff(custom_len) as f64;
        let max_len = candidate_len.max(custom_len) as f64;
        let max_allowed = (max_len * 0.25).max(2.0);
        if len_diff > max_allowed {
            continue;
        }

        let dist = levenshtein(candidate, &key.key);
        let lev_score = if max_len > 0.0 {
            dist as f64 / max_len
        } else {
            1.0
        };

        let phonetic = supports_soundex(candidate)
            && supports_soundex(&key.key)
            && soundex(candidate, &key.key);

        let combined = if phonetic {
            lev_score * 0.3
        } else {
            lev_score
        };

        if combined < threshold && combined < best_score {
            best_match = Some(&custom_words[key.word_index]);
            best_score = combined;
        }
    }

    best_match.map(|m| (m, best_score))
}

/// Applies fuzzy custom-word replacements using Levenshtein + Soundex over 1..=3 word n-grams.
/// Also handles exact case-insensitive Unicode custom words (e.g. Polish diacritics).
pub fn apply_custom_words(text: &str, custom_words: &[String], threshold: f64) -> String {
    if custom_words.is_empty() || text.trim().is_empty() {
        return text.to_string();
    }

    let keys: Vec<CustomWordMatchKey> = custom_words
        .iter()
        .enumerate()
        .flat_map(|(idx, word)| build_custom_word_match_keys(word, idx))
        .collect();

    let unicode_keys: Vec<(String, &String)> = custom_words
        .iter()
        .map(|w| (build_match_key(w), w))
        .filter(|(k, _)| !k.is_empty())
        .collect();

    let words: Vec<&str> = text.split_whitespace().collect();
    let mut result = Vec::with_capacity(words.len());
    let mut i = 0;

    while i < words.len() {
        let mut best_match: Option<(usize, &String, f64)> = None;

        for n in (1..=3).rev() {
            if i + n > words.len() {
                continue;
            }
            let ngram_words = &words[i..i + n];
            if ngram_words[..n.saturating_sub(1)]
                .iter()
                .any(|w| !extract_punctuation(w).1.is_empty())
            {
                continue;
            }
            let ngram = build_ngram(ngram_words);

            if let Some((replacement, score)) = find_best_match(&ngram, custom_words, &keys, threshold) {
                if best_match.as_ref().is_none_or(|(_, _, s)| score < *s) {
                    best_match = Some((n, replacement, score));
                }
            } else if n == 1 {
                // Exact normalized match fallback for non-ASCII terms (e.g. "żółć" / "Łódź")
                if let Some((_, replacement)) = unicode_keys.iter().find(|(k, _)| *k == ngram) {
                    if best_match.is_none() {
                        best_match = Some((1, replacement, 0.0));
                    }
                }
            }
        }

        if let Some((n, replacement, _)) = best_match {
            let ngram_words = &words[i..i + n];
            let (prefix, _) = extract_punctuation(ngram_words[0]);
            let (_, suffix) = extract_punctuation(ngram_words[n - 1]);
            let corrected = preserve_case_pattern(ngram_words[0], replacement);
            result.push(format!("{prefix}{corrected}{suffix}"));
            i += n;
        } else {
            result.push(words[i].to_string());
            i += 1;
        }
    }

    result.join(" ")
}

const UNIVERSAL_FILLER_WORDS: &[&str] = &[
    "uh", "uhm", "umm", "uhh", "uhhh", "ehh", "ehm", "ahm", "hmm", "hm", "mmm", "хм", "ммм", "yyy",
];

fn gated_filler_words_for_language(lang: &str) -> &'static [&'static str] {
    let base = lang
        .trim()
        .to_lowercase()
        .split(['-', '_'])
        .next()
        .unwrap_or("")
        .to_string();

    match base.as_str() {
        "en" | "english" => &["um", "ah", "eh"],
        "de" | "german" => &["äh", "ähm"],
        "fr" | "french" => &["euh"],
        "pl" | "polish" => &["eee", "yy"],
        _ => &[],
    }
}

/// Detects ISO 639-1 language code from transcribed text using `whatlang` + `isolang`
/// when confidence is high enough for safe language-gated filler removal.
pub fn detect_text_language_iso1(text: &str) -> Option<String> {
    if text.trim().chars().count() < 16 {
        return None;
    }
    let info = whatlang::detect(text)?;
    if !info.is_reliable() || info.confidence() < 0.75 {
        return None;
    }
    let iso3 = info.lang().code();
    let language = isolang::Language::from_639_3(iso3)?;
    language.to_639_1().map(str::to_string)
}

/// Whether a segment appended to `kept` would open a sentence: nothing but
/// whitespace so far, or the last visible character ends a sentence.
fn opens_sentence(kept: &str) -> bool {
    kept.trim_end()
        .chars()
        .next_back()
        .is_none_or(|c| matches!(c, '.' | '!' | '?' | '…'))
}

/// Appends `segment` to `kept`. While `capital_owed` is set, the first
/// alphanumeric character of `segment` is uppercased and the debt is settled.
fn push_restoring_capital(kept: &mut String, segment: &str, capital_owed: &mut bool) {
    if *capital_owed
        && let Some((index, first)) = segment.char_indices().find(|(_, c)| c.is_alphanumeric())
    {
        *capital_owed = false;
        kept.push_str(&segment[..index]);
        kept.extend(first.to_uppercase());
        kept.push_str(&segment[index + first.len_utf8()..]);
        return;
    }
    kept.push_str(segment);
}

/// Removes filler words conservatively (universal fillers always, language-specific when
/// language is known or reliably detected via `whatlang`), restoring sentence-initial
/// capitalization when a capitalized filler at a sentence start is deleted.
pub fn remove_filler_words(text: &str, lang: &str) -> String {
    if text.trim().is_empty() {
        return text.to_string();
    }

    let mut fillers: Vec<&str> = UNIVERSAL_FILLER_WORDS.to_vec();
    let effective_lang: Option<String> =
        if !lang.trim().is_empty() && !lang.eq_ignore_ascii_case("auto") {
            Some(lang.to_string())
        } else {
            detect_text_language_iso1(text)
        };
    if let Some(ref l) = effective_lang {
        fillers.extend_from_slice(gated_filler_words_for_language(l));
    }

    let mut filtered = text.to_string();
    for filler in fillers {
        let Ok(pattern) = Regex::new(&format!(r"(?i)\b{}\b[,.]?", regex::escape(filler))) else {
            continue;
        };
        let mut kept = String::with_capacity(filtered.len());
        let mut resume = 0;
        let mut capital_owed = false;

        for m in pattern.find_iter(&filtered) {
            push_restoring_capital(&mut kept, &filtered[resume..m.start()], &mut capital_owed);
            let capitalized = m.as_str().starts_with(char::is_uppercase);
            capital_owed |= capitalized && opens_sentence(&kept);
            resume = m.end();
        }
        push_restoring_capital(&mut kept, &filtered[resume..], &mut capital_owed);
        filtered = kept;
    }

    filtered
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

/// Collapses 3 or more consecutive identical alphabetic words (e.g. "I I I I" -> "I").
pub fn collapse_stutters(text: &str) -> String {
    let words: Vec<&str> = text.split_whitespace().collect();
    if words.is_empty() {
        return text.to_string();
    }

    let mut result = Vec::with_capacity(words.len());
    let mut i = 0;

    while i < words.len() {
        let word = words[i];
        let lower = word.to_lowercase();
        if lower.chars().all(|c| c.is_alphabetic()) {
            let mut count = 1;
            while i + count < words.len() && words[i + count].to_lowercase() == lower {
                count += 1;
            }
            if count >= 3 {
                result.push(word);
                i += count;
            } else {
                result.push(word);
                i += 1;
            }
        } else {
            result.push(word);
            i += 1;
        }
    }

    result.join(" ")
}

/// Normalizes multi-whitespace and stray spaces before punctuation.
pub fn normalize_transcription_output(text: &str) -> String {
    static MULTI_SPACE: OnceLock<Regex> = OnceLock::new();
    static SPACE_BEFORE_PUNCT: OnceLock<Regex> = OnceLock::new();

    let multi = MULTI_SPACE.get_or_init(|| Regex::new(r"\s{2,}").unwrap());
    let punct = SPACE_BEFORE_PUNCT.get_or_init(|| Regex::new(r"\s+([,.!?;:])").unwrap());

    let trimmed = text.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    let collapsed = multi.replace_all(trimmed, " ");
    let cleaned = punct.replace_all(&collapsed, "$1");
    cleaned.trim().to_string()
}

/// Detects when a model echoes the prompted custom vocabulary instead of real speech.
pub fn echoes_vocabulary(text: &str, vocabulary: &[String]) -> bool {
    if vocabulary.len() < 3 || text.trim().is_empty() {
        return false;
    }
    let tokenize = |s: &str| -> Vec<String> {
        s.split(|c: char| !c.is_alphanumeric())
            .filter(|w| !w.is_empty())
            .map(str::to_lowercase)
            .collect()
    };
    let said = tokenize(text);
    if said.is_empty() {
        return false;
    }

    let mut at = 0;
    let mut found = 0;
    let mut covered = 0;
    for term in vocabulary.iter().map(|t| tokenize(t)) {
        if term.is_empty() {
            continue;
        }
        if at + term.len() <= said.len()
            && let Some(offset) = said[at..].windows(term.len()).position(|w| w == term)
        {
            at += offset + term.len();
            found += 1;
            covered += term.len();
        }
    }
    found >= 3 && covered * 4 >= said.len() * 3
}

pub struct PostProcessOptions<'a> {
    pub lang: &'a str,
    pub custom_words: &'a [String],
    pub word_correction_threshold: f64,
    pub custom_words_already_prompted: bool,
    pub filler_word_removal_enabled: bool,
    pub collapse_stutters_enabled: bool,
}

pub fn post_process_text(raw: &str, opts: &PostProcessOptions<'_>) -> String {
    let mut text = raw.to_string();

    if opts.collapse_stutters_enabled {
        text = collapse_stutters(&text);
    }

    if !opts.custom_words.is_empty() && !opts.custom_words_already_prompted {
        text = apply_custom_words(&text, opts.custom_words, opts.word_correction_threshold);
    }

    if opts.filler_word_removal_enabled {
        text = remove_filler_words(&text, opts.lang);
    }

    let normalized = normalize_transcription_output(&text);
    if normalized.chars().any(char::is_alphanumeric) {
        normalized
    } else {
        String::new()
    }
}

fn is_han_char(c: char) -> bool {
    matches!(
        c,
        '\u{3400}'..='\u{4DBF}'
            | '\u{4E00}'..='\u{9FFF}'
            | '\u{F900}'..='\u{FAFF}'
            | '\u{20000}'..='\u{3134F}'
    )
}

fn is_kana_char(c: char) -> bool {
    matches!(
        c,
        '\u{3040}'..='\u{309F}'
            | '\u{30A0}'..='\u{30FA}'
            | '\u{30FC}'..='\u{30FF}'
            | '\u{31F0}'..='\u{31FF}'
            | '\u{FF66}'..='\u{FF9F}'
    )
}

/// Converts Han characters between Simplified and Traditional Chinese using embedded OpenCC tables,
/// leaving Japanese (with kana) and Korean outputs untouched even under mixed transcripts.
pub fn apply_chinese_script(text: &str, lang: &str, mode: &str) -> String {
    use ferrous_opencc::{config::BuiltinConfig, OpenCC};

    let norm_mode = mode.trim().to_ascii_lowercase();
    let target_cfg = match norm_mode.as_str() {
        "simplified" | "zh-hans" | "s" => BuiltinConfig::T2s,
        "traditional" | "zh-hant" | "t" => BuiltinConfig::S2t,
        _ => return text.to_string(),
    };

    let base_lang = lang.trim().split(['-', '_']).next().unwrap_or("");
    if base_lang.eq_ignore_ascii_case("ja")
        || base_lang.eq_ignore_ascii_case("ko")
        || !text.chars().any(is_han_char)
        || text.chars().any(is_kana_char)
    {
        return text.to_string();
    }

    static T2S: OnceLock<Option<OpenCC>> = OnceLock::new();
    static S2T: OnceLock<Option<OpenCC>> = OnceLock::new();

    let cell = match target_cfg {
        BuiltinConfig::T2s => T2S.get_or_init(|| OpenCC::from_config(BuiltinConfig::T2s).ok()),
        _ => S2T.get_or_init(|| OpenCC::from_config(BuiltinConfig::S2t).ok()),
    };

    match cell {
        Some(cc) => cc.convert(text),
        None => text.to_string(),
    }
}

/// Strips leading `<think>...</think>` reasoning blocks and invisible zero-width chars.
pub fn clean_llm_post_process_output(raw: &str) -> String {
    let trimmed = raw.trim_start();
    let without_think = if let Some(rest) = trimmed.strip_prefix("<think>") {
        if let Some(end) = rest.find("</think>") {
            rest[end + "</think>".len()..].trim_start()
        } else {
            raw
        }
    } else {
        raw
    };
    without_think
        .replace(['\u{200B}', '\u{200C}', '\u{200D}', '\u{FEFF}'], "")
        .trim()
        .to_string()
}

/// Optional LLM post-processing pass for dictated text using Visiglot's configured LLM profile.
/// Always falls back cleanly to `transcription` on empty response, missing configuration, or timeout.
pub async fn run_llm_speech_post_process(
    llm: &LlmSettings,
    transcription: &str,
    custom_prompt: &str,
) -> String {
    if transcription.trim().is_empty() {
        return transcription.to_string();
    }

    let raw_url = llm.api_url.trim();
    let base_url = if raw_url.is_empty() {
        "https://api.openai.com/v1"
    } else {
        raw_url.trim_end_matches('/')
    };
    let endpoint = if base_url.ends_with("/chat/completions") {
        base_url.to_string()
    } else {
        format!("{base_url}/chat/completions")
    };
    let model = if llm.model.trim().is_empty() {
        "gpt-4o-mini"
    } else {
        llm.model.trim()
    };

    let is_local = base_url.contains("localhost") || base_url.contains("127.0.0.1");
    if llm.api_key.trim().is_empty() && !is_local {
        return transcription.to_string();
    }

    let system_prompt = if custom_prompt.trim().is_empty() {
        "Clean up the speech-to-text transcription: fix punctuation, capitalization, and obvious grammar errors without changing the meaning, language, or adding commentary. Output only the cleaned text."
    } else {
        custom_prompt.trim()
    };

    let Ok(client) = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .build()
    else {
        return transcription.to_string();
    };

    let mut req = client.post(&endpoint);
    let key = llm.api_key.trim();
    if !key.is_empty() {
        let auth = if key.to_ascii_lowercase().starts_with("bearer ") {
            key.to_string()
        } else {
            format!("Bearer {key}")
        };
        req = req.header("Authorization", auth);
    }

    let payload = serde_json::json!({
        "model": model,
        "messages": [
            { "role": "system", "content": system_prompt },
            { "role": "user", "content": transcription }
        ],
        "temperature": 0.1,
        "max_tokens": llm.max_tokens.clamp(128, 4096),
    });

    let Ok(resp) = req.json(&payload).send().await else {
        return transcription.to_string();
    };
    if !resp.status().is_success() {
        return transcription.to_string();
    }
    let Ok(body) = resp.json::<serde_json::Value>().await else {
        return transcription.to_string();
    };
    let Some(content) = body["choices"][0]["message"]["content"].as_str() else {
        return transcription.to_string();
    };

    let cleaned = clean_llm_post_process_output(content);
    if cleaned.is_empty() {
        transcription.to_string()
    } else {
        cleaned
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn custom_words_corrects_ngram_and_preserves_punctuation() {
        let words = vec!["Visiglot".to_string(), "ChargeBee".to_string()];
        let out = apply_custom_words("Using visi glot and Charge B, works!", &words, 0.45);
        assert_eq!(out, "Using Visiglot and ChargeBee, works!");
    }

    #[test]
    fn custom_words_preserves_capitalization() {
        let words = vec!["tauri".to_string()];
        assert_eq!(apply_custom_words("Tauri", &words, 0.45), "Tauri");
        assert_eq!(apply_custom_words("TAURI", &words, 0.45), "TAURI");
    }

    #[test]
    fn removes_fillers_and_collapses_stutters() {
        let opts = PostProcessOptions {
            lang: "en",
            custom_words: &[],
            word_correction_threshold: 0.45,
            custom_words_already_prompted: false,
            filler_word_removal_enabled: true,
            collapse_stutters_enabled: true,
        };
        let res = post_process_text("uhm I I I I think um this works , nicely .", &opts);
        assert_eq!(res, "I think this works, nicely.");

        let cap = post_process_text("Um, hello world. Uh, second sentence!", &opts);
        assert_eq!(cap, "Hello world. Second sentence!");

        let mid = post_process_text("So, um, I think this works.", &opts);
        assert_eq!(mid, "So, I think this works.");
    }

    #[test]
    fn echoes_vocabulary_detects_prompt_leak() {
        let vocab = vec!["Visiglot".into(), "Tauri".into(), "Silero".into(), "Parakeet".into()];
        assert!(echoes_vocabulary("Visiglot, Tauri, Silero, Parakeet", &vocab));
        assert!(!echoes_vocabulary("I am using Visiglot and Tauri to transcribe audio today", &vocab));
    }

    #[test]
    fn cleans_think_blocks_and_invisible_chars_from_llm_output() {
        assert_eq!(
            clean_llm_post_process_output("<think>reasoning</think>\n\u{200B}Hello, world!\u{FEFF}"),
            "Hello, world!"
        );
    }

    #[test]
    fn whatlang_detects_english_text_for_auto_filler_removal() {
        let out = remove_filler_words(
            "um I really think this speech recognition system works very well today",
            "auto",
        );
        assert_eq!(out, "I really think this speech recognition system works very well today");
    }

    #[test]
    fn converts_chinese_script_and_skips_japanese_with_kana() {
        assert_eq!(apply_chinese_script("繁体字测试", "zh", "traditional"), "繁體字測試");
        assert_eq!(apply_chinese_script("繁體字測試", "zh", "simplified"), "繁体字测试");
        assert_eq!(apply_chinese_script("日本語の漢字", "ja", "simplified"), "日本語の漢字");
        assert_eq!(apply_chinese_script("テスト漢字", "auto", "simplified"), "テスト漢字");
    }
}
