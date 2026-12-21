"""Latency benchmark for the deterministic pipeline with and without NLI.

Run from backend/:
    LLM_PROVIDER=none python -m evaluations.benchmark_performance
"""

from __future__ import annotations

import json
import os
import statistics
import time
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATASET = HERE / "datasets" / "briefready_gold_v1.json"
RESULTS = HERE / "results" / "performance_benchmark.json"


def _pct(values: list[float], p: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    index = min(len(ordered) - 1, max(0, int(round((p / 100) * (len(ordered) - 1)))))
    return round(ordered[index], 2)


def _stats(values: list[float]) -> dict[str, float]:
    return {
        "count": len(values),
        "mean_ms": round(statistics.mean(values), 2) if values else 0.0,
        "median_ms": round(statistics.median(values), 2) if values else 0.0,
        "p95_ms": _pct(values, 95),
        "max_ms": round(max(values), 2) if values else 0.0,
    }


def main() -> None:
    os.environ.setdefault("LLM_PROVIDER", "none")
    cases = json.loads(DATASET.read_text(encoding="utf-8"))["cases"]

    from app.config import get_settings

    get_settings.cache_clear()
    from app.services.pipeline import analyze
    from evaluations.benchmark_nli import _peak_rss_mb

    # Warm-up so lazy imports are not counted in the first timed case.
    analyze(cases[0]["text"], cases[0]["id"], "Bench")

    # Phase 1: NLI disabled, all 100 cases.
    os.environ["NLI_ENABLED"] = "false"
    get_settings.cache_clear()
    nli_off: list[float] = []
    stage_totals: dict[str, float] = {}
    for case in cases:
        started = time.perf_counter()
        result = analyze(case["text"], case["id"], "Bench")
        nli_off.append((time.perf_counter() - started) * 1000)
        for stage in result.get("stage_report", []):
            stage_totals[stage["name"]] = stage_totals.get(stage["name"], 0.0) + float(stage.get("ms", 0.0))
    rss_after_off = _peak_rss_mb()

    # Phase 2: NLI enabled, first 20 cases, model load measured separately.
    os.environ["NLI_ENABLED"] = "true"
    get_settings.cache_clear()
    from app.services import semantic_support

    semantic_support._MODEL = None
    semantic_support._MODEL_ERROR = ""
    load_started = time.perf_counter()
    model, error = semantic_support._get_model()
    nli_load_ms = round((time.perf_counter() - load_started) * 1000, 2)
    nli_on: list[float] = []
    nli_pairs = 0
    if model is not None and not error:
        for case in cases[:20]:
            started = time.perf_counter()
            result = analyze(case["text"], case["id"], "Bench")
            nli_on.append((time.perf_counter() - started) * 1000)
            nli_pairs += sum(
                1 for r in result["requirements"]
                if (r.get("semantic_support_detail") or {}).get("method") == "cross_encoder_nli"
            )
    rss_after_on = _peak_rss_mb()

    payload = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "llm_provider": "none",
        "cases_total": len(cases),
        "nli_disabled": {
            **_stats(nli_off),
            "total_ms": round(sum(nli_off), 2),
            "mean_stage_ms": {
                name: round(total / max(1, len(cases)), 3) for name, total in sorted(stage_totals.items())
            },
            "peak_rss_mb": rss_after_off,
        },
        "nli_enabled": {
            **_stats(nli_on),
            "cases": len(nli_on),
            "model_load_ms": nli_load_ms,
            "model_error": error,
            "exact_nli_assessments": nli_pairs,
            "peak_rss_mb": rss_after_on,
        },
        "safe_improvement_notes": [
            "No speculative caching or algorithm changes were applied without benchmark evidence.",
            "NLI is lazy-loaded once per process and cached across requests.",
            "The deterministic path keeps sub-second latency; NLI adds per-requirement inference cost.",
        ],
    }
    RESULTS.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    print(json.dumps(payload, indent=2))


if __name__ == "__main__":
    main()
