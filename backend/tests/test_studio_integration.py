"""End-to-end integration tests for the master-plan workflow.

Covers: project baseline, Plan Mode, SRS + PDF, seven prompt groups + PDF,
approval-gated build, generated files/versions, ZIP export, local preview,
requirement test traceability, deployment gating and provider credentials.
"""

from __future__ import annotations

import json
import time
import zipfile
from pathlib import Path

from fastapi.testclient import TestClient

from app.database import SessionLocal, init_db
from app.main import app
from app.services import app_builder

init_db()

PROJECT_TEXT = (
    "Build a task management web application where users can create accounts, create projects, "
    "add tasks, assign tasks, track project progress, and attach files. "
    "The application must be secure and easy to use. Launch in 30 days."
)


def _create_project(client: TestClient, title: str = "Task management platform") -> str:
    created = client.post(
        "/api/requests",
        json={"title": title, "client_name": "Verification Client", "raw_text": PROJECT_TEXT},
    )
    assert created.status_code == 201, created.text
    request_id = created.json()["id"]
    analysed = client.post(f"/api/requests/{request_id}/analyze")
    assert analysed.status_code == 200, analysed.text
    return request_id


def _wait_for_build(client: TestClient, project_id: str, build_id: str, timeout: float = 45.0) -> dict:
    deadline = time.monotonic() + timeout
    last = None
    while time.monotonic() < deadline:
        response = client.get(f"/api/projects/{project_id}/builds/{build_id}")
        assert response.status_code == 200, response.text
        last = response.json()
        if last["status"] in {"READY", "FAILED", "CANCELLED"}:
            return last
        time.sleep(0.25)
    raise AssertionError(f"Build did not finish in {timeout}s; last state: {last}")


def _prepare_approved_srs(client: TestClient, project_id: str) -> dict:
    session = client.post(f"/api/projects/{project_id}/planning-sessions", json={})
    assert session.status_code == 201, session.text
    session_id = session.json()["id"]
    answers = client.post(
        f"/api/projects/{project_id}/planning-sessions/{session_id}/answers",
        json={"question": "Who are the primary users?", "answer": "Team leads and their team members."},
    )
    assert answers.status_code == 201, answers.text
    plan = client.post(f"/api/projects/{project_id}/planning-sessions/{session_id}/plan")
    assert plan.status_code == 200, plan.text
    approved = client.post(
        f"/api/projects/{project_id}/planning-sessions/{session_id}/approve",
        json={"approved_by": "QA verifier"},
    )
    assert approved.status_code == 200, approved.text
    assert approved.json()["baseline"]["version"] == 1
    srs = client.post(f"/api/projects/{project_id}/srs/generate")
    assert srs.status_code == 201, srs.text
    srs_id = srs.json()["id"]
    approved_srs = client.post(f"/api/projects/{project_id}/srs/{srs_id}/approve")
    assert approved_srs.status_code == 200, approved_srs.text
    assert approved_srs.json()["status"] == "approved"
    return approved_srs.json()


