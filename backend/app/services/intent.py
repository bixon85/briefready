"""Input router: new project / modification / question / recommendation / insufficient.

The router is deterministic and conservative. It returns a structured intent
with the signals that produced it, so a wrong route can be diagnosed and fixed.
"""

from __future__ import annotations

import re
from typing import Any

QUESTION_START = re.compile(
    r"^\s*(?:what|which|why|how|when|who|where|explain|summari[sz]e|list|tell me|prepare|show me)\b",
    re.I,
)
RECOMMENDATION = re.compile(
    r"\b(?:which architecture|what architecture|which (?:stack|tech stack|framework|database|approach)|"
    r"recommend|suggest|would you|best (?:way|approach|tool)|should we use)\b",
    re.I,
)
MODIFICATION = re.compile(
    r"^\s*(?:also|additionally|please add|add |remove |change |update |instead|the (?:app|application|system|website) (?:should|must) also)\b",
    re.I,
)
# Explicit scope-change wording may appear anywhere in the message, not only at
# the start. "Add a wishlist feature" alone is a new request; "the client has
# now requested an additional view" is a change to an existing baseline.
SCOPE_CHANGE = re.compile(
    r"\b(?:client\s+has\s+(?:now\s+)?(?:requested|asked\s+for)|we\s+now\s+want\s+to\s+add|"
    r"additional\s+(?:feature|view|requirement|page|screen)|(?:client\s+)?(?:changed|changes|modified|updates?)\s+the\s+(?:deadline|timeline|approved\s+scope|original\s+requirement)|"
    r"replace\s+the\s+(?:existing|approved|original)|remove\s+the\s+(?:previously|existing|approved)|"
    r"no\s+longer\s+needs?|update\s+the\s+original\s+requirement|modify\s+the\s+approved\s+scope|"
    r"wants?\s+to\s+change\s+the\s+(?:delivery\s+)?timeline|instead\s+of\s+only)\b",
    re.I,
)
ASK_PREFIX = re.compile(r"^\s*(?:ask briefready|briefready,?|hey briefready)\s*", re.I)

_CHANGE_CONTEXT = re.compile(
    r"\b(?:now|additional|previously|approved|original|existing|instead|no\s+longer|changed|"
    r"modify|modified|replace|remove|update|baseline|also|additionally|please)\b",
    re.I,
)

INSUFFICIENT_PATTERNS = re.compile(
    r"^\s*(?:hi|hello|hey|ok|okay|test|thanks|thank you|\?|a|n/?a)\s*[.!?]*$", re.I
)


def proposed_change_from_text(text: str) -> dict[str, Any] | None:
    """Return a deterministic proposed-change record for modification wording.

    The exact client wording is preserved in ``source_text``; no scope is
    inferred or rewritten. Returns ``None`` for every other intent.
    """
    routed = classify(text)
    if routed["intent"] != "modification":
        return None
    return {
        "source_text": (text or "").strip(),
        "normalized_text": routed["normalized_text"],
        "intent": routed["intent"],
        "status": "proposed",
        "confidence": routed["confidence"],
        "signals": routed["signals"],
    }


def classify(text: str) -> dict[str, Any]:
    original = text or ""
    stripped = ASK_PREFIX.sub("", original).strip()
    signals: list[str] = []

    if INSUFFICIENT_PATTERNS.match(stripped or original.strip()) or len(stripped.strip()) < 3:
        signals.append("too short / greeting / unrelated")
        return {
            "intent": "insufficient",
            "confidence": 0.85,
            "signals": signals,
            "normalized_text": stripped,
            "note": "Not enough project information for a meaningful analysis.",
        }

    is_question = "?" in stripped or bool(QUESTION_START.match(stripped))
    # A request can be phrased as a question ("Can you build us ...?"). Treat
    # build-style questions as new requests, not context questions.
    build_request = re.search(r"\b(?:can|could|would)\s+you\s+(?:build|create|develop|make|add|implement|design)\b", stripped, re.I)
    if is_question:
        signals.append("question form")
        if build_request:
            signals.append("build request phrased as a question")
            intent, confidence = "new_request", 0.85
        elif RECOMMENDATION.search(stripped):
            signals.append("recommendation wording")
            intent = "recommendation"
            confidence = 0.8
        else:
            intent = "question"
            confidence = 0.9
    elif RECOMMENDATION.search(stripped) and len(stripped) < 160:
        signals.append("recommendation wording without project statement")
        intent = "recommendation"
        confidence = 0.7
    elif SCOPE_CHANGE.search(stripped):
        signals.append("explicit scope-change wording")
        intent = "modification"
        confidence = 0.9
    elif MODIFICATION.search(stripped):
        if re.match(r"^\s*add\s", stripped, re.I) and not _CHANGE_CONTEXT.search(stripped):
            signals.append("leading add without change context")
            intent, confidence = "new_request", 0.75
        else:
            signals.append("modification verb at start")
            intent, confidence = "modification", 0.8
    else:
        signals.append("project-like statement")
        intent = "new_request"
        confidence = 0.75

    return {
        "intent": intent,
        "confidence": confidence,
        "signals": signals,
        "normalized_text": stripped,
        "note": "",
    }
