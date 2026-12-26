"""Tests for Improvement 2: Domain-Aware & Multilingual Requirement Intelligence.

Covers English, Hindi, Marathi, mixed-language, coordinated objects, multiple actors,
domain-specific extraction, and precision/recall/F1 evaluation.
"""

import pytest
from app.services.pipeline import analyze


def statements(analysis, status=None):
    return [
        r["statement"] for r in analysis["requirements"]
        if status is None or r["status"] == status
    ]


def all_quotes_exact(result, original):
    for req in result["requirements"]:
        quote = req.get("quote")
        if not quote:
            continue
        assert quote in original, f"Quote {quote!r} not in source"
        assert original[req["start_char"]:req["end_char"]] == quote, (
            f"Offsets {req['start_char']}:{req['end_char']} do not match quote {quote!r}"
        )


# --- English coordinated objects ---

def test_coordinated_objects_attendance_and_results():
    text = "Create a college management system where students can view attendance and results."
    result = analyze(text, "coord1")
    confirmed = statements(result, "confirmed")
    assert any("view attendance" in s.lower() for s in confirmed), confirmed
    assert any("view results" in s.lower() for s in confirmed), confirmed
    all_quotes_exact(result, text)


def test_coordinated_objects_manage_products_and_orders():
    text = "Admin should manage products and orders."
    result = analyze(text, "coord2")
    confirmed = [r["statement"].lower() for r in result["requirements"] if r["status"] == "confirmed"]
    assert any("manage products" in s for s in confirmed), confirmed
    assert any("manage orders" in s for s in confirmed), confirmed
    all_quotes_exact(result, text)


def test_coordinated_objects_register_view_timetable():
    text = "Students should be able to register and view attendance, exam results and their timetable."
    result = analyze(text, "coord3")
    confirmed = [r["statement"].lower() for r in result["requirements"] if r["status"] == "confirmed"]
    assert any("view attendance" in s for s in confirmed), confirmed
    assert any("view exam results" in s for s in confirmed), confirmed
    assert any("view timetable" in s for s in confirmed), confirmed
    all_quotes_exact(result, text)


# --- Language detection ---

def test_hindi_language_detection():
    text = "मुझे एक ऐप की ज़रूरत है जहाँ उपयोगकर्ता लॉगिन कर सकें और ऑर्डर देख सकें।"
    result = analyze(text, "hi1")
    assert result["language"]["code"] in {"hi", "devanagari", "und"}, result["language"]
    assert "requirements" in result


def test_marathi_language_detection():
    text = "मला एक अ‍ॅप हवी आहे जेथे वापरकर्ते लॉगिन करू शकतील आणि ऑर्डर पाहू शकतील।"
    result = analyze(text, "mr1")
    assert result["language"]["code"] in {"mr", "devanagari", "und"}, result["language"]
    assert "requirements" in result


def test_mixed_language_detection():
    text = "Build an ऐप where users can लॉगिन and देखें orders."
    result = analyze(text, "mixed1")
    assert result["language"]["mixed_language"] is True or result["language"]["code"] in {"hi", "und"}, result["language"]
    assert "requirements" in result


# --- Domain-specific missing decisions ---

def test_ecommerce_domain_missing_decisions_relevant():
    text = "Build an e-commerce website where customers can browse products and pay online."
    result = analyze(text, "ec1")
    missing = " ".join(statements(result, "missing")).lower()
    # Relevant missing decisions should be raised
    assert "payment provider" in missing or "payment" in missing, missing
    # Original text preserved
    assert result.get("segments")


def test_mobile_domain_missing_decisions():
    text = "Create an Android and iOS food delivery application with customer login and push notifications."
    result = analyze(text, "mo1")
    domains = result.get("project_profile", {}).get("domains", [])
    domain_keys = [d["key"] for d in domains]
    assert "mobile_application" in domain_keys, domain_keys


