use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SubtitleEntry {
    pub index: usize,
    pub start_time: String,
    pub end_time: String,
    pub start_ms: u64,
    pub end_ms: u64,
    pub original_text: String,
    pub translated_text: String,
    pub is_edited: bool,
    pub is_translated: bool,
    pub open_style: String,
    pub close_style: String,
    pub style_name: String,
}

impl SubtitleEntry {
    pub fn new(
        index: usize,
        start_time: String,
        end_time: String,
        start_ms: u64,
        end_ms: u64,
        original_text: String,
    ) -> Self {
        Self {
            index,
            start_time,
            end_time,
            start_ms,
            end_ms,
            original_text,
            translated_text: String::new(),
            is_edited: false,
            is_translated: false,
            open_style: String::new(),
            close_style: String::new(),
            style_name: "Default".to_string(),
        }
    }

    pub fn display_text(&self, use_translated: bool) -> &str {
        if use_translated && self.is_translated && !self.translated_text.is_empty() {
            &self.translated_text
        } else {
            &self.original_text
        }
    }

    pub fn mark_translated(&mut self, text: String) {
        self.translated_text = text;
        self.is_translated = true;
        self.is_edited = false;
    }

    pub fn mark_edited(&mut self, text: String) {
        self.translated_text = text;
        self.is_translated = true;
        self.is_edited = true;
    }

    pub fn clear_translation(&mut self) {
        self.translated_text.clear();
        self.is_translated = false;
        self.is_edited = false;
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SubtitleProject {
    pub source_file: String,
    pub target_language: String,
    pub chunk_size: usize,
    pub format: String, // "srt", "ass", "ssa"
    pub headers: Vec<String>, // To preserve ASS headers & styles
    pub entries: Vec<SubtitleEntry>,
    #[serde(default)]
    pub origin_video_file: Option<String>,
}

impl SubtitleProject {
    pub fn new(source_file: String, format: String, entries: Vec<SubtitleEntry>) -> Self {
        Self {
            source_file,
            target_language: "Polish".to_string(),
            chunk_size: 50,
            format,
            headers: Vec::new(),
            entries,
            origin_video_file: None,
        }
    }

    pub fn get_progress(&self) -> (usize, usize, f32) {
        let total = self.entries.len();
        if total == 0 {
            return (0, 0, 0.0);
        }
        let translated = self.entries.iter().filter(|e| e.is_translated).count();
        let pct = (translated as f32 / total as f32) * 100.0;
        (translated, total, pct)
    }
}
