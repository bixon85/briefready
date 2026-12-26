"""Tests for the Question Loop system (adaptive question-asking with stopping criteria)."""

import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def client() -> TestClient:
    from app.database import SessionLocal, init_db
    from app.main import app

    init_db()
    db = SessionLocal()
    try:
        from app.services.auth import create_user

        db.query(__import__("app").models.ActivityLog).delete()
        db.query(__import__("app").models.WorkspaceMembership).delete()
        db.query(__import__("app").models.Workspace).delete()
        db.query(__import__("app").models.User).delete()
        db.commit()

        create_user(db, "tester@example.com", "Password123!", "Tester")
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


def _create_and_analyze(client: TestClient, token: str, text: str, title: str = "Test App") -> str:
    """Create a request, analyze it, return the request ID."""
    r = client.post(
        "/api/requests",
        json={"title": title, "client_name": "Test Client", "raw_text": text},
        headers=_headers(token),
    )
    assert r.status_code == 201, r.text
    request_id = r.json()["id"]

    a = client.post(f"/api/requests/{request_id}/analyze", headers=_headers(token))
    assert a.status_code == 200, a.text
    return request_id


def test_question_loop_start_and_status(client: TestClient):
    """Start a question loop and check its status."""
    token = _login(client, "tester@example.com")
    request_id = _create_and_analyze(
        client, token, "I want to build a simple video player app",
    )

    # Check question_loop info in analyze response
    r = client.get(f"/api/requests/{request_id}/analysis", headers=_headers(token))
    assert r.status_code == 200, r.text
    analysis = r.json()
    assert "question_loop" in analysis, f"question_loop missing from analysis: {analysis.keys()}"
    ql = analysis["question_loop"]
    assert ql["status"] in {"active", "skipped"}, f"Unexpected status: {ql['status']}"
    if ql["status"] == "active":
        assert len(ql["questions"]) > 0, "Should have initial questions"
        assert ql["round"] == 1

    # Check status endpoint
    if ql.get("session_id"):
        s = client.get(
            f"/api/requests/{request_id}/question-loop/status", headers=_headers(token)
        )
        assert s.status_code == 200, s.text
        status = s.json()
        assert status["session_id"] == ql["session_id"]
        assert "categories_covered" in status
        assert "missing_categories" in status
        assert "srs_ready" in status


def test_question_loop_submit_answer(client: TestClient):
    """Submit an answer and verify it's recorded."""
    token = _login(client, "tester@example.com")
    request_id = _create_and_analyze(
        client, token, "I want to build a simple video player app",
    )

    # Get session ID from analyze response
    r = client.get(f"/api/requests/{request_id}/analysis", headers=_headers(token))
    ql = r.json()["question_loop"]
    assert ql["status"] == "active", f"Expected active, got {ql['status']}"
    session_id = ql["session_id"]

    # Get next questions (should return the initial batch)
    nxt = client.get(
        f"/api/requests/{request_id}/question-loop/next", headers=_headers(token)
    )
    assert nxt.status_code == 200, nxt.text
    next_data = nxt.json()
    assert not next_data["stopped"], f"Should not be stopped yet: {next_data.get('reason')}"
    assert len(next_data["questions"]) > 0, "Should have questions"

    # Find and answer a platform-related question
    platform_q = None
    for q in next_data["questions"]:
        if "platform" in q["text"].lower() or "mobile" in q["text"].lower() or "web" in q["text"].lower():
            platform_q = q
            break
    if platform_q is None:
        platform_q = next_data["questions"][0]

    # Answer the platform question
    ans = client.post(
        f"/api/requests/{request_id}/question-loop/answer",
        json={"question_id": platform_q["id"], "answer": "Mobile and web"},
        headers=_headers(token),
    )
    assert ans.status_code == 200, ans.text
    ans_data = ans.json()
    assert ans_data["question_id"] == platform_q["id"]
    assert ans_data["answer"] == "Mobile and web"

    # Check status - platform category should be covered
    st = client.get(
        f"/api/requests/{request_id}/question-loop/status", headers=_headers(token)
    )
    assert st.status_code == 200, st.text
    st_data = st.json()
    covered = st_data["categories_covered"]
    assert "platform" in covered or "users" in covered, (
        f"Expected platform or users category covered, got {covered}"
    )


def test_question_loop_stopping_criteria(client: TestClient):
    """Verify that the loop stops when SRS-ready or max limits reached."""
    token = _login(client, "tester@example.com")
    request_id = _create_and_analyze(
        client, token, "I want to build a simple video player app",
    )

    token = _login(client, "tester@example.com")

    # Answer all questions until loop stops
    max_iterations = 20
    for i in range(max_iterations):
        # Check status first
        st = client.get(
            f"/api/requests/{request_id}/question-loop/status", headers=_headers(token)
        )
        assert st.status_code == 200, st.text
        st_data = st.json()
        if st_data["stopped"] or st_data["srs_ready"]:
            break

        # Get next questions
        nxt = client.get(
            f"/api/requests/{request_id}/question-loop/next", headers=_headers(token)
        )
        assert nxt.status_code == 200, nxt.text
        next_data = nxt.json()
        if next_data["stopped"]:
            break
        if not next_data["questions"]:
            break

        # Answer all questions in this batch
        for q in next_data["questions"]:
            ans = client.post(
                f"/api/requests/{request_id}/question-loop/answer",
                json={"question_id": q["id"], "answer": "Test answer"},
                headers=_headers(token),
            )
            assert ans.status_code == 200, ans.text

    # Final status check
    st = client.get(
        f"/api/requests/{request_id}/question-loop/status", headers=_headers(token)
    )
    assert st.status_code == 200, st.text
    st_data = st.json()
    # Should either be stopped or have some categories covered
    assert st_data["stopped"] or st_data["srs_ready"] or len(st_data["categories_covered"]) > 0


