// Canonical language normalization and engine adapters re-exported from universal SDK.
pub use ocr_translator_sdk::languages::{
    normalize_canonical_code, to_baidu_ocr_code, to_bcp47_code, to_deepl_source, to_deepl_target,
    to_english_name, to_google_code, to_tesseract_code,
};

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
        assert_eq!(ocr_translator_sdk::whisper::to_whisper_lang("auto"), None);
        assert_eq!(ocr_translator_sdk::whisper::to_whisper_lang("pl"), Some("pl"));
        assert_eq!(ocr_translator_sdk::whisper::to_whisper_lang("Polish"), Some("pl"));
    }
}
