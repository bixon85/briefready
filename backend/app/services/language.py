"""Lightweight input language/script detection.

This is intentionally deterministic and dependency-free. It reports what the
deterministic English rules can and cannot handle so the UI can disclose the
limitation instead of silently presenting a weak analysis as complete.
"""

from __future__ import annotations

import re
from typing import Any

SCRIPTS: list[tuple[str, str, str]] = [
    ("han", "Chinese (Han)", r"[\u4e00-\u9fff]"),
    ("hiragana", "Japanese", r"[\u3040-\u30ff]"),
    ("hangul", "Korean", r"[\uac00-\ud7af]"),
    ("cyrillic", "Russian/Cyrillic", r"[\u0400-\u04ff]"),
    ("arabic", "Arabic", r"[\u0600-\u06ff]"),
    ("devanagari", "Hindi/Devanagari", r"[\u0900-\u097f]"),
    ("latin", "Latin script", r"[A-Za-z]"),
]

STOPWORDS: dict[str, set[str]] = {
    "es": {"el", "la", "los", "las", "una", "para", "con", "que", "aplicación", "aplicacion", "sitio"},
    "fr": {"le", "la", "les", "une", "pour", "avec", "que", "application", "site"},
    "de": {"der", "die", "das", "eine", "für", "mit", "und", "anwendung", "website"},
    "pt": {"o", "a", "os", "as", "uma", "para", "com", "que", "aplicação", "aplicacao", "site"},
    "zh": {"应用", "网站", "需要", "一个", "用户", "系统"},
    "hi": {"ऐप", "एप्लिकेशन", "वेबसाइट", "उपयोगकर्ता", "चाहिए", "करना", "सिस्टम"},
    "mr": {"अ‍ॅप", "ऍप", "वेबसाइट", "वापरकर्ता", "हवे", "करणे", "सिस्टम"},
}


def detect(text: str) -> dict[str, Any]:
    scripts = [name for code, name, pattern in SCRIPTS if re.search(pattern, text)]
    script_codes = [code for code, _, pattern in SCRIPTS if re.search(pattern, text)]

    code = "und"
    for candidate in ("hi", "mr", "zh", "es", "fr", "de", "pt"):
        if candidate in {"hi", "mr", "zh"}:
            hits = sum(1 for word in STOPWORDS[candidate] if word in text)
        else:
            hits = sum(
                1 for word in STOPWORDS[candidate]
                if re.search(rf"\b{re.escape(word)}\b", text, re.I)
            )
        if hits >= 2:
            code = candidate
            break
    if code == "und" and script_codes:
        code = script_codes[0]

    latin = "latin" in script_codes
    devanagari = "devanagari" in script_codes
    mixed = sum(1 for script in script_codes if script in {"latin", "devanagari", "han", "cyrillic", "arabic"}) > 1
    supported = code in {"en", "latin", "hi", "mr", "devanagari", "und"}
    note = ""
    if code in {"hi", "mr", "devanagari"}:
        note = "Hindi/Marathi ambiguity cues are supported deterministically; extraction still relies on the configured model for full coverage."
    elif not supported:
        note = "Deterministic extraction rules do not cover this language. The request will be analysed with the generic path; an LLM with multilingual capability is recommended."
    elif mixed:
        note = "Mixed-language input detected. Original offsets are preserved; unsupported languages use the generic path."
    return {
        "code": code,
        "scripts": scripts,
        "mixed_language": mixed,
        "deterministic_rules_supported": supported,
        "rules_supported_for": ["en", "hi", "mr"] if supported else [],
        "note": note,
    }
