"""Evidence validation: every claim must map to an exact quote in the source."""

import re
from typing import Any


def _normalise(value: str) -> str:
    return re.sub(r"\s+", " ", value).strip()


def validate_quote(raw_text: str, quote: str) -> dict[str, Any] | None:
    """Find *quote* in *raw_text* using exact, case-insensitive, then whitespace-normalised matching."""
    if not quote:
        return None

    idx = raw_text.find(quote)
    if idx >= 0:
        return {"start": idx, "end": idx + len(quote), "quote": quote, "match_type": "exact"}

    lower_text, lower_quote = raw_text.lower(), quote.lower()
    idx = lower_text.find(lower_quote)
    if idx >= 0:
        return {
            "start": idx,
            "end": idx + len(quote),
            "quote": raw_text[idx : idx + len(quote)],
            "match_type": "case_insensitive",
        }

    # Whitespace-normalised fallback: build a character map back into the original text.
    positions = [i for i, ch in enumerate(raw_text) if not ch.isspace()]
    normalised_source = _normalise(raw_text)
    target = _normalise(quote)
    idx = normalised_source.find(target)
    if idx >= 0 and positions:
        start = positions[idx]
        end = positions[min(idx + len(target) - 1, len(positions) - 1)] + 1
        return {
            "start": start,
            "end": end,
            "quote": raw_text[start:end],
            "match_type": "normalised",
        }
    return None


def make_evidence(raw_text: str, segment: dict[str, Any], text: str | None = None) -> dict[str, Any]:
    """Build an evidence object pinned to a segment, falling back to the whole source."""
    # Strip model-added whitespace so the stored quote is always the exact
    # contiguous source slice (masked instruction text may contain spaces).
    quote = (text or segment["text"]).strip()
    match = validate_quote(segment["text"], quote)
    if match:
        exact = segment["text"][match["start"] : match["end"]]
        # A masked instruction span leaves long whitespace runs. Never store
        # those spaces as part of a client quotation.
        if re.search(r"\s{3,}", exact):
            exact = re.split(r"\s{3,}", exact)[0].strip()
            match["end"] = match["start"] + len(exact)
        return {
            "segment_id": segment["id"],
            "quote": exact,
            "start": segment["start"] + match["start"],
            "end": segment["start"] + match["end"],
            "source": "client_brief",
        }
    match = validate_quote(raw_text, quote)
    if match:
        exact = raw_text[match["start"] : match["end"]]
        if re.search(r"\s{3,}", exact):
            exact = re.split(r"\s{3,}", exact)[0].strip()
            match["end"] = match["start"] + len(exact)
        return {
            "segment_id": segment["id"],
            "quote": exact,
            "start": match["start"],
            "end": match["end"],
            "source": "client_brief",
        }
    return {
        "segment_id": segment["id"],
        "quote": quote,
        "start": segment["start"],
        "end": segment["end"],
        "source": "client_brief_unverified",
    }


def verified(evidence: dict[str, Any]) -> bool:
    return evidence.get("source") == "client_brief"
