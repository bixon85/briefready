"""Output Quality Assurance engine (deterministic first).

Thirteen dimensions A–M are checked with transparent rules. The output is a
list of concrete failures and a check-pass ratio, never a fabricated
"accuracy" score. LLM-as-judge is deliberately NOT the default: it can be
added by the evaluation layer, calibrated against labelled examples.
"""

from __future__ import annotations

import re
from typing import Any

from app.services.evidence import validate_quote

DIMENSIONS: dict[str, str] = {
    "A_completeness": "Requirement completeness",
    "B_atomicity": "Atomicity",
    "C_evidence_accuracy": "Evidence accuracy",
    "D_semantic_support": "Semantic support",
    "E_classification": "Classification accuracy",
    "F_decision_relevance": "Missing-decision relevance",
    "G_conflict_accuracy": "Conflict accuracy",
    "H_dependency_correctness": "Dependency correctness",
    "I_risk_relevance": "Risk relevance",
    "J_question_quality": "Question quality",
    "K_brief_quality": "Brief quality",
    "L_assumption_safety": "Assumption safety",
    "M_readability": "Output readability",
}

# These are reported as suggestions/questions, never as client commitments.
PROVIDER_WORDS = ("stripe", "paypal", "razorpay", "payu", "square", "checkout.com", "flutterwave")


def _failure(dimension: str, message: str, target: str = "", blocking: bool = True) -> dict[str, Any]:
    return {"dimension": dimension, "label": DIMENSIONS[dimension], "message": message, "target": target, "blocking": blocking}


