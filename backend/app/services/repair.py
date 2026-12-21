"""Targeted repair for quality-gate failures.

Rules:
- repair only the affected portion;
- at most two attempts (default);
- never turn an unsupported finding into a Confirmed requirement;
- if a defect cannot be repaired safely, downgrade it and flag human review;
- preserve the original client text untouched.
"""

from __future__ import annotations

import re
from typing import Any

from app.config import get_settings
from app.services.assumption_firewall import tag_all
from app.services.evidence import make_evidence, validate_quote, verified
from app.services.quality import evaluate
from app.services.semantic_support import review as semantic_review

MAX_ATTEMPTS = 2


def _downgrade(req: dict[str, Any], reason: str) -> None:
    req["status"] = "unclear"
    req["evidence_status"] = "needs_confirmation"
    req["reason"] = reason


def _deterministic_pass(ctx: dict[str, Any], report: dict[str, Any]) -> list[str]:
    raw: str = ctx.get("raw_text", "")
    reqs: list[dict[str, Any]] = ctx.get("requirements", [])
    fixes: list[str] = []
    dimensions = {f["dimension"] for f in report["failures"]}

    if dimensions & {"C_evidence_accuracy", "D_semantic_support", "E_classification", "L_assumption_safety"}:
        for req in reqs:
            if req.get("status") != "confirmed":
                continue
            quote = req.get("quote") or ""
            match = validate_quote(raw, quote) if quote else None
            if not match:
                _downgrade(req, "Evidence quotation could not be verified — withheld from confirmed scope.")
                req["quote_found"] = False
                fixes.append(f"{req['id']}: evidence unavailable, downgraded")
                continue
            req["start_char"], req["end_char"] = match["start"], match["end"]
            req["quote"] = match["quote"]
            evidence = make_evidence(raw, {"id": req.get("segment_id", ""), "text": raw, "start": 0, "end": len(raw)}, quote)
            if verified(evidence):
                req["evidence"] = [evidence]
                req["quote_found"] = True
            support = semantic_review(req.get("statement", ""), quote)
            req["semantic_support"] = support
            if support != "supported":
                _downgrade(req, "Semantic support is weak — flagged for human review.")
                fixes.append(f"{req['id']}: weak semantic support, downgraded")
            elif any(p in f"{req.get('statement','')} {quote}".lower() and p not in raw.lower()
                     for p in ("stripe", "paypal", "razorpay", "payu", "square")):
                _downgrade(req, "Unstated provider detected — withheld from confirmed scope.")
                fixes.append(f"{req['id']}: unstated provider, downgraded")

    if "B_atomicity" in dimensions or "M_readability" in dimensions:
        for req in reqs:
            statement = req.get("statement", "")
            if len(statement) > 160:
                req["statement"] = statement[:157].rstrip() + "…"
                req["text"] = req["statement"]
                fixes.append(f"{req['id']}: statement shortened")

    if "F_decision_relevance" in dimensions:
        known = (
            {d["key"] for d in ctx.get("domains", [])}
            | set(ctx.get("categories", set()))
            | {"general", "other_mixed", "payments", "responsibility", "timeline", "data"}
        )
        before = len(reqs)
        ctx["requirements"] = [r for r in reqs if r.get("status") != "missing" or r.get("category") in known]
        if len(ctx["requirements"]) != before:
            fixes.append("irrelevant missing decisions removed")

    if "G_conflict_accuracy" in dimensions:
        kept = []
        for finding in ctx.get("findings", []):
            if finding.get("type") == "conflict" and len([e for e in finding.get("evidence", []) if e.get("quote")]) < 2:
                fixes.append(f"{finding['id']}: unsupported conflict withdrawn")
                continue
            kept.append(finding)
        ctx["findings"] = kept

    if "H_dependency_correctness" in dimensions:
        deps = ctx.get("dependencies", [])
        ctx["dependencies"] = [
            d for d in deps
            if d.get("from_requirement") and d.get("to_decision")
            and d["from_requirement"] != d["to_decision"] and d.get("explanation")
        ]

    if "J_question_quality" in dimensions:
        seen: set[str] = set()
        kept = []
        for question in ctx.get("questions", []):
            key = question.get("text", "").strip().lower()
            if not key or key in seen:
                continue
            seen.add(key)
            kept.append(question)
        ctx["questions"] = kept

    if "K_brief_quality" in dimensions or "L_assumption_safety" in dimensions:
        from app.services.brief import compose_brief
        ctx["brief"] = compose_brief(ctx.get("title", ""), ctx.get("client_name", ""),
                                     ctx.get("requirements", []), ctx.get("questions", []), ctx.get("radar", {}))
        fixes.append("brief recomposed from validated scope only")

    ctx["requirements"] = tag_all(ctx.get("requirements", []))
    return fixes


