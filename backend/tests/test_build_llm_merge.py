"""Integration tests for the merged LLM code-generation and bounded repair path.

These tests exercise the real build worker (`run_build_job`) through the API,
stubbing only the LLM boundary so the merge, validation, repair-loop and
persistence logic all run for real.
"""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.database import init_db
from app.main import app
from app.services import app_builder
from tests.test_studio_integration import _create_project, _prepare_approved_srs, _wait_for_build

init_db()


def _plan_and_start(client: TestClient, project_id: str) -> str:
    groups = client.post(f"/api/projects/{project_id}/prompt-groups/generate", json={})
    assert groups.status_code == 201, groups.text
    plan = client.post(f"/api/projects/{project_id}/builds/plan")
    assert plan.status_code == 201, plan.text
    build_id = plan.json()["id"]
    approved = client.post(f"/api/projects/{project_id}/builds/approve-plan", json={"build_id": build_id})
    assert approved.status_code == 200, approved.text
    started = client.post(f"/api/projects/{project_id}/builds", json={"build_id": build_id})
    assert started.status_code == 202, started.text
    return build_id


def test_build_uses_llm_generator_when_available(monkeypatch):
    def fake_generate(db, project, baseline, srs, plan, prompt_groups, fallback_files):
        assert prompt_groups, "approved prompt groups must be passed to the generator"
        return {
            "ok": True,
            "provider": "fake-llm",
            "model": "fake-model-1",
            "files": dict(fallback_files),
            "generated_paths": ["server.js", "public/app.js"],
            "validation": {"ok": True, "errors": [], "warnings": []},
            "raw_chars": 1234,
            "meta": {},
        }

    monkeypatch.setattr(app_builder.codegen, "llm_available", lambda db: True)
    monkeypatch.setattr(app_builder.codegen, "generate_project_files", fake_generate)

    with TestClient(app) as client:
        request_id = _create_project(client, title="LLM generation path")
        project_id = client.get(f"/api/projects?request_id={request_id}").json()[0]["id"]
        _prepare_approved_srs(client, project_id)
        build_id = _plan_and_start(client, project_id)
        finished = _wait_for_build(client, project_id, build_id)
        assert finished["status"] == "READY", finished
        assert finished["provider"] == "fake-llm"
        assert finished["model"] == "fake-model-1"
        messages = " ".join(event["message"] for event in finished["events"])
        assert "LLM scaffold generated" in messages
        ready = next(event for event in finished["events"] if event["phase"] == "READY")
        assert ready["meta"]["generation"]["generator"] == "llm"


def test_smoke_check_accepts_a_server_that_answers_health(tmp_path):
    from app.services.app_builder import _smoke_generated_project

    (tmp_path / "server.js").write_text(
        "require('node:http').createServer((req, res) => { if (req.url === '/health') { res.end('ok'); } else { res.statusCode = 404; res.end(); } }).listen(process.env.PORT);\n",
        encoding="utf-8",
    )
    result = _smoke_generated_project(tmp_path, timeout=8)
    assert result["ok"], result


def test_smoke_check_reports_a_server_that_cannot_start(tmp_path):
    from app.services.app_builder import _smoke_generated_project

    # Same failure class found in the browser run: a missing export crashes on boot
    # while syntax checks and unit tests still pass.
    (tmp_path / "lib").mkdir()
    (tmp_path / "lib" / "app.js").write_text("module.exports = { createApp: () => ({}) };\n", encoding="utf-8")
    (tmp_path / "server.js").write_text("require('./lib/app').handleApi();\n", encoding="utf-8")
    result = _smoke_generated_project(tmp_path, timeout=8)
    assert not result["ok"]
    assert "handleApi" in result["logs"] or "not a function" in result["logs"]


def test_file_version_content_is_reviewable_before_restore(monkeypatch):
    with TestClient(app) as client:
        request_id = _create_project(client, title="Version review path")
        project_id = client.get(f"/api/projects?request_id={request_id}").json()[0]["id"]
        _prepare_approved_srs(client, project_id)
        build_id = _plan_and_start(client, project_id)
        finished = _wait_for_build(client, project_id, build_id)
        assert finished["status"] == "READY", finished
        files = client.get(f"/api/projects/{project_id}/files").json()
        target = next(file for file in files if file["path"] == "server.js")
        versions = client.get(f"/api/projects/{project_id}/files/{target['id']}/versions").json()
        assert versions
        detail = client.get(f"/api/projects/{project_id}/files/{target['id']}/versions/{versions[-1]['version']}")
        assert detail.status_code == 200, detail.text
        body = detail.json()
        assert body["path"] == "server.js"
        assert body["content"].strip()
        assert body["current_version"] >= body["version"]
        missing = client.get(f"/api/projects/{project_id}/files/{target['id']}/versions/99999")
        assert missing.status_code == 404


