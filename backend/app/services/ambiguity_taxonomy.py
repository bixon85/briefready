"""Ambiguity taxonomy and longest-match-first cue-span detection.

Attribution: the 8-class taxonomy, 3 quality-defect classes and the cue-span
algorithm are adapted from mansvi22/Ambiguity-Compiler (MIT License,
Copyright (c) 2026 Ambiguity-Compiler Project Contributors, commit
428d0b83f1c656e71b8d3d97fc27cc002abb5980). The implementation here is
rewritten for BriefReady: it returns plain dicts with source offsets rather
than the upstream Pydantic models, and it never runs external models.
See docs/THIRD_PARTY_COMPONENTS.md for the license ledger.
"""

from __future__ import annotations

import re
from typing import Any

# category -> cue phrases. Cues are intentionally conservative: a finding must
# be defensible from the client's actual words.
CUE_LEXICON: dict[str, tuple[str, ...]] = {
    # "manage"/"handle" are only ambiguous when they are not followed by a
    # concrete object or measurable load target (e.g. "manage products",
    # "handle 1000 active students"). The contextual filter below skips those.
    "lexical": ("secure", "appropriate", "proper", "valid", "clean", "handle", "manage", "suitable"),
    "vagueness": ("fast", "quickly", "quick", "user-friendly", "robust", "easy", "scalable", "seamless", "modern", "reliable", "intuitive", "stable"),
    "quantitative": ("large", "many", "few", "several", "minimal", "significant", "a lot of"),
    "temporal": ("soon", "as soon as possible", "asap", "periodically", "immediately", "eventually", "real-time"),
    "referential": ("it", "they", "them", "this", "these", "the former", "the latter"),
    "scope": ("and/or", "all users", "as applicable", "including but not limited to", "etc", "and so on"),
    "conditional": ("if necessary", "when possible", "where appropriate", "as needed", "if required", "subject to"),
    "comparative": ("faster", "better", "higher", "more efficient", "improved", "cheaper", "more accurate"),
}

REMEDIATION: dict[str, str] = {
    "lexical": "Define the term with an explicit standard, protocol or behaviour.",
    "vagueness": "Replace the adjective with a measurable target and threshold.",
    "quantitative": "State an exact number, size or capacity bound.",
    "temporal": "Bind the event to a concrete duration, schedule or deadline.",
    "referential": "Replace the pronoun with the named actor or artefact.",
    "scope": "Enumerate the exact inclusions and exclusions.",
    "conditional": "Specify the trigger condition and the fallback branch.",
    "comparative": "Name the baseline and the required delta.",
}

# Concrete objects after "manage"/"handle" make the wording a normal capability
# statement, not vague language. This keeps contextual ambiguity rather than
# flagging every occurrence of the word.
_CONCRETE_MANAGE = re.compile(
    r"\bmanage\s+(?:the\s+|their\s+|all\s+)?(?:products?|students?|teachers?|users?|accounts?|"
    r"orders?|bookings?|courses?|classes?|inventory|properties|listings?|content|staff|employees?)\b",
    re.I,
)
_CONCRETE_HANDLE = re.compile(
    r"\bhandle\s+(?:\d[\d,]*\s+)?(?:active\s+)?(?:concurrent\s+)?(?:students?|users?|customers?|"
    r"requests?|transactions?|orders?|sessions?)\b",
    re.I,
)
_REFERENTIAL_ARTEFACTS = re.compile(
    r"\b(?:this|that)\s+(?:request|brief|project|document|message|proposal|scope)\b",
    re.I,
)


def _contextually_clear(text: str, cue: str, start: int, end: int) -> bool:
    lowered = cue.lower()
    if lowered in {"manage", "handle"}:
        window = text[max(0, start - 4) : min(len(text), end + 70)]
        if lowered == "manage" and _CONCRETE_MANAGE.search(window):
            return True
        if lowered == "handle" and _CONCRETE_HANDLE.search(window):
            return True
    if lowered in {"this", "that"}:
        window = text[start : min(len(text), end + 20)]
        if _REFERENTIAL_ARTEFACTS.match(window):
            return True
    return False


def find_cue_spans(text: str, offset: int = 0) -> list[dict[str, Any]]:
    """Longest-match-first cue detection with exact character offsets.

    Adapts ``find_cue_spans`` from Ambiguity-Compiler: longer cues win and
    shorter cues fully contained in an existing span are skipped.
    """
    spans: list[dict[str, Any]] = []
    claimed: list[tuple[int, int]] = []
    for category, cues in CUE_LEXICON.items():
        for cue in sorted(cues, key=len, reverse=True):
            pattern = r"\b" + re.escape(cue) + r"\b"
            for match in re.finditer(pattern, text, re.I):
                start, end = match.span()
                if any(s <= start and end <= e for s, e in claimed):
                    continue
                if _contextually_clear(text, cue, start, end):
                    continue
                claimed.append((start, end))
                spans.append(
                    {
                        "cue": match.group(0),
                        "category": category,
                        "start": offset + start,
                        "end": offset + end,
                        "remediation": REMEDIATION[category],
                    }
                )
    return sorted(spans, key=lambda s: s["start"])


def analyse(text: str, offset: int = 0) -> dict[str, Any]:
    spans = find_cue_spans(text, offset)
    categories = sorted({span["category"] for span in spans})
    return {"categories": categories, "spans": spans, "count": len(spans)}
