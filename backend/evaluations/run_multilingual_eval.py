"""Evaluate language detection, multilingual ambiguity cues, and capability extraction (P/R/F1)."""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
os.environ["LLM_PROVIDER"] = "none"
os.environ["NLI_ENABLED"] = "false"

from app.services.pipeline import analyze  # noqa: E402

HERE = Path(__file__).resolve().parent
DATASET = HERE / "datasets" / "multilingual_cases.json"
RESULTS = HERE / "results"
SCRIPT_NAMES = {
    "latin": "Latin script",
    "devanagari": "Hindi/Devanagari",
    "hiragana": "Japanese",
    "arabic": "Arabic",
}
REPORT = HERE.parent.parent / "docs" / "MULTILINGUAL_EVALUATION_REPORT.md"


def _prf(tp: int, fp: int, fn: int) -> tuple[float, float, float]:
    precision = tp / (tp + fp) if (tp + fp) else 1.0
    recall = tp / (tp + fn) if (tp + fn) else 1.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) else 0.0
    return round(precision, 4), round(recall, 4), round(f1, 4)


def main() -> None:
    data = json.loads(DATASET.read_text(encoding="utf-8"))
    rows = []
    cue_tp = cue_fp = cue_fn = 0
    req_tp = req_fp = req_fn = 0

    for case in data["cases"]:
        result = analyze(case["text"], case["id"])
        lang = result["language"]
        findings = result["findings"]
        vague_findings = [
            f for f in findings
            if f.get("type") == "vague_term" or f.get("module") == "multilingual_rules"
        ]
        found_cues = {str(f.get("trigger_text", "")).lower() for f in vague_findings if f.get("trigger_text")}
        expected_cues = [c.lower() for c in case.get("expected_cues", [])]

        detected_cues = []
        offsets_ok = True
        for cue in case.get("expected_cues", []):
            matches = [f for f in vague_findings if str(f.get("trigger_text", "")).lower() == cue.lower()]
            detected_cues.append(bool(matches))
            expected_start = case["text"].lower().find(cue.lower())
            offsets_ok = offsets_ok and all(
                evidence.get("start") == expected_start
                for f in matches for evidence in f.get("evidence", [])
            )

        c_tp = sum(1 for c in expected_cues if c in found_cues)
        c_fn = len(expected_cues) - c_tp
        c_fp = sum(1 for c in found_cues if c not in expected_cues)
        cue_tp += c_tp
        cue_fn += c_fn
        cue_fp += c_fp

        # Evaluate expected requirements (substring/case-insensitive match against confirmed statements).
        confirmed_stmts = [
            str(r.get("statement", "")).lower()
            for r in result.get("requirements", [])
            if r.get("status") == "confirmed"
        ]
        expected_reqs = [r.lower() for r in case.get("expected_requirements", [])]
        r_tp = 0
        for exp in expected_reqs:
            exp_words = set(exp.split())
            if any(exp in stmt or stmt in exp or (exp_words and exp_words.issubset(set(stmt.split()))) for stmt in confirmed_stmts):
                r_tp += 1
        r_fn = len(expected_reqs) - r_tp
        if expected_reqs:
            req_tp += r_tp
            req_fn += r_fn
            r_fp = sum(
                1 for stmt in confirmed_stmts
                if not any(exp in stmt or stmt in exp or (set(exp.split()) and set(exp.split()).issubset(set(stmt.split()))) for exp in expected_reqs)
            )
            req_fp += r_fp

        scripts_ok = all(SCRIPT_NAMES[script] in lang["scripts"] for script in case["expected_languages"])
        rows.append({
            "id": case["id"],
            "language": case["language"],
            "detected_code": lang["code"],
            "detected_scripts": lang["scripts"],
            "mixed_language": lang.get("mixed_language", False),
            "expected_cues": case.get("expected_cues", []),
            "detected_cues": detected_cues,
            "expected_requirements": case.get("expected_requirements", []),
            "req_matched": r_tp,
            "req_recall": round(r_tp / len(expected_reqs), 4) if expected_reqs else 1.0,
            "scripts_ok": scripts_ok,
            "cue_recall": round(sum(detected_cues) / len(detected_cues), 4) if detected_cues else 1.0,
            "offsets_ok": offsets_ok,
            "disclosure_note": lang["note"],
        })

    cue_p, cue_r, cue_f1 = _prf(cue_tp, cue_fp, cue_fn)
    req_p, req_r, req_f1 = _prf(req_tp, req_fp, req_fn)

    by_language: dict[str, dict[str, float | int]] = {}
    for language in sorted({r["language"] for r in rows}):
        items = [r for r in rows if r["language"] == language]
        by_language[language] = {
            "cases": len(items),
            "script_accuracy": round(sum(1 for r in items if r["scripts_ok"]) / len(items), 4),
            "cue_recall": round(sum(r["cue_recall"] for r in items) / len(items), 4),
            "req_recall": round(sum(r["req_recall"] for r in items) / len(items), 4),
            "offset_accuracy": round(sum(1 for r in items if r["offsets_ok"]) / len(items), 4),
        }

    overall = {
        "cases": len(rows),
        "ambiguity_cues": {"tp": cue_tp, "fp": cue_fp, "fn": cue_fn, "precision": cue_p, "recall": cue_r, "f1": cue_f1},
        "requirements": {"tp": req_tp, "fp": req_fp, "fn": req_fn, "precision": req_p, "recall": req_r, "f1": req_f1},
    }

    lines = [
        "# Multilingual evaluation report (v2)",
        "",
        "Dataset: `backend/evaluations/datasets/multilingual_cases.json` (20 cases across English, Hindi, Marathi, Hinglish, mixed-language, Spanish, Japanese, and Arabic).",
        "",
        "## Overall Precision / Recall / F1",
        "",
        "| Metric | TP | FP | FN | Precision | Recall | F1 |",
        "|---|---:|---:|---:|---:|---:|---:|",
        f"| Ambiguity cues | {cue_tp} | {cue_fp} | {cue_fn} | {cue_p} | {cue_r} | {cue_f1} |",
        f"| Requirement extraction | {req_tp} | {req_fp} | {req_fn} | {req_p} | {req_r} | {req_f1} |",
        "",
        "| Language group | Cases | Script accuracy | Cue recall | Req recall | Original-offset accuracy |",
        "|---|---:|---:|---:|---:|---:|",
    ]
    for language, values in by_language.items():
        lines.append(
            f"| {language} | {values['cases']} | {values['script_accuracy']} | {values['cue_recall']} | {values['req_recall']} | {values['offset_accuracy']} |"
        )
    lines += [
        "",
        "## Case details",
        "",
        "| Case | Detected code | Scripts OK | Cue recall | Req recall | Offsets OK |",
        "|---|---|---|---|---|---|",
    ]
    for row in rows:
        lines.append(
            f"| {row['id']} | {row['detected_code']} | {row['scripts_ok']} | {row['cue_recall']} | {row['req_recall']} | {row['offsets_ok']} |"
        )

    RESULTS.mkdir(parents=True, exist_ok=True)
    (RESULTS / "multilingual_results.json").write_text(
        json.dumps({"dataset_version": data["dataset_version"], "overall": overall, "rows": rows, "by_language": by_language}, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )
    REPORT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(json.dumps({"overall": overall, "by_language": by_language}, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
