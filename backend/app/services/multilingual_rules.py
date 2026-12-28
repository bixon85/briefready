"""Language-specific ambiguity cues and core capability extraction with exact offsets.

No translation is performed before offsets are calculated. Mixed-language
input is scanned with every supported cue list, so English/Hindi,
English/Marathi, and Romanized Hinglish sentences keep original character offsets.
"""

from __future__ import annotations

import re
import uuid
from typing import Any

VAGUE_CUES: dict[str, tuple[str, ...]] = {
    "en": (
        "fast", "quickly", "modern", "intuitive", "secure", "reliable", "scalable",
        "efficient", "easy", "professional", "affordable", "polished", "engaging", "safe",
        "low cost", "high quality", "user friendly",
    ),
    "hi": (
        "तेज़", "तेज", "जल्दी", "आसान", "सुरक्षित", "भरोसेमंद", "आधुनिक", "अच्छा",
        "कम लागत", "उपयोगकर्ता के अनुकूल", "बढ़िया",
    ),
    "mr": (
        "जलद", "लवकर", "सोपे", "सुरक्षित", "विश्वासार्ह", "आधुनिक", "चांगले",
        "कम खर्च", "वापरकर्ता अनुकूल",
    ),
    "hinglish": (
        "jaldi", "aasan", "surakshit", "accha", "badhiya", "tez", "sasta",
        "bharosemand", "lavkar", "sope",
    ),
}

REMEDIATION = {
    "en": "Define a measurable bound or acceptance test for this wording.",
    "hi": "इस शब्द के लिए मापने योग्य सीमा या स्वीकृति मानदंड निर्धारित करें।",
    "mr": "या शब्दासाठी मोजण्यायोग्य मर्यादा किंवा स्वीकृती निकष ठरवा.",
    "hinglish": "Define a measurable target or acceptance criterion for this wording.",
}

# Multilingual capability rules: (canonical statement, type, category, tuple of exact surface cues)
CAPABILITY_CUES: tuple[tuple[str, str, str, tuple[str, ...]], ...] = (
    ("User login", "feature", "user_auth", ("लॉगिन", "साइन इन", "लॉग इन", "login", "sign in")),
    ("User registration", "feature", "user_auth", ("रजिस्ट्रेशन", "पंजीकरण", "नोंदणी", "register", "signup")),
    ("Online payments", "feature", "payments", ("भुगतान", "पेमेंट", "ऑनलाइन पेमेंट", "पैसे", "payment", "pay online")),
    ("Order management", "feature", "orders", ("ऑर्डर", "ऑर्डरिंग", "order", "orders")),
    ("Product catalog", "feature", "catalog", ("उत्पाद", "प्रोडक्ट्स", "प्रोडक्ट", "उत्पादन", "products")),
    ("Notifications", "feature", "notifications", ("सूचना", "नोटिफिकेशन", "अलर्ट", "सूचनाएं", "notification")),
    ("Search", "feature", "search", ("खोज", "सर्च", "शोध", "search")),
    ("Dashboard", "feature", "feature", ("डैशबोर्ड", "डॅशबोर्ड", "dashboard")),
    ("Reports and analytics", "feature", "feature", ("रिपोर्ट", "विश्लेषण", "अहवाल", "reports", "analytics")),
    ("Chat and messaging", "feature", "feature", ("चैट", "मैसेज", "संदेश", "chat", "messaging")),
    ("Booking and appointments", "feature", "feature", ("बुकिंग", "अपॉइंटमेंट", "आरक्षण", "booking")),
    ("Attendance tracking", "feature", "education", ("उपस्थिति", "अटेंडेंस", "हजेरी", "attendance")),
    ("File uploads", "feature", "feature", ("अपलोड", "फाइल अपलोड", "upload")),
    ("Admin panel", "feature", "feature", ("एडमिन", "प्रशासक", "व्यवस्थापक", "admin")),
)


def analyse(text: str, offset: int = 0, language: str = "en") -> list[dict[str, Any]]:
    languages = (
        ["en", "hi", "mr", "hinglish"]
        if language in {"und", "mixed", "devanagari", "hinglish", ""}
        else ["en", "hinglish"] if language == "latin"
        else [language]
    )
    found: list[dict[str, Any]] = []
    seen: set[tuple[int, int]] = set()
    for lang in languages:
        for cue in VAGUE_CUES.get(lang, ()):
            pattern = re.escape(cue)
            if cue.isascii() and " " not in cue:
                pattern = rf"\b{pattern}\b"
            for match in re.finditer(pattern, text, re.I if cue.isascii() else 0):
                start = offset + match.start()
                end = offset + match.end()
                if (start, end) in seen:
                    continue
                seen.add((start, end))
                found.append({
                    "cue": match.group(0),
                    "category": "vague",
                    "remediation": REMEDIATION.get(lang, REMEDIATION["en"]),
                    "language": lang,
                    "start": start,
                    "end": end,
                })
    return sorted(found, key=lambda item: item["start"])