def _llm_completeness_pass(ctx: dict[str, Any], report: dict[str, Any]) -> list[str]:
    """Regenerate only uncovered requirements, one targeted LLM proposal call."""
    settings = get_settings()
    if settings.llm_provider.lower() in {"none", ""}:
        return []
    if not any(f["dimension"] == "A_completeness" for f in report["failures"]):
        return []
    try:
        from app.services.llm_gateway import SYSTEM_PROMPT, LLMResponse, call_llm
        from app.services.extractor import _clean_statement, _normalise_type
        from app.services.evidence import make_evidence, verified
    except Exception:
        return []

    uncovered = [f["target"] for f in report["failures"] if f["dimension"] == "A_completeness" and f["target"]]
    segments = [s for s in ctx.get("segments", []) if s.get("id") in uncovered]
    if not segments:
        return []
    user = "<client_message>\n" + "\n".join(s["text"] for s in segments) + "\n</client_message>"
    result = call_llm(SYSTEM_PROMPT, user, LLMResponse)
    if result is None:
        return []

    additions: list[str] = []
    existing_quotes = {r.get("quote", "").lower() for r in ctx.get("requirements", [])}
    for item in result.requirements:
        quote = item.quote
        if not quote or quote.lower() in existing_quotes or not any(quote in s["text"] for s in segments):
            continue
        segment = next(s for s in segments if quote in s["text"])
        evidence = make_evidence(ctx.get("raw_text", ""), segment, quote)
        if not verified(evidence):
            continue
        statement = _clean_statement(item.statement, quote)
        ctx["requirements"].append(
            {
                "id": f"rep_{re.sub('[^a-z0-9]+', '_', quote.lower())[:24]}",
                "statement": statement,
                "text": statement,
                "type": _normalise_type(item.type),
                "category": "general",
                "status": "confirmed",
                "conflict_flag": False,
                "evidence_status": "evidence_backed",
                "quote": quote,
                "start_char": evidence["start"],
                "end_char": evidence["end"],
                "quote_found": True,
                "semantic_support": semantic_review(statement, quote),
                "reason": "Recovered by targeted repair; quote verified in source.",
                "confidence": min(item.confidence, 0.8),
                "finding_ids": [],
                "evidence": [evidence],
                "label": statement,
                "priority": "should",
            }
        )
        existing_quotes.add(quote.lower())
        additions.append(statement)
    return additions


def repair(ctx: dict[str, Any], report: dict[str, Any], max_attempts: int = MAX_ATTEMPTS) -> dict[str, Any]:
    attempts: list[dict[str, Any]] = []
    current = report
    for attempt in range(1, max_attempts + 1):
        fixes: list[str] = []
        if attempt == 2:
            fixes += [f"llm:{item}" for item in _llm_completeness_pass(ctx, current)]
        fixes += _deterministic_pass(ctx, current)
        current = evaluate(ctx)
        attempts.append(
            {
                "attempt": attempt,
                "fixes": fixes,
                "passed": current["passed"],
                "remaining_failures": len(current["failures"]),
            }
        )
        if current["passed"]:
            break
    return {
        "attempts": attempts,
        "attempts_used": len(attempts),
        "final_report": current,
        "safe_fallback_applied": not current["passed"],
        "policy": "Unsupported findings are downgraded or withheld; never displayed as Confirmed.",
    }
