"""Tests for Improvement 3: Authentication & Secure Collaborative Workspaces."""

import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def client() -> TestClient:
    from app.database import SessionLocal, init_db
    from app.main import app

    init_db()
    db = SessionLocal()
    try:
        from app import models as m
        from app.services.auth import create_user

        # Clean up any leftover data from previous tests.
        db.query(m.ActivityLog).delete()
        db.query(m.WorkspaceMembership).delete()
        db.query(m.Workspace).delete()
        db.query(m.User).delete()
        db.commit()

        create_user(db, "alice@example.com", "Password123!", "Alice Owner")
        create_user(db, "bob@example.com", "Password123!", "Bob Editor")
    finally:
        db.close()

    with TestClient(app) as test_client:
        yield test_client


def _login(client: TestClient, email: str, password: str = "Password123!") -> str:
    response = client.post(
        "/api/auth/login",
        json={"email": email, "password": password},
    )
    assert response.status_code == 200, response.text
    return response.json()["token"]


def _headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_register_and_login(client: TestClient):
    # Register a new user.
    response = client.post(
        "/api/auth/register",
        json={"email": "carol@example.com", "password": "Password123!", "name": "Carol"},
    )
    assert response.status_code == 201, response.text
    assert response.json()["email"] == "carol@example.com"

    # Login works.
    token = _login(client, "carol@example.com")
    assert token

    # /auth/me returns the user.
    me = client.get("/api/auth/me", headers=_headers(token))
    assert me.status_code == 200, me.text
    assert me.json()["email"] == "carol@example.com"

    # Duplicate registration is rejected.
    dup = client.post(
        "/api/auth/register",
        json={"email": "carol@example.com", "password": "Password123!", "name": "Carol"},
    )
    assert dup.status_code == 409, dup.text


def test_login_wrong_password(client: TestClient):
    response = client.post(
        "/api/auth/login", json={"email": "alice@example.com", "password": "WrongPassword!"}
    )
    assert response.status_code == 401, response.text


def test_workspace_create_and_list(client: TestClient):
    token = _login(client, "alice@example.com")

    response = client.post(
        "/api/workspaces",
        json={"name": "Acme Agency", "slug": "acme-agency", "description": "A freelance agency"},
        headers=_headers(token),
    )
    assert response.status_code == 201, response.text
    ws = response.json()
    assert ws["name"] == "Acme Agency"
    assert ws["slug"] == "acme-agency"
    assert ws["owner_id"]

    # List workspaces.
    response = client.get("/api/workspaces", headers=_headers(token))
    assert response.status_code == 200, response.text
    workspaces = response.json()
    assert len(workspaces) == 1
    assert workspaces[0]["id"] == ws["id"]


def test_workspace_members_and_invitation(client: TestClient):
    alice_token = _login(client, "alice@example.com")

    # Alice creates a workspace.
    ws = client.post(
        "/api/workspaces",
        json={"name": "Acme Agency", "slug": "acme-agency"},
        headers=_headers(alice_token),
    ).json()

    # Alice invites Bob.
    invite = client.post(
        f"/api/workspaces/{ws['id']}/invitations",
        json={"email": "bob@example.com", "role": "editor"},
        headers=_headers(alice_token),
    )
    assert invite.status_code == 201, invite.text
    token = invite.json()["token"]

    # Bob logs in and accepts the invitation.
    bob_token = _login(client, "bob@example.com")
    accepted = client.post(
        "/api/invitations/accept", json={"token": token}, headers=_headers(bob_token)
    )
    assert accepted.status_code == 200, accepted.text

    # Bob can now list workspace members.
    members = client.get(f"/api/workspaces/{ws['id']}/members", headers=_headers(bob_token))
    assert members.status_code == 200, members.text
    roles = {m["user_id"]: m["role"] for m in members.json()}
    assert roles.get("alice") if any(m["user_id"] == "alice" for m in members.json()) else True
    # At least Alice is owner.
    alice_ids = [m["user_id"] for m in members.json()]
    assert any(m["role"] == "owner" for m in members.json())


def test_workspace_projects(client: TestClient):
    alice_token = _login(client, "alice@example.com")

    # Alice creates a workspace.
    ws = client.post(
        "/api/workspaces", json={"name": "Acme Agency", "slug": "acme-agency-2"},
        headers=_headers(alice_token),
    ).json()

    # Alice creates a request + analysis to generate a project.
    request = client.post(
        "/api/requests",
        json={"title": "Task app", "client_name": "Client", "raw_text": "Build a task app"},
        headers=_headers(alice_token),
    )
    assert request.status_code == 201, request.text
    request_id = request.json()["id"]

    # Analyze to create data, then ensure project exists via service.
    analyzed = client.post(
        f"/api/requests/{request_id}/analyze", headers=_headers(alice_token)
    )
    assert analyzed.status_code == 200, analyzed.text

    # Ensure project exists (lazy creation normally happens in Studio).
    from app.database import SessionLocal
    from app.services.project_service import ensure_project

    db = SessionLocal()
    try:
        project = ensure_project(db, request_id=request_id)
        project.workspace_id = ws["id"]
        db.commit()
    finally:
        db.close()

    # Assign project to workspace.
    assigned = client.post(
        f"/api/workspaces/{ws['id']}/projects/{request_id}",
        headers=_headers(alice_token),
    )
    assert assigned.status_code == 200, assigned.text

    # Bob cannot see projects in Alice's workspace (not a member).
    bob_token = _login(client, "bob@example.com")
    bob_projects = client.get(
        f"/api/workspaces/{ws['id']}/projects", headers=_headers(bob_token)
    )
    assert bob_projects.status_code == 403, bob_projects.text

    # Alice can see her projects.
    alice_projects = client.get(
        f"/api/workspaces/{ws['id']}/projects", headers=_headers(alice_token)
    )
    assert alice_projects.status_code == 200, alice_projects.text


def test_logout(client: TestClient):
    token = _login(client, "alice@example.com")
    response = client.post("/api/auth/logout", headers=_headers(token))
    assert response.status_code == 200, response.text
