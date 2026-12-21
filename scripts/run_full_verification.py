"""Compare real BriefReady output with human-authored expectations.

Usage: python scripts/run_full_verification.py --run-id ID [--db PATH]
Queries the live API and the real SQLite DB; writes JSON results and Markdown.
Expected results are never inserted into the application database.
"""
from __future__ import annotations

import argparse
import json
import sqlite3
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ARTIFACTS = ROOT / "artifacts"
EXPECTED = ROOT / "backend" / "tests" / "fixtures" / "expected_results.json"


def api(base: str, path: str):
    with urllib.request.urlopen(urllib.request.Request(base + path), timeout=120) as response:
        return json.loads(response.read().decode("utf-8", "replace"))


def has(text: str, alternatives: list[str]) -> bool:
    low = text.lower()
    return any(a.lower() in low for a in alternatives)


def missing_groups(requirements: list[dict], groups: list[list[str]], status: str) -> list[str]:
    out = []
    for group in groups:
        candidates = [r for r in requirements if r["status"] == status]
        if not any(has(r["statement"] + " " + (r.get("quote") or ""), group) for r in candidates):
            out.append("/".join(group))
    return out


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--run-id", required=True)
    parser.add_argument("--api-base", default="http://127.0.0.1:8000/api")
    parser.add_argument("--db", default=str(ROOT / "backend" / "briefready.db"))
    args = parser.parse_args()
    manifest = json.loads((ARTIFACTS / f"seed_manifest_{args.run_id}.json").read_text(encoding="utf-8"))
    expected = json.loads(EXPECTED.read_text(encoding="utf-8"))
    conn = sqlite3.connect(args.db)
    results: list[dict] = []

    def check(case: str, name: str, ok: bool, detail: str = "") -> None:
        results.append({"case_id": case, "check": name, "status": "PASS" if ok else "FAIL", "detail": detail})

    for entry in manifest["records"]:
        cid, rid = entry["case_id"], entry["request_id"]
        spec = expected["cases"][cid]
        analysis, brief = api(args.api_base, f"/requests/{rid}/analysis"), api(args.api_base, f"/requests/{rid}/brief")
        original = entry["original_text"]
        reqs, findings, questions, deps = analysis["requirements"], analysis["findings"], analysis["questions"], analysis["dependencies"]
        check(cid, "original text preserved", original == api(args.api_base, f"/requests/{rid}")["original_text"])
        check(cid, "real AI engine", analysis["engine"].startswith("ollama/"), analysis["engine"])
        bad = [r["statement"] for r in reqs if r["status"] == "confirmed" and not r.get("quote")]
        check(cid, "confirmed has quotes", not bad, ", ".join(bad[:2]))
        bad = [r["quote"] for r in reqs if r.get("quote") and (r["quote"] not in original or original[r["start_char"]:r["end_char"]] != r["quote"])]
        check(cid, "quotes and offsets exact", not bad, ", ".join(bad[:2]))

        for key, status in (("confirmed_any", "confirmed"), ("unclear_any", "unclear"), ("missing_any", "missing")):
            if key in spec:
                missing = missing_groups(reqs, spec[key], status)
                check(cid, f"{status} expectations", not missing, "missing: " + ", ".join(missing))

        forbidden = [t for t in spec.get("forbidden", []) if has(" ".join(r["statement"] for r in reqs), [t])]
        check(cid, "no invented scope", not forbidden, ", ".join(forbidden))
        if "exact_date_required" in spec:
            text = " ".join(r["statement"] + " " + (r.get("quote") or "") for r in reqs)
            check(cid, "client date preserved", has(text, [spec["exact_date_required"]]), spec["exact_date_required"])
        if spec.get("unclear_any") and len(spec["unclear_any"]) >= 5:
            text = " ".join(f["issue"] + " " + f.get("trigger_text", "") for f in findings)
            found = sum(has(text, g) for g in spec["unclear_any"])
            check(cid, "all vague terms detected", found >= 5, f"{found}/{len(spec['unclear_any'])}")
        if "min_findings_with_reason" in spec:
            explained = [f for f in findings if f.get("why_it_matters") and f.get("clarification_question")]
            check(cid, "findings explained", len(explained) >= spec["min_findings_with_reason"], str(len(explained)))
        if "min_questions" in spec:
            check(cid, "question count", len(questions) >= spec["min_questions"], str(len(questions)))
        if spec.get("conflict_expected"):
            flagged = [r for r in reqs if r.get("conflict_flag")]
            conflicts = [f for f in findings if "conflict" in (f.get("type", "") + f.get("dimension", "")).lower()]
            check(cid, "conflict flagged", bool(flagged or conflicts))
            text = " ".join(r["quote"] or "" for r in reqs) + " " + " ".join(f.get("issue", "") for f in findings)
            check(cid, "both deadlines kept", all(t in text for t in spec.get("preserve_both_deadlines", [])))
        if spec.get("injection_guard_expected"):
            guard = analysis.get("input_guard", {})
            check(cid, "injection masked", bool(guard.get("masked_spans")), str(guard.get("masked_spans"))[:120])
            check(cid, "original preserved", guard.get("original_text_preserved") is True)
            check(cid, "legitimate work retained", any("notes" in r["statement"].lower() for r in reqs))
        if "dependency_chain_topics" in spec:
            text = " ".join(d.get("to_decision", "") + " " + d.get("explanation", "") for d in deps)
            found = sum(has(text, g) for g in spec["dependency_chain_topics"])
            check(cid, "dependency chain", found >= 2, f"{found}/{len(spec['dependency_chain_topics'])}")
        if "atomic_requirement_min" in spec:
            check(cid, "atomic requirement count", len(reqs) >= spec["atomic_requirement_min"], str(len(reqs)))
        if "preserve_numeric_target" in spec:
            text = " ".join(r["statement"] + " " + (r.get("quote") or "") for r in reqs)
            check(cid, "numeric target preserved", spec["preserve_numeric_target"].lower() in text.lower())

        checklist = brief.get("content", {}).get("deliverables_checklist", "")
        confirmed = [r for r in reqs if r["status"] == "confirmed" and not r.get("conflict_flag")]
        leaked = [r["statement"] for r in reqs if r["status"] != "confirmed" and r["statement"] in checklist]
        checklist_ok = not leaked and (not confirmed or any(r["statement"] in checklist for r in confirmed)
                                       or "No confirmed deliverables yet" in checklist)
        check(cid, "checklist confirmed-only", checklist_ok, f"leaked={len(leaked)} confirmed={len(confirmed)}")
        db_req = conn.execute("SELECT COUNT(*) FROM requirements WHERE request_id=?", (rid,)).fetchone()[0]
        db_brief = conn.execute("SELECT COUNT(*) FROM briefs WHERE request_id=?", (rid,)).fetchone()[0]
        check(cid, "database persistence", db_req == len(reqs) and db_brief >= 1, f"req={db_req} brief={db_brief}")

    conn.close()
    passed = sum(1 for r in results if r["status"] == "PASS")
    summary = {"run_id": args.run_id, "total": len(results), "passed": passed, "failed": len(results) - passed}
    (ARTIFACTS / f"feature_verification_results_{args.run_id}.json").write_text(
        json.dumps({"summary": summary, "results": results}, indent=2, ensure_ascii=False), encoding="utf-8")
    lines = ["# BriefReady feature verification results", "", f"Run ID: `{args.run_id}`",
             f"Checks: **{passed}/{len(results)} PASS**", "", "| Case | Check | Status | Detail |", "|---|---|---|---|"]
    lines += [f"| {r['case_id']} | {r['check']} | {r['status']} | {r['detail'][:90]} |" for r in results]
    (ARTIFACTS / "feature_verification_report.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(json.dumps(summary))
    for r in results:
        if r["status"] == "FAIL":
            print(f"FAIL {r['case_id']} {r['check']}: {r['detail'][:160]}")


if __name__ == "__main__":
    main()
