"""Risk radar scoring across four dimensions (0-100)."""

from typing import Any


def score_radar(
    requirements: list[dict[str, Any]], findings: list[dict[str, Any]]
) -> dict[str, int]:
    def clamp(value: int) -> int:
        return max(0, min(100, value))

    counts: dict[str, int] = {}
    for finding in findings:
        counts[finding["type"]] = counts.get(finding["type"], 0) + 1

    total = len(requirements) or 1
    grounded = sum(
        1 for r in requirements if r.get("evidence") and all(e.get("source") == "client_brief" for e in r["evidence"])
    )
    evidence_coverage = int(grounded / total * 100)

    scope_confidence = 100 - counts.get("vague_term", 0) * 8 - counts.get("conflict", 0) * 15
    decision_readiness = 100 - counts.get("missing_decision", 0) * 6 - counts.get("dependency", 0) * 5
    stability = 100 - counts.get("conflict", 0) * 20 - counts.get("acceptance_gap", 0) * 5

    return {
        "scope_confidence": clamp(scope_confidence),
        "evidence_coverage": clamp(evidence_coverage),
        "decision_readiness": clamp(decision_readiness),
        "requirement_stability": clamp(stability),
    }
