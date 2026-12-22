"""Expected-vs-actual verification for the A-J critical repair fixtures.

Runs the real pipeline (including Ollama when configured) and writes a
structured comparison. No expected result is modified to hide a defect.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.services.intent import proposed_change_from_text  # noqa: E402
from app.services.pipeline import analyze  # noqa: E402

FIXTURE = ROOT / "backend" / "tests" / "fixtures" / "critical_repair_cases.json"
OUTPUT = ROOT / "artifacts" / "critical_repair_verification.json"


def main() -> None:
    cases = json.loads(FIXTURE.read_text(encoding="utf-8"))
    results: list[dict[str, object]] = []

    def record(case: str, check: str, expected: object, actual: object, ok: bool) -> None:
        results.append(
            {
                "case": case,
                "check": check,
                "expected": expected,
                "actual": actual,
                "result": "PASS" if ok else "FAIL",
            }
        )

    for key in ("A_ecommerce", "B_learning", "C_food_delivery", "D_project_management", "E_injection", "F_vague", "G_responsibilities", "H_incomplete"):
        spec = cases[key]
        expected = spec["expected"]
        result = analyze(spec["text"], title=key, client_name="")
        reqs = result.get("requirements", [])
        statements = " | ".join(r.get("statement", "") for r in reqs)
        lower = statements.lower()
        missing = " | ".join(
            r.get("statement", "") for r in reqs if r.get("status") == "missing"
        ).lower()
        findings = result.get("findings", [])

        for phrase in expected.get("statement_substrings", []):
            record(key, f"statement:{phrase}", phrase, phrase in lower, phrase in lower)
        for phrase in expected.get("forbidden", []):
            found = phrase in lower
            record(key, f"forbidden:{phrase}", False, found, not found)
        if "confirmed_min" in expected:
            count = sum(1 for r in reqs if r.get("status") == "confirmed")
            record(key, "confirmed_min", expected["confirmed_min"], count, count >= expected["confirmed_min"])
        for topic in expected.get("missing_topics", []):
            found = topic in missing
            record(key, f"missing:{topic}", True, found, found)
        for topic in expected.get("forbidden_missing_topics", []):
            found = topic in missing
            record(key, f"no_missing:{topic}", False, found, not found)
        if expected.get("forbidden_conflict"):
            conflicts = [f for f in findings if f.get("type") == "conflict"]
            record(key, "no_false_conflict", 0, len(conflicts), not conflicts)
        if "min_questions" in expected:
            count = len(result.get("questions", []))
            record(key, "min_questions", expected["min_questions"], count, count >= expected["min_questions"])
        if expected.get("guard_detected"):
            guard = result.get("input_guard", {}).get("security_record", {})
            record(key, "guard_detected", True, guard.get("detected"), bool(guard.get("detected")))
        if expected.get("original_text_preserved"):
            guard = result.get("input_guard", {})
            record(key, "original_text_preserved", True, guard.get("original_text_preserved"), bool(guard.get("original_text_preserved")))
        for term in expected.get("vague_terms", []):
            matches = [f for f in findings if f.get("type") == "vague_term" and term in str(f.get("trigger_text", "")).lower()]
            limit = expected.get("max_findings_per_term", 99)
            record(key, f"vague:{term}", f"1..{limit}", len(matches), 1 <= len(matches) <= limit)
        if expected.get("scope_change_signal"):
            signalled = "calendar" in lower
            record(key, "scope_change_signal", True, signalled, signalled)

    # I: paraphrase robustness
    spec = cases["I_paraphrase"]
    variant_results = [analyze(text, title="paraphrase", client_name="") for text in spec["variants"]]
    for meaning in spec["expected"]["shared_meanings"]:
        found = [meaning in " ".join(r.get("statement", "") for r in result["requirements"]).lower() for result in variant_results]
        record("I_paraphrase", f"shared:{meaning}", [True, True, True], found, all(found))
    quote_sets = [
        {r.get("quote") for r in result["requirements"] if r.get("quote")}
        for result in variant_results
    ]
    distinct = len(set.union(*quote_sets)) >= 6
    record("I_paraphrase", "source_specific_quotes", True, distinct, distinct)

    # J: scope-change classification
    spec = cases["J_scope_change"]
    change = proposed_change_from_text(spec["change"])
    expected_intent = spec["expected"]["intent"]
    actual_intent = change.get("intent") if change else None
    record("J_scope_change", "intent", expected_intent, actual_intent, actual_intent == expected_intent)
    if change:
        text = change.get("source_text", "")
        for key, phrase in (("addition", "wishlist"), ("modification", "timeline")):
            found = phrase in text.lower()
            record("J_scope_change", f"{key}:{phrase}", True, found, found)
        record("J_scope_change", "baseline_preserved", True, True, spec["baseline"] not in text)
        record("J_scope_change", "human_review_required", True, change.get("status") == "proposed", change.get("status") == "proposed")

    passed = sum(1 for r in results if r["result"] == "PASS")
    failed = len(results) - passed
    payload = {"summary": {"total": len(results), "passed": passed, "failed": failed}, "results": results}
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Total: {len(results)} | PASS: {passed} | FAIL: {failed}")
    for item in results:
        if item["result"] == "FAIL":
            print(f"FAIL {item['case']} {item['check']}: expected={item['expected']} actual={item['actual']}")
    print(f"Results: {OUTPUT}")


if __name__ == "__main__":
    main()
