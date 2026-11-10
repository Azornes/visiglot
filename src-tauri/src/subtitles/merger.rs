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

        let open_style = format!(
            "\\N{{\\fscx{}\\fscy{}\\alpha&H{}&}}",
            secondary_scale, secondary_scale, alpha_hex
        );
        let close_style = "\\N{\\fscx100\\fscy100\\alpha&H00&}";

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
                    // Secondary (original) on top, Main (translated) on bottom
                    format!(
                        "{}{}{}{}",
                        orig_text, open_style, trans_text, close_style
                    )
                } else {
                    // Main (translated) on top, Secondary (original) on bottom
                    format!(
                        "{}{}{}{}",
                        trans_text, open_style, orig_text, close_style
                    )
                };

                let mut new_entry = entry.clone();
                new_entry.translated_text = merged_text;
                new_entry.is_translated = true;
                new_entry
            })
            .collect()
    }

    fn wrap_line(text: &str, char_limit: u32) -> String {
        if char_limit == 0 || text.len() <= char_limit as usize {
            return text.to_string();
        }

        let words: Vec<&str> = text.split_whitespace().collect();
        let mut lines = Vec::new();
        let mut current_line = String::new();

        for word in words {
            if current_line.is_empty() {
                current_line.push_str(word);
            } else if current_line.len() + 1 + word.len() <= char_limit as usize {
                current_line.push(' ');
                current_line.push_str(word);
            } else {
                lines.push(current_line);
                current_line = word.to_string();
            }
        }

        if !current_line.is_empty() {
            lines.push(current_line);
        }

        lines.join("\n")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_dual_sub_merger() {
        let mut entry = SubtitleEntry::new(1, "00:00:01".into(), "00:00:03".into(), 1000, 3000, "Original".into());
        entry.translated_text = "Przetłumaczone".into();
        entry.is_translated = true;

        let merged = DualSubMerger::merge_entries(&[entry], true, 75, 50, 0);
        assert_eq!(merged.len(), 1);
        assert!(merged[0].translated_text.contains("Original"));
        assert!(merged[0].translated_text.contains("Przetłumaczone"));
        assert!(merged[0].translated_text.contains("\\fscx75\\fscy75"));
    }
}
