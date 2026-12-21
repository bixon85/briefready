"""Status engine: confirmed / unclear / missing, with a separate conflict flag.

Conflict is never a fourth status. Both quotes are preserved and the item is
left unresolved for human review.
"""

import re
from typing import Any

from app.services.evidence import verified
from app.services.rules import VAGUE_TERMS


def apply_statuses(
    requirements: list[dict[str, Any]], findings: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    by_segment: dict[str, list[str]] = {}
    for finding in findings:
        # Scope-level missing decisions are not tied to a specific requirement;
        # linking them by anchor segment would spam every requirement with the
        # same unrelated clarification chips.
        if finding.get("type") == "missing_decision":
            continue
        for evidence in finding.get("evidence", []):
            by_segment.setdefault(evidence.get("segment_id", ""), []).append(finding["id"])

    for req in requirements:
        linked: set[str] = set()
        for evidence in req.get("evidence", []):
            linked.update(by_segment.get(evidence.get("segment_id", ""), []))
        req["finding_ids"] = sorted(linked)

        linked_findings = [f for f in findings if f["id"] in linked]
        conflicts = [f for f in linked_findings if f["type"] == "conflict"]
        if req.get("nli_contradiction"):
            conflicts = conflicts or [{"id": "nli_contradiction", "type": "conflict"}]
        req["conflict_flag"] = bool(conflicts)

        has_quote = bool(req.get("quote"))
        quote_ok = bool(req.get("evidence")) and all(verified(e) for e in req["evidence"])
        support = req.get("semantic_support", "supported")
        wording = f"{req.get('statement', '')} {req.get('quote') or ''}".lower()
        vague = any(re.search(rf"\b{re.escape(term)}\b", wording) for term in VAGUE_TERMS)

        if not has_quote or req.get("status") == "missing":
            req["status"] = "missing"
            req["reason"] = "Relevant decision not stated by the client — to be confirmed."
        elif conflicts:
            req["status"] = "unclear"
            req["reason"] = "Two statements disagree; both quotes preserved, left unresolved."
        elif vague:
            req["status"] = "unclear"
            req["reason"] = "Subjective or unmeasurable wording — clarification required."
        elif not quote_ok or support in {"weak", "unsupported"}:
            req["status"] = "unclear"
            req["reason"] = "Quote not verified or semantic support is weak — flagged for human review."
        elif req.get("status") == "unclear":
            req["reason"] = "Subjective or unmeasurable wording — clarification required."
        else:
            req["status"] = "confirmed"
            req["reason"] = "Explicitly stated and the quote exists in the source."
    return requirements
