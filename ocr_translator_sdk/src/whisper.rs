/// Returns canonical 2-letter Whisper language code or None for auto-detect.
pub fn to_whisper_lang(lang: &str) -> Option<&'static str> {
    let clean = lang.trim().to_lowercase();
    if clean == "auto" || clean.is_empty() {
        return None;
    }
    match clean.as_str() {
        "pl" | "pol" | "polish" => Some("pl"),
        "en" | "eng" | "english" => Some("en"),
        "de" | "ger" | "german" => Some("de"),
        "fr" | "fre" | "fra" | "french" => Some("fr"),
        "es" | "spa" | "spanish" => Some("es"),
        "it" | "ita" | "italian" => Some("it"),
        "ja" | "jpn" | "japanese" => Some("ja"),
        "zh" | "chi" | "zho" | "chinese" | "zh-cn" | "zh-tw" => Some("zh"),
        "ko" | "kor" | "korean" => Some("ko"),
        "ru" | "rus" | "russian" => Some("ru"),
        "uk" | "ukr" | "ukrainian" => Some("uk"),
        "cs" | "cze" | "ces" | "czech" => Some("cs"),
        "sk" | "slo" | "slk" | "slovak" => Some("sk"),
        other => {
            if other.len() == 2 {
                match other {
                    "pt" => Some("pt"),
                    "nl" => Some("nl"),
                    "tr" => Some("tr"),
                    "sv" => Some("sv"),
                    "ar" => Some("ar"),
                    "hi" => Some("hi"),
                    _ => None,
                }
            } else {
                None
            }
        }
    }
}

/// Returns the MIME content-type for standard audio extensions.
pub fn audio_mime_type(format: &str) -> &'static str {
    match format.trim().to_lowercase().as_str() {
        "wav" => "audio/wav",
        "mp3" => "audio/mpeg",
        "ogg" => "audio/ogg",
        "webm" => "audio/webm",
        "m4a" => "audio/mp4",
        _ => "application/octet-stream",
    }
}

#[cfg(feature = "whisper_client")]
pub fn execute_whisper_transcription(
    client: &reqwest::blocking::Client,
    endpoint: &str,
    api_key: Option<&str>,
    model: &str,
    audio_bytes: &[u8],
    format: &str,
    lang: &str,
    provider_name: &str,
) -> Result<String, String> {
    use reqwest::blocking::multipart::{Form, Part};
    use serde_json::Value;

    let fmt_str = format.to_lowercase();
    let mime_type = audio_mime_type(&fmt_str);
    let filename = format!("audio.{}", fmt_str);

    let part = Part::bytes(audio_bytes.to_vec())
        .file_name(filename)
        .mime_str(mime_type)
        .map_err(|e| format!("Błąd przygotowania danych audio: {}", e))?;

    let mut form = Form::new()
        .part("file", part)
        .text("model", model.to_string())
        .text("response_format", "json");

    if let Some(w_lang) = to_whisper_lang(lang) {
        form = form.text("language", w_lang.to_string());
    }

    let mut req = client.post(endpoint).multipart(form);
    if let Some(key) = api_key {
        let trimmed = key.trim();
        if !trimmed.is_empty() {
            req = req.bearer_auth(trimmed);
        }
    }

    let resp = req
        .send()
        .map_err(|e| format!("Błąd zapytania {}: {}", provider_name, e))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let err_body = resp.text().unwrap_or_default();
        return Err(format!("{} zwróciło błąd {}: {}", provider_name, status, err_body));
    }

    let json: Value = resp
        .json()
        .map_err(|e| format!("Błąd parsowania odpowiedzi JSON {}: {}", provider_name, e))?;

    if let Some(text) = json.get("text").and_then(|t| t.as_str()) {
        Ok(text.trim().to_string())
    } else {
        Err(format!("Brak pola 'text' w odpowiedzi {}", provider_name))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_to_whisper_lang() {
        assert_eq!(to_whisper_lang("auto"), None);
        assert_eq!(to_whisper_lang(""), None);
        assert_eq!(to_whisper_lang("pl"), Some("pl"));
        assert_eq!(to_whisper_lang("POLISH"), Some("pl"));
        assert_eq!(to_whisper_lang("en"), Some("en"));
        assert_eq!(to_whisper_lang("eng"), Some("en"));
        assert_eq!(to_whisper_lang("zh-cn"), Some("zh"));
    }

    #[test]
    fn test_audio_mime_type() {
        assert_eq!(audio_mime_type("wav"), "audio/wav");
        assert_eq!(audio_mime_type("mp3"), "audio/mpeg");
        assert_eq!(audio_mime_type("ogg"), "audio/ogg");
        assert_eq!(audio_mime_type("webm"), "audio/webm");
        assert_eq!(audio_mime_type("m4a"), "audio/mp4");
        assert_eq!(audio_mime_type("unknown"), "application/octet-stream");
    }
}
