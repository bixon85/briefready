"""Living Scope Comparison: compare a new client reply analysis against the
previously approved brief and identify added, removed, modified and unchanged
requirements, plus changes to decisions, deadlines, deliverables,
responsibilities and constraints.

Builds on the existing ``compare_analyses`` canonical-concept alignment and the
stored brief versions / analyses. Never mutates an approved brief; produces
scope change records that require human review (approve / reject).
"""

from __future__ import annotations

import json
import re
import uuid
from typing import Any

from app.services.equivalence import compare_analyses, canonical_requirements, concept_for as eq_concept_for


def _uid() -> str:
    return uuid.uuid4().hex


def _section_text(sections: dict[str, str], key: str) -> str:
    return (sections or {}).get(key, "")


def _extract_change_items(
    matched: list[dict[str, Any]],
    left_only: list[dict[str, Any]],
    right_only: list[dict[str, Any]],
    left_analysis: dict[str, Any],
    right_analysis: dict[str, Any],
) -> dict[str, list[dict[str, Any]]]:
    """Build added / removed / modified / unchanged change items from the
    canonical comparison output."""

    # Index right analysis requirements by concept for quote/offset lookup.
    right_by_concept: dict[str, dict[str, Any]] = {}
    for req in right_analysis.get("requirements", []):
        concept = req.get("_concept")
        if concept:
            right_by_concept.setdefault(concept, req)

    left_by_concept: dict[str, dict[str, Any]] = {}
    for req in left_analysis.get("requirements", []):
        concept = req.get("_concept")
        if concept:
            left_by_concept.setdefault(concept, req)

    unchanged: list[dict[str, Any]] = []
    modified: list[dict[str, Any]] = []
    for item in matched:
        concept = item["concept"]
        left_req = left_by_concept.get(concept, {})
        right_req = right_by_concept.get(concept, {})
        same_quote = item.get("same_quote", False)
        statement_changed = item.get("left_statement") != item.get("right_statement")

        if statement_changed or not same_quote:
            modified.append(
                {
                    "change_type": "modified",
                    "requirement_id": right_req.get("id", ""),
                    "old_statement": item.get("left_statement", ""),
                    "new_statement": item.get("right_statement", ""),
                    "old_quote": item.get("left_quote"),
                    "new_quote": item.get("right_quote"),
                    "old_start_char": left_req.get("start_char", -1),
                    "old_end_char": left_req.get("end_char", -1),
                    "new_start_char": right_req.get("start_char", -1),
                    "new_end_char": right_req.get("end_char", -1),
                    "explanation": (
                        "Requirement meaning is aligned (same concept) but the "
                        "statement or source quote changed."
                    ),
                    "impact": "Scope detail changed; review impact on deliverables and acceptance criteria.",
                }
            )
        else:
            unchanged.append(
                {
                    "change_type": "unchanged",
                    "requirement_id": right_req.get("id", ""),
                    "old_statement": item.get("left_statement", ""),
                    "new_statement": item.get("right_statement", ""),
                    "old_quote": item.get("left_quote"),
                    "new_quote": item.get("right_quote"),
                    "old_start_char": left_req.get("start_char", -1),
                    "old_end_char": left_req.get("end_char", -1),
                    "new_start_char": right_req.get("start_char", -1),
                    "new_end_char": right_req.get("end_char", -1),
                    "explanation": "Requirement is unchanged between versions.",
                    "impact": "No action required.",
                }
            )

    added: list[dict[str, Any]] = []
    for item in right_only:
        concept = item["concept"]
        req = right_by_concept.get(concept, {})
        added.append(
            {
                "change_type": "added",
                "requirement_id": req.get("id", ""),
                "old_statement": "",
                "new_statement": item.get("right_statement", item.get("statement", "")),
                "old_quote": None,
                "new_quote": item.get("right_quote"),
                "old_start_char": -1,
                "old_end_char": -1,
                "new_start_char": req.get("start_char", -1),
                "new_end_char": req.get("end_char", -1),
                "explanation": "New requirement introduced by the client reply.",
                "impact": "May expand scope, deliverables or effort.",
            }
        )

    removed: list[dict[str, Any]] = []
    for item in left_only:
        concept = item["concept"]
        req = left_by_concept.get(concept, {})
        removed.append(
            {
                "change_type": "removed",
                "requirement_id": req.get("id", ""),
                "old_statement": item.get("left_statement", item.get("statement", "")),
                "new_statement": "",
                "old_quote": item.get("left_quote"),
                "new_quote": None,
                "old_start_char": req.get("start_char", -1),
                "old_end_char": req.get("end_char", -1),
                "new_start_char": -1,
                "new_end_char": -1,
                "explanation": "Previously approved requirement is no longer present.",
                "impact": "May reduce scope or remove a deliverable.",
            }
        )

    return {"unchanged": unchanged, "added": added, "removed": removed, "modified": modified}


