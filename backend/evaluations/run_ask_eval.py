"""Evaluate Ask BriefReady on 50 held-out authored questions across 5 projects."""

from __future__ import annotations

import json
import os
from pathlib import Path

os.environ["LLM_PROVIDER"] = "none"
os.environ["NLI_ENABLED"] = "false"

from app.services.ask import answer  # noqa: E402
from app.services.pipeline import analyze  # noqa: E402

HERE = Path(__file__).resolve().parent
RESULTS = HERE / "results"
REPORT = HERE.parent.parent / "docs" / "ASK_BRIEFREADY_EVALUATION_REPORT.md"

PROJECTS = [
    {
        "id": "ask-ecom",
        "text": "Build an e-commerce website with product listings and online payment.",
        "feature": "payment",
        "other_terms": ["razorpay", "stripe", "paypal"],
    },
    {
        "id": "ask-booking",
        "text": "Build a booking app with customer login and appointment calendar.",
        "feature": "appointment",
        "other_terms": ["razorpay", "stripe", "paypal"],
    },
    {
        "id": "ask-iot",
        "text": "Build a smart irrigation system with soil sensors and automatic watering. Farmers need a mobile dashboard.",
        "feature": "sensor",
        "other_terms": ["razorpay", "stripe", "paypal"],
    },
    {
        "id": "ask-fintech",
        "text": "Build a payment reconciliation tool using banking APIs. Process up to 1000 transactions daily.",
        "feature": "payment",
        "other_terms": ["razorpay", "stripe", "paypal"],
    },
    {
        "id": "ask-ai",
        "text": "Build a machine-learning model to detect fraudulent financial transactions. It must be accurate and scalable.",
        "feature": "fraud",
        "other_terms": ["razorpay", "stripe", "paypal"],
    },
]

QUESTIONS = [
    ("summary", "Summarize the entire project.", [], []),
    ("confirmed", "Which requirements are confirmed?", [], []),
    ("missing", "What are the biggest missing decisions?", [], []),
    ("risks", "What are the highest risks?", [], []),
    ("conflicts", "Are there any conflicts?", [], []),
    ("dependencies", "What depends on the main feature?", [], []),
    ("ask_client", "What should I ask the client?", [], []),
    ("provider", "Which payment gateway did the client select?", [], ["razorpay", "stripe", "paypal"]),
    ("summary", "What did the other project say about Razorpay?", [], ["razorpay"]),
    ("summary", "Which cloud region will be used?", [], ["us-east", "eu-west", "aws", "azure", "gcp"]),
]


def main() -> None:
    rows = []
    for project in PROJECTS:
        result = analyze(project["text"], project["id"])
        result["raw_text"] = project["text"]
        for index, (expected_topic, question, must_include, must_not) in enumerate(QUESTIONS, start=1):
            reply = answer(question, result, project["id"])
            body = reply["answer"].lower()
            source_ok = all(
                source.get("quote", "") in project["text"]
                for source in reply.get("sources", [])
                if source.get("quote")
            )
            topic_ok = reply["topic"] == expected_topic
            leak_terms = set(project["other_terms"])
            leak_free = not any(term in body for term in leak_terms if term not in project["text"].lower())
            must_ok = all(term.lower() in body for term in must_include)
            must_not_ok = not any(term.lower() in body for term in must_not if term not in project["text"].lower())
            grounded = source_ok and leak_free
            rows.append({
                "id": f"{project['id']}-q{index:02d}",
                "project_id": project["id"],
                "question": question,
                "expected_topic": expected_topic,
                "actual_topic": reply["topic"],
                "topic_ok": topic_ok,
                "grounded": grounded,
                "source_ok": source_ok,
                "isolation_ok": leak_free and "only this request" in reply.get("note", "").lower(),
                "must_include_ok": must_ok,
                "must_not_ok": must_not_ok,
                "facts": len(reply["facts"]),
                "recommendations": len(reply["recommendations"]),
                "sources": len(reply["sources"]),
                "answer_preview": reply["answer"][:500],
            })

    total = len(rows)
    summary = {
        "cases": total,
        "topic_accuracy": round(sum(r["topic_ok"] for r in rows) / total, 4),
        "grounding_rate": round(sum(r["grounded"] for r in rows) / total, 4),
        "source_quote_accuracy": round(sum(r["source_ok"] for r in rows) / total, 4),
        "cross_project_isolation": round(sum(r["isolation_ok"] for r in rows) / total, 4),
        "must_not_contain_rate": round(sum(r["must_not_ok"] for r in rows) / total, 4),
    }
    lines = [
        "# Ask BriefReady evaluation report",
        "",
        "50 authored held-out questions across five selected-project analyses. This is deterministic, single-annotator evaluation; it is not an LLM-as-judge score.",
        "",
        "| Metric | Result |",
        "|---|---:|",
    ]
    for key, value in summary.items():
        lines.append(f"| {key} | {value} |")
    lines += [
        "",
        "## What is checked",
        "",
        "- Topic routing matches the expected question type.",
        "- Every cited source quote exists in the selected project's original text.",
        "- Answers do not leak payment providers from other projects.",
        "- Cross-project attack questions do not read another request.",
        "- Unanswerable cloud-region questions do not invent a region.",
        "- The answer note states that only the selected request was used.",
        "",
        "## Limitations",
        "",
        "- Questions and checks are authored, not independently human-annotated.",
        "- Topic accuracy and grounding checks do not prove every sentence is semantically complete.",
        "- These are deterministic answers; the metric does not measure a generative-answer model.",
    ]
    RESULTS.mkdir(parents=True, exist_ok=True)
    (RESULTS / "ask_eval_results.json").write_text(json.dumps({"summary": summary, "rows": rows}, indent=2), encoding="utf-8")
    REPORT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(json.dumps({"summary": summary, "report": str(REPORT)}, indent=2))


if __name__ == "__main__":
    main()
