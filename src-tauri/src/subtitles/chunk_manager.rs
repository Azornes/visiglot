use super::models::SubtitleEntry;
use regex::Regex;

pub struct ChunkManager {
    thinking_re: Regex,
    numbered_line_re: Regex,
    inline_numbered_re: Regex,
}

impl Default for ChunkManager {
    fn default() -> Self {
        Self::new()
    }
}

impl ChunkManager {
    pub fn new() -> Self {
        let thinking_re = Regex::new(
            r"(?i)^(?:(?:my[sś]lano\s+przez|my[sś]la(?:[łl]a?|[łl]o|li)?\s+przez|my[sś]li(?:\s+przez)?|pracuj(?:[aą]|c|[ąa]c)?(?:\s+przez)?|working(?:\s+for)?|thought\s+for|thinking(?:\s+for)?)\s+\d+(?:[.,]\d+)?\s*(?:s|sec|secs|second|seconds|sek|sekund(?:a|y|e)?)\b.*|(?:pracuj(?:[aą]|c|[ąa]c)|thinking|thought|my[sś]l(?:enie|e|ano))\s*\.\.\.*)$"
        ).unwrap();

        let numbered_line_re = Regex::new(r"^\d+\.\s*(.*)$").unwrap();
        let inline_numbered_re = Regex::new(r"(?:^|\s)\d+\.\s*").unwrap();

        Self {
            thinking_re,
            numbered_line_re,
            inline_numbered_re,
        }
    }

    pub fn prepare_numbered(&self, chunk: &[SubtitleEntry]) -> String {
        let mut out = String::new();
        for (i, entry) in chunk.iter().enumerate() {
            let single_line = entry.original_text.replace('\n', " ");
            out.push_str(&format!("{}. {}\n", i + 1, single_line.trim()));
        }
        out
    }

    pub fn prepare_separator(&self, chunk: &[SubtitleEntry], sep: &str) -> String {
        chunk
            .iter()
            .map(|e| e.original_text.replace('\n', " ").trim().to_string())
            .collect::<Vec<String>>()
            .join(sep)
    }

    pub fn sanitize_response(&self, response: &str) -> String {
        response
            .lines()
            .filter(|line| !self.thinking_re.is_match(line.trim()))
            .collect::<Vec<&str>>()
            .join("\n")
    }

    pub fn parse_translation_response(
        &self,
        raw_response: &str,
        expected_count: usize,
    ) -> (bool, Vec<String>, String) {
        let sanitized = self.sanitize_response(raw_response);

        // 1. Try numbered lines: "1. text"
        let mut translations = self.parse_numbered_lines(&sanitized);

        // 2. Try inline numbers: "1. text 2. text"
        if translations.len() != expected_count {
            let inline_trans = self.parse_inline_numbered(&sanitized);
            if inline_trans.len() == expected_count {
                translations = inline_trans;
            }
        }

        // 3. Try separator " ∞ "
        if translations.len() != expected_count && sanitized.contains(" ∞ ") {
            let sep_trans = self.parse_separator(&sanitized, " ∞ ");
            if sep_trans.len() == expected_count {
                translations = sep_trans;
            }
        }

        // 4. Try line-by-line fallback
        if translations.len() != expected_count {
            let line_trans = self.parse_line_by_line(&sanitized);
            if line_trans.len() == expected_count {
                translations = line_trans;
            }
        }

        let actual_count = translations.len();
        if actual_count == expected_count {
            (true, translations, String::new())
        } else {
            (
                false,
                translations,
                format!(
                    "Niezgodność liczby linii: oczekiwano {}, przetłumaczono {}",
                    expected_count, actual_count
                ),
            )
        }
    }

    fn parse_numbered_lines(&self, text: &str) -> Vec<String> {
        let mut results = Vec::new();
        let mut saw_number = false;

        for line in text.lines() {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }

            if let Some(caps) = self.numbered_line_re.captures(trimmed) {
                saw_number = true;
                results.push(caps[1].trim().to_string());
            } else if saw_number && !results.is_empty() {
                // Continuation line
                let last = results.last_mut().unwrap();
                last.push(' ');
                last.push_str(trimmed);
            }
        }

        results
    }

    fn parse_inline_numbered(&self, text: &str) -> Vec<String> {
        let matches: Vec<_> = self.inline_numbered_re.find_iter(text).collect();
        if matches.len() <= 1 {
            return Vec::new();
        }

        let mut results = Vec::new();
        for i in 0..matches.len() {
            let start = matches[i].end();
            let end = if i + 1 < matches.len() {
                matches[i + 1].start()
            } else {
                text.len()
            };

            let seg = text[start..end].trim();
            if !seg.is_empty() {
                results.push(seg.to_string());
            }
        }

        results
    }

    fn parse_separator(&self, text: &str, sep: &str) -> Vec<String> {
        text.split(sep)
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect()
    }

    fn parse_line_by_line(&self, text: &str) -> Vec<String> {
        text.lines()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_filter_thinking_lines() {
        let cm = ChunkManager::new();
        let raw = "Myślano przez 4 sekundy...\n1. Linia pierwsza\n2. Linia druga";
        let (ok, lines, _) = cm.parse_translation_response(raw, 2);
        assert!(ok);
        assert_eq!(lines.len(), 2);
        assert_eq!(lines[0], "Linia pierwsza");
        assert_eq!(lines[1], "Linia druga");
    }

    #[test]
    fn test_inline_numbered_parsing() {
        let cm = ChunkManager::new();
        let raw = "1. Raz 2. Dwa 3. Trzy";
        let (ok, lines, _) = cm.parse_translation_response(raw, 3);
        assert!(ok);
        assert_eq!(lines, vec!["Raz", "Dwa", "Trzy"]);
    }
}
