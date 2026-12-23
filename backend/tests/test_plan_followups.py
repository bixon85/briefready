"""Option-based questions and conditional follow-ups in Plan Mode."""

from fastapi.testclient import TestClient

from app.database import init_db
from app.main import app
from app.services.plan_mode import _options_for
from tests.test_studio_integration import _create_project

init_db()


def _session(client: TestClient, request_id: str) -> dict:
    response = client.post(f"/api/projects/{request_id}/planning-sessions", json={})
    assert response.status_code == 201, response.text
    return response.json()


def _create_ecommerce_project(client: TestClient) -> str:
    created = client.post(
        "/api/requests",
        json={
            "title": "E-commerce with payments",
            "client_name": "Check",
            "raw_text": "I want to build an e-commerce website for selling clothes online with online payments.",
        },
    )
    assert created.status_code == 201, created.text
    request_id = created.json()["id"]
    analysed = client.post(f"/api/requests/{request_id}/analyze")
    assert analysed.status_code == 200, analysed.text
    return request_id


def test_options_are_suggested_for_known_topics():
    assert "Razorpay" in _options_for("Which payment provider should be used?")
    assert _options_for("Something unusual?") == ["Yes", "No", "Decide later"]


def test_every_open_question_has_selectable_options():
    with TestClient(app) as client:
        request_id = _create_project(client, title="Options check")
        session = _session(client, request_id)
        assert session["open_questions"]
        for question in session["open_questions"]:
            assert question.get("options"), question


def test_negative_answer_retires_remaining_topic_questions():
    with TestClient(app) as client:
        request_id = _create_ecommerce_project(client)
        session = _session(client, request_id)
        payment = next((q for q in session["open_questions"] if "payment" in q["text"].lower()), None)
        assert payment is not None, "expected a payment-related question for an e-commerce request"
        answered = client.post(
            f"/api/projects/{request_id}/planning-sessions/{session['id']}/answers",
            json={
                "question_id": payment["question_id"],
                "question": payment["text"],
                "answer": "No online payment - cash on delivery only.",
            },
        )
        assert answered.status_code == 201, answered.text
        refreshed = client.get(f"/api/projects/{request_id}/planning-sessions/{session['id']}").json()
        assert [q for q in refreshed["open_questions"] if "payment" in q["text"].lower()] == []
        retired = [a for a in refreshed["answers"] if a.get("source") == "follow_up_rule"]
        assert retired, "retired questions must be recorded, not silently dropped"
