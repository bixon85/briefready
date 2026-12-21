"""Language-specific ambiguity cues with original-source offsets.

No translation is performed before offsets are calculated. Mixed-language
input is scanned with every supported cue list, so English/Hindi and
English/Marathi sentences can be handled without moving character positions.
"""

from __future__ import annotations

import re
from typing import Any

VAGUE_CUES: dict[str, tuple[str, ...]] = {
    "en": (
        "fast", "quickly", "modern", "intuitive", "secure", "reliable", "scalable",
        "efficient", "easy", "professional", "affordable", "polished", "engaging", "safe",
        "low cost", "high quality", "user friendly",
    ),
    "hi": ("तेज़", "जल्दी", "आसान", "सुरक्षित", "भरोसेमंद", "आधुनिक", "अच्छा", "कम लागत", "उपयोगकर्ता के अनुकूल"),
    "mr": ("जलद", "लवकर", "सोपे", "सुरक्षित", "विश्वासार्ह", "आधुनिक", "चांगले", "कम खर्च", "वापरकर्ता अनुकूल"),
}

REMEDIATION = {
    "en": "Define a measurable bound or acceptance test for this wording.",
    "hi": "इस शब्द के लिए मापने योग्य सीमा या स्वीकृति मानदंड निर्धारित करें।",
    "mr": "या शब्दासाठी मोजण्यायोग्य मर्यादा किंवा स्वीकृती निकष ठरवा.",
}


def analyse(text: str, offset: int = 0, language: str = "en") -> list[dict[str, Any]]:
    languages = (
        ["en", "hi", "mr"]
        if language in {"und", "mixed", "devanagari", ""}
        else ["en"] if language == "latin"
        else [language]
    )
    found: list[dict[str, Any]] = []
    seen: set[tuple[int, int]] = set()
    for lang in languages:
        for cue in VAGUE_CUES.get(lang, ()):
            pattern = re.escape(cue)
            if cue.isascii() and " " not in cue:
                pattern = rf"\b{pattern}\b"
            for match in re.finditer(pattern, text, re.I if lang == "en" else 0):
                start = offset + match.start()
                end = offset + match.end()
                if (start, end) in seen:
                    continue
                seen.add((start, end))
                found.append({
                    "cue": match.group(0),
                    "category": "vague",
                    "remediation": REMEDIATION[lang],
                    "language": lang,
                    "start": start,
                    "end": end,
                })
    return sorted(found, key=lambda item: item["start"])
