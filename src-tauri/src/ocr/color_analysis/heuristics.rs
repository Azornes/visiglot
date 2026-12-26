pub fn is_action_or_vote_bar(text: &str) -> bool {
    let lower = text.trim().to_lowercase();
    let keywords = [
        "głosuj",
        "odpowiedz",
        "nagródź",
        "udostępnij",
        "glosuj",
        "nagr6d",
        "udostepnij",
        "vote",
        "reply",
        "share",
        "award",
        "save",
        "hide",
        "report",
        "follow",
    ];
    let match_count = keywords.iter().filter(|&&kw| lower.contains(kw)).count();
    match_count >= 2
        || (match_count >= 1
            && (lower.starts_with("4 ")
                || lower.starts_with('^')
                || lower.contains("odpowiedzi")
                || lower.contains("comments")))
}

pub fn is_user_metadata_header(text: &str) -> bool {
    let lower = text.trim().to_lowercase();
    if lower.contains("temu") || lower.contains("ago") {
        return true;
    }
    // Check for short metadata like "user • 25 min", "OP • 12m", "11h", "2d"
    if text.contains('•') && text.len() < 55 {
        let after_bullet = text.rsplit('•').next().unwrap_or("").trim().to_lowercase();
        if after_bullet.contains("min")
            || after_bullet.contains("godz")
            || after_bullet.contains("dni")
            || after_bullet.split_whitespace().any(|tok| {
                let s = tok.trim_matches(|c: char| !c.is_alphanumeric());
                s.ends_with('h') || s.ends_with('m') || s.ends_with('d') || s.ends_with("min")
            })
        {
            return true;
        }
    }
    false
}

pub fn is_key_value_or_metadata_row(text: &str) -> bool {
    let trimmed = text.trim();
    if let Some(colon_pos) = trimmed.find(':') {
        let key = trimmed[..colon_pos].trim();
        if !key.eq_ignore_ascii_case("http")
            && !key.eq_ignore_ascii_case("https")
            && !key.is_empty()
            && key.len() <= 35
            && !key.contains('.')
            && !key.contains('?')
            && !key.contains('!')
        {
            return true;
        }
    }

    let lower = trimmed.to_lowercase();
    let meta_prefixes = [
        "liczba serii",
        "liczba odcinków",
        "data dodania",
        "rozmiar:",
        "seedów",
        "peerów",
        "pobrano",
        "komentarze",
        "dodał",
        "kategoria:",
        "format:",
        "jakość:",
        "waga:",
        "czas trwania",
        "język:",
        "napisy:",
        "lektor:",
        "dubbing:",
        "reżyseria:",
        "obsada:",
        "rok produkcji",
        "kraj produkcji",
    ];
    for prefix in meta_prefixes {
        if lower.starts_with(prefix) {
            return true;
        }
    }
    false
}
