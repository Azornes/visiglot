/// Canonical language normalization and engine adapters.
/// All user-facing interfaces use standard codes:
/// "auto", "pl", "en", "zh", "ja", "ko", "de", "fr", "es", "it", "ru", "uk", "pt", "cs", "nl", "tr", "sv", "ar", "hi"

pub fn normalize_canonical_code(lang: &str) -> &'static str {
    match lang.to_lowercase().trim() {
        "auto" | "" | "wykryj" | "automatyczny" | "auto detect" => "auto",
        "polish" | "polski" | "pl" | "pl-pl" | "pol" => "pl",
        "english" | "angielski" | "en" | "en-us" | "en-gb" | "eng" => "en",
        "chinese" | "chiński" | "zh" | "zh-cn" | "zh-hans" | "zh-hant" | "chi_sim" | "chi_tra" | "mandarin" => "zh",
        "japanese" | "japoński" | "ja" | "ja-jp" | "jpn" => "ja",
        "korean" | "koreański" | "ko" | "ko-kr" | "kor" => "ko",
        "german" | "niemiecki" | "de" | "de-de" | "deu" | "ger" => "de",
        "french" | "francuski" | "fr" | "fr-fr" | "fra" | "fre" => "fr",
        "spanish" | "hiszpański" | "es" | "es-es" | "spa" => "es",
        "italian" | "włoski" | "it" | "it-it" | "ita" => "it",
        "russian" | "rosyjski" | "ru" | "ru-ru" | "rus" => "ru",
        "ukrainian" | "ukraiński" | "uk" | "uk-ua" | "ukr" => "uk",
        "portuguese" | "portugalski" | "pt" | "pt-pt" | "pt-br" | "por" => "pt",
        "czech" | "czeski" | "cs" | "cs-cz" | "ces" | "cze" => "cs",
        "dutch" | "holenderski" | "nl" | "nl-nl" | "nld" | "dut" => "nl",
        "turkish" | "turecki" | "tr" | "tr-tr" | "tur" => "tr",
        "swedish" | "szwedzki" | "sv" | "sv-se" | "swe" => "sv",
        "arabic" | "arabski" | "ar" | "ar-sa" | "ara" => "ar",
        "hindi" | "hi" | "hi-in" | "hin" => "hi",
        _ => "en",
    }
}

// Backward compatibility alias
pub fn normalize_language_code(lang: &str) -> &'static str {
    normalize_canonical_code(lang)
}

/// Natural English name for LLM system prompts (e.g. "Polish", "English", "Simplified Chinese")
pub fn to_english_name(lang: &str) -> &'static str {
    match normalize_canonical_code(lang) {
        "pl" => "Polish",
        "en" => "English",
        "zh" => "Simplified Chinese",
        "ja" => "Japanese",
        "ko" => "Korean",
        "de" => "German",
        "fr" => "French",
        "es" => "Spanish",
        "it" => "Italian",
        "ru" => "Russian",
        "uk" => "Ukrainian",
        "pt" => "Portuguese",
        "cs" => "Czech",
        "nl" => "Dutch",
        "tr" => "Turkish",
        "sv" => "Swedish",
        "ar" => "Arabic",
        "hi" => "Hindi",
        "auto" => "the original source language",
        _ => "English",
    }
}

/// Tesseract OCR language codes (3-letter codes e.g. "pol", "eng", "chi_sim")
pub fn to_tesseract_code(lang: &str) -> &'static str {
    match normalize_canonical_code(lang) {
        "pl" => "pol",
        "en" => "eng",
        "zh" => "chi_sim",
        "ja" => "jpn",
        "ko" => "kor",
        "de" => "deu",
        "fr" => "fra",
        "es" => "spa",
        "it" => "ita",
        "ru" => "rus",
        "uk" => "ukr",
        "pt" => "por",
        "cs" => "ces",
        "nl" => "nld",
        "tr" => "tur",
        "sv" => "swe",
        "ar" => "ara",
        "hi" => "hin",
        "auto" => "eng+pol",
        _ => "eng",
    }
}

/// BCP-47 tag for Windows Media OCR and Web Speech API (e.g. "pl-PL", "en-US")
pub fn to_bcp47_code(lang: &str) -> &'static str {
    match normalize_canonical_code(lang) {
        "pl" => "pl-PL",
        "en" => "en-US",
        "zh" => "zh-CN",
        "ja" => "ja-JP",
        "ko" => "ko-KR",
        "de" => "de-DE",
        "fr" => "fr-FR",
        "es" => "es-ES",
        "it" => "it-IT",
        "ru" => "ru-RU",
        "uk" => "uk-UA",
        "pt" => "pt-PT",
        "cs" => "cs-CZ",
        "nl" => "nl-NL",
        "tr" => "tr-TR",
        "sv" => "sv-SE",
        "ar" => "ar-SA",
        "hi" => "hi-IN",
        "auto" => "",
        _ => "en-US",
    }
}

