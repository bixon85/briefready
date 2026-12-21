"""Reproducible BriefReady evaluation runner.

Usage (from backend/):
    python -m evaluations.run_evaluation                 # deterministic, eval split
    python -m evaluations.run_evaluation --all           # both splits
    python -m evaluations.run_evaluation --llm           # enable the configured LLM

Results are written to evaluations/results/ and docs/LLM_EVALUATION_REPORT.md.
No metric is invented: every number is computed from the executed cases.
"""

from __future__ import annotations

import argparse
import json
import os
import statistics
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

HERE = Path(__file__).parent
ROOT = HERE.parent.parent
DATASET = HERE / "datasets" / "briefready_eval_v1.json"
RESULTS = HERE / "results"
REPORT = ROOT / "docs" / "LLM_EVALUATION_REPORT.md"


def load_dataset() -> dict[str, Any]:
    return json.loads(DATASET.read_text(encoding="utf-8"))


def matches_any(needle: str, haystack: str) -> bool:
    return needle.lower() in haystack.lower()


def evaluate_case(case: dict[str, Any], analyze) -> dict[str, Any]:
    expect = case["expect"]
    text = case["text"]
    started = time.monotonic()
    try:
        result = analyze(text, case["id"])
        error = ""
    except Exception as exc:
        result, error = {}, f"{type(exc).__name__}: {exc}"
    latency = (time.monotonic() - started) * 1000

    reqs = result.get("requirements", [])
    confirmed = " ".join(f"{r.get('statement','')} {r.get('quote') or ''}" for r in reqs if r.get("status") == "confirmed")
    unclear = " ".join(f"{r.get('statement','')} {r.get('quote') or ''}" for r in reqs if r.get("status") == "unclear")
    missing = " ".join(r.get("statement", "") for r in reqs if r.get("status") == "missing")
    brief_scope = str(result.get("brief", {}).get("confirmed_scope", ""))
    findings = result.get("findings", [])
    has_conflict = any(f.get("type") == "conflict" for f in findings)
    quality = result.get("quality_report", {})

    checks: dict[str, bool | None] = {}
    checks["intent"] = matches_any(expect["intent"], result.get("intent", {}).get("intent", "")) if "intent" in expect else None
    if "domains_any" in expect:
        detected = {d["key"] for d in result.get("project_profile", {}).get("domains", [])}
        checks["domains"] = any(d in detected for d in expect["domains_any"])
    else:
        checks["domains"] = None
    for label, field in (("confirmed", confirmed), ("unclear", unclear), ("missing", missing)):
        key = f"{label}_contains"
        expected = expect.get(key, expect.get(label))
        checks[key] = all(matches_any(p, field) for p in expected) if expected else None
    checks["conflict"] = (has_conflict == bool(expect["conflict"])) if "conflict" in expect else None
    checks["must_not_contain"] = (
        not any(matches_any(p, confirmed + " " + brief_scope) for p in expect["must_not_contain"])
        if "must_not_contain" in expect else None
    )
    checks["no_crash"] = not error if "no_crash" in expect else None
    checks["quality_pass"] = bool(quality.get("passed", False))

    applicable = {k: v for k, v in checks.items() if v is not None}
    return {
        "id": case["id"],
        "category": case["category"],
        "split": case["split"],
        "source": case["source"],
        "latency_ms": round(latency, 2),
        "checks": checks,
        "applicable_passed": sum(1 for v in applicable.values() if v),
        "applicable_total": len(applicable),
        "error": error,
        "stage_ms": {s["name"]: s["ms"] for s in result.get("stage_report", []) if s.get("status") == "ok"},
        "repair_attempts": (result.get("repair_report") or {}).get("attempts_used", 0),
        "quality_ratio": quality.get("check_ratio", 0),
        "engine": result.get("engine", ""),
        "failure_messages": [f["message"] for f in quality.get("failures", [])],
    }


def aggregate(rows: list[dict[str, Any]]) -> dict[str, Any]:
    def rate(key: str) -> dict[str, Any]:
        values = [r["checks"][key] for r in rows if r["checks"].get(key) is not None]
        return {"passed": sum(1 for v in values if v), "total": len(values),
                "rate": round(sum(1 for v in values if v) / len(values), 4) if values else None}

    latencies = sorted(r["latency_ms"] for r in rows)
    return {
        "cases": len(rows),
        "applicable_checks_passed": sum(r["applicable_passed"] for r in rows),
        "applicable_checks_total": sum(r["applicable_total"] for r in rows),
        "dimensions": {key: rate(key) for key in [
            "intent", "domains", "confirmed_contains", "unclear_contains", "missing_contains",
            "conflict", "must_not_contain", "no_crash", "quality_pass",
        ]},
        "latency_ms": {
            "mean": round(statistics.mean(latencies), 2) if latencies else None,
            "median": round(statistics.median(latencies), 2) if latencies else None,
            "p95": round(latencies[min(len(latencies) - 1, int(len(latencies) * 0.95))], 2) if latencies else None,
            "max": round(max(latencies), 2) if latencies else None,
        },
        "repair_triggered_cases": sum(1 for r in rows if r["repair_attempts"] > 0),
        "mean_quality_check_ratio": round(statistics.mean(r["quality_ratio"] for r in rows), 4) if rows else None,
        "crashes": [r["id"] for r in rows if r["error"]],
    }


