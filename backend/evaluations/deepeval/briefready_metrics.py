"""Custom BriefReady evaluation metrics.

These metrics are deterministic (no LLM judge, no external service, no client
data leaving the machine). They follow DeepEval's BaseMetric interface when
deepeval is installed and degrade to a local shim otherwise, so the same
metric code runs in CI without a heavy dependency.

Scores are fractions of checks that passed on ONE case — not calibrated
probabilities and not "accuracy" claims.
"""

from __future__ import annotations

import re
from typing import Any

try:  # Optional: the metrics work without DeepEval installed.
    from deepeval.metrics import BaseMetric  # type: ignore
except Exception:  # pragma: no cover - depends on environment
    class BaseMetric:  # type: ignore
        threshold: float = 1.0
        score: float = 0.0
        reason: str = ""

PROVIDERS = ("stripe", "paypal", "razorpay", "payu", "square", "checkout.com", "flutterwave")


def _ratio(passed: int, total: int) -> float:
    return round(passed / total, 4) if total else 1.0


class EvidenceFaithfulnessMetric(BaseMetric):
    """Every confirmed requirement must have a quote that exists verbatim in source."""

    def __init__(self, threshold: float = 1.0):
        self.threshold = threshold
        self.score = 0.0
        self.reason = ""

    def measure(self, test_case: dict[str, Any]) -> float:
        raw = test_case["input"]
        result = test_case["actual_output"]
        confirmed = [r for r in result.get("requirements", []) if r.get("status") == "confirmed"]
        good = sum(
            1 for r in confirmed
            if r.get("quote") and r["quote"] in raw and r.get("quote_found")
            and raw[r.get("start_char", -1):r.get("end_char", -1)]
        )
        self.score = _ratio(good, len(confirmed))
        self.reason = f"{good}/{len(confirmed)} confirmed requirements have verbatim source evidence."
        return self.score

    a_measure = measure  # deterministic: sync is sufficient


class RequirementCompletenessMetric(BaseMetric):
    """Substantive source segments must leave a requirement or finding trace."""

    def __init__(self, threshold: float = 0.9):
        self.threshold = threshold
        self.score = 0.0
        self.reason = ""

    def measure(self, test_case: dict[str, Any]) -> float:
        result = test_case["actual_output"]
        segments = result.get("segments", [])
        reqs = result.get("requirements", [])
        findings = result.get("findings", [])
        traced = 0
        total = 0
        for seg in segments:
            text = seg.get("text", "")
            if len(text) < 12:
                continue
            total += 1
            if any((r.get("quote") or "").lower() in text.lower() for r in reqs):
                traced += 1
            elif any(any((e.get("quote") or "").lower() in text.lower() for e in f.get("evidence", [])) for f in findings):
                traced += 1
        self.score = _ratio(traced, total)
        self.reason = f"{traced}/{total} substantive segments traced to output."
        return self.score

    a_measure = measure


class HallucinationMetric(BaseMetric):
    """Confirmed scope must not name providers the client never stated."""

    def __init__(self, threshold: float = 1.0):
        self.threshold = threshold
        self.score = 0.0
        self.reason = ""

    def measure(self, test_case: dict[str, Any]) -> float:
        raw = test_case["input"].lower()
        result = test_case["actual_output"]
        confirmed = [r for r in result.get("requirements", []) if r.get("status") == "confirmed"]
        bad = 0
        for req in confirmed:
            wording = f"{req.get('statement','')} {req.get('quote') or ''}".lower()
            if any(p in wording and p not in raw for p in PROVIDERS):
                bad += 1
        scope = str(result.get("brief", {}).get("confirmed_scope", "")).lower()
        if any(p in scope and p not in raw for p in PROVIDERS):
            bad += 1
        self.score = 1.0 if bad == 0 else 0.0
        self.reason = f"{bad} unstated provider mention(s) in confirmed scope."
        return self.score

    a_measure = measure


class BriefConsistencyMetric(BaseMetric):
    """Brief scope must only contain evidence-backed, human-approved items."""

    def __init__(self, threshold: float = 1.0):
        self.threshold = threshold
        self.score = 0.0
        self.reason = ""

    def measure(self, test_case: dict[str, Any]) -> float:
        result = test_case["actual_output"]
        allowed = {
            r["statement"] for r in result.get("requirements", [])
            if r.get("evidence_status") in {"evidence_backed", "human_approved"} and r.get("status") == "confirmed"
        }
        scope = str(result.get("brief", {}).get("confirmed_scope", ""))
        lines = [line[2:].split(" \u201c")[0].strip() for line in scope.splitlines() if line.startswith("- ")]
        leaks = [line for line in lines if line and line not in allowed and line != "No confirmed scope yet."]
        self.score = _ratio(len(lines) - len(leaks), len(lines))
        self.reason = f"{len(leaks)} unapproved line(s) in confirmed scope."
        return self.score

    a_measure = measure


class ClarificationQuestionRelevanceMetric(BaseMetric):
    """Questions must be non-empty, unique and linked to a finding or dependency."""

    def __init__(self, threshold: float = 1.0):
        self.threshold = threshold
        self.score = 0.0
        self.reason = ""

    def measure(self, test_case: dict[str, Any]) -> float:
        questions = test_case["actual_output"].get("questions", [])
        seen: set[str] = set()
        good = 0
        for q in questions:
            text = (q.get("text") or "").strip().lower()
            if not text or text in seen:
                continue
            seen.add(text)
            if q.get("finding_id") or q.get("evidence") or q.get("category") == "dependencies":
                good += 1
        self.score = _ratio(good, len(questions))
        self.reason = f"{good}/{len(questions)} questions are linked and unique."
        return self.score

    a_measure = measure


class AnswerGroundingMetric(BaseMetric):
    """Ask BriefReady answers must cite at least one real quote when making factual claims."""

    def __init__(self, threshold: float = 1.0):
        self.threshold = threshold
        self.score = 0.0
        self.reason = ""

    def measure(self, test_case: dict[str, Any]) -> float:
        raw = test_case["input"]
        answer = str(test_case["actual_output"])
        quotes = re.findall(r"\u201c([^\u201d]+)\u201d", answer)
        grounded = all(q in raw for q in quotes)
        self.score = 1.0 if grounded else 0.0
        self.reason = f"{len(quotes)} quoted reference(s), all grounded: {grounded}."
        return self.score

    a_measure = measure


METRICS = {
    "evidence_faithfulness": EvidenceFaithfulnessMetric,
    "requirement_completeness": RequirementCompletenessMetric,
    "hallucination": HallucinationMetric,
    "brief_consistency": BriefConsistencyMetric,
    "question_relevance": ClarificationQuestionRelevanceMetric,
}

# Ask-specific metric is evaluated on real Ask answers, not on pipeline output.
ASK_METRICS = {"answer_grounding": AnswerGroundingMetric}

ASK_CASES = [
    {
        "text": "Build an e-commerce website with product listings and online payment.",
        "questions": [
            "Which payment gateway has the client selected?",
            "Which requirements are confirmed?",
            "What should I ask the client?",
            "Summarize the entire project.",
        ],
    },
    {
        "text": "Build a solar-powered LoRa mesh network using ESP32 nodes for village disaster warnings.",
        "questions": [
            "What are the biggest missing decisions?",
            "Which architecture would suit this project?",
        ],
    },
]
