use super::models::SubtitleEntry;

pub struct DualSubMerger;

impl DualSubMerger {
    pub fn merge_entries(
        entries: &[SubtitleEntry],
        secondary_on_top: bool,
        secondary_scale: u32,
        secondary_alpha: u32,
        line_char_limit: u32,
    ) -> Vec<SubtitleEntry> {
        let alpha_val = (secondary_alpha as f32 * 2.55).round().clamp(0.0, 255.0) as u8;
        let alpha_hex = format!("{:02X}", alpha_val);

        let secondary_style = format!(
            "{{\\fscx{}\\fscy{}\\alpha&H{}&}}",
            secondary_scale, secondary_scale, alpha_hex
        );
        let reset_style = "{\\fscx100\\fscy100\\alpha&H00&}";

        entries
            .iter()
            .map(|entry| {
                let orig_text = Self::wrap_line(&entry.original_text, line_char_limit);
                let trans_text = if entry.is_translated && !entry.translated_text.is_empty() {
                    Self::wrap_line(&entry.translated_text, line_char_limit)
                } else {
                    String::new()
                };

                let merged_text = if trans_text.is_empty() {
                    orig_text
                } else if secondary_on_top {
                    // Secondary (original) styled on top, Main (translated) reset at full size/opacity on bottom
                    format!("{secondary_style}{orig_text}\\N{reset_style}{trans_text}")
                } else {
                    // Main (translated) at full size/opacity on top, Secondary (original) styled on bottom
                    format!("{trans_text}\\N{secondary_style}{orig_text}{reset_style}")
                };

                let mut new_entry = entry.clone();
                new_entry.translated_text = merged_text;
                new_entry.is_translated = true;
                new_entry
            })
            .collect()
    }

    fn wrap_line(text: &str, char_limit: u32) -> String {
        let limit = char_limit as usize;
        if limit == 0 {
            return text.to_string();
        }

        let mut wrapped_paragraphs = Vec::new();
        for paragraph in text.split('\n') {
            if paragraph.chars().count() <= limit {
                wrapped_paragraphs.push(paragraph.to_string());
                continue;
            }
            let words: Vec<&str> = paragraph.split_whitespace().collect();
            let mut lines = Vec::new();
            let mut current_line = String::new();
            let mut current_chars = 0usize;

            for word in words {
                let word_chars = word.chars().count();
                if current_line.is_empty() {
                    current_line.push_str(word);
                    current_chars = word_chars;
                } else if current_chars + 1 + word_chars <= limit {
                    current_line.push(' ');
                    current_line.push_str(word);
                    current_chars += 1 + word_chars;
                } else {
                    lines.push(current_line);
                    current_line = word.to_string();
                    current_chars = word_chars;
                }
            }

            if !current_line.is_empty() {
                lines.push(current_line);
            }
            wrapped_paragraphs.push(lines.join("\n"));
        }

        wrapped_paragraphs.join("\n")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_dual_sub_merger() {
        let mut entry = SubtitleEntry::new(
            1,
            "00:00:01".into(),
            "00:00:03".into(),
            1000,
            3000,
            "Original".into(),
        );
        entry.translated_text = "Przetłumaczone".into();
        entry.is_translated = true;

        let merged_top = DualSubMerger::merge_entries(&[entry.clone()], true, 75, 50, 0);
        assert_eq!(merged_top.len(), 1);
        let top_txt = &merged_top[0].translated_text;
        assert!(
            top_txt.starts_with("{\\fscx75\\fscy75\\alpha&H"),
            "secondary_on_top must style original text first: {top_txt}"
        );
        assert!(
            top_txt.contains("Original\\N{\\fscx100\\fscy100\\alpha&H00&}Przetłumaczone"),
            "main text must be reset on bottom: {top_txt}"
        );
        assert!(
            !top_txt.ends_with("\\N"),
            "must not append trailing empty line: {top_txt}"
        );

        let merged_bottom = DualSubMerger::merge_entries(&[entry], false, 80, 20, 0);
        let bot_txt = &merged_bottom[0].translated_text;
        assert!(
            bot_txt.starts_with("Przetłumaczone\\N{\\fscx80\\fscy80\\alpha&H"),
            "secondary_on_bottom must style original text after main text: {bot_txt}"
        );
        assert!(
            bot_txt.ends_with("Original{\\fscx100\\fscy100\\alpha&H00&}"),
            "must close style cleanly without trailing newline: {bot_txt}"
        );
    }

    #[test]
    fn test_dual_sub_wrap_uses_char_count_and_preserves_newlines() {
        // "Zażółć gęślą" is 12 Unicode chars (17 UTF-8 bytes) -> must NOT wrap at limit 14!
        let mut entry = SubtitleEntry::new(
            1,
            "00:00:01".into(),
            "00:00:03".into(),
            1000,
            3000,
            "Zażółć gęślą\nDruga linia".into(),
        );
        entry.translated_text = "Zażółć gęślą".into();
        entry.is_translated = true;

        let merged = DualSubMerger::merge_entries(&[entry], false, 80, 0, 14);
        assert_eq!(
            merged[0].translated_text,
            "Zażółć gęślą\\N{\\fscx80\\fscy80\\alpha&H00&}Zażółć gęślą\nDruga linia{\\fscx100\\fscy100\\alpha&H00&}"
        );
    }
}
