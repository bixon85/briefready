"""Living Scope Ledger: an auditable timeline of scope decisions.

The ledger is derived from stored analysis, brief versions, proposed changes and
audit events. Accepting a proposed change never mutates an approved brief; the
ledger records the human decision and clearly marks it as not yet applied.
"""

from __future__ import annotations

from typing import Any


def build_ledger(
    request_id: str,
    analysis_payload: dict[str, Any] | None,
    briefs: list[Any],
    changes: list[Any],
    audits: list[Any],
) -> dict[str, Any]:
    entries: list[dict[str, Any]] = []

    if analysis_payload:
        requirements = analysis_payload.get("requirements", [])
        confirmed = [r for r in requirements if r.get("status") == "confirmed"]
        open_items = [r for r in requirements if r.get("status") in {"unclear", "missing"}]
        entries.append(
            {
                "kind": "baseline_scope",
                "timestamp": analysis_payload.get("created_at", ""),
                "status": "recorded",
                "title": "Analysis baseline",
                "summary": (
                    f"{len(confirmed)} confirmed scope item(s), {len(open_items)} open item(s)."
                ),
                "items": [
                    {
                        "statement": r.get("statement", ""),
                        "status": r.get("status", ""),
                        "quote": r.get("quote"),
                        "start_char": r.get("start_char"),
                        "end_char": r.get("end_char"),
                    }
                    for r in requirements
                    if r.get("status") in {"confirmed", "unclear", "missing"}
                ],
                "applied_to_brief": None,
            }
        )

    for brief in briefs:
        entries.append(
            {
                "kind": "brief_version",
                "timestamp": getattr(brief, "updated_at", ""),
                "status": "approved" if getattr(brief, "approved", False) else "draft",
                "title": f"Brief version {getattr(brief, 'version', '')}",
                "summary": "Approved brief" if getattr(brief, "approved", False) else "Draft brief",
                "items": [],
                "applied_to_brief": True,
            }
        )

    for change in changes:
        status = getattr(change, "status", "proposed")
        entries.append(
            {
                "kind": "proposed_change",
                "timestamp": getattr(change, "reviewed_at", None) or getattr(change, "created_at", ""),
                "status": status,
                "title": f"Proposed {getattr(change, 'intent', 'change')}",
                "summary": getattr(change, "source_text", ""),
                "normalized_text": getattr(change, "normalized_text", ""),
                "confidence": getattr(change, "confidence", 0.0),
                "review_note": getattr(change, "review_note", ""),
                "change_id": getattr(change, "id", ""),
                "reviewed": bool(getattr(change, "reviewed", False)),
                # The system never applies an accepted change to an approved brief.
                "applied_to_brief": False,
                "requires_manual_brief_update": status == "accepted",
            }
        )

    tracked_actions = {
        "brief_edited": "brief_edited",
        "brief_approved": "brief_approved",
        "requirement_updated": "requirement_updated",
        "finding_dismissed": "finding_dismissed",
        "question_answered": "question_answered",
    }
    for audit in audits:
        action = getattr(audit, "action", "")
        if action not in tracked_actions:
            continue
        entries.append(
            {
                "kind": "human_action",
                "timestamp": getattr(audit, "created_at", ""),
                "status": "recorded",
                "title": action.replace("_", " ").capitalize(),
                "summary": getattr(audit, "detail_json", ""),
                "actor": getattr(audit, "actor", ""),
                "items": [],
                "applied_to_brief": action in {"brief_edited", "brief_approved"},
            }
        )

    entries.sort(key=lambda item: str(item.get("timestamp", "")))
    accepted = [e for e in entries if e["kind"] == "proposed_change" and e["status"] == "accepted"]
    pending = [e for e in entries if e["kind"] == "proposed_change" and e["status"] == "proposed"]
    return {
        "request_id": request_id,
        "entries": entries,
        "summary": {
            "entry_count": len(entries),
            "baseline_items": len(entries[0]["items"]) if entries and entries[0]["kind"] == "baseline_scope" else 0,
            "proposed_changes": len([e for e in entries if e["kind"] == "proposed_change"]),
            "accepted_not_applied": len(accepted),
            "pending_review": len(pending),
            "note": "Accepted proposed changes are recorded for human planning and are never auto-applied to an approved brief.",
        },
    }
