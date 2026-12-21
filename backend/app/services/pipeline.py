"""Multi-stage BriefReady analysis orchestrator.

Stages 01–18 each return structured data, record timing, and handle their own
errors. The quality gate (17) runs before anything is returned, with a bounded
targeted repair loop. Model output is a proposal; deterministic evidence and
QA decide what may be presented as confirmed.
"""

from __future__ import annotations

import re
import time
import uuid
from typing import Any, Callable

from app.config import get_settings
from app.services import ambiguity_taxonomy, domains as domain_engine, extractor, language, multilingual_rules, rules, usage_tracking
from app.services.assumption_firewall import tag_all
from app.services.brief import compose_brief
from app.services.dependencies import build as build_legacy_dependencies
from app.services.questions import build_questions
from app.services.evidence import make_evidence, verified
from app.services.quality import evaluate as evaluate_quality
from app.services.repair import repair as repair_output
from app.services.risk import score_radar
from app.services.segmenter import engine_name as segmenter_engine, segment
from app.services.semantic_support import review_requirements
from app.services.status import apply_statuses


def _missing_requirement(spec: dict[str, Any]) -> dict[str, Any]:
    """Missing items come from rules/profiles, never the LLM; they have no quote."""
    # Keep the full id within the 36-char schema column: "missing_" (8) +
    # 8 hex chars + "_" + at most 18 slug chars = 35.
    slug = re.sub(r"[^a-z0-9]+", "_", spec["statement"].lower())[:18].strip("_")
    return {
        "id": f"missing_{uuid.uuid4().hex[:8]}_{slug}".rstrip("_"),
        "statement": spec["statement"],
        "text": spec["statement"],
        "type": "decision",
        "category": spec["category"],
        "status": "missing",
        "conflict_flag": False,
        "evidence_status": "needs_confirmation",
        "quote": None,
        "start_char": -1,
        "end_char": -1,
        "quote_found": False,
        "semantic_support": "unsupported",
        "reason": spec.get("why_it_matters", "Relevant decision not stated by the client — to be confirmed."),
        "why_it_matters": spec.get("why_it_matters", "This decision affects scope, cost or delivery."),
        "confidence": 0.8,
        "finding_ids": [],
        "evidence": [],
        "label": "Missing decision",
        "priority": "must",
    }


