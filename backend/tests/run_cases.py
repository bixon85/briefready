"""Run the labelled test set from tests/data/cases.json and write a pass/fail report.

Usage: python -m tests.run_cases   (from backend/)
"""

import json
import time
from datetime import datetime, timezone
from pathlib import Path

from app.services.pipeline import analyze

HERE = Path(__file__).parent
CASES = json.loads((HERE / "data" / "cases.json").read_text(encoding="utf-8"))
REPORT = HERE.parent.parent / "docs" / "test-results.md"


def check_case(case: dict) -> tuple[bool, str]:
    result = analyze(case["text"], case["id"])
    expect = case["expect"]
    failures: list[str] = []

    confirmed = " ".join(r["statement"].lower() for r in result["requirements"] if r["status"] == "confirmed")
    unclear = " ".join(r["statement"].lower() for r in result["requirements"] if r["status"] == "unclear")
    missing = " ".join(r["statement"].lower() for r in result["requirements"] if r["status"] == "missing")
    scope = str(result["brief"].get("confirmed_scope", "")).lower()
    dependencies = " ".join(d["to_decision"].lower() for d in result["dependencies"])
    has_conflict = any(f["type"] == "conflict" for f in result["findings"])
    conflict_quotes = " ".join(
        e["quote"] for f in result["findings"] if f["type"] == "conflict" for e in f["evidence"]
    )

    for phrase in expect.get("confirmed_contains", []):
        if phrase.lower() not in confirmed:
            failures.append(f"confirmed missing: {phrase}")
    for phrase in expect.get("unclear_contains", []):
        if phrase.lower() not in unclear:
            failures.append(f"unclear missing: {phrase}")
    for phrase in expect.get("missing_contains", []):
        if phrase.lower() not in missing:
            failures.append(f"missing item absent: {phrase}")
    for phrase in expect.get("dependencies_contains", []):
        if phrase.lower() not in dependencies:
            failures.append(f"dependency absent: {phrase}")
    for phrase in expect.get("quotes", []):
        if phrase.lower() not in conflict_quotes.lower():
            failures.append(f"conflict quote absent: {phrase}")
    if "conflict" in expect and has_conflict != expect["conflict"]:
        failures.append(f"conflict expected {expect['conflict']}, got {has_conflict}")
    for phrase in expect.get("must_not_contain", []):
        if phrase.lower() in confirmed or phrase.lower() in scope:
            failures.append(f"forbidden in scope: {phrase}")

    return (not failures, "; ".join(failures))


def main() -> None:
    rows: list[tuple[str, str, str]] = []
    passed = 0
    started = time.monotonic()
    for case in CASES:
        try:
            ok, note = check_case(case)
        except Exception as exc:
            ok, note = False, f"crash: {type(exc).__name__}: {exc}"
        passed += int(ok)
        rows.append((case["id"], "PASS" if ok else "FAIL", note))
        print(f"{case['id']:<18} {'PASS' if ok else 'FAIL':<6} {note}")
    elapsed = time.monotonic() - started

    lines = [
        "# Test results",
        "",
        f"Run: {datetime.now(timezone.utc).isoformat()}",
        f"Labelled cases: {len(CASES)} · Passed: {passed} · Failed: {len(CASES) - passed}",
        f"Total pipeline time: {elapsed:.3f}s · Mean: {elapsed / len(CASES):.3f}s per case",
        "",
        "| Case | Result | Notes |",
        "|---|---|---|",
    ]
    lines += [f"| {cid} | {status} | {note} |" for cid, status, note in rows]
    lines += [
        "",
        "## Scoring note",
        "",
        "Extraction precision/recall/F1, semantic-support accuracy and confusion matrices",
        "are **not yet reported** — they require human labels on a larger set. Do not",
        "present the pass count as an accuracy metric.",
        "",
    ]
    REPORT.write_text("\n".join(lines), encoding="utf-8")
    print(f"\nReport written to {REPORT}")
    if passed != len(CASES):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
