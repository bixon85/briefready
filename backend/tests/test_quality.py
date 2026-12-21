"""Tests for the output quality gate, repair loop and general understanding."""

from app.services.pipeline import analyze
from app.services.quality import evaluate
from app.services.repair import MAX_ATTEMPTS, repair
from app.services.intent import classify


def _ctx(result: dict) -> dict:
    return {
        "raw_text": "Build a website with login.",
        "segments": result["segments"],
        "requirements": [dict(r) for r in result["requirements"]],
        "findings": result["findings"],
        "dependencies": result["dependencies"],
        "questions": result["questions"],
        "brief": dict(result["brief"]),
        "domains": result["project_profile"]["domains"],
        "categories": set(result["summary"]["categories"]),
        "radar": result["radar"],
    }


def test_quality_gate_rejects_fabricated_evidence():
    result = analyze("Build a website with login.")
    ctx = _ctx(result)
    ctx["requirements"].append(
        {
            "id": "fake_1", "statement": "Razorpay integration", "type": "feature", "category": "payments",
            "status": "confirmed", "quote": "razorpay", "start_char": 999, "end_char": 1005,
            "quote_found": True, "semantic_support": "supported", "evidence_status": "evidence_backed",
            "reason": "", "evidence": [{"segment_id": "s1", "quote": "razorpay", "start": 999, "end": 1005, "source": "client_brief"}],
            "finding_ids": [], "confidence": 0.9,
        }
    )
    report = evaluate(ctx)
    assert report["passed"] is False
    assert any(f["dimension"] in {"C_evidence_accuracy", "L_assumption_safety"} for f in report["failures"])


def test_repair_downgrades_unsupported_finding():
    result = analyze("Build a website with login.")
    ctx = _ctx(result)
    ctx["requirements"].append(
        {
            "id": "fake_2", "statement": "Unstated provider", "type": "feature", "category": "general",
            "status": "confirmed", "quote": "nonexistent phrase", "start_char": -1, "end_char": -1,
            "quote_found": True, "semantic_support": "supported", "evidence_status": "evidence_backed",
            "reason": "", "evidence": [], "finding_ids": [], "confidence": 0.9,
        }
    )
    initial = evaluate(ctx)
    outcome = repair(ctx, initial)
    assert outcome["attempts_used"] <= MAX_ATTEMPTS
    assert outcome["final_report"]["passed"] is True
    fake = next(r for r in ctx["requirements"] if r["id"] == "fake_2")
    assert fake["status"] == "unclear"
    assert fake["evidence_status"] == "needs_confirmation"


def test_repair_never_exceeds_two_attempts():
    result = analyze("Build a website with login.")
    ctx = _ctx(result)
    ctx["requirements"] = []
    ctx["segments"] = [{"id": "s1", "text": "A long substantive client statement that has no extraction at all.", "start": 0, "end": 70}]
    ctx["raw_text"] = ctx["segments"][0]["text"]
    outcome = repair(ctx, evaluate(ctx))
    assert outcome["attempts_used"] <= MAX_ATTEMPTS


def test_unknown_domain_uses_generic_fallback_without_invention():
    result = analyze("Build a solar-powered LoRa mesh network using ESP32 nodes for village disaster warnings.")
    assert result["project_profile"]["domains"]
    confirmed = " ".join(r["statement"].lower() for r in result["requirements"] if r["status"] == "confirmed")
    assert "esp32" in confirmed
    assert not any(word in confirmed for word in ("flutter", "react native", "firebase", "stripe"))


def test_intent_router_distinguishes_routes():
    assert classify("Build an AI-powered inventory application.")["intent"] == "new_request"
    assert classify("What are the biggest missing decisions?")["intent"] == "question"
    assert classify("Which architecture would suit this project?")["intent"] == "recommendation"
    assert classify("The application should also support offline access.")["intent"] == "modification"
    assert classify("hi")["intent"] == "insufficient"


def test_brief_summary_is_composed_from_evidence_not_project_template():
    from app.services.brief import compose_brief

    requirements = [
        {
            "id": "r1", "statement": "customer login", "status": "confirmed",
            "evidence_status": "evidence_backed", "quote": "customer login",
        },
        {
            "id": "r2", "statement": "appointment calendar", "status": "confirmed",
            "evidence_status": "evidence_backed", "quote": "appointment calendar",
        },
        {
            "id": "r3", "statement": "payment gateway selection", "status": "unclear",
            "evidence_status": "needs_confirmation", "quote": None,
        },
    ]
    brief = compose_brief("Booking app", "Acme", requirements, [], {"scope_confidence": 80})
    summary = brief["project_summary"].lower()
    assert "customer login" in summary
    assert "appointment calendar" in summary
    assert "payment gateway selection" not in summary
    assert "e-commerce website with product listings" not in summary


def test_ask_never_invents_payment_provider():
    from app.services.ask import answer

    result = analyze("Build an e-commerce website with product listings and online payment.")
    result["raw_text"] = "Build an e-commerce website with product listings and online payment."
    reply = answer("Which payment gateway has the client selected?", result, "test")
    assert "not specified" in reply["answer"].lower() or "open decision" in reply["answer"].lower()
    assert "razorpay" not in reply["answer"].lower()
    assert reply["mode"] == "context_grounded"