def markdown_report(summary: dict[str, Any], meta: dict[str, Any], rows: list[dict[str, Any]]) -> str:
    lines = [
        "# LLM / pipeline evaluation report",
        "",
        f"Generated: {meta['generated_at']}",
        f"Dataset: `{meta['dataset']}` version {meta['dataset_version']} — {meta['dataset_cases']} authored cases "
        f"({meta['synthetic_cases']} marked synthetic), {meta['split']} split executed.",
        f"Engine: `{meta['engine']}` · LLM enabled: `{meta['llm_enabled']}` · Prompt version: `{meta['prompt_version']}`",
        "",
        "## What this report is and is not",
        "",
        "All numbers below are computed from actual pipeline executions in this environment. They are "
        "**pass rates on author-labelled fixtures**, not independently annotated precision/recall/F1 and "
        "not a claim of production accuracy. The dataset was authored by the implementer; synthetic rows "
        "are marked. Do not reuse these numbers as a calibrated model benchmark.",
        "",
        "## Headline results",
        "",
        f"- Applicable checks passed: **{summary['applicable_checks_passed']}/{summary['applicable_checks_total']}**",
        f"- Mean latency: **{summary['latency_ms']['mean']} ms** · p95: **{summary['latency_ms']['p95']} ms** · max: **{summary['latency_ms']['max']} ms**",
        f"- Quality gate passed on {summary['dimensions']['quality_pass']['passed']}/{summary['dimensions']['quality_pass']['total']} cases",
        f"- Targeted repair triggered on {summary['repair_triggered_cases']} cases",
        f"- Crashes: {summary['crashes'] or 'none'}",
        f"- Mean transparent QA check ratio: {summary['mean_quality_check_ratio']} (check ratio, not model accuracy)",
        "",
        "## Per-dimension results",
        "",
        "| Dimension | Passed | Total | Rate |",
        "|---|---:|---:|---:|",
    ]
    for key, value in summary["dimensions"].items():
        lines.append(f"| {key} | {value['passed']} | {value['total']} | {value['rate'] if value['rate'] is not None else 'n/a'} |")
    lines += [
        "",
        "## Failures (first 20)",
        "",
        "| Case | Category | Failed checks | Notes |",
        "|---|---|---|---|",
    ]
    failed = [r for r in rows if r["applicable_passed"] < r["applicable_total"] or r["error"]]
    for r in failed[:20]:
        bad = [k for k, v in r["checks"].items() if v is False]
        lines.append(f"| {r['id']} | {r['category']} | {', '.join(bad) or 'crash'} | {(r['error'] or (r['failure_messages'][0] if r['failure_messages'] else ''))[:80]} |")
    lines += ["", f"Total failing cases: {len(failed)} of {len(rows)}.", ""]
    lines += [
        "## Reproduce",
        "",
        "```bash",
        "cd backend",
        "python -m evaluations.run_evaluation --all",
        "npx promptfoo eval -c evaluations/promptfoo/promptfooconfig.yaml",
        "```",
        "",
    ]
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--all", action="store_true", help="Run both dev and eval splits")
    parser.add_argument("--llm", action="store_true", help="Use the configured LLM gateway")
    args = parser.parse_args()

    if not args.llm:
        os.environ["LLM_PROVIDER"] = "none"
        os.environ["LLM_API_KEY"] = ""
        os.environ["LLM_BASE_URL"] = ""
    sys.path.insert(0, str(HERE.parent))
    from app.services.pipeline import analyze  # noqa: E402
    from app.config import get_settings  # noqa: E402

    data = load_dataset()
    cases = data["cases"] if args.all else [c for c in data["cases"] if c["split"] == "eval"]
    rows = [evaluate_case(case, analyze) for case in cases]
    summary = aggregate(rows)
    settings = get_settings()
    meta = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "dataset": str(DATASET.relative_to(ROOT)),
        "dataset_version": data["dataset_version"],
        "dataset_cases": len(data["cases"]),
        "synthetic_cases": sum(1 for c in data["cases"] if c["source"] == "synthetic"),
        "split": "all" if args.all else "eval",
        "llm_enabled": args.llm,
        "engine": f"{settings.llm_provider}/{settings.llm_model}" if args.llm else "deterministic-v1",
        "prompt_version": settings.prompt_version,
    }
    RESULTS.mkdir(parents=True, exist_ok=True)
    (RESULTS / "evaluation_results.json").write_text(
        json.dumps({"meta": meta, "summary": summary, "rows": rows}, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    REPORT.write_text(markdown_report(summary, meta, rows), encoding="utf-8")
    print(json.dumps({"summary": summary["applicable_checks_passed"], "total": summary["applicable_checks_total"],
                      "latency_ms": summary["latency_ms"], "report": str(REPORT)}, indent=2))
    return 0 if not summary["crashes"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
