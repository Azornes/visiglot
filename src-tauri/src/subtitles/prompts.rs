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
}

#[cfg(test)]
mod tests {
    use super::SubtitlePrompts;

    #[test]
    fn resolves_subtitle_prompts_for_profiles_and_target_languages() {
        let eng_pl = SubtitlePrompts::get_prompt("english_polish", "pl");
        assert!(eng_pl.contains("Just translate the following sentences into Polish."));
        assert!(eng_pl.contains("matching the original line with exact numbering."));
        assert!(eng_pl.contains("1. Hello world\n2. How are you?\nTranslated:\n1. Witaj świecie\n2. Jak się masz?"));

        let cult = SubtitlePrompts::get_prompt("chinese_cultivation", "pl");
        assert!(cult.contains("Just translate the following Mandarin sentences into Polish."));
        assert!(cult.contains("Donghua / Xianxia"));

        let general_pl = SubtitlePrompts::get_prompt("general", "pl");
        assert!(general_pl.contains("Translate the following numbered subtitle lines into Polish."));
        assert!(general_pl.contains("Preserve line numbers (e.g. 1., 2., 3.)"));

        let general_ja = SubtitlePrompts::get_prompt("unknown", "ja");
        assert!(general_ja.contains("Translate the following numbered subtitle lines into Japanese."));
    }
}
