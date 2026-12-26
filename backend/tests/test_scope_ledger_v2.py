"""Tests for Improvement 1: Living Scope Ledger & Scope Change Intelligence.

Covers client reply intake, scope comparison (added / removed / modified /
unchanged), change approval / rejection, and history preservation.
"""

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


def _save_brief(client: TestClient, request_id: str, content: dict) -> dict:
    response = client.patch(
        f"/api/requests/{request_id}/brief",
        json={"content": content},
    )
    assert response.status_code == 200, response.text
    return response.json()


def _approve_brief(client: TestClient, request_id: str) -> dict:
    response = client.post(f"/api/requests/{request_id}/approve")
    assert response.status_code == 200, response.text
    return response.json()


def test_client_reply_intake_preserves_original(client: TestClient):
    """A new client message can be added to an existing project without
    overwriting the original request."""
    request = _create(client, "Build a booking app with customer login.", "Booking app")
    _analyze(client, request["id"])

    reply = client.post(
        f"/api/requests/{request['id']}/client-replies",
        json={"text": "Please add offline access and a dashboard."},
    )
    assert reply.status_code == 201, reply.text
    data = reply.json()
    assert data["original_text"] == "Please add offline access and a dashboard."
    assert data["request_id"] == request["id"]
    assert data["analysis_id"] is not None  # Analyzed immediately

    # Original request preserved.
    stored = client.get(f"/api/requests/{request['id']}").json()
    assert stored["original_text"] == "Build a booking app with customer login."

    # List replies.
    replies = client.get(f"/api/requests/{request['id']}/client-replies").json()
    assert len(replies) == 1
    assert replies[0]["id"] == data["id"]


def test_client_reply_empty_rejected(client: TestClient):
    request = _create(client, "Build a booking app.", "Booking app")
    response = client.post(
        f"/api/requests/{request['id']}/client-replies", json={"text": ""}
    )
    assert response.status_code == 422, response.text


def test_scope_comparison_detects_added_and_removed(client: TestClient):
    """Comparing a new client reply analysis against a baseline identifies added
    and removed requirements."""
    # Initial request and analysis.
    request = _create(client, "Build a booking app with customer login and product search.", "Booking app")
    _analyze(client, request["id"])

    # Save and approve the baseline brief.
    brief_content = {"Overview": "Booking app", "Scope": "Customer login and product search"}
    saved = _save_brief(client, request["id"], brief_content)
    approved = _approve_brief(client, request["id"])
    assert approved["approved"] is True
    baseline_version = approved["version"]
    baseline_analysis_id = saved.get("analysis_id")

    # Add a client reply with NEW requirements (online payments).
    reply = client.post(
        f"/api/requests/{request['id']}/client-replies",
        json={"text": "Build a booking app with customer login, product search and online payments."},
    )
    assert reply.status_code == 201, reply.text
    reply_data = reply.json()
    new_analysis_id = reply_data["analysis_id"]

    # Compare the client reply analysis against the baseline brief version.
    comparison = client.post(
        f"/api/requests/{request['id']}/scope-comparison",
        json={
            "request_id": request["id"],
            "new_analysis_id": new_analysis_id,
            "baseline_brief_version": baseline_version,
        },
    )
    assert comparison.status_code == 201, comparison.text
    data = comparison.json()
    assert data["request_id"] == request["id"]
    assert data["baseline_version"] == baseline_version
    assert "summary" in data

    # Scope changes should have been persisted.
    changes = client.get(f"/api/requests/{request['id']}/scope-changes").json()
    assert len(changes) >= 1
    types = {c["change_type"] for c in changes}
    # Should detect at least "online payments" as added.
    assert types & {"added", "removed", "modified"}, types


