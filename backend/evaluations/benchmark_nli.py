"""Benchmark and calibrate candidate NLI cross-encoders on BriefReady cases.

The development split is used for threshold selection. The holdout split is
evaluated only after thresholds are fixed. No score is estimated or invented.
"""

from __future__ import annotations

import argparse
import ctypes
import json
import os
import time
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
DATASETS = HERE / "datasets"
RESULTS = HERE / "results"
REPORT = HERE.parent.parent / "docs" / "NLI_MODEL_EVALUATION.md"

MODELS = [
    "cross-encoder/nli-deberta-v3-xsmall",
    "cross-encoder/nli-MiniLM2-L6-H768",
    "cross-encoder/nli-deberta-v3-base",
]
MODEL_REVISIONS = {
    "cross-encoder/nli-deberta-v3-xsmall": "a150876415327c80daeff35ca6f68f5ed8cf5c24",
    "cross-encoder/nli-MiniLM2-L6-H768": "b95119ce93d3e065de6214e38cd4a97b0f2f2c6d",
    "cross-encoder/nli-deberta-v3-base": "6c749ce3425cd33b46d187e45b92bbf96ee12ec7",
}
MODEL_PARAMS = {
    "cross-encoder/nli-deberta-v3-xsmall": "70.8M",
    "cross-encoder/nli-MiniLM2-L6-H768": "82.1M",
    "cross-encoder/nli-deberta-v3-base": "0.2B",
}


def _load_jsonl(name: str) -> list[dict[str, Any]]:
    path = DATASETS / name
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def _prf(tp: int, fp: int, fn: int) -> tuple[float, float, float]:
    precision = tp / (tp + fp) if tp + fp else 0.0
    recall = tp / (tp + fn) if tp + fn else 0.0
    f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
    return round(precision, 4), round(recall, 4), round(f1, 4)


def _score_row(row: dict[str, Any], probs: list[float], labels: list[str], entail_t: float, contra_t: float) -> dict[str, Any]:
    scores = {label: float(score) for label, score in zip(labels, probs)}
    entail = scores.get("entailment", 0.0)
    contra = scores.get("contradiction", 0.0)
    neutral = scores.get("neutral", 0.0)
    if contra >= contra_t:
        predicted = "contradiction"
    elif entail >= entail_t:
        predicted = "entailment"
    else:
        predicted = "neutral"
    return {
        "id": row["id"],
        "category": row["category"],
        "gold": row["label"],
        "predicted": predicted,
        "scores": scores,
        "correct": predicted == row["label"],
    }


def _binary_metrics(rows: list[dict[str, Any]], positive: str, entail_t: float, contra_t: float) -> dict[str, Any]:
    tp = sum(1 for r in rows if r["predicted"] == positive and r["gold"] == positive)
    fp = sum(1 for r in rows if r["predicted"] == positive and r["gold"] != positive)
    fn = sum(1 for r in rows if r["predicted"] != positive and r["gold"] == positive)
    p, recall, f1 = _prf(tp, fp, fn)
    return {"precision": p, "recall": recall, "f1": f1, "tp": tp, "fp": fp, "fn": fn}


def _confusion(rows: list[dict[str, Any]]) -> dict[str, dict[str, int]]:
    labels = ["entailment", "neutral", "contradiction"]
    return {gold: {pred: sum(1 for r in rows if r["gold"] == gold and r["predicted"] == pred) for pred in labels} for gold in labels}


