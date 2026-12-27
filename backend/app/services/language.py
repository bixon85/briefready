"""Lightweight input language/script detection.

This is intentionally deterministic and dependency-free. It detects scripts,
distinguishes Hindi vs Marathi Devanagari requests, identifies Romanized
Hinglish/Marathi-English text, and reports what deterministic rules cover so
the UI can disclose limitations honestly.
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
    "es": {"el", "la", "los", "las", "una", "para", "con", "que", "aplicación", "aplicacion", "sitio", "necesito", "usuarios"},
    "fr": {"le", "la", "les", "une", "pour", "avec", "que", "application", "site", "besoin", "utilisateurs"},
    "de": {"der", "die", "das", "eine", "für", "mit", "und", "anwendung", "website", "benutzer"},
    "pt": {"o", "a", "os", "as", "uma", "para", "com", "que", "aplicação", "aplicacao", "site", "usuários"},
    "zh": {"应用", "网站", "需要", "一个", "用户", "系统"},
    "mr": {
        "अ‍ॅप", "ऍप", "अॅप", "वेबसाइट", "वापरकर्ता", "वापरकर्ते", "हवे", "हवी", "हवा",
        "करणे", "करू", "आहे", "आहेत", "आणि", "साठी", "मला", "जेथे", "असावे", "बनवा",
        "पाहू", "शकतील", "शकतात", "सोपे", "विश्वासार्ह", "सुरक्षित", "लवकर", "जलद",
    },
    "hi": {
        "ऐप", "एप्लिकेशन", "वेबसाइट", "उपयोगकर्ता", "चाहिए", "करना", "करें", "सकें", "सकते",
        "है", "हैं", "और", "के", "की", "में", "मुझे", "एक", "बनाएं", "बनाना", "जिसमें",
        "जहाँ", "तेज़", "जल्दी", "आसान", "सुरक्षित", "देख", "हो",
    },
    "hinglish": {
        "mujhe", "chahiye", "banana", "banwana", "banani", "karna", "karein", "karenge",
        "sake", "sakte", "hai", "hain", "aur", "mein", "jisme", "jahan", "jala", "jaldi",
        "aasan", "surakshit", "accha", "badhiya", "hona", "wala", "wali", "ke", "liye",
        "mala", "pahije", "ahe", "karaycha", "ani", "lavkar", "sope",
    },
}


def _score_hi_mr(text: str) -> tuple[int, int]:
    """Disambiguate Hindi vs Marathi Devanagari markers."""
    hi_markers = ("है", "हैं", "चाहिए", "बनाएं", "बनाना", "जिसमें", "जहाँ", "सकें", "सकते", "और", "मुझे", "तेज़", "जल्दी", "आसान")
    mr_markers = ("आहे", "आहेत", "हवे", "हवी", "बनवा", "जेथे", "असावे", "पाहू", "शकतील", "शकतात", "आणि", "मला", "अ‍ॅप", "ऍप", "अॅप", "सोपे", "विश्वासार्ह", "लवकर", "जलद")
    hi_score = sum(1 for w in hi_markers if w in text)
    mr_score = sum(1 for w in mr_markers if w in text)
    return hi_score, mr_score


def detect(text: str) -> dict[str, Any]:
    scripts = [name for code, name, pattern in SCRIPTS if re.search(pattern, text)]
    script_codes = [code for code, _, pattern in SCRIPTS if re.search(pattern, text)]

    code = "und"
    devanagari = "devanagari" in script_codes
    latin = "latin" in script_codes

    if devanagari:
        hi_score, mr_score = _score_hi_mr(text)
        if mr_score > hi_score and mr_score >= 1:
            code = "mr"
        elif hi_score > mr_score and hi_score >= 1:
            code = "hi"
        elif hi_score > 0 or mr_score > 0:
            code = "hi" if hi_score >= mr_score else "mr"

    if code == "und":
        for candidate in ("zh", "es", "fr", "de", "pt", "hinglish"):
            if candidate == "zh":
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

    mixed = (
        sum(1 for script in script_codes if script in {"latin", "devanagari", "han", "cyrillic", "arabic"}) > 1
        or code == "hinglish"
    )
    supported = code in {"en", "latin", "hi", "mr", "hinglish", "devanagari", "und"}
    note = ""
    if code in {"hi", "mr", "hinglish", "devanagari"}:
        note = "Hindi/Marathi/Hinglish ambiguity cues and core requirement terms are supported deterministically; an LLM is recommended for full semantic coverage."
    elif not supported:
        note = "Deterministic extraction rules do not cover this language. The request will be analysed with the generic path; an LLM with multilingual capability is recommended."
    elif mixed:
        note = "Mixed-language input detected. Original offsets are preserved; unsupported languages use the generic path."
    return {
        "code": code,
        "scripts": scripts,
        "mixed_language": mixed,
        "deterministic_rules_supported": supported,
        "rules_supported_for": ["en", "hi", "mr", "hinglish"] if supported else [],
        "note": note,
    }
