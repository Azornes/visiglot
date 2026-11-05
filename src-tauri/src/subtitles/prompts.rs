pub struct SubtitlePrompts;

impl SubtitlePrompts {
    pub fn get_prompt(profile: &str, target_lang: &str) -> String {
        match profile {
            "english_polish" => {
                r#"Just translate the following sentences into Polish.
Always put the translated text into the line matching the original line.
Do not merge sentences, always match original lines.
Do not add anything of your own, do not ask, just write the translated text with matching numbering.
For example:
1. Hello world
2. How are you?
Translated:
1. Witaj świecie
2. Jak się masz?"#.to_string()
            }
            "chinese_cultivation" => {
                r#"Just translate the following Mandarin sentences into Polish.
Always put the translated text into the line matching the original line with exact numbering.
Do not merge sentences, always match original lines.
Tekst to napisy z filmu lub serialu o chińskiej kultywacji (Donghua / Xianxia), dlatego postaraj się dobrze tłumaczyć imiona, poziomy kultywacji, techniki, sekty oraz miejsca zgodnie z chińską mitologią.
Format wejściowy i wyjściowy to numerowane linie:
1. [tekst 1]
2. [tekst 2]
Tłumacz wyłącznie treść, bez wstępów ani komentarzy."#.to_string()
            }
            _ => {
                let target_name = crate::translation::languages::to_english_name(target_lang);
                format!(
                    r#"You are a professional subtitle translator.
Translate the following numbered subtitle lines into {}.
Preserve line numbers (e.g. 1., 2., 3.) and line breaks exactly.
Do not merge lines and do not skip any lines.
Output ONLY the numbered translation, without any explanations, conversational text, or prefixes."#,
                    target_name
                )
            }
        }
    }
}