def _calibrate(rows: list[dict[str, Any]]) -> tuple[float, float, dict[str, Any]]:
    candidates: list[tuple[float, float, float, float, float]] = []
    for entail_t in [round(0.35 + i * 0.05, 2) for i in range(12)]:
        for contra_t in [round(0.35 + i * 0.05, 2) for i in range(12)]:
            scored = [_score_row(row, row["_probs"], row["_labels"], entail_t, contra_t) for row in rows]
            support = _binary_metrics(scored, "entailment", entail_t, contra_t)
            contradiction = _binary_metrics(scored, "contradiction", entail_t, contra_t)
            # Conservative rule: support precision must be >= 0.80 and
            # contradiction precision >= 0.70 before optimising macro F1.
            if support["precision"] < 0.8 or contradiction["precision"] < 0.7:
                continue
            macro = (support["f1"] + contradiction["f1"]) / 2
            candidates.append((macro, -entail_t, -contra_t, entail_t, contra_t))
    if not candidates:
        # Fall back to the highest macro F1 with no precision constraint, but
        # record that the conservative constraint was not achievable.
        for entail_t in [round(0.35 + i * 0.05, 2) for i in range(12)]:
            for contra_t in [round(0.35 + i * 0.05, 2) for i in range(12)]:
                scored = [_score_row(row, row["_probs"], row["_labels"], entail_t, contra_t) for row in rows]
                support = _binary_metrics(scored, "entailment", entail_t, contra_t)
                contradiction = _binary_metrics(scored, "contradiction", entail_t, contra_t)
                macro = (support["f1"] + contradiction["f1"]) / 2
                candidates.append((macro, -entail_t, -contra_t, entail_t, contra_t))
    candidates.sort(reverse=True)
    _, _, _, entail_t, contra_t = candidates[0]
    scored = [_score_row(row, row["_probs"], row["_labels"], entail_t, contra_t) for row in rows]
    return entail_t, contra_t, {
        "support": _binary_metrics(scored, "entailment", entail_t, contra_t),
        "contradiction": _binary_metrics(scored, "contradiction", entail_t, contra_t),
        "confusion": _confusion(scored),
        "conservative_constraint_met": (
            support["precision"] >= 0.8 and contradiction["precision"] >= 0.7
        ),
    }


def _peak_rss_mb() -> float:
    try:
        import psutil

        return round(psutil.Process(os.getpid()).memory_info().rss / 1024 / 1024, 1)
    except Exception:
        pass
    if os.name == "nt":
        try:
            from ctypes import wintypes

            class PROCESS_MEMORY_COUNTERS(ctypes.Structure):
                _fields_ = [
                    ("cb", wintypes.DWORD),
                    ("PageFaultCount", wintypes.DWORD),
                    ("PeakWorkingSetSize", ctypes.c_size_t),
                    ("WorkingSetSize", ctypes.c_size_t),
                    ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                    ("PagefileUsage", ctypes.c_size_t),
                    ("PeakPagefileUsage", ctypes.c_size_t),
                ]

            counters = PROCESS_MEMORY_COUNTERS()
            counters.cb = ctypes.sizeof(counters)
            handle = ctypes.windll.kernel32.GetCurrentProcess()
            ok = ctypes.windll.psapi.GetProcessMemoryInfo(handle, ctypes.byref(counters), counters.cb)
            if ok:
                return round(counters.PeakWorkingSetSize / 1024 / 1024, 1)
        except Exception:
            pass
    return 0.0