def evaluate(ctx: dict[str, Any]) -> dict[str, Any]:
    """Return a structured QA report for one analysis context."""
    raw: str = ctx.get("raw_text", "")
    reqs: list[dict[str, Any]] = ctx.get("requirements", [])
    findings: list[dict[str, Any]] = ctx.get("findings", [])
    deps: list[dict[str, Any]] = ctx.get("dependencies", [])
    questions: list[dict[str, Any]] = ctx.get("questions", [])
    brief: dict[str, Any] = ctx.get("brief", {})
    domains: list[dict[str, Any]] = ctx.get("domains", [])
    failures: list[dict[str, Any]] = []
    checks = 0
    passed = 0

    def check(condition: bool, dimension: str, message: str, target: str = "", blocking: bool = True) -> None:
        nonlocal checks, passed
        checks += 1
        if condition:
            passed += 1
        else:
            failures.append(_failure(dimension, message, target, blocking))

    # A. Completeness: each substantive segment should leave a trace in
    # requirements or findings. This is a heuristic, not a recall measurement.
    segments = ctx.get("segments", [])
    quoted_text = " ".join((r.get("quote") or "") for r in reqs).lower()
    for seg in segments:
        text = seg.get("text", "")
        if len(text.strip()) < 12:
            continue
        # Masked injection spans leave whitespace and punctuation only; they
        # are covered by the security record and are not substantive text.
        if len(re.sub(r"[^A-Za-z0-9]", "", text)) < 3:
            continue
        trace = any(
            (r.get("quote") or "").lower() in text.lower() or text.lower()[:40] in (r.get("quote") or "").lower()
            for r in reqs
        ) or any(
            (f.get("trigger_text") or "").lower() in text.lower()
            or any((e.get("quote") or "").lower() in text.lower() for e in f.get("evidence", []))
            for f in findings
        )
        check(trace, "A_completeness", "A substantive source segment has no extracted requirement or finding.", seg.get("id", ""), blocking=False)

    # B. Atomicity: a statement should not silently merge two independently
    # testable features behind a single conjunction.
    for req in reqs:
        statement = req.get("statement", "")
        conjunction = re.search(r"\band\b", statement, re.I)
        check(
            not conjunction or len(statement) < 90,
            "B_atomicity",
            "Statement may merge multiple requirements; split if independently testable.",
            req.get("id", ""),
            blocking=False,
        )

    # C. Evidence accuracy: every confirmed requirement must have a quote that
    # exists in the source at the recorded offsets.
    for req in reqs:
        if req.get("status") != "confirmed":
            continue
        quote = req.get("quote") or ""
        match = validate_quote(raw, quote) if quote else None
        offsets_ok = bool(match) and raw[req.get("start_char", -1):req.get("end_char", -1)].strip() != ""
        check(
            bool(match) and bool(req.get("quote_found")) and offsets_ok,
            "C_evidence_accuracy",
            "Confirmed requirement has missing, fabricated or misaligned evidence.",
            req.get("id", ""),
        )

    # D. Semantic support.
    for req in reqs:
        if req.get("status") == "confirmed":
            check(
                req.get("semantic_support") == "supported",
                "D_semantic_support",
                "Confirmed requirement has weak or unsupported semantic support.",
                req.get("id", ""),
            )

    # E. Classification consistency.
    for req in reqs:
        status = req.get("status")
        if status == "confirmed":
            check(req.get("evidence_status") == "evidence_backed", "E_classification", "Confirmed item is not evidence-backed.", req.get("id", ""))
        elif status == "missing":
            check(not req.get("quote"), "E_classification", "Missing decision must not carry a quotation.", req.get("id", ""))
        else:
            check(bool(req.get("reason")), "E_classification", "Unclear requirement has no explanation.", req.get("id", ""), blocking=False)

    # F. Missing-decision relevance.
    known_categories = {d["key"] for d in domains} | set(ctx.get("categories", set()))
    for req in reqs:
        if req.get("status") != "missing":
            continue
        category = req.get("category", "")
        relevant = category in known_categories or category in {"general", "other_mixed"}
        check(relevant, "F_decision_relevance", "Missing decision is not tied to a detected domain or feature.", req.get("id", ""))
        check("to be confirmed" in (req.get("reason") or "").lower() or bool(req.get("why_it_matters")),
              "F_decision_relevance", "Missing decision does not explain why it matters.", req.get("id", ""), blocking=False)

    # G. Conflict accuracy: both original statements must survive.
    for finding in findings:
        if finding.get("type") != "conflict":
            continue
        quotes = [e.get("quote", "") for e in finding.get("evidence", []) if e.get("quote")]
        check(len(quotes) >= 2, "G_conflict_accuracy", "Conflict does not preserve both original statements.", finding.get("id", ""))

    # H. Dependency correctness.
    for dep in deps:
        check(
            bool(dep.get("from_requirement")) and bool(dep.get("to_decision"))
            and dep.get("from_requirement") != dep.get("to_decision") and bool(dep.get("explanation")),
            "H_dependency_correctness", "Dependency edge is empty, self-referential or unexplained.", dep.get("id", ""), blocking=False,
        )
        check(bool(dep.get("kind")), "H_dependency_correctness", "Dependency does not distinguish explicit from inferred.", dep.get("id", ""), blocking=False)

    # I. Risk relevance: four-part explanation and evidence/missing-information reason.
    for finding in findings:
        complete = all(finding.get(k) for k in ("why_it_matters", "what_could_go_wrong", "clarification_question", "issue"))
        check(complete, "I_risk_relevance", "Finding is missing part of its four-part explanation.", finding.get("id", ""), blocking=False)
        has_basis = bool(finding.get("evidence")) or finding.get("type") == "missing_decision"
        check(has_basis, "I_risk_relevance", "Finding has no evidence or missing-information basis.", finding.get("id", ""), blocking=False)

    # J. Question quality.
    question_texts: set[str] = set()
    for question in questions:
        check(bool(question.get("text")), "J_question_quality", "Empty clarification question.", question.get("id", ""))
        check(
            bool(question.get("finding_id")) or bool(question.get("evidence")) or question.get("category") == "dependencies",
            "J_question_quality", "Question is not linked to an unresolved finding or dependency.", question.get("id", ""), blocking=False,
        )
        key = question.get("text", "").strip().lower()
        check(key not in question_texts, "J_question_quality", "Duplicate clarification question.", question.get("id", ""), blocking=False)
        question_texts.add(key)

    # K. Brief quality.
    brief_text = " ".join(f"{k} {v}" for k, v in brief.items()).lower()
    check("to be confirmed" in brief_text or "approval" in brief_text, "K_brief_quality", "Brief does not disclose unconfirmed decisions.")
    check("confirmed scope" in brief_text or "deliverables" in brief_text, "K_brief_quality", "Brief does not expose a confirmed-scope section.")
    if "e-commerce website with product listings and online payment" in brief_text:
        detected_keys = {d["key"] for d in domains}
        is_ecommerce = "ecommerce" in detected_keys or "ecommerce" in known_categories
        check(is_ecommerce, "K_brief_quality",
              "The brief uses a hardcoded e-commerce summary for a non-ecommerce project.", blocking=False)

    # L. Assumption safety: providers, frameworks and invented commitments.
    for req in reqs:
        if req.get("status") != "confirmed":
            continue
        wording = f"{req.get('statement','')} {req.get('quote') or ''}".lower()
        leaked = [p for p in PROVIDER_WORDS if p in wording and p not in raw.lower()]
        check(not leaked, "L_assumption_safety", "Confirmed requirement names an unstated provider.", req.get("id", ""))
        check(req.get("evidence_status") != "suggested_idea", "L_assumption_safety", "Suggested idea reached confirmed scope.", req.get("id", ""))
    scope = str(brief.get("confirmed_scope", "")).lower()
    check(not any(p in scope and p not in raw.lower() for p in PROVIDER_WORDS),
          "L_assumption_safety", "Brief scope names a provider the client never stated.")

    # M. Readability.
    for req in reqs:
        check(len(req.get("statement", "")) <= 160, "M_readability", "Statement is too long to read easily.", req.get("id", ""), blocking=False)

    blocking = [f for f in failures if f["blocking"]]
    by_dimension = {key: 0 for key in DIMENSIONS}
    for failure in failures:
        by_dimension[failure["dimension"]] = by_dimension.get(failure["dimension"], 0) + 1

    return {
        "passed": not blocking,
        "needs_human_review": bool(failures),
        "checks_total": checks,
        "checks_passed": passed,
        "check_ratio": round(passed / checks, 4) if checks else 1.0,
        "ratio_meaning": "Share of transparent rule checks that passed — not model accuracy.",
        "failures": failures,
        "failure_counts": by_dimension,
        "evaluator": "deterministic-v1",
    }
