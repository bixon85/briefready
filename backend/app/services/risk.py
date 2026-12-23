"""Risk radar scoring across four dimensions (0-100).

Higher values mean better project health. The score must reflect what the
analysis actually knows: vague/conflicting wording, decisions the client has
not supplied (stored as missing requirements, not only findings), unresolved
dependencies and evidence coverage. An empty analysis must never look
perfect.
"""

from typing import Any


def score_radar(
    requirements: list[dict[str, Any]], findings: list[dict[str, Any]]
) -> dict[str, int]:
    def clamp(value: int) -> int:
        return max(0, min(100, value))

    counts: dict[str, int] = {}
    for finding in findings:
        counts[finding["type"]] = counts.get(finding["type"], 0) + 1

    statuses: dict[str, int] = {}
    for requirement in requirements:
        status = str(requirement.get("status") or "").lower()
        statuses[status] = statuses.get(status, 0) + 1
    missing = statuses.get("missing", 0)
    unclear = statuses.get("unclear", 0)
    conflicting = sum(1 for r in requirements if r.get("conflict_flag"))

    total = len(requirements)
    grounded = sum(
        1 for r in requirements if r.get("evidence") and all(e.get("source") == "client_brief" for e in r["evidence"])
    )
    # No requirements means nothing is covered - not 100%.
    evidence_coverage = int(grounded / total * 100) if total else 0

    scope_confidence = 100 - counts.get("vague_term", 0) * 8 - counts.get("conflict", 0) * 15 - unclear * 6
    decision_readiness = 100 - counts.get("missing_decision", 0) * 6 - counts.get("dependency", 0) * 5 - missing * 8
    stability = 100 - counts.get("conflict", 0) * 20 - counts.get("acceptance_gap", 0) * 5 - conflicting * 10

    if not requirements:
        # Nothing was extracted: high confidence would be misleading.
        scope_confidence = min(scope_confidence, 30)
        decision_readiness = min(decision_readiness, 30)
        stability = min(stability, 30)

    return {
        "scope_confidence": clamp(scope_confidence),
        "evidence_coverage": clamp(evidence_coverage),
        "decision_readiness": clamp(decision_readiness),
        "requirement_stability": clamp(stability),
    }