_REMOVAL_PATTERN = re.compile(
    r"\b(?:remove|drop|delete|exclude|cut|omit|without|no longer need|don'?t need|do not need|replace|skip)\b"
    r"|(?<!and )(?<!or )\bcancel\b(?!\s+(?:appointments?|orders?|bookings?|subscriptions?|tickets?|reservations?|events?|requests?))",
    re.IGNORECASE,
)
_DATE_CHANGE_CUE = re.compile(
    r"\b(?:launch|deadline|release|go[- ]?live|target\s+date|date|timeline|moved|changed|updated|postponed|pushed|shifted|now)\b",
    re.IGNORECASE,
)
_BOILERPLATE_DECISIONS = (
    "how many pages or screens should the application include at launch?",
    "should this be a web application, mobile app, or desktop application?",
    "who are the target users of this application?",
)
_STOPWORDS = {
    "the", "and", "for", "with", "that", "this", "from", "into", "over", "also",
    "app", "web", "website", "system", "shall", "support", "users", "user",
    "allow", "lets", "let", "feature", "features", "file", "files", "page",
    "need", "needs", "want", "please", "add", "remove", "drop", "delete",
    "exclude", "cancel", "make", "keep", "only", "more", "new",
}


def _content_tokens(text: str) -> set[str]:
    return {
        tok
        for tok in re.findall(r"[a-z0-9]+", (text or "").lower())
        if len(tok) >= 3 and tok not in _STOPWORDS
    }


def _removal_clauses(reply_text: str) -> list[str]:
    parts = re.split(r"[.!?\n;]+", reply_text or "")
    return [part.strip() for part in parts if part.strip() and _REMOVAL_PATTERN.search(part)]


def _matches_removal_clause(statement: str, clauses: list[str]) -> bool:
    if not clauses or not statement:
        return False
    req_tokens = _content_tokens(statement)
    if not req_tokens:
        return False
    for clause in clauses:
        clause_tokens = _content_tokens(clause)
        if req_tokens & clause_tokens:
            return True
    return False


def _decision_changes(
    left_analysis: dict[str, Any], right_analysis: dict[str, Any]
) -> dict[str, Any]:
    """Compare missing decisions between two analyses."""

    def decisions(analysis: dict[str, Any]) -> dict[str, dict[str, Any]]:
        out: dict[str, dict[str, Any]] = {}
        for d in (analysis.get("missing_decisions", []) or analysis.get("questions", [])):
            key = str(d.get("question") or d.get("statement") or d.get("text") or "").strip()
            if key:
                out[key] = d
        return out

    left_decisions = decisions(left_analysis)
    right_decisions = decisions(right_analysis)

    left_keys = set(left_decisions)
    right_keys = set(right_decisions)

    newly_resolved = sorted(left_keys - right_keys)
    still_unresolved = sorted(left_keys & right_keys)
    newly_raised = sorted(right_keys - left_keys)

    return {
        "newly_resolved": [
            {"question": k, "explanation": "Decision was present before and is now resolved."}
            for k in newly_resolved
        ],
        "still_unresolved": [
            {"question": k, "explanation": "Decision remains open across both versions."}
            for k in still_unresolved
        ],
        "newly_raised": [
            {"question": k, "explanation": "New decision raised by the client reply."}
            for k in newly_raised
        ],
    }


