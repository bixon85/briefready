"""API routes for Plan Mode, providers, SRS, prompts, app builder, files and tests."""

from __future__ import annotations

import json
import time
from typing import Any, Iterator

from fastapi import APIRouter, Body, Depends, Header, HTTPException, Query, Request, Response
from fastapi.responses import FileResponse, StreamingResponse
from sqlalchemy import func
from sqlalchemy.orm import Session

from app import models, schemas, studio_schemas
from app.database import SessionLocal, get_db
from app.services import (
    app_builder,
    plan_mode,
    project_service,
    prompt_generator,
    provider_service,
    srs_generator,
)

router = APIRouter(prefix="/api")

_TEST_HITS: dict[str, float] = {}


def _now() -> str:
    return project_service.now()


@router.get("/projects")
def list_projects(db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    requests = db.query(models.Request).order_by(models.Request.updated_at.desc()).all()
    if not requests:
        return []

    existing_projects = db.query(models.Project).all()
    projects_by_req: dict[str, models.Project] = {
        p.request_id: p for p in existing_projects if p.request_id
    }
    projects_by_id: dict[str, models.Project] = {p.id: p for p in existing_projects}

    resolved_projects: list[tuple[models.Request, models.Project]] = []
    for request in requests:
        project = projects_by_req.get(request.id) or projects_by_id.get(request.id)
        if project is None:
            project = project_service.ensure_project(db, request_id=request.id)
            projects_by_id[project.id] = project
            if project.request_id:
                projects_by_req[project.request_id] = project
        resolved_projects.append((request, project))

    project_ids = [project.id for _, project in resolved_projects]

    baselines_by_proj: dict[str, models.ProjectBaseline] = {}
    for row in (
        db.query(models.ProjectBaseline)
        .filter(models.ProjectBaseline.project_id.in_(project_ids))
        .all()
    ):
        prev = baselines_by_proj.get(row.project_id)
        if prev is None or (row.version or 0) > (prev.version or 0):
            baselines_by_proj[row.project_id] = row

    srs_by_proj: dict[str, models.SrsDocument] = {}
    for row in (
        db.query(models.SrsDocument)
        .filter(models.SrsDocument.project_id.in_(project_ids))
        .all()
    ):
        prev = srs_by_proj.get(row.project_id)
        if prev is None or (row.version or 0) > (prev.version or 0):
            srs_by_proj[row.project_id] = row

    group_counts: dict[str, int] = dict(
        db.query(models.PromptGroup.project_id, func.count(models.PromptGroup.id))
        .filter(models.PromptGroup.project_id.in_(project_ids))
        .group_by(models.PromptGroup.project_id)
        .all()
    )
    build_counts: dict[str, int] = dict(
        db.query(models.BuildJob.project_id, func.count(models.BuildJob.id))
        .filter(models.BuildJob.project_id.in_(project_ids))
        .group_by(models.BuildJob.project_id)
        .all()
    )

    result = []
    for request, project in resolved_projects:
        baseline = baselines_by_proj.get(project.id)
        srs = srs_by_proj.get(project.id)
        item = project_service.project_dict(project)
        item.update({
            "request_title": request.title,
            "analysis_state": request.analysis_state,
            "needs_review": request.analysis_state == "done" and request.status != "approved",
            "baseline_version": baseline.version if baseline else None,
            "baseline_id": baseline.id if baseline else None,
            "srs_version": srs.version if srs else None,
            "srs_status": srs.status if srs else None,
            "prompt_group_count": group_counts.get(project.id, 0),
            "build_count": build_counts.get(project.id, 0),
        })
        result.append(item)
    return result


@router.get("/projects/{project_id}")
def get_project(project_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    project = project_service.ensure_project(
        db, project_id=project_id, request_id=project_id, create_if_missing=True
    )
    item = project_service.project_dict(project)
    baseline = project_service.latest_baseline(db, project.id)
    item["baseline"] = project_service.baseline_dict(baseline) if baseline else None
    return item


@router.get("/studio/summary")
def studio_summary(db: Session = Depends(get_db)) -> dict[str, Any]:
    project_count = db.query(models.Project).count()
    sessions = db.query(models.PlanningSession).count()
    baselines = db.query(models.ProjectBaseline).count()
    srs_rows = db.query(models.SrsDocument).all()
    groups = db.query(models.PromptGroup).count()
    builds = db.query(models.BuildJob).all()
    tests = db.query(models.TestRun).all()
    deployments = db.query(models.Deployment).count()
    return {
        "projects": project_count,
        "active_planning_sessions": db.query(models.PlanningSession).filter(models.PlanningSession.status == "active").count(),
        "planning_sessions": sessions,
        "approved_baselines": baselines,
        "srs_drafts": sum(1 for r in srs_rows if r.status == "draft"),
        "srs_approved": sum(1 for r in srs_rows if r.status == "approved"),
        "prompt_groups": groups,
        "active_builds": sum(1 for b in builds if b.status in {"QUEUED", "GENERATING", "VALIDATING", "BUILDING", "TESTING", "REPAIRING", "PLANNING", "WAITING_FOR_APPROVAL"}),
        "builds_ready": sum(1 for b in builds if b.status == "READY"),
        "builds_failed": sum(1 for b in builds if b.status == "FAILED"),
        "recent_test_runs": [
            {"id": t.id, "project_id": t.project_id, "status": t.status, "passed": t.passed, "failed": t.failed, "skipped": t.skipped, "started_at": t.started_at}
            for t in sorted(tests, key=lambda r: r.started_at, reverse=True)[:5]
        ],
        "deployments": deployments,
    }


# ---------------------------------------------------------------------------
# AI providers and settings
# ---------------------------------------------------------------------------


@router.get("/ai/providers")
def ai_providers(db: Session = Depends(get_db)) -> dict[str, Any]:
    settings = provider_service.get_ai_settings(db)
    return {
        "providers": provider_service.provider_statuses(db),
        "settings": settings,
        "tasks": list(provider_service.TASKS),
        "routing_modes": ["manual", "automatic", "local_only"],
        "note": "Keys are stored encrypted server-side or read from environment variables; full keys are never returned.",
    }


@router.post("/ai/providers/{provider}/test")
def ai_provider_test(provider: str, payload: studio_schemas.ProviderTestIn | None = None, db: Session = Depends(get_db)) -> dict[str, Any]:
    provider = provider.lower()
    if provider not in provider_service.PROVIDERS:
        raise HTTPException(status_code=404, detail="Unknown provider")
    now = time.monotonic()
    if now - _TEST_HITS.get(provider, 0.0) < 0.4:
        raise HTTPException(status_code=429, detail="Provider tests are rate limited; try again shortly")
    _TEST_HITS[provider] = now
    mode = (payload.mode if payload else "health") or "health"
    return provider_service.test_provider(db, provider, mode)


@router.get("/ai/providers/{provider}/models")
def ai_provider_models(provider: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    provider = provider.lower()
    if provider not in provider_service.PROVIDERS:
        raise HTTPException(status_code=404, detail="Unknown provider")
    return provider_service.list_provider_models(db, provider)


@router.patch("/ai/settings")
def ai_settings_patch(payload: studio_schemas.AISettingsPatch, db: Session = Depends(get_db)) -> dict[str, Any]:
    data = payload.model_dump(exclude_unset=True)
    settings = provider_service.update_ai_settings(db, data)
    return {"settings": settings, "providers": provider_service.provider_statuses(db)}


@router.post("/ai/providers/{provider}/credentials")
def ai_provider_credentials(provider: str, payload: studio_schemas.CredentialIn, db: Session = Depends(get_db)) -> dict[str, Any]:
    provider = provider.lower()
    if provider not in provider_service.PROVIDERS or provider == "ollama":
        raise HTTPException(status_code=400, detail="Credentials are only accepted for cloud providers")
    try:
        saved = provider_service.save_credential(db, provider, payload.api_key)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    result: dict[str, Any] = {"saved": saved}
    if payload.validate_key:
        test = provider_service.test_provider(db, provider, "health")
        result["health"] = test
        if not test.get("ok"):
            provider_service.delete_credential(db, provider)
            raise HTTPException(status_code=400, detail={"message": "Credential validation failed; key was not saved", "health": test})
    return result


@router.delete("/ai/providers/{provider}/credentials")
def ai_provider_credentials_delete(provider: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    provider = provider.lower()
    if provider not in provider_service.PROVIDERS:
        raise HTTPException(status_code=404, detail="Unknown provider")
    return provider_service.delete_credential(db, provider)


# ---------------------------------------------------------------------------
# Plan Mode and baseline
# ---------------------------------------------------------------------------


@router.post("/projects/{project_id}/planning-sessions", status_code=201)
def create_planning_session(project_id: str, payload: studio_schemas.PlanningSessionCreate | None = None, db: Session = Depends(get_db)) -> dict[str, Any]:
    request_id = payload.request_id if payload else None
    return plan_mode.create_session(db, project_id, request_id=request_id)


@router.get("/projects/{project_id}/planning-sessions")
def list_planning_sessions(project_id: str, db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    return plan_mode.list_sessions(db, project_id)


@router.get("/projects/{project_id}/planning-sessions/{session_id}")
def get_planning_session(project_id: str, session_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    return plan_mode.get_session(db, project_id, session_id)


@router.post("/projects/{project_id}/planning-sessions/{session_id}/messages", status_code=201)
def post_planning_message(project_id: str, session_id: str, payload: studio_schemas.PlanMessageIn, db: Session = Depends(get_db)) -> dict[str, Any]:
    return plan_mode.add_message(db, project_id, session_id, payload.content, role=payload.role)


@router.post("/projects/{project_id}/planning-sessions/{session_id}/answers", status_code=201)
def post_planning_answer(project_id: str, session_id: str, payload: studio_schemas.PlanAnswerIn, db: Session = Depends(get_db)) -> dict[str, Any]:
    return plan_mode.add_answer(db, project_id, session_id, payload.question_id, payload.question, payload.answer, payload.source)


@router.post("/projects/{project_id}/planning-sessions/{session_id}/plan")
def generate_plan(project_id: str, session_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    return plan_mode.generate_plan(db, project_id, session_id)


@router.post("/projects/{project_id}/planning-sessions/{session_id}/stop")
def stop_planning_session(project_id: str, session_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    return plan_mode.stop_session(db, project_id, session_id)


@router.post("/projects/{project_id}/planning-sessions/{session_id}/approve")
def approve_plan(project_id: str, session_id: str, payload: studio_schemas.PlanApproveIn | None = None, db: Session = Depends(get_db)) -> dict[str, Any]:
    return plan_mode.approve_session(db, project_id, session_id, approved_by=(payload.approved_by if payload else "project owner"))


# ---------------------------------------------------------------------------
# SRS
# ---------------------------------------------------------------------------


@router.post("/projects/{project_id}/srs/generate", status_code=201)
def generate_srs(project_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    return srs_generator.generate_srs(db, project_id)


@router.get("/projects/{project_id}/srs")
def list_srs(project_id: str, db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    return srs_generator.list_srs(db, project_id)


@router.get("/projects/{project_id}/srs/{srs_id}")
def get_srs(project_id: str, srs_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    row = srs_generator.get_srs(db, project_id, srs_id)
    return srs_generator._srs_dict(row)


@router.patch("/projects/{project_id}/srs/{srs_id}")
def patch_srs(project_id: str, srs_id: str, payload: studio_schemas.SrsUpdateIn, db: Session = Depends(get_db)) -> dict[str, Any]:
    data = payload.model_dump(exclude_unset=True)
    return srs_generator.update_srs(db, project_id, srs_id, data)


@router.post("/projects/{project_id}/srs/{srs_id}/approve")
def approve_srs(project_id: str, srs_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    return srs_generator.approve_srs(db, project_id, srs_id)


@router.post("/projects/{project_id}/srs/{srs_id}/export/pdf")
def export_srs_pdf(project_id: str, srs_id: str, db: Session = Depends(get_db)) -> Response:
    row = srs_generator.get_srs(db, project_id, srs_id)
    content = json.loads(row.content_json or "{}")
    pdf = srs_generator.render_srs_pdf(content)
    filename = f"srs-{project_service.slugify(row.project_id)}-v{row.version}.pdf"
    return Response(
        content=pdf, media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/projects/{project_id}/srs/{srs_id}/traceability")
def srs_traceability(project_id: str, srs_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    return srs_generator.traceability(db, project_id, srs_id)


# ---------------------------------------------------------------------------
# Seven master prompt groups
# ---------------------------------------------------------------------------


@router.post("/projects/{project_id}/prompt-groups/generate", status_code=201)
def generate_prompt_groups(project_id: str, payload: studio_schemas.PromptGenerateIn | None = None, db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    return prompt_generator.generate_prompt_groups(db, project_id, srs_id=(payload.srs_id if payload else None))


@router.get("/projects/{project_id}/prompt-groups")
def list_prompt_groups(project_id: str, include_history: bool = False, db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    return prompt_generator.list_prompt_groups(db, project_id, include_history=include_history)


@router.get("/projects/{project_id}/prompt-groups/{group_id}")
def get_prompt_group(project_id: str, group_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    return prompt_generator.get_prompt_group(db, project_id, group_id)


@router.patch("/projects/{project_id}/prompt-groups/{group_id}")
def patch_prompt_group(project_id: str, group_id: str, payload: studio_schemas.PromptGroupPatch, db: Session = Depends(get_db)) -> dict[str, Any]:
    return prompt_generator.update_prompt_group(db, project_id, group_id, payload.model_dump(exclude_unset=True))


@router.post("/projects/{project_id}/prompt-groups/{group_id}/approve")
def approve_prompt_group(project_id: str, group_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    return prompt_generator.approve_prompt_group(db, project_id, group_id)


@router.post("/projects/{project_id}/prompt-groups/{group_id}/regenerate")
def regenerate_prompt_group(project_id: str, group_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    return prompt_generator.regenerate_prompt_group(db, project_id, group_id)


@router.post("/projects/{project_id}/prompt-groups/export/pdf")
def export_prompt_groups_pdf(project_id: str, db: Session = Depends(get_db)) -> Response:
    groups = prompt_generator.list_prompt_groups(db, project_id)
    if not groups:
        raise HTTPException(status_code=409, detail="Generate prompt groups before exporting")
    pdf = prompt_generator.render_prompt_groups_pdf(groups)
    filename = f"master-prompts-{project_service.slugify(project_id)}.pdf"
    return Response(
        content=pdf, media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# ---------------------------------------------------------------------------
# App Builder
# ---------------------------------------------------------------------------


@router.post("/projects/{project_id}/builds/plan", status_code=201)
def build_plan(project_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    return app_builder.plan_build(db, project_id)


@router.post("/projects/{project_id}/builds/approve-plan")
def build_approve_plan(project_id: str, payload: studio_schemas.BuildApproveIn, db: Session = Depends(get_db)) -> dict[str, Any]:
    return app_builder.approve_build_plan(db, project_id, payload.build_id)


@router.post("/projects/{project_id}/builds", status_code=202)
def build_start(project_id: str, payload: studio_schemas.BuildStartIn | None = None, db: Session = Depends(get_db)) -> dict[str, Any]:
    return app_builder.start_build(db, project_id, build_id=(payload.build_id if payload else None))


@router.get("/projects/{project_id}/builds")
def build_list(project_id: str, db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    return app_builder.list_builds(db, project_id)


@router.get("/projects/{project_id}/builds/{build_id}")
def build_get(project_id: str, build_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    return app_builder.get_build(db, project_id, build_id)


def _event_stream(project_id: str, build_id: str, after: int) -> Iterator[str]:
    db = SessionLocal()
    try:
        yield "retry: 1000\n\n"
        deadline = time.monotonic() + 120
        cursor = after
        while time.monotonic() < deadline:
            db.expire_all()
            events = app_builder.get_build_events(db, project_id, build_id, after=cursor)
            for event in events:
                cursor = max(cursor, int(event["seq"]))
                yield f"id: {event['seq']}\nevent: build\ndata: {json.dumps(event, ensure_ascii=False)}\n\n"
            job = db.query(models.BuildJob).filter(models.BuildJob.id == build_id).first()
            if job is None or job.status in app_builder.TERMINAL_STATES:
                yield f"event: done\ndata: {json.dumps({'status': job.status if job else 'MISSING'})}\n\n"
                break
            time.sleep(0.3)
    finally:
        db.close()


@router.get("/projects/{project_id}/builds/{build_id}/events")
def build_events(
    project_id: str,
    build_id: str,
    after: int = Query(0, ge=0),
    stream: bool = False,
    last_event_id: str | None = Header(default=None, alias="Last-Event-ID"),
    db: Session = Depends(get_db),
) -> Any:
    if last_event_id and last_event_id.isdigit():
        after = max(after, int(last_event_id))
    if stream:
        return StreamingResponse(_event_stream(project_id, build_id, after), media_type="text/event-stream")
    events = app_builder.get_build_events(db, project_id, build_id, after=after)
    job = app_builder.get_build(db, project_id, build_id)
    return {"events": events, "last_seq": events[-1]["seq"] if events else after, "status": job["status"], "terminal": job["status"] in app_builder.TERMINAL_STATES}


@router.post("/projects/{project_id}/builds/{build_id}/cancel")
def build_cancel(project_id: str, build_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    return app_builder.cancel_build(db, project_id, build_id)


@router.post("/projects/{project_id}/builds/{build_id}/retry", status_code=202)
def build_retry(project_id: str, build_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    return app_builder.retry_build(db, project_id, build_id)


# ---------------------------------------------------------------------------
# Files, preview, tests, export and deployment
# ---------------------------------------------------------------------------


@router.get("/projects/{project_id}/files")
def files_list(project_id: str, db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    return app_builder.list_files(db, project_id)


@router.get("/projects/{project_id}/files/{file_id}")
def file_get(project_id: str, file_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    return app_builder.get_file(db, project_id, file_id)


@router.patch("/projects/{project_id}/files/{file_id}")
def file_patch(project_id: str, file_id: str, payload: studio_schemas.FileUpdateIn, db: Session = Depends(get_db)) -> dict[str, Any]:
    return app_builder.update_file(db, project_id, file_id, payload.content, note=payload.note)


@router.get("/projects/{project_id}/files/{file_id}/versions")
def file_versions(project_id: str, file_id: str, db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    return app_builder.file_versions(db, project_id, file_id)


@router.get("/projects/{project_id}/files/{file_id}/versions/{version}")
def file_version(project_id: str, file_id: str, version: int, db: Session = Depends(get_db)) -> dict[str, Any]:
    return app_builder.get_file_version(db, project_id, file_id, version)


@router.post("/projects/{project_id}/files/{file_id}/restore")
def file_restore(project_id: str, file_id: str, payload: studio_schemas.FileRestoreIn, db: Session = Depends(get_db)) -> dict[str, Any]:
    return app_builder.restore_file_version(db, project_id, file_id, payload.version)


@router.post("/projects/{project_id}/builds/{build_id}/chat")
def build_chat(project_id: str, build_id: str, payload: studio_schemas.BuildChatIn, db: Session = Depends(get_db)) -> dict[str, Any]:
    return app_builder.chat_edit_build(db, project_id, build_id, payload.instruction)


@router.post("/projects/{project_id}/preview/start")
def preview_start(project_id: str, payload: studio_schemas.BuildStartIn | None = None, db: Session = Depends(get_db)) -> dict[str, Any]:
    return app_builder.start_preview(db, project_id, build_id=(payload.build_id if payload else None))


@router.get("/projects/{project_id}/preview/status")
def preview_status(project_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    return app_builder.preview_status(db, project_id)


@router.post("/projects/{project_id}/preview/stop")
def preview_stop(project_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    return app_builder.stop_preview(db, project_id)


@router.api_route(
    "/projects/{project_id}/preview/app",
    methods=["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"],
)
@router.api_route(
    "/projects/{project_id}/preview/app/{subpath:path}",
    methods=["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"],
)
async def preview_proxy(
    project_id: str,
    request: Request,
    subpath: str = "",
    db: Session = Depends(get_db),
) -> Response:
    body = await request.body()
    content, status_code, headers = app_builder.proxy_preview_request(
        db=db,
        project_id=project_id,
        subpath=subpath,
        method=request.method,
        query_string=request.url.query,
        body=body,
        content_type=request.headers.get("content-type", ""),
    )
    return Response(content=content, status_code=status_code, headers=headers)


@router.post("/projects/{project_id}/tests/run", status_code=201)
def tests_run(project_id: str, payload: studio_schemas.TestRunIn | None = None, db: Session = Depends(get_db)) -> dict[str, Any]:
    return app_builder.run_project_tests(db, project_id, build_id=(payload.build_id if payload else None))


@router.get("/projects/{project_id}/tests")
def tests_list(project_id: str, db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    return app_builder.list_test_runs(db, project_id)


@router.get("/projects/{project_id}/tests/{run_id}")
def test_get(project_id: str, run_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    return app_builder.get_test_run(db, project_id, run_id)


@router.post("/projects/{project_id}/export/zip")
def export_zip(project_id: str, payload: studio_schemas.ZipExportIn | None = None, db: Session = Depends(get_db)) -> dict[str, Any]:
    return app_builder.export_zip(db, project_id, build_id=(payload.build_id if payload else None))


@router.get("/projects/{project_id}/export/zip/download")
def export_zip_download(project_id: str, build_id: str | None = None, db: Session = Depends(get_db)) -> FileResponse:
    path = app_builder.export_zip_path(db, project_id, build_id=build_id)
    return FileResponse(path, media_type="application/zip", filename=path.name)


@router.post("/projects/{project_id}/deploy")
def deploy(project_id: str, payload: studio_schemas.DeployIn, db: Session = Depends(get_db)) -> dict[str, Any]:
    return app_builder.deploy_project(db, project_id, payload.build_id, payload.approved, payload.approval_text, payload.target)


@router.get("/projects/{project_id}/deployments")
def deployments(project_id: str, db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    return app_builder.list_deployments(db, project_id)