def test_chat_edit_applies_a_new_file_version(monkeypatch):
    def fake_edit(db, files, instruction, max_tokens=6000):
        updated = files["server.js"] + "\n// chat edit applied\n"
        return {"ok": True, "provider": "fake-llm", "model": "fake-model-1", "patches": {"server.js": updated}, "rejected_paths": []}

    monkeypatch.setattr(app_builder.codegen, "edit_files", fake_edit)
    with TestClient(app) as client:
        request_id = _create_project(client, title="Chat edit path")
        project_id = client.get(f"/api/projects?request_id={request_id}").json()[0]["id"]
        _prepare_approved_srs(client, project_id)
        build_id = _plan_and_start(client, project_id)
        assert _wait_for_build(client, project_id, build_id)["status"] == "READY"
        target = next(file for file in client.get(f"/api/projects/{project_id}/files").json() if file["path"] == "server.js")
        before = client.get(f"/api/projects/{project_id}/files/{target['id']}").json()
        response = client.post(f"/api/projects/{project_id}/builds/{build_id}/chat", json={"instruction": "Add a comment"})
        assert response.status_code == 200, response.text
        assert response.json()["ok"] is True
        after = client.get(f"/api/projects/{project_id}/files/{target['id']}").json()
        assert after["version"] == before["version"] + 1
        assert "chat edit applied" in after["content"]
        versions = client.get(f"/api/projects/{project_id}/files/{target['id']}/versions").json()
        assert any(version["source"] == "ai-edit" for version in versions)
        build = client.get(f"/api/projects/{project_id}/builds/{build_id}").json()
        chat = [event for event in build["events"] if event["phase"] == "CHAT"]
        assert [event["meta"].get("role") for event in chat] == ["user", "assistant"]
        assert build["status"] == "READY" and build["phase"] == "READY"


def test_build_snapshot_is_isolated_from_later_file_edits(monkeypatch):
    with TestClient(app) as client:
        request_id = _create_project(client, title="Snapshot isolation")
        project_id = client.get(f"/api/projects?request_id={request_id}").json()[0]["id"]
        _prepare_approved_srs(client, project_id)
        build_id = _plan_and_start(client, project_id)
        assert _wait_for_build(client, project_id, build_id)["status"] == "READY"
        target = next(file for file in client.get(f"/api/projects/{project_id}/files").json() if file["path"] == "server.js")
        original = client.get(f"/api/projects/{project_id}/files/{target['id']}").json()["content"]
        updated = client.patch(f"/api/projects/{project_id}/files/{target['id']}", json={"content": original + "\n// later edit\n"})
        assert updated.status_code == 200
        assert updated.json()["version"] > target["version"]

        from app import models
        from app.database import SessionLocal

        with SessionLocal() as db:
            job = db.query(models.BuildJob).filter(models.BuildJob.id == build_id).first()
            snapshot = app_builder._files_for_build(db, project_id, job)
            current = {
                row.path: row.content
                for row in db.query(models.GeneratedFile).filter(models.GeneratedFile.project_id == project_id).all()
            }
            assert current["server.js"].endswith("// later edit\n")
            assert snapshot["server.js"] == original, "build snapshot must not include later edits"
            project_dir = app_builder._write_files_to_disk(db, project_id, snapshot)
            assert (project_dir / "server.js").read_text(encoding="utf-8") == original


def test_chat_edit_without_provider_is_rejected(monkeypatch):
    monkeypatch.setattr(app_builder.codegen, "edit_files", lambda *a, **k: None)
    with TestClient(app) as client:
        request_id = _create_project(client, title="Chat edit no provider")
        project_id = client.get(f"/api/projects?request_id={request_id}").json()[0]["id"]
        _prepare_approved_srs(client, project_id)
        build_id = _plan_and_start(client, project_id)
        assert _wait_for_build(client, project_id, build_id)["status"] == "READY"
        response = client.post(f"/api/projects/{project_id}/builds/{build_id}/chat", json={"instruction": "Do something"})
        assert response.status_code == 409
        assert "provider" in response.json()["detail"].lower()


def test_build_repairs_failing_validation_then_succeeds(monkeypatch):
    def fake_generate(db, project, baseline, srs, plan, prompt_groups, fallback_files):
        files = dict(fallback_files)
        files["extra.js"] = "function broken( {\n"
        return {
            "ok": True,
            "provider": "fake-llm",
            "model": "fake-model-1",
            "files": files,
            "generated_paths": ["extra.js"],
            "validation": {"ok": True, "errors": [], "warnings": []},
            "raw_chars": 10,
            "meta": {},
        }

    repair_calls: list[str] = []

    def fake_repair(db, files, diagnostics, max_tokens=6000):
        repair_calls.append(diagnostics)
        return {
            "ok": True,
            "provider": "fake-llm",
            "model": "fake-model-1",
            "patches": {"extra.js": "const fixed = true;\n"},
        }

    monkeypatch.setattr(app_builder.codegen, "llm_available", lambda db: True)
    monkeypatch.setattr(app_builder.codegen, "generate_project_files", fake_generate)
    monkeypatch.setattr(app_builder.codegen, "repair_once", fake_repair)

    with TestClient(app) as client:
        request_id = _create_project(client, title="Repair path")
        project_id = client.get(f"/api/projects?request_id={request_id}").json()[0]["id"]
        _prepare_approved_srs(client, project_id)
        build_id = _plan_and_start(client, project_id)
        finished = _wait_for_build(client, project_id, build_id)
        assert finished["status"] == "READY", finished
        assert repair_calls, "repair_once must be called for a failing validation"
        assert "extra.js" in repair_calls[0]
        messages = " ".join(event["message"] for event in finished["events"])
        assert "Repair cycle 1" in messages
        assert any(event["phase"] == "REPAIRING" for event in finished["events"])