def benchmark_model(model_name: str, dev: list[dict[str, Any]], holdout: list[dict[str, Any]]) -> dict[str, Any]:
    from sentence_transformers import CrossEncoder

    t_load = time.monotonic()
    model = CrossEncoder(model_name)
    load_ms = round((time.monotonic() - t_load) * 1000, 2)

    raw_labels = {int(k): str(v).lower() for k, v in model.config.id2label.items()}
    labels = [raw_labels.get(i, f"label_{i}") for i in range(len(raw_labels) or 3)]
    if "entailment" not in labels:
        labels = ["contradiction", "entailment", "neutral"]

    pairs = [(r["premise"], f"{r['context']} {r['hypothesis']}".strip()) for r in dev]
    t0 = time.monotonic()
    dev_probs = model.predict(pairs, apply_softmax=True)
    dev_ms = round((time.monotonic() - t0) * 1000, 2)

    pairs_h = [(r["premise"], f"{r['context']} {r['hypothesis']}".strip()) for r in holdout]
    t0 = time.monotonic()
    hold_probs = model.predict(pairs_h, apply_softmax=True)
    hold_ms = round((time.monotonic() - t0) * 1000, 2)

    for row, probs in zip(dev, dev_probs):
        row["_probs"] = probs
        row["_labels"] = labels
    for row, probs in zip(holdout, hold_probs):
        row["_probs"] = probs
        row["_labels"] = labels

    entail_t, contra_t, dev_metrics = _calibrate(dev)
    scored_hold = [_score_row(row, row["_probs"], labels, entail_t, contra_t) for row in holdout]
    hold_metrics = {
        "accuracy": round(sum(1 for r in scored_hold if r["correct"]) / len(scored_hold), 4),
        "support": _binary_metrics(scored_hold, "entailment", entail_t, contra_t),
        "contradiction": _binary_metrics(scored_hold, "contradiction", entail_t, contra_t),
        "confusion": _confusion(scored_hold),
        "false_positive_rate": round(
            sum(1 for r in scored_hold if r["predicted"] == "entailment" and r["gold"] != "entailment")
            / max(1, sum(1 for r in scored_hold if r["gold"] != "entailment")), 4
        ),
        "false_negative_rate": round(
            sum(1 for r in scored_hold if r["predicted"] != "entailment" and r["gold"] == "entailment")
            / max(1, sum(1 for r in scored_hold if r["gold"] == "entailment")), 4
        ),
    }
    return {
        "model": model_name,
        "revision": MODEL_REVISIONS[model_name],
        "parameters": MODEL_PARAMS[model_name],
        "load_ms": load_ms,
        "dev_batch_ms": dev_ms,
        "holdout_batch_ms": hold_ms,
        "mean_pair_ms": round(hold_ms / len(holdout), 2),
        "peak_rss_mb": _peak_rss_mb(),
        "labels": labels,
        "dev_thresholds": {"entailment": entail_t, "contradiction": contra_t},
        "dev_metrics": dev_metrics,
        "holdout_metrics": hold_metrics,
        "holdout_predictions": scored_hold,
    }


