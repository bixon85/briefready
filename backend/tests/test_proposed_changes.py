"""API tests for proposed-change recording and approved-brief protection."""

import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def client() -> TestClient:
    from app.database import init_db
    from app.main import app

    init_db()
    with TestClient(app) as test_client:
        yield test_client


def _create(client: TestClient, text: str, title: str) -> dict:
    response = client.post("/api/requests", json={"text": text, "title": title, "client_name": "Acme"})
    assert response.status_code == 201, response.text
    return response.json()


def _analyze(client: TestClient, request_id: str) -> dict:
    response = client.post(f"/api/requests/{request_id}/analyze")
    assert response.status_code == 200, response.text
    return response.json()


def test_proposed_change_does_not_overwrite_approved_brief(client: TestClient):
    request = _create(client, "Build a booking app with customer login.", "Booking app")
    analysis = _analyze(client, request["id"])
    assert analysis["intent"]["intent"] == "new_request"

    approved = client.post(f"/api/requests/{request['id']}/approve")
    assert approved.status_code == 200, approved.text
    before = approved.json()

    change_text = "Please add offline access to the booking app."
    added = client.post(f"/api/requests/{request['id']}/proposed-changes", json={"text": change_text})
    assert added.status_code == 201, added.text
    change = added.json()
    assert change["source_text"] == change_text
    assert change["status"] == "proposed"
    assert change["analysis_id"] == analysis["id"]

    reviewed = client.post(
        f"/api/proposed-changes/{change['id']}/review",
        json={"decision": "accepted", "note": "Scope change discussed with client"},
    )
    assert reviewed.status_code == 200, reviewed.text
    assert reviewed.json()["status"] == "accepted"
    assert reviewed.json()["reviewed"] is True

    after = client.get(f"/api/requests/{request['id']}/brief").json()
    assert after["id"] == before["id"]
    assert after["approved"] is True
    assert after["sections"] == before["sections"]

    changes = client.get(f"/api/requests/{request['id']}/proposed-changes").json()
    assert len(changes) == 1
    assert changes[0]["review_note"] == "Scope change discussed with client"


def test_non_modification_text_is_rejected(client: TestClient):
    request = _create(client, "Build a booking app with customer login.", "Booking app")
    response = client.post(
        f"/api/requests/{request['id']}/proposed-changes",
        json={"text": "Build a new booking app."},
    )
    assert response.status_code == 422


def test_scope_ledger_records_changes_without_auto_apply(client: TestClient):
    request = _create(client, "Build a booking app with customer login.", "Booking app")
    _analyze(client, request["id"])
    client.post(f"/api/requests/{request['id']}/approve")
    added = client.post(
        f"/api/requests/{request['id']}/proposed-changes",
        json={"text": "Please add offline access to the booking app."},
    )
    assert added.status_code == 201
    change_id = added.json()["id"]
    client.post(
        f"/api/proposed-changes/{change_id}/review",
        json={"decision": "accepted", "note": "Approved in call"},
    )

    ledger = client.get(f"/api/requests/{request['id']}/scope-ledger")
    assert ledger.status_code == 200, ledger.text
    data = ledger.json()
    assert data["request_id"] == request["id"]
    assert data["summary"]["entry_count"] == len(data["entries"])
    assert data["summary"]["accepted_not_applied"] == 1
    kinds = {entry["kind"] for entry in data["entries"]}
    assert {"baseline_scope", "brief_version", "proposed_change"}.issubset(kinds)
    change_entry = next(e for e in data["entries"] if e["kind"] == "proposed_change")
    assert change_entry["status"] == "accepted"
    assert change_entry["applied_to_brief"] is False
    assert change_entry["requires_manual_brief_update"] is True
    assert change_entry["review_note"] == "Approved in call"

    missing = client.get("/api/requests/does-not-exist/scope-ledger")
    assert missing.status_code == 404


def test_modification_analysis_records_change_automatically(client: TestClient):
    text = "Please add offline access to the booking app."
    request = _create(client, text, "Offline access change")
    analysis = _analyze(client, request["id"])
    assert analysis["intent"]["intent"] == "modification"

    changes = client.get(f"/api/requests/{request['id']}/proposed-changes").json()
    assert len(changes) == 1
    assert changes[0]["source_text"] == text
    assert changes[0]["analysis_id"] == analysis["id"]
    assert changes[0]["status"] == "proposed"
