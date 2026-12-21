"""Run the custom BriefReady metrics over the labelled evaluation split.

Usage (from backend/): python -m evaluations.deepeval.run_metrics
No LLM judge and no hosted service is used.
"""

from __future__ import annotations

import json
import os

# No telemetry: evaluation must not send client-derived data anywhere.
os.environ["DEEPEVAL_TELEMETRY_OPT_OUT"] = "1"
os.environ["DEEPEVAL_TELEMETRY_ENABLED"] = "false"
import statistics
import sys
from datetime import datetime, timezone
from pathlib import Path

from evaluations.deepeval.briefready_metrics import ASK_CASES, ASK_METRICS, METRICS

HERE = Path(__file__).parent
ROOT = HERE.parents[2]
DATASET = HERE.parent / "datasets" / "briefready_eval_v1.json"
RESULTS = HERE.parent / "results"
REPORT = ROOT / "docs" / "DEEPEVAL_METRICS_REPORT.md"


def main() -> int:
    os.environ["LLM_PROVIDER"] = "none"
    sys.path.insert(0, str(HERE.parent.parent))
    from app.services.pipeline import analyze  # noqa: E402
    from app.config import get_settings  # noqa: E402

    print(f"DeepEval metrics: provider={get_settings().llm_provider}", flush=True)
    data = json.loads(DATASET.read_text(encoding="utf-8"))
    cases = [c for c in data["cases"] if c["split"] == "eval"]
    rows = []
    for index, case in enumerate(cases, start=1):
        if index % 10 == 1:
            print(f"  case {index}/{len(cases)}", flush=True)
        result = analyze(case["text"], case["id"])
        tc = {"input": case["text"], "actual_output": result}
        scores = {}
        for name, cls in METRICS.items():
            metric = cls()
            metric.measure(tc)
            scores[name] = {"score": metric.score, "pass": metric.score >= metric.threshold, "reason": metric.reason}
        rows.append({"id": case["id"], "category": case["category"], "scores": scores})

    summary = {}
    for name in METRICS:
        values = [r["scores"][name]["score"] for r in rows]
        summary[name] = {
            "cases": len(values),
            "mean_score": round(statistics.mean(values), 4),
            "passed": sum(1 for r in rows if r["scores"][name]["pass"]),
            "threshold": 1.0,
        }

    # Ask-specific grounding: evaluate actual answers, not pipeline objects.
    from app.services.ask import answer as ask_answer  # noqa: E402

    ask_rows = []
    for case in ASK_CASES:
        result = analyze(case["text"], "ask_fixture")
        for question in case["questions"]:
            answer = ask_answer(question, result, "ask_fixture")
            metric = ASK_METRICS["answer_grounding"]()
            metric.measure({"input": case["text"], "actual_output": answer["answer"]})
            ask_rows.append(
                {
                    "question": question,
                    "score": metric.score,
                    "quotes": len(answer["sources"]),
                    "labels_in_answer": {
                        "recommendations": len(answer["recommendations"]),
                        "inferences": len(answer["inferences"]),
                    },
                }
            )

    RESULTS.mkdir(parents=True, exist_ok=True)
    (RESULTS / "deepeval_results.json").write_text(
        json.dumps({
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "summary": summary,
            "rows": rows,
            "ask_grounding": ask_rows,
        }, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    lines = [
        "# DeepEval-style custom metrics report",
        "",
        f"Generated: {datetime.now(timezone.utc).isoformat()}",
        f"Cases: {len(rows)} (eval split) · Dataset: v1 · Engine: deterministic-v1",
        "",
        "These are custom deterministic metrics written against DeepEval's `BaseMetric` interface. "
        "They do not call an LLM judge or any hosted service, so no client text leaves the machine. "
        "Scores are per-case check fractions; the mean is reported, not a calibrated accuracy figure.",
        "",
        "| Metric | Mean score | Cases meeting threshold | Threshold |",
        "|---|---:|---:|---:|",
    ]
    for name, data_row in summary.items():
        lines.append(f"| {name} | {data_row['mean_score']} | {data_row['passed']}/{data_row['cases']} | {data_row['threshold']} |")
    lines += ["", "## Ask BriefReady grounding (real answers)", "", "| Question | Grounded | Quotes cited | Labelled recommendations |", "|---|---:|---:|---:|"]
    for row in ask_rows:
        lines.append(
            f"| {row['question']} | {row['score']} | {row['quotes']} | {row['labels_in_answer']['recommendations']} |"
        )
    lines += ["", "A score of 1 means every quoted reference in the answer exists verbatim in the client text.",
              "", "## Failing cases", "", "| Case | Metric | Score | Reason |", "|---|---|---:|---|"]
    for row in rows:
        for name, score in row["scores"].items():
            if not score["pass"]:
                lines.append(f"| {row['id']} | {name} | {score['score']} | {score['reason'][:90]} |")
    lines += [""]
    REPORT.write_text("\n".join(lines), encoding="utf-8")
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