def _conflicts(analysis: dict[str, Any]) -> list[dict[str, Any]]:
    """Extract conflicting requirements from an analysis."""
    conflicts = []
    for req in analysis.get("requirements", []):
        if req.get("conflict_flag"):
            conflicts.append(
                {
                    "statement": req.get("statement", ""),
                    "quote": req.get("quote"),
                    "start_char": req.get("start_char", -1),
                    "end_char": req.get("end_char", -1),
                    "reason": req.get("reason", ""),
                }
            )
    return conflicts


def compare_scope(
    request_id: str,
    left_analysis: dict[str, Any],
    right_analysis: dict[str, Any],
    baseline_version: int,
    new_version: int,
    client_reply_text: str | None = None,
) -> dict[str, Any]:
    """Compare two analyses and return scope change items.

    When ``client_reply_text`` is provided (short incremental client message),
    baseline requirements that were simply not repeated are kept as
    ``unchanged`` unless the reply explicitly requests removing them.
    """

    # Tag requirements with canonical concepts for item building.
    for req in left_analysis.get("requirements", []):
        req["_concept"] = eq_concept_for(req)
    for req in right_analysis.get("requirements", []):
        req["_concept"] = eq_concept_for(req)

    comparison = compare_analyses(left_analysis, right_analysis)
    items = _extract_change_items(
        comparison.get("matched", []),
        comparison.get("left_only", []),
        comparison.get("right_only", []),
        left_analysis,
        right_analysis,
    )

    if client_reply_text is not None:
        clauses = _removal_clauses(client_reply_text)
        explicitly_removed: list[dict[str, Any]] = []
        kept_unchanged: list[dict[str, Any]] = []
        for rem in items["removed"]:
            stmt = rem.get("old_statement", "")
            if _matches_removal_clause(stmt, clauses):
                rem["explanation"] = "Client reply explicitly requested removing this requirement."
                explicitly_removed.append(rem)
            else:
                kept_unchanged.append(
                    {
                        **rem,
                        "change_type": "unchanged",
                        "new_statement": stmt,
                        "new_quote": rem.get("old_quote"),
                        "explanation": "Baseline requirement was not changed by this client reply.",
                        "impact": "No action required.",
                    }
                )
        items["removed"] = explicitly_removed
        items["unchanged"].extend(kept_unchanged)

        # Also catch explicit removal requests whose item wasn't emitted as left_only
        # (for example, if the extractor matched it as an exclusion on the right side).
        already_removed_ids = {r.get("requirement_id") for r in items["removed"] if r.get("requirement_id")}
        for clause in clauses:
            for req in left_analysis.get("requirements", []):
                rid = req.get("id", "")
                if rid and rid in already_removed_ids:
                    continue
                stmt = req.get("statement") or req.get("label") or ""
                if _matches_removal_clause(stmt, [clause]):
                    items["removed"].append(
                        {
                            "change_type": "removed",
                            "requirement_id": rid,
                            "old_statement": stmt,
                            "new_statement": "",
                            "old_quote": req.get("quote"),
                            "new_quote": clause,
                            "old_start_char": req.get("start_char", -1),
                            "old_end_char": req.get("end_char", -1),
                            "new_start_char": -1,
                            "new_end_char": -1,
                            "explanation": "Client reply explicitly requested removing this requirement.",
                            "impact": "May reduce scope or remove a deliverable.",
                        }
                    )
                    if rid:
                        already_removed_ids.add(rid)

        # Pair launch/calendar-date updates (e.g. "Date: 15 March 2027" -> "Date: 1 May 2027")
        # as a MODIFIED requirement instead of leaving the old date unchanged and adding the new one.
        if _DATE_CHANGE_CUE.search(client_reply_text or ""):
            added_dates = [
                it for it in items["added"]
                if str(it.get("new_statement") or "").lower().startswith("date:")
            ]
            old_dates = [
                it for it in items["unchanged"]
                if str(it.get("old_statement") or it.get("new_statement") or "").lower().startswith("date:")
            ]
            if len(added_dates) == 1 and len(old_dates) == 1:
                a_item = added_dates[0]
                o_item = old_dates[0]
                items["added"].remove(a_item)
                items["unchanged"].remove(o_item)
                items["modified"].append(
                    {
                        "change_type": "modified",
                        "requirement_id": a_item.get("requirement_id") or o_item.get("requirement_id") or "",
                        "old_statement": o_item.get("old_statement") or o_item.get("new_statement") or "",
                        "new_statement": a_item.get("new_statement") or "",
                        "old_quote": o_item.get("old_quote"),
                        "new_quote": a_item.get("new_quote"),
                        "old_start_char": o_item.get("old_start_char", -1),
                        "old_end_char": o_item.get("old_end_char", -1),
                        "new_start_char": a_item.get("new_start_char", -1),
                        "new_end_char": a_item.get("new_end_char", -1),
                        "explanation": "Calendar / launch date updated in the client reply.",
                        "impact": "Delivery schedule changed; confirm milestones and dependencies.",
                    }
                )

    decision_changes = _decision_changes(left_analysis, right_analysis)
    if client_reply_text is not None and decision_changes.get("newly_raised"):
        reply_low = client_reply_text.lower()
        filtered_raised = []
        for entry in decision_changes["newly_raised"]:
            qlow = str(entry.get("question") or "").strip().lower()
            if qlow in _BOILERPLATE_DECISIONS and not re.search(r"\b(?:platform|mobile|desktop|pages?|screens?|audience|target users?)\b", reply_low):
                continue
            filtered_raised.append(entry)
        decision_changes["newly_raised"] = filtered_raised
    new_conflicts = _conflicts(right_analysis)
    old_conflicts = _conflicts(left_analysis)

    # Conflicts that are new (present in new analysis but not in baseline).
    old_conflict_statements = {c["statement"] for c in old_conflicts}
    new_conflict_items = [c for c in new_conflicts if c["statement"] not in old_conflict_statements]

    all_changes = (
        items["added"] + items["removed"] + items["modified"] + items["unchanged"]
    )

    summary = {
        "total_changes": len(all_changes),
        "added": len(items["added"]),
        "removed": len(items["removed"]),
        "modified": len(items["modified"]),
        "unchanged": len(items["unchanged"]),
        "newly_resolved_decisions": len(decision_changes["newly_resolved"]),
        "still_unresolved_decisions": len(decision_changes["still_unresolved"]),
        "newly_raised_decisions": len(decision_changes["newly_raised"]),
        "new_conflicts": len(new_conflict_items),
        "equivalent": comparison.get("equivalent", False),
        "score": comparison.get("score", 0.0),
    }

    return {
        "comparison_id": _uid(),
        "request_id": request_id,
        "baseline_version": baseline_version,
        "new_version": new_version,
        "equivalent": comparison.get("equivalent", False),
        "score": comparison.get("score", 0.0),
        "precision": comparison.get("precision", 0.0),
        "recall": comparison.get("recall", 0.0),
        "unchanged": items["unchanged"],
        "added": items["added"],
        "removed": items["removed"],
        "modified": items["modified"],
        "decision_changes": decision_changes,
        "conflicts": new_conflict_items,
        "summary": summary,
    }


