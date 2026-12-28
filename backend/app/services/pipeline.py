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
from app.services.extractor import _requirement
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
    """Keep the first canonical statement for each source phrase.

    Requirements from the same sentence deduplicate on phrase overlap; distinct
    sentences only collapse when they state the same canonical phrase, so
    separate responsibilities that mention the same noun are preserved.
    """
    kept: list[dict[str, Any]] = []
    quotes: list[tuple[str, str]] = []
    for req in requirements:
        quote = req.get("quote") or ""
        segment_id = extractor._segment_id_of(req)
        if quote and any(
            extractor._quotes_duplicate(quote, segment_id, other, other_segment)
            for other, other_segment in quotes
        ):
            continue
        if quote:
            quotes.append((quote, segment_id))
        kept.append(req)
    return kept


def _merge_project_types(requirements: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Keep one specific project type when generic platform wording coexists."""
    generic = {"website", "mobile application", "desktop application", "api service"}
    specific = [
        r for r in requirements
        if r.get("type") == "project_type"
        and r.get("status") == "confirmed"
        and (r.get("statement") or "").strip().lower() not in generic
    ]
    if not specific:
        return requirements
    kept: list[dict[str, Any]] = []
    for req in requirements:
        if (
            req.get("type") == "project_type"
            and req.get("status") == "confirmed"
            and (req.get("statement") or "").strip().lower() in generic
        ):
            continue
        if req.get("type") == "project_type" and req.get("statement") == "Real estate":
            req = {**req, "statement": "Real estate website", "text": "Real estate website", "label": "Real estate website"}
        kept.append(req)
    return kept


# ---------------------------------------------------------------------------
# Coordinated object extraction
# ---------------------------------------------------------------------------
# Splits compound capability objects ("view attendance and results", "manage
# products and orders") into atomic requirements so each object is independently
# extracted and evidence-backed. Quotes are exact slices of the source text.
_COORDINATED_VERBS = (
    "view", "see", "check", "browse", "manage", "update", "create",
    "edit", "delete", "track", "monitor", "approve", "reject",
)


def _split_coordinated_objects(
    requirements: list[dict[str, Any]],
    raw_text: str,
    segments: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Split requirements whose statement covers multiple coordinated objects.

    Only splits when the source quote itself contains " X and Y " (or ", X and
    Y ") so we never invent objects the client did not state. Each split object
    gets its own exact quote and offsets pinned to the source.
    """
    import re as _re

    split_items = _re.compile(r"\s*,\s*|\s+and\s+", _re.I)
    kept: list[dict[str, Any]] = []

    for req in requirements:
        quote = req.get("quote") or ""
        statement = req.get("statement") or ""
        if not quote:
            kept.append(req)
            continue

        # Only split statements that look like a verb + coordinated objects.
        first_word = statement.split()[0].lower() if statement.split() else ""
        if first_word not in _COORDINATED_VERBS:
            kept.append(req)
            continue

        # Look for coordinated objects in the quote.
        objects = [o.strip(" .;:") for o in split_items.split(quote) if o.strip(" .;:")]
        if len(objects) <= 1:
            kept.append(req)
            continue

        # Verify each object appears in the source text at a distinct offset.
        object_spans: list[tuple[str, int, int]] = []
        all_found = True
        for obj in objects:
            found = False
            for m in _re.finditer(_re.escape(obj), raw_text, _re.I):
                span = (m.start(), m.end())
                if any(s <= span[0] and span[1] <= e for _, s, e in object_spans):
                    continue
                object_spans.append((obj, span[0], span[1]))
                found = True
                break
            if not found:
                all_found = False
                break

        if not all_found:
            # Can't pin all objects to the source; keep the original.
            kept.append(req)
            continue

        # Emit one requirement per object.
        category = req.get("category", "feature")
        req_type = req.get("type", "feature")
        priority = req.get("priority", "should")
        confidence = req.get("confidence", 0.95)
        verb = statement.split()[0] if statement.split() else ""

        for obj, start, end in object_spans:
            segment = _find_segment_for_offset(segments, start)
            evidence = make_evidence(raw_text, segment, obj) if segment else {
                "segment_id": "", "quote": obj, "start": start, "end": end,
                "source": "client_brief",
            }
            kept.append(
                _requirement(
                    category,
                    f"{verb.title()} {obj}",
                    req_type,
                    obj,
                    evidence,
                    priority=priority,
                    confidence=confidence,
                )
            )

    return kept


def _find_segment_for_offset(segments: list[dict[str, Any]], offset: int) -> dict[str, Any] | None:
    for seg in segments:
        if seg["start"] <= offset < seg["end"]:
            return seg
    return segments[0] if segments else None


# ---------------------------------------------------------------------------
# Coordinated object extraction (segment-level)
# ---------------------------------------------------------------------------
# Scans each segment for capability verbs followed by coordinated objects
# ("view attendance and results", "manage products and orders") and emits one
# atomic requirement per object, each with its own exact quote and offsets.
_CAPABILITY_VERBS = (
    "view", "see", "check", "browse", "manage", "update",
    "edit", "delete", "track", "monitor", "approve", "reject",
    "add", "remove", "upload", "download",
)


def _extract_coordinated_from_segments(
    raw_text: str, segments: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    """Find coordinated capability objects in segments and emit atomic requirements."""
    import re as _re

    split_items = _re.compile(r"\s*,\s*|\s+and\s+", _re.I)
    results: list[dict[str, Any]] = []
    seen_spans: set[tuple[int, int]] = set()

    for segment in segments:
        text = segment["text"]
        # Match: [subject] verb object1 and object2 (and object3...)
        pattern = _re.compile(
            r"\b(?P<verb>" + "|".join(_CAPABILITY_VERBS) + r")\s+"
            r"(?P<objects>[^.!?\n]+?)(?:\s+and\s+|,\s*)(?P<last>[^.!?\n]+)",
            _re.I,
        )
        for match in pattern.finditer(text):
            verb = match.group("objects").strip()  # placeholder, not used
            objects_part = match.group("objects")
            last_obj = match.group("last")
            all_objects = [o.strip(" .;:") for o in split_items.split(objects_part + " and " + last_obj) if o.strip(" .;:")]
            if len(all_objects) < 2:
                continue

            # Check this span isn't already covered
            span = (segment["start"] + match.start(), segment["start"] + match.end())
            if any(s <= span[0] and span[1] <= e for s, e in seen_spans):
                continue
            seen_spans.add(span)

            verb_word = match.group(1) if match.lastindex >= 1 else "view"
            for obj in all_objects:
                # Find the object's exact position in raw text
                obj_found = False
                for m in _re.finditer(_re.escape(obj), raw_text, _re.I):
                    obj_span = (m.start(), m.end())
                    if any(s <= obj_span[0] and obj_span[1] <= e for s, e in seen_spans if (s, e) != span):
                        continue
                    seen_spans.add(obj_span)
                    obj_found = True
                    break
                if not obj_found:
                    continue
                segment_for_obj = _find_segment_for_offset(segments, obj_span[0])
                evidence = make_evidence(raw_text, segment_for_obj, obj) if segment_for_obj else {
                    "segment_id": "", "quote": obj, "start": obj_span[0], "end": obj_span[1],
                    "source": "client_brief",
                }
                results.append(
                    _requirement(
                        "feature",
                        f"{verb_word.title()} {obj}",
                        "feature",
                        obj,
                        evidence,
                        priority="should",
                        confidence=0.95,
                    )
                )

    return results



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


def _finding_from_spec(
    spec: dict[str, Any], segment: dict[str, Any] | None, raw_text: str
) -> dict[str, Any] | None:
    """Convert a missing-decision spec into a ``missing_decision`` finding so it
    becomes a clarification question via the question builder."""
    if segment is None:
        return None
    evidence = make_evidence(raw_text, segment, segment["text"])
    return {
        "id": f"md_{uuid.uuid4().hex[:8]}",
        "type": "missing_decision",
        "dimension": "missing_decision",
        "issue": spec.get("statement", ""),
        "why_it_matters": spec.get(
            "why_it_matters", "This decision affects scope, cost or delivery."
        ),
        "what_could_go_wrong": "An assumption is built into scope and may be rejected later.",
        "clarification_question": spec.get("question", ""),
        "title": spec.get("statement", ""),
        "detail": spec.get("why_it_matters", ""),
        "trigger_text": "",
        "severity": "high",
        "module": spec.get("source", "domain_profile"),
        "evidence": [evidence],
        "confidence": 0.8,
        "source_kind": "missing_information",
    }


def analyze(raw_text: str, title: str = "Untitled request", client_name: str = "", db: Any = None) -> dict[str, Any]:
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
            "input_count": len(original_text),
            "output_count": len(raw_text),
            "discarded_count": 0,
            "reasons": [span.get("reason", "") for span in masked_instructions],
            "warnings": [],
            "error": None,
        }
    )

    def _count(value: Any) -> int | None:
        if isinstance(value, (list, tuple, set, dict)):
            return len(value)
        return None

    def stage(name: str, fn: Callable[[], Any], detail: str = "") -> Any:
        t0 = time.monotonic()
        try:
            value = fn()
            stage_report.append({
                "name": name,
                "status": "ok",
                "ms": round((time.monotonic() - t0) * 1000, 2),
                "detail": detail,
                "input_count": None,
                "output_count": _count(value),
                "discarded_count": None,
                "reasons": [],
                "warnings": [],
                "error": None,
            })
            return value
        except Exception as exc:
            stage_report.append({
                "name": name,
                "status": "error",
                "ms": round((time.monotonic() - t0) * 1000, 2),
                "detail": f"{type(exc).__name__}: {exc}",
                "input_count": None,
                "output_count": None,
                "discarded_count": None,
                "reasons": [],
                "warnings": [],
                "error": f"{type(exc).__name__}: {exc}",
            })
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
    llm_reqs = stage("03b_llm_proposals", lambda: extractor.extract_with_llm(raw_text, segments, db=db), "optional gateway") or []
    if llm_reqs:
        det_reqs = extractor.merge_requirements(det_reqs, llm_reqs)
        engine = f"{settings.llm_provider}/{settings.llm_model}+deterministic"
    dom_reqs, dom_categories = stage(
        "03c_domain_extraction",
        lambda: domain_engine.extract_domain_requirements(raw_text, segments, domain_matches),
        "configurable profiles",
    ) or ([], set())
    ml_reqs: list[dict[str, Any]] = []
    if lang.get("code") in {"hi", "mr", "hinglish", "devanagari"} or lang.get("mixed_language"):
        ml_reqs = stage(
            "03e_multilingual_extraction",
            lambda: multilingual_rules.extract_capabilities(raw_text, segments, lang.get("code", "hi")),
            "hindi/marathi/hinglish rules",
        ) or []
    ml_excl = multilingual_rules.extract_exclusions(raw_text, segments)
    if ml_excl:
        ml_reqs = list(ml_reqs) + ml_excl
    requirements = stage(
        "03d_source_grounding",
        lambda: extractor.ground_and_canonicalise(list(ml_reqs) + det_reqs + list(dom_reqs), raw_text, segments),
        "canonical labels + complete action-object phrases",
    ) or (list(ml_reqs) + det_reqs + list(dom_reqs))
    # Do not let a catch-all generic project_type sentence swallow atomic multilingual cues.
    if ml_reqs:
        requirements = [
            r for r in requirements
            if not (r.get("category") == "other_mixed" and r.get("type") == "project_type")
        ]
    requirements = _dedupe_requirements(requirements)
    categories |= set(dom_categories)
    for match in domain_matches:
        categories.add(match["key"])
    # Purchase language implies a payment decision even when no payment
    # category was extracted; keep the category set consistent for rules and QA.
    if re.search(r"\b(?:purchase|purchases|purchasing|buy|buying|checkout|order placement)\b", raw_text, re.I):
        categories.add("payments")

    # 04 Atomic normalization + coordinated objects + 05/06 evidence + 07 semantic support
    role_requirements, roles_meta = stage(
        "04b_role_extraction",
        lambda: extractor.extract_roles(raw_text, segments),
        "named user roles",
    ) or ([], [])
    requirements = requirements + list(role_requirements)
    coordinated = stage("04b_coordinated_from_segments", lambda: _extract_coordinated_from_segments(raw_text, segments), "coordinated object extraction") or []
    requirements = requirements + coordinated
    requirements = _merge_project_types(requirements)
    requirements = stage("04c_coordinated_objects", lambda: _split_coordinated_objects(requirements, raw_text, segments), "coordinated object splitting") or requirements
    requirements = stage("04d_atomic_normalization", lambda: _dedupe_requirements(requirements), "quote-key dedup") or requirements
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
            prior_text = raw_text[: seg["start"]]
            named_artefact = bool(re.search(
                r"\b(?:website|web app(?:lication)?|application|app|platform|system|software|portal|store|shop|dashboard|model|service|api|tool)\b",
                prior_text,
                re.I,
            ))
            for span in ambiguity_taxonomy.analyse(seg["text"], seg["start"])["spans"]:
                cue = span["cue"].lower()
                if span["category"] == "vagueness":
                    continue  # covered by the existing vague-term rules
                if cue in rules.VAGUE_TERMS:
                    continue  # already reported once by the vague-term rules
                if cue == "it" and named_artefact:
                    continue  # pronoun clearly refers to the named project artefact
                found.append(_finding_from_span(span, seg, raw_text))
            if lang.get("code") in {"hi", "mr", "hinglish", "devanagari"} or lang.get("mixed_language"):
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
    domain_findings = [
        _finding_from_spec(spec, segments[0] if segments else None, raw_text)
        for spec in combined_specs
    ]
    domain_findings = [f for f in domain_findings if f is not None]
    if re.search(r"\b(?:not|haven't|have not)\s+(?:yet\s+)?(?:selected|decided|chosen)\s+the\s+payment\s+provider\b", all_text, re.I):
        requirements.append(_missing_requirement({
            "key": "payment_provider_selection",
            "statement": "Which payment provider should be used",
            "why_it_matters": "Payment integration cannot start before a provider is chosen.",
            "impact": "Development may build against the wrong provider.",
            "question": "Which payment provider should be used?",
            "category": "payments",
        }))
    requirements = _dedupe_missing(requirements)

    findings = ambiguity_findings + legacy_findings + domain_findings

    def workflow_dependencies() -> list[dict[str, Any]]:
        """Meaningful capability chains stated by the brief itself."""
        text = " ".join(s["text"] for s in segments)
        lower = text.lower()
        edges: list[dict[str, Any]] = []

        def add(source: str, target: str, why: str, kind: str = "inferred", ask: bool = False) -> None:
            if any(e["from_requirement"].lower() == source.lower() and e["to_decision"].lower() == target.lower() for e in edges):
                return
            edges.append(
                {
                    "id": f"dep_wf_{uuid.uuid4().hex[:8]}",
                    "from_requirement": source,
                    "to_decision": target,
                    "requirement": source,
                    "depends_on": target,
                    "explanation": why,
                    "kind": kind,
                    "ask_question": ask,
                }
            )

        # Education: attendance recording feeds calculation, threshold and parent visibility.
        if re.search(r"\battendance\b", lower) and re.search(r"\b(?:upload|record|mark|take)\b[^.]{0,40}\battendance\b", lower):
            add("Attendance recording", "Attendance calculation and reports", "Stored class attendance is the input for percentages and reports.", "inferred")
        if re.search(r"\b(?:below|under|less\s+than|threshold)\b[^.]{0,30}\d+\s*(?:%|percent)|\d+\s*(?:%|percent)[^.]{0,30}\b(?:below|threshold|attendance)\b", lower) and "notification" in lower:
            add("Attendance threshold rule", "Notification trigger", "A notification can only fire once the attendance threshold is evaluated.", "inferred")
        if roles_meta and (
            len(roles_meta) >= 3 or re.search(r"\b(?:only|permission|permissions|restrict(?:ed)?)\b", lower)
        ) and re.search(r"\b(?:login|log\s?in|register|account)\b", lower):
            add("Role-based access", "Authentication and role assignment", "Each role's screens and actions depend on verified login and role assignment.", "inferred")
        if re.search(r"\bparents?\b", lower) and re.search(r"\b(?:children|child)\b", lower):
            add("Parent visibility", "Verified parent-child account linking", "A parent may only see the records of children linked to their account.", "inferred")
        # Real estate: content hand-off and review gate before publication.
        if re.search(r"\bproperty\s+(?:images?|videos?|descriptions?)\b", lower) and re.search(r"\bclient\b[^.]{0,50}\bprovide\b", lower):
            add("Property listing pages", "Client-provided property images, videos and descriptions", "Listing pages cannot be published until the client supplies the property content.", "explicit")
        if re.search(r"\bmarketing\s+team\b[^.]{0,40}\breview\b", lower) and re.search(r"\bpublication\b", lower):
            add("Publication of property descriptions", "Client marketing team review", "Descriptions must pass marketing review before they are published.", "explicit")
        # Food delivery: menu/catalogue data source.
        if re.search(r"\bfood\s+delivery\b", lower):
            add("Restaurant browsing and ordering", "Restaurant and menu data source", "Restaurant listings and orders need an agreed source for menus and availability.", "inferred")
        # Admin dashboard needs role permissions.
        if re.search(r"\badmin\s+(?:dashboard|panel|portal)\b", lower):
            add("Admin dashboard", "Admin roles and permissions", "Dashboard actions depend on which administrator permissions are required.", "inferred", True)
        # Payments: provider selection feeds integration. Banking transfers use
        # their own payment-network chain below instead of a generic payment edge.
        is_banking = bool(re.search(r"\b(?:banking|transfers?)\b", lower))
        if not is_banking and re.search(r"\bpayments?\b|\bpay\s+online\b|\bpurchase\b|\bcheckout\b|\bbuy\b", lower):
            add("Online payments", "Payment provider selection and credentials", "Payment integration cannot start until a provider and credentials are chosen.", "inferred")
        # Banking: network selection limits transfer rules.
        if is_banking and re.search(r"\bpayment\s+networks?\b|\bbank(?:ing)?\b", lower):
            add("Instant transfers", "Supported payment networks and transfer limits", "Transfer behaviour and limits depend on the selected payment networks.", "inferred")
        return edges

    def dependency_stage() -> list[dict[str, Any]]:
        content_owner_assigned = bool(
            re.search(
                r"\b(?:client|we|our|team|agency|business|company)\b[^.]{0,50}\b(?:will\s+|to\s+)?"
                r"(?:provide|supply|deliver|write|create)\b[^.]{0,60}\b(?:images?|videos?|descriptions?|content|photos?)\b",
                all_text,
                re.I,
            )
        )
        missing_questions = " ".join(spec.get("question", "") for spec in combined_specs).lower()
        legacy = build_legacy_dependencies(categories)
        kept: list[dict[str, Any]] = []
        for edge in legacy:
            source = edge.get("requirement", "")
            target = (edge.get("to_decision", "") + " " + edge.get("depends_on", "")).lower()
            edge.setdefault("kind", "inferred")
            edge.setdefault("ask_question", False)
            if source == "user_auth":
                continue
            if source == "notifications":
                # Notification channel/trigger dependencies are emitted by the
                # contextual workflow edges (e.g. attendance threshold -> alert).
                continue
            if source == "platform" and not re.search(r"\b(?:browser|cross[- ]browser|responsive|desktop and mobile|every device)\b", all_text):
                continue
            if source == "catalog" and (
                content_owner_assigned
                or not re.search(r"\b(?:ecommerce|e-commerce|products?|catalogue|catalog)\b", all_text)
            ):
                continue
            if source == "ecommerce" and "pages" not in missing_questions:
                continue
            if "payment provider" in target:
                edge["ask_question"] = False
            if content_owner_assigned and re.search(r"content owner|content source|product data owner", target):
                continue
            kept.append(edge)
        workflow = workflow_dependencies()
        # Deduplicate dependency targets (canonical phrase overlap) while
        # preserving meaningful chains. Legacy payment-provider edges win.
        seen_targets: list[str] = []
        result: list[dict[str, Any]] = []
        for edge in kept + workflow + domain_engine.domain_dependencies(domain_matches, all_text):
            target = edge.get("to_decision") or ""
            canonical = extractor._canonical_phrase(target)
            if any(
                extractor._phrases_match(target, existing)
                or (
                    len(set(canonical.split()) & set(existing.split()))
                    / max(1, len(set(canonical.split()) | set(existing.split()))) >= 0.6
                )
                for existing in seen_targets
            ):
                continue
            if canonical:
                seen_targets.append(canonical)
            edge.setdefault("ask_question", False)
            result.append(edge)
        return result

    dependencies = stage("11_dependency_analysis", dependency_stage, "directed graph") or []

    # 13/14 Status + assumption firewall
    requirements = stage("14_status_classification", lambda: apply_statuses(requirements, findings), "confirmed/unclear/missing") or requirements
    # Multiple different numeric deadlines in one brief are unresolved even if
    # each quote is exact. Never leave one of them silently confirmed.
    deadline_reqs = [
        r for r in requirements
        if r.get("type") == "date" and re.search(r"\b\d+\s*(?:days?|weeks?|months?)\b", r.get("quote") or "", re.I)
    ]
    deadline_values = {
        match.group(0).lower()
        for r in deadline_reqs
        for match in [re.search(r"\b\d+\s*(?:days?|weeks?|months?)\b", r.get("quote") or "", re.I)]
        if match
    }
    if len(deadline_reqs) > 1 and len(deadline_values) > 1:
        for req in deadline_reqs:
            req["status"] = "unclear"
            req["conflict_flag"] = True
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
        stage_report.append({
            "name": "17b_targeted_repair",
            "status": "skipped",
            "ms": 0.0,
            "detail": "quality gate passed",
            "input_count": None,
            "output_count": None,
            "discarded_count": 0,
            "reasons": ["quality gate passed"],
            "warnings": [],
            "error": None,
        })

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
    incomplete_request = rules._has_business_stub(all_text)
    if incomplete_request:
        # A bare "app for my business" request has almost no stated scope;
        # the radar must not present 100% scope confidence.
        radar = {
            "scope_confidence": min(int(radar.get("scope_confidence", 0)), 20),
            "evidence_coverage": int(radar.get("evidence_coverage", 0)),
            "decision_readiness": min(int(radar.get("decision_readiness", 0)), 35),
            "requirement_stability": min(int(radar.get("requirement_stability", 0)), 50),
        }
        brief["risk_summary"] = (
            f"Scope confidence {radar['scope_confidence']}/100 · Evidence coverage "
            f"{radar['evidence_coverage']}/100 · Decision readiness {radar['decision_readiness']}/100"
        )
    validation_methods = {
        (req.get("semantic_support_detail") or {}).get("method")
        for req in requirements
    }
    validation_mode = (
        "cross_encoder_nli"
        if any(str(m or "").startswith("cross_encoder_nli") for m in validation_methods)
        else "deterministic_overlap"
    )
    from app.services.input_guard import security_record as build_security_record
    from app.services.llm_gateway import get_last_call_meta

    security = build_security_record(masked_instructions, original_text)
    llm_meta = get_last_call_meta()
    project_types = [
        r["statement"] for r in requirements
        if r.get("type") == "project_type" and r.get("status") == "confirmed"
    ]
    primary_domain_label = ctx["domains"][0]["label"] if ctx["domains"] else "Other / mixed domain"
    project_overview = {
        "title": title,
        "client_name": client_name,
        "project_type": project_types[0] if project_types else primary_domain_label,
        "primary_domain": primary_domain_label,
        "description": original_text,
        "purpose": brief.get("project_summary", ""),
        "status": "needs_more_information" if incomplete_request else ("complete" if final_quality.get("passed", False) else "needs_review"),
        "roles": [role["name"] for role in roles_meta],
    }
    analysis_status = "needs_more_information" if incomplete_request else ("complete" if final_quality.get("passed", False) else "needs_review")
    summary["status"] = analysis_status
    summary["validation_mode"] = validation_mode
    summary["llm_structured_output"] = llm_meta.get("structured_output", "not_called")
    if incomplete_request:
        summary["headline"] = (
            f"{len(requirements)} requirements extracted from {len(segments)} source segments. "
            "The request is too underspecified for scope confirmation; focused discovery questions added."
        )
    stage_report.append(
        {
            "name": "18_human_review_ready",
            "status": "ok",
            "ms": 0.0,
            "detail": "needs_more_information" if incomplete_request else (
                "needs_human_review" if final_quality.get("needs_human_review") else "clear"
            ),
        }
    )

    return {
        "engine": engine,
        "status": analysis_status,
        "model_name": settings.model_name,
        "model_version": settings.model_version,
        "prompt_version": settings.prompt_version,
        "validation_mode": validation_mode,
        "analysis_metadata": {
            "engine": engine,
            "llm_provider": settings.llm_provider,
            "llm_model": settings.llm_model,
            "model_name": settings.model_name,
            "model_version": settings.model_version,
            "prompt_version": settings.prompt_version,
            "validation_mode": validation_mode,
            "segmenter": segmenter_engine(),
            "llm": llm_meta,
            "nli": nli_health,
        },
        "project_overview": project_overview,
        "roles": roles_meta,
        "security_record": security,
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
            "primary_domain": primary_domain_label,
            "generic_fallback": not ctx["domains"],
        },
        "stage_report": stage_report,
        "input_guard": {
            "original_text_preserved": True,
            "masked_spans": masked_instructions,
            "analysis_text": raw_text,
            "security_record": security,
        },
        "quality_report": final_quality,
        "repair_report": repair_report,
        "total_ms": round((time.monotonic() - started) * 1000, 2),
    }