_OPEN_DECISION_ML = re.compile(
    r"\b(?:decide\s+nahi|final\s+nahi|nahi\s+hua|nahi\s+hui|tay\s+nahi|nakki\s+nahi|tbd|not\s+decided)\b"
    r"|तय\s+नहीं|निश्चित\s+नाही|नक्की\s+नाही|ठरले\s+नाही",
    re.I,
)

_EXCLUSION_ML = re.compile(
    r"([A-Za-z][A-Za-z0-9 _-]{1,40}?)\s+(?:nahi\s+chahiy?e|nahi\s+lagta|nako(?:\s+aahe)?)"
    r"|([^\n.!?।,]{2,40}?)\s+(?:नहीं\s+चाहिए|नको(?:\s+आहे)?)",
    re.I,
)


def extract_exclusions(
    raw_text: str,
    segments: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Extract negative/excluded requirements in Hindi, Marathi, or Hinglish with exact offsets."""
    results: list[dict[str, Any]] = []
    seen: set[str] = set()
    for segment in segments:
        seg_text = segment.get("text", "")
        seg_start = int(segment.get("start", 0))
        seg_id = segment.get("id", "")
        for match in _EXCLUSION_ML.finditer(seg_text):
            target = (match.group(1) or match.group(2) or "").strip(" ,;:-")
            if not target:
                continue
            statement = f"Exclude: {target[:1].upper()}{target[1:]}"
            key = statement.lower()
            if key in seen:
                continue
            exact_quote = seg_text[match.start():match.end()]
            abs_start = seg_start + match.start()
            abs_end = seg_start + match.end()
            if raw_text[abs_start:abs_end] != exact_quote:
                continue
            seen.add(key)
            results.append({
                "id": f"excl_ml_{uuid.uuid4().hex[:8]}",
                "statement": statement,
                "text": statement,
                "type": "exclusion",
                "category": "exclusion",
                "exclusion": True,
                "status": "confirmed",
                "conflict_flag": False,
                "evidence_status": "evidence_backed",
                "quote": exact_quote,
                "start_char": abs_start,
                "end_char": abs_end,
                "quote_found": True,
                "semantic_support": "supported",
                "reason": "Explicitly excluded in source text.",
                "confidence": 0.92,
                "finding_ids": [],
                "evidence": [{
                    "segment_id": seg_id,
                    "quote": exact_quote,
                    "start": abs_start,
                    "end": abs_end,
                    "source": "client_brief",
                }],
                "label": statement,
                "priority": "must",
            })
    return results


def extract_capabilities(
    raw_text: str,
    segments: list[dict[str, Any]],
    language_code: str = "hi",
) -> list[dict[str, Any]]:
    """Extract evidence-backed core requirements from Hindi, Marathi, or Hinglish text."""
    results: list[dict[str, Any]] = []
    seen_statements: set[str] = set()
    for segment in segments:
        seg_text = segment.get("text", "")
        seg_start = int(segment.get("start", 0))
        seg_id = segment.get("id", "")
        is_open_ml = bool(_OPEN_DECISION_ML.search(seg_text))
        is_excl_ml = bool(_EXCLUSION_ML.search(seg_text))
        for statement, req_type, category, cues in CAPABILITY_CUES:
            if statement.lower() in seen_statements:
                continue
            if is_open_ml and category in {"payments", "user_auth"}:
                # "Payment gateway decide nahi hua" is an open decision, not confirmed online payments.
                continue
            if is_excl_ml:
                continue
            for cue in cues:
                # Avoid duplicating plain English rules; only emit ASCII cues in Hinglish/mixed mode.
                if cue.isascii() and language_code not in {"hinglish", "hi", "mr", "devanagari"}:
                    continue
                pattern = rf"\b{re.escape(cue)}\b" if cue.isascii() else re.escape(cue)
                match = re.search(pattern, seg_text, re.I if cue.isascii() else 0)
                if not match:
                    continue
                exact_quote = seg_text[match.start():match.end()]
                abs_start = seg_start + match.start()
                abs_end = seg_start + match.end()
                if raw_text[abs_start:abs_end] != exact_quote:
                    continue
                seen_statements.add(statement.lower())
                results.append({
                    "id": f"ml_{uuid.uuid4().hex[:8]}",
                    "statement": statement,
                    "text": statement,
                    "type": req_type,
                    "category": category,
                    "status": "confirmed",
                    "conflict_flag": False,
                    "evidence_status": "evidence_backed",
                    "quote": exact_quote,
                    "start_char": abs_start,
                    "end_char": abs_end,
                    "quote_found": True,
                    "semantic_support": "supported",
                    "reason": f"Explicitly stated in {language_code} source text.",
                    "confidence": 0.9,
                    "finding_ids": [],
                    "evidence": [{
                        "segment_id": seg_id,
                        "quote": exact_quote,
                        "start": abs_start,
                        "end": abs_end,
                        "source": "client_brief",
                    }],
                    "label": statement,
                    "priority": "should",
                })
                break
    return results