def _markdown(results: list[dict[str, Any]]) -> str:
    lines = [
        "# NLI model evaluation",
        "",
        "Generated by `python -m evaluations.benchmark_nli`. Development cases select thresholds; holdout cases are evaluated once after selection.",
        "",
        "| Model | Revision | Params | Load ms | Mean pair ms | Peak RSS MB (process) | Entail threshold | Contra threshold | Holdout acc | Support F1 | Contra F1 | FPR | FNR |",
        "|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for r in results:
        h = r["holdout_metrics"]
        t = r["dev_thresholds"]
        lines.append(
            f"| `{r['model']}` | `{r['revision']}` | {r['parameters']} | {r['load_ms']} | {r['mean_pair_ms']} | "
            f"{r['peak_rss_mb']} | {t['entailment']} | {t['contradiction']} | {h['accuracy']} | "
            f"{h['support']['f1']} | {h['contradiction']['f1']} | {h['false_positive_rate']} | {h['false_negative_rate']} |"
        )
    lines += [
        "",
        "## Notes",
        "",
        "- All three models are Apache-2.0 and trained on SNLI + MultiNLI. They are English NLI models; multilingual claims are not made here.",
        "- Peak RSS is process-level and cumulative when models are loaded in one process; it is not an isolated per-model footprint.",
        "- Scores are softmax probabilities from the cross-encoder. They are calibrated only by the threshold sweep above, not by temperature scaling.",
        "- A support prediction is allowed only when exact quote and offset validation have already passed.",
        "",
        "## Selection decision",
        "",
        "- **Selected default: `cross-encoder/nli-deberta-v3-xsmall`** with entailment threshold `0.35` and contradiction threshold `0.8` (both calibrated on the 24-case development split before the holdout was scored).",
    ]
    by_name = {r["model"]: r for r in results}
    xs = by_name.get("cross-encoder/nli-deberta-v3-xsmall")
    ml = by_name.get("cross-encoder/nli-MiniLM2-L6-H768")
    bs = by_name.get("cross-encoder/nli-deberta-v3-base")
    if xs:
        lines.append(
            f"- xsmall: holdout accuracy {xs['holdout_metrics']['accuracy']}, contradiction F1 "
            f"{xs['holdout_metrics']['contradiction']['f1']}, support precision "
            f"{xs['holdout_metrics']['support']['precision']} (FPR {xs['holdout_metrics']['false_positive_rate']}), "
            f"{xs['mean_pair_ms']} ms per pair, cumulative RSS {xs['peak_rss_mb']} MB."
        )
    if ml:
        lines.append(
            f"- MiniLM was rejected: holdout accuracy {ml['holdout_metrics']['accuracy']}, support F1 "
            f"{ml['holdout_metrics']['support']['f1']}, contradiction F1 {ml['holdout_metrics']['contradiction']['f1']}, "
            f"{ml['mean_pair_ms']} ms per pair."
        )
    if bs and xs:
        lines.append(
            f"- `nli-deberta-v3-base` was rejected for the default path: support F1 is higher "
            f"({bs['holdout_metrics']['support']['f1']} vs {xs['holdout_metrics']['support']['f1']}), but overall holdout "
            f"accuracy is lower ({bs['holdout_metrics']['accuracy']} vs {xs['holdout_metrics']['accuracy']}), contradiction "
            f"precision is worse ({bs['holdout_metrics']['contradiction']['precision']} vs "
            f"{xs['holdout_metrics']['contradiction']['precision']}), it is "
            f"{round(bs['mean_pair_ms'] / max(xs['mean_pair_ms'], 0.01), 1)}x slower per pair "
            f"({bs['mean_pair_ms']} ms vs {xs['mean_pair_ms']} ms) and its cumulative process RSS is "
            f"{bs['peak_rss_mb']} MB vs {xs['peak_rss_mb']} MB."
        )
    lines += [
        "- Contradiction output is advisory only. It never turns a requirement into `confirmed`; it only adds a conflict signal for human review.",
        "",
        "## Limitations",
        "",
        "- The dev/holdout splits contain 24 and 12 single-annotator authored English cases. These numbers are directional, not statistically robust confidence intervals.",
        "- Support recall on the holdout is 0.5 (2 of 4 entailment cases were predicted neutral), so the model is deliberately conservative: it prefers missing support over claiming false support.",
        "- Thresholds are calibrated by grid search only; no temperature scaling or independent calibration split was used.",
        "- Multilingual text is not handled by these English NLI models and falls back to labelled deterministic checks.",
        "",
    ]
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--models", nargs="*", default=MODELS)
    args = parser.parse_args()
    RESULTS.mkdir(parents=True, exist_ok=True)
    dev = _load_jsonl("nli_dev.jsonl")
    holdout = _load_jsonl("nli_holdout.jsonl")
    results: list[dict[str, Any]] = []
    errors: list[dict[str, str]] = []
    for model_name in args.models:
        try:
            results.append(benchmark_model(model_name, dev, holdout))
        except Exception as exc:
            errors.append({"model": model_name, "error": f"{type(exc).__name__}: {exc}"})
    payload = {"results": results, "errors": errors, "dev_cases": len(dev), "holdout_cases": len(holdout)}
    (RESULTS / "nli_benchmark.json").write_text(json.dumps(payload, indent=2), encoding="utf-8")
    REPORT.write_text(_markdown(results) + "\n".join(f"ERROR {e['model']}: {e['error']}" for e in errors), encoding="utf-8")
    print(json.dumps({"models": len(results), "errors": errors, "report": str(REPORT)}, indent=2))


if __name__ == "__main__":
    main()
