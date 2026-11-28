use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone)]
pub struct Match {
    pub start_offset: i32,
    pub end_offset: i32,
    pub text: String,
    pub similarity: f32,
}

pub fn normalize_text(value: &str) -> String {
    let cleaned: String = value
        .chars()
        .map(|ch| {
            if ch.is_alphanumeric() || ch.is_whitespace() {
                ch.to_ascii_lowercase()
            } else {
                ' '
            }
        })
        .collect();

    cleaned.split_whitespace().collect::<Vec<_>>().join(" ")
}

pub fn text_similarity(left: &str, right: &str) -> f32 {
    let left_norm = normalize_text(left);
    let right_norm = normalize_text(right);
    if left_norm.is_empty() || right_norm.is_empty() {
        return 0.0;
    }

    let left_words: HashSet<&str> = left_norm.split_whitespace().collect();
    let right_words: HashSet<&str> = right_norm.split_whitespace().collect();
    let union_words: HashSet<&str> = left_words.union(&right_words).copied().collect();
    let intersection_count = left_words.intersection(&right_words).count();

    let jaccard = if !union_words.is_empty() {
        intersection_count as f32 / union_words.len() as f32
    } else {
        0.0
    };

    let len_left = left_norm.chars().count() as f32;
    let len_right = right_norm.chars().count() as f32;
    let length_similarity = len_left.min(len_right) / len_left.max(len_right);

    (jaccard * 0.7) + (length_similarity * 0.3)
}

pub fn best_match(
    expected: &str,
    transcription: &str,
    neighbors: &[serde_json::Value],
) -> (f32, Match) {
    let expected_similarity = text_similarity(expected, transcription);
    let mut candidates: HashMap<i32, String> = HashMap::new();
    candidates.insert(0, expected.to_string());

    for candidate in neighbors {
        let text = candidate
            .get("text")
            .and_then(|t| t.as_str())
            .unwrap_or("")
            .trim();
        if !text.is_empty() {
            let offset = candidate
                .get("offset")
                .and_then(|o| o.as_i64())
                .unwrap_or(0) as i32;
            candidates.insert(offset, text.to_string());
        }
    }

    let mut offsets: Vec<i32> = candidates.keys().copied().collect();
    offsets.sort_unstable();

    let mut result = Match {
        start_offset: 0,
        end_offset: 0,
        text: expected.to_string(),
        similarity: expected_similarity,
    };

    for (start_index, &start_offset) in offsets.iter().enumerate() {
        for &end_offset in &offsets[start_index..] {
            if end_offset - start_offset > 2 {
                continue;
            }
            let mut pieces = Vec::new();
            let mut valid = true;
            for offset in start_offset..=end_offset {
                if let Some(text) = candidates.get(&offset) {
                    pieces.push(text.as_str());
                } else {
                    valid = false;
                    break;
                }
            }
            if !valid {
                continue;
            }
            let candidate_text = pieces.join(" ");
            let similarity = text_similarity(&candidate_text, transcription);
            if similarity > result.similarity {
                result = Match {
                    start_offset,
                    end_offset,
                    text: candidate_text,
                    similarity,
                };
            }
        }
    }

    (expected_similarity, result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_and_computes_similarity() {
        assert_eq!(normalize_text("Hello, World!"), "hello world");
        let sim = text_similarity("Hello world", "hello world");
        assert!((sim - 1.0).abs() < 1e-4);
        let partial = text_similarity("Hello world", "Hello there");
        assert!(partial > 0.3 && partial < 0.9);
    }
}