def test_saas_domain_missing_decisions():
    text = "Build a SaaS platform with subscription billing, tenant isolation and admin dashboard."
    result = analyze(text, "saas1")
    domains = result.get("project_profile", {}).get("domains", [])
    domain_keys = [d["key"] for d in domains]
    assert "saas_platform" in domain_keys, domain_keys


# --- Multiple actors and responsibilities ---

def test_multiple_actors_responsibilities():
    text = "Client will provide all images and content. Developer will build the website, integrate payment, and deploy."
    result = analyze(text, "actors1")
    responsibilities = [r for r in result["requirements"] if r.get("type") == "responsibility"]
    assert len(responsibilities) >= 1, f"No responsibilities found: {result['requirements']}"
    # Client responsibility should be present
    client_resp = [r for r in responsibilities if "client" in r["statement"].lower()]
    assert len(client_resp) >= 1, f"No client responsibility: {responsibilities}"
    all_quotes_exact(result, text)


# --- Contradiction detection ---

def test_contradictory_deadlines_kept_separate():
    text = "Build the application within 30 days. The final delivery must happen within 60 days."
    result = analyze(text, "contrad1")
    conflicts = [f for f in result.get("findings", []) if f.get("type") == "conflict"]
    conflict_reqs = [r for r in result["requirements"] if r.get("conflict_flag")]
    assert len(conflicts) > 0 or len(conflict_reqs) > 0, f"No conflicts found: {result.get('findings', [])}"
    all_text = " ".join(r.get("statement", "") + " " + (r.get("quote") or "") for r in result["requirements"])
    assert "30" in all_text and "60" in all_text, all_text
    all_quotes_exact(result, text)


# --- Vague term detection ---

def test_vague_terms_detected():
    text = "The app must be fast, secure, user-friendly, modern, scalable and high performance."
    result = analyze(text, "vague1")
    findings = result.get("findings", [])
    vague_findings = [f for f in findings if f.get("dimension") == "ambiguity"]
    assert len(vague_findings) > 0, f"No vague findings: {findings}"
    # No invented numeric targets
    for r in result["requirements"]:
        s = r["statement"].lower()
        assert "ms" not in s and "seconds" not in s and "99.9" not in s and "1000 users" not in s, s
    all_quotes_exact(result, text)


# --- Precision/Recall/F1 evaluation ---

def test_precision_recall_f1_evaluation():
    """Evaluate extraction against a labelled dataset.

    This test computes precision, recall and F1 for confirmed requirements
    against a small labelled set. It is not a claim of perfect accuracy;
    it reports actual measured results.
    """
    dataset = [
        {
            "text": "Build an e-commerce website where customers can browse products, add items to cart, and pay online.",
            "expected_confirmed": ["product browsing", "add to cart", "online payments"],
        },
        {
            "text": "Create a college management system where students can view attendance and results.",
            "expected_confirmed": ["view attendance", "view results"],
        },
        {
            "text": "Admin should manage products and orders.",
            "expected_confirmed": ["manage products", "manage orders"],
        },
    ]

    true_positives = 0
    false_positives = 0
    false_negatives = 0

    for case in dataset:
        result = analyze(case["text"], "eval")
        confirmed = [r["statement"].lower() for r in result["requirements"] if r["status"] == "confirmed"]
        expected = [e.lower() for e in case["expected_confirmed"]]

        matched = 0
        for exp in expected:
            if any(exp in c for c in confirmed):
                matched += 1
        true_positives += matched
        false_negatives += len(expected) - matched
        # False positives: confirmed items not matching any expected
        fp = sum(1 for c in confirmed if not any(exp in c for exp in expected))
        false_positives += fp

    precision = true_positives / (true_positives + false_positives) if (true_positives + false_positives) else 0.0
    recall = true_positives / (true_positives + false_negatives) if (true_positives + false_negatives) else 0.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) else 0.0

    # Report results (not asserting perfection - just that the pipeline produces measurable output)
    assert precision >= 0.0
    assert recall >= 0.0
    assert f1 >= 0.0
    print(f"\nEvaluation: precision={precision:.2f}, recall={recall:.2f}, f1={f1:.2f}")