def test_full_plan_srs_prompt_build_preview_export_flow():
    with TestClient(app) as client:
        project_id = _create_project(client)
        projects = client.get("/api/projects")
        assert projects.status_code == 200
        assert any(p["id"] == project_id for p in projects.json())

        # Plan Mode: create, answer, generate, approve baseline.
        session = client.post(f"/api/projects/{project_id}/planning-sessions", json={})
        assert session.status_code == 201, session.text
        session_data = session.json()
        assert session_data["messages"]
        session_id = session_data["id"]
        answer = client.post(
            f"/api/projects/{project_id}/planning-sessions/{session_id}/answers",
            json={"question": "Who are the primary users?", "answer": "Team leads and team members."},
        )
        assert answer.status_code == 201
        plan = client.post(f"/api/projects/{project_id}/planning-sessions/{session_id}/plan")
        assert plan.status_code == 200, plan.text
        plan_body = plan.json()
        assert plan_body["plan_version"] == 1
        assert plan_body["plan"]["items"]["functional_requirements"]
        assert plan_body["plan"]["summary"]["confirmed"] > 0
        assert "CLIENT_CONFIRMED" in json.dumps(plan_body["plan"])
        assert "TEAM_PROPOSED" in json.dumps(plan_body["plan"])
        assert "TBD" in json.dumps(plan_body["plan"])

        approved = client.post(
            f"/api/projects/{project_id}/planning-sessions/{session_id}/approve",
            json={"approved_by": "QA verifier"},
        )
        assert approved.status_code == 200, approved.text
        baseline = approved.json()["baseline"]
        assert baseline["version"] == 1
        baseline_id = baseline["id"]
        assert baseline["snapshot"]["requirements"]

        # Immutability: a second approval creates v2 and leaves v1 unchanged.
        session2 = client.post(f"/api/projects/{project_id}/planning-sessions", json={}).json()
        client.post(f"/api/projects/{project_id}/planning-sessions/{session2['id']}/plan")
        approved2 = client.post(f"/api/projects/{project_id}/planning-sessions/{session2['id']}/approve", json={})
        assert approved2.status_code == 200
        assert approved2.json()["baseline"]["version"] == 2
        with SessionLocal() as db:
            from app import models

            old = db.query(models.ProjectBaseline).filter(models.ProjectBaseline.id == baseline_id).first()
            assert old is not None and old.version == 1
            assert old.approved_by == "QA verifier"

        # SRS generation, validation, approval and PDF.
        srs = client.post(f"/api/projects/{project_id}/srs/generate")
        assert srs.status_code == 201, srs.text
        srs_data = srs.json()
        srs_id = srs_data["id"]
        assert srs_data["validation"]["passed"] is True, srs_data["validation"]
        section_ids = {s["id"] for s in srs_data["content"]["sections"]}
        for required in ("cover", "toc", "revision_history", "1.1", "2.7", "3.4", "4", "5.5", "6", "Appendix A", "Appendix B", "Appendix C"):
            assert required in section_ids
        frs = srs_data["functional_requirements"]
        assert len(frs) >= 2
        assert len({fr["id"] for fr in frs}) == len(frs)
        assert all(fr["source_requirement_ids"] for fr in frs)
        assert srs_data["tbd_list"]
        assert all(t["id"] in json.dumps(srs_data["content"]["sections"]) for t in srs_data["tbd_list"])

        # Approved SRS is immutable; export a real PDF.
        approved_srs = client.post(f"/api/projects/{project_id}/srs/{srs_id}/approve")
        assert approved_srs.status_code == 200, approved_srs.text
        assert approved_srs.json()["status"] == "approved"
        blocked_edit = client.patch(f"/api/projects/{project_id}/srs/{srs_id}", json={"note": "should fail"})
        assert blocked_edit.status_code == 409
        pdf = client.post(f"/api/projects/{project_id}/srs/{srs_id}/export/pdf")
        assert pdf.status_code == 200
        assert pdf.headers["content-type"].startswith("application/pdf")
        assert pdf.content.startswith(b"%PDF")
        assert len(pdf.content) > 2000
        trace = client.get(f"/api/projects/{project_id}/srs/{srs_id}/traceability")
        assert trace.status_code == 200
        assert len(trace.json()["rows"]) == len(frs)

        # Exactly seven project-specific prompt groups, versioned and exportable.
        groups_resp = client.post(f"/api/projects/{project_id}/prompt-groups/generate", json={})
        assert groups_resp.status_code == 201, groups_resp.text
        groups = groups_resp.json()
        assert len(groups) == 7
        assert [g["group_number"] for g in groups] == [1, 2, 3, 4, 5, 6, 7]
        required_fields = {
            "role", "project_context", "source_sections", "source_requirement_ids", "objective",
            "scope", "exclusions", "steps", "technical_constraints", "deliverables",
            "acceptance_criteria", "testing_instructions", "security_privacy",
            "completion_checklist", "handoff", "prompt_text",
        }
        for group in groups:
            assert required_fields.issubset(group["content"].keys())
            assert group["content"]["project_context"]["project_name"] == "Task management platform"
            assert group["prompt_text"].startswith(f"# Group {group['group_number']}:")
            assert "Task management platform" in group["prompt_text"]
            assert group["source_requirement_ids"] if "source_requirement_ids" in group else group["content"]["source_requirement_ids"]
        assert "Task management platform" in groups[3]["prompt_text"]
        assert "FR-" in groups[3]["prompt_text"]
        first_group_id = groups[0]["id"]
        edited = client.patch(
            f"/api/projects/{project_id}/prompt-groups/{first_group_id}",
            json={"objective": "Edited objective for verification", "handoff": "Edited handoff"},
        )
        assert edited.status_code == 200, edited.text
        assert "Edited objective for verification" in edited.json()["prompt_text"]
        approved_group = client.post(f"/api/projects/{project_id}/prompt-groups/{first_group_id}/approve")
        assert approved_group.status_code == 200
        assert approved_group.json()["status"] == "approved"
        regenerated = client.post(f"/api/projects/{project_id}/prompt-groups/{first_group_id}/regenerate")
        assert regenerated.status_code == 200
        assert regenerated.json()["version"] == 2
        assert len(client.get(f"/api/projects/{project_id}/prompt-groups").json()) == 7
        assert len(client.get(f"/api/projects/{project_id}/prompt-groups?include_history=true").json()) == 8
        prompt_pdf = client.post(f"/api/projects/{project_id}/prompt-groups/export/pdf")
        assert prompt_pdf.status_code == 200
        assert prompt_pdf.content.startswith(b"%PDF")
        assert len(prompt_pdf.content) > 2000

        # App Builder: plan-before-code, explicit approval, persisted job and events.
        plan_resp = client.post(f"/api/projects/{project_id}/builds/plan")
        assert plan_resp.status_code == 201, plan_resp.text
        build_plan = plan_resp.json()
        assert build_plan["status"] == "WAITING_FOR_APPROVAL"
        assert build_plan["approved_plan"] is False
        build_id = build_plan["id"]
        early = client.post(f"/api/projects/{project_id}/builds", json={"build_id": build_id})
        assert early.status_code == 409
        approve_plan = client.post(f"/api/projects/{project_id}/builds/approve-plan", json={"build_id": build_id})
        assert approve_plan.status_code == 200
        assert approve_plan.json()["approved_plan"] is True
        started = client.post(f"/api/projects/{project_id}/builds", json={"build_id": build_id})
        assert started.status_code == 202, started.text
        finished = _wait_for_build(client, project_id, build_id)
        assert finished["status"] == "READY", finished
        assert finished["progress"] == 100
        assert finished["error"] == ""
        assert [e["seq"] for e in finished["events"]] == sorted(e["seq"] for e in finished["events"])
        phases = [e["phase"] for e in finished["events"]]
        for phase in ("GENERATING", "VALIDATING", "TESTING", "READY"):
            assert phase in phases

        # Persisted files and version history.
        files_resp = client.get(f"/api/projects/{project_id}/files")
        assert files_resp.status_code == 200
        files = files_resp.json()
        paths = {f["path"] for f in files}
        assert {"package.json", "server.js", "lib/app.js", "public/index.html", "public/app.js", "tests/app.test.js", "README.md"} <= paths
        readme = next(f for f in files if f["path"] == "README.md")
        readme_detail = client.get(f"/api/projects/{project_id}/files/{readme['id']}")
        assert readme_detail.status_code == 200
        assert "Task management platform" in readme_detail.json()["content"]
        patched = client.patch(
            f"/api/projects/{project_id}/files/{readme['id']}",
            json={"content": readme_detail.json()["content"] + "\n\nManual verification note.\n", "note": "test edit"},
        )
        assert patched.status_code == 200
        assert patched.json()["version"] == 2
        versions = client.get(f"/api/projects/{project_id}/files/{readme['id']}/versions")
        assert versions.status_code == 200
        assert [v["version"] for v in versions.json()] == [2, 1]
        restored = client.post(f"/api/projects/{project_id}/files/{readme['id']}/restore", json={"version": 1})
        assert restored.status_code == 200
        assert restored.json()["version"] == 3
        assert "Manual verification note." not in restored.json()["content"]

        # ZIP export is real and verified.
        export = client.post(f"/api/projects/{project_id}/export/zip", json={"build_id": build_id})
        assert export.status_code == 200, export.text
        export_data = export.json()
        assert export_data["verified"] is True
        assert export_data["file_count"] == len(files)
        assert Path(export_data["path"]).exists()
        with zipfile.ZipFile(export_data["path"]) as archive:
            assert archive.testzip() is None
            assert "package.json" in archive.namelist()
            assert "public/index.html" in archive.namelist()
        download = client.get(export_data["download_url"])
        assert download.status_code == 200
        assert download.content.startswith(b"PK")

        # Requirement test run with honest manual/not-automated traceability.
        test_run = client.post(f"/api/projects/{project_id}/tests/run", json={"build_id": build_id})
        assert test_run.status_code == 201, test_run.text
        run_data = test_run.json()
        assert run_data["status"] == "PASSED", run_data
        assert run_data["passed"] >= 3
        assert run_data["failed"] == 0
        assert run_data["skipped"] > 0
        assert run_data["results"]["coverage"]["manual_requirements"] > 0
        assert any(t["status"] == "NOT_AUTOMATED" for t in run_data["traceability"])
        assert client.get(f"/api/projects/{project_id}/tests/{run_data['id']}").status_code == 200
        assert len(client.get(f"/api/projects/{project_id}/tests").json()) == 1

        # Local preview starts, reports healthy, and stops.
        preview = client.post(f"/api/projects/{project_id}/preview/start", json={"build_id": build_id})
        assert preview.status_code == 200, preview.text
        preview_data = preview.json()
        assert preview_data["status"] == "running"
        assert preview_data["healthy"] is True
        import httpx

        health = httpx.get(f"{preview_data['url']}/health", timeout=3)
        assert health.status_code == 200
        assert health.json()["status"] == "ok"
        meta = httpx.get(f"{preview_data['url']}/api/meta", timeout=3)
        assert meta.status_code == 200
        assert meta.json()["name"] == "Task management platform"
        status = client.get(f"/api/projects/{project_id}/preview/status")
        assert status.status_code == 200
        assert status.json()["running"] is True
        stopped = client.post(f"/api/projects/{project_id}/preview/stop")
        assert stopped.status_code == 200
        assert stopped.json()["status"] == "stopped"
        assert client.get(f"/api/projects/{project_id}/preview/status").json()["running"] is False

        # SSE replay works and ends for a terminal job.
        sse = client.get(f"/api/projects/{project_id}/builds/{build_id}/events?stream=true&after=0")
        assert sse.status_code == 200
        assert "text/event-stream" in sse.headers["content-type"]
        assert "event: build" in sse.text
        assert "event: done" in sse.text

        # Deployment is explicit-approval gated and never faked.
        blocked_deploy = client.post(f"/api/projects/{project_id}/deploy", json={"build_id": build_id, "approved": False})
        assert blocked_deploy.status_code == 400
        deploy = client.post(
            f"/api/projects/{project_id}/deploy",
            json={"build_id": build_id, "approved": True, "approval_text": "Approved for staging check only"},
        )
        assert deploy.status_code == 200, deploy.text
        assert deploy.json()["status"] == "BLOCKED"
        assert "nothing was published" in deploy.json()["detail"]["note"].lower()
        assert len(client.get(f"/api/projects/{project_id}/deployments").json()) == 1

        summary = client.get("/api/studio/summary")
        assert summary.status_code == 200
        assert summary.json()["projects"] >= 1
        assert summary.json()["builds_ready"] >= 1