def build_scope_changes_from_comparison(
    comparison: dict[str, Any],
    client_reply_id: str | None = None,
) -> list[dict[str, Any]]:
    """Convert a scope comparison into storable scope change records."""

    changes: list[dict[str, Any]] = []

    for item in comparison.get("added", []):
        changes.append(
            {
                "client_reply_id": client_reply_id,
                "change_type": "added",
                "requirement_id": item.get("requirement_id", ""),
                "old_statement": "",
                "new_statement": item.get("new_statement", ""),
                "old_quote": None,
                "new_quote": item.get("new_quote"),
                "old_start_char": -1,
                "old_end_char": -1,
                "new_start_char": item.get("new_start_char", -1),
                "new_end_char": item.get("new_end_char", -1),
                "explanation": item.get("explanation", ""),
                "impact": item.get("impact", ""),
                "status": "pending",
            }
        )

    for item in comparison.get("removed", []):
        changes.append(
            {
                "client_reply_id": client_reply_id,
                "change_type": "removed",
                "requirement_id": item.get("requirement_id", ""),
                "old_statement": item.get("old_statement", ""),
                "new_statement": "",
                "old_quote": item.get("old_quote"),
                "new_quote": None,
                "old_start_char": item.get("old_start_char", -1),
                "old_end_char": item.get("old_end_char", -1),
                "new_start_char": -1,
                "new_end_char": -1,
                "explanation": item.get("explanation", ""),
                "impact": item.get("impact", ""),
                "status": "pending",
            }
        )

    for item in comparison.get("modified", []):
        changes.append(
            {
                "client_reply_id": client_reply_id,
                "change_type": "modified",
                "requirement_id": item.get("requirement_id", ""),
                "old_statement": item.get("old_statement", ""),
                "new_statement": item.get("new_statement", ""),
                "old_quote": item.get("old_quote"),
                "new_quote": item.get("new_quote"),
                "old_start_char": item.get("old_start_char", -1),
                "old_end_char": item.get("old_end_char", -1),
                "new_start_char": item.get("new_start_char", -1),
                "new_end_char": item.get("new_end_char", -1),
                "explanation": item.get("explanation", ""),
                "impact": item.get("impact", ""),
                "status": "pending",
            }
        )

    # Decision changes
    for decision in comparison.get("decision_changes", {}).get("newly_resolved", []):
        changes.append(
            {
                "client_reply_id": client_reply_id,
                "change_type": "decision_resolved",
                "requirement_id": "",
                "old_statement": decision.get("question", ""),
                "new_statement": "Resolved",
                "old_quote": None,
                "new_quote": None,
                "old_start_char": -1,
                "old_end_char": -1,
                "new_start_char": -1,
                "new_end_char": -1,
                "explanation": decision.get("explanation", ""),
                "impact": "An open decision has been resolved.",
                "status": "pending",
            }
        )

    for decision in comparison.get("decision_changes", {}).get("newly_raised", []):
        changes.append(
            {
                "client_reply_id": client_reply_id,
                "change_type": "decision_unresolved",
                "requirement_id": "",
                "old_statement": "",
                "new_statement": decision.get("question", ""),
                "old_quote": None,
                "new_quote": None,
                "old_start_char": -1,
                "old_end_char": -1,
                "new_start_char": -1,
                "new_end_char": -1,
                "explanation": decision.get("explanation", ""),
                "impact": "A new open decision requires client input.",
                "status": "pending",
            }
        )

    # New conflicts
    for conflict in comparison.get("conflicts", []):
        changes.append(
            {
                "client_reply_id": client_reply_id,
                "change_type": "conflict",
                "requirement_id": "",
                "old_statement": "",
                "new_statement": conflict.get("statement", ""),
                "old_quote": None,
                "new_quote": conflict.get("quote"),
                "old_start_char": -1,
                "old_end_char": -1,
                "new_start_char": conflict.get("start_char", -1),
                "new_end_char": conflict.get("end_char", -1),
                "explanation": conflict.get("reason", ""),
                "impact": "Contradictory requirements require client clarification.",
                "status": "pending",
            }
        )

    return changes