/// DeepL source language (None when "auto" to let DeepL detect)
pub fn to_deepl_source(lang: &str) -> Option<&'static str> {
    match normalize_canonical_code(lang) {
        "auto" => None,
        "pl" => Some("PL"),
        "en" => Some("EN"),
        "zh" => Some("ZH"),
        "ja" => Some("JA"),
        "ko" => Some("KO"),
        "de" => Some("DE"),
        "fr" => Some("FR"),
        "es" => Some("ES"),
        "it" => Some("IT"),
        "ru" => Some("RU"),
        "uk" => Some("UK"),
        "pt" => Some("PT"),
        "cs" => Some("CS"),
        "nl" => Some("NL"),
        "tr" => Some("TR"),
        "sv" => Some("SV"),
        _ => None,
    }
}

/// DeepL target language (DeepL requires EN-US, PT-PT, ZH-HANS etc.)
pub fn to_deepl_target(lang: &str) -> &'static str {
    match normalize_canonical_code(lang) {
        "pl" => "PL",
        "en" => "EN-US",
        "zh" => "ZH-HANS",
        "ja" => "JA",
        "ko" => "KO",
        "de" => "DE",
        "fr" => "FR",
        "es" => "ES",
        "it" => "IT",
        "ru" => "RU",
        "uk" => "UK",
        "pt" => "PT-PT",
        "cs" => "CS",
        "nl" => "NL",
        "tr" => "TR",
        "sv" => "SV",
        _ => "PL",
    }
}

/// Google Translate language codes
pub fn to_google_code(lang: &str) -> &'static str {
    match normalize_canonical_code(lang) {
        "auto" => "auto",
        "zh" => "zh-CN",
        other => other,
    }
}

/// Whisper API ISO code (None when auto-detect)
pub fn to_whisper_code(lang: &str) -> Option<&'static str> {
    match normalize_canonical_code(lang) {
        "auto" => None,
        other => Some(other),
    }
}

/// Baidu AIP OCR language_type parameter
pub fn to_baidu_ocr_code(lang: &str) -> &'static str {
    match normalize_canonical_code(lang) {
        "zh" => "CHN_ENG",
        "en" => "ENG",
        "ja" => "JAP",
        "ko" => "KOR",
        "fr" => "FRE",
        "es" => "SPA",
        "pt" => "POR",
        "de" => "GER",
        "it" => "ITA",
        "ru" => "RUS",
        _ => "auto_detect",
    }
}

pub fn get_available_languages() -> Vec<(&'static str, &'static str)> {
    vec![
        ("auto", "Automatyczne wykrywanie (Auto)"),
        ("pl", "Polski (Polish)"),
        ("en", "Angielski (English)"),
        ("zh", "Chiński (Chinese)"),
        ("ja", "Japoński (Japanese)"),
        ("ko", "Koreański (Korean)"),
        ("de", "Niemiecki (German)"),
        ("fr", "Francuski (French)"),
        ("es", "Hiszpański (Spanish)"),
        ("it", "Włoski (Italian)"),
        ("ru", "Rosyjski (Russian)"),
        ("uk", "Ukraiński (Ukrainian)"),
        ("pt", "Portugalski (Portuguese)"),
        ("cs", "Czeski (Czech)"),
        ("nl", "Holenderski (Dutch)"),
        ("tr", "Turecki (Turkish)"),
        ("sv", "Szwedzki (Swedish)"),
        ("ar", "Arabski (Arabic)"),
        ("hi", "Hindi"),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_canonical_normalization() {
        assert_eq!(normalize_canonical_code("Polish"), "pl");
        assert_eq!(normalize_canonical_code("polski"), "pl");
        assert_eq!(normalize_canonical_code("pl-PL"), "pl");
        assert_eq!(normalize_canonical_code("English"), "en");
        assert_eq!(normalize_canonical_code("chiński"), "zh");
        assert_eq!(normalize_canonical_code("auto"), "auto");
    }

    #[test]
    fn test_tesseract_adapter() {
        assert_eq!(to_tesseract_code("pl"), "pol");
        assert_eq!(to_tesseract_code("Polish"), "pol");
        assert_eq!(to_tesseract_code("en"), "eng");
        assert_eq!(to_tesseract_code("zh"), "chi_sim");
        assert_eq!(to_tesseract_code("ja"), "jpn");
        assert_eq!(to_tesseract_code("auto"), "eng+pol");
    }

    #[test]
    fn test_bcp47_adapter() {
        assert_eq!(to_bcp47_code("pl"), "pl-PL");
        assert_eq!(to_bcp47_code("en"), "en-US");
        assert_eq!(to_bcp47_code("auto"), "");
    }

    #[test]
    fn test_deepl_adapters() {
        assert_eq!(to_deepl_target("en"), "EN-US");
        assert_eq!(to_deepl_target("pl"), "PL");
        assert_eq!(to_deepl_target("pt"), "PT-PT");
        assert_eq!(to_deepl_source("auto"), None);
        assert_eq!(to_deepl_source("pl"), Some("PL"));
    }

    #[test]
    fn test_english_names_for_llm() {
        assert_eq!(to_english_name("pl"), "Polish");
        assert_eq!(to_english_name("ja"), "Japanese");
        assert_eq!(to_english_name("zh"), "Simplified Chinese");
    }

    #[test]
    fn test_whisper_adapter() {
        assert_eq!(to_whisper_code("auto"), None);
        assert_eq!(to_whisper_code("pl"), Some("pl"));
        assert_eq!(to_whisper_code("Polish"), Some("pl"));
    }
}
