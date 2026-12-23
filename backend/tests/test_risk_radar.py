"""Radar scoring must reflect missing decisions and empty analyses honestly."""

from app.services.risk import score_radar


def _requirement(status: str, grounded: bool = True) -> dict:
    return {
        "status": status,
        "conflict_flag": False,
        "evidence": [{"source": "client_brief"}] if grounded else [],
    }


def test_missing_decisions_reduce_decision_readiness():
    radar = score_radar([_requirement("confirmed"), _requirement("missing"), _requirement("missing")], [])
    assert radar["decision_readiness"] == 100 - 2 * 8
    assert radar["scope_confidence"] == 100


def test_unclear_requirements_reduce_scope_confidence():
    radar = score_radar([_requirement("unclear")], [])
    assert radar["scope_confidence"] == 100 - 6


def test_empty_analysis_is_not_reported_as_perfect():
    radar = score_radar([], [])
    assert radar["evidence_coverage"] == 0
    assert all(radar[key] <= 30 for key in ("scope_confidence", "decision_readiness", "requirement_stability"))


def test_evidence_coverage_counts_only_grounded_requirements():
    radar = score_radar([_requirement("confirmed", grounded=True), _requirement("confirmed", grounded=False)], [])
    assert radar["evidence_coverage"] == 50


def test_findings_still_penalise_scores():
    radar = score_radar(
        [_requirement("confirmed")],
        [{"type": "conflict"}, {"type": "vague_term"}, {"type": "acceptance_gap"}],
    )
    assert radar["scope_confidence"] == 100 - 8 - 15
    assert radar["requirement_stability"] == 100 - 20 - 5
