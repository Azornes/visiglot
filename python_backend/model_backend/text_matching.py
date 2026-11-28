from __future__ import annotations

from dataclasses import dataclass
from typing import Any


def normalize_text(value: str) -> str:
    return " ".join(
        "".join(ch if ch.isalnum() or ch.isspace() else " " for ch in value.lower()).split()
    )


def text_similarity(left: str, right: str) -> float:
    left_norm = normalize_text(left)
    right_norm = normalize_text(right)
    if not left_norm or not right_norm:
        return 0.0

    left_words = set(left_norm.split())
    right_words = set(right_norm.split())
    union = left_words | right_words
    jaccard = len(left_words & right_words) / len(union) if union else 0.0
    length_similarity = min(len(left_norm), len(right_norm)) / max(len(left_norm), len(right_norm))
    return (jaccard * 0.7) + (length_similarity * 0.3)


@dataclass
class Match:
    start_offset: int
    end_offset: int
    text: str
    similarity: float


def best_match(expected: str, transcription: str, neighbors: list[dict[str, Any]]) -> tuple[float, Match]:
    expected_similarity = text_similarity(expected, transcription)
    candidates: dict[int, str] = {0: expected}
    for candidate in neighbors:
        text = str(candidate.get("text", "")).strip()
        if text:
            candidates[int(candidate.get("offset", 0))] = text

    offsets = sorted(candidates)
    result = Match(0, 0, expected, expected_similarity)
    for start_index, start_offset in enumerate(offsets):
        for end_offset in offsets[start_index:]:
            if end_offset - start_offset > 2:
                continue
            pieces = []
            valid = True
            for offset in range(start_offset, end_offset + 1):
                if offset not in candidates:
                    valid = False
                    break
                pieces.append(candidates[offset])
            if not valid:
                continue
            candidate_text = " ".join(pieces)
            similarity = text_similarity(candidate_text, transcription)
            if similarity > result.similarity:
                result = Match(start_offset, end_offset, candidate_text, similarity)
    return expected_similarity, result
