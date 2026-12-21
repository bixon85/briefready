"""Evaluate language detection and original-offset multilingual ambiguity cues."""

from __future__ import annotations

import json
import os
from pathlib import Path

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


def main() -> None:
    data = json.loads(DATASET.read_text(encoding="utf-8"))
    rows = []
    for case in data["cases"]:
        result = analyze(case["text"], case["id"])
        lang = result["language"]
        findings = result["findings"]
        detected_cues = []
        offsets_ok = True
        for cue in case["expected_cues"]:
            matches = [f for f in findings if f.get("trigger_text") == cue]
            detected_cues.append(bool(matches))
            expected_start = case["text"].find(cue)
            offsets_ok = offsets_ok and all(
                evidence.get("start") == expected_start
                for f in matches for evidence in f.get("evidence", [])
            )
        scripts_ok = all(SCRIPT_NAMES[script] in lang["scripts"] for script in case["expected_languages"])
        ambiguous_ok = bool(case["expected_cues"]) == bool(
            [f for f in findings if f.get("type") == "vague_term" or f.get("module") == "multilingual_rules"]
        )
        rows.append({
            "id": case["id"],
            "language": case["language"],
            "detected_code": lang["code"],
            "detected_scripts": lang["scripts"],
            "mixed_language": lang.get("mixed_language", False),
            "expected_cues": case["expected_cues"],
            "detected_cues": detected_cues,
            "scripts_ok": scripts_ok,
            "cue_recall": sum(detected_cues) / len(detected_cues) if detected_cues else 1.0,
            "offsets_ok": offsets_ok,
            "ambiguity_presence_ok": ambiguous_ok,
            "disclosure_note": lang["note"],
        })

    by_language: dict[str, dict[str, float | int]] = {}
    for language in sorted({r["language"] for r in rows}):
        items = [r for r in rows if r["language"] == language]
        by_language[language] = {
            "cases": len(items),
            "script_accuracy": round(sum(1 for r in items if r["scripts_ok"]) / len(items), 4),
            "cue_recall": round(sum(r["cue_recall"] for r in items) / len(items), 4),
            "offset_accuracy": round(sum(1 for r in items if r["offsets_ok"]) / len(items), 4),
        }

    lines = [
        "# Multilingual evaluation report",
        "",
        "Dataset: `backend/evaluations/datasets/multilingual_cases.json`. Deterministic English/Hindi/Marathi ambiguity cues only; no translation and no multilingual NLI is claimed.",
        "",
        "| Language group | Cases | Script accuracy | Cue recall | Original-offset accuracy |",
        "|---|---:|---:|---:|---:|",
    ]
    for language, values in by_language.items():
        lines.append(
            f"| {language} | {values['cases']} | {values['script_accuracy']} | {values['cue_recall']} | {values['offset_accuracy']} |"
        )
    lines += [
        "",
        "## Honest limitations",
        "",
        "- Hindi and Marathi support covers ambiguity cues and script detection, not full deterministic extraction.",
        "- Unknown-language cases are disclosed, not claimed as supported.",
        "- English NLI is not applied to Hindi/Marathi; semantic_support falls back deterministically and records the reason in `semantic_support_detail.note`.",
        "- The proposed `oist/multimodal_nli_model` was not enabled: it requires a source/model audit and no verified multilingual NLI gain has been measured here.",
        "",
        "## Case details",
        "",
        "| Case | Detected code | Scripts OK | Cues detected | Offsets OK | Note |",
        "|---|---|---|---|---|---|",
    ]
    for row in rows:
        lines.append(
            f"| {row['id']} | {row['detected_code']} | {row['scripts_ok']} | {row['detected_cues']} | {row['offsets_ok']} | {row['disclosure_note']} |"
        )

    RESULTS.mkdir(parents=True, exist_ok=True)
    (RESULTS / "multilingual_results.json").write_text(
        json.dumps({"rows": rows, "by_language": by_language}, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    REPORT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(json.dumps({"cases": len(rows), "by_language": by_language, "report": str(REPORT)}, indent=2))


if __name__ == "__main__":
    main()