def _dedupe_requirements(requirements: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Keep the first canonical statement for each source phrase."""
    kept: list[dict[str, Any]] = []
    quotes: list[str] = []
    for req in requirements:
        quote = req.get("quote") or ""
        if quote and any(extractor._phrases_match(quote, other) for other in quotes):
            continue
        quotes.append(quote)
        kept.append(req)
    return kept


def _dedupe_missing(requirements: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Merge semantically equivalent missing decisions from rules and profiles."""
    kept: list[dict[str, Any]] = []
    for req in requirements:
        if req.get("status") != "missing":
            kept.append(req)
            continue
        words = set(re.findall(r"[a-z]{4,}", extractor._canonical_phrase(req.get("statement", ""))))
        duplicate = False
        for other in kept:
            if other.get("status") != "missing":
                continue
            # Provider selection is a distinct decision from currencies/methods.
            req_provider = "provider" in req.get("statement", "").lower()
            other_provider = "provider" in other.get("statement", "").lower()
            if req_provider != other_provider:
                continue
            other_words = set(re.findall(r"[a-z]{4,}", extractor._canonical_phrase(other.get("statement", ""))))
            if words and other_words and len(words & other_words) / len(words | other_words) >= 0.45:
                duplicate = True
                break
        if not duplicate:
            kept.append(req)
    return kept


def _finding_from_span(span: dict[str, Any], segment: dict[str, Any], raw_text: str) -> dict[str, Any]:
    evidence = make_evidence(raw_text, segment, span["cue"])
    return {
        "id": f"amb_{uuid.uuid4().hex[:8]}",
        "type": "vague_term",
        "dimension": "ambiguity",
        "issue": f"Unclear {span['category']} wording: “{span['cue']}”",
        "why_it_matters": f"The {span['category']} meaning is not fixed by the client's words.",
        "what_could_go_wrong": span["remediation"],
        "clarification_question": f"What specific {'bound or definition' if span['category'] in {'quantitative','temporal'} else 'meaning'} should “{span['cue']}” have?",
        "title": f"Unclear {span['category']} wording: “{span['cue']}”",
        "detail": span["remediation"],
        "trigger_text": span["cue"],
        "severity": "medium",
        "module": "ambiguity_taxonomy",
        "evidence": [evidence],
        "confidence": 0.85,
        "ambiguity_category": span["category"],
    }


def analyze(raw_text: str, title: str = "Untitled request", client_name: str = "") -> dict[str, Any]:
    """Run all 18 stages and return a validated, repair-checked analysis."""
    started = time.monotonic()
    extractor.reset_counters()
    rules.reset_counters()
    settings = get_settings()
    stage_report: list[dict[str, Any]] = []

    # Client text is untrusted data. Mask sentence-like instructions before any
    # extraction stage while keeping offsets aligned with the stored original.
    from app.services.input_guard import neutralise_instructions

    original_text = raw_text
    raw_text, masked_instructions = neutralise_instructions(original_text)
    stage_report.append(
        {
            "name": "00_input_guard",
            "status": "ok",
            "ms": 0.0,
            "detail": f"{len(masked_instructions)} untrusted instruction span(s) masked",
        }
    )

    def stage(name: str, fn: Callable[[], Any], detail: str = "") -> Any:
        t0 = time.monotonic()
        try:
            value = fn()
            stage_report.append({"name": name, "status": "ok", "ms": round((time.monotonic() - t0) * 1000, 2), "detail": detail})
            return value
        except Exception as exc:
            stage_report.append({"name": name, "status": "error", "ms": round((time.monotonic() - t0) * 1000, 2), "detail": f"{type(exc).__name__}: {exc}"})
            return None

    # 01 Request understanding
    from app.services.intent import classify as classify_intent

    intent = stage("01_request_understanding", lambda: classify_intent(raw_text), "intent + normalization") or {
        "intent": "new_request", "confidence": 0.5, "signals": [], "normalized_text": raw_text, "note": ""
    }
    lang = stage("01b_language_detection", lambda: language.detect(raw_text), "script + rule support") or {
        "code": "und", "scripts": [], "deterministic_rules_supported": True, "note": ""
    }

    # 02 Project classification
    domain_matches = stage("02_project_classification", lambda: domain_engine.detect_domains(raw_text), "domain profiles") or []

    # 03 Requirement extraction (deterministic + optional LLM + domain profiles)
    segments = stage("03_segmentation", lambda: segment(raw_text), segmenter_engine()) or []
    det_reqs, categories = stage("03_requirement_extraction", lambda: extractor.extract_requirements(raw_text, segments), "rule engine") or ([], set())
    categories = set(categories)
    engine = "deterministic"
    usage_tracking.set_stage("03b_llm_proposals")
    llm_reqs = stage("03b_llm_proposals", lambda: extractor.extract_with_llm(raw_text, segments), "optional gateway") or []
    if llm_reqs:
        det_reqs = extractor.merge_requirements(det_reqs, llm_reqs)
        engine = f"{settings.llm_provider}/{settings.llm_model}+deterministic"
    dom_reqs, dom_categories = stage(
        "03c_domain_extraction",
        lambda: domain_engine.extract_domain_requirements(raw_text, segments, domain_matches),
        "configurable profiles",
    ) or ([], set())
    requirements = _dedupe_requirements(det_reqs + list(dom_reqs))
    categories |= set(dom_categories)
    for match in domain_matches:
        categories.add(match["key"])

    # 04 Atomic normalization + 05/06 evidence + 07 semantic support
    requirements = stage("04_atomic_normalization", lambda: _dedupe_requirements(requirements), "quote-key dedup") or requirements
    requirements = stage("05_evidence_mapping", lambda: requirements, "offsets already mapped") or requirements
    requirements = stage("06_exact_quote_validation", lambda: requirements, "assumption firewall") or requirements
    from app.services.semantic_support import model_health

    nli_health = model_health()
    nli_detail = (
        f"NLI {nli_health['model']} ({nli_health['validation_state']})"
        if nli_health["loaded"] else f"deterministic fallback ({nli_health['error'] or 'NLI not loaded'})"
    )
    requirements = stage(
        "07_semantic_support",
        lambda: review_requirements(requirements, raw_text, segments, lang.get("code", "en")),
        nli_detail,
    ) or requirements

    # 08 Ambiguity analysis (taxonomy adapted from MIT-licensed reference)
    def ambiguity_stage() -> list[dict[str, Any]]:
        found: list[dict[str, Any]] = []
        for seg in segments:
            for span in ambiguity_taxonomy.analyse(seg["text"], seg["start"])["spans"]:
                if span["category"] == "vagueness":
                    continue  # covered by the existing vague-term rules
                found.append(_finding_from_span(span, seg, raw_text))
            if lang.get("code") in {"hi", "mr", "devanagari"} or lang.get("mixed_language"):
                for span in multilingual_rules.analyse(seg["text"], seg["start"], lang.get("code", "en")):
                    finding = _finding_from_span(span, seg, raw_text)
                    finding["module"] = "multilingual_rules"
                    found.append(finding)
        return found

    ambiguity_findings = stage("08_ambiguity_analysis", ambiguity_stage, "8-class cue taxonomy") or []

    # 09 Missing decisions / 10 Conflicts / 12 Acceptance gaps / 11 Dependencies
    legacy_findings = stage("09_rules_findings", lambda: rules.run_all_rules(segments, categories), "rules modules") or []
    all_text = " ".join(s["text"].lower() for s in segments)
    dom_specs = stage("09b_domain_decisions", lambda: domain_engine.domain_decision_specs(domain_matches, all_text), "relevance-filtered") or []
    rule_specs = stage("09c_rule_decisions", lambda: rules.missing_requirement_specs(segments, categories), "feature-triggered") or []
    combined_specs = [
        {**spec, "why_it_matters": spec.get("why_it_matters", "This decision affects scope, cost or delivery.")}
        for spec in dom_specs + rule_specs
    ]
    requirements += [_missing_requirement(spec) for spec in combined_specs]
    requirements = _dedupe_missing(requirements)

    findings = ambiguity_findings + legacy_findings
    def dependency_stage() -> list[dict[str, Any]]:
        legacy = build_legacy_dependencies(categories)
        for edge in legacy:
            edge.setdefault("kind", "inferred")
        return legacy + domain_engine.domain_dependencies(domain_matches, all_text)

    dependencies = stage("11_dependency_analysis", dependency_stage, "directed graph") or []

    # 13/14 Status + assumption firewall
    requirements = stage("14_status_classification", lambda: apply_statuses(requirements, findings), "confirmed/unclear/missing") or requirements
    requirements = stage("14b_assumption_firewall", lambda: tag_all(requirements), "evidence tags") or requirements

    # 15 Questions + 13 Risk radar
    questions = stage("15_question_generation", lambda: build_questions(findings, dependencies), "prioritised") or []
    radar = stage("13_risk_radar", lambda: score_radar(requirements, findings), "four dimensions") or {}

    confirmed = sum(1 for r in requirements if r["status"] == "confirmed")
    summary = {
        "segment_count": len(segments),
        "requirement_count": len(requirements),
        "confirmed_count": confirmed,
        "unclear_count": sum(1 for r in requirements if r["status"] == "unclear"),
        "missing_count": sum(1 for r in requirements if r["status"] == "missing"),
        "finding_count": len(findings),
        "question_count": len(questions),
        "categories": sorted(categories),
        "segmenter": segmenter_engine(),
        "headline": (
            f"{len(requirements)} requirements extracted from {len(segments)} source segments. "
            f"{confirmed} evidence-confirmed, {len(findings)} findings raised."
        ),
    }

    # 16 Brief composition
    brief = stage("16_brief_composition", lambda: compose_brief(title, client_name, requirements, questions, radar), "confirmed-only scope") or {}

    ctx: dict[str, Any] = {
        "raw_text": raw_text,
        "title": title,
        "client_name": client_name,
        "segments": segments,
        "requirements": requirements,
        "findings": findings,
        "dependencies": dependencies,
        "questions": questions,
        "radar": radar,
        "brief": brief,
        "domains": [{"key": d["key"], "label": d["label"], "signals": d["signals"]} for d in domain_matches],
        "categories": categories,
    }

    # 17 Quality gate + targeted repair (max 2 attempts)
    quality = stage("17_quality_gate", lambda: evaluate_quality(ctx), "13 deterministic dimensions") or {
        "passed": False, "failures": [], "checks_total": 0, "checks_passed": 0, "check_ratio": 0.0
    }
    repair_report = None
    if not quality.get("passed", False):
        repair_report = stage("17b_targeted_repair", lambda: repair_output(ctx, quality), "bounded repair") or None
    else:
        stage_report.append({"name": "17b_targeted_repair", "status": "skipped", "ms": 0.0, "detail": "quality gate passed"})

    # Final values after any repair
    requirements = ctx["requirements"]
    findings = ctx["findings"]
    dependencies = ctx["dependencies"]
    questions = ctx["questions"]
    brief = ctx["brief"]
    final_quality = repair_report["final_report"] if repair_report else quality

    confirmed = sum(1 for r in requirements if r["status"] == "confirmed")
    summary.update(
        {
            "requirement_count": len(requirements),
            "confirmed_count": confirmed,
            "unclear_count": sum(1 for r in requirements if r["status"] == "unclear"),
            "missing_count": sum(1 for r in requirements if r["status"] == "missing"),
            "finding_count": len(findings),
            "question_count": len(questions),
        }
    )
    summary["headline"] = (
        f"{len(requirements)} requirements extracted from {len(segments)} source segments. "
        f"{confirmed} evidence-confirmed, {len(findings)} findings raised."
    )

    # 18 Human review / persistence metadata
    stage_report.append(
        {
            "name": "18_human_review_ready",
            "status": "ok",
            "ms": 0.0,
            "detail": "needs_human_review" if final_quality.get("needs_human_review") else "clear",
        }
    )

    return {
        "engine": engine,
        "status": "complete" if final_quality.get("passed", False) else "needs_review",
        "model_name": settings.model_name,
        "model_version": settings.model_version,
        "prompt_version": settings.prompt_version,
        "segments": segments,
        "requirements": requirements,
        "findings": findings,
        "dependencies": dependencies,
        "questions": questions,
        "summary": summary,
        "radar": radar,
        "brief": brief,
        "intent": intent,
        "language": lang,
        "project_profile": {
            "domains": ctx["domains"],
            "primary_domain": ctx["domains"][0]["label"] if ctx["domains"] else "Other / mixed domain",
            "generic_fallback": not ctx["domains"],
        },
        "stage_report": stage_report,
        "input_guard": {
            "original_text_preserved": True,
            "masked_spans": masked_instructions,
            "analysis_text": raw_text,
        },
        "quality_report": final_quality,
        "repair_report": repair_report,
        "total_ms": round((time.monotonic() - started) * 1000, 2),
    }