def test_provider_settings_encrypt_keys_and_never_return_plaintext():
    with TestClient(app) as client:
        providers = client.get("/api/ai/providers")
        assert providers.status_code == 200, providers.text
        body = providers.json()
        names = {p["provider"] for p in body["providers"]}
        assert names == {"ollama", "openai", "xai", "gemini"}
        assert body["settings"]["routing_mode"] in {"manual", "automatic", "local_only"}
        assert "tasks" in body

        secret = "sk-test-super-secret-key-1234"
        saved = client.post("/api/ai/providers/openai/credentials", json={"api_key": secret, "validate": False})
        assert saved.status_code == 200, saved.text
        saved_text = json.dumps(saved.json())
        assert secret not in saved_text
        assert "1234" in saved_text

        status = client.get("/api/ai/providers")
        status_text = json.dumps(status.json())
        assert secret not in status_text
        openai_status = next(p for p in status.json()["providers"] if p["provider"] == "openai")
        assert openai_status["configured"] is True
        assert openai_status["key_source"] == "encrypted_store"
        assert openai_status["key_masked"].endswith("1234")

        with SessionLocal() as db:
            from app import models

            row = db.query(models.ProviderCredential).filter(models.ProviderCredential.provider == "openai").first()
            assert row is not None
            assert row.encrypted_key != secret
            assert secret not in row.encrypted_key
            assert row.key_last4 == "1234"

        patched = client.patch("/api/ai/settings", json={"routing_mode": "automatic", "default_provider": "ollama"})
        assert patched.status_code == 200, patched.text
        assert patched.json()["settings"]["routing_mode"] == "automatic"

        deleted = client.delete("/api/ai/providers/openai/credentials")
        assert deleted.status_code == 200
        assert deleted.json()["configured"] is False
        missing_test = client.post("/api/ai/providers/openai/test", json={"mode": "health"})
        assert missing_test.status_code == 200
        assert missing_test.json()["ok"] is False
        assert "not configured" in missing_test.json()["error"].lower()


def test_generated_file_path_validation_blocks_traversal():
    for bad in ("../escape.txt", "/absolute.txt", "a/../../escape.txt", "a\\..\\escape.txt"):
        try:
            app_builder._safe_rel_path(bad)
        except ValueError:
            continue
        raise AssertionError(f"Unsafe path was accepted: {bad}")
    assert app_builder._safe_rel_path("public/index.html") == "public/index.html"
