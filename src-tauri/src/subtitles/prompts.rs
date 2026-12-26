use serde::Deserialize;
use std::sync::OnceLock;

const SUBTITLE_PROMPTS_JSON: &str = include_str!("../../../subtitle_prompts.json");

#[derive(Deserialize)]
struct SubtitlePromptTemplates {
    english_polish: String,
    chinese_cultivation: String,
    default_template: String,
}

fn load_templates() -> &'static SubtitlePromptTemplates {
    static TEMPLATES: OnceLock<SubtitlePromptTemplates> = OnceLock::new();
    TEMPLATES.get_or_init(|| {
        serde_json::from_str(SUBTITLE_PROMPTS_JSON)
            .expect("embedded subtitle_prompts.json must be valid JSON")
    })
}

pub struct SubtitlePrompts;

impl SubtitlePrompts {
    pub fn get_prompt(profile: &str, target_lang: &str) -> String {
        let templates = load_templates();
        match profile {
            "english_polish" => templates.english_polish.clone(),
            "chinese_cultivation" => templates.chinese_cultivation.clone(),
            _ => {
                let target_name = crate::translation::languages::to_english_name(target_lang);
                templates
                    .default_template
                    .replace("{target_name}", target_name)
            }
        }
    }

    /// Builds Stage 2/3 reflection + timing-budget adaptation prompt (VideoLingo-style)
    /// so dubbed subtitle lines stay faithful, natural, and within their spoken slot budget.
    pub fn build_reflection_adaptation_prompt(
        entries: &[crate::subtitles::models::SubtitleEntry],
        draft_translations: &[String],
        target_lang: &str,
    ) -> String {
        let target_name = crate::translation::languages::to_english_name(target_lang);
        let mut lines = Vec::with_capacity(entries.len());
        for (idx, (entry, draft)) in entries.iter().zip(draft_translations.iter()).enumerate() {
            let slot_ms = entry.end_ms.saturating_sub(entry.start_ms);
            let slot_sec = (slot_ms as f32) / 1000.0;
            let budget_chars = if slot_ms >= 400 {
                ((slot_sec * 15.0).round() as usize).max(12)
            } else {
                entry.original_text.chars().count().max(20)
            };
            let src = entry.original_text.replace('\n', " ");
            let dst = draft.replace('\n', " ");
            lines.push(format!(
                "{}. [slot={:.1}s, max~{}ch] SRC: {} | DRAFT: {}",
                idx + 1,
                slot_sec,
                budget_chars,
                src,
                dst
            ));
        }

        format!(
            "You are a senior {target_name} dubbing localization editor.\n\
             Perform a Reflect & Timing-Adaptation pass on the draft translations below:\n\
             1. Reflect: fix mistranslations, awkward literal phrasing, and terminology inconsistencies.\n\
             2. Adapt: tighten verbose lines so each translation fits naturally within its spoken slot budget (max~Nch) without losing key meaning.\n\
             3. Strictly preserve exact numbering (1., 2., 3., ...), one translated line per item, and any inline tags like {{\\an8}}.\n\
             Output ONLY the final numbered {target_name} lines, with no commentary.\n\n{}",
            lines.join("\n")
        )
    }
}

#[cfg(test)]
mod tests {
    use super::SubtitlePrompts;

    #[test]
    fn resolves_subtitle_prompts_for_profiles_and_target_languages() {
        let eng_pl = SubtitlePrompts::get_prompt("english_polish", "pl");
        assert!(eng_pl.contains("Just translate the following sentences into Polish."));
        assert!(eng_pl.contains("matching the original line with exact numbering."));
        assert!(eng_pl.contains(
            "1. Hello world\n2. How are you?\nTranslated:\n1. Witaj świecie\n2. Jak się masz?"
        ));

        let cult = SubtitlePrompts::get_prompt("chinese_cultivation", "pl");
        assert!(cult.contains("Just translate the following Mandarin sentences into Polish."));
        assert!(cult.contains("Donghua / Xianxia"));

        let general_pl = SubtitlePrompts::get_prompt("general", "pl");
        assert!(
            general_pl.contains("Translate the following numbered subtitle lines into Polish.")
        );
        assert!(general_pl.contains("Preserve line numbers (e.g. 1., 2., 3.)"));

        let general_ja = SubtitlePrompts::get_prompt("unknown", "ja");
        assert!(
            general_ja.contains("Translate the following numbered subtitle lines into Japanese.")
        );
    }

    #[test]
    fn builds_reflection_adaptation_prompt_with_slot_budgets() {
        let entry = crate::subtitles::models::SubtitleEntry::new(
            0,
            "00:00:01,000".to_string(),
            "00:00:03,000".to_string(),
            1000,
            3000,
            "We need to move right now!".to_string(),
        );
        let prompt = SubtitlePrompts::build_reflection_adaptation_prompt(
            &[entry],
            &["Musimy natychmiast się stąd ruszyć!".to_string()],
            "pl",
        );
        assert!(prompt.contains("Polish"));
        assert!(prompt.contains("1. [slot=2.0s, max~30ch]"));
        assert!(prompt.contains("SRC: We need to move right now!"));
        assert!(prompt.contains("DRAFT: Musimy natychmiast się stąd ruszyć!"));
    }
}
