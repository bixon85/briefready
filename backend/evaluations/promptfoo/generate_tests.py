"""Generate Promptfoo test cases from the labelled BriefReady dataset."""

from __future__ import annotations

import json
from pathlib import Path

HERE = Path(__file__).parent
DATASET = HERE.parent / "datasets" / "briefready_eval_v1.json"
OUTPUT = HERE / "tests.jsonl"

data = json.loads(DATASET.read_text(encoding="utf-8"))
cases = [c for c in data["cases"] if c["split"] == "eval"]
lines = []
for case in cases:
    # Skip empty/invalid text: it cannot produce a grounded quote.
    if not case["text"].strip():
        continue
    lines.append(
        json.dumps(
            {
                "description": f"{case['id']} ({case['category']})",
                "vars": {
                    "text": case["text"],
                    "category": case["category"],
                    "expected_intent": case["expect"].get("intent", "new_request"),
                    # Invalid/greeting/follow-up inputs legitimately produce no
                    # requirements. The assertion must not require extraction there.
                    "allow_empty": "true" if case["category"] in {
                        "invalid_input", "user_follow_up", "recommendation"
                    } else "false",
                },
            },
            ensure_ascii=False,
        )
    )
OUTPUT.write_text("\n".join(lines) + "\n", encoding="utf-8")
print(f"Wrote {len(lines)} Promptfoo test cases to {OUTPUT}")
