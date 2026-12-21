import json

from fastapi.testclient import TestClient

from app.database import init_db
from app.main import app

init_db()
from app.services.evidence import validate_quote
from app.services.pipeline import analyze

WORKED_EXAMPLE = "Build a modern e-commerce website quickly, with product listings and online payment."
CONFLICT_EXAMPLE = "Delivery in 15 days. Later we agreed delivery in 30 days."


def test_worked_example_extracts_grounded_requirements():
    result = analyze(WORKED_EXAMPLE, "E-commerce site", "Enterprise Partners")
    categories = {r["category"] for r in result["requirements"]}
    assert {"ecommerce", "catalog", "payments"}.issubset(categories)
    assert result["summary"]["confirmed_count"] >= 3
    # No invented payment provider may enter requirements or the brief scope.
    deliverables = json.dumps([result["requirements"], result["brief"]["scope"]]).lower()
    assert not any(word in deliverables for word in ("razorpay", "stripe", "paypal"))


def test_worked_example_flags_vague_terms_and_missing_decisions():
    result = analyze(WORKED_EXAMPLE)
    titles = " ".join(f["title"] for f in result["findings"])
    assert "modern" in titles
    assert "quickly" in titles
    assert "payment provider" in titles.lower()


def test_conflict_keeps_both_quotes():
    result = analyze(CONFLICT_EXAMPLE)
    conflicts = [f for f in result["findings"] if f["type"] == "conflict"]
    assert conflicts
    quotes = [e["quote"] for e in conflicts[0]["evidence"]]
    assert any("15 days" in q for q in quotes)
    assert any("30 days" in q for q in quotes)


def test_every_requirement_evidence_maps_to_source():
    result = analyze(WORKED_EXAMPLE)
    for req in result["requirements"]:
        for evidence in req["evidence"]:
            assert validate_quote(WORKED_EXAMPLE, evidence["quote"]) is not None
            assert WORKED_EXAMPLE[evidence["start"] : evidence["end"]]


def test_api_end_to_end():
    client = TestClient(app)
    created = client.post(
        "/api/requests",
        json={"title": "E-commerce site", "client_name": "Enterprise Partners", "raw_text": WORKED_EXAMPLE},
    )
    assert created.status_code == 201
    request_id = created.json()["id"]

    analysed = client.post(f"/api/requests/{request_id}/analyze")
    assert analysed.status_code == 200
    assert analysed.json()["engine"] == "deterministic"

    findings = client.get(f"/api/requests/{request_id}/findings")
    assert findings.status_code == 200
    assert len(findings.json()) > 0

    brief = client.get(f"/api/requests/{request_id}/brief")
    assert brief.status_code == 200
    content = brief.json()["content"]
    content["deliverables_checklist"] += "\n- Client-added deliverable"
    updated = client.patch(f"/api/requests/{request_id}/brief", json={"content": content})
    assert updated.status_code == 200

    exported = client.get(f"/api/requests/{request_id}/export?format=md")
    assert exported.status_code == 200
    assert "Client-added deliverable" in exported.text
    assert client.get(f"/api/requests/{request_id}/export?format=txt").status_code == 200

    approved = client.post(f"/api/requests/{request_id}/approve")
    assert approved.json()["approved"] is True
