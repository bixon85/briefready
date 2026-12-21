"""Run precision/recall/F1 and supporting metrics against the gold dataset.

This runner forces the deterministic provider so the measurement is reproducible.
It does not claim human annotation or calibrated production accuracy.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
from collections import defaultdict
from pathlib import Path
from typing import Any

os.environ["LLM_PROVIDER"] = "none"
os.environ["LLM_API_KEY"] = ""
os.environ["LLM_BASE_URL"] = ""
os.environ["NLI_ENABLED"] = "false"

from app.services.pipeline import analyze  # noqa: E402

HERE = Path(__file__).resolve().parent
DATASET = HERE.parent / "datasets" / "briefready_gold_v1.json"
RESULTS = HERE.parent / "results"
REPORT = HERE.parent.parent.parent / "docs" / "GROUND_TRUTH_EVALUATION_REPORT.md"
PROVIDER_WORDS = ("stripe", "paypal", "razorpay", "plaid", "square")


def _norm(text: str) -> str:
    return " ".join(re.findall(r"[a-z0-9]+", (text or "").lower()))


def _tokens(text: str) -> set[str]:
    return {w for w in _norm(text).split() if len(w) > 2}


def _prf(tp: int, fp: int, fn: int) -> dict[str, float | int]:
    precision = tp / (tp + fp) if tp + fp else 0.0
    recall = tp / (tp + fn) if tp + fn else 0.0
    f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
    return {"tp": tp, "fp": fp, "fn": fn, "precision": round(precision, 4), "recall": round(recall, 4), "f1": round(f1, 4)}


def _match_requirements(gold: list[dict[str, Any]], predicted: list[dict[str, Any]]) -> list[tuple[dict[str, Any], dict[str, Any]]]:
    used: set[int] = set()
    pairs: list[tuple[dict[str, Any], dict[str, Any]]] = []
    for g in gold:
        g_tokens = _tokens(g["statement"])
        best: tuple[int, float] | None = None
        for index, p in enumerate(predicted):
            if index in used or p.get("status") == "missing":
                continue
            p_tokens = _tokens(p.get("statement", ""))
            if not p_tokens:
                continue
            overlap = len(g_tokens & p_tokens) / max(1, len(g_tokens | p_tokens))
            same_span = bool(g.get("quote") and g["quote"] == p.get("quote"))
            g_quote = g.get("quote", "")
            p_quote = p.get("quote") or ""
            contained = bool(g_quote and p_quote and (g_quote in p_quote or p_quote in g_quote))
            subset = bool(g_tokens and p_tokens and (g_tokens <= p_tokens or p_tokens <= g_tokens))
            score = 1.0 if same_span else 0.9 if contained else 0.85 if subset else overlap
            if score >= 0.6 and (best is None or score > best[1]):
                best = (index, score)
        if best:
            used.add(best[0])
            pairs.append((g, predicted[best[0]]))
    return pairs


def _evaluate_case(case: dict[str, Any]) -> dict[str, Any]:
    result = analyze(case["text"], case["id"], "GoldEval")
    gold_reqs = case["requirements"]
    pred_reqs = [r for r in result["requirements"] if r.get("status") != "missing"]
    pairs = _match_requirements(gold_reqs, pred_reqs)

    quote_total = 0
    quote_match = 0
    offset_match = 0
    for req in pred_reqs:
        quote = req.get("quote") or ""
        if not quote:
            continue
        quote_total += 1
        found = case["text"].find(quote)
        if found >= 0:
            quote_match += 1
            if req.get("start_char") == found and req.get("end_char") == found + len(quote):
                offset_match += 1

    status_confusion: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    for gold, pred in pairs:
        status_confusion[gold["status"]][pred.get("status", "unknown")] += 1

    gold_amb = set(case["ambiguity_categories"])
    pred_amb = set()
    for finding in result["findings"]:
        if finding.get("ambiguity_category"):
            pred_amb.add(finding["ambiguity_category"])
        elif finding.get("type") == "vague_term":
            pred_amb.add("vague")

    gold_missing = {_norm(m["statement"]) for m in case["missing_decisions"]}
    pred_missing = {
        _norm(r["statement"]) for r in result["requirements"] if r.get("status") == "missing"
    }
    shared_missing = gold_missing & pred_missing
    # Fair retrieval match: predicted missing items are phrased as questions
    # (e.g. "What is the hosting provider?"), so exact string equality is too
    # strict. Accept token-subset containment or Jaccard >= 0.5.
    gold_missing_tokens = [(_norm(m["statement"]), _tokens(m["statement"])) for m in case["missing_decisions"]]
    pred_missing_tokens = [(_norm(s), _tokens(s)) for s in sorted(pred_missing)]
    used_pred: set[int] = set()
    missing_tp = 0
    for g_norm, g_tok in gold_missing_tokens:
        for index, (p_norm, p_tok) in enumerate(pred_missing_tokens):
            if index in used_pred:
                continue
            jaccard = len(g_tok & p_tok) / max(1, len(g_tok | p_tok)) if g_tok and p_tok else 0.0
            if g_norm == p_norm or (g_norm and g_norm in p_norm) or (g_tok and g_tok <= p_tok) or jaccard >= 0.5:
                used_pred.add(index)
                missing_tp += 1
                break

    gold_conflicts = {
        frozenset(_norm(q) for q in c["statements"]) for c in case["conflicts"]
    }
    pred_conflicts: list[set[str]] = []
    for finding in result["findings"]:
        if finding.get("type") != "conflict":
            continue
        pred_conflicts.append({
            _norm(e.get("quote", "")) for e in finding.get("evidence", []) if e.get("quote")
        })
    conflict_pairs = []
    for gold_pair in gold_conflicts:
        for pred_pair in pred_conflicts:
            if all(any(g in p or p in g for p in pred_pair) for g in gold_pair):
                conflict_pairs.append(gold_pair)
                break

    questions = result["questions"]
    relevant_questions = 0
    linked_questions = 0
    assumption_questions = 0
    for question in questions:
        q = _norm(question.get("text", ""))
        if any(_tokens(item.get("statement", "")) & _tokens(q) for item in case["missing_decisions"]):
            relevant_questions += 1
        if question.get("finding_id") or question.get("evidence") or question.get("category") == "dependencies":
            linked_questions += 1
        if any(word in q for word in PROVIDER_WORDS) and not any(word in case["text"].lower() for word in PROVIDER_WORDS):
            assumption_questions += 1

    brief_text = " ".join(f"{k} {v}" for k, v in result["brief"].items()).lower()
    confirmed_statements = [_norm(r["statement"]) for r in gold_reqs]
    brief_coverage = sum(1 for s in confirmed_statements if s and s in _norm(brief_text))
    unsupported_brief = [w for w in PROVIDER_WORDS if w in brief_text and w not in case["text"].lower()]

    return {
        "id": case["id"],
        "domain": case["domain"],
        "split": case["split"],
        "requirements": _prf(len(pairs), len(pred_reqs) - len(pairs), len(gold_reqs) - len(pairs)),
        "evidence": {
            "quote_match_accuracy": round(quote_match / quote_total, 4) if quote_total else 1.0,
            "offset_accuracy": round(offset_match / quote_total, 4) if quote_total else 1.0,
            "quote_total": quote_total,
        },
        "status_confusion": {k: dict(v) for k, v in status_confusion.items()},
        "ambiguity": _prf(len(gold_amb & pred_amb), len(pred_amb - gold_amb), len(gold_amb - pred_amb)),
        "missing": {
            "retrieved": len(shared_missing),
            "matched": missing_tp,
            "gold_total": len(gold_missing),
            "predicted_total": len(pred_missing),
            "additional_not_annotated": len(pred_missing) - missing_tp,
            "missed": len(gold_missing) - missing_tp,
            **_prf(missing_tp, len(pred_missing) - missing_tp, len(gold_missing) - missing_tp),
        },
        "conflicts": _prf(len(conflict_pairs), len(pred_conflicts) - len(conflict_pairs), len(gold_conflicts) - len(conflict_pairs)),
        "questions": {
            "total": len(questions),
            "relevant": relevant_questions,
            "linked": linked_questions,
            "unsupported_assumptions": assumption_questions,
        },
        "brief": {
            "confirmed_coverage": round(brief_coverage / len(confirmed_statements), 4) if confirmed_statements else 1.0,
            "unsupported_claims": unsupported_brief,
        },
    }


def _aggregate(rows: list[dict[str, Any]]) -> dict[str, Any]:
    def mean(path: str) -> float:
        values = []
        for row in rows:
            value: Any = row
            for part in path.split("."):
                value = value.get(part, 0) if isinstance(value, dict) else 0
            values.append(float(value))
        return round(sum(values) / len(values), 4) if values else 0.0

    confusion: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    for row in rows:
        for gold_status, preds in row["status_confusion"].items():
            for pred_status, count in preds.items():
                confusion[gold_status][pred_status] += count

    return {
        "cases": len(rows),
        "requirement_precision": mean("requirements.precision"),
        "requirement_recall": mean("requirements.recall"),
        "requirement_f1": mean("requirements.f1"),
        "quote_match_accuracy": mean("evidence.quote_match_accuracy"),
        "offset_accuracy": mean("evidence.offset_accuracy"),
        "ambiguity_precision": mean("ambiguity.precision"),
        "ambiguity_recall": mean("ambiguity.recall"),
        "conflict_precision": mean("conflicts.precision"),
        "conflict_recall": mean("conflicts.recall"),
        "missing_retrieved": sum(r["missing"]["retrieved"] for r in rows),
        "missing_matched_fuzzy": sum(r["missing"]["matched"] for r in rows),
        "missing_precision": mean("missing.precision"),
        "missing_recall": mean("missing.recall"),
        "missing_f1": mean("missing.f1"),
        "missing_gold_total": sum(r["missing"]["gold_total"] for r in rows),
        "missing_additional_not_annotated": sum(r["missing"]["additional_not_annotated"] for r in rows),
        "question_relevance": round(
            sum(r["questions"]["relevant"] for r in rows) / max(1, sum(r["questions"]["total"] for r in rows)), 4
        ),
        "brief_coverage": mean("brief.confirmed_coverage"),
        "status_confusion": {k: dict(v) for k, v in confusion.items()},
    }


def _markdown(payload: dict[str, Any]) -> str:
    overall = payload["overall"]
    domains = payload["by_domain"]
    lines = [
        "# Ground-truth evaluation report",
        "",
        f"Dataset `{payload['dataset_version']}` sha256 `{payload['sha256']}`. Cases: {payload['case_count']}; domains: {payload['domain_count']}.",
        "",
        "**Annotation honesty:** this dataset is implementer-authored and single-annotator. It is not independent human ground truth. These numbers are measured extraction performance on synthetic cases, not production accuracy.",
        "",
        "## Overall",
        "",
        "| Metric | Value |",
        "|---|---:|",
    ]
    for key, value in overall.items():
        if key == "status_confusion":
            continue
        lines.append(f"| {key} | {value} |")
    lines += ["", "## Status confusion (gold → predicted)", "", "| Gold \\ Predicted | confirmed | unclear | missing |", "|---|---:|---:|---:|"]
    for gold in ("confirmed", "unclear", "missing"):
        row = overall["status_confusion"].get(gold, {})
        lines.append(f"| {gold} | {row.get('confirmed', 0)} | {row.get('unclear', 0)} | {row.get('missing', 0)} |")
    lines += ["", "## By domain", "", "| Domain | Cases | Req P | Req R | Req F1 | Quote acc | Offset acc |", "|---|---:|---:|---:|---:|---:|---:|"]
    for domain, values in sorted(domains.items()):
        lines.append(
            f"| {domain} | {values['cases']} | {values['requirement_precision']} | {values['requirement_recall']} | "
            f"{values['requirement_f1']} | {values['quote_match_accuracy']} | {values['offset_accuracy']} |"
        )
    lines += [
        "",
        "## Honest limitations",
        "",
        "- No second independent annotator; inter-annotator agreement cannot be computed.",
        "- Cases are synthetic, not real client records.",
        "- Requirement matching uses exact source spans, quote containment, token-subset checks and normalized token Jaccard; it is one documented policy, not a universal semantic equivalence proof.",
        "- `missing_additional_not_annotated` counts decisions produced beyond the hand-labelled required set. Without a second annotator these cannot honestly be classified as irrelevant, so they are not reported as false positives.",
        "- Missing decisions are matched by normalized containment or token Jaccard >= 0.5 because predicted items are phrased as questions; this is a retrieval check, not proof of semantic equivalence.",
        "- `question_relevance` counts a question as relevant only when its tokens overlap a gold missing decision. Questions about other real ambiguities are counted as not relevant under this strict definition.",
        "- The ambiguity labels were spot-checked during this evaluation and several look inconsistent (for example precise dates such as 'by 15 March 2026' labelled temporal, and precise numbers such as '1000 users' labelled quantitative). Ambiguity, conflict and question metrics therefore reflect a weak single-annotator gold set, not verified human ground truth; they must not be used to claim production quality until an independent reviewer relabels them.",
        "- Held-out `eval` cases were not used to tune prompts or thresholds in this runner.",
    ]
    return "\n".join(lines) + "\n"


def main() -> None:
    raw = DATASET.read_text(encoding="utf-8")
    payload_in = json.loads(raw)
    rows = [_evaluate_case(case) for case in payload_in["cases"]]
    by_domain: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in rows:
        by_domain[row["domain"]].append(row)
    payload = {
        "dataset_version": payload_in["dataset_version"],
        "sha256": hashlib.sha256(raw.encode("utf-8")).hexdigest(),
        "case_count": len(rows),
        "domain_count": len(by_domain),
        "overall": _aggregate(rows),
        "by_domain": {domain: _aggregate(items) for domain, items in by_domain.items()},
        "cases": rows,
    }
    RESULTS.mkdir(parents=True, exist_ok=True)
    (RESULTS / "gold_metrics.json").write_text(json.dumps(payload, indent=2), encoding="utf-8")
    REPORT.write_text(_markdown(payload), encoding="utf-8")
    print(json.dumps({"cases": len(rows), "report": str(REPORT), "overall": payload["overall"]}, indent=2))


if __name__ == "__main__":
    main()