def test_question_loop_srs_data(client: TestClient):
    """Get SRS data from the question loop."""
    token = _login(client, "tester@example.com")
    request_id = _create_and_analyze(
        client, token, "I want to build a simple video player app",
    )

    # Get session ID
    r = client.get(f"/api/requests/{request_id}/analysis", headers=_headers(token))
    ql = r.json()["question_loop"]
    session_id = ql.get("session_id")
    if not session_id:
        pytest.skip("Question loop session not created")

    # Get SRS data
    srs = client.get(
        f"/api/requests/{request_id}/question-loop/srs-data", headers=_headers(token)
    )
    assert srs.status_code == 200, srs.text
    srs_data = srs.json()
    assert "questions_and_answers" in srs_data
    assert "total_questions" in srs_data
    assert "srs_ready" in srs_data
    assert "categories_covered" in srs_data
    assert "missing_categories" in srs_data


def test_question_loop_no_session_404(client: TestClient):
    """Requesting loop status for a request without analysis should 404."""
    token = _login(client, "tester@example.com")
    r = client.post(
        "/api/requests",
        json={"title": "No Analysis", "client_name": "Test", "raw_text": "Just a request"},
        headers=_headers(token),
    )
    assert r.status_code == 201, r.text
    request_id = r.json()["id"]

    # No analysis run yet, so no question loop session
    s = client.get(
        f"/api/requests/{request_id}/question-loop/status", headers=_headers(token)
    )
    assert s.status_code == 404, f"Expected 404, got {s.status_code}: {s.text}"


def test_questions_generated_are_relevant(client: TestClient):
    """Verify that generated questions are relevant to the user's input text."""
    token = _login(client, "tester@example.com")
    request_id = _create_and_analyze(
        client, token, "Build an online streaming platform for movies",
    )

    r = client.get(f"/api/requests/{request_id}/analysis", headers=_headers(token))
    ql = r.json()["question_loop"]
    assert ql["status"] == "active", f"Expected active, got {ql['status']}"
    questions = ql["questions"]

    # Check that questions mention streaming/movie-related concepts
    all_q_text = " ".join(q["text"] for q in questions).lower()
    # At least some questions should mention relevant concepts
    relevant_keywords = ["platform", "streaming", "movie", "video", "user", "web", "mobile"]
    found = [kw for kw in relevant_keywords if kw in all_q_text]
    assert len(found) >= 2, f"Expected relevant keywords in questions, found: {found}. Questions: {all_q_text[:200]}"


def test_question_loop_user_stop_and_tbd(client: TestClient):
    """A user can stop early ('Generate SRS now'); unanswered questions become TBD."""
    token = _login(client, "tester@example.com")
    request_id = _create_and_analyze(
        client, token, "I want to build a simple video player app",
    )

    # Do not answer anything; stop the loop immediately.
    stop = client.post(
        f"/api/requests/{request_id}/question-loop/stop",
        json={"reason": "Generate SRS now"},
        headers=_headers(token),
    )
    assert stop.status_code == 200, stop.text
    stop_data = stop.json()
    assert stop_data["status"] == "completed"
    assert stop_data["stopped"] is True
    assert stop_data["stop_reason"] == "Generate SRS now"

    # Next returns no questions and a stopped reason.
    nxt = client.get(
        f"/api/requests/{request_id}/question-loop/next", headers=_headers(token)
    )
    assert nxt.status_code == 200, nxt.text
    assert nxt.json()["stopped"] is True

    # SRS export marks unanswered questions as TBD.
    srs = client.get(
        f"/api/requests/{request_id}/question-loop/srs-data", headers=_headers(token)
    )
    assert srs.status_code == 200, srs.text
    qa = srs.json()["questions_and_answers"]
    assert len(qa) > 0
    assert all(item["answer"] == "TBD — not specified" for item in qa)
    assert all(item["answered"] is False for item in qa)


def test_question_loop_rounds_and_no_duplicates(client: TestClient):
    """Follow-up answers open a new round and questions never repeat."""
    token = _login(client, "tester@example.com")
    request_id = _create_and_analyze(
        client, token, "I want to build a simple video player app",
    )

    seen_ids: set[str] = set()
    rounds_seen: set[int] = set()
    answer_text = (
        "Mobile and web app for video streaming. Users login with email. "
        "We need payment subscription and admin roles. Support offline download."
    )

    for _ in range(12):
        nxt = client.get(
            f"/api/requests/{request_id}/question-loop/next", headers=_headers(token)
        )
        assert nxt.status_code == 200, nxt.text
        data = nxt.json()
        if data["stopped"]:
            break
        if data.get("round"):
            rounds_seen.add(data["round"])
        questions = data["questions"]
        assert questions, "active loop should return questions"
        for q in questions:
            assert q["id"] not in seen_ids, f"question repeated: {q['text']}"
            seen_ids.add(q["id"])
            ans = client.post(
                f"/api/requests/{request_id}/question-loop/answer",
                json={"question_id": q["id"], "answer": answer_text},
                headers=_headers(token),
            )
            assert ans.status_code == 200, ans.text

    # The scripted answers trigger at least one follow-up round.
    assert 2 in rounds_seen, f"expected a follow-up round, saw rounds {rounds_seen}"

    # All questions in the SRS export have unique text.
    srs = client.get(
        f"/api/requests/{request_id}/question-loop/srs-data", headers=_headers(token)
    )
    assert srs.status_code == 200, srs.text
    srs_data = srs.json()
    texts = [item["question"].strip().lower() for item in srs_data["questions_and_answers"]]
    assert len(texts) == len(set(texts)), "duplicate question text found in SRS export"
    assert srs_data["total_questions"] <= 10