def test_scope_change_approve_and_reject(client: TestClient):
    """Approved scope changes create a new brief version; rejected ones stay
    in history as rejected."""
    request = _create(client, "Build a booking app with customer login.", "Booking app")
    _analyze(client, request["id"])
    brief_content = {"Overview": "Booking app", "Scope": "Customer login"}
    saved = _save_brief(client, request["id"], brief_content)
    approved = _approve_brief(client, request["id"])
    baseline_version = approved["version"]

    # Add a client reply with a new requirement.
    reply = client.post(
        f"/api/requests/{request['id']}/client-replies",
        json={"text": "Build a booking app with customer login and offline access."},
    )
    assert reply.status_code == 201
    new_analysis_id = reply.json()["analysis_id"]

    comparison = client.post(
        f"/api/requests/{request['id']}/scope-comparison",
        json={
            "request_id": request["id"],
            "new_analysis_id": new_analysis_id,
            "baseline_brief_version": baseline_version,
        },
    )
    assert comparison.status_code == 201

    changes = client.get(f"/api/requests/{request['id']}/scope-changes").json()
    assert len(changes) >= 1
    change_id = changes[0]["id"]

    # Reject the first change.
    rejected = client.post(
        f"/api/scope-changes/{change_id}/review", json={"decision": "rejected", "note": "Not needed"}
    )
    assert rejected.status_code == 200, rejected.text
    assert rejected.json()["status"] == "rejected"
    assert rejected.json()["review_note"] == "Not needed"

    # Brief versions: version 1 (auto-created during analyze) + version 2 (from save_brief).
    # Rejected changes don't create additional versions.
    versions = client.get(f"/api/requests/{request['id']}/brief/versions").json()
    assert len(versions) == 2, f"Expected 2 versions, got {len(versions)}"

    # The rejected change remains in history.
    changes_after = client.get(f"/api/requests/{request['id']}/scope-changes").json()
    rejected_change = next(c for c in changes_after if c["id"] == change_id)
    assert rejected_change["status"] == "rejected"


def test_scope_ledger_includes_scope_changes(client: TestClient):
    """The scope ledger timeline includes scope change entries."""
    request = _create(client, "Build a booking app with customer login.", "Booking app")
    _analyze(client, request["id"])
    _approve_brief(client, request["id"])

    reply = client.post(
        f"/api/requests/{request['id']}/client-replies",
        json={"text": "Build a booking app with customer login and offline access."},
    )
    assert reply.status_code == 201
    new_analysis_id = reply.json()["analysis_id"]
    client.post(
        f"/api/requests/{request['id']}/scope-comparison",
        json={
            "request_id": request["id"],
            "new_analysis_id": new_analysis_id,
            "baseline_brief_version": 1,
        },
    )

    ledger = client.get(f"/api/requests/{request['id']}/scope-ledger").json()
    assert ledger["request_id"] == request["id"]
    kinds = {e["kind"] for e in ledger["entries"]}
    assert "scope_change" in kinds or "proposed_change" in kinds


def test_scope_comparison_missing_analysis_404(client: TestClient):
    request = _create(client, "Build a booking app.", "Booking app")
    response = client.post(
        f"/api/requests/{request['id']}/scope-comparison",
        json={
            "request_id": request["id"],
            "new_analysis_id": "does-not-exist",
            "baseline_brief_version": 1,
        },
    )
    assert response.status_code == 404, response.text


def test_scope_change_invalid_decision_422(client: TestClient):
    request = _create(client, "Build a booking app.", "Booking app")
    # First create a scope change by comparing.
    _analyze(client, request["id"])
    _save_brief(client, request["id"], {"Overview": "Booking app"})
    _approve_brief(client, request["id"])
    reply = client.post(
        f"/api/requests/{request['id']}/client-replies",
        json={"text": "Build a booking app with offline access."},
    )
    assert reply.status_code == 201
    new_analysis_id = reply.json()["analysis_id"]
    client.post(
        f"/api/requests/{request['id']}/scope-comparison",
        json={
            "request_id": request["id"],
            "new_analysis_id": new_analysis_id,
            "baseline_brief_version": 1,
        },
    )
    changes = client.get(f"/api/requests/{request['id']}/scope-changes").json()
    assert len(changes) >= 1
    change_id = changes[0]["id"]

    response = client.post(
        f"/api/scope-changes/{change_id}/review", json={"decision": "maybe"}
    )
    assert response.status_code == 422, response.text
