pub fn normalize_language_code(lang: &str) -> &'static str {
    match lang.to_lowercase().trim() {
        "auto" | "" | "wykryj" => "auto",
        "polish" | "polski" | "pl" => "pl",
        "english" | "angielski" | "en" => "en",
        "chinese" | "chiński" | "zh" | "zh-cn" | "mandarin" => "zh-CN",
        "japanese" | "japoński" | "ja" => "ja",
        "german" | "niemiecki" | "de" => "de",
        "french" | "francuski" | "fr" => "fr",
        "spanish" | "hiszpański" | "es" => "es",
        "italian" | "włoski" | "it" => "it",
        "russian" | "rosyjski" | "ru" => "ru",
        "ukrainian" | "ukraiński" | "uk" => "uk",
        "korean" | "koreański" | "ko" => "ko",
        "portuguese" | "portugalski" | "pt" => "pt",
        "czech" | "czeski" | "cs" => "cs",
        "dutch" | "holenderski" | "nl" => "nl",
        "turkish" | "turecki" | "tr" => "tr",
        "swedish" | "szwedzki" | "sv" => "sv",
        "arabic" | "arabski" | "ar" => "ar",
        "hindi" | "hi" => "hi",
        _ => "en",
    }
}

pub fn get_available_languages() -> Vec<(&'static str, &'static str)> {
    vec![
        ("auto", "Automatyczne wykrywanie"),
        ("pl", "Polski (Polish)"),
        ("en", "Angielski (English)"),
        ("zh-CN", "Chiński (Chinese)"),
        ("ja", "Japoński (Japanese)"),
        ("de", "Niemiecki (German)"),
        ("fr", "Francuski (French)"),
        ("es", "Hiszpański (Spanish)"),
        ("it", "Włoski (Italian)"),
        ("ru", "Rosyjski (Russian)"),
        ("uk", "Ukraiński (Ukrainian)"),
        ("ko", "Koreański (Korean)"),
        ("pt", "Portugalski (Portuguese)"),
        ("cs", "Czeski (Czech)"),
        ("nl", "Holenderski (Dutch)"),
        ("tr", "Turecki (Turkish)"),
        ("sv", "Szwedzki (Swedish)"),
        ("ar", "Arabski (Arabic)"),
        ("hi", "Hindi"),
    ]
}
